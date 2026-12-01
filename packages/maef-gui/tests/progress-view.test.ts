import { describe, expect, it } from "vitest";
import {
  buildProgressBoard,
  parseProgressRoundIndexText,
  parseProgressSnapshot,
  parseProgressSnapshotText,
  progressProblemReason,
  progressSnapshotReason,
  PROGRESS_ROUND_INDEX_SCHEMA_VERSION,
  PROGRESS_SNAPSHOT_LEGACY_SCHEMA_VERSION,
  PROGRESS_SNAPSHOT_SCHEMA_VERSION,
} from "../src/progress-view.js";
import { renderProgressBoard, renderProgressUnavailable } from "../src/render-progress.js";

/**
 * A snapshot that is valid.
 *
 * The tests build their own snapshots: the parser is strict, and a test that
 * used a snapshot of the host would prove nothing about the parser.
 */
function snapshotOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: PROGRESS_SNAPSHOT_SCHEMA_VERSION,
    run_id: "run_alpha",
    written_at: "2026-11-19T10:00:00.000Z",
    run: {
      state: "active",
      task_ref: "B1-S1-O",
      project_ref: "proj-1",
      started_at: "2026-11-19T09:00:00.000Z",
      deadline_at: "2026-11-19T12:00:00.000Z",
      updated_at: "2026-11-19T10:00:00.000Z",
      budget: { total: 8, reserved: 1, consumed: 3 },
    },
    dispatches: [
      {
        seq: 1,
        source: "contract",
        target_role: "orchestrator",
        status: "sent",
        message_key: "msg_1",
        dispatch_id: "dsp_1",
        created_at: "2026-11-19T09:00:00.000Z",
        budget_cost: 1,
        intent_ref: null,
        report_ref: null,
      },
      {
        seq: 2,
        source: "orchestrator",
        target_role: "builder",
        status: "sent",
        message_key: "msg_2",
        dispatch_id: "dsp_2",
        created_at: "2026-11-19T09:10:00.000Z",
        budget_cost: 1,
        intent_ref: null,
        report_ref: null,
      },
    ],
    reports: [
      {
        role: "builder",
        outcome: "delivered",
        report_id: "rpt_1",
        summary: "the builder did the work",
        artifacts: ["packages/maef-gui/src/progress-view.ts"],
        findings: ["one finding"],
      },
    ],
    pauses: [
      {
        reason: "budget_exhausted",
        known_state: "the run used 8 of 8 dispatches",
        next_steps: ["a human decides what happens next"],
        unknown_effects: ["the last dispatch may still be at work"],
        evidence: ["the budget of the run is 8"],
        created_at: "2026-11-19T10:00:00.000Z",
      },
    ],
    events: [
      {
        seq: 1,
        kind: "run.started",
        detail: JSON.stringify({ run_id: "run_alpha" }),
        created_at: "2026-11-19T09:00:00.000Z",
      },
    ],
    intents: [
      {
        decision: "dispatch",
        target_role: "builder",
        reason: "the builder has to do the work",
        instruction: "write the code",
        known_state: "the files are read",
        next_steps: ["the builder writes the code"],
        unknown_effects: ["the build may fail"],
      },
    ],
    sessions: [
      { role: "orchestrator", session_id: "ses_orch", model: "the-model" },
      { role: "builder", session_id: "ses_builder", model: "the-model" },
      { role: "guardian", session_id: "ses_guardian", model: "the-model" },
    ],
    blocked_reason: "budget_exhausted",
    ...overrides,
  };
}

/**
 * A snapshot of the old shape: the version before the events, the intents
 * and the sessions were in it.
 */
function legacySnapshotOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: PROGRESS_SNAPSHOT_LEGACY_SCHEMA_VERSION,
    run_id: "run_alpha",
    written_at: "2026-11-19T10:00:00.000Z",
    run: {
      state: "active",
      task_ref: "B1-S1-O",
      project_ref: "proj-1",
      started_at: "2026-11-19T09:00:00.000Z",
      deadline_at: "2026-11-19T12:00:00.000Z",
      updated_at: "2026-11-19T10:00:00.000Z",
      budget: { total: 8, reserved: 1, consumed: 3 },
    },
    dispatches: [
      { seq: 1, source: "contract", target_role: "orchestrator", status: "sent", message_key: "msg_1" },
    ],
    reports: [{ role: "builder", outcome: "delivered", report_id: "rpt_1" }],
    pauses: [
      {
        reason: "budget_exhausted",
        known_state: "the run used 8 of 8 dispatches",
        next_steps: ["a human decides what happens next"],
      },
    ],
    blocked_reason: "budget_exhausted",
    ...overrides,
  };
}

/**
 * The 32 moments of a real run that are not the heart beat of the host.
 *
 * They are the moments of the run of `run-09`: the start of the run, the
 * life of the five dispatches, the three work orders the roles handed back
 * (the last one closes the run), the two receipts and the end of the run.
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
 * A snapshot of the shape a real run wrote.
 *
 * These are the facts of the run of `run-09`: 1225 events of which 1193
 * are the heart beat of the host, 3 work orders of which the third one
 * closes the run and names no role, 3 sessions, 5 dispatches, 2 receipts
 * and no pause.
 *
 * The tests of this file use **this** snapshot and not a clean one of their
 * own: a test of a clean snapshot proves nothing about the snapshot a real
 * run writes, and that is how two real defects got through.
 */
function realSnapshotOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const events: Record<string, unknown>[] = [];
  let seq = 0;
  const push = (kind: string, detail: Record<string, unknown>): void => {
    seq += 1;
    events.push({
      seq,
      kind,
      detail: JSON.stringify(detail),
      created_at: realMomentOf(seq),
    });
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

  return {
    schema_version: PROGRESS_SNAPSHOT_SCHEMA_VERSION,
    run_id: "run_real",
    written_at: "2026-11-19T10:30:00.000Z",
    run: {
      state: "completed",
      task_ref: "B1-S1-Q",
      project_ref: "proj-1",
      started_at: "2026-11-19T09:00:00.000Z",
      deadline_at: "2026-11-19T12:00:00.000Z",
      updated_at: "2026-11-19T10:30:00.000Z",
      budget: { total: 20, reserved: 0, consumed: 5 },
    },
    dispatches: [
      {
        seq: 1,
        source: "contract",
        target_role: "orchestrator",
        status: "completed",
        message_key: "msg_1",
        dispatch_id: "dsp_1",
        created_at: "2026-11-19T09:00:00.000Z",
        budget_cost: 1,
        intent_ref: "int_1",
        report_ref: null,
      },
      {
        seq: 2,
        source: "orchestrator",
        target_role: "builder",
        status: "completed",
        message_key: "msg_2",
        dispatch_id: "dsp_2",
        created_at: "2026-11-19T09:00:00.500Z",
        budget_cost: 1,
        intent_ref: "int_2",
        report_ref: "rpt_1",
      },
      {
        seq: 3,
        source: "orchestrator",
        target_role: "guardian",
        status: "completed",
        message_key: "msg_3",
        dispatch_id: "dsp_3",
        created_at: "2026-11-19T09:00:01.000Z",
        budget_cost: 1,
        intent_ref: "int_3",
        report_ref: "rpt_2",
      },
      {
        seq: 4,
        source: "orchestrator",
        target_role: "builder",
        status: "completed",
        message_key: "msg_4",
        dispatch_id: "dsp_4",
        created_at: "2026-11-19T09:00:01.500Z",
        budget_cost: 1,
        intent_ref: "int_4",
        report_ref: null,
      },
      {
        seq: 5,
        source: "orchestrator",
        target_role: "orchestrator",
        status: "completed",
        message_key: "msg_5",
        dispatch_id: "dsp_5",
        created_at: "2026-11-19T09:00:02.000Z",
        budget_cost: 1,
        intent_ref: "int_5",
        report_ref: null,
      },
    ],
    reports: [
      {
        role: "builder",
        outcome: "delivered",
        report_id: "rpt_1",
        summary: "the builder did the work",
        artifacts: ["packages/maef-gui/src/progress-view.ts"],
        findings: ["one finding of the builder"],
      },
      {
        role: "guardian",
        outcome: "approved",
        report_id: "rpt_2",
        summary: "the guardian checked the work",
        artifacts: [],
        findings: [],
      },
    ],
    pauses: [],
    events,
    intents: [
      {
        decision: "dispatch",
        target_role: "builder",
        reason: "the builder has to do the work",
        instruction: "write the code",
        known_state: "the files are read",
        next_steps: ["the builder writes the code"],
        unknown_effects: ["the build may fail"],
      },
      {
        decision: "dispatch",
        target_role: "guardian",
        reason: "the guardian has to check the work",
        instruction: "check the code",
        known_state: "the builder is done",
        next_steps: ["the guardian checks the code"],
        unknown_effects: ["the check may find a defect"],
      },
      {
        // The work order that closes the run names no role: the contract
        // of the intent does not ask for one and the key is not here.
        decision: "summarize",
        reason: "the three roles are done",
        instruction: "close the run",
        known_state: "the three roles handed back their receipts",
        next_steps: ["the run is closed"],
        unknown_effects: [],
      },
    ],
    sessions: [
      { role: "orchestrator", session_id: "ses_orch", model: "the-model" },
      { role: "builder", session_id: "ses_builder", model: "the-model" },
      { role: "guardian", session_id: "ses_guardian", model: "the-model" },
    ],
    blocked_reason: null,
    ...overrides,
  };
}

describe("the parser of the progress snapshot", () => {
  it("accepts a snapshot that keeps the contract", () => {
    const parsed = parseProgressSnapshot(snapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.runId).toBe("run_alpha");
    expect(parsed.value.writtenAt).toBe("2026-11-19T10:00:00.000Z");
    expect(parsed.value.budget).toEqual({ total: 8, reserved: 1, consumed: 3 });
    expect(parsed.value.dispatches).toHaveLength(2);
    expect(parsed.value.reports[0]?.outcome).toBe("delivered");
    expect(parsed.value.blockedReason).toBe("budget_exhausted");
  });

  it("knows the version of 0.2.0 and the old version of 0.1.0", () => {
    expect(PROGRESS_SNAPSHOT_SCHEMA_VERSION).toBe("0.2.0");
    expect(PROGRESS_SNAPSHOT_LEGACY_SCHEMA_VERSION).toBe("0.1.0");
  });

  it("reads the sections of 0.2.0", () => {
    const parsed = parseProgressSnapshot(snapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.events).toHaveLength(1);
    expect(parsed.value.events[0]?.kind).toBe("run.started");
    expect(parsed.value.events[0]?.createdAt).toBe("2026-11-19T09:00:00.000Z");
    expect(parsed.value.intents).toHaveLength(1);
    expect(parsed.value.intents[0]?.targetRole).toBe("builder");
    expect(parsed.value.sessions).toHaveLength(3);
    expect(parsed.value.sessions[1]?.sessionId).toBe("ses_builder");
    expect(parsed.value.sessions[1]?.model).toBe("the-model");
  });

  it("reads the fields of 0.2.0 of a dispatch, a report and a pause", () => {
    const parsed = parseProgressSnapshot(snapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.dispatches[0]?.dispatchId).toBe("dsp_1");
    expect(parsed.value.dispatches[0]?.createdAt).toBe("2026-11-19T09:00:00.000Z");
    expect(parsed.value.dispatches[0]?.budgetCost).toBe(1);
    expect(parsed.value.dispatches[0]?.intentRef).toBeNull();
    expect(parsed.value.dispatches[0]?.reportRef).toBeNull();
    expect(parsed.value.reports[0]?.summary).toBe("the builder did the work");
    expect(parsed.value.reports[0]?.artifacts).toEqual(["packages/maef-gui/src/progress-view.ts"]);
    expect(parsed.value.reports[0]?.findings).toEqual(["one finding"]);
    expect(parsed.value.pauses[0]?.unknownEffects).toEqual(["the last dispatch may still be at work"]);
    expect(parsed.value.pauses[0]?.evidence).toEqual(["the budget of the run is 8"]);
    expect(parsed.value.pauses[0]?.createdAt).toBe("2026-11-19T10:00:00.000Z");
  });

  it("still reads a snapshot of the old version 0.1.0", () => {
    const parsed = parseProgressSnapshot(legacySnapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // The sections the old snapshot does not carry are empty, not wrong.
    expect(parsed.value.events).toHaveLength(0);
    expect(parsed.value.intents).toHaveLength(0);
    expect(parsed.value.sessions).toHaveLength(0);
    // The fields the old snapshot does not carry are unknown, not guessed.
    expect(parsed.value.dispatches[0]?.budgetCost).toBeNull();
    expect(parsed.value.dispatches[0]?.createdAt).toBe("");
    expect(parsed.value.dispatches[0]?.dispatchId).toBe("");
    expect(parsed.value.reports[0]?.summary).toBe("");
    expect(parsed.value.reports[0]?.artifacts).toHaveLength(0);
    expect(parsed.value.pauses[0]?.evidence).toHaveLength(0);
    expect(parsed.value.pauses[0]?.createdAt).toBe("");
    // The rest of the old snapshot is read as it was.
    expect(parsed.value.runId).toBe("run_alpha");
    expect(parsed.value.budget.consumed).toBe(3);
  });

  it("refuses a snapshot that is not an object", () => {
    const parsed = parseProgressSnapshot("not a snapshot");
    expect(parsed.ok).toBe(false);
  });

  it("refuses a snapshot whose counts are texts", () => {
    const raw = snapshotOf();
    (raw["run"] as Record<string, unknown>)["budget"] = {
      total: "8",
      reserved: 1,
      consumed: 3,
    };
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("total count");
  });

  it("refuses a snapshot whose cost of a dispatch is not a count", () => {
    const raw = snapshotOf();
    const dispatches = raw["dispatches"] as Record<string, unknown>[];
    dispatches[0]!["budget_cost"] = "1";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("budget cost");
  });

  it("refuses a snapshot that carries no budget at all", () => {
    const raw = snapshotOf();
    delete (raw["run"] as Record<string, unknown>)["budget"];
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
  });

  it("refuses a snapshot that names no run", () => {
    const parsed = parseProgressSnapshot(snapshotOf({ run_id: "" }));
    expect(parsed.ok).toBe(false);
  });

  it("refuses a snapshot whose write time is not a moment in time", () => {
    const parsed = parseProgressSnapshot(snapshotOf({ written_at: "yesterday" }));
    expect(parsed.ok).toBe(false);
  });

  it("refuses a snapshot of another version", () => {
    const parsed = parseProgressSnapshot(snapshotOf({ schema_version: "9.9.9" }));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.version).toBe("9.9.9");
  });

  it("refuses a snapshot of 0.2.0 that carries no events", () => {
    const raw = snapshotOf();
    delete raw["events"];
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("no list of events");
  });

  it("refuses a dispatch without a sequence", () => {
    const raw = snapshotOf();
    raw["dispatches"] = [
      { source: "contract", target_role: "orchestrator", status: "sent", message_key: "msg_1" },
    ];
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
  });

  it("refuses a text that is not JSON", () => {
    const parsed = parseProgressSnapshotText("{ this is not json");
    expect(parsed.ok).toBe(false);
  });

  it("reads the optional facts of a session", () => {
    const raw = snapshotOf();
    const sessions = raw["sessions"] as Record<string, unknown>[];
    sessions[0]!["message_count"] = 12;
    sessions[0]!["updated_at"] = "2026-11-19T10:05:00.000Z";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.sessions[0]?.messageCount).toBe(12);
    expect(parsed.value.sessions[0]?.updatedAt).toBe("2026-11-19T10:05:00.000Z");
    // The sessions that carry nothing say nothing: the key of an unknown
    // fact is not in the result at all.
    expect("messageCount" in (parsed.value.sessions[1] as object)).toBe(false);
    expect("updatedAt" in (parsed.value.sessions[1] as object)).toBe(false);
  });

  it("refuses a session whose message count is not a count", () => {
    const raw = snapshotOf();
    const sessions = raw["sessions"] as Record<string, unknown>[];
    sessions[0]!["message_count"] = "twelve";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("message count");
  });

  it("refuses a session whose update time is not a text", () => {
    const raw = snapshotOf();
    const sessions = raw["sessions"] as Record<string, unknown>[];
    sessions[0]!["updated_at"] = 12;
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("update time");
  });
});

/**
 * The index of the rounds of a project.
 *
 * The index is what the picker of the panel reads. It is strict like the
 * parser of a snapshot, with one exception: a round whose id may not be a
 * name of a file is skipped, because a reader never turns a text into a
 * path.
 */
describe("the index of the rounds", () => {
  /** An index that keeps the contract. */
  function indexOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      schema_version: PROGRESS_ROUND_INDEX_SCHEMA_VERSION,
      current_run_id: "run_alpha",
      rounds: [
        {
          run_id: "run_alpha",
          state: "completed",
          written_at: "2026-11-19T10:00:00.000Z",
          updated_at: "2026-11-19T09:59:00.000Z",
          started_at: "2026-11-19T09:00:00.000Z",
          deadline_at: "2026-11-19T12:00:00.000Z",
          file: "run_alpha.json",
        },
        {
          run_id: "run_beta",
          state: "active",
          written_at: "2026-11-19T08:00:00.000Z",
          updated_at: "2026-11-19T07:59:00.000Z",
          started_at: "2026-11-19T07:00:00.000Z",
          deadline_at: "2026-11-19T10:00:00.000Z",
          file: "run_beta.json",
        },
      ],
      ...overrides,
    };
  }

  it("knows the version of its own contract", () => {
    expect(PROGRESS_ROUND_INDEX_SCHEMA_VERSION).toBe("0.1.0");
  });

  it("reads an index that keeps the contract", () => {
    const parsed = parseProgressRoundIndexText(JSON.stringify(indexOf()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.schemaVersion).toBe("0.1.0");
    expect(parsed.value.currentRunId).toBe("run_alpha");
    expect(parsed.value.rounds).toHaveLength(2);
    expect(parsed.value.rounds[0]?.runId).toBe("run_alpha");
    expect(parsed.value.rounds[0]?.label).toBe("run_alpha");
    expect(parsed.value.rounds[0]?.state).toBe("completed");
    expect(parsed.value.rounds[0]?.writtenAt).toBe("2026-11-19T10:00:00.000Z");
    expect(parsed.value.rounds[0]?.updatedAt).toBe("2026-11-19T09:59:00.000Z");
  });

  it("reads an index that names no current round", () => {
    const parsed = parseProgressRoundIndexText(
      JSON.stringify(indexOf({ current_run_id: null })),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.currentRunId).toBeNull();
  });

  it("skips a round whose id may not be a name of a file", () => {
    const raw = indexOf();
    const rounds = raw["rounds"] as Record<string, unknown>[];
    rounds.unshift({ ...rounds[0], run_id: "../../secrets" });
    rounds.push({ ...rounds[0], run_id: "a/b" });
    const parsed = parseProgressRoundIndexText(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // The reader never guesses a path: the two rounds are skipped and the
    // other two are still read.
    expect(parsed.value.rounds.map((round) => round.runId)).toEqual([
      "run_alpha",
      "run_beta",
    ]);
  });

  it("refuses an index of a version it does not know", () => {
    const parsed = parseProgressRoundIndexText(
      JSON.stringify(indexOf({ schema_version: "9.9.9" })),
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.version).toBe("9.9.9");
    expect(parsed.problems.join("; ")).toContain("schema version");
  });

  it("refuses an index that carries no list of rounds", () => {
    const raw = indexOf();
    delete raw["rounds"];
    const parsed = parseProgressRoundIndexText(JSON.stringify(raw));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("no list of rounds");
  });

  it("refuses an index whose current run is not a text", () => {
    const parsed = parseProgressRoundIndexText(
      JSON.stringify(indexOf({ current_run_id: 42 })),
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("current run");
  });

  it("refuses a round that names no run", () => {
    const raw = indexOf();
    const rounds = raw["rounds"] as Record<string, unknown>[];
    delete rounds[0]!["run_id"];
    const parsed = parseProgressRoundIndexText(JSON.stringify(raw));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("names no run");
  });

  it("refuses a round whose write time is not a text", () => {
    const raw = indexOf();
    const rounds = raw["rounds"] as Record<string, unknown>[];
    rounds[0]!["written_at"] = 42;
    const parsed = parseProgressRoundIndexText(JSON.stringify(raw));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("write time");
  });

  it("refuses a text that is not JSON", () => {
    const parsed = parseProgressRoundIndexText("{ this is not json");
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("not JSON");
  });
});

describe("the board of a snapshot", () => {
  it("names the run and the moment of the write", () => {
    const parsed = parseProgressSnapshot(snapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value);
    const text = renderProgressBoard(board);
    expect(text).toContain("运行标识: run_alpha");
    expect(text).toContain("快照写入时刻: 2026-11-19T10:00:00.000Z");
    expect(text).toContain("预算: 总量 8 / 预留 1 / 已用 3");
    expect(text).toContain("1  contract -> orchestrator  状态 sent  消息键 msg_1");
    expect(text).toContain("builder  结论 delivered  报告 rpt_1");
    expect(text).toContain("budget_exhausted");
  });

  it("says that a snapshot of a run that ended is a finished run", () => {
    const raw = snapshotOf();
    (raw["run"] as Record<string, unknown>)["state"] = "completed";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value);
    expect(board.freshness.kind).toBe("ended");
  });

  it("says that a snapshot that is older than the run is older than the run", () => {
    const raw = snapshotOf();
    const run = raw["run"] as Record<string, unknown>;
    // The run moved on after the snapshot was written.
    run["updated_at"] = "2026-11-19T10:30:00.000Z";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value);
    expect(board.freshness.kind).toBe("stale");
    expect(board.freshness.note).toContain("旧");
  });

  it("never calls a run that is going on", () => {
    const parsed = parseProgressSnapshot(snapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const text = renderProgressBoard(buildProgressBoard(parsed.value));
    expect(text).not.toContain("正在进行");
  });

  it("carries every field the panel of the desktop draws", () => {
    const parsed = parseProgressSnapshot(snapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value);

    // The board is the one read model: the panel and the CLI both read
    // these fields, and the panel never has a model of its own.
    expect(board.runId).toBe("run_alpha");
    expect(board.state).toBe("active");
    expect(board.taskRef).toBe("B1-S1-O");
    expect(board.projectRef).toBe("proj-1");
    expect(board.writtenAt).toBe("2026-11-19T10:00:00.000Z");
    expect(board.startedAt).toBe("2026-11-19T09:00:00.000Z");
    expect(board.deadlineAt).toBe("2026-11-19T12:00:00.000Z");
    expect(board.budget).toEqual({ total: 8, reserved: 1, consumed: 3 });
    expect(board.dispatches.map((dispatch) => dispatch.seq)).toEqual([1, 2]);
    expect(board.reports).toHaveLength(1);
    expect(board.pauses).toHaveLength(1);
    expect(board.events).toHaveLength(1);
    expect(board.intents).toHaveLength(1);
    expect(board.sessions).toHaveLength(3);
    expect(board.blockedReason).toBe("budget_exhausted");
    expect(board.freshness.kind).toBe("current");
  });

  it("shows the state of the snapshot as it is", () => {
    const raw = snapshotOf();
    (raw["run"] as Record<string, unknown>)["state"] = "waiting_for_human";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value);
    // The board never rewrites the state of the run.
    expect(board.state).toBe("waiting_for_human");
    expect(renderProgressBoard(board)).toContain("运行状态: waiting_for_human");
  });

  it("gives a dispatch the moment of the dispatch and not one of its own", () => {
    const parsed = parseProgressSnapshot(snapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value);
    for (const dispatch of board.dispatches) {
      // The moment of a dispatch is the moment the dispatch was written,
      // and every dispatch has its own one.
      expect(dispatch.createdAt).toMatch(/^2026-11-19T09:/);
    }
    expect(board.dispatches[0]?.createdAt).toBe("2026-11-19T09:00:00.000Z");
    expect(board.dispatches[1]?.createdAt).toBe("2026-11-19T09:10:00.000Z");
  });
});

describe("the board without a progress", () => {
  it("says that there is none and why", () => {
    const text = renderProgressUnavailable(progressProblemReason("missing"));
    expect(text).toContain("没有可用的进度");
    expect(text).toContain("进度快照文件还不存在");
  });

  it("has a reason for every kind of failure", () => {
    expect(progressProblemReason("missing")).not.toBe(progressProblemReason("unreadable"));
    expect(progressProblemReason("unreadable")).not.toBe(progressProblemReason("invalid"));
  });

  it("names the version of a snapshot it does not know", () => {
    const reason = progressSnapshotReason("0.9.0");
    expect(reason).toContain("0.9.0");
    expect(reason).toContain("0.2.0");
    // A snapshot of a version it knows but that is broken has the one
    // reason of an invalid snapshot.
    expect(progressSnapshotReason("0.2.0")).toBe(progressProblemReason("invalid"));
    expect(progressSnapshotReason(null)).toBe(progressProblemReason("invalid"));
  });
});

/**
 * The parser and the snapshot of a real run.
 *
 * The defect of run-09 was here: the parser refused the snapshot of its
 * own host because a work order that closes the run named no role. These
 * tests use the shape of the snapshot a real run wrote and not a clean one
 * of their own.
 */
describe("the parser and the snapshot of a real run", () => {
  it("reads the snapshot of a real run", () => {
    const parsed = parseProgressSnapshot(realSnapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.schemaVersion).toBe("0.2.0");
    expect(parsed.value.events).toHaveLength(REAL_EVENT_COUNT);
    expect(
      parsed.value.events.filter((event) => event.kind === "dispatch.waiting"),
    ).toHaveLength(REAL_WAITING_COUNT);
    expect(parsed.value.intents).toHaveLength(3);
    expect(parsed.value.sessions).toHaveLength(3);
    expect(parsed.value.dispatches).toHaveLength(5);
    expect(parsed.value.reports).toHaveLength(2);
    expect(parsed.value.pauses).toHaveLength(0);
  });

  it("reads the work order that closes the run and names no role", () => {
    const parsed = parseProgressSnapshot(realSnapshotOf());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const closing = parsed.value.intents[2];
    expect(closing?.decision).toBe("summarize");
    // The absence of a role is kept as the absence of a role: the reader
    // never makes a role up.
    expect(closing?.targetRole).toBe("");
  });

  it("reads a work order that closes the run and names an empty role", () => {
    // The snapshot of run-09 wrote the empty text; the reader takes it as
    // the absence of a role and not as a role.
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[2]!["target_role"] = "";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.intents[2]?.targetRole).toBe("");
  });

  it("reads a work order that closes the run and names a null role", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[2]!["target_role"] = null;
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.intents[2]?.targetRole).toBe("");
  });

  it("refuses a work order that is not a summary and names no role", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    delete intents[0]!["target_role"];
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("names no target role");
  });

  it("refuses a work order that is not a summary and names an empty role", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[1]!["target_role"] = "";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("names no target role");
  });

  it("refuses a work order whose target role is not a text", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[0]!["target_role"] = 42;
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("target role that is not a text");
  });

  /**
   * The rule of the target role (R-FIX-32).
   *
   * A work order that **dispatches** is for one role and must name it. A
   * work order that **pauses** or that **closes** the run is for nobody: a
   * missing key, a `null` and an empty text all say the same thing, and
   * the reader reads them all.
   */
  it("reads a work order that pauses and names no role at all", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[0]!["decision"] = "pause";
    delete intents[0]!["target_role"];
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.intents[0]?.decision).toBe("pause");
    // The absence of a role is kept as the absence of a role.
    expect(parsed.value.intents[0]?.targetRole).toBe("");
  });

  it("reads a work order that pauses and names a null role", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[0]!["decision"] = "pause";
    intents[0]!["target_role"] = null;
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.intents[0]?.targetRole).toBe("");
  });

  it("reads a work order that pauses and names an empty role", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[0]!["decision"] = "pause";
    intents[0]!["target_role"] = "";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.intents[0]?.targetRole).toBe("");
  });

  it("reads a work order that closes the run and names no role at all", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[0]!["decision"] = "summarize";
    delete intents[0]!["target_role"];
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.intents[0]?.targetRole).toBe("");
  });

  it("refuses a work order that dispatches and names no role, word for word", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    delete intents[0]!["target_role"];
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    // The wording of the refusal does not change with the rule.
    expect(parsed.problems.join("; ")).toContain(
      "the intent 0 of the progress snapshot names no target role",
    );
  });

  it("refuses a work order that dispatches and names an empty role", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[0]!["target_role"] = "";
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain(
      "the intent 0 of the progress snapshot names no target role",
    );
  });

  it("refuses a work order that pauses and names a role that is not a text", () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[0]!["decision"] = "pause";
    intents[0]!["target_role"] = 42;
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain(
      "the intent 0 of the progress snapshot carries a target role that is not a text",
    );
  });

  it("still reads the old shape of the run of a real run", () => {
    // The snapshot of the same run before the events, the intents and the
    // sessions were in it: the sections it does not carry are empty and
    // not wrong.
    const raw = realSnapshotOf();
    delete raw["events"];
    delete raw["intents"];
    delete raw["sessions"];
    raw["schema_version"] = PROGRESS_SNAPSHOT_LEGACY_SCHEMA_VERSION;
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.events).toHaveLength(0);
    expect(parsed.value.intents).toHaveLength(0);
    expect(parsed.value.sessions).toHaveLength(0);
    expect(parsed.value.dispatches).toHaveLength(5);
    expect(parsed.value.reports).toHaveLength(2);
    expect(parsed.value.pauses).toHaveLength(0);
  });

  it("still fails closed with a reason on a version it does not know", () => {
    const parsed = parseProgressSnapshot(realSnapshotOf({ schema_version: "0.9.9" }));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.version).toBe("0.9.9");
    expect(progressSnapshotReason(parsed.version)).toContain("0.9.9");
  });

  it("still refuses a number of the run of a real run that is not a number", () => {
    const raw = realSnapshotOf();
    (raw["run"] as Record<string, unknown>)["budget"] = {
      total: 20,
      reserved: 0,
      consumed: "five",
    };
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain("consumed count");
  });
});
