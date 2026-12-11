import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attributeOutput } from "../src/attribution";
import { WorkLoopError } from "../src/errors";
import { FakeWorkLoopPort, roleMapOf, type FakePortOptions } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import {
  directPassScript,
  pauseScript,
  toolThenFinalScript,
  type FakeScript,
} from "../src/fakes/scripts";
import type {
  PortExecutionState,
  PortMessage,
  PortPage,
  PortReadOptions,
  PortSendRequest,
  PortSendResult,
  WorkLoopPort,
} from "../src/port";
import { WorkLoopService } from "../src/service";
import { WorkLoopStore } from "../src/store";
import type {
  RoleBinding,
  RunRecord,
  WorkLoopStartInput,
} from "../src/types";

/**
 * The counter-examples of the review of the repair package 1.
 *
 * Every test here is one row of the reproduction table of
 * `docs/reviews/MAEF-work-loop-repair-1-review.md`: what the old
 * implementation did and what the host does now. The answers come from
 * scripts of the synthetic stand-in; nothing here proves anything about a
 * model.
 *
 * The rows are:
 *
 * - S7   the initial budget of a run is checked before anything is written;
 * - S8   the deadline of the run bounds every call and every result;
 * - S9   the local steps of a run are one transaction and are recoverable;
 * - R8   a complete answer needs a stable boundary of the session;
 * - R9   the wall clock of the run holds over the whole round;
 * - R10  a run whose host died in the middle of a local step converges;
 * - R11  the input of a dispatch has to be the body the host sent;
 * - R12  the request of a resume is checked before anything happens.
 */

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

const BASE_TIME = Date.parse("2026-11-17T10:00:00.000Z");

let workspace: string;
let projectDir: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-repair2-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-repair2-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_repair" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function makePort(script: FakeScript, options: Partial<FakePortOptions> = {}): FakeWorkLoopPort {
  return new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script, ...options });
}

function makeInput(overrides: Partial<WorkLoopStartInput> = {}): WorkLoopStartInput {
  return {
    taskRef: "task_repair",
    projectRef: "project_repair",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
    ...overrides,
  };
}

function openService(
  port: FakeWorkLoopPort,
  epoch = "epoch_one",
  ownerId = "owner_one",
  clock?: () => number,
): WorkLoopService {
  return WorkLoopService.open({
    runDir: workspace,
    port,
    epoch,
    ownerId,
    ...(clock ? { clock } : {}),
  });
}

/**
 * A port that shows one input of the Builder and nothing else.
 *
 * The text of the input is what the test wrote: the attribution has to
 * compare it with the body the host sent.
 */
class BodyPort implements WorkLoopPort {
  constructor(
    private readonly expected: string,
    private readonly shown: string,
    private readonly role: "builder" | "orchestrator" = "builder",
  ) {}

  async send(_request: PortSendRequest): Promise<PortSendResult> {
    throw new Error("the stub port does not send");
  }

  async findInput(_sessionId: string, _messageKey: string): Promise<PortMessage | null> {
    return {
      id: "msg_one",
      role: this.role,
      sessionId: `synthetic-session-${this.role}`,
      kind: "user",
      text: this.shown,
      finish: null,
      complete: true,
      createdAt: new Date(BASE_TIME).toISOString(),
    };
  }

  async readMessages(_sessionId: string, _options: PortReadOptions): Promise<PortPage> {
    return { messages: [], cursor: null, complete: true };
  }

  async executionState(_sessionId: string): Promise<PortExecutionState> {
    return { state: "idle" };
  }
}

describe("the initial budget of a run (S7)", () => {
  it("refuses a run whose budget does not pay for the first dispatch", () => {
    // The old implementation wrote the run, the team and the first
    // dispatch before it looked at the budget.
    const port = makePort(directPassScript);
    const service = openService(port);
    try {
      let failure: WorkLoopError | null = null;
      try {
        service.start(makeInput({ policy: { ...POLICY, budget: 0 } }));
      } catch (error) {
        failure = error as WorkLoopError;
      }
      expect(failure).toBeInstanceOf(WorkLoopError);
      expect(failure!.code).toBe("BUDGET_EXCEEDED");
      const runId = String(failure!.detail["runId"]);

      // Nothing of the run exists: no run, no owner, no dispatch, no
      // reservation.
      expect(service.database.getRun(runId)).toBeNull();
      expect(service.database.getActiveRunByProject("project_repair")).toBeNull();
      expect(service.database.listDispatches(runId)).toEqual([]);
      expect(service.database.listSessionOwners(runId)).toEqual([]);
      expect(service.database.listEvents(runId)).toEqual([]);
      // Nothing was sent.
      expect(port.sendCount).toBe(0);
    } finally {
      service.close();
    }
  });

  it("leaves the project and the team free after a refused start", () => {
    const port = makePort(directPassScript);
    const service = openService(port);
    try {
      expect(() =>
        service.start(makeInput({ policy: { ...POLICY, budget: 0 } })),
      ).toThrowError(WorkLoopError);
      // The project is not occupied: the next task of the same team may
      // start.
      const started = service.start(makeInput());
      expect(started.run.state).toBe("active");
      expect(started.dispatches).toHaveLength(1);
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("refuses a dispatch that costs more than the whole budget of the run", () => {
    // The store itself holds the budget; a host that does not check it
    // does not get a run either.
    const store = new WorkLoopStore(join(workspace, "work-loop.db"), "epoch_one");
    store.claim("owner_one");
    try {
      const now = new Date(BASE_TIME).toISOString();
      const run: RunRecord = {
        runId: "run_budget",
        taskRef: "task_budget",
        projectRef: "project_budget",
        projectDir,
        stateDir: join(workspace, "state"),
        baselineId: "maef.coding-team",
        baselineVersion: "0.1.0",
        baselineSha256: "0".repeat(64),
        taskInput: "Deliver the agreed change inside the granted scope and review it.",
        coreStoreId: "store_test",
        coreEpoch: "epoch_core",
        policy: POLICY,
        state: "active",
        budgetTotal: 1,
        budgetReserved: 0,
        budgetConsumed: 0,
        startedAt: now,
        deadlineAt: now,
        createdAt: now,
        updatedAt: now,
      };
      expect(() =>
        store.startRun({
          run,
          roles: [{ sessionId: "synthetic-session-orchestrator", role: "orchestrator" }],
          roleViews: [],
          factViews: [],
          initialDispatch: {
            dispatchId: "dsp_budget",
            source: "contract",
            targetRole: "orchestrator",
            targetSessionId: "synthetic-session-orchestrator",
            messageKey: "msg_budget",
            body: "{}",
            budgetCost: 2,
          },
        }),
      ).toThrowError(WorkLoopError);
      expect(store.getRun("run_budget")).toBeNull();
      expect(store.listSessionOwners("run_budget")).toEqual([]);
      expect(store.listDispatches("run_budget")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("accepts a budget that pays for exactly one dispatch", async () => {
    const port = makePort(directPassScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput({ policy: { ...POLICY, budget: 1 } }));
      expect(started.run.budgetReserved).toBe(1);
      const status = await service.advance(started.run.runId);
      // The one dispatch was spent and the run waits for a human: the
      // budget of the run is the ceiling of the run.
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("budget_exhausted");
      expect(status.run.budgetConsumed).toBe(1);
      expect(status.run.budgetReserved).toBe(0);
      expect(port.sendCount).toBe(1);
    } finally {
      service.close();
    }
  });
});

describe("the deadline of the run (S8 / R9)", () => {
  it("does not send a message when the run ran out of its time before the send", async () => {
    // The deadline passes in the moment between the claim of the dispatch
    // and the send: the message never reaches the role.
    let runId = "";
    const port = makePort(directPassScript);
    const service = openService(port, "epoch_one", "owner_one", () => {
      const dispatch = runId ? service.database.getLastDispatch(runId) : null;
      if (dispatch && dispatch.status === "claimed") return BASE_TIME + 10_000;
      return BASE_TIME;
    });
    try {
      const started = service.start(
        makeInput({ policy: { ...POLICY, wallClockMs: 1_000 } }),
      );
      runId = started.run.runId;
      const status = await service.advance(runId);
      expect(port.sendCount).toBe(0);
      expect(status.dispatches[0]?.status).toBe("unknown");
      // The message key of the dispatch is what it was.
      expect(status.dispatches[0]?.messageKey).toBe(started.dispatches[0]?.messageKey);
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("deadline_exceeded");
    } finally {
      service.close();
    }
  });

  it("stops the pagination of an answer when the round runs out of time", async () => {
    // The pages of one answer share the deadline of the run: a page that
    // is read late does not get a new full request timeout.
    let now = BASE_TIME;
    const port = makePort(toolThenFinalScript, {
      pageSize: 1,
      onRead: ({ role }) => {
        if (role === "builder") now += 1_000;
      },
    });
    const service = openService(port, "epoch_one", "owner_one", () => now);
    try {
      const started = service.start(
        makeInput({ policy: { ...POLICY, wallClockMs: 1_500 } }),
      );
      const status = await service.advance(started.run.runId);
      // The run does not go on and the answer of the Builder is not a
      // report.
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("wall_clock_exhausted");
      expect(status.reports).toHaveLength(0);
      // The team is not released: the role may still be working.
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
      const observation = status.events.find(
        (entry) => entry.kind === "dispatch.late_observation",
      );
      expect(observation).toBeTruthy();
    } finally {
      service.close();
    }
  });

  it("does not apply the result of the final summary when it comes too late", async () => {
    // The deadline passes while the decision of the Orchestrator that
    // ends the run is read: the run may not end.
    let now = BASE_TIME;
    let runId = "";
    const port = makePort(directPassScript, {      onRead: () => {
        if (runId && service.database.listDispatches(runId).length >= 5) now += 10_000;
      },
    });
    const service = openService(port, "epoch_one", "owner_one", () => now);
    try {
      const started = service.start(
        makeInput({ policy: { ...POLICY, wallClockMs: 5_000 } }),
      );
      runId = started.run.runId;
      const status = await service.advance(runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("wall_clock_exhausted");
      // The run did not end and the team is not released.
      expect(status.dispatches.filter((dispatch) => dispatch.targetRole === "orchestrator")).toHaveLength(3);
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("does not apply a result in a reconciliation after the deadline", async () => {
    let now = BASE_TIME;
    const port = makePort(directPassScript, { sendMode: "wrong_ack" });
    const service = openService(port, "epoch_one", "owner_one", () => now);
    try {
      const started = service.start(
        makeInput({ policy: { ...POLICY, wallClockMs: 5_000 } }),
      );
      await service.advance(started.run.runId);
      expect(service.status(started.run.runId).dispatches[0]?.status).toBe("unknown");
      const sendsBefore = port.sendCount;

      // The run is over its deadline: the reconciliation reads, it does
      // not apply the answer that is in the session.
      now = BASE_TIME + 10_000;
      const reconciled = await service.reconcile(started.run.runId);
      expect(reconciled.outcome).toBe("still_unknown");
      expect(reconciled.status.dispatches[0]?.status).toBe("unknown");
      expect(reconciled.status.reports).toHaveLength(0);
      expect(reconciled.status.run.state).toBe("paused");
      expect(port.sendCount).toBe(sendsBefore);
    } finally {
      service.close();
    }
  });

  it("keeps the deadline of a run over a restart", () => {
    // The deadline is written on disk: a restart does not give the run
    // more time.
    const port = makePort(directPassScript);
    const first = openService(port, "epoch_one", "owner_one", () => BASE_TIME);
    let deadlineAt: string;
    try {
      const started = first.start(makeInput());
      deadlineAt = started.run.deadlineAt;
    } finally {
      first.close();
    }
    const second = openService(port, "epoch_two", "owner_two", () => BASE_TIME + 60_000);
    try {
      const run = second.database.getActiveRunByProject("project_repair");
      expect(run?.deadlineAt).toBe(deadlineAt);
    } finally {
      second.close();
    }
  });
});

describe("the boundary of the session (R8)", () => {
  it("waits when the role is still working", async () => {
    // The old implementation took the last complete answer as the answer
    // of the dispatch, without asking whether the role still worked.
    const port = makePort(directPassScript, { executionState: "running" });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      // The run waits: the answer may not be the last one.
      expect(status.run.state).toBe("active");
      expect(status.dispatches[0]?.status).toBe("sent");
      expect(status.reports).toHaveLength(0);
      // No next dispatch and no release of the team.
      expect(status.dispatches).toHaveLength(1);
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("refuses an answer when the state of the session is unknown", async () => {
    const port = makePort(directPassScript, { executionState: "unknown" });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.dispatches[0]?.status).toBe("unknown");
      expect(status.reports).toHaveLength(0);
      expect(status.dispatches).toHaveLength(1);
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
      expect(status.blockedReason).toBe("unknown_outcome");
    } finally {
      service.close();
    }
  });

  it("refuses an answer when the read of the state fails", async () => {
    const port = makePort(directPassScript, { stateFails: true });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.dispatches[0]?.status).toBe("unknown");
      expect(status.reports).toHaveLength(0);
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("refuses an answer when the read of the state runs into the deadline", async () => {
    // The port ignores the abort signal: the host gives up and does not
    // accept the answer.
    const port = makePort(directPassScript, { stateHangs: true });
    const service = openService(port);
    try {
      const started = service.start(
        makeInput({ policy: { ...POLICY, requestTimeoutMs: 50 } }),
      );
      const status = await service.advance(started.run.runId);
      expect(status.dispatches[0]?.status).toBe("unknown");
      expect(status.reports).toHaveLength(0);
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("refuses an answer when the session shows something after it", async () => {
    // The answer was complete, but the session was not at a boundary the
    // host may rely on.
    const port = makePort(directPassScript, {
      injectOnStateRead: ({ sessionId, role }) => ({
        id: "syn-msg-after-the-answer",
        role,
        sessionId,
        kind: "assistant",
        text: JSON.stringify({ error: "the role kept working" }),
        finish: "error",
        complete: true,
        createdAt: "2026-01-01T00:00:30.000Z",
      }),
    });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.dispatches[0]?.status).toBe("unknown");
      expect(status.reports).toHaveLength(0);
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
    } finally {
      service.close();
    }
  });
});

describe("the local steps of a run (S9 / R10)", () => {
  it("writes nothing when the acceptance of a decision fails in the middle", async () => {
    // The host dies while it accepts the decision of the Orchestrator.
    const port = makePort(directPassScript);
    const service = openService(port);
    let runId: string;
    try {
      const started = service.start(makeInput());
      runId = started.run.runId;
      service.database.failNextTransition = true;
      await expect(service.advance(runId)).rejects.toThrowError(/fail its own write/);

      const broken = service.status(runId);
      // Nothing of the decision was written: the dispatch is still sent,
      // the run is still active and the budget of the dispatch is still
      // reserved.
      expect(broken.run.state).toBe("active");
      expect(broken.dispatches[0]?.status).toBe("sent");
      expect(service.database.listIntents(runId)).toHaveLength(0);
      expect(broken.run.budgetReserved).toBe(1);
      expect(broken.run.budgetConsumed).toBe(0);
      expect(service.database.listSessionOwners(runId)).toHaveLength(3);
    } finally {
      service.close();
    }

    // A new owner applies the decision exactly once.
    const second = openService(port, "epoch_two", "owner_two");
    try {
      const status = await second.advance(runId);
      expect(status.run.state).toBe("completed");
      expect(second.database.listIntents(runId)).toHaveLength(3);
      expect(status.reports).toHaveLength(2);
      // The dispatch was not sent a second time.
      expect(port.sendCount).toBe(5);
      expect(new Set(port.sends.map((send) => send.messageKey)).size).toBe(5);
    } finally {
      second.close();
    }
  });

  it("writes nothing when the acceptance of a report fails in the middle", async () => {
    const port = makePort(directPassScript);
    const service = openService(port);
    let runId: string;
    try {
      const started = service.start(makeInput());
      runId = started.run.runId;
      // The decision of the Orchestrator goes through, the report of the
      // Builder does not.
      await service.advance(runId, { maxSteps: 2 });
      service.database.failNextTransition = true;
      await expect(service.advance(runId)).rejects.toThrowError(/fail its own write/);

      const broken = service.status(runId);
      expect(broken.reports).toHaveLength(0);
      expect(broken.run.budgetConsumed).toBe(1);
      expect(broken.run.budgetReserved).toBe(1);
    } finally {
      service.close();
    }

    const second = openService(port, "epoch_two", "owner_two");
    try {
      const status = await second.advance(runId);
      expect(status.run.state).toBe("completed");
      // The report of the Builder was written once and not twice.
      expect(status.reports.filter((report) => report.role === "builder")).toHaveLength(1);
      expect(
        status.events.filter(
          (event) => event.kind === "report.accepted" && event.detail["role"] === "builder",
        ).length,
      ).toBe(1);
      expect(port.sendCount).toBe(5);
    } finally {
      second.close();
    }
  });

  it("converges a run whose host died between the end of a dispatch and the next step", async () => {
    // The state of a run of an older implementation: the dispatch ended,
    // the run is still active and there is no next step on disk.
    const port = makePort(directPassScript);
    const first = openService(port);
    let runId: string;
    try {
      const started = first.start(makeInput());
      runId = started.run.runId;
      const store = first.database;
      const dispatch = store.getLastDispatch(runId)!;
      store.insertIntent("int_legacy", runId, dispatch.dispatchId, {
        schema_version: "0.1.0",
        run_id: runId,
        task_ref: "task_repair",
        decision: "summarize",
        prior_reports: [],
        reason: "the run is done",
      });
      store.updateDispatch(dispatch.dispatchId, { status: "completed", intentRef: "int_legacy" });
    } finally {
      first.close();
    }

    // A new owner takes the file over and drives the run.
    const second = openService(port, "epoch_two", "owner_two");
    try {
      const status = await second.advance(runId);
      // The run does not spin: it says that it cannot go on.
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("closure_incomplete");
      expect(status.blockedReason).toBe("closure_incomplete");
      expect(port.sendCount).toBe(0);
    } finally {
      second.close();
    }
  });

  it("says that a run cannot go on instead of waiting without a reason", async () => {
    const port = makePort(directPassScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const runId = started.run.runId;
      const dispatch = service.database.getLastDispatch(runId)!;
      // The dispatch ended and nothing says what comes next.
      service.database.updateDispatch(dispatch.dispatchId, { status: "completed" });

      const status = await service.advance(runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("no_progress");
      expect(status.blockedReason).toBe("no_progress");
    } finally {
      service.close();
    }
  });

  it("rebuilds the next dispatch of a run whose host died after the decision", async () => {
    // The state of a run of an older implementation: the decision of the
    // Orchestrator is on disk, the run is still active and there is no
    // next dispatch.
    const port = makePort(directPassScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const runId = started.run.runId;
      const store = service.database;
      const dispatch = store.getLastDispatch(runId)!;
      store.insertIntent("int_legacy", runId, dispatch.dispatchId, {
        schema_version: "0.1.0",
        run_id: runId,
        task_ref: "task_repair",
        decision: "dispatch",
        target_role: "builder",
        instruction: "Do the work.",
        files: ["packages/maef-orchestrator/src"],
        commands: ["pnpm run test"],
        network: [],
        prior_reports: [],
        reason: "the task contract lets the Builder start",
      });
      store.updateDispatch(dispatch.dispatchId, { status: "completed", intentRef: "int_legacy" });
      expect(store.getActiveRunByProject("project_repair")?.state).toBe("active");

      const status = await service.advance(runId, { maxSteps: 1 });
      // The next step is rebuilt from the stored decision. The decision
      // was not sent again: the run went on with a new message key.
      expect(status.dispatches).toHaveLength(2);
      expect(status.dispatches[1]?.targetRole).toBe("builder");
      expect(status.dispatches[1]?.status).toBe("prepared");
      expect(status.dispatches[1]?.messageKey).not.toBe(status.dispatches[0]?.messageKey);
      expect(port.sendCount).toBe(0);
    } finally {
      service.close();
    }
  });
});

describe("the body of the input (R11)", () => {
  it("refuses an input that is not the body the host sent", async () => {
    const port = makePort(directPassScript, {
      rewriteInput: (text) => text.replace("task_input", "a body of somebody else"),
    });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("input_body_mismatch");
      expect(status.reports).toHaveLength(0);
    } finally {
      service.close();
    }
  });

  it("refuses a body that names another run", async () => {
    const body = JSON.stringify({
      kind: "assignment",
      run_id: "run_other",
      task_ref: "task_repair",
      dispatch_id: "dsp_one",
      target_role: "builder",
      instruction: "Do the work.",
      files: [],
      commands: [],
      network: [],
      prior_reports: [],
    });
    const result = await attributeOutput(new BodyPort(body, body), {
      sessionId: "synthetic-session-builder",
      messageKey: "msg_one",
      role: "builder",
      expectedBody: body,
      runId: "run_repair",
      taskRef: "task_repair",
      dispatchId: "dsp_one",
    });
    // The body does not belong to this run.
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("input_run_mismatch");
  });

  it("refuses a body that names another task", async () => {
    const body = JSON.stringify({
      kind: "assignment",
      run_id: "run_repair",
      task_ref: "task_other",
      dispatch_id: "dsp_one",
      target_role: "builder",
      instruction: "Do the work.",
      files: [],
      commands: [],
      network: [],
      prior_reports: [],
    });
    const result = await attributeOutput(new BodyPort(body, body), {
      sessionId: "synthetic-session-builder",
      messageKey: "msg_one",
      role: "builder",
      expectedBody: body,
      runId: "run_repair",
      taskRef: "task_repair",
      dispatchId: "dsp_one",
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("input_task_mismatch");
  });

  it("refuses a body that names another role", async () => {
    const body = JSON.stringify({
      kind: "assignment",
      run_id: "run_repair",
      task_ref: "task_repair",
      dispatch_id: "dsp_one",
      target_role: "guardian",
      instruction: "Do the work.",
      files: [],
      commands: [],
      network: [],
      prior_reports: [],
    });
    const result = await attributeOutput(new BodyPort(body, body), {
      sessionId: "synthetic-session-builder",
      messageKey: "msg_one",
      role: "builder",
      expectedBody: body,
      runId: "run_repair",
      taskRef: "task_repair",
      dispatchId: "dsp_one",
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("input_role_mismatch");
  });

  it("refuses a body that names another dispatch", async () => {
    const body = JSON.stringify({
      kind: "assignment",
      run_id: "run_repair",
      task_ref: "task_repair",
      dispatch_id: "dsp_other",
      target_role: "builder",
      instruction: "Do the work.",
      files: [],
      commands: [],
      network: [],
      prior_reports: [],
    });
    const result = await attributeOutput(new BodyPort(body, body), {
      sessionId: "synthetic-session-builder",
      messageKey: "msg_one",
      role: "builder",
      expectedBody: body,
      runId: "run_repair",
      taskRef: "task_repair",
      dispatchId: "dsp_one",
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("input_dispatch_mismatch");
  });

  it("refuses a body that names other reports", async () => {
    const body = JSON.stringify({
      kind: "control",
      run_id: "run_repair",
      task_ref: "task_repair",
      prior_reports: ["rpt_one"],
      required_reports: ["rpt_two"],
    });
    // The session shows a control message that names another report.
    const other = JSON.stringify({
      kind: "control",
      run_id: "run_repair",
      task_ref: "task_repair",
      prior_reports: ["rpt_one"],
      required_reports: ["rpt_three"],
    });
    const result = await attributeOutput(new BodyPort(body, other, "orchestrator"), {
      sessionId: "synthetic-session-orchestrator",
      messageKey: "msg_one",
      role: "orchestrator",
      expectedBody: body,
      runId: "run_repair",
      taskRef: "task_repair",
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("input_body_mismatch");
  });

  it("refuses a body that the host cannot read", async () => {
    const body = "not a body of the host";
    const result = await attributeOutput(new BodyPort(body, body), {
      sessionId: "synthetic-session-builder",
      messageKey: "msg_one",
      role: "builder",
      expectedBody: body,
      runId: "run_repair",
      taskRef: "task_repair",
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("expected_body_unreadable");
  });

  it("refuses an answer when the host does not know what it sent", async () => {
    const result = await attributeOutput(new BodyPort("", ""), {
      sessionId: "synthetic-session-builder",
      messageKey: "msg_one",
      role: "builder",
      expectedBody: "",
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("expected_body_missing");
  });
});

describe("the request of a resume (R12)", () => {
  /** A run that waits for a human. */
  async function pausedRun(service: WorkLoopService): Promise<string> {
    const started = service.start(makeInput());
    await service.advance(started.run.runId);
    expect(service.status(started.run.runId).run.state).toBe("paused");
    return started.run.runId;
  }

  it("refuses an action that is not one of the three of the contract", async () => {
    const port = makePort(pauseScript);
    const service = openService(port);
    try {
      const runId = await pausedRun(service);
      const before = service.status(runId);
      expect(() =>
        service.resume(runId, {
          action: "continue_all" as never,
          note: "a human says so",
        }),
      ).toThrowError(/not one of/);
      // Nothing happened: the run is still paused, no dispatch was
      // written and no decision of the human was recorded.
      const status = service.status(runId);
      expect(status.run.state).toBe("paused");
      expect(status.dispatches).toHaveLength(before.dispatches.length);
      expect(status.events.length).toBe(before.events.length);
      expect(status.pauses.length).toBe(before.pauses.length);
    } finally {
      service.close();
    }
  });

  it("refuses a request without an action", async () => {
    const port = makePort(pauseScript);
    const service = openService(port);
    try {
      const runId = await pausedRun(service);
      expect(() => service.resume(runId, {} as never)).toThrowError(
        /action of the resume is not a string/,
      );
      expect(service.status(runId).dispatches).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("refuses a request whose action is not a string", async () => {
    const port = makePort(pauseScript);
    const service = openService(port);
    try {
      const runId = await pausedRun(service);
      expect(() => service.resume(runId, { action: 42 as never })).toThrowError(
        /action of the resume is not a string/,
      );
      expect(service.status(runId).dispatches).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("refuses a request with a field that the contract does not name", async () => {
    const port = makePort(pauseScript);
    const service = openService(port);
    try {
      const runId = await pausedRun(service);
      expect(() =>
        service.resume(runId, {
          action: "continue",
          note: "a human says so",
          force: true,
        } as never),
      ).toThrowError(/is not part of a resume/);
      expect(service.status(runId).dispatches).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("refuses a request whose action is a name of the prototype", async () => {
    const port = makePort(pauseScript);
    const service = openService(port);
    try {
      const runId = await pausedRun(service);
      expect(() =>
        service.resume(runId, { action: "constructor" as never }),
      ).toThrowError(/not one of/);
      expect(service.status(runId).dispatches).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("refuses a request that is not an object", async () => {
    const port = makePort(pauseScript);
    const service = openService(port);
    try {
      const runId = await pausedRun(service);
      expect(() => service.resume(runId, "continue" as never)).toThrowError(
        /is not an object/,
      );
      expect(service.status(runId).dispatches).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("still refuses a retry and still keeps an unknown dispatch unknown", async () => {
    const port = makePort(directPassScript, { sendMode: "reject_before_accept" });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      const unknown = service.status(started.run.runId).dispatches[0]!;
      expect(() =>
        service.resume(started.run.runId, {
          dispatchId: unknown.dispatchId,
          action: "retry",
          note: "the human wants it tried again",
        }),
      ).toThrowError(/never sent again with a new key/);
      const status = service.status(started.run.runId);
      expect(status.dispatches).toHaveLength(1);
      expect(port.sendCount).toBe(1);
      expect(
        status.events.some((event) => event.kind === "dispatch.retry_refused"),
      ).toBe(true);
    } finally {
      service.close();
    }
  });
});
