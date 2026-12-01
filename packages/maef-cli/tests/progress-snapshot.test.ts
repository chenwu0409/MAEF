import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildProgressSnapshot,
  progressLatestRoundPath,
  progressRoundIndexPath,
  progressRoundSnapshotPath,
  progressRoundsDirectory,
  progressSnapshotPath,
  writeProgressRoundSnapshot,
  writeProgressSnapshot,
  writeProgressSnapshotAndRound,
  type WorkLoopRunStatus,
} from "../src/work-loop-commands.js";
import {
  parseProgressRoundIndexText,
  parseProgressSnapshot,
  parseProgressSnapshotText,
  PROGRESS_SNAPSHOT_SCHEMA_VERSION,
} from "../../maef-gui/src/progress-view.js";

/**
 * The tests of the snapshot of the progress of the work loop.
 *
 * The snapshot is the whole data channel between the host of the work loop
 * and the desktop panel. These tests watch three things:
 *
 * - the snapshot carries the facts the panel shows: the events of the run,
 *   the work orders of the roles, the sessions of the three roles and the
 *   moments and the costs of the dispatches;
 * - the snapshot is written **atomically** and a write that fails is
 *   reported instead of thrown;
 * - the snapshot the host writes is a snapshot the read model reads.
 */

/** The state of a run, as the host of the work loop hands it over. */
function statusOfRun(): WorkLoopRunStatus {
  return {
    run: {
      runId: "run_cli",
      baselineId: "maef.coding-team",
      baselineVersion: "0.1.0",
      baselineSha256: "0123456789abcdef",
      taskRef: "B1-S1-Q",
      taskInput: "the task of the run",
      projectRef: "proj-1",
      projectDir: "F:/projects/MAEF",
      coreStoreId: "store-1",
      coreEpoch: "epoch-1",
      policy: {
        files: [],
        commands: [],
        network: [],
        budget: 8,
        wallClockMs: 3_600_000,
        requestTimeoutMs: 30_000,
      },
      state: "active",
      budgetTotal: 8,
      budgetReserved: 1,
      budgetConsumed: 3,
      startedAt: "2026-11-19T09:00:00.000Z",
      deadlineAt: "2026-11-19T12:00:00.000Z",
      createdAt: "2026-11-19T09:00:00.000Z",
      updatedAt: "2026-11-19T10:00:00.000Z",
    },
    dispatches: [
      {
        dispatchId: "dsp_1",
        runId: "run_cli",
        seq: 1,
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: "ses_orch",
        messageKey: "msg_1",
        ownerEpoch: "epoch-1",
        status: "completed",
        intentRef: "int_1",
        reportRef: null,
        budgetCost: 1,
        createdAt: "2026-11-19T09:00:00.000Z",
        updatedAt: "2026-11-19T09:10:00.000Z",
      },
      {
        dispatchId: "dsp_2",
        runId: "run_cli",
        seq: 2,
        source: "orchestrator",
        targetRole: "builder",
        targetSessionId: "ses_builder",
        messageKey: "msg_2",
        ownerEpoch: "epoch-1",
        status: "sent",
        intentRef: null,
        reportRef: null,
        budgetCost: 1,
        createdAt: "2026-11-19T09:10:00.000Z",
        updatedAt: "2026-11-19T09:10:00.000Z",
      },
    ],
    reports: [
      {
        reportId: "rpt_1",
        runId: "run_cli",
        dispatchId: "dsp_1",
        role: "builder",
        sessionId: "ses_builder",
        body: {
          outcome: "delivered",
          summary: "the builder did the work",
          artifacts: ["packages/maef-gui/src/progress-view.ts"],
          findings: ["one finding of the builder"],
        },
        createdAt: "2026-11-19T09:40:00.000Z",
      },
    ],
    pauses: [
      {
        pauseId: "pau_1",
        runId: "run_cli",
        dispatchId: null,
        reason: "budget_exhausted",
        knownState: "the run used 8 of 8 dispatches",
        unknownEffects: ["the last dispatch may still be at work"],
        nextSteps: ["a human decides what happens next"],
        evidence: ["the budget of the run is 8"],
        inputRefs: [],
        createdAt: "2026-11-19T10:00:00.000Z",
      },
    ],
    events: [
      {
        seq: 1,
        kind: "run.started",
        detail: { run_id: "run_cli", task_ref: "B1-S1-Q" },
        createdAt: "2026-11-19T09:00:00.000Z",
      },
      {
        seq: 2,
        kind: "dispatch.prepared",
        detail: { dispatch_id: "dsp_2", seq: 2, source: "orchestrator", target_role: "builder" },
        createdAt: "2026-11-19T09:10:00.000Z",
      },
    ],
    outstanding: [],
    blockedReason: null,
  } as unknown as WorkLoopRunStatus;
}

/** The extras of a snapshot: the work orders and the sessions. */
function extrasOfRun(): {
  intents: { intentId: string; dispatchId: string; body: Record<string, unknown> }[];
  sessions: { role: string; sessionId: string; model: string }[];
} {
  return {
    intents: [
      {
        intentId: "int_1",
        dispatchId: "dsp_1",
        body: {
          decision: "dispatch",
          target_role: "builder",
          reason: "the builder has to do the work",
          instruction: "write the code",
          known_state: "the files are read",
          next_steps: ["the builder writes the code"],
          unknown_effects: ["the build may fail"],
        },
      },
    ],
    sessions: [
      { role: "orchestrator", sessionId: "ses_orch", model: "the-model" },
      { role: "builder", sessionId: "ses_builder", model: "the-model" },
      { role: "guardian", sessionId: "ses_guardian", model: "the-model" },
    ],
  };
}

/** A root of a project in a temporary directory. */
function projectRoot(): string {
  return mkdtempSync(join(tmpdir(), "maef-cli-progress-"));
}

/**
 * The 32 moments of a real run that are not the heart beat of the host.
 *
 * They are the moments of the run of `run-09`: the start of the run, the
 * life of the five dispatches, the three work orders the roles handed back
 * (the last one closes the run and names no role), the two receipts and
 * the end of the run.
 */
const REAL_EVENTS: readonly {
  readonly kind: string;
  readonly detail: Record<string, unknown>;
}[] = [
  { kind: "run.started", detail: { run_id: "run_real" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_1", target_role: "orchestrator" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_1", target_role: "orchestrator" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_1", target_role: "orchestrator" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_1", decision: "dispatch" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_1", status: "completed" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_2", target_role: "builder" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_2", target_role: "builder" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_2", target_role: "builder" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_2", status: "sent" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_2", decision: "dispatch" } },
  { kind: "report.accepted", detail: { dispatch_id: "dsp_2", role: "builder" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_2", status: "completed" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_3", target_role: "guardian" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_3", target_role: "guardian" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_3", target_role: "guardian" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_3", status: "sent" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_3", decision: "dispatch" } },
  { kind: "report.accepted", detail: { dispatch_id: "dsp_3", role: "guardian" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_3", status: "completed" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_4", target_role: "builder" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_4", target_role: "builder" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_4", target_role: "builder" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_4", decision: "dispatch" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_4", status: "completed" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_5", target_role: "orchestrator" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_5", target_role: "orchestrator" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_5", target_role: "orchestrator" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_5", decision: "summarize" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_5", status: "completed" } },
  { kind: "run.continued", detail: { reason: "the host continued the run" } },
  { kind: "run.completed", detail: { reason: "the three roles are closed" } },
];

/** The number of the events of the run. */
const REAL_EVENT_COUNT = 1225;

/** The number of the heart beats of the host among them. */
const REAL_WAITING_COUNT = 1193;

/** The moment of the event of the given number. */
function realMomentOf(seq: number): string {
  return new Date(Date.parse("2026-11-19T09:00:00.000Z") + (seq - 1) * 500).toISOString();
}

/**
 * The status of a run of the shape of a real run.
 *
 * The events of the run are the 32 moments of the run and the 1193 heart
 * beats of the host: the host writes one of them every time it waits for
 * a role, and they are the noise the web panel filters out of its own
 * query and the panel of the product has to filter out of its timeline.
 */
function realStatusOfRun(): WorkLoopRunStatus {
  const events: {
    seq: number;
    kind: string;
    detail: Record<string, unknown>;
    createdAt: string;
  }[] = [];
  let seq = 0;
  const push = (kind: string, detail: Record<string, unknown>): void => {
    seq += 1;
    events.push({ seq, kind, detail, createdAt: realMomentOf(seq) });
  };
  for (const event of REAL_EVENTS) {
    push(event.kind, event.detail);
    for (let index = 0; index < 37; index += 1) {
      push("dispatch.waiting", { dispatch_id: "dsp_2", target_role: "builder" });
    }
  }
  while (events.length < REAL_EVENT_COUNT) {
    push("dispatch.waiting", { dispatch_id: "dsp_2", target_role: "builder" });
  }

  const dispatch = (
    index: number,
    source: string,
    targetRole: string,
    intentRef: string | null,
    reportRef: string | null,
  ) => ({
    seq: index,
    source,
    targetRole,
    targetSessionId: `ses_${targetRole}`,
    status: "completed",
    messageKey: `msg_${index}`,
    intentRef,
    reportRef,
    budgetCost: 1,
    createdAt: realMomentOf(index),
    updatedAt: realMomentOf(index),
    dispatchId: `dsp_${index}`,
    runId: "run_real",
    ownerEpoch: "epoch-1",
  });

  return {
    run: {
      runId: "run_real",
      baselineId: "maef.coding-team",
      baselineVersion: "0.1.0",
      baselineSha256: "0123456789abcdef",
      taskRef: "B1-S1-Q",
      taskInput: "the task of the run",
      projectRef: "proj-1",
      projectDir: "F:/projects/MAEF",
      coreStoreId: "store-1",
      coreEpoch: "epoch-1",
      policy: { files: [], commands: [], network: [], budget: 20, wallClockMs: 3_600_000, requestTimeoutMs: 30_000 },
      state: "completed",
      budgetTotal: 20,
      budgetReserved: 0,
      budgetConsumed: 5,
      startedAt: "2026-11-19T09:00:00.000Z",
      deadlineAt: "2026-11-19T12:00:00.000Z",
      createdAt: "2026-11-19T09:00:00.000Z",
      updatedAt: "2026-11-19T10:30:00.000Z",
    },
    dispatches: [
      dispatch(1, "contract", "orchestrator", "int_1", null),
      dispatch(2, "orchestrator", "builder", "int_2", "rpt_1"),
      dispatch(3, "orchestrator", "guardian", "int_3", "rpt_2"),
      dispatch(4, "orchestrator", "builder", "int_4", null),
      dispatch(5, "orchestrator", "orchestrator", "int_5", null),
    ],
    reports: [
      {
        reportId: "rpt_1",
        role: "builder",
        body: {
          outcome: "delivered",
          summary: "the builder did the work",
          artifacts: ["packages/maef-gui/src/progress-view.ts"],
          findings: ["one finding of the builder"],
        },
      },
      {
        reportId: "rpt_2",
        role: "guardian",
        body: {
          outcome: "approved",
          summary: "the guardian checked the work",
          artifacts: [],
          findings: [],
        },
      },
    ],
    pauses: [],
    events,
    outstanding: [],
    blockedReason: null,
  } as unknown as WorkLoopRunStatus;
}

/**
 * The work orders and the sessions of a run of the shape of a real run.
 *
 * The third work order closes the run: it names **no** role, and the key
 * of the role is not in its body at all. The host may not make a role up
 * for it and may not write an empty text for it.
 */
function realExtrasOfRun(): {
  intents: { intentId: string; dispatchId: string; body: Record<string, unknown> }[];
  sessions: { role: string; sessionId: string; model: string }[];
} {
  return {
    intents: [
      {
        intentId: "int_1",
        dispatchId: "dsp_1",
        body: {
          decision: "dispatch",
          target_role: "builder",
          reason: "the builder has to do the work",
          instruction: "write the code",
          known_state: "the files are read",
          next_steps: ["the builder writes the code"],
          unknown_effects: ["the build may fail"],
        },
      },
      {
        intentId: "int_2",
        dispatchId: "dsp_2",
        body: {
          decision: "dispatch",
          target_role: "guardian",
          reason: "the guardian has to check the work",
          instruction: "check the code",
          known_state: "the builder is done",
          next_steps: ["the guardian checks the code"],
          unknown_effects: ["the check may find a defect"],
        },
      },
      {
        intentId: "int_3",
        dispatchId: "dsp_5",
        body: {
          decision: "summarize",
          reason: "the three roles are done",
          instruction: "close the run",
          known_state: "the three roles handed back their receipts",
          next_steps: ["the run is closed"],
          unknown_effects: [],
        },
      },
    ],
    sessions: [
      { role: "orchestrator", sessionId: "ses_orch", model: "the-model" },
      { role: "builder", sessionId: "ses_builder", model: "the-model" },
      { role: "guardian", sessionId: "ses_guardian", model: "the-model" },
    ],
  };
}

/**
 * A status of a run whose Builder delivered a verifiable report.
 *
 * The report of the version 0.2.0 carries objects as its artifacts and
 * the five fields that make a delivery verifiable.
 */
function statusOfVerifiableRun(): WorkLoopRunStatus {
  const status = statusOfRun();
  return {
    ...status,
    reports: [
      {
        reportId: "rpt_1",
        runId: "run_cli",
        dispatchId: "dsp_1",
        role: "builder",
        sessionId: "ses_builder",
        body: {
          outcome: "delivered",
          summary: "the builder did the work",
          artifacts: [
            {
              kind: "file",
              path: "packages/maef-orchestrator/src/contracts.ts",
              version: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
              digest: "2222222222222222222222222222222222222222222222222222222222222222",
            },
          ],
          findings: ["one finding of the builder"],
          ac_refs: ["AC-013", "F-02"],
          test_evidence: [
            {
              command: "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
              exit_code: 0,
              covers: ["AC-013"],
            },
          ],
          limitations: ["the command of the Guardian was not run"],
          open_items: ["the contract of the report is still the version 0.1.0"],
        },
        createdAt: "2026-11-19T09:40:00.000Z",
      },
    ],
  } as unknown as WorkLoopRunStatus;
}

/**
 * A status of a run whose Builder sent a progress notification.
 *
 * The notification is an event of the run: the kind of the event is
 * `progress.notified` and its detail names the role, the dispatch, the
 * message, the channel and the summary of the notification.
 */
function statusOfRunWithProgress(): WorkLoopRunStatus {
  const status = statusOfRun();
  return {
    ...status,
    events: [
      ...status.events,
      {
        seq: 3,
        kind: "progress.notified",
        detail: {
          role: "builder",
          dispatch_id: "dsp_2",
          message_id: "syn-msg-0002",
          channel: "progress",
          summary: "the first half of the work is done",
          checkpoint: "checkpoint-1",
        },
        createdAt: "2026-11-19T09:20:00.000Z",
      },
    ],
  } as unknown as WorkLoopRunStatus;
}

/**
 * A status of a run that wrote a checkpoint.
 *
 * The checkpoint is an event of the run: the kind of the event is
 * `checkpoint.written` and its detail names the checkpoint, the run, the
 * dispatch, the role, the trigger and the digest of the checkpoint.
 */
function statusOfRunWithCheckpoint(): WorkLoopRunStatus {
  const status = statusOfRun();
  return {
    ...status,
    events: [
      ...status.events,
      {
        seq: 3,
        kind: "checkpoint.written",
        detail: {
          checkpoint_id: "ckpt_0123456789abcdef0123456789abcdef",
          run_id: "run_cli",
          dispatch_id: "dsp_2",
          role: "builder",
          trigger: "compaction",
          digest:
            "3333333333333333333333333333333333333333333333333333333333333333",
        },
        createdAt: "2026-11-19T09:30:00.000Z",
      },
    ],
  } as unknown as WorkLoopRunStatus;
}

describe("the snapshot the host writes", () => {
  it("carries the version of the contract of 0.2.0", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    expect(PROGRESS_SNAPSHOT_SCHEMA_VERSION).toBe("0.2.0");
    expect(snapshot["schema_version"]).toBe("0.2.0");
  });

  it("carries the events of the run with their own moments", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const events = snapshot["events"] as Record<string, unknown>[];
    expect(events).toHaveLength(2);
    expect(events[0]?.["seq"]).toBe(1);
    expect(events[0]?.["kind"]).toBe("run.started");
    expect(events[0]?.["created_at"]).toBe("2026-11-19T09:00:00.000Z");
    // The detail of the event is the detail of the event of the host.
    expect(String(events[1]?.["detail"])).toContain("builder");
  });

  it("carries the work orders of the roles", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const intents = snapshot["intents"] as Record<string, unknown>[];
    expect(intents).toHaveLength(1);
    expect(intents[0]?.["decision"]).toBe("dispatch");
    expect(intents[0]?.["target_role"]).toBe("builder");
    expect(intents[0]?.["reason"]).toBe("the builder has to do the work");
    expect(intents[0]?.["instruction"]).toBe("write the code");
    expect(intents[0]?.["known_state"]).toBe("the files are read");
    expect(intents[0]?.["next_steps"]).toEqual(["the builder writes the code"]);
    expect(intents[0]?.["unknown_effects"]).toEqual(["the build may fail"]);
  });

  it("carries the sessions of the three roles", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const sessions = snapshot["sessions"] as Record<string, unknown>[];
    expect(sessions).toHaveLength(3);
    expect(sessions.map((session) => session["role"])).toEqual([
      "orchestrator",
      "builder",
      "guardian",
    ]);
    expect(sessions[1]?.["session_id"]).toBe("ses_builder");
    expect(sessions[1]?.["model"]).toBe("the-model");
  });

  it("gives every dispatch its own moment, its cost and its answers", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const dispatches = snapshot["dispatches"] as Record<string, unknown>[];
    expect(dispatches[0]?.["dispatch_id"]).toBe("dsp_1");
    expect(dispatches[0]?.["created_at"]).toBe("2026-11-19T09:00:00.000Z");
    expect(dispatches[0]?.["budget_cost"]).toBe(1);
    expect(dispatches[0]?.["intent_ref"]).toBe("int_1");
    expect(dispatches[0]?.["report_ref"]).toBeNull();
    expect(dispatches[1]?.["report_ref"]).toBeNull();
  });

  it("gives every report its summary, its artifacts and its findings", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const reports = snapshot["reports"] as Record<string, unknown>[];
    expect(reports[0]?.["summary"]).toBe("the builder did the work");
    expect(reports[0]?.["artifacts"]).toEqual(["packages/maef-gui/src/progress-view.ts"]);
    expect(reports[0]?.["findings"]).toEqual(["one finding of the builder"]);
  });

  it("carries the verifiable part of a delivery in new keys", () => {
    const snapshot = buildProgressSnapshot(statusOfVerifiableRun(), extrasOfRun());
    const reports = snapshot["reports"] as Record<string, unknown>[];

    // The structured artifacts are kept as they are.
    expect(reports[0]?.["artifact_details"]).toEqual([
      {
        kind: "file",
        path: "packages/maef-orchestrator/src/contracts.ts",
        version: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
        digest: "2222222222222222222222222222222222222222222222222222222222222222",
      },
    ]);
    expect(reports[0]?.["ac_refs"]).toEqual(["AC-013", "F-02"]);
    expect(reports[0]?.["test_evidence"]).toEqual([
      {
        command: "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
        exit_code: 0,
        covers: ["AC-013"],
      },
    ]);
    expect(reports[0]?.["limitations"]).toEqual(["the command of the Guardian was not run"]);
    expect(reports[0]?.["open_items"]).toEqual([
      "the contract of the report is still the version 0.1.0",
    ]);

    // The list the panel reads stays a list of texts: the path of the
    // structured artifact is projected into it, and the structure of the
    // artifact itself stays in the new key.
    expect(reports[0]?.["artifacts"]).toEqual(["packages/maef-orchestrator/src/contracts.ts"]);
    expect(reports[0]?.["findings"]).toEqual(["one finding of the builder"]);
  });

  it("projects the path of a structured artifact into the list the panel reads", () => {
    const snapshot = buildProgressSnapshot(statusOfVerifiableRun(), extrasOfRun());
    const reports = snapshot["reports"] as Record<string, unknown>[];
    const artifacts = reports[0]?.["artifacts"];

    // The key the panel reads holds texts and nothing else: the panel
    // does not read the structure of an artifact and it may not have to
    // understand one.
    expect(Array.isArray(artifacts)).toBe(true);
    for (const entry of (artifacts as unknown[]) ?? []) {
      expect(typeof entry).toBe("string");
    }
    // The path of the artifact of the version 0.2.0 is in that list: a
    // delivery of that version shows its files on the panel without any
    // change of the panel.
    expect(artifacts).toContain("packages/maef-orchestrator/src/contracts.ts");
    // The structure of the artifact is still kept in the key of its own.
    expect(reports[0]?.["artifact_details"]).toHaveLength(1);
  });

  it("is a snapshot that the read model reads with the new keys", () => {
    const snapshot = buildProgressSnapshot(statusOfVerifiableRun(), extrasOfRun());
    const parsed = parseProgressSnapshot(snapshot);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.reports[0]?.summary).toBe("the builder did the work");
  });

  it("gives every pause its unknown effects, its evidence and its moment", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const pauses = snapshot["pauses"] as Record<string, unknown>[];
    expect(pauses[0]?.["unknown_effects"]).toEqual(["the last dispatch may still be at work"]);
    expect(pauses[0]?.["evidence"]).toEqual(["the budget of the run is 8"]);
    expect(pauses[0]?.["created_at"]).toBe("2026-11-19T10:00:00.000Z");
  });

  it("is a snapshot that the read model reads", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const parsed = parseProgressSnapshot(snapshot);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.events).toHaveLength(2);
    expect(parsed.value.intents).toHaveLength(1);
    expect(parsed.value.sessions).toHaveLength(3);
    expect(parsed.value.dispatches[0]?.budgetCost).toBe(1);
    expect(parsed.value.reports[0]?.summary).toBe("the builder did the work");
    expect(parsed.value.pauses[0]?.evidence).toEqual(["the budget of the run is 8"]);
  });

  it("is a snapshot that the read model reads without any extra at all", () => {
    // A host that has no work order and no session writes the sections
    // empty: the snapshot is still a snapshot.
    const snapshot = buildProgressSnapshot(statusOfRun());
    const parsed = parseProgressSnapshot(snapshot);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.events).toHaveLength(2);
    expect(parsed.value.intents).toHaveLength(0);
    expect(parsed.value.sessions).toHaveLength(0);
  });
});

/**
 * The progress notifications in the snapshot.
 *
 * The notifications are a kind of their own: the snapshot carries them in a
 * key of their own, so that the three kinds of message of a role (progress,
 * pause, report) are apart. The key is **new**: every other key of the
 * snapshot says what it said before.
 */
describe("the progress notifications in the snapshot", () => {
  it("carries them in a key of their own", () => {
    const snapshot = buildProgressSnapshot(statusOfRunWithProgress(), extrasOfRun());
    const progress = snapshot["progress"] as Record<string, unknown>[];
    expect(Array.isArray(progress)).toBe(true);
    expect(progress).toHaveLength(1);
    expect(progress[0]?.["role"]).toBe("builder");
    expect(progress[0]?.["dispatch_id"]).toBe("dsp_2");
    expect(progress[0]?.["summary"]).toBe("the first half of the work is done");
    expect(progress[0]?.["created_at"]).toBe("2026-11-19T09:20:00.000Z");
  });

  it("shows the notification in the events of the run as well", () => {
    const snapshot = buildProgressSnapshot(statusOfRunWithProgress(), extrasOfRun());
    const events = snapshot["events"] as Record<string, unknown>[];
    const notified = events.filter((event) => event["kind"] === "progress.notified");
    expect(notified).toHaveLength(1);
    expect(String(notified[0]?.["detail"])).toContain("the first half of the work is done");
  });

  it("writes an empty list for a run without a notification", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    expect(snapshot["progress"]).toEqual([]);
  });

  it("changes no other key of the snapshot", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T00:00:00.000Z"));
    try {
    const before = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const after = buildProgressSnapshot(statusOfRunWithProgress(), extrasOfRun());
    // The key of the notifications is a key of its own; every other key
    // keeps its shape.
    expect(Object.keys(before)).toContain("progress");
    expect(Object.keys(after)).toContain("progress");
    for (const key of Object.keys(before)) {
      // The key of the notifications is a key of its own, and the list of
      // the events carries the notification itself.
      if (key === "progress" || key === "events") continue;
      expect(after[key]).toEqual(before[key]);
    }
    // The events that were there before are the same events.
    const beforeEvents = before["events"] as Record<string, unknown>[];
    const afterEvents = after["events"] as Record<string, unknown>[];
    expect(afterEvents.slice(0, beforeEvents.length)).toEqual(beforeEvents);
    // The keys that carry the run itself do not move.
    expect(after["schema_version"]).toBe(before["schema_version"]);
    expect(after["run_id"]).toBe(before["run_id"]);
    expect(after["run"]).toEqual(before["run"]);
    expect(after["dispatches"]).toEqual(before["dispatches"]);
    expect(after["reports"]).toEqual(before["reports"]);
    expect(after["pauses"]).toEqual(before["pauses"]);
    expect(after["intents"]).toEqual(before["intents"]);
    expect(after["sessions"]).toEqual(before["sessions"]);
    expect(after["blocked_reason"]).toBe(before["blocked_reason"]);
    } finally { vi.useRealTimers(); }
  });

  it("is a snapshot that the read model reads", () => {
    const snapshot = buildProgressSnapshot(statusOfRunWithProgress(), extrasOfRun());
    const parsed = parseProgressSnapshot(snapshot);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.events).toHaveLength(3);
  });
});

/**
 * The checkpoints in the snapshot.
 *
 * The checkpoints are a kind of their own: the snapshot carries them in a key
 * of their own, so that a reader of the snapshot sees the checkpoints of the
 * run apart from the events that say how they were written. The key is
 * **new**: every other key of the snapshot says what it said before.
 */
describe("the checkpoints in the snapshot", () => {
  it("carries them in a key of their own", () => {
    const snapshot = buildProgressSnapshot(statusOfRunWithCheckpoint(), extrasOfRun());
    const checkpoints = snapshot["checkpoints"] as Record<string, unknown>[];
    expect(Array.isArray(checkpoints)).toBe(true);
    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0]?.["checkpoint_id"]).toBe(
      "ckpt_0123456789abcdef0123456789abcdef",
    );
    expect(checkpoints[0]?.["role"]).toBe("builder");
    expect(checkpoints[0]?.["trigger"]).toBe("compaction");
    expect(checkpoints[0]?.["digest"]).toBe(
      "3333333333333333333333333333333333333333333333333333333333333333",
    );
    expect(checkpoints[0]?.["created_at"]).toBe("2026-11-19T09:30:00.000Z");
  });

  it("shows the checkpoint in the events of the run as well", () => {
    const snapshot = buildProgressSnapshot(statusOfRunWithCheckpoint(), extrasOfRun());
    const events = snapshot["events"] as Record<string, unknown>[];
    const written = events.filter((event) => event["kind"] === "checkpoint.written");
    expect(written).toHaveLength(1);
    expect(String(written[0]?.["detail"])).toContain("ckpt_0123456789abcdef0123456789abcdef");
  });

  it("writes an empty list for a run without a checkpoint", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    expect(snapshot["checkpoints"]).toEqual([]);
  });

  it("changes no other key of the snapshot", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T00:00:00.000Z"));
    try {
    const before = buildProgressSnapshot(statusOfRun(), extrasOfRun());
    const after = buildProgressSnapshot(statusOfRunWithCheckpoint(), extrasOfRun());
    // The key of the checkpoints is a key of its own; every other key
    // keeps its shape.
    expect(Object.keys(before)).toContain("checkpoints");
    expect(Object.keys(after)).toContain("checkpoints");
    for (const key of Object.keys(before)) {
      // The key of the checkpoints is a key of its own, and the list of the
      // events carries the checkpoint itself.
      if (key === "checkpoints" || key === "events") continue;
      expect(after[key]).toEqual(before[key]);
    }
    // The events that were there before are the same events.
    const beforeEvents = before["events"] as Record<string, unknown>[];
    const afterEvents = after["events"] as Record<string, unknown>[];
    expect(afterEvents.slice(0, beforeEvents.length)).toEqual(beforeEvents);
    // The keys that carry the run itself do not move.
    expect(after["schema_version"]).toBe(before["schema_version"]);
    expect(after["run_id"]).toBe(before["run_id"]);
    expect(after["run"]).toEqual(before["run"]);
    expect(after["dispatches"]).toEqual(before["dispatches"]);
    expect(after["reports"]).toEqual(before["reports"]);
    expect(after["pauses"]).toEqual(before["pauses"]);
    expect(after["progress"]).toEqual(before["progress"]);
    expect(after["intents"]).toEqual(before["intents"]);
    expect(after["sessions"]).toEqual(before["sessions"]);
    expect(after["blocked_reason"]).toBe(before["blocked_reason"]);
    } finally { vi.useRealTimers(); }
  });

  it("is a snapshot that the read model reads", () => {
    const snapshot = buildProgressSnapshot(statusOfRunWithCheckpoint(), extrasOfRun());
    const parsed = parseProgressSnapshot(snapshot);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.events).toHaveLength(3);
  });
});

describe("the write of the snapshot", () => {
  it("is written where the panel reads it", () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, buildProgressSnapshot(statusOfRun(), extrasOfRun()));
      expect(written.ok).toBe(true);
      expect(written.path).toBe(progressSnapshotPath(root));
      const content = readFileSync(written.path, "utf8");
      const parsed = parseProgressSnapshot(JSON.parse(content));
      expect(parsed.ok).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("leaves no temporary file behind", () => {
    const root = projectRoot();
    try {
      for (let index = 0; index < 3; index += 1) {
        const written = writeProgressSnapshot(root, buildProgressSnapshot(statusOfRun(), extrasOfRun()));
        expect(written.ok).toBe(true);
      }
      expect(readdirSync(join(root, ".maef", "work"))).toEqual(["progress.json"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports a write that fails instead of throwing", () => {
    const root = projectRoot();
    try {
      // A file where the directory of the snapshot should be: the write
      // cannot succeed and it may not throw.
      writeFileSync(join(root, ".maef"), "this is a file, not a directory");
      const written = writeProgressSnapshot(root, buildProgressSnapshot(statusOfRun(), extrasOfRun()));
      expect(written.ok).toBe(false);
      expect(written.detail).not.toBe("");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * The snapshot of the round.
 *
 * These tests watch three things:
 *
 * - the host writes the copy of the round, the index of the rounds and the
 *   pointer to the round that runs now;
 * - the copy of the round holds the **same bytes** as the snapshot of the
 *   current round, so that a reader of another round reads the same facts;
 * - a copy that cannot be written does not touch the snapshot of the
 *   current round, and the reason of the failure goes into the evidence of
 *   the run.
 */
describe("the copy of the round", () => {
  it("writes the copy of the round, the index and the pointer", () => {
    const root = projectRoot();
    try {
      const failures: string[] = [];
      writeProgressSnapshotAndRound(
        root,
        buildProgressSnapshot(statusOfRun(), extrasOfRun()),
        failures,
      );
      expect(failures).toEqual([]);

      // The copy of the round is named after the run of the snapshot.
      const roundPath = progressRoundSnapshotPath(root, "run_cli");
      expect(roundPath).toBe(join(progressRoundsDirectory(root), "run_cli.json"));
      expect(existsSync(roundPath)).toBe(true);
      expect(existsSync(progressRoundIndexPath(root))).toBe(true);
      expect(existsSync(progressLatestRoundPath(root))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("writes the copy of the round with the same bytes as the snapshot", () => {
    const root = projectRoot();
    try {
      const failures: string[] = [];
      writeProgressSnapshotAndRound(
        root,
        buildProgressSnapshot(statusOfRun(), extrasOfRun()),
        failures,
      );
      const current = readFileSync(progressSnapshotPath(root), "utf8");
      const round = readFileSync(progressRoundSnapshotPath(root, "run_cli"), "utf8");
      // The two files are the same bytes: the snapshot is built once and
      // written twice.
      expect(round).toBe(current);
      // The write time of the two files is the same moment, not two
      // moments that are near each other.
      const parsed = JSON.parse(round) as Record<string, unknown>;
      expect(parsed["written_at"]).toBe(
        (JSON.parse(current) as Record<string, unknown>)["written_at"],
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("leaves no temporary file behind", () => {
    const root = projectRoot();
    try {
      const failures: string[] = [];
      writeProgressSnapshotAndRound(
        root,
        buildProgressSnapshot(statusOfRun(), extrasOfRun()),
        failures,
      );
      expect(readdirSync(progressRoundsDirectory(root)).sort()).toEqual([
        "index.json",
        "run_cli.json",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("names every round in the index, the newest one first", () => {
    const root = projectRoot();
    try {
      const failures: string[] = [];
      const older = buildProgressSnapshot(statusOfRun(), extrasOfRun());
      writeProgressSnapshotAndRound(
        root,
        { ...older, run_id: "run_older", written_at: "2026-11-19T09:00:00.000Z" },
        failures,
      );
      const newer = buildProgressSnapshot(statusOfRun(), extrasOfRun());
      writeProgressSnapshotAndRound(
        root,
        { ...newer, run_id: "run_newer", written_at: "2026-11-19T10:00:00.000Z" },
        failures,
      );
      expect(failures).toEqual([]);

      const index = JSON.parse(
        readFileSync(progressRoundIndexPath(root), "utf8"),
      ) as Record<string, unknown>;
      const rounds = index["rounds"] as Record<string, unknown>[];
      expect(rounds.map((round) => round["run_id"])).toEqual(["run_newer", "run_older"]);
      expect(index["current_run_id"]).toBe("run_newer");
      expect(rounds[0]?.["written_at"]).toBe("2026-11-19T10:00:00.000Z");
      expect(rounds[0]?.["file"]).toBe("run_newer.json");
      expect(rounds[0]?.["state"]).toBe("active");
      expect(rounds[0]?.["started_at"]).toBe("2026-11-19T09:00:00.000Z");
      expect(rounds[0]?.["deadline_at"]).toBe("2026-11-19T12:00:00.000Z");

      // The index is an index the read model reads.
      const parsed = parseProgressRoundIndexText(
        readFileSync(progressRoundIndexPath(root), "utf8"),
      );
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.value.currentRunId).toBe("run_newer");
      expect(parsed.value.rounds.map((round) => round.runId)).toEqual([
        "run_newer",
        "run_older",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps one entry for a round that is written again", () => {
    const root = projectRoot();
    try {
      const failures: string[] = [];
      const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
      writeProgressSnapshotAndRound(root, snapshot, failures);
      writeProgressSnapshotAndRound(
        root,
        { ...snapshot, written_at: "2026-11-19T11:00:00.000Z" },
        failures,
      );
      const index = JSON.parse(
        readFileSync(progressRoundIndexPath(root), "utf8"),
      ) as Record<string, unknown>;
      const rounds = index["rounds"] as Record<string, unknown>[];
      expect(rounds).toHaveLength(1);
      expect(rounds[0]?.["written_at"]).toBe("2026-11-19T11:00:00.000Z");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not touch the snapshot of the current round when the copy fails", () => {
    const root = projectRoot();
    try {
      // A file where the directory of the rounds should be: the copy of
      // the round cannot be written and it may not throw.
      mkdirSync(join(root, ".maef", "work"), { recursive: true });
      writeFileSync(progressRoundsDirectory(root), "this is a file, not a directory");

      const failures: string[] = [];
      writeProgressSnapshotAndRound(
        root,
        buildProgressSnapshot(statusOfRun(), extrasOfRun()),
        failures,
      );

      // The snapshot of the current round is written all the same.
      const parsed = parseProgressSnapshotText(
        readFileSync(progressSnapshotPath(root), "utf8"),
      );
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.value.runId).toBe("run_cli");

      // The reason of the failure is written down and the run goes on.
      expect(failures).toHaveLength(1);
      expect(failures[0]).toContain("the snapshot of the round could not be written");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a snapshot that names no run that may be a name of a file", () => {
    const root = projectRoot();
    try {
      const snapshot = buildProgressSnapshot(statusOfRun(), extrasOfRun());
      const written = writeProgressRoundSnapshot(root, {
        ...snapshot,
        run_id: "../../secrets",
      });
      expect(written.ok).toBe(false);
      expect(written.detail).not.toBe("");
      // Nothing was written outside of the directory of the rounds.
      expect(existsSync(join(root, ".maef", "work", "rounds"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * The snapshot of a real run.
 *
 * These tests use the shape of the snapshot a real run wrote: 1225 events
 * of which 1193 are the heart beat of the host, 3 work orders of which one
 * closes the run and names no role, 3 sessions, 5 dispatches, 2 receipts
 * and no pause. A test of a clean snapshot of its own proves nothing about
 * the snapshot a real run writes.
 */
describe("the snapshot of a real run", () => {
  it("has the shape of the snapshot a real run wrote", () => {
    const snapshot = buildProgressSnapshot(realStatusOfRun(), realExtrasOfRun());
    const events = snapshot["events"] as Record<string, unknown>[];
    expect(snapshot["schema_version"]).toBe("0.2.0");
    expect(events).toHaveLength(REAL_EVENT_COUNT);
    expect(events.filter((event) => event["kind"] === "dispatch.waiting")).toHaveLength(
      REAL_WAITING_COUNT,
    );
    expect(snapshot["dispatches"]).toHaveLength(5);
    expect(snapshot["reports"]).toHaveLength(2);
    expect(snapshot["pauses"]).toHaveLength(0);
    expect(snapshot["sessions"]).toHaveLength(3);
    expect(snapshot["intents"]).toHaveLength(3);
  });

  it("writes no target role at all for the work order that closes the run", () => {
    const snapshot = buildProgressSnapshot(realStatusOfRun(), realExtrasOfRun());
    const intents = snapshot["intents"] as Record<string, unknown>[];
    const closing = intents[2]!;
    expect(closing["decision"]).toBe("summarize");
    // The key is there and it is null: an empty text would be a role that
    // does not exist, and a role is never made up.
    expect(closing["target_role"]).toBeNull();
    expect(closing["target_role"]).not.toBe("");
    // No work order of the snapshot carries an empty target role.
    for (const intent of intents) {
      expect(intent["target_role"]).not.toBe("");
    }
  });

  it("writes the role of a work order that has one", () => {
    const snapshot = buildProgressSnapshot(realStatusOfRun(), realExtrasOfRun());
    const intents = snapshot["intents"] as Record<string, unknown>[];
    expect(intents[0]?.["target_role"]).toBe("builder");
    expect(intents[1]?.["target_role"]).toBe("guardian");
  });

  it("is a snapshot that the read model reads", () => {
    const snapshot = buildProgressSnapshot(realStatusOfRun(), realExtrasOfRun());
    const parsed = parseProgressSnapshot(snapshot);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.events).toHaveLength(REAL_EVENT_COUNT);
    expect(parsed.value.intents).toHaveLength(3);
    expect(parsed.value.sessions).toHaveLength(3);
    expect(parsed.value.dispatches).toHaveLength(5);
    expect(parsed.value.reports).toHaveLength(2);
    expect(parsed.value.pauses).toHaveLength(0);
    // The work order that closes the run names no role: the reader keeps
    // the absence of one and never makes a role up.
    expect(parsed.value.intents[2]?.decision).toBe("summarize");
    expect(parsed.value.intents[2]?.targetRole).toBe("");
  });

  it("is a snapshot that the panel can read once it is on the disk", () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(
        root,
        buildProgressSnapshot(realStatusOfRun(), realExtrasOfRun()),
      );
      expect(written.ok).toBe(true);
      // The defect of run-09 was here: the panel read the snapshot of its
      // own host and refused it.
      const parsed = parseProgressSnapshotText(readFileSync(written.path, "utf8"));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.value.events).toHaveLength(REAL_EVENT_COUNT);
      expect(parsed.value.intents).toHaveLength(3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
