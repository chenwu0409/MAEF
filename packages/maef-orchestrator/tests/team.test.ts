import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  approveBindingConflictResolution,
  approveBindingRecovery,
  ensureTeam,
  sessionIdOf,
  WorkLoopStore,
  type NativeSessionFacts,
  type NativeSessionGateway,
  type PermissionRule,
  type RoleBinding,
  type TeamSpec,
} from "@maef/orchestrator";

/**
 * The initialization of a team of three roles.
 *
 * The rules that the tests below prove:
 *
 * - the three sessions are three top-level sessions of the runtime and
 *   not a parent with two children;
 * - a repeated attempt binds the same three sessions and creates
 *   nothing again;
 * - an attempt whose outcome is unknown is never repeated blindly: the
 *   host reads the session back and decides;
 * - a session that is not the session the host asked for is a conflict
 *   and not a binding.
 */

const DIRECTORY = "F:/projects/MAEF";
const MODEL = { providerId: "synthetic-provider", modelId: "synthetic-model" };
const PERMISSIONS: readonly PermissionRule[] = [{ action: "*", resource: "*", effect: "deny" }];

const SPEC: TeamSpec = {
  teamKey: "team-one",
  directory: DIRECTORY,
  agents: { orchestrator: "", builder: "", guardian: "" },
  model: MODEL,
  permissions: PERMISSIONS,
};

/** A runtime of the tests: it holds the sessions it was asked to create. */
class FakeRuntime implements NativeSessionGateway {
  readonly sessions = new Map<string, NativeSessionFacts>();
  /** Every session id that the host asked the runtime to create. */
  readonly requested: string[] = [];
  creates = 0;
  reads = 0;
  /** The ids of the sessions whose create answers with a failure. */
  failingCreates = new Set<string>();
  /** The ids of the sessions whose create answers with nothing. */
  lostCreates = new Set<string>();
  /** How the sessions of the runtime look. */
  shape: Partial<NativeSessionFacts> = {};

  async create(input: {
    readonly sessionId: string;
    readonly directory: string;
    readonly agent: string;
    readonly title: string;
    readonly model: { readonly providerId: string; readonly modelId: string };
    readonly permissions: readonly PermissionRule[];
  }): Promise<NativeSessionFacts> {
    this.creates += 1;
    this.requested.push(input.sessionId);
    if (this.failingCreates.has(input.sessionId)) {
      throw new Error(`the runtime refused the create of ${input.sessionId}`);
    }
    const facts: NativeSessionFacts = {
      sessionId: input.sessionId,
      parentId: null,
      directory: input.directory,
      agent: input.agent,
      model: input.model,
      permissions: input.permissions,
      createdAt: new Date().toISOString(),
      ...this.shape,
    };
    // The runtime of 2.3.0 holds the session, even when the answer of the
    // create was lost on the way to the host.
    this.sessions.set(input.sessionId, facts);
    if (this.lostCreates.has(input.sessionId)) {
      throw new Error(`the answer of the create of ${input.sessionId} was lost`);
    }
    return facts;
  }

  async read(sessionId: string): Promise<NativeSessionFacts | null> {
    this.reads += 1;
    const facts = this.sessions.get(sessionId);
    if (!facts) return null;
    // The shape of the sessions of the runtime may change after a
    // session was made: the read-back shows the session as it is now,
    // and not as it was when it was created.
    return { ...facts, ...this.shape };
  }
}

let store: WorkLoopStore;
let runtime: FakeRuntime;
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "maef-team-"));
  store = new WorkLoopStore(join(dir, "work-loop.db"), "epoch-1");
  store.claim("maef-test");
  runtime = new FakeRuntime();
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the initialization of a team", () => {
  it("makes three independent top-level sessions", async () => {
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(true);
    expect(team.outcome).toBe("ready");
    expect(team.bindings).toHaveLength(3);
    const ids = team.bindings.map((binding) => binding.sessionId);
    expect(new Set(ids).size).toBe(3);
    for (const binding of team.bindings) {
      expect(binding.synthetic).toBe(false);
      expect(binding.nativeProof).toBeDefined();
      expect(binding.nativeProof!.topLevel).toBe(true);
      expect(binding.nativeProof!.directory).toBe(DIRECTORY);
    }
    expect(team.bindings.map((binding) => binding.role)).toEqual([
      "orchestrator",
      "builder",
      "guardian",
    ]);
    expect(ids).toEqual([
      sessionIdOf(SPEC.teamKey, "orchestrator"),
      sessionIdOf(SPEC.teamKey, "builder"),
      sessionIdOf(SPEC.teamKey, "guardian"),
    ]);
  });

  it("writes the model of the run into the create of every session", async () => {
    // The model of the run is a parameter of the create, and not a text
    // of a prompt: every one of the three sessions is created with it.
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(true);
    expect(runtime.creates).toBe(3);
    for (const binding of team.bindings) {
      expect(runtime.sessions.get(binding.sessionId)?.model).toEqual(MODEL);
    }
  });

  it("assembles the same way for another pair of ids", async () => {
    // The ids of the run are parameters and not constants of the code.
    // Another pair of ids is assembled in the same way, which proves
    // that nothing of the model of the current run is hardcoded. The
    // test proves the **assembly** and not the support of that provider
    // by the runtime: only a route that this repository has verified may
    // be used by a run.
    const other = {
      providerId: "another-synthetic-provider",
      modelId: "Another-Synthetic-Model",
    };
    const team = await ensureTeam({
      spec: { ...SPEC, model: other },
      bindings: store,
      gateway: runtime,
    });
    expect(team.ok).toBe(true);
    expect(runtime.creates).toBe(3);
    for (const binding of team.bindings) {
      expect(runtime.sessions.get(binding.sessionId)?.model).toEqual(other);
    }
  });

  it("binds the same three sessions when the team is made again", async () => {
    const first = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    const creates = runtime.creates;
    const second = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(second.ok).toBe(true);
    expect(second.bindings.map((binding) => binding.sessionId)).toEqual(
      first.bindings.map((binding) => binding.sessionId),
    );
    // The runtime was never asked to create a session again.
    expect(runtime.creates).toBe(creates);
  });

  it("finds the session of a lost answer by reading it back", async () => {
    runtime.lostCreates.add(sessionIdOf(SPEC.teamKey, "builder"));
    const first = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(first.ok).toBe(true);
    expect(first.outcome).toBe("ready");
    const creates = runtime.creates;
    const second = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(second.ok).toBe(true);
    expect(runtime.creates).toBe(creates);
  });

  it("stops the team when the runtime does not answer and does not hold the session", async () => {
    runtime.failingCreates.add(sessionIdOf(SPEC.teamKey, "orchestrator"));
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(false);
    expect(team.outcome).toBe("unknown");
    expect(team.bindings).toHaveLength(0);
    const binding = store.getBinding(SPEC.teamKey, "orchestrator");
    expect(binding?.state).toBe("unknown");
  });

  it("reads the session back before it creates anything again", async () => {
    runtime.failingCreates.add(sessionIdOf(SPEC.teamKey, "orchestrator"));
    const first = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(first.ok).toBe(false);
    const reads = runtime.reads;
    const second = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(second.ok).toBe(false);
    // The second attempt looked at the runtime before it asked it to
    // create anything.
    expect(runtime.reads).toBeGreaterThan(reads);
    // And it never asked for another session: the id of every session is
    // decided by the host and is the same in every attempt.
    const known = new Set([
      sessionIdOf(SPEC.teamKey, "orchestrator"),
      sessionIdOf(SPEC.teamKey, "builder"),
      sessionIdOf(SPEC.teamKey, "guardian"),
    ]);
    expect(runtime.requested.every((id) => known.has(id))).toBe(true);
    expect(new Set(runtime.requested).size).toBeLessThanOrEqual(known.size);
  });

  it("does not create the session again when the answer of the create was lost", async () => {
    // The answer of the create was lost and the read-back shows no
    // session. The session may exist all the same, so the host may not
    // create it again: one 404 does not prove that the create did not
    // happen.
    runtime.failingCreates.add(sessionIdOf(SPEC.teamKey, "orchestrator"));
    const first = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(first.ok).toBe(false);
    expect(first.outcome).toBe("unknown");
    const creates = runtime.creates;
    const second = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(second.ok).toBe(false);
    expect(second.outcome).toBe("unknown");
    // The runtime was not asked to create the session a second time.
    expect(runtime.creates).toBe(creates);
    const binding = store.getBinding(SPEC.teamKey, "orchestrator");
    expect(binding?.state).toBe("unknown");
    expect(binding?.evidence.join(" ")).toMatch(/may have reached the runtime/);
  });

  it("lets a human decide that an unknown binding may be tried again", async () => {
    runtime.failingCreates.add(sessionIdOf(SPEC.teamKey, "orchestrator"));
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    const creates = runtime.creates;
    // Without a decision of a human the binding stays unknown.
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(runtime.creates).toBe(creates);
    approveBindingRecovery(
      store,
      SPEC.teamKey,
      "orchestrator",
      "the instance was read back and holds no session",
    );
    // The instance answers again.
    runtime.failingCreates.delete(sessionIdOf(SPEC.teamKey, "orchestrator"));
    const third = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(third.ok).toBe(true);
    // The three sessions of the team are made: the one that may be
    // tried again and the two that were never attempted.
    expect(runtime.creates).toBe(creates + 3);
  });

  it("refuses a recovery of a binding that needs none", async () => {
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(true);
    expect(() =>
      approveBindingRecovery(store, SPEC.teamKey, "builder", "a note"),
    ).toThrow(/needs no recovery/);
  });

  it("refuses a session that is the child of another one", async () => {
    runtime.shape = { parentId: "ses_parent" };
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(false);
    expect(team.outcome).toBe("conflict");
    expect(team.problems.join(" ")).toMatch(/child/);
  });

  it("refuses a session of another directory", async () => {
    runtime.shape = { directory: "F:/projects/other" };
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(false);
    expect(team.outcome).toBe("conflict");
  });

  it("refuses a session that runs another model", async () => {
    runtime.shape = { model: { providerId: "another-provider", modelId: "another-model" } };
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(false);
    expect(team.outcome).toBe("conflict");
  });

  it("refuses a session that carries another permission policy", async () => {
    runtime.shape = { permissions: [{ action: "read", resource: "*", effect: "allow" }] };
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(false);
    expect(team.outcome).toBe("conflict");
  });

  it("refuses a persisted binding that names another session", async () => {
    store.putBinding({
      teamKey: SPEC.teamKey,
      role: "builder",
      sessionId: "ses_some_other_session",
      state: "ready",
    });
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(false);
    expect(team.outcome).toBe("conflict");
    // The session of the Builder was never created: the conflict was
    // found before the runtime was asked for it.
    expect(runtime.requested).not.toContain(sessionIdOf(SPEC.teamKey, "builder"));
  });

  it("does not repair a conflict by itself", async () => {
    runtime.shape = { directory: "F:/projects/other" };
    const first = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(first.outcome).toBe("conflict");
    runtime.shape = {};
    const second = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(second.ok).toBe(false);
    expect(second.outcome).toBe("conflict");
  });

  it("keeps the conflict of a binding that was ready", async () => {
    // The team was bound and checked. Afterwards the session of the
    // runtime does not hold what the host checked any more. The conflict
    // is a fact and it has to be written down: a binding that stays
    // "ready" would let the host continue as if the session were still
    // the one that was checked.
    const first = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(first.ok).toBe(true);
    expect(store.getBinding(SPEC.teamKey, "orchestrator")?.state).toBe("ready");

    runtime.shape = { directory: "F:/projects/other" };
    const second = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(second.ok).toBe(false);
    expect(second.outcome).toBe("conflict");
    // The conflict is on disk and the evidence of it is kept.
    const binding = store.getBinding(SPEC.teamKey, "orchestrator");
    expect(binding?.state).toBe("conflict");
    expect(binding?.evidence.join(" ")).toMatch(/works in/);
  });

  it("does not continue by itself when the facts look normal again", async () => {
    // The conflict stays until a human decides. The host may not clear
    // it, may not create the session again and may not erase the
    // evidence.
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    runtime.shape = { directory: "F:/projects/other" };
    const conflicted = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(conflicted.outcome).toBe("conflict");

    runtime.shape = {};
    const creates = runtime.creates;
    const third = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(third.ok).toBe(false);
    expect(third.outcome).toBe("conflict");
    expect(runtime.creates).toBe(creates);
    expect(store.getBinding(SPEC.teamKey, "orchestrator")?.state).toBe("conflict");
    expect(store.getBinding(SPEC.teamKey, "orchestrator")?.evidence.join(" ")).toMatch(/works in/);
  });

  it("lets a human decide that a conflict may be looked at again", async () => {
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    runtime.shape = { directory: "F:/projects/other" };
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    runtime.shape = {};

    // Without a decision of a human the conflict stands.
    const blocked = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(blocked.outcome).toBe("conflict");

    approveBindingConflictResolution(
      store,
      SPEC.teamKey,
      "orchestrator",
      "the session of the runtime was checked again by a human",
    );
    const after = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(after.ok).toBe(true);
    expect(store.getBinding(SPEC.teamKey, "orchestrator")?.state).toBe("ready");
    // The evidence of the conflict is kept and the decision is written
    // next to it.
    const binding = store.getBinding(SPEC.teamKey, "orchestrator");
    expect(binding?.evidence.join(" ")).toMatch(/works in/);
    expect(binding?.evidence.join(" ")).toMatch(/a human decided/);
  });

  it("refuses the resolution of a conflict that does not exist", async () => {
    const team = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(team.ok).toBe(true);
    expect(() =>
      approveBindingConflictResolution(store, SPEC.teamKey, "builder", "a note"),
    ).toThrow(/is no conflict/);
  });

  it("does not create a session when a human only approved a re-check", async () => {
    // The counterexample of the review: the team was made, the session
    // of the runtime does not hold what was checked any more, the
    // conflict is on disk, the session is gone from the runtime, and a
    // human approves **a re-check of the existing record** — not a
    // create. The host may look; it may not create.
    const first = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(first.ok).toBe(true);

    runtime.shape = { model: { providerId: "another-provider", modelId: "another-model" } };
    const conflicted = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(conflicted.outcome).toBe("conflict");
    expect(store.getBinding(SPEC.teamKey, "orchestrator")?.state).toBe("conflict");

    // The session is gone from the runtime.
    runtime.sessions.delete(sessionIdOf(SPEC.teamKey, "orchestrator"));
    runtime.shape = {};
    const creates = runtime.creates;

    approveBindingConflictResolution(
      store,
      SPEC.teamKey,
      "orchestrator",
      "only the existing record may be looked at again, no create is approved",
    );

    const after = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    // The run is blocked and nothing was created.
    expect(after.ok).toBe(false);
    expect(after.outcome).not.toBe("ready");
    expect(runtime.creates).toBe(creates);
    // The conflict and the decision of the human are on disk.
    const binding = store.getBinding(SPEC.teamKey, "orchestrator");
    expect(binding?.evidence.join(" ")).toMatch(/another-provider/);
    expect(binding?.evidence.join(" ")).toMatch(/no create is approved/);
  });

  it("restores the binding when the record of the runtime matches again", async () => {
    // The same re-check, but the session of the runtime is still there
    // and holds what the host checked: the binding becomes ready again
    // and nothing is created.
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    runtime.shape = { model: { providerId: "another-provider", modelId: "another-model" } };
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    runtime.shape = {};
    const creates = runtime.creates;

    approveBindingConflictResolution(
      store,
      SPEC.teamKey,
      "orchestrator",
      "only the existing record may be looked at again, no create is approved",
    );
    const after = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(after.ok).toBe(true);
    expect(runtime.creates).toBe(creates);
    expect(store.getBinding(SPEC.teamKey, "orchestrator")?.state).toBe("ready");
    // The history of the conflict is kept.
    const binding = store.getBinding(SPEC.teamKey, "orchestrator");
    expect(binding?.evidence.join(" ")).toMatch(/another-provider/);
    expect(binding?.evidence.join(" ")).toMatch(/no create is approved/);
  });

  it("keeps the conflict when the record of the runtime does not match", async () => {
    // The re-check finds a session that is still not the one the host
    // checked: the conflict stays and the evidence is not erased.
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    runtime.shape = { model: { providerId: "another-provider", modelId: "another-model" } };
    await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });

    approveBindingConflictResolution(
      store,
      SPEC.teamKey,
      "orchestrator",
      "only the existing record may be looked at again, no create is approved",
    );
    const after = await ensureTeam({ spec: SPEC, bindings: store, gateway: runtime });
    expect(after.ok).toBe(false);
    expect(after.outcome).toBe("conflict");
    expect(store.getBinding(SPEC.teamKey, "orchestrator")?.state).toBe("conflict");
    expect(store.getBinding(SPEC.teamKey, "orchestrator")?.evidence.join(" ")).toMatch(
      /another-provider/,
    );
  });
});

describe("the guard of a native binding", () => {
  it("accepts a native binding that carries a proof", () => {
    const proof: RoleBinding = {
      role: "builder",
      sessionId: "ses_maef_0123456789abcdef01234567",
      synthetic: false,
      nativeProof: {
        verifiedAt: new Date().toISOString(),
        directory: DIRECTORY,
        agent: "",
        topLevel: true,
        evidence: ["the session was read back"],
      },
    };
    expect(proof.synthetic).toBe(false);
    expect(proof.nativeProof).toBeDefined();
  });
});
