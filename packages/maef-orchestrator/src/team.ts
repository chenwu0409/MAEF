/**
 * The initialization of a team of three roles.
 *
 * The owner of a task approves it and starts one entry point. The team
 * of the run is then made by the host: three independent top-level
 * sessions, one for the Orchestrator, one for the Builder and one for the
 * Guardian. The owner does not create them, does not copy session ids
 * and does not carry messages between the roles.
 *
 * The rules of the initialization:
 *
 * - The id of every session is decided by the host and is the same in
 *   every attempt. The runtime of OpenCode 2.3.0 answers a create with an
 *   id that it already holds with the record it holds, so a repeated
 *   attempt does not create a second session.
 * - The intent to create a session is written before the runtime is
 *   called. A restart finds the intent and does not create anything
 *   again.
 * - A binding is only ready when it was read back and the read-back
 *   matched what the host expected: the same id, a top-level session, the
 *   directory of the project, the model and the permission policy.
 * - An attempt whose outcome is unknown is never repeated blindly. The
 *   host reads the session back; the session that is there decides
 *   whether the binding is ready or whether the run stops.
 * - The three sessions are independent. They are three top-level
 *   sessions and not a parent with two children.
 */

import { createHash } from "node:crypto";
import { join } from "node:path";
import { CoreInstanceLock } from "@maef/core";
import { WORK_LOOP_ROLES, type NativeBindingProof, type RoleBinding, type WorkLoopRole } from "./types.js";

/** One rule of the permission policy of a session. */
export interface PermissionRule {
  readonly action: string;
  readonly resource: string;
  readonly effect: string;
}

/** What the runtime says about one session. */
export interface NativeSessionFacts {
  readonly sessionId: string;
  /** The session this one is a child of, when it is a child. */
  readonly parentId: string | null;
  readonly directory: string;
  readonly agent: string;
  readonly model?: { readonly providerId: string; readonly modelId: string };
  readonly permissions?: readonly PermissionRule[];
  readonly createdAt?: string | null;
}

/** The runtime the host creates and reads the sessions of. */
export interface NativeSessionGateway {
  /**
   * Create one top-level session under the id the host chose.
   *
   * The call is never repeated: a lost answer does not prove that the
   * session was not created.
   */
  create(input: {
    readonly sessionId: string;
    readonly directory: string;
    readonly agent: string;
    readonly title: string;
    readonly model: { readonly providerId: string; readonly modelId: string };
    readonly permissions: readonly PermissionRule[];
  }): Promise<NativeSessionFacts>;
  /** Read one session back, or null when the runtime does not hold it. */
  read(sessionId: string): Promise<NativeSessionFacts | null>;
}

/** What a team of three roles looks like. */
export interface TeamSpec {
  /** The key of the team; the same key names the same team. */
  readonly teamKey: string;
  /** The directory of the project the sessions work in. */
  readonly directory: string;
  /** The agent of every role, as the runtime names them. */
  readonly agents: Readonly<Record<WorkLoopRole, string>>;
  /** The title of every role; a default is used when it is not given. */
  readonly titles?: Partial<Record<WorkLoopRole, string>>;
  /** The model of every session of the team. */
  readonly model: { readonly providerId: string; readonly modelId: string };
  readonly roleModels?: Readonly<Record<WorkLoopRole, { readonly providerId: string; readonly modelId: string }>>;
  /** The permission policy of every session of the team. */
  readonly permissions: readonly PermissionRule[];
  /**
   * The permission policy of the sessions that differ from the others.
   *
   * A team whose roles may do different things carries one policy per
   * role here. The policy of the team is the policy of every role that is
   * not named in this record.
   */
  readonly rolePermissions?: Partial<Record<WorkLoopRole, readonly PermissionRule[]>>;
}

export interface EnsureTeamOptions {
  readonly spec: TeamSpec;
  /** The store that keeps the bindings of the team. */
  readonly bindings: BindingStore;
  readonly gateway: NativeSessionGateway;
  /** The clock of the host. */
  readonly clock?: () => number;
}

/** The store of the bindings of a team. */
export interface BindingStore {
  getBinding(teamKey: string, role: WorkLoopRole): BindingRecordLike | null;
  putBinding(record: {
    readonly teamKey: string;
    readonly role: WorkLoopRole;
    readonly sessionId: string;
    readonly state: "planned" | "creating" | "ready" | "unknown" | "conflict" | "recheck";
    readonly directory?: string;
    readonly agent?: string;
    readonly model?: string;
    readonly evidence?: readonly string[];
  }): BindingRecordLike;
}

/** The part of a binding the team needs. */
export interface BindingRecordLike {
  readonly teamKey: string;
  readonly role: WorkLoopRole;
  readonly sessionId: string;
  readonly state: "planned" | "creating" | "ready" | "unknown" | "conflict" | "recheck";
  readonly evidence: readonly string[];
  /** The directory of the session, when the binding knows it. */
  readonly directory?: string;
  /** The agent of the session, when the binding knows it. */
  readonly agent?: string;
  /** The model of the session, when the binding knows it. */
  readonly model?: string;
}

export type EnsureTeamOutcome = "ready" | "reused" | "conflict" | "unknown";

export interface EnsureTeamResult {
  /** Whether the team may be used for a run. */
  readonly ok: boolean;
  readonly outcome: EnsureTeamOutcome;
  /** The bindings of the three roles; empty when the team is not ready. */
  readonly bindings: readonly RoleBinding[];
  /** What stopped the team, when it is not ready. */
  readonly problems: readonly string[];
  /** What the host saw and checked. */
  readonly evidence: readonly string[];
}

/**
 * The id of the session of one role of one team.
 *
 * The id is derived from the key of the team and the role, so that every
 * attempt of the same team asks for the same session. The runtime of
 * OpenCode 2.3.0 answers a create with an id that it already holds with
 * the record that it holds, so the attempt is idempotent.
 */
export function sessionIdOf(teamKey: string, role: WorkLoopRole): string {
  const digest = createHash("sha256").update(`${teamKey}|${role}`).digest("hex");
  return `ses_maef_${digest.slice(0, 24)}`;
}

/**
 * The file of the lease of a team.
 *
 * The lease does not live in the directory of the run: the sessions of a
 * team are the same whichever directory of the run a host uses, and two
 * hosts must not drive them at the same time. The lease therefore lives
 * in the directory of the **state of the runtime** and is named after the
 * team.
 *
 * The state of the runtime is the project directory itself unless a host
 * names another one; a run that keeps the code of the product apart from
 * MAEF puts the lease outside of the code, and the lease then has the
 * same meaning as before: one host drives the sessions of a team at a
 * time.
 */
export function teamLeasePath(projectDir: string, teamKey: string): string {
  const digest = createHash("sha256").update(`team|${teamKey}`).digest("hex").slice(0, 32);
  return join(projectDir, ".maef", "work", "teams", `${digest}.lock`);
}

/**
 * The lease of a team: one host drives the sessions of a team at a time.
 *
 * The lease is held by the operating system: it is released when the
 * process dies and it is never removed because a process id is gone. A
 * host that cannot take the lease drives nothing: it creates no session
 * and it sends no dispatch.
 */
export class TeamLease {
  private released = false;

  private constructor(private readonly lock: CoreInstanceLock) {}

  /** Take the lease of a team, or null when another host holds it. */
  static acquire(projectDir: string, teamKey: string): TeamLease | null {
    const lock = CoreInstanceLock.tryAcquire(teamLeasePath(projectDir, teamKey));
    if (!lock) return null;
    return new TeamLease(lock);
  }

  /** Give the lease back. */
  release(): void {
    if (this.released) return;
    this.released = true;
    this.lock.dispose();
  }
}

/**
 * Check one session of the runtime against what the host expected.
 *
 * The check is the proof of the binding: a session that is a child of
 * another one, a session of another directory, another model or another
 * permission policy is not the session the host asked for.
 */
export function verifyNativeBinding(
  facts: NativeSessionFacts,
  expected: {
    readonly sessionId: string;
    readonly directory: string;
    readonly agent: string;
    readonly model: { readonly providerId: string; readonly modelId: string };
    readonly permissions: readonly PermissionRule[];
  },
): { readonly ok: boolean; readonly problems: readonly string[]; readonly evidence: readonly string[] } {
  const problems: string[] = [];
  const evidence: string[] = [];
  evidence.push(`the session ${facts.sessionId} was read back`);
  if (facts.sessionId !== expected.sessionId) {
    problems.push(`the session ${facts.sessionId} is not the session ${expected.sessionId}`);
  }
  if (facts.parentId !== null && facts.parentId !== undefined && facts.parentId !== "") {
    problems.push(`the session ${facts.sessionId} is a child of the session ${facts.parentId}`);
    evidence.push(`the session has the parent ${facts.parentId}`);
  } else {
    evidence.push("the session is a top-level session");
  }
  if (!samePath(facts.directory, expected.directory)) {
    problems.push(
      `the session ${facts.sessionId} works in ${facts.directory} and not in ${expected.directory}`,
    );
  } else {
    evidence.push(`the session works in ${facts.directory}`);
  }
  if (expected.agent !== "" && facts.agent !== expected.agent) {
    problems.push(`the session ${facts.sessionId} runs the agent ${facts.agent} and not ${expected.agent}`);
  }
  if (!facts.model) {
    problems.push(`the runtime does not say which model the session ${facts.sessionId} runs`);
  } else if (
    facts.model.providerId !== expected.model.providerId ||
    facts.model.modelId !== expected.model.modelId
  ) {
    problems.push(
      `the session ${facts.sessionId} runs the model ${facts.model.providerId}/${facts.model.modelId} and not ${expected.model.providerId}/${expected.model.modelId}`,
    );
  } else {
    evidence.push(`the session runs the model ${facts.model.providerId}/${facts.model.modelId}`);
  }
  if (!facts.permissions) {
    problems.push(`the runtime does not say which permissions the session ${facts.sessionId} has`);
  } else if (!samePolicy(facts.permissions, expected.permissions)) {
    problems.push(`the session ${facts.sessionId} does not carry the permission policy of the host`);
  } else {
    evidence.push("the session carries the permission policy of the host");
  }
  return { ok: problems.length === 0, problems, evidence };
}

/**
 * Make the team of a run, or find out that it cannot be made.
 *
 * The three roles are made one after the other. The first role that
 * cannot be bound stops the team: a run with two roles is not a run.
 *
 * The rule that keeps a team of one session per role is the rule of the
 * intent:
 *
 * - a binding that was checked is read back and never created again;
 * - a binding whose intent is on disk is read back first, so that a
 *   restart never creates a session that the runtime already holds;
 * - only a session that the runtime does not hold is created, and the
 *   id of that session is decided by the host, so that a repeated
 *   attempt asks for the same session and not for a second one;
 * - a create that may have reached the runtime is never repeated. The
 *   host tells a binding that was not attempted from one that may have
 *   been: only the first one may lead to a create, and the second one
 *   needs a decision of a human before it may be tried again.
 */
export async function ensureTeam(options: EnsureTeamOptions): Promise<EnsureTeamResult> {
  const { spec, bindings, gateway } = options;
  const now = options.clock ?? (() => Date.now());
  const problems: string[] = [];
  const evidence: string[] = [];
  const ready: RoleBinding[] = [];

  for (const role of WORK_LOOP_ROLES) {
    const selectedModel = spec.roleModels?.[role] ?? spec.model;
    const sessionId = sessionIdOf(spec.teamKey, role);
    const expected = {
      sessionId,
      directory: spec.directory,
      agent: spec.agents[role] ?? "",
      model: selectedModel,
      permissions: spec.rolePermissions?.[role] ?? spec.permissions,
    };
    const existing = bindings.getBinding(spec.teamKey, role);
    const history = existing?.evidence ?? [];
    if (existing && existing.sessionId !== sessionId) {
      const problem = `the persisted binding of the ${role} names the session ${existing.sessionId} and not ${sessionId}`;
      problems.push(problem);
      evidence.push(problem);
      bindings.putBinding({
        teamKey: spec.teamKey,
        role,
        sessionId: existing.sessionId,
        state: "conflict",
        evidence: [...existing.evidence, problem],
      });
      return { ok: false, outcome: "conflict", bindings: [], problems, evidence };
    }

    if (existing && existing.state === "conflict") {
      // A conflict is not repaired by the host: a human decides.
      const problem = `the persisted binding of the ${role} is a conflict and may not be bound again by the host`;
      problems.push(problem);
      evidence.push(problem);
      return { ok: false, outcome: "conflict", bindings: [], problems, evidence };
    }

    if (existing) {
      // The binding is on disk. The host reads the session back; it does
      // not create anything before it knows what the runtime holds.
      const facts = await gateway.read(sessionId);
      if (facts !== null) {
        const checked = verifyNativeBinding(facts, expected);
        evidence.push(...checked.evidence);
        if (!checked.ok) {
          problems.push(...checked.problems);
          // The conflict is written down with everything that was known
          // before it and with the reason of the conflict: the evidence
          // of the binding is never erased.
          bindings.putBinding({
            teamKey: spec.teamKey,
            role,
            sessionId,
            state: "conflict",
            directory: facts.directory,
            agent: facts.agent,
            model: modelText(facts),
            evidence: conflictEvidence(history, checked),
          });
          return { ok: false, outcome: "conflict", bindings: [], problems, evidence };
        }
        evidence.push(`the session ${sessionId} of the ${role} was found by the read-back`);
        bindings.putBinding({
          teamKey: spec.teamKey,
          role,
          sessionId,
          state: "ready",
          directory: facts.directory,
          agent: facts.agent,
          model: modelText(facts),
          evidence: [...history, ...checked.evidence],
        });
        ready.push(bindingOf(sessionId, role, facts, checked.evidence, now()));
        continue;
      }
      if (existing.state === "ready") {
        const problem = `the session ${sessionId} of the ${role} cannot be read back`;
        problems.push(problem);
        evidence.push(problem);
        bindings.putBinding({
          teamKey: spec.teamKey,
          role,
          sessionId,
          state: "conflict",
          evidence: [...existing.evidence, problem],
        });
        return { ok: false, outcome: "conflict", bindings: [], problems, evidence };
      }
      if (existing.state === "recheck") {
        // A human decided that the host may look at the session that is
        // already there. It did not decide that the host may create one:
        // the session is gone, so the binding stays blocked and the
        // runtime is not asked for anything.
        const problem = `the session ${sessionId} of the ${role} is gone and a human approved that the session that is already there may be looked at again; the host does not create it`;
        problems.push(problem);
        evidence.push(problem);
        bindings.putBinding({
          teamKey: spec.teamKey,
          role,
          sessionId,
          state: "recheck",
          directory: existing.directory ?? spec.directory,
          agent: existing.agent ?? expected.agent,
          model: existing.model ?? `${selectedModel.providerId}/${selectedModel.modelId}`,
          evidence: [...history, problem],
        });
        return { ok: false, outcome: "unknown", bindings: [], problems, evidence };
      }
      if (existing.state !== "planned") {
        // The create of this binding may already have reached the
        // runtime. A read-back that shows nothing does not prove that the
        // create did not happen: the host may not create the session
        // again on its own. Only a decision of a human may try it once
        // more.
        const problem = `the create of the session ${sessionId} of the ${role} may have reached the runtime and the read-back shows no session; the host does not create it again`;
        problems.push(problem);
        evidence.push(problem);
        bindings.putBinding({
          teamKey: spec.teamKey,
          role,
          sessionId,
          state: "unknown",
          directory: existing.directory ?? spec.directory,
          agent: existing.agent ?? expected.agent,
          model: existing.model ?? `${selectedModel.providerId}/${selectedModel.modelId}`,
          evidence: [...existing.evidence, problem],
        });
        return { ok: false, outcome: "unknown", bindings: [], problems, evidence };
      }
      // The binding was planned and the runtime does not hold the
      // session: the create was never attempted, and the host may make
      // it now.
      evidence.push(`the session ${sessionId} of the ${role} is not held by the runtime`);
    }

    // The intent is written before the runtime is called, in two steps:
    // "planned" says that nothing was attempted, "creating" says that
    // the call may have reached the runtime. A restart finds "planned"
    // and may create the session; it finds "creating" and does not.
    bindings.putBinding({
      teamKey: spec.teamKey,
      role,
      sessionId,
      state: "planned",
      directory: spec.directory,
      agent: expected.agent,
      model: `${selectedModel.providerId}/${selectedModel.modelId}`,
      evidence: [...history, `the host intends to bind the ${role} to the session ${sessionId}`],
    });
    bindings.putBinding({
      teamKey: spec.teamKey,
      role,
      sessionId,
      state: "creating",
      directory: spec.directory,
      agent: expected.agent,
      model: `${selectedModel.providerId}/${selectedModel.modelId}`,
      evidence: [
        ...history,
        `the host is about to create the session ${sessionId} of the ${role}`,
        "the outcome of this create may be unknown and is never repeated by the host",
      ],
    });

    let created: NativeSessionFacts | null = null;
    let failure: string | null = null;
    try {
      created = await gateway.create({
        sessionId,
        directory: spec.directory,
        agent: expected.agent,
        title: spec.titles?.[role] ?? `MAEF ${role}`,
        model: selectedModel,
        permissions: spec.rolePermissions?.[role] ?? spec.permissions,
      });
    } catch (error) {
      failure = String((error as Error | undefined)?.message ?? error);
    }

    if (created === null) {
      // The answer of the runtime was lost or refused. The session may
      // exist all the same: the host reads it back instead of creating
      // it again.
      const facts = await gateway.read(sessionId);
      if (facts === null) {
        const problem = `the session ${sessionId} of the ${role} is not known and the runtime did not answer: ${failure ?? "unknown reason"}`;
        problems.push(problem);
        evidence.push(problem);
        bindings.putBinding({
          teamKey: spec.teamKey,
          role,
          sessionId,
          state: "unknown",
          directory: spec.directory,
          agent: expected.agent,
          model: `${selectedModel.providerId}/${selectedModel.modelId}`,
          evidence: [`the create of the session ${sessionId} did not answer: ${failure ?? "unknown reason"}`],
        });
        return { ok: false, outcome: "unknown", bindings: [], problems, evidence };
      }
      const checked = verifyNativeBinding(facts, expected);
      evidence.push(...checked.evidence);
      if (!checked.ok) {
        problems.push(...checked.problems);
        bindings.putBinding({
          teamKey: spec.teamKey,
          role,
          sessionId,
          state: "conflict",
          directory: facts.directory,
          agent: facts.agent,
          model: modelText(facts),
          evidence: conflictEvidence(history, checked),
        });
        return { ok: false, outcome: "conflict", bindings: [], problems, evidence };
      }
      evidence.push(`the session ${sessionId} of the ${role} was found by the read-back`);
      bindings.putBinding({
        teamKey: spec.teamKey,
        role,
        sessionId,
        state: "ready",
        directory: facts.directory,
        agent: facts.agent,
        model: modelText(facts),
        evidence: [...history, ...checked.evidence],
      });
      ready.push(bindingOf(sessionId, role, facts, checked.evidence, now()));
      continue;
    }

    // The runtime answered. The host reads the session back anyway: the
    // answer of a create is not the proof of the binding.
    const facts = await gateway.read(sessionId);
    if (facts === null) {
      const problem = `the session ${sessionId} of the ${role} cannot be read back`;
      problems.push(problem);
      evidence.push(problem);
      bindings.putBinding({
        teamKey: spec.teamKey,
        role,
        sessionId,
        state: "unknown",
        directory: spec.directory,
        agent: expected.agent,
        model: `${selectedModel.providerId}/${selectedModel.modelId}`,
        evidence: [...history, problem],
      });
      return { ok: false, outcome: "unknown", bindings: [], problems, evidence };
    }
    const checked = verifyNativeBinding(facts, expected);
    evidence.push(...checked.evidence);
    if (!checked.ok) {
      problems.push(...checked.problems);
      bindings.putBinding({
        teamKey: spec.teamKey,
        role,
        sessionId,
        state: "conflict",
        directory: facts.directory,
        agent: facts.agent,
        model: modelText(facts),
        evidence: conflictEvidence(history, checked),
      });
      return { ok: false, outcome: "conflict", bindings: [], problems, evidence };
    }
    bindings.putBinding({
      teamKey: spec.teamKey,
      role,
      sessionId,
      state: "ready",
      directory: facts.directory,
      agent: facts.agent,
      model: modelText(facts),
      evidence: [...history, ...checked.evidence],
    });
    ready.push(bindingOf(sessionId, role, facts, checked.evidence, now()));
  }

  return { ok: true, outcome: "ready", bindings: ready, problems: [], evidence };
}

/**
 * Let a human decide that an unknown binding may be tried again.
 *
 * The host never repeats a create whose outcome it does not know. A
 * binding that is "creating" or "unknown" says that the call may have
 * reached the runtime. Only a decision of a human, with a note that says
 * why, may put the binding back into the state "planned": after that the
 * host may create the session once more, and the next unknown outcome
 * stops it again.
 *
 * The note is written into the evidence of the binding, so that the file
 * of the run shows who decided and why.
 */
export function approveBindingRecovery(
  bindings: BindingStore,
  teamKey: string,
  role: WorkLoopRole,
  note: string,
): BindingRecordLike {
  if (typeof note !== "string" || note.trim() === "") {
    throw new Error("the recovery of a binding needs a note of a human");
  }
  const existing = bindings.getBinding(teamKey, role);
  if (!existing) {
    throw new Error(`the team ${teamKey} has no binding of the ${role}`);
  }
  if (existing.state !== "unknown" && existing.state !== "creating") {
    if (existing.state === "recheck") {
      // A decision to look at the session again is not a decision to
      // create it again: the two decisions are two different ones.
      throw new Error(
        `the binding of the ${role} may only be looked at again; a decision to create it again is a decision of its own and is not part of this package`,
      );
    }
    throw new Error(`the binding of the ${role} is ${existing.state} and needs no recovery`);
  }
  return bindings.putBinding({
    teamKey,
    role,
    sessionId: existing.sessionId,
    state: "planned",
    directory: existing.directory ?? "",
    agent: existing.agent ?? "",
    model: existing.model ?? "",
    evidence: [
      ...existing.evidence,
      `a human decided that the create of the session ${existing.sessionId} may be tried again: ${note}`,
    ],
  });
}

/**
 * Let a human decide that a conflict may be **looked at again**.
 *
 * A conflict says that the session of the runtime is not the session
 * that the host checked: the directory, the model, the parent or the
 * permission policy do not match. The host never clears a conflict by
 * itself and never erases its evidence: a conflict that disappears
 * because the facts happen to look normal again is a conflict that was
 * never seen.
 *
 * A decision of a human, with a note that says why, may put the binding
 * into the state **"recheck"**. That state is not a permission to
 * create:
 *
 * - the host reads the session back. A session that now holds what the
 *   host expected becomes a binding again.
 * - A session that does not hold it is a conflict again.
 * - A session that is gone keeps the binding blocked. The host asks the
 *   runtime for nothing: **only** the state "planned" may lead to a
 *   create, and a decision to create is a decision of its own.
 *
 * The evidence of the conflict and the note of the human stay in the
 * file of the run.
 */
export function approveBindingConflictResolution(
  bindings: BindingStore,
  teamKey: string,
  role: WorkLoopRole,
  note: string,
): BindingRecordLike {
  if (typeof note !== "string" || note.trim() === "") {
    throw new Error("the resolution of a conflict needs a note of a human");
  }
  const existing = bindings.getBinding(teamKey, role);
  if (!existing) {
    throw new Error(`the team ${teamKey} has no binding of the ${role}`);
  }
  if (existing.state !== "conflict") {
    throw new Error(`the binding of the ${role} is ${existing.state} and is no conflict`);
  }
  return bindings.putBinding({
    teamKey,
    role,
    sessionId: existing.sessionId,
    state: "recheck",
    directory: existing.directory ?? "",
    agent: existing.agent ?? "",
    model: existing.model ?? "",
    evidence: [
      ...existing.evidence,
      `a human decided that the conflict of the ${role} may be looked at again; the decision approves no create: ${note}`,
    ],
  });
}

/**
 * The evidence of a conflict: the facts of the read-back and the reason
 * of the conflict.
 *
 * The binding keeps everything that was known before the conflict and
 * everything that the read-back found. The **reason** of the conflict is
 * part of the evidence: a conflict whose reason is not on disk cannot be
 * looked at again by a human.
 */
function conflictEvidence(
  history: readonly string[],
  checked: { readonly problems: readonly string[]; readonly evidence: readonly string[] },
): string[] {
  return [...history, ...checked.evidence, ...checked.problems];
}

/** The binding of one role, with the proof of its read-back. */
function bindingOf(
  sessionId: string,
  role: WorkLoopRole,
  facts: NativeSessionFacts,
  evidence: readonly string[],
  verifiedAtMs: number,
): RoleBinding {
  const proof: NativeBindingProof = {
    verifiedAt: new Date(verifiedAtMs).toISOString(),
    directory: facts.directory,
    agent: facts.agent,
    topLevel: true,
    ...(facts.model
      ? { model: { providerId: facts.model.providerId, modelId: facts.model.modelId } }
      : {}),
    evidence: [...evidence],
  };
  return { role, sessionId, synthetic: false, nativeProof: proof };
}

function modelText(facts: NativeSessionFacts): string {
  return facts.model ? `${facts.model.providerId}/${facts.model.modelId}` : "";
}

/** Whether two paths name the same directory. */
function samePath(left: string, right: string): boolean {
  return normalizePath(left) === normalizePath(right);
}

function normalizePath(value: string): string {
  const trimmed = value.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? trimmed.toLowerCase() : trimmed;
}

/** Whether two permission policies are the same rule set. */
function samePolicy(
  left: readonly PermissionRule[],
  right: readonly PermissionRule[],
): boolean {
  if (left.length !== right.length) return false;
  return left.every((rule, index) => {
    const other = right[index];
    if (!other) return false;
    return (
      rule.action === other.action &&
      rule.resource === other.resource &&
      rule.effect === other.effect
    );
  });
}
