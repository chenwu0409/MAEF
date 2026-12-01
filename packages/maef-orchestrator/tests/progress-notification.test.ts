import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  intermediateOutputsOf,
  jsonObjectsOf,
  progressNotificationsOf,
} from "../src/attribution";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript, type FakeScript } from "../src/fakes/scripts";
import type { PortMessage } from "../src/port";
import { decodeEnvelope } from "../src/protocol";
import { WorkLoopService, type WorkLoopFaults } from "../src/service";
import { buildTaskContract, reportingTriggers } from "../src/task-contract";
import {
  PROGRESS_NOTIFICATION_SHAPE,
  type RoleBinding,
  type WorkLoopRole,
  type WorkLoopStartInput,
} from "../src/types";

/**
 * The progress notification of a role.
 *
 * A progress notification is the third kind of message of a role: it is
 * neither a delivery nor a request for a pause. These tests watch three
 * things:
 *
 * - the **recognition** is a pure function of the outputs of a dispatch:
 *   it reads what it is given and it writes nothing, so a test may call it
 *   directly and may call it twice;
 * - the **shape** of the notification is one string, and the condition of
 *   the progress trigger of the contract carries it word for word;
 * - the **run** writes exactly one event for one notification, and the
 *   notification costs no dispatch, no budget and no call of the
 *   Orchestrator.
 */

/** The roles of the run of these tests. */
const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

/** The scope of the run of these tests. */
const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

/** The run and the task of the notifications of these tests. */
const RUN_ID = "run_progress";
const TASK_REF = "task_progress";
const DISPATCH_ID = "dsp_progress";

/**
 * One output of a session.
 *
 * The output is a message of the stand-in: it has an id, a role, a
 * session and a time. The text is what the role wrote.
 */
function outputOf(id: string, text: string, role: WorkLoopRole = "builder"): PortMessage {
  return {
    id,
    role,
    sessionId: `synthetic-session-${role}`,
    kind: "assistant",
    text,
    finish: "stop",
    complete: true,
    createdAt: new Date(Date.parse("2026-01-01T00:00:00.000Z") + 1000).toISOString(),
  };
}

/** The context the recogniser needs: the dispatch and the run. */
const CONTEXT = {
  role: "builder" as const,
  dispatchId: DISPATCH_ID,
  runId: RUN_ID,
  taskRef: TASK_REF,
};

/**
 * The body of the report of the Builder.
 *
 * It is the report of the version 0.1.0: the run of these tests says
 * nothing about the version 0.2.0 and about its fields.
 */
function builderReport(context: {
  readonly runId: string;
  readonly dispatchId: string | null;
}): Record<string, unknown> {
  return {
    schema_version: "0.1.0",
    run_id: context.runId,
    dispatch_id: context.dispatchId ?? "",
    role: "builder",
    outcome: "delivered",
    summary: "The change is implemented inside the allowed paths.",
    artifacts: [],
    findings: [],
  };
}

/**
 * The run whose Builder says something while it is at work.
 *
 * The Builder writes the notification first and its delivery afterwards:
 * the last output of a dispatch is its answer, and everything before it is
 * what the role said while it was at work. The stand-in writes the body of
 * the turn first and the messages that follow it afterwards, so the
 * notification is an intermediate output and the report is the answer.
 */
const progressScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the Builder sends a progress notification before it delivers",
  turns: {
    orchestrator: directPassScript.turns.orchestrator,
    builder: [
      {
        respond: (context) => ({
          body: JSON.stringify({
            kind: "progress",
            summary: "the first half of the work is done",
            checkpoint: "checkpoint-1",
          }),
          finish: "stop",
          complete: true,
          followUps: [{ body: builderReport(context), finish: "stop", complete: true }],
        }),
      },
    ],
    guardian: directPassScript.turns.guardian,
  },
};

/**
 * A run of these tests.
 *
 * The run writes into a directory of its own and the project of the run is
 * a fixture project of its own: the tests share nothing with the tests of
 * the other requirements.
 */
function harness(script: FakeScript, faults?: WorkLoopFaults) {
  const runDir = mkdtempSync(join(tmpdir(), "maef-progress-run-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-progress-project-"));
  writeFixtureProject(projectDir, { taskRef: TASK_REF });
  const port = new FakeWorkLoopPort({
    roleBySession: roleMapOf(ROLES),
    script,
  });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_test",
    ownerId: "owner_test",
    ...(faults === undefined ? {} : { faults }),
  });
  const input: WorkLoopStartInput = {
    taskRef: TASK_REF,
    projectRef: "project_progress",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core_test",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
  };
  return {
    port,
    service,
    input,
    runDir,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

/** The events of one kind of one run. */
function eventsOfKind(
  events: readonly { readonly kind: string; readonly detail: Record<string, unknown> }[],
  kind: string,
): { readonly kind: string; readonly detail: Record<string, unknown> }[] {
  return events.filter((event) => event.kind === kind);
}

/**
 * The recognition of a progress notification.
 *
 * The recogniser is a pure function: it reads the outputs it is given and
 * it writes nothing. The tests below call it directly, without a run and
 * without a file.
 */
describe("the recognition of a progress notification", () => {
  it("recognises the notification of an output that is not the answer", () => {
    const outputs = [
      outputOf("syn-msg-0001", '{"kind":"progress","summary":"the first half is done"}'),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    const notifications = progressNotificationsOf(outputs, CONTEXT);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toEqual({
      role: "builder",
      dispatchId: DISPATCH_ID,
      messageId: "syn-msg-0001",
      channel: "progress",
      summary: "the first half is done",
    });
  });

  it("carries the checkpoint of the notification when the role named one", () => {
    const outputs = [
      outputOf(
        "syn-msg-0001",
        '{"kind":"progress","summary":"the first half is done","checkpoint":"checkpoint-1"}',
      ),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    const notifications = progressNotificationsOf(outputs, CONTEXT);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.checkpoint).toBe("checkpoint-1");
  });

  it("never recognises the answer of the dispatch", () => {
    // The last output of a dispatch is its delivery: it is never a
    // notification, even when it carries the shape of one.
    const outputs = [
      outputOf("syn-msg-0001", '{"kind":"progress","summary":"this is the answer"}'),
    ];
    expect(progressNotificationsOf(outputs, CONTEXT)).toEqual([]);
  });

  it("refuses a notification without a summary", () => {
    const outputs = [
      outputOf("syn-msg-0001", '{"kind":"progress"}'),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    expect(progressNotificationsOf(outputs, CONTEXT)).toEqual([]);
  });

  it("refuses a notification whose summary says nothing", () => {
    const outputs = [
      outputOf("syn-msg-0001", '{"kind":"progress","summary":"   "}'),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    expect(progressNotificationsOf(outputs, CONTEXT)).toEqual([]);
  });

  it("refuses a notification of another kind of message", () => {
    const outputs = [
      outputOf("syn-msg-0001", '{"kind":"report","summary":"this is not a notification"}'),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    expect(progressNotificationsOf(outputs, CONTEXT)).toEqual([]);
  });

  it("refuses a notification that names another run", () => {
    const outputs = [
      outputOf(
        "syn-msg-0001",
        '{"kind":"progress","summary":"the first half is done","run_id":"run_other"}',
      ),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    // The host fails closed: it does not guess and it writes nothing.
    expect(progressNotificationsOf(outputs, CONTEXT)).toEqual([]);
  });

  it("refuses a notification that names another task", () => {
    const outputs = [
      outputOf(
        "syn-msg-0001",
        '{"kind":"progress","summary":"the first half is done","task_ref":"task_other"}',
      ),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    expect(progressNotificationsOf(outputs, CONTEXT)).toEqual([]);
  });

  it("refuses a notification whose checkpoint says nothing", () => {
    const outputs = [
      outputOf(
        "syn-msg-0001",
        '{"kind":"progress","summary":"the first half is done","checkpoint":""}',
      ),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    expect(progressNotificationsOf(outputs, CONTEXT)).toEqual([]);
  });

  it("changes nothing of the outputs it is given", () => {
    const outputs = [
      outputOf("syn-msg-0001", '{"kind":"progress","summary":"the first half is done"}'),
      outputOf("syn-msg-0002", '{"schema_version":"0.1.0","role":"builder"}'),
    ];
    const before = outputs.map((output) => `${output.id}:${output.text}`);
    const first = progressNotificationsOf(outputs, CONTEXT);
    const second = progressNotificationsOf(outputs, CONTEXT);
    // The function is pure: two calls are the same answer and the inputs
    // are the inputs.
    expect(second).toEqual(first);
    expect(outputs.map((output) => `${output.id}:${output.text}`)).toEqual(before);
  });

  it("hands out the outputs that are not the answer", () => {
    const first = outputOf("syn-msg-0001", "one");
    const second = outputOf("syn-msg-0002", "two");
    expect(intermediateOutputsOf([first, second])).toEqual([first]);
    expect(intermediateOutputsOf([first])).toEqual([]);
    expect(intermediateOutputsOf([])).toEqual([]);
  });

  it("reads the JSON objects of a text and nothing else", () => {
    expect(jsonObjectsOf('before {"kind":"progress"} after')).toHaveLength(1);
    // A block that is not JSON is not a candidate: the scanner does not
    // repair it.
    expect(jsonObjectsOf("{not json}")).toEqual([]);
    // A brace inside a string is a character of the text and not a brace
    // of the object.
    const objects = jsonObjectsOf('{"a":"}"}');
    expect(objects).toHaveLength(1);
    expect(objects[0]?.["a"]).toBe("}");
  });
});

/**
 * The shape of the notification in the contract of the task.
 *
 * The shape is one string, and the condition of the progress trigger
 * carries it word for word: a role that reads the contract reads the JSON
 * object it has to write.
 */
describe("the shape of the notification in the contract", () => {
  it("is one JSON object that names the kind and a summary", () => {
    const shape = JSON.parse(PROGRESS_NOTIFICATION_SHAPE) as Record<string, unknown>;
    expect(shape["kind"]).toBe("progress");
    expect(typeof shape["summary"]).toBe("string");
    expect((shape["summary"] as string).length).toBeGreaterThan(0);
    // The kind is written the way the recogniser reads it.
    expect(PROGRESS_NOTIFICATION_SHAPE).toContain('"kind":"progress"');
  });

  it("is in the condition of the progress trigger word for word", () => {
    const trigger = reportingTriggers().find((entry) => entry.channel === "progress");
    expect(trigger).toBeDefined();
    if (!trigger) return;
    expect(trigger.condition).toContain(PROGRESS_NOTIFICATION_SHAPE);
    // The shape is one string: the condition carries it once and not a
    // second copy of it in another shape.
    expect(trigger.condition.split(PROGRESS_NOTIFICATION_SHAPE)).toHaveLength(2);
  });

  it("is in the contract of an assignment word for word", () => {
    const contract = buildTaskContract({
      runId: RUN_ID,
      projectRef: "project_progress",
      taskRef: TASK_REF,
      role: "builder",
      objective: "Implement the agreed change.",
      dispatchId: DISPATCH_ID,
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-01T01:00:00.000Z",
      acIds: ["AC-FIXTURE-001"],
      inputs: [],
      allowedWritePaths: ["packages/maef-orchestrator/src"],
      allowedCommands: [["pnpm", "run", "test"]],
      network: "deny",
      expectedOutputs: ["packages/maef-orchestrator/src"],
      verificationCommands: [["pnpm", "run", "test"]],
      sopTaskSha256: "0".repeat(64),
      timeoutSeconds: 5,
    });
    const triggers = contract["reporting_triggers"] as { channel: string; condition: string }[];
    const progress = triggers.find((trigger) => trigger.channel === "progress");
    expect(progress).toBeDefined();
    if (!progress) return;
    expect(progress.condition).toContain(PROGRESS_NOTIFICATION_SHAPE);
  });

  it("tells the three kinds of message apart", () => {
    const triggers = reportingTriggers();
    expect(triggers.map((trigger) => trigger.channel)).toEqual(["progress", "pause", "report"]);
    // A progress notification costs no dispatch and no call of the
    // Orchestrator: a request for a pause is a decision and a decision is
    // a dispatch.
    const progress = triggers.find((trigger) => trigger.channel === "progress");
    const pause = triggers.find((trigger) => trigger.channel === "pause");
    expect(progress?.requires_new_dispatch).toBe(false);
    expect(pause?.requires_new_dispatch).toBe(true);
  });
});

/**
 * The notification in a run.
 *
 * The host writes **one** event for one notification, and the notification
 * costs nothing: no dispatch, no budget and no call of the Orchestrator.
 */
describe("the notification in a run", () => {
  it("writes exactly one event for one notification", async () => {
    const run = harness(progressScript);
    try {
      const started = run.service.start(run.input);
      const status = await run.service.advance(started.run.runId);
      const notified = eventsOfKind(status.events, "progress.notified");
      expect(notified).toHaveLength(1);
      const detail = notified[0]?.detail ?? {};
      expect(detail["role"]).toBe("builder");
      expect(detail["dispatch_id"]).toBeTruthy();
      expect(detail["message_id"]).toBeTruthy();
      expect(detail["channel"]).toBe("progress");
      expect(detail["summary"]).toBe("the first half of the work is done");
      expect(detail["checkpoint"]).toBe("checkpoint-1");
    } finally {
      run.close();
    }
  });

  it("costs no dispatch, no budget and no call of the Orchestrator", async () => {
    const withProgress = harness(progressScript);
    const plain = harness(directPassScript);
    try {
      const startedWith = withProgress.service.start(withProgress.input);
      const withStatus = await withProgress.service.advance(startedWith.run.runId);
      const startedPlain = plain.service.start(plain.input);
      const plainStatus = await plain.service.advance(startedPlain.run.runId);

      // The run with the notification is the run without it: the same
      // number of dispatches, the same budget and the same number of
      // messages for the Orchestrator.
      expect(withStatus.dispatches.length).toBe(plainStatus.dispatches.length);
      expect(withStatus.run.budgetConsumed).toBe(plainStatus.run.budgetConsumed);
      expect(
        withStatus.dispatches.filter((dispatch) => dispatch.targetRole === "orchestrator").length,
      ).toBe(plainStatus.dispatches.filter((dispatch) => dispatch.targetRole === "orchestrator").length);
      // The run itself went on and closed the same way.
      expect(withStatus.run.state).toBe(plainStatus.run.state);
    } finally {
      withProgress.close();
      plain.close();
    }
  });

  it("writes one event when the host reads the output of the dispatch again", async () => {
    // The write of the report fails once: the output stays in the session
    // and the dispatch stays sent, so the host reads the same output again.
    const run = harness(progressScript, { failNextReportCommit: true });
    try {
      const started = run.service.start(run.input);
      await run.service.advance(started.run.runId, { maxSteps: 4 });
      const second = await run.service.advance(started.run.runId);
      const notified = eventsOfKind(second.events, "progress.notified");
      // The same dispatch and the same message are written once.
      expect(notified).toHaveLength(1);
    } finally {
      run.close();
    }
  });

  it("carries the shape on the channel of the task input and nowhere else", async () => {
    const run = harness(progressScript);
    try {
      const started = run.service.start(run.input);
      await run.service.advance(started.run.runId);
      const assignment = run.port.sends.find(
        (send) => send.sessionId === "synthetic-session-builder",
      );
      expect(assignment).toBeDefined();
      if (!assignment) return;
      const envelope = decodeEnvelope(assignment.text);
      expect(envelope).not.toBeNull();
      if (!envelope) return;

      // The contract of the assignment is named by the task input of the
      // message: that is the channel the contract travels on.
      const contractPath = join(run.runDir, "contracts", `${assignment.dispatchId}.json`);
      // The index of the task input names the body with the path the role
      // reads it by.
      expect(envelope.task_input).toContain(
        contractPath.split("\\").join("/"),
      );
      const contract = JSON.parse(readFileSync(contractPath, "utf8")) as {
        reporting_triggers: { channel: string; condition: string }[];
      };
      const progress = contract.reporting_triggers.find(
        (trigger) => trigger.channel === "progress",
      );
      expect(progress).toBeDefined();
      if (!progress) return;
      // The contract of the assignment carries the shape of the
      // notification word for word.
      expect(progress.condition).toContain(PROGRESS_NOTIFICATION_SHAPE);

      // The shape is not a project rule: no view of the project rules
      // carries it.
      const views = envelope.role_profile.project_rule_views;
      expect(views.length).toBeGreaterThan(0);
      for (const view of views) {
        expect(view.content).not.toContain(PROGRESS_NOTIFICATION_SHAPE);
      }
    } finally {
      run.close();
    }
  });
});
