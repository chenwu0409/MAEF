import { realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, resolve } from "node:path";
import { CoreStore } from "./store.js";
import {
  MaefError,
  MODES,
  SIMPLE_ROLE,
  TEAM_ROLES,
  type InitializeResult,
  type InitializationOperation,
  type InstanceBinding,
  type Mode,
  type NativeSessionRef,
  type OperationStatus,
  type Project,
  type QueryResult,
  type Role,
  type RoleStep,
  type SessionAdapter,
} from "./types.js";
import { newId, newNativeSessionId, sha256, stableStringify } from "./util.js";

export interface CoreOptions {
  store: CoreStore;
  adapter: SessionAdapter;
  /** Execution epoch of this Core process. */
  executionEpoch: string;
  /** Root under which user-confirmed project roots must live, when set. */
  allowedRoot?: string;
}

export interface InitializeInput {
  projectId: string;
  mode: Mode;
  clientRequestId: string;
  /** Additional effective request content that participates in the digest. */
  requestContent?: Record<string, unknown>;
}

/**
 * MAEF Core.
 *
 * Owns authorization, de-duplication, the unique active instance per project,
 * step intents, transactions and recovery. Callers never assemble state by hand.
 */
export class Core {
  private readonly store: CoreStore;
  private readonly adapter: SessionAdapter;
  readonly executionEpoch: string;
  private readonly allowedRoot?: string;
  private executionQueue: Promise<void> = Promise.resolve();

  constructor(options: CoreOptions) {
    this.store = options.store;
    this.adapter = options.adapter;
    this.executionEpoch = options.executionEpoch;
    this.allowedRoot = options.allowedRoot ? canonicalize(options.allowedRoot) : undefined;
  }

  get storeId(): string {
    return this.store.storeIdentity().storeId;
  }

  // -------------------------------------------------------------- projects

  /** Register a user-confirmed project root. */
  registerProject(input: { root: string; name?: string }): Project {
    if (!input.root || typeof input.root !== "string") {
      throw new MaefError("INVALID_INPUT", "root must be a non-empty string");
    }
    if (!isAbsolute(input.root)) {
      throw new MaefError("INVALID_INPUT", "root must be an absolute path", { root: input.root });
    }
    const canonical = canonicalize(input.root);
    if (this.allowedRoot && !isWithin(canonical, this.allowedRoot)) {
      throw new MaefError("FORBIDDEN", "root is outside the allowed project area", {
        root: canonical,
        allowedRoot: this.allowedRoot,
      });
    }
    let stats;
    try {
      stats = statSync(canonical);
    } catch {
      throw new MaefError("INVALID_INPUT", "root does not exist", { root: canonical });
    }
    if (!stats.isDirectory()) {
      throw new MaefError("INVALID_INPUT", "root must be a directory", { root: canonical });
    }
    return this.store.registerProject({
      root: canonical,
      name: input.name?.trim() || basename(canonical),
    });
  }

  listProjects(): Project[] {
    return this.store.listProjects();
  }

  getProject(projectId: string): Project {
    const project = this.store.getProject(projectId);
    if (!project) throw new MaefError("NOT_FOUND", `project ${projectId} not found`);
    return project;
  }

  private checkProjectRoot(project: Project): void {
    let valid = false;
    try {
      // The registered root has to still name the same place: a root that
      // was replaced by a link points somewhere else now.
      valid = samePlace(canonicalize(project.root), project.root) && statSync(project.root).isDirectory();
    } catch { /* a removed or replaced project is not authorized */ }
    if (!valid || (this.allowedRoot && !isWithin(project.root, this.allowedRoot))) {
      throw new MaefError("BINDING_MISMATCH", "registered project root changed or is no longer allowed");
    }
  }

  // ---------------------------------------------------------- initialization

  /**
   * Initialize a project instance.
   *
   * De-duplication happens at three levels: the request key, the project's
   * unique active instance slot and the transaction that claims it. Different
   * request keys for the same project and mode therefore never create a second
   * instance.
   */
  private async exclusive<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.executionQueue;
    let release!: () => void;
    this.executionQueue = new Promise<void>((done) => { release = done; });
    await previous;
    try { return await work(); } finally { release(); }
  }

  initialize(input: InitializeInput): Promise<InitializeResult> {
    return this.exclusive(() => this.initializeInternal(input));
  }

  private async initializeInternal(input: InitializeInput): Promise<InitializeResult> {
    const mode = validateMode(input.mode);
    if (!input.clientRequestId || typeof input.clientRequestId !== "string") {
      throw new MaefError("INVALID_INPUT", "client_request_id must be a non-empty string");
    }
    const project = this.getProject(input.projectId);
    this.checkProjectRoot(project);

    const requestDigest = requestDigestOf(mode, input.requestContent ?? {});

    // 1. Same key, different content -> conflict.
    const existingRequest = this.store.findRequest(project.projectId, input.clientRequestId);
    if (existingRequest) {
      if (existingRequest.requestDigest !== requestDigest) {
        throw new MaefError("CONFLICT", "client_request_id reused with different content", {
          clientRequestId: input.clientRequestId,
        });
      }
      const existingOperation = this.store.getOperation(existingRequest.operationId);
      if (existingOperation) {
        const checked = this.getOperation(existingOperation.operationId);
        return {
          operation: existingOperation,
          binding: checked.binding,
          reused: true,
        };
      }
    }

    // 2. Project unique active instance slot, covering modes.
    const active = this.store.getActiveInstance(project.projectId);
    if (active) {
      if (active.mode !== mode) {
        throw new MaefError("MODE_CONFLICT", "project already has an active instance in another mode", {
          projectId: project.projectId,
          activeMode: active.mode,
          requestedMode: mode,
        });
      }
      const operation = this.store.getOperation(active.operationId);
      if (operation) {
        this.getOperation(operation.operationId);
        this.store.recordRequest({ projectId: project.projectId, clientRequestId: input.clientRequestId,
          requestDigest, operationId: operation.operationId });
        return { operation, binding: active, reused: true };
      }
    }

    const roles = rolesFor(mode);
    const operationId = newId("op");
    // The native session id is generated once per intent and persisted with it
    // before any native call. It is the lookup key used to reconnect to the
    // original session after an interruption or a restart.
    const nativeSessionIds: Record<string, string> = {};
    for (const role of roles) nativeSessionIds[role] = newNativeSessionId();
    const claimed = this.store.transaction(() => {
      const won = this.store.claimActiveSlot({
      projectId: project.projectId,
      mode,
      operationId,
      status: "in_progress",
      });
      if (won) this.store.createOperationWithIntents({
        operationId, projectId: project.projectId, mode, clientRequestId: input.clientRequestId,
        requestDigest, executionEpoch: this.executionEpoch, roles, nativeSessionIds,
      });
      return won;
    });
    if (!claimed) {
      // Another writer won the slot between the read and the claim.
      const winner = this.store.getActiveInstance(project.projectId);
      if (winner && winner.mode !== mode) {
        throw new MaefError("MODE_CONFLICT", "project already has an active instance in another mode", {
          projectId: project.projectId,
          activeMode: winner.mode,
          requestedMode: mode,
        });
      }
      const winnerOperation = winner ? this.store.getOperation(winner.operationId) : null;
      if (winnerOperation) {
        return { operation: winnerOperation, binding: winner, reused: true };
      }
      throw new MaefError("CONFLICT", "initialization slot is busy");
    }

    this.store.audit({
      projectId: project.projectId,
      operationId,
      event: "init.intent_recorded",
      detail: { mode, roles, requestDigest },
    });

    return this.executeOperation({ operationId, project, mode, roles });
  }

  /**
   * Execute (or resume) the steps of an operation.
   *
   * Steps that are already `completed` are never repeated. Steps whose
   * outcome is `unknown` are never re-sent: the only way out is an exact
   * read-back of the session id that was persisted with the intent.
   */
  private async executeOperation(input: {
    operationId: string;
    project: Project;
    mode: Mode;
    roles: Role[];
  }): Promise<InitializeResult> {
    const { operationId, project, mode, roles } = input;

    for (const role of roles) {
      const operation = this.store.getOperation(operationId);
      if (!operation) throw new MaefError("NOT_FOUND", `operation ${operationId} not found`);
      const step = operation.steps.find((item) => item.role === role);
      if (!step) continue;
      if (step.status === "completed") continue;
      if (step.status === "unknown" || step.status === "in_progress") {
        // The outcome of an earlier create is not confirmed. The native call
        // is never re-sent; the step can only converge through an exact
        // read-back of the persisted session id.
        const converged = await this.convergeByReadBack({
          operationId,
          project,
          role,
          step,
        });
        if (!converged) {
          this.store.setOperationStatus({
            operationId,
            status: "reconciliation_required",
            executionEpoch: this.executionEpoch,
          });
          this.store.updateInstanceStatus(project.projectId, "reconciliation_required");
          break;
        }
        continue;
      }
      if (step.status === "explicitly_failed") {
        // Only an explicit resume may continue past a confirmed failure.
        break;
      }

      const nativeSessionId = step.nativeSessionId;
      if (!nativeSessionId) {
        // A legacy intent without a persisted session id cannot be identified
        // in the native runtime. It is never given a fresh id and never
        // silently trusted: the operation stays pending manual reconciliation.
        this.store.setStepStatus({
          operationId,
          role,
          status: "unknown",
          error: "intent has no persisted native session id; manual reconciliation required",
          executionEpoch: this.executionEpoch,
        });
        this.store.setOperationStatus({
          operationId,
          status: "reconciliation_required",
          executionEpoch: this.executionEpoch,
        });
        this.store.updateInstanceStatus(project.projectId, "reconciliation_required");
        break;
      }

      this.store.setStepStatus({
        operationId,
        role,
        status: "in_progress",
        executionEpoch: this.executionEpoch,
      });

      const agentName = agentForRole(role);
      let session: NativeSessionRef;
      try {
        session = await this.adapter.createTopLevelSession({
          sessionId: nativeSessionId,
          directory: project.root,
          agent: agentName,
          title: `maef ${mode} ${role} ${project.projectId}`,
        });
      } catch (error) {
        // A confirmed failure means the native runtime reported an error
        // before creating anything. An error whose cause is unknown (timeout,
        // connection loss) is handled as `unknown` instead, because then the
        // session may or may not exist.
        const confirmed = isConfirmedFailure(error);
        this.store.setStepStatus({
          operationId,
          role,
          status: confirmed ? "explicitly_failed" : "unknown",
          error: redact((error as Error).message),
          executionEpoch: this.executionEpoch,
        });
        this.store.setOperationStatus({
          operationId,
          status: confirmed ? "partial" : "reconciliation_required",
          executionEpoch: this.executionEpoch,
        });
        this.store.updateInstanceStatus(
          project.projectId,
          confirmed ? "partial" : "reconciliation_required",
        );
        this.store.audit({
          projectId: project.projectId,
          operationId,
          event: confirmed ? "init.native_create_failed" : "init.native_create_unknown",
          detail: { role, message: redact((error as Error).message) },
        });
        // A confirmed failure stops the sequence: later roles are not started,
        // so the partial state is explicit and resumable.
        break;
      }

      // The runtime answers a create with the record it holds under the
      // requested id. A duplicate id returns the pre-existing record instead
      // of applying the new request, so the returned object is compared with
      // the intent instead of being taken at face value.
      const returnedProblem = bindingProblem(session, {
        sessionId: nativeSessionId,
        agent: agentName,
        directory: project.root,
      });
      if (returnedProblem) {
        this.store.setStepStatus({
          operationId,
          role,
          status: "unknown",
          error: `created session failed verification: ${returnedProblem}`,
          executionEpoch: this.executionEpoch,
        });
        this.store.setOperationStatus({
          operationId,
          status: "reconciliation_required",
          executionEpoch: this.executionEpoch,
        });
        this.store.updateInstanceStatus(project.projectId, "reconciliation_required");
        this.store.audit({
          projectId: project.projectId,
          operationId,
          event: "init.created_record_rejected",
          detail: { role, problem: returnedProblem },
        });
        break;
      }

      // Exact read-back by the persisted id. This is the binding evidence:
      // the record must exist and match the role, the project directory and
      // the top-level shape.
      let live: NativeSessionRef | null = null;
      try {
        live = await this.adapter.getSession(nativeSessionId);
      } catch (error) {
        live = null;
        this.store.setStepStatus({
          operationId,
          role,
          status: "unknown",
          error: `native read-back failed: ${redact((error as Error).message)}`,
          executionEpoch: this.executionEpoch,
        });
      }
      if (live) {
        const liveProblem = bindingProblem(live, {
          sessionId: nativeSessionId,
          agent: agentName,
          directory: project.root,
        });
        if (liveProblem) {
          live = null;
          this.store.setStepStatus({
            operationId,
            role,
            status: "unknown",
            error: `native read-back failed verification: ${liveProblem}`,
            executionEpoch: this.executionEpoch,
          });
        }
      } else if (!this.stepIsUnknown(operationId, role)) {
        this.store.setStepStatus({
          operationId,
          role,
          status: "unknown",
          error: "native session id was not found in the current data domain",
          executionEpoch: this.executionEpoch,
        });
      }

      const existingBindings = this.store.getActiveInstance(project.projectId)?.bindings ?? {};
      if (live) {
        const holder = Object.entries(existingBindings).find(
          ([, bound]) => bound.sessionId === live!.sessionId,
        );
        if (holder && holder[0] !== role) {
          // The id belongs to another role: the binding is refused.
          this.store.setStepStatus({
            operationId,
            role,
            status: "unknown",
            error: "native session id is already bound to another role",
            executionEpoch: this.executionEpoch,
          });
          live = null;
        } else if (holder) {
          // The id is already bound to this very role. The persisted binding is
          // the baseline and must still match the live record.
          const ownProblem = this.persistedBindingProblem(holder[1], live, {
            sessionId: nativeSessionId,
            agent: agentName,
            directory: project.root,
          });
          if (ownProblem) {
            this.store.setStepStatus({
              operationId,
              role,
              status: "unknown",
              error: `persisted binding does not match the native record: ${ownProblem}`,
              executionEpoch: this.executionEpoch,
            });
            live = null;
          }
        }
      }

      if (!live) {
        this.store.setOperationStatus({
          operationId,
          status: "reconciliation_required",
          executionEpoch: this.executionEpoch,
        });
        this.store.updateInstanceStatus(project.projectId, "reconciliation_required");
        break;
      }

      try {
        this.store.commitSessionBinding({
          operationId,
          role,
          session: verifiedBinding(live, nativeSessionId),
          executionEpoch: this.executionEpoch,
        });
      } catch (error) {
        // The native session exists but the local commit failed: unknown.
        this.store.setStepStatus({
          operationId,
          role,
          status: "unknown",
          error: redact((error as Error).message),
          executionEpoch: this.executionEpoch,
        });
        this.store.setOperationStatus({
          operationId,
          status: "reconciliation_required",
          executionEpoch: this.executionEpoch,
        });
        this.store.updateInstanceStatus(project.projectId, "reconciliation_required");
        this.store.audit({
          projectId: project.projectId,
          operationId,
          event: "init.local_commit_failed",
          detail: { role, message: redact((error as Error).message) },
        });
        break;
      }
    }

    const finalOperation = this.store.getOperation(operationId);
    if (!finalOperation) throw new MaefError("NOT_FOUND", `operation ${operationId} not found`);
    const status = deriveStatus(finalOperation);
    this.store.setOperationStatus({ operationId, status, executionEpoch: this.executionEpoch });
    this.store.updateInstanceStatus(project.projectId, status);

    let binding = this.store.getActiveInstance(project.projectId);
    if (binding && status === "succeeded") {
      const digest = this.store.computeBindingDigest(operationId);
      this.store.updateInstanceBinding(project.projectId, digest);
      binding = this.store.getActiveInstance(project.projectId);
    }
    return { operation: this.store.getOperation(operationId)!, binding, reused: false };
  }

  /**
   * Converge an unconfirmed step by an exact read-back of its persisted id.
   *
   * The native create is never re-sent. The step only becomes `completed`
   * when the record exists and matches the role, the project directory and
   * the top-level shape. A missing record, a failed query or a mismatch keeps
   * the step unconfirmed: one "not found" never proves that the original
   * create request did not run.
   */
  private async convergeByReadBack(input: {
    operationId: string;
    project: Project;
    role: Role;
    step: RoleStep;
  }): Promise<boolean> {
    const { operationId, project, role, step } = input;
    const nativeSessionId = step.nativeSessionId;
    if (!nativeSessionId) {
      this.store.setStepStatus({
        operationId,
        role,
        status: "unknown",
        error: "intent has no persisted native session id; manual reconciliation required",
        executionEpoch: this.executionEpoch,
      });
      return false;
    }
    const owner = this.store.getOperation(operationId);
    if (!owner || owner.executionEpoch !== this.executionEpoch) {
      // Another execution epoch still owns the operation. Its state is not
      // rewritten here; recovery fences the previous epoch first.
      return false;
    }
    const agentName = agentForRole(role);
    let live: NativeSessionRef | null = null;
    try {
      live = await this.adapter.getSession(nativeSessionId);
    } catch (error) {
      this.store.setStepStatus({
        operationId,
        role,
        status: "unknown",
        error: `native read-back failed: ${redact((error as Error).message)}`,
        executionEpoch: this.executionEpoch,
      });
      return false;
    }
    if (!live) {
      this.store.setStepStatus({
        operationId,
        role,
        status: "unknown",
        error: "native session id was not found in the current data domain",
        executionEpoch: this.executionEpoch,
      });
      return false;
    }
    const problem = bindingProblem(live, {
      sessionId: nativeSessionId,
      agent: agentName,
      directory: project.root,
    });
    if (problem) {
      this.store.setStepStatus({
        operationId,
        role,
        status: "unknown",
        error: `native read-back does not match the intent: ${problem}`,
        executionEpoch: this.executionEpoch,
      });
      return false;
    }
    const existing = this.store.getActiveInstance(project.projectId)?.bindings ?? {};
    const holder = Object.entries(existing).find(([, bound]) => bound.sessionId === nativeSessionId);
    if (holder && holder[0] !== role) {
      // Another role already owns this native id. That is a real conflict and
      // the step stays pending: the id is never taken over.
      this.store.setStepStatus({
        operationId,
        role,
        status: "unknown",
        error: "native session id is already bound to another role",
        executionEpoch: this.executionEpoch,
      });
      return false;
    }
    if (holder) {
      // The binding of this very role already holds the id. That is not a
      // conflict: the local commit happened and the caller only learned about
      // it afterwards. The persisted binding is verified against the live
      // record - including the bounded evidence that was stored with it - and
      // the step is completed without creating anything again.
      const ownProblem = this.persistedBindingProblem(holder[1], live, {
        sessionId: nativeSessionId,
        agent: agentName,
        directory: project.root,
      });
      if (ownProblem) {
        this.store.setStepStatus({
          operationId,
          role,
          status: "unknown",
          error: `persisted binding does not match the native record: ${ownProblem}`,
          executionEpoch: this.executionEpoch,
        });
        return false;
      }
      try {
        this.store.markStepCompleted({
          operationId,
          role,
          sessionId: nativeSessionId,
          executionEpoch: this.executionEpoch,
        });
      } catch (error) {
        this.store.setStepStatus({
          operationId,
          role,
          status: "unknown",
          error: redact((error as Error).message),
          executionEpoch: this.executionEpoch,
        });
        return false;
      }
      this.store.audit({
        projectId: project.projectId,
        operationId,
        event: "init.converged_by_existing_binding",
        detail: { role, nativeSessionId },
      });
      return true;
    }
    try {
      this.store.commitSessionBinding({
        operationId,
        role,
        session: verifiedBinding(live, nativeSessionId),
        executionEpoch: this.executionEpoch,
      });
    } catch (error) {
      this.store.setStepStatus({
        operationId,
        role,
        status: "unknown",
        error: redact((error as Error).message),
        executionEpoch: this.executionEpoch,
      });
      return false;
    }
    this.store.audit({
      projectId: project.projectId,
      operationId,
      event: "init.converged_by_read_back",
      detail: { role, nativeSessionId },
    });
    return true;
  }

  /**
   * Compare an already persisted binding with the live native record.
   *
   * The persisted binding is the baseline: its bounded evidence (native
   * project id, creation time) was confirmed earlier, so a later record that
   * reports a different value is an observable change and keeps the step
   * pending.
   */
  private persistedBindingProblem(
    bound: NativeSessionRef,
    live: NativeSessionRef,
    intent: { sessionId: string; agent: string; directory: string },
  ): string | null {
    if (bound.sessionId !== intent.sessionId) {
      return "persisted binding id does not match the persisted session id";
    }
    if (bound.agent !== live.agent) {
      return "persisted binding agent differs from the native record";
    }
    if (!sameDirectory(bound.directory, live.directory)) {
      return "persisted binding directory differs from the native record";
    }
    if (bound.bindingStatus !== "verified") return "persisted binding is not verified";
    return bindingProblem(live, {
      ...intent,
      baseline: {
        nativeProjectId: bound.nativeProjectId ?? null,
        nativeCreatedAt: bound.nativeCreatedAt ?? null,
      },
    });
  }

  /** True when the persisted step is already in the `unknown` state. */
  private stepIsUnknown(operationId: string, role: Role): boolean {
    const operation = this.store.getOperation(operationId);
    return operation?.steps.find((step) => step.role === role)?.status === "unknown";
  }

  // ------------------------------------------------------------------ query

  getOperation(operationId: string): QueryResult {
    const operation = this.store.getOperation(operationId);
    if (!operation) throw new MaefError("NOT_FOUND", `operation ${operationId} not found`);
    const project = this.getProject(operation.projectId);
    this.checkProjectRoot(project);
    const binding = this.store.getActiveInstance(operation.projectId);
    if (!binding || binding.operationId !== operationId) {
      throw new MaefError("RECONCILIATION_REQUIRED", "operation has no matching active binding");
    }
    if (binding) {
      const badDigest = binding.bindingDigest && binding.bindingDigest !== this.store.computeBindingDigest(operationId);
      const entries = Object.entries(binding.bindings);
      // A binding is only trusted when it carries read-back evidence for the
      // id that was persisted with the intent. Legacy bindings without that
      // evidence stay pending reconciliation.
      const badShape = entries.some(([role, session]) => !rolesFor(operation.mode).includes(role as Role) ||
        !sameDirectory(session.directory, project.root) || session.agent !== agentForRole(role as Role) ||
        !!session.parentId || session.bindingStatus !== "verified") ||
        new Set(entries.map(([, session]) => session.sessionId)).size !== entries.length ||
        (operation.status === "succeeded" && entries.length !== rolesFor(operation.mode).length);
      const badSteps = operation.steps.some((step) => {
        if (step.status !== "completed") return false;
        const bound = binding.bindings[step.role];
        if (!bound) return true;
        if (!step.nativeSessionId) return true;
        return bound.sessionId !== step.nativeSessionId;
      });
      if (badDigest || badShape || badSteps || (operation.status === "succeeded" &&
        (!binding.bindingDigest || binding.status !== "succeeded"))) {
        this.store.updateInstanceStatus(project.projectId, "reconciliation_required");
        throw new MaefError("RECONCILIATION_REQUIRED", "persisted initialization outcome is not current binding verification; reconcile required");
      }
    }
    return { operation, binding };
  }

  getActiveInstance(projectId: string): InstanceBinding | null {
    return this.store.getActiveInstance(projectId);
  }

  /**
   * Verify persisted bindings against the native runtime.
   *
   * A step whose outcome is not confirmed is only converged by an exact
   * read-back of the id that was persisted with its intent. A session that
   * cannot be confirmed is reported as `reconciliation_required`; the Core
   * never guesses a replacement binding.
   */
  reconcile(projectId: string) {
    return this.exclusive(() => this.reconcileInternal(projectId));
  }

  private async reconcileInternal(projectId: string): Promise<{
    instance: InstanceBinding | null;
    verified: Record<string, boolean>;
    problems: string[];
  }> {
    const project = this.getProject(projectId);
    this.checkProjectRoot(project);
    const instance = this.store.getActiveInstance(projectId);
    if (!instance) {
      return { instance: null, verified: {}, problems: ["no active instance for project"] };
    }
    const verified: Record<string, boolean> = {};
    const problems: string[] = [];
    const operation = this.store.getOperation(instance.operationId);
    if (!operation) problems.push("active instance has no operation");

    // Converge unconfirmed steps by reading the persisted id back. No native
    // create is issued here: a step that cannot be confirmed stays pending.
    if (operation) {
      for (const step of operation.steps) {
        if (step.status === "unknown" || step.status === "in_progress") {
          const converged = await this.convergeByReadBack({
            operationId: operation.operationId,
            project,
            role: step.role,
            step,
          });
          if (!converged) problems.push(`${step.role}: step outcome is not confirmed`);
        }
      }
    }

    const current = this.store.getActiveInstance(projectId) ?? instance;
    const refreshed = this.store.getOperation(instance.operationId);
    for (const step of refreshed?.steps ?? []) {
      if (step.status === "completed" && !current.bindings[step.role]) {
        problems.push(`${step.role}: completed step has no binding`);
      }
    }
    if ((refreshed?.status === "succeeded" && !current.bindingDigest) ||
      (current.bindingDigest && current.bindingDigest !== this.store.computeBindingDigest(instance.operationId))) {
      problems.push("binding digest mismatch");
    }
    const ids = new Set<string>();
    for (const [role, session] of Object.entries(current.bindings)) {
      let live: NativeSessionRef | null = null;
      try {
        live = await this.adapter.getSession(session.sessionId);
      } catch (error) {
        live = null;
        problems.push(`${role}: native query failed (${redact((error as Error).message)})`);
      }
      const problem = live
        ? this.persistedBindingProblem(session, live, {
            sessionId: session.sessionId,
            agent: agentForRole(role as Role),
            directory: project.root,
          })
        : "native session not found";
      const ok =
        live !== null &&
        problem === null &&
        !ids.has(session.sessionId) &&
        session.bindingStatus === "verified" &&
        live.agent === session.agent &&
        sameDirectory(live.directory, session.directory);
      ids.add(session.sessionId);
      verified[role] = ok;
      if (!ok) problems.push(`${role}: native session could not be confirmed`);
    }

    const finalOperation = this.store.getOperation(instance.operationId);
    let finalStatus = finalOperation?.status;
    if (finalOperation) {
      const status = deriveStatus(finalOperation);
      finalStatus = status;
      if (status !== finalOperation.status && finalOperation.executionEpoch === this.executionEpoch) {
        this.store.setOperationStatus({
          operationId: finalOperation.operationId,
          status,
          executionEpoch: this.executionEpoch,
        });
      }
      if (problems.length === 0 && status === "succeeded") {
        this.store.updateInstanceBinding(projectId, this.store.computeBindingDigest(finalOperation.operationId));
      }
    }
    if (problems.length > 0) {
      this.store.updateInstanceStatus(projectId, "reconciliation_required");
    } else if (finalStatus === "succeeded") {
      // The original successful creation remains history. Explicit successful
      // live verification releases the current binding hold, not a new create.
      this.store.updateInstanceStatus(projectId, "succeeded");
    }
    return { instance: this.store.getActiveInstance(projectId), verified, problems };
  }

  /**
   * Explicit resume: continues only steps that are confirmed not successful.
   * Steps in `unknown` state are never retried automatically.
   */
  resume(operationId: string): Promise<InitializeResult> {
    return this.exclusive(() => this.resumeInternal(operationId));
  }

  private async resumeInternal(operationId: string): Promise<InitializeResult> {
    const operation = this.getOperation(operationId).operation;
    const project = this.getProject(operation.projectId);
    this.checkProjectRoot(project);
    const unknownStep = operation.steps.find((step) => step.status === "unknown" || step.status === "in_progress");
    if (unknownStep) {
      throw new MaefError(
        "RECONCILIATION_REQUIRED",
        "operation has an unknown step outcome; reconcile before resuming",
        { role: unknownStep.role },
      );
    }
    const failedStep = operation.steps.find((step) => step.status === "explicitly_failed");
    const pendingStep = operation.steps.find((step) => step.status === "not_started");
    if (!failedStep && !pendingStep) {
      return {
        operation,
        binding: this.store.getActiveInstance(operation.projectId),
        reused: true,
      };
    }
    // Take over the execution epoch for the explicitly-failed step. This is the
    // only path that transfers ownership; unknown steps never auto-resume.
    const checked = await this.reconcileInternal(operation.projectId);
    if (checked.problems.length) throw new MaefError("RECONCILIATION_REQUIRED", "existing bindings must be reconciled before resume");
    this.store.takeOverEpoch(operationId, this.executionEpoch, operation.executionEpoch);
    this.store.setStepStatus({
      operationId,
      role: (failedStep ?? pendingStep)!.role,
      status: "not_started",
      error: null,
      executionEpoch: this.executionEpoch,
    });
    this.store.setOperationStatus({
      operationId,
      status: "in_progress",
      executionEpoch: this.executionEpoch,
    });
    this.store.updateInstanceStatus(operation.projectId, "in_progress");
    return this.executeOperation({
      operationId,
      project,
      mode: operation.mode,
      roles: operation.steps.map((step) => step.role),
    });
  }

  /**
   * Recover operations left in flight by a previous Core process.
   *
   * Conservative: any step that was in progress (or any operation that was
   * in progress/partial) becomes reconciliation_required with its steps marked
   * unknown, because we cannot prove the external call did not take effect.
   * The new epoch does not take ownership of them silently.
   */
  recoverStaleOperations(): void {
    for (const project of this.store.listProjects()) {
      const operations = this.store.listUnconfirmedOperations(project.projectId);
      for (const operation of operations) {
        if (operation.executionEpoch === this.executionEpoch) continue;
        this.store.transaction(() => {
        this.store.takeOverEpoch(operation.operationId, this.executionEpoch, operation.executionEpoch);
        for (const step of operation.steps) {
          if (step.status === "in_progress") {
            this.store.setStepStatus({
              operationId: operation.operationId,
              role: step.role,
              status: "unknown",
              error: "Core restarted before the step completed",
              executionEpoch: this.executionEpoch,
            });
          }
        }
        this.store.setOperationStatus({
          operationId: operation.operationId,
          status: deriveStatus(this.store.getOperation(operation.operationId)!),
          executionEpoch: this.executionEpoch,
        });
        this.store.updateInstanceStatus(project.projectId, this.store.getOperation(operation.operationId)!.status);
        if (this.store.getOperation(operation.operationId)!.status === "succeeded") {
          this.store.updateInstanceBinding(project.projectId, this.store.computeBindingDigest(operation.operationId));
        }
        this.store.audit({
          projectId: project.projectId,
          operationId: operation.operationId,
          event: "init.recovered_after_restart",
          detail: { previousEpoch: operation.executionEpoch, newEpoch: this.executionEpoch },
        });
        });
      }
    }
  }

  // ------------------------------------------------------------------- info

  info(): {
    storeId: string;
    executionEpoch: string;
    schemaVersion: number;
    adapter: {
      name: string;
      version: string;
      datastoreIdentity: { status: "unproven"; detail?: string };
    };
  } {
    const identity = this.store.storeIdentity();
    const description = this.adapter.describe();
    return {
      storeId: identity.storeId,
      executionEpoch: this.executionEpoch,
      schemaVersion: this.store.schemaVersion(),
      adapter: {
        name: description.name,
        version: description.version,
        datastoreIdentity: description.datastoreIdentity,
      },
    };
  }
}

/** The native agent that carries a MAEF role. */
export function agentForRole(role: Role): string {
  return role === SIMPLE_ROLE ? "build" : role;
}

/**
 * Compare a native directory with the registered project root.
 *
 * Both sides are canonicalized first: the native runtime may report a
 * canonical form of the same directory.
 */
export function sameDirectory(left: string, right: string): boolean {
  if (!left || !right) return false;
  return canonicalize(left) === canonicalize(right);
}

/**
 * Check a native record against the intent that created it.
 *
 * Returns a human readable problem, or null when the record is consistent.
 * A duplicate id create answers with the pre-existing record, so the returned
 * object must be compared instead of being taken at face value.
 *
 * `intent.baseline` carries the bounded evidence that was persisted with an
 * earlier confirmation. When a baseline value exists and is not empty, the
 * later record must report the same value: a changed or vanished project id or
 * creation time is an observable change and keeps the binding pending
 * reconciliation. Without a baseline (the first unknown create has none) no
 * value is invented.
 */
export function bindingProblem(
  session: NativeSessionRef,
  intent: {
    sessionId: string;
    agent: string;
    directory: string;
    baseline?: { nativeProjectId?: string | null; nativeCreatedAt?: string | null } | null;
  },
): string | null {
  if (!session.sessionId) return "native record has no session id";
  if (session.sessionId !== intent.sessionId) {
    return "native record id does not match the persisted session id";
  }
  if (!session.agent) return "native record reports no agent";
  if (session.agent !== intent.agent) return "native record agent does not match the role";
  if (!session.directory) return "native record reports no directory";
  if (!sameDirectory(session.directory, intent.directory)) {
    return "native record directory does not match the project";
  }
  if (session.parentId) return "native record is not a top-level session";
  const baseline = intent.baseline ?? null;
  if (baseline) {
    const baselineProjectId = baseline.nativeProjectId ?? null;
    if (baselineProjectId) {
      if (!session.nativeProjectId) return "native record no longer reports the project id";
      if (session.nativeProjectId !== baselineProjectId) {
        return "native record project id changed";
      }
    }
    const baselineCreatedAt = baseline.nativeCreatedAt ?? null;
    if (baselineCreatedAt) {
      if (!session.nativeCreatedAt) return "native record no longer reports the creation time";
      if (session.nativeCreatedAt !== baselineCreatedAt) {
        return "native record creation time changed";
      }
    }
  }
  return null;
}

/** Build the persisted binding from a record that passed the verification. */
export function verifiedBinding(session: NativeSessionRef, sessionId: string): NativeSessionRef {
  return {
    sessionId,
    agent: session.agent,
    directory: session.directory,
    parentId: session.parentId ?? null,
    nativeProjectId: session.nativeProjectId ?? null,
    nativeCreatedAt: session.nativeCreatedAt ?? null,
    bindingStatus: "verified",
  };
}

export function requestDigestOf(mode: Mode, content: Record<string, unknown>): string {
  return sha256(stableStringify({ mode, content }));
}

export function rolesFor(mode: Mode): Role[] {
  return mode === "simple" ? [SIMPLE_ROLE] : [...TEAM_ROLES];
}

export function validateMode(mode: unknown): Mode {
  if (typeof mode !== "string" || !(MODES as readonly string[]).includes(mode)) {
    throw new MaefError("INVALID_INPUT", "mode must be one of simple|team", { mode });
  }
  return mode as Mode;
}

/**
 * Derive the operation status from its steps.
 *
 * `unknown` wins over `partial`: an unknown external outcome must never be
 * resumed automatically.
 */
export function deriveStatus(operation: InitializationOperation): OperationStatus {
  const statuses = operation.steps.map((step) => step.status);
  if (statuses.length === 0) return "failed";
  if (statuses.every((status) => status === "completed")) return "succeeded";
  if (statuses.some((status) => status === "unknown")) return "reconciliation_required";
  if (statuses.some((status) => status === "in_progress")) return "in_progress";
  if (statuses.some((status) => status === "completed")) {
    const remaining = statuses.filter((status) => status === "explicitly_failed");
    return remaining.length > 0 ? "partial" : "in_progress";
  }
  if (statuses.some((status) => status === "explicitly_failed")) return "failed";
  return "pending";
}

/**
 * Canonicalize a path, following symlinks and junctions to the real path.
 *
 * Windows gives a directory two names: the long one (`C:\Users\runneradmin`)
 * and the short one (`C:\Users\RUNNER~1`). Both name the same place. The
 * native resolver expands the short name into the long one, so the same
 * directory would look like two different ones and a project that was
 * registered under one name would look like it had moved. The resolver that
 * follows the links and keeps the name as the caller wrote it is used
 * instead: a junction is still resolved, a short name is still the same
 * place.
 */
export function canonicalize(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

/** True when two paths name the same place on a file system without case. */
function samePlace(left: string, right: string): boolean {
  return left === right || left.toLowerCase() === right.toLowerCase();
}

/**
 * True when `child` is inside `parent` (canonical paths, no prefix tricks).
 *
 * Both paths are canonicalized first: the short name and the long name of a
 * Windows directory are the same place, and a child that was written with
 * one of them is inside a parent that was written with the other one.
 */
export function isWithin(child: string, parent: string): boolean {
  const normalizedChild = trimSeparator(canonicalize(child));
  const normalizedParent = trimSeparator(canonicalize(parent));
  if (samePlace(normalizedChild, normalizedParent)) return true;
  const prefix = normalizedParent.endsWith("\\") || normalizedParent.endsWith("/")
    ? normalizedParent
    : `${normalizedParent}\\`;
  const lowerChild = normalizedChild.toLowerCase();
  const lowerPrefix = prefix.toLowerCase();
  const lowerParent = normalizedParent.toLowerCase();
  return lowerChild.startsWith(lowerPrefix) || lowerChild.startsWith(`${lowerParent}/`);
}

/** Remove the separator at the end of a path, when there is one. */
function trimSeparator(path: string): string {
  return path.endsWith("\\") || path.endsWith("/") ? path.slice(0, -1) : path;
}

/** Strip obvious secret material from messages before persisting. */
export function redact(message: string): string {
  return message
    .replace(/(password|token|secret|authorization|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .slice(0, 500);
}

/**
 * Decide whether a native error proves that nothing was created.
 *
 * Only an explicit rejection from the runtime (HTTP 4xx) is a confirmed
 * failure. Timeouts, aborts and connection errors leave the outcome unknown
 * and must not be retried automatically.
 */
export function isConfirmedFailure(error: unknown): boolean {
  if (error instanceof MaefError) {
    if (error.code === "CAPABILITY_UNAVAILABLE") return false;
    if (error.code === "INVALID_INPUT" || error.code === "FORBIDDEN") return true;
    const status = error.details?.status;
    if (typeof status === "number") return status >= 400 && status < 500;
    return false;
  }
  return false;
}
