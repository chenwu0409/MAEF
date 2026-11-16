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
  type OperationStatus,
  type Project,
  type QueryResult,
  type Role,
  type SessionAdapter,
} from "./types.js";
import { newId, sha256, stableStringify } from "./util.js";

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
      throw new MaefError("PATH_INVALID" as never, "root does not exist", { root: canonical });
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

  // ---------------------------------------------------------- initialization

  /**
   * Initialize a project instance.
   *
   * De-duplication happens at three levels: the request key, the project's
   * unique active instance slot and the transaction that claims it. Different
   * request keys for the same project and mode therefore never create a second
   * instance.
   */
  async initialize(input: InitializeInput): Promise<InitializeResult> {
    const mode = validateMode(input.mode);
    if (!input.clientRequestId || typeof input.clientRequestId !== "string") {
      throw new MaefError("INVALID_INPUT", "client_request_id must be a non-empty string");
    }
    const project = this.getProject(input.projectId);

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
        return {
          operation: existingOperation,
          binding: this.store.getActiveInstance(project.projectId),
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
        return { operation, binding: active, reused: true };
      }
    }

    const roles = rolesFor(mode);
    const operationId = newId("op");
    const claimed = this.store.claimActiveSlot({
      projectId: project.projectId,
      mode,
      operationId,
      status: "in_progress",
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

    try {
      // Intent first: operation + step rows + request key are persisted before
      // any native call. A crash after this point leaves an unconfirmed intent.
      this.store.createOperationWithIntents({
        operationId,
        projectId: project.projectId,
        mode,
        clientRequestId: input.clientRequestId,
        requestDigest,
        executionEpoch: this.executionEpoch,
        roles,
      });
    } catch (error) {
      // Local commit failed: the intent may or may not exist. Mark unknown
      // rather than assuming the native call never happened.
      this.store.updateInstanceStatus(project.projectId, "reconciliation_required");
      this.store.audit({
        projectId: project.projectId,
        operationId,
        event: "init.intent_commit_failed",
        detail: { message: (error as Error).message },
      });
      throw new MaefError(
        "RECONCILIATION_REQUIRED",
        "failed to persist the initialization intent; outcome is unknown and must be reconciled",
        { projectId: project.projectId, operationId },
      );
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
   * Steps that are already `completed` are never repeated. Steps that are
   * `unknown` are never retried automatically.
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
      if (step.status === "unknown") {
        // Unknown outcome blocks the operation; never auto-resend.
        this.store.setOperationStatus({
          operationId,
          status: "reconciliation_required",
          executionEpoch: this.executionEpoch,
        });
        this.store.updateInstanceStatus(project.projectId, "reconciliation_required");
        break;
      }
      if (step.status === "explicitly_failed") {
        // Only an explicit resume may continue past a confirmed failure.
        break;
      }

      this.store.setStepStatus({
        operationId,
        role,
        status: "in_progress",
        executionEpoch: this.executionEpoch,
      });

      let session;
      try {
        session = await this.adapter.createTopLevelSession({
          directory: project.root,
          agent: role === SIMPLE_ROLE ? "build" : role,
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

      if (session.parentId) {
        this.store.setStepStatus({
          operationId,
          role,
          status: "explicitly_failed",
          error: "native session has a parent; top-level role session required",
          executionEpoch: this.executionEpoch,
        });
        continue;
      }

      try {
        this.store.commitSessionBinding({
          operationId,
          role,
          session,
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

  // ------------------------------------------------------------------ query

  getOperation(operationId: string): QueryResult {
    const operation = this.store.getOperation(operationId);
    if (!operation) throw new MaefError("NOT_FOUND", `operation ${operationId} not found`);
    return { operation, binding: this.store.getActiveInstance(operation.projectId) };
  }

  getActiveInstance(projectId: string): InstanceBinding | null {
    return this.store.getActiveInstance(projectId);
  }

  /**
   * Verify persisted bindings against the native runtime.
   *
   * A session that cannot be confirmed is reported as `reconciliation_required`;
   * the Core never guesses a replacement binding.
   */
  async reconcile(projectId: string): Promise<{
    instance: InstanceBinding | null;
    verified: Record<string, boolean>;
    problems: string[];
  }> {
    const instance = this.store.getActiveInstance(projectId);
    if (!instance) {
      return { instance: null, verified: {}, problems: ["no active instance for project"] };
    }
    const verified: Record<string, boolean> = {};
    const problems: string[] = [];
    for (const [role, session] of Object.entries(instance.bindings)) {
      let live;
      try {
        live = await this.adapter.getSession(session.sessionId);
      } catch (error) {
        live = null;
        problems.push(`${role}: native query failed (${redact((error as Error).message)})`);
      }
      const ok =
        live !== null &&
        live.sessionId === session.sessionId &&
        live.directory === session.directory &&
        live.dataInstanceId === session.dataInstanceId;
      verified[role] = ok;
      if (!ok) problems.push(`${role}: native session could not be confirmed`);
    }
    if (problems.length > 0) {
      this.store.updateInstanceStatus(projectId, "reconciliation_required");
    }
    return { instance, verified, problems };
  }

  /**
   * Explicit resume: continues only steps that are confirmed not successful.
   * Steps in `unknown` state are never retried automatically.
   */
  async resume(operationId: string): Promise<InitializeResult> {
    const operation = this.store.getOperation(operationId);
    if (!operation) throw new MaefError("NOT_FOUND", `operation ${operationId} not found`);
    const project = this.getProject(operation.projectId);
    const unknownStep = operation.steps.find((step) => step.status === "unknown");
    if (unknownStep) {
      throw new MaefError(
        "RECONCILIATION_REQUIRED",
        "operation has an unknown step outcome; reconcile before resuming",
        { role: unknownStep.role },
      );
    }
    const failedStep = operation.steps.find((step) => step.status === "explicitly_failed");
    if (!failedStep) {
      return {
        operation,
        binding: this.store.getActiveInstance(operation.projectId),
        reused: true,
      };
    }
    // Explicitly failed steps may be retried; the user asked for it.
    this.store.setStepStatus({
      operationId,
      role: failedStep.role,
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

  // ------------------------------------------------------------------- info

  info(): {
    storeId: string;
    executionEpoch: string;
    schemaVersion: number;
    adapter: { name: string; version: string; dataInstanceId: string };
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
        dataInstanceId: description.dataInstanceId,
      },
    };
  }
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
  if (statuses.every((status) => status === "explicitly_failed")) return "failed";
  return "in_progress";
}

/** Canonicalize a path, following symlinks and junctions to the real path. */
export function canonicalize(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync.native(absolute);
  } catch {
    return absolute;
  }
}

/** True when `child` is inside `parent` (canonical paths, no prefix tricks). */
export function isWithin(child: string, parent: string): boolean {
  const normalizedChild = child.endsWith("\\") || child.endsWith("/") ? child.slice(0, -1) : child;
  const normalizedParent = parent.endsWith("\\") || parent.endsWith("/") ? parent.slice(0, -1) : parent;
  if (normalizedChild === normalizedParent) return true;
  const prefix = normalizedParent.endsWith("\\") || normalizedParent.endsWith("/")
    ? normalizedParent
    : `${normalizedParent}\\`;
  return normalizedChild.startsWith(prefix) || normalizedChild.startsWith(`${normalizedParent}/`);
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
