import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WorkLoopError } from "../src/errors";
import { WorkLoopStore } from "../src/store";
import type { RunRecord, TaskPolicy } from "../src/types";

/**
 * The persistent store of the work loop.
 *
 * The constraints of the store are the ones that have to hold across
 * processes, not only inside one object: one active run per project, one
 * owner per session, one open dispatch per session, and an epoch that
 * fences the writes of an owner that is not the owner anymore.
 */

const POLICY: TaskPolicy = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-store-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

function run(overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    runId: "run_store",
    taskRef: "task_store",
    baselineId: "baseline_store",
    baselineVersion: "0.2.0",
    baselineSha256: "sha256_store",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    stateDir: "state_store",
    projectRef: "project_store",
    projectDir: "/tmp/project_store",
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    policy: POLICY,
    state: "active",
    budgetTotal: POLICY.budget,
    budgetReserved: 0,
    budgetConsumed: 0,
    startedAt: "2026-11-16T10:00:00.000Z",
    deadlineAt: "2026-11-16T10:15:00.000Z",
    createdAt: "2026-11-16T10:00:00.000Z",
    updatedAt: "2026-11-16T10:00:00.000Z",
    ...overrides,
  };
}

function openStore(epoch = "epoch_one"): WorkLoopStore {
  const store = new WorkLoopStore(join(workspace, "work-loop.db"), epoch);
  store.claim(`owner_${epoch}`);
  return store;
}

describe("the runs of a project", () => {
  it("holds one active run per project", () => {
    const store = openStore();
    try {
      store.createRun(run());
      expect(() => store.createRun(run({ runId: "run_second" }))).toThrowError(WorkLoopError);
      try {
        store.createRun(run({ runId: "run_second" }));
      } catch (error) {
        expect((error as WorkLoopError).code).toBe("RUN_CONFLICT");
      }
      expect(store.getActiveRunByProject("project_store")?.runId).toBe("run_store");
    } finally {
      store.close();
    }
  });

  it("allows a new run when the old one ended", () => {
    const store = openStore();
    try {
      store.createRun(run());
      store.updateRun("run_store", { state: "completed" });
      store.createRun(run({ runId: "run_second" }));
      expect(store.getActiveRunByProject("project_store")?.runId).toBe("run_second");
    } finally {
      store.close();
    }
  });

  it("keeps the scope of a run", () => {
    const store = openStore();
    try {
      store.createRun(run());
      expect(store.getRun("run_store")?.policy.files).toEqual(POLICY.files);
      expect(store.getRun("run_store")?.policy.budget).toBe(12);
    } finally {
      store.close();
    }
  });
});

describe("the sessions of a run", () => {
  it("holds one owner per session", () => {
    const store = openStore();
    try {
      store.createRun(run());
      store.acquireSession("session_a", "run_store", "builder");
      try {
        store.acquireSession("session_a", "run_store", "guardian");
        throw new Error("the second owner was accepted");
      } catch (error) {
        expect((error as WorkLoopError).code).toBe("SESSION_BUSY");
      }
      expect(store.listSessionOwners("run_store")).toEqual([
        { sessionId: "session_a", role: "builder" },
      ]);
    } finally {
      store.close();
    }
  });
});

describe("the dispatches of a session", () => {
  it("holds one open dispatch per session", () => {
    const store = openStore();
    try {
      store.createRun(run());
      store.acquireSession("session_a", "run_store", "builder");
      store.prepareDispatch({
        runId: "run_store",
        source: "contract",
        targetRole: "builder",
        targetSessionId: "session_a",
        messageKey: "msg_one",
        body: "{}",
        budgetCost: 1,
      });
      try {
        store.prepareDispatch({
          runId: "run_store",
          source: "contract",
          targetRole: "builder",
          targetSessionId: "session_a",
          messageKey: "msg_two",
          body: "{}",
          budgetCost: 1,
        });
        throw new Error("the second open dispatch was accepted");
      } catch (error) {
        expect((error as WorkLoopError).code).toBe("SESSION_BUSY");
      }
      // The refused dispatch left no trace in the budget.
      expect(store.getRun("run_store")?.budgetReserved).toBe(1);
    } finally {
      store.close();
    }
  });

  it("allows the next dispatch once the first one ended", () => {
    const store = openStore();
    try {
      store.createRun(run());
      store.acquireSession("session_a", "run_store", "builder");
      const first = store.prepareDispatch({
        runId: "run_store",
        source: "contract",
        targetRole: "builder",
        targetSessionId: "session_a",
        messageKey: "msg_one",
        body: "{}",
        budgetCost: 1,
      });
      store.updateDispatch(first.dispatchId, { status: "completed" });
      const second = store.prepareDispatch({
        runId: "run_store",
        source: "orchestrator",
        targetRole: "builder",
        targetSessionId: "session_a",
        messageKey: "msg_two",
        body: "{}",
        budgetCost: 1,
      });
      expect(second.seq).toBe(2);
    } finally {
      store.close();
    }
  });

  it("writes the body and the key of a dispatch before the host sends it", () => {
    const store = openStore();
    try {
      store.createRun(run());
      const dispatch = store.prepareDispatch({
        runId: "run_store",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_o",
        messageKey: "msg_before_send",
        body: '{"kind":"contract"}',
        budgetCost: 1,
      });
      // The dispatch is on disk before anything was sent: the host reads the
      // body from the file, it does not keep it in memory.
      expect(store.getDispatchBody(dispatch.dispatchId)).toBe('{"kind":"contract"}');
      expect(store.getDispatchByMessageKey("msg_before_send")?.dispatchId).toBe(dispatch.dispatchId);
      expect(store.getDispatch(dispatch.dispatchId)?.status).toBe("prepared");
    } finally {
      store.close();
    }
  });

  it("refuses a second dispatch with the same message key", () => {
    const store = openStore();
    try {
      store.createRun(run());
      store.prepareDispatch({
        runId: "run_store",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_o",
        messageKey: "msg_same",
        body: "{}",
        budgetCost: 1,
      });
      expect(() =>
        store.prepareDispatch({
          runId: "run_store",
          source: "contract",
          targetRole: "orchestrator",
          targetSessionId: "session_other",
          messageKey: "msg_same",
          body: "{}",
          budgetCost: 1,
        }),
      ).toThrowError(WorkLoopError);
    } finally {
      store.close();
    }
  });
});

describe("the budget of a run", () => {
  it("moves the reservation into the consumed amount when a dispatch ends", () => {
    const store = openStore();
    try {
      store.createRun(run());
      const dispatch = store.prepareDispatch({
        runId: "run_store",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_o",
        messageKey: "msg_budget",
        body: "{}",
        budgetCost: 1,
      });
      expect(store.getRun("run_store")?.budgetReserved).toBe(1);
      expect(store.getRun("run_store")?.budgetConsumed).toBe(0);

      store.updateDispatch(dispatch.dispatchId, { status: "completed" });
      expect(store.getRun("run_store")?.budgetReserved).toBe(0);
      expect(store.getRun("run_store")?.budgetConsumed).toBe(1);
    } finally {
      store.close();
    }
  });

  it("keeps the money spent when the outcome is unknown", () => {
    const store = openStore();
    try {
      store.createRun(run());
      const dispatch = store.prepareDispatch({
        runId: "run_store",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_o",
        messageKey: "msg_unknown",
        body: "{}",
        budgetCost: 1,
      });
      store.updateDispatch(dispatch.dispatchId, { status: "unknown" });
      expect(store.getRun("run_store")?.budgetReserved).toBe(1);
      expect(store.getRun("run_store")?.budgetConsumed).toBe(0);

      // The dispatch leaves the open state: the budget stays spent.
      store.updateDispatch(dispatch.dispatchId, { status: "failed" });
      expect(store.getRun("run_store")?.budgetConsumed).toBe(1);
    } finally {
      store.close();
    }
  });

  it("refuses a dispatch that does not fit into the budget", () => {
    const store = openStore();
    try {
      store.createRun(run({ budgetTotal: 1 }));
      store.prepareDispatch({
        runId: "run_store",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_o",
        messageKey: "msg_one",
        body: "{}",
        budgetCost: 1,
      });
      try {
        store.prepareDispatch({
          runId: "run_store",
          source: "orchestrator",
          targetRole: "builder",
          targetSessionId: "session_b",
          messageKey: "msg_two",
          body: "{}",
          budgetCost: 1,
        });
        throw new Error("the dispatch beyond the budget was accepted");
      } catch (error) {
        expect((error as WorkLoopError).code).toBe("BUDGET_EXCEEDED");
      }
    } finally {
      store.close();
    }
  });

  it("refuses a run whose budget does not pay for the first dispatch", () => {
    // The store itself holds the budget: a host that does not check it
    // does not get a run either.
    const store = openStore();
    try {
      expect(() =>
        store.startRun({
          run: run({ runId: "run_zero", projectRef: "project_zero", budgetTotal: 0 }),
          roles: [{ sessionId: "session_o", role: "orchestrator" }],
          roleViews: [],
          factViews: [],
          initialDispatch: {
            dispatchId: "dsp_zero",
            source: "contract",
            targetRole: "orchestrator",
            targetSessionId: "session_o",
            messageKey: "msg_zero",
            body: "{}",
            budgetCost: 1,
          },
        }),
      ).toThrowError(WorkLoopError);
      // Nothing of the run was written.
      expect(store.getRun("run_zero")).toBeNull();
      expect(store.listDispatches("run_zero")).toEqual([]);
      expect(store.listSessionOwners("run_zero")).toEqual([]);
      expect(store.listEvents("run_zero")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("refuses a budget that is more than the budget of the run", () => {
    const store = openStore();
    try {
      store.createRun(run({ budgetTotal: 2 }));
      expect(() =>
        store.updateRun("run_store", { budgetReserved: 2, budgetConsumed: 1 }),
      ).toThrowError(WorkLoopError);
      expect(store.getRun("run_store")?.budgetConsumed).toBe(0);
      expect(store.getRun("run_store")?.budgetReserved).toBe(0);
    } finally {
      store.close();
    }
  });
});

describe("the epoch of the owner", () => {
  it("refuses a write of an owner that is not the owner anymore", () => {
    const first = openStore("epoch_one");
    let second: WorkLoopStore | null = null;
    try {
      first.createRun(run());
      // The second owner takes the file over.
      second = openStore("epoch_two");
      expect(first.currentOwnerEpoch()).toBe("epoch_two");

      try {
        first.createRun(run({ runId: "run_stale", projectRef: "project_other" }));
        throw new Error("the stale owner wrote");
      } catch (error) {
        expect((error as WorkLoopError).code).toBe("STALE_EPOCH");
      }
      // The new owner may write.
      second.createRun(run({ runId: "run_fresh", projectRef: "project_fresh" }));
      expect(second.getRun("run_fresh")).not.toBeNull();
    } finally {
      first.close();
      second?.close();
    }
  });

  it("remembers the epoch of the owner that prepared a dispatch", () => {
    const first = openStore("epoch_one");
    try {
      first.createRun(run());
      const dispatch = first.prepareDispatch({
        runId: "run_store",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_o",
        messageKey: "msg_epoch",
        body: "{}",
        budgetCost: 1,
      });
      expect(dispatch.ownerEpoch).toBe("epoch_one");
    } finally {
      first.close();
    }
  });
});

describe("the events of a run", () => {
  it("numbers the events in the order they happened", () => {
    const store = openStore();
    try {
      store.createRun(run());
      store.appendEvent("run_store", "first", { a: 1 });
      store.appendEvent("run_store", "second", { b: 2 });
      const events = store.listEvents("run_store");
      expect(events.map((event) => event.kind)).toEqual(["first", "second"]);
      expect(events.map((event) => event.seq)).toEqual([1, 2]);
    } finally {
      store.close();
    }
  });
});

describe("the bindings of a team", () => {
  it("writes a conflict over a binding that was ready", () => {
    // A conflict is a fact about the session of the runtime and it has to
    // be kept: a binding that stays "ready" would let the host continue
    // as if nothing had happened.
    const store = openStore();
    try {
      store.putBinding({
        teamKey: "team_store",
        role: "orchestrator",
        sessionId: "ses_store",
        state: "ready",
        directory: "F:/projects/MAEF",
        agent: "",
        model: "synthetic-provider/synthetic-model",
        evidence: ["the session was read back"],
      });
      store.putBinding({
        teamKey: "team_store",
        role: "orchestrator",
        sessionId: "ses_store",
        state: "conflict",
        evidence: ["the session works in another directory"],
      });
      const binding = store.getBinding("team_store", "orchestrator");
      expect(binding?.state).toBe("conflict");
      expect(binding?.evidence.join(" ")).toMatch(/another directory/);
    } finally {
      store.close();
    }
  });

  it("does not let a binding that was ready fall back to an intent", () => {
    // The rule that a checked binding may not fall back to the intent of
    // a create stays: only a conflict may be written over a ready
    // binding.
    const store = openStore();
    try {
      store.putBinding({
        teamKey: "team_store",
        role: "builder",
        sessionId: "ses_store",
        state: "ready",
        directory: "F:/projects/MAEF",
        agent: "",
        model: "synthetic-provider/synthetic-model",
        evidence: ["the session was read back"],
      });
      store.putBinding({
        teamKey: "team_store",
        role: "builder",
        sessionId: "ses_store",
        state: "planned",
        evidence: ["the host intends to bind the builder again"],
      });
      expect(store.getBinding("team_store", "builder")?.state).toBe("ready");
    } finally {
      store.close();
    }
  });
});
