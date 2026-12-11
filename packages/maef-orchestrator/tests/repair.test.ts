import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf, type FakePortOptions } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import {
  directPassScript,
  earlySummarizeScript,
  pauseThenContinueScript,
  staleCitationScript,
  stopThenErrorScript,
  toolThenFinalScript,
  type FakeScript,
  type FakeTurnContext,
} from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The behaviour of the host against the counter-examples of the review.
 *
 * Every test here is one row of the reproduction table of
 * `docs/reviews/MAEF-work-loop-fake-review.md`: what the old
 * implementation did and what the host does now. The answers come from
 * scripts of the synthetic stand-in; nothing here proves anything about a
 * model.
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

let workspace: string;
let projectDir: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-repair-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-repair-project-"));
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

/** A script whose Orchestrator answers with the bodies the test wrote. */
function scriptOf(
  orchestratorTurns: readonly ((context: FakeTurnContext) => Record<string, unknown>)[],
): FakeScript {
  return {
    name: "direct_pass",
    faultInjection: false,
    description: "the orchestrator answers with what the test wrote",
    turns: {
      orchestrator: orchestratorTurns.map((respond) => ({ respond: (context) => ({ body: respond(context) }) })),
      builder: [],
      guardian: [],
    },
  };
}

describe("the counter-examples of the review", () => {
  it("sends every dispatch exactly once when two advances run at the same time", async () => {
    // The old implementation sent the same message twice when two callers
    // awaited the same acknowledgement.
    const port = makePort(directPassScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      await Promise.all([
        service.advance(started.run.runId),
        service.advance(started.run.runId),
      ]);

      const keys = port.sends.map((send) => send.messageKey);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.length).toBe(5);
      const status = service.status(started.run.runId);
      expect(status.run.state).toBe("completed");
      expect(status.dispatches.every((dispatch) => dispatch.status === "completed")).toBe(true);
    } finally {
      service.close();
    }
  });

  it("sends nothing when a new owner advances the run of the old owner", async () => {
    // The old implementation sent the dispatch of the old owner after the
    // takeover.
    const port = makePort(directPassScript);
    const first = openService(port, "epoch_one", "owner_one");
    const started = first.start(makeInput());
    first.close();
    expect(port.sendCount).toBe(0);

    const second = openService(port, "epoch_two", "owner_two");
    try {
      await second.advance(started.run.runId);
      expect(port.sendCount).toBe(0);
      const status = second.status(started.run.runId);
      expect(status.dispatches[0]?.status).toBe("unknown");
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("owner_changed_before_send");
    } finally {
      second.close();
    }
  });

  it("gives the team back when a task ended and takes it again for the next task", async () => {
    // The old implementation kept the ownership of the three sessions for
    // ever, so the second task of the same team failed with SESSION_BUSY.
    const firstPort = makePort(directPassScript);
    const first = openService(firstPort);
    let firstRunId: string;
    try {
      const started = first.start(makeInput({ projectRef: "project_one" }));
      firstRunId = started.run.runId;
      const status = await first.advance(started.run.runId);
      expect(status.run.state).toBe("completed");
      // The team is released together with the terminal state of the run.
      expect(first.database.listSessionOwners(started.run.runId)).toHaveLength(0);
    } finally {
      first.close();
    }

    // The next task uses the same three sessions with a fresh stand-in.
    const secondPort = makePort(directPassScript);
    const second = openService(secondPort);
    try {
      const started = second.start(makeInput({ projectRef: "project_two" }));
      expect(started.run.runId).not.toBe(firstRunId);
      const status = await second.advance(started.run.runId);
      expect(status.run.state).toBe("completed");
    } finally {
      second.close();
    }
  });

  it("leaves no active run behind when the start of a task fails", async () => {
    // The old implementation wrote the run before it took the sessions, so
    // a conflict left an active run that blocked every later start.
    const port = makePort(directPassScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput({ projectRef: "project_one" }));
      expect(started.run.state).toBe("active");

      // A second run of another project wants a session that the first run
      // owns. The start of the second run has to fail as a whole.
      const now = new Date().toISOString();
      expect(() =>
        service.database.startRun({
          run: {
            runId: "run_second",
            baselineId: "maef.coding-team",
            baselineVersion: "0.1.0",
            baselineSha256: "0".repeat(64),
            taskRef: "task_second",
            taskInput: "Deliver the agreed change inside the granted scope and review it.",
            projectRef: "project_two",
            projectDir,
            stateDir: join(workspace, "state"),
            coreStoreId: "store_test",
            coreEpoch: "epoch_core",
            policy: POLICY,
            state: "active",
            budgetTotal: POLICY.budget,
            budgetReserved: 0,
            budgetConsumed: 0,
            startedAt: now,
            deadlineAt: now,
            createdAt: now,
            updatedAt: now,
          },
          roles: [{ sessionId: "synthetic-session-builder", role: "builder" }],
          roleViews: [],
          factViews: [],
          initialDispatch: {
            dispatchId: "dsp_second",
            source: "contract",
            targetRole: "builder",
            targetSessionId: "synthetic-session-builder",
            messageKey: "msg_second",
            body: "{}",
            budgetCost: 1,
          },
        }),
      ).toThrowError(/already has an owner/);
      // No orphan run of the second project exists.
      expect(service.database.getActiveRunByProject("project_two")).toBeNull();
      expect(service.database.getRun("run_second")).toBeNull();
    } finally {
      service.close();
    }
  });

  it("refuses an output of another session", async () => {
    // The old implementation took the output of another session as the
    // answer of the dispatch.
    const port = makePort(directPassScript, {
      injectAfterInput: ({ sessionId, role }) => ({
        id: "syn-msg-other-session",
        role,
        sessionId: `${sessionId}-other`,
        kind: "assistant",
        text: "{}",
        finish: "stop",
        complete: true,
        createdAt: "2026-01-01T00:00:10.000Z",
      }),
    });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("output_session_mismatch");
      expect(status.reports).toHaveLength(0);
    } finally {
      service.close();
    }
  });

  it("refuses an answer that a later failure follows", async () => {
    // The old implementation took the first answer and ignored the
    // failure that came after it.
    const port = makePort(stopThenErrorScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("terminal_state");
      expect(status.reports).toHaveLength(0);
    } finally {
      service.close();
    }
  });

  it("refuses pages that contradict themselves", async () => {
    // The old implementation accepted a page that says it is complete and
    // names a cursor anyway.
    const port = makePort(directPassScript, { pagination: "contradictory_complete" });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("pagination_contradiction");
    } finally {
      service.close();
    }
  });

  it("accepts a role that answers after a tool turn", async () => {
    // The old implementation blocked a complete answer that followed a
    // tool call.
    const port = makePort(toolThenFinalScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");
      expect(status.reports.map((report) => report.body["outcome"])).toEqual([
        "delivered",
        "approved",
      ]);
    } finally {
      service.close();
    }
  });

  it("does not close a run that no Builder and no Guardian delivered", async () => {
    // The old implementation marked the run completed on the first
    // summary of the Orchestrator.
    const script = scriptOf([
      (context) => ({
        schema_version: "0.1.0",
        run_id: context.runId,
        task_ref: context.taskRef,
        decision: "summarize",
        prior_reports: [],
        reason: "the Orchestrator believes the work is done",
      }),
    ]);
    const port = makePort(script);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("closure_incomplete");
      expect(status.reports).toHaveLength(0);
    } finally {
      service.close();
    }
  });

  it("refuses a decision that does not name the report the host asked for", async () => {
    // The old implementation accepted a decision that named an old report
    // of the same run and skipped the newest review.
    const port = makePort(staleCitationScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("invalid_intent");
      expect(status.pauses[0]?.evidence.join(" ")).toContain("report");
      // The Guardian of the run did speak; the decision did not name its
      // report.
      expect(status.reports.some((report) => report.role === "guardian")).toBe(true);
    } finally {
      service.close();
    }
  });

  it("does not close a run that the Guardian did not review", async () => {
    // The old implementation marked the run completed on the summary of
    // the Orchestrator, without a review of the Guardian.
    const port = makePort(earlySummarizeScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("closure_incomplete");
      expect(status.reports.some((report) => report.role === "guardian")).toBe(false);
    } finally {
      service.close();
    }
  });

  it("refuses a decision that leans on an old report", async () => {
    // The old implementation accepted a decision that named an old report
    // of the same run.
    const script = scriptOf([
      (context) => ({
        schema_version: "0.1.0",
        run_id: context.runId,
        task_ref: context.taskRef,
        decision: "dispatch",
        target_role: "builder",
        instruction: "Do the work.",
        files: ["packages/maef-orchestrator/src"],
        commands: ["pnpm run test"],
        network: [],
        // The name of a report that does not exist in this run.
        prior_reports: ["rpt_not_in_this_run"],
        reason: "the decision leans on an old report",
      }),
    ]);
    const port = makePort(script);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("stale_reference");
      expect(status.pauses[0]?.evidence.join(" ")).toContain("rpt_not_in_this_run");
    } finally {
      service.close();
    }
  });

  it("refuses a path that leaves the granted scope", async () => {
    // The old implementation accepted a path that only shared a prefix.
    const script = scriptOf([
      (context) => ({
        schema_version: "0.1.0",
        run_id: context.runId,
        task_ref: context.taskRef,
        decision: "dispatch",
        target_role: "builder",
        instruction: "Do the work.",
        files: ["packages/maef-orchestrator/../../outside"],
        commands: ["pnpm run test"],
        network: [],
        prior_reports: [],
        reason: "the decision walks out of the granted scope",
      }),
    ]);
    const repeated = { ...script, turns: { ...script.turns, orchestrator: Array.from({length: 3}, () => script.turns.orchestrator[0]!) } };
    const port = makePort(repeated);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("policy_violation");
      // Nothing was sent to a role.
      expect(port.sendCount).toBe(3);
      expect(service.status(started.run.runId).dispatches.every(d => d.targetRole === "orchestrator")).toBe(true);
    } finally {
      service.close();
    }
  });

  it("refuses a command that chains another command", async () => {
    // The old implementation accepted a command that only started with the
    // granted command.
    const script = scriptOf([
      (context) => ({
        schema_version: "0.1.0",
        run_id: context.runId,
        task_ref: context.taskRef,
        decision: "dispatch",
        target_role: "builder",
        instruction: "Do the work.",
        files: ["packages/maef-orchestrator/src"],
        commands: ["pnpm run test && echo synthetic_no_execution"],
        network: [],
        prior_reports: [],
        reason: "the decision chains another command",
      }),
    ]);
    const repeated = { ...script, turns: { ...script.turns, orchestrator: Array.from({length: 3}, () => script.turns.orchestrator[0]!) } };
    const port = makePort(repeated);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("policy_violation");
      expect(port.sendCount).toBe(3);
      expect(service.status(started.run.runId).dispatches.every(d => d.targetRole === "orchestrator")).toBe(true);
    } finally {
      service.close();
    }
  });

  it("pauses when the wall clock of the run is over", async () => {
    // The old implementation had no deadline for the run at all.
    let now = Date.parse("2026-11-16T10:00:00.000Z");
    const port = makePort(directPassScript);
    const service = openService(port, "epoch_one", "owner_one", () => now);
    try {
      const started = service.start(
        makeInput({ policy: { ...POLICY, wallClockMs: 1 } }),
      );
      // The run starts with a budget of one millisecond of wall clock.
      expect(started.run.deadlineAt).toBe("2026-11-16T10:00:00.001Z");
      now = Date.parse("2026-11-16T10:05:00.000Z");
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("wall_clock_exhausted");
      expect(port.sendCount).toBe(0);
    } finally {
      service.close();
    }
  });

  it("drops an answer that comes after the deadline of the request", async () => {
    // The port answers after the deadline of the host. The late answer has
    // no effect on the state of the run.
    const port = makePort(directPassScript, { sendMode: "late_ack", lateAckMs: 400 });
    const service = openService(port);
    try {
      const started = service.start(
        makeInput({ policy: { ...POLICY, requestTimeoutMs: 50 } }),
      );
      const status = await service.advance(started.run.runId);
      expect(status.dispatches[0]?.status).toBe("unknown");
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("send_timeout");

      // The late answer arrives after the run gave up.
      await new Promise((resolve) => setTimeout(resolve, 500));
      const after = service.status(started.run.runId);
      expect(after.dispatches[0]?.status).toBe("unknown");
      expect(after.run.state).not.toBe("completed");
      expect(port.sendCount).toBe(1);
    } finally {
      service.close();
    }
  });

  it("writes a report once when the local commit of the host fails first", async () => {
    // The output is in the session; the write of the report fails. The
    // next attempt writes the report once and not twice.
    const port = makePort(directPassScript);
    const faults = { failNextReportCommit: true };
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_one",
      ownerId: "owner_one",
      faults,
    });
    try {
      const started = service.start(makeInput());
      const first = await service.advance(started.run.runId);
      expect(first.events.some((event) => event.kind === "report.commit_failed")).toBe(true);
      // The dispatch of the Builder is still open: the report is not lost,
      // it is only not written yet.
      expect(first.reports).toHaveLength(0);

      const second = await service.advance(started.run.runId);
      const builderReports = second.reports.filter((report) => report.role === "builder");
      expect(builderReports).toHaveLength(1);
      // The report of the Builder was not written twice.
      expect(
        second.events.filter(
          (event) => event.kind === "report.accepted" && event.detail["role"] === "builder",
        ).length,
      ).toBe(1);
    } finally {
      service.close();
    }
  });

  it("keeps the deadline of a run over a restart", async () => {
    const now = Date.parse("2026-11-16T10:00:00.000Z");
    const port = makePort(directPassScript);
    const first = openService(port, "epoch_one", "owner_one", () => now);
    let deadlineAt: string;
    try {
      const started = first.start(makeInput());
      deadlineAt = started.run.deadlineAt;
    } finally {
      first.close();
    }
    const second = openService(port, "epoch_two", "owner_two", () => now);
    try {
      const status = second.status(
        second.database.getActiveRunByProject("project_repair")?.runId ?? "",
      );
      expect(status.run.deadlineAt).toBe(deadlineAt);
    } finally {
      second.close();
    }
  });

  it("continues a paused run after a restart", async () => {
    // The old implementation had no way to continue a run that paused for
    // a human.
    // The stand-in keeps the sessions across the restart: a session of a
    // role does not disappear because the host died.
    const port = makePort(pauseThenContinueScript);
    const first = openService(port);
    let runId: string;
    try {
      const started = first.start(makeInput());
      runId = started.run.runId;
      const status = await first.advance(runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("orchestrator_pause");
    } finally {
      first.close();
    }

    const second = openService(port, "epoch_two", "owner_two");
    try {
      const resumed = second.resume(runId, {
        action: "continue",
        note: "a human read the session and continues the run",
      });
      expect(resumed.run.state).toBe("active");
      const next = resumed.dispatches[resumed.dispatches.length - 1]!;
      expect(next.targetRole).toBe("orchestrator");
      expect(next.status).toBe("prepared");

      const status = await second.advance(runId);
      expect(status.run.state).toBe("completed");
      expect(status.reports.map((report) => report.body["outcome"])).toEqual([
        "delivered",
        "approved",
      ]);
    } finally {
      second.close();
    }
  });
});
