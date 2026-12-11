import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { oneReworkScript } from "../src/fakes/scripts";
import { WorkLoopStore } from "../src/store";
import { WorkLoopService } from "../src/service";
import type { PauseRecord, RoleBinding, RunRecord, TaskPolicy, WorkLoopStartInput } from "../src/types";

/**
 * The ledger of the reworks and the transaction of the intent.
 *
 * The fact that the run sent the Builder back to its work is written in the
 * ledger of the run. The write used to happen **after** the transaction of
 * the intent had closed, so a crash in the window between the two writes
 * lost the fact. The event now belongs to the transaction of the intent, and
 * a host that reads a ledger that is missing an event recomputes it from
 * the dispatch table.
 *
 * These tests prove the two halves of that: the store writes the event with
 * the intent or writes neither, and the service repairs a ledger that a
 * crash left short.
 */

const POLICY: TaskPolicy = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-rework-event-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

function run(overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    runId: "run_rework",
    taskRef: "task_rework",
    baselineId: "baseline_rework",
    baselineVersion: "0.2.0",
    baselineSha256: "sha256_rework",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    stateDir: "state_rework",
    projectRef: "project_rework",
    projectDir: "/tmp/project_rework",
    coreStoreId: "store_rework",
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

function pause(): PauseRecord {
  return {
    pauseId: "pause_rework",
    runId: "run_rework",
    dispatchId: null,
    reason: "the round waits for a human",
    knownState: "the run is paused",
    unknownEffects: [],
    nextSteps: [],
    evidence: [],
    inputRefs: [],
    createdAt: "2026-11-16T10:01:00.000Z",
  };
}

function openStore(): WorkLoopStore {
  const store = new WorkLoopStore(join(workspace, "work-loop.db"), "epoch_one");
  store.claim("owner_epoch_one");
  store.createRun(run());
  store.acquireSession("session_orchestrator", "run_rework", "orchestrator");
  return store;
}

describe("the event of a rework belongs to the transaction of the intent", () => {
  it("writes the event when the transaction closes", () => {
    const store = openStore();
    try {
      const dispatch = store.prepareDispatch({
        runId: "run_rework",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_orchestrator",
        messageKey: "msg_one",
        body: "{}",
        budgetCost: 1,
      });
      store.commitIntent({
        runId: "run_rework",
        dispatchId: dispatch.dispatchId,
        intentId: "int_one",
        intent: { decision: "pause" },
        transition: { kind: "pause", pause: pause() },
        events: [
          () => ({
            kind: "rework.dispatched",
            detail: { dispatch_id: "dsp_rework", review_report_id: "rep_review" },
          }),
        ],
      });

      // The event is on the ledger when the transaction closed: the store
      // wrote it, and nobody wrote it afterwards.
      const reworks = store
        .listEvents("run_rework")
        .filter((event) => event.kind === "rework.dispatched");
      expect(reworks).toHaveLength(1);
      expect(reworks[0]?.detail["review_report_id"]).toBe("rep_review");
    } finally {
      store.close();
    }
  });

  it("writes neither the intent nor the event when the maker of the event fails", () => {
    const store = openStore();
    try {
      const dispatch = store.prepareDispatch({
        runId: "run_rework",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_orchestrator",
        messageKey: "msg_two",
        body: "{}",
        budgetCost: 1,
      });
      expect(() =>
        store.commitIntent({
          runId: "run_rework",
          dispatchId: dispatch.dispatchId,
          intentId: "int_two",
          intent: { decision: "pause" },
          transition: { kind: "pause", pause: pause() },
          events: [
            () => {
              throw new Error("the maker of the event failed");
            },
          ],
        }),
      ).toThrowError("the maker of the event failed");

      // The maker ran inside the transaction: the intent is not on the
      // ledger either, and the event is not there.
      expect(store.listIntents("run_rework")).toHaveLength(0);
      expect(
        store.listEvents("run_rework").filter((event) => event.kind === "rework.dispatched"),
      ).toHaveLength(0);
      expect(store.listPauses("run_rework")).toHaveLength(0);
    } finally {
      store.close();
    }
  });

  it("keeps the ledger of the run when the maker of the event writes nothing", () => {
    const store = openStore();
    try {
      const dispatch = store.prepareDispatch({
        runId: "run_rework",
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "session_orchestrator",
        messageKey: "msg_three",
        body: "{}",
        budgetCost: 1,
      });
      store.commitIntent({
        runId: "run_rework",
        dispatchId: dispatch.dispatchId,
        intentId: "int_three",
        intent: { decision: "pause" },
        transition: { kind: "pause", pause: pause() },
        events: [() => null],
      });

      expect(store.listIntents("run_rework")).toHaveLength(1);
      expect(
        store.listEvents("run_rework").filter((event) => event.kind === "rework.dispatched"),
      ).toHaveLength(0);
    } finally {
      store.close();
    }
  });
});

/**
 * The repair of a ledger that a crash left short.
 *
 * The host reads the ledger of a run that is still active and writes the
 * events of the reworks that the dispatch table proves are missing. The
 * table is the truth of what the run did: a Builder that was sent back to
 * its work after a review that asked for a rework is a dispatch of the run
 * whose envelope names that review.
 */
describe("the repair of the ledger of the reworks", () => {
  it("writes the event that the dispatch table proves is missing", async () => {
    const runDir = join(workspace, "run");
    const projectDir = join(workspace, "project");
    writeFixtureProject(projectDir, { taskRef: "task_rework" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: oneReworkScript,
    });
    const service = WorkLoopService.open({
      runDir,
      port,
      epoch: "epoch_rework",
      ownerId: "owner_rework",
    });
    const input: WorkLoopStartInput = {
      taskRef: "task_rework",
      projectRef: "project_rework",
      projectDir,
      coreStoreId: "store_rework",
      coreEpoch: "epoch_core_rework",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: ROLES,
      policy: POLICY,
    };
    try {
      const started = service.start(input);

      // The round is driven one step at a time until the ledger says that
      // the run paid for a rework. The run is still active at that point:
      // the round has more steps to go.
      let review: string | null = null;
      for (let step = 0; step < 20 && review === null; step += 1) {
        const status = await service.advance(started.run.runId, {
          maxSteps: 1,
          waitForRoles: true,
          pollIntervalMs: 1,
        });
        const rework = status.events.find((event) => event.kind === "rework.dispatched");
        if (rework !== undefined) review = String(rework.detail["review_report_id"]);
      }
      expect(review).not.toBeNull();
      expect(service.status(started.run.runId).run.state).toBe("active");

      // The event is taken away: this is the ledger that a crash between the
      // commit of the intent and the writing of the event leaves behind.
      const db = new Database(join(runDir, "work-loop.db"));
      try {
        db.prepare(`DELETE FROM work_loop_events WHERE kind = 'rework.dispatched'`).run();
      } finally {
        db.close();
      }
      expect(
        service.status(started.run.runId).events.filter((event) => event.kind === "rework.dispatched"),
      ).toHaveLength(0);

      // The host goes on with the run: it reads the dispatch table and
      // writes the event that is missing.
      await service.advance(started.run.runId, {
        maxSteps: 1,
        waitForRoles: true,
        pollIntervalMs: 1,
      });
      const repaired = service
        .status(started.run.runId)
        .events.filter((event) => event.kind === "rework.dispatched");
      expect(repaired).toHaveLength(1);
      expect(String(repaired[0]?.detail["review_report_id"])).toBe(review);
    } finally {
      service.close();
    }
  });
});
