import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createProgressReader,
  progressRoundIndexPath,
  progressRoundSnapshotPath,
  progressRoundsDirectory,
  progressSnapshotPath,
} from "../src/progress-read";
import { renderProgressBoard } from "../../../packages/maef-gui/src/render-progress";
import { createProgressMethod } from "../src/bridge";

/**
 * The tests of the progress board of the desktop panel.
 *
 * The three rules they watch are the rules of the panel:
 *
 * - the panel reads **one** file, the progress snapshot of the project it
 *   was granted, and it never opens the ledger of the work loop;
 * - a snapshot that is missing, that cannot be read or that is not a
 *   snapshot gives the board its "没有可用的进度" and the reason of it;
 * - the window names a session and nothing else: it may not name a path and
 *   it may not choose a project.
 */

const here = dirname(fileURLToPath(import.meta.url));

/** A snapshot that is valid. */
function snapshotText(): string {
  return JSON.stringify({
    schema_version: "0.2.0",
    run_id: "run_panel",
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
    pauses: [],
    events: [
      {
        seq: 1,
        kind: "run.started",
        detail: JSON.stringify({ run_id: "run_panel" }),
        created_at: "2026-11-19T09:00:00.000Z",
      },
    ],
    intents: [],
    sessions: [
      { role: "orchestrator", session_id: "ses_orch", model: "the-model" },
      { role: "builder", session_id: "ses_builder", model: "the-model" },
      { role: "guardian", session_id: "ses_guardian", model: "the-model" },
    ],
    blocked_reason: null,
  });
}

/**
 * The snapshot of one round.
 *
 * The body of a round is the very same snapshot the host writes for the
 * current round; only the id of the run is different.
 */
function snapshotTextOfRun(runId: string): string {
  return snapshotText().replace('"run_panel"', `"${runId}"`);
}

/**
 * A snapshot of the old shape: the version before the events, the intents
 * and the sessions were in it.
 */
function legacySnapshotText(): string {
  return JSON.stringify({
    schema_version: "0.1.0",
    run_id: "run_panel",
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
    pauses: [],
    blocked_reason: null,
  });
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
    schema_version: "0.2.0",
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

describe("the reader of the progress snapshot", () => {
  it("reads the snapshot of the project and nothing else", async () => {
    const read: string[] = [];
    const reader = createProgressReader({
      readTextFile: async (path) => {
        read.push(path);
        return snapshotText();
      },
    });

    const result = await reader.readProgressForProjectRoot("/projects/demo");

    expect(read).toEqual([progressSnapshotPath("/projects/demo")]);
    expect(result.kind).toBe("ready");
    expect(result.text).toContain("运行标识: run_panel");
    expect(result.text).toContain("快照写入时刻: 2026-11-19T10:00:00.000Z");
  });

  it("gives the board and the text of the same board", async () => {
    const reader = createProgressReader({ readTextFile: async () => snapshotText() });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    // The text is the rendering of the very board the reader hands on:
    // there is one source, and the two can never disagree.
    expect(renderProgressBoard(result.board)).toBe(result.text);
    expect(result.board.runId).toBe("run_panel");
    expect(result.board.state).toBe("active");
    expect(result.board.budget).toEqual({ total: 8, reserved: 1, consumed: 3 });
    expect(result.board.dispatches).toHaveLength(1);
    expect(result.board.reports).toHaveLength(1);
    expect(result.board.pauses).toHaveLength(0);
    expect(result.board.blockedReason).toBeNull();
  });

  it("says that there is no progress when the snapshot is missing", async () => {
    const reader = createProgressReader({ readTextFile: async () => null });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.text).toContain("没有可用的进度");
    expect(result.reason).toContain("还不存在");
  });

  it("says that there is no progress when the snapshot cannot be read", async () => {
    const reader = createProgressReader({
      readTextFile: async () => {
        throw new Error("the disk is on fire");
      },
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.text).toContain("没有可用的进度");
    expect(result.reason).toContain("读不出来");
  });

  it("says that there is no progress when the snapshot is not a snapshot", async () => {
    const reader = createProgressReader({ readTextFile: async () => '{"budget": "eight"}' });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("unavailable");
    expect(result.text).toContain("没有可用的进度");
    expect(result.text).not.toContain("eight");
  });

  it("never opens the ledger of the work loop", () => {
    const source = readFileSync(join(here, "..", "src", "progress-read.ts"), "utf8");
    expect(source).not.toContain("sqlite");
    expect(source).not.toContain("work-loop.db");
    expect(source).not.toContain("node:sqlite");
  });

  it("still reads a snapshot of the old version 0.1.0", async () => {
    const reader = createProgressReader({ readTextFile: async () => legacySnapshotText() });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    // The sections the old snapshot does not carry are empty and not wrong.
    expect(result.board.events).toHaveLength(0);
    expect(result.board.intents).toHaveLength(0);
    expect(result.board.sessions).toHaveLength(0);
    expect(result.board.runId).toBe("run_panel");
  });

  it("reads the sections of 0.2.0", async () => {
    const reader = createProgressReader({ readTextFile: async () => snapshotText() });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.board.events).toHaveLength(1);
    expect(result.board.events[0]?.kind).toBe("run.started");
    expect(result.board.sessions).toHaveLength(3);
    expect(result.board.dispatches[0]?.budgetCost).toBe(1);
  });

  it("fails closed with the version of a snapshot it does not know", async () => {
    const reader = createProgressReader({
      readTextFile: async () => snapshotText().replace('"0.2.0"', '"0.9.0"'),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.text).toContain("没有可用的进度");
    expect(result.reason).toContain("0.9.0");
  });
});

/**
 * The reader and the snapshot of a real run.
 *
 * The defect of run-09 was here: the panel refused the snapshot of its own
 * host, because a work order that closes the run named no role. These
 * tests use the shape of the snapshot a real run wrote.
 */
describe("the reader and the snapshot of a real run", () => {
  it("reads the snapshot of a real run", async () => {
    const reader = createProgressReader({
      readTextFile: async () => JSON.stringify(realSnapshotOf()),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.board.events).toHaveLength(REAL_EVENT_COUNT);
    expect(
      result.board.events.filter((event) => event.kind === "dispatch.waiting"),
    ).toHaveLength(REAL_WAITING_COUNT);
    expect(result.board.intents).toHaveLength(3);
    expect(result.board.sessions).toHaveLength(3);
    expect(result.board.dispatches).toHaveLength(5);
    expect(result.board.reports).toHaveLength(2);
    expect(result.board.pauses).toHaveLength(0);
    expect(result.text).toContain("运行标识: run_real");
  });

  it("reads the work order that closes the run and names no role", async () => {
    const reader = createProgressReader({
      readTextFile: async () => JSON.stringify(realSnapshotOf()),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    // The panel shows no role for that work order and it makes none up.
    expect(result.board.intents[2]?.decision).toBe("summarize");
    expect(result.board.intents[2]?.targetRole).toBe("");
  });

  it("reads the snapshot of run-09 that wrote an empty target role", async () => {
    // The host of run-09 wrote an empty text for the work order that
    // closes the run: the panel refused the whole snapshot because of it.
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    intents[2]!["target_role"] = "";
    const reader = createProgressReader({
      readTextFile: async () => JSON.stringify(raw),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.board.intents).toHaveLength(3);
    expect(result.board.intents[2]?.targetRole).toBe("");
  });

  it("fails closed when a work order that is not a summary names no role", async () => {
    const raw = realSnapshotOf();
    const intents = raw["intents"] as Record<string, unknown>[];
    delete intents[0]!["target_role"];
    const reader = createProgressReader({
      readTextFile: async () => JSON.stringify(raw),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.text).toContain("没有可用的进度");
    expect(result.reason).toContain("不是合法的快照");
  });

  it("still reads the old shape of the run of a real run", async () => {
    const raw = realSnapshotOf();
    delete raw["events"];
    delete raw["intents"];
    delete raw["sessions"];
    raw["schema_version"] = "0.1.0";
    const reader = createProgressReader({
      readTextFile: async () => JSON.stringify(raw),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    // The sections the old snapshot does not carry are empty and not wrong.
    expect(result.board.events).toHaveLength(0);
    expect(result.board.intents).toHaveLength(0);
    expect(result.board.sessions).toHaveLength(0);
    expect(result.board.dispatches).toHaveLength(5);
  });

  it("still fails closed with a reason on a version it does not know", async () => {
    const reader = createProgressReader({
      readTextFile: async () => JSON.stringify(realSnapshotOf({ schema_version: "0.9.9" })),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.text).toContain("没有可用的进度");
    expect(result.reason).toContain("0.9.9");
  });
});

describe("the bridge of the progress board", () => {
  const caller = { window: 1, signal: new AbortController().signal };

  it("refuses a caller that is not a window of this app", async () => {
    const reader = createProgressReader({ readTextFile: async () => snapshotText() });
    const method = createProgressMethod({
      isKnownWindow: () => false,
      access: {
        readTeamStatusForSession: async () => ({
          kind: "unavailable",
          detail: "not used",
        }),
        resolveProjectRootForSession: async () => ({
          kind: "granted",
          projectId: "proj-1",
          root: "/projects/demo",
        }),
      },
      progress: reader,
    });

    await expect(method({ sessionID: "ses_1" }, caller)).rejects.toThrow();
  });

  it("refuses a request that names no session", async () => {
    const reader = createProgressReader({ readTextFile: async () => snapshotText() });
    const method = createProgressMethod({
      isKnownWindow: () => true,
      access: {
        readTeamStatusForSession: async () => ({ kind: "unavailable", detail: "not used" }),
        resolveProjectRootForSession: async () => ({
          kind: "granted",
          projectId: "proj-1",
          root: "/projects/demo",
        }),
      },
      progress: reader,
    });

    await expect(method({ sessionID: "" }, caller)).rejects.toThrow();
  });

  it("reads the project of the session and not a path of the window", async () => {
    const read: string[] = [];
    const reader = createProgressReader({
      readTextFile: async (path) => {
        read.push(path);
        return snapshotText();
      },
    });
    const method = createProgressMethod({
      isKnownWindow: () => true,
      access: {
        readTeamStatusForSession: async () => ({ kind: "unavailable", detail: "not used" }),
        resolveProjectRootForSession: async () => ({
          kind: "granted",
          projectId: "proj-1",
          root: "/projects/demo",
        }),
      },
      progress: reader,
    });

    // The window tries to name a path of its own; the method ignores it.
    const reply = await method(
      { sessionID: "ses_1", path: "/projects/other", projectId: "other" } as any,
      caller,
    );

    expect(reply.kind).toBe("ready");
    expect(read).toEqual([progressSnapshotPath("/projects/demo")]);
    expect(reply.text).toContain("运行标识: run_panel");
  });

  it("answers with a reason when the project is not granted", async () => {
    const reader = createProgressReader({ readTextFile: async () => snapshotText() });
    const method = createProgressMethod({
      isKnownWindow: () => true,
      access: {
        readTeamStatusForSession: async () => ({ kind: "unavailable", detail: "not used" }),
        resolveProjectRootForSession: async () => ({
          kind: "unauthorized",
          detail: "this project is not authorized for the desktop panel",
        }),
      },
      progress: reader,
    });

    const reply = await method({ sessionID: "ses_1" }, caller);
    expect(reply.kind).toBe("unavailable");
    expect(reply.detail).toContain("not authorized");
  });

  it("gives the window the board and not only the text", async () => {
    const reader = createProgressReader({ readTextFile: async () => snapshotText() });
    const method = createProgressMethod({
      isKnownWindow: () => true,
      access: {
        readTeamStatusForSession: async () => ({ kind: "unavailable", detail: "not used" }),
        resolveProjectRootForSession: async () => ({
          kind: "granted",
          projectId: "proj-1",
          root: "/projects/demo",
        }),
      },
      progress: reader,
    });

    const reply = await method({ sessionID: "ses_1" }, caller);
    expect(reply.kind).toBe("ready");
    if (reply.kind !== "ready") return;
    expect(reply.board).toBeDefined();
    expect(reply.board?.runId).toBe("run_panel");
    expect(reply.board?.budget).toEqual({ total: 8, reserved: 1, consumed: 3 });
    expect(reply.board?.dispatches).toHaveLength(1);
    // The text of the reply is the rendering of the board of the reply.
    expect(renderProgressBoard(reply.board!)).toBe(reply.text);
  });

  it("gives no board when the snapshot is missing", async () => {
    const reader = createProgressReader({ readTextFile: async () => null });
    const method = createProgressMethod({
      isKnownWindow: () => true,
      access: {
        readTeamStatusForSession: async () => ({ kind: "unavailable", detail: "not used" }),
        resolveProjectRootForSession: async () => ({
          kind: "granted",
          projectId: "proj-1",
          root: "/projects/demo",
        }),
      },
      progress: reader,
    });

    const reply = await method({ sessionID: "ses_1" }, caller);
    expect(reply.kind).toBe("unavailable");
    expect(reply.board).toBeUndefined();
    expect(reply.text).toContain("没有可用的进度");
    expect(reply.detail).toContain("还不存在");
  });

  it("gives no board when the snapshot cannot be read", async () => {
    const reader = createProgressReader({
      readTextFile: async () => {
        throw new Error("the disk is on fire");
      },
    });
    const method = createProgressMethod({
      isKnownWindow: () => true,
      access: {
        readTeamStatusForSession: async () => ({ kind: "unavailable", detail: "not used" }),
        resolveProjectRootForSession: async () => ({
          kind: "granted",
          projectId: "proj-1",
          root: "/projects/demo",
        }),
      },
      progress: reader,
    });

    const reply = await method({ sessionID: "ses_1" }, caller);
    expect(reply.kind).toBe("unavailable");
    expect(reply.board).toBeUndefined();
    expect(reply.text).toContain("没有可用的进度");
    expect(reply.detail).toContain("读不出来");
  });

  it("gives no board when the snapshot is not a snapshot", async () => {
    const reader = createProgressReader({ readTextFile: async () => '{"budget": "eight"}' });
    const method = createProgressMethod({
      isKnownWindow: () => true,
      access: {
        readTeamStatusForSession: async () => ({ kind: "unavailable", detail: "not used" }),
        resolveProjectRootForSession: async () => ({
          kind: "granted",
          projectId: "proj-1",
          root: "/projects/demo",
        }),
      },
      progress: reader,
    });

    const reply = await method({ sessionID: "ses_1" }, caller);
    expect(reply.kind).toBe("unavailable");
    expect(reply.board).toBeUndefined();
    expect(reply.text).toContain("没有可用的进度");
    expect(reply.text).not.toContain("eight");
  });
});

/**
 * The reader and the **frozen** snapshot of a real run.
 *
 * The fixture is the redacted copy of the snapshot that run-11 really
 * wrote, and it carries a work order with `decision` `pause` and **no**
 * target role at all. The defect R-FIX-32 was that the reader refused the
 * whole snapshot because of it.
 *
 * The fixture is read by the **tests** only: the product reads one file,
 * the snapshot of the project it was granted, and nothing else. The tests
 * below assert invariants and not the counts of that one run.
 */
describe("the reader and the frozen snapshot of run-11", () => {
  const fixtureText = readFileSync(
    join(here, "fixtures", "run-11-progress.redacted.json"),
    "utf8",
  );

  /** A copy of the fixture that a test may change. */
  function copyOf(): Record<string, unknown> {
    return JSON.parse(fixtureText) as Record<string, unknown>;
  }

  it("reads the snapshot of the run that paused without naming a role", async () => {
    const reader = createProgressReader({ readTextFile: async () => fixtureText });
    const result = await reader.readProgressForProjectRoot("/projects/demo");

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    // The work order that pauses names no role, and the reader keeps the
    // absence of a role as the absence of a role.
    const pausing = result.board.intents.find((intent) => intent.decision === "pause");
    expect(pausing).toBeDefined();
    expect(pausing?.targetRole).toBe("");
  });

  it("reads the three roles of the team out of the snapshot of the run", async () => {
    const reader = createProgressReader({ readTextFile: async () => fixtureText });
    const result = await reader.readProgressForProjectRoot("/projects/demo");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    const roles = result.board.sessions.map((session) => session.role);
    expect(roles).toContain("orchestrator");
    expect(roles).toContain("builder");
    expect(roles).toContain("guardian");
  });

  it("still refuses a work order that dispatches and names no role", async () => {
    const broken = copyOf();
    const intents = broken["intents"] as Record<string, unknown>[];
    intents[0]!["decision"] = "dispatch";
    delete intents[0]!["target_role"];

    const reader = createProgressReader({
      readTextFile: async () => JSON.stringify(broken),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");

    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.text).toContain("没有可用的进度");
    expect(result.reason).toContain("不是合法的快照");
  });

  it("still refuses a work order whose target role is not a text", async () => {
    const broken = copyOf();
    const intents = broken["intents"] as Record<string, unknown>[];
    intents[0]!["target_role"] = 42;

    const reader = createProgressReader({
      readTextFile: async () => JSON.stringify(broken),
    });
    const result = await reader.readProgressForProjectRoot("/projects/demo");

    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.text).toContain("没有可用的进度");
    expect(result.reason).toContain("不是合法的快照");
  });
});

/**
 * The rounds of a project (D-01).
 *
 * The host writes one snapshot per round below the root of the project and
 * an index of them. The panel reads the index, falls back to the directory
 * when there is no index, and reads the body of a round only when a human
 * picks that round.
 *
 * The two rules that matter are watched here:
 *
 * - a run id of the window is a **name to look a round up with** and never
 *   a part of a path: an unsafe one is refused before the disk is touched;
 * - a run id that is not in the list is refused as well, and the snapshot
 *   of that run is never read.
 */
describe("the rounds of a project", () => {
  const root = "/projects/demo";

  /** One file of the memory of the test. */
  interface MemoryFile {
    readonly text: string;
    readonly mtimeMs: number;
  }

  /**
   * A file system of the test.
   *
   * The files are named by the very paths the reader builds, so that the
   * test never has to know how the paths are spelled.
   */
  function memoryFs(
    files: Record<string, MemoryFile> = {},
    directories: Record<string, readonly { name: string; mtimeMs: number; size: number }[]> = {},
  ) {
    const read: string[] = [];
    const reader = createProgressReader({
      readTextFile: async (path) => {
        read.push(path);
        const file = files[path];
        return file === undefined ? null : file.text;
      },
      readDirectoryEntries: async (path) => {
        read.push(path);
        return directories[path] ?? [];
      },
    });
    return { read, reader };
  }

  /** The index of the rounds, as the host writes it. */
  function indexText(currentRunId: string, rounds: readonly string[]): string {
    return JSON.stringify({
      schema_version: "0.1.0",
      current_run_id: currentRunId,
      rounds: rounds.map((runId, at) => ({
        run_id: runId,
        state: "completed",
        written_at: `2026-11-19T0${at + 1}:00:00.000Z`,
        updated_at: `2026-11-19T0${at + 1}:00:00.000Z`,
      })),
    });
  }

  it("says that there is no round when the directory is not there", async () => {
    const fs = memoryFs();
    const result = await fs.reader.listRoundsForProjectRoot(root);
    // The list of the rounds never throws: a project that never ran says
    // so and the panel goes on.
    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.reason).toContain("还没有任何一轮");
  });

  it("returns the rounds of the index newest first", async () => {
    const fs = memoryFs({
      [progressRoundIndexPath(root)]: { text: indexText("run_c", ["run_a", "run_b", "run_c"]), mtimeMs: 3 },
    });
    const result = await fs.reader.listRoundsForProjectRoot(root);
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    // The newest round comes first: the order of the web panel.
    expect(result.rounds.map((round) => round.runId)).toEqual(["run_c", "run_b", "run_a"]);
    expect(result.currentRunId).toBe("run_c");
  });

  it("falls back to the directory when the host writes no index", async () => {
    const fs = memoryFs(
      {},
      {
        [progressRoundsDirectory(root)]: [
          { name: "run_a.json", mtimeMs: 100, size: 10 },
          { name: "run_b.json", mtimeMs: 300, size: 10 },
          { name: "run_c.json", mtimeMs: 200, size: 10 },
          // The index and the files that are no snapshot of a round are not
          // rounds.
          { name: "index.json", mtimeMs: 400, size: 10 },
          { name: "notes.txt", mtimeMs: 500, size: 10 },
        ],
      },
    );
    const result = await fs.reader.listRoundsForProjectRoot(root);
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.rounds.map((round) => round.runId)).toEqual(["run_b", "run_c", "run_a"]);
    // The newest round is the round that runs now.
    expect(result.currentRunId).toBe("run_b");
  });

  it("reads one round of the project and gives its own body", async () => {
    const fs = memoryFs({
      [progressRoundSnapshotPath(root, "run_a")]: {
        text: snapshotTextOfRun("run_a"),
        mtimeMs: 1,
      },
    });
    const result = await fs.reader.readRoundForProjectRoot(root, "run_a");
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    // The body of the round is the body of that round.
    expect(result.board.runId).toBe("run_a");
    expect(result.text).toContain("运行标识: run_a");
  });

  it("refuses a run id that is not a safe name and reads no file at all", async () => {
    const fs = memoryFs({
      [progressRoundSnapshotPath(root, "run_a")]: {
        text: snapshotTextOfRun("run_a"),
        mtimeMs: 1,
      },
    });
    for (const unsafe of ["../../secrets", "a/b", "..", ".hidden", "run a", ""]) {
      const result = await fs.reader.readRoundForProjectRoot(root, unsafe);
      expect(result.kind).toBe("unavailable");
      if (result.kind !== "unavailable") return;
      expect(result.reason).toContain("不认识这一轮");
    }
    // Not one file was read: an unsafe run id never reaches the disk.
    expect(fs.read).toEqual([]);
  });

  it("falls back to the round that runs now when the host wrote no snapshot of it", async () => {
    const fs = memoryFs({
      [progressRoundIndexPath(root)]: { text: indexText("run_a", ["run_a"]), mtimeMs: 3 },
      [progressRoundSnapshotPath(root, "run_a")]: {
        text: snapshotTextOfRun("run_a"),
        mtimeMs: 1,
      },
    });
    // §4.5: the snapshot of the current round is the authority of the
    // current round, but a host that writes only the rounds still has a
    // current round: the panel reads the snapshot of that round instead of
    // showing nothing.
    const result = await fs.reader.readProgressForProjectRoot(root);
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.board.runId).toBe("run_a");
    expect(result.text).toContain("运行标识: run_a");
  });

  it("says that a round that is not there is not there, and does not throw", async () => {
    const fs = memoryFs();
    const result = await fs.reader.readRoundForProjectRoot(root, "run_missing");
    expect(result.kind).toBe("unavailable");
    if (result.kind !== "unavailable") return;
    expect(result.reason).toContain("run_missing");
  });
});

/**
 * The bridge and the rounds of the project (D-01, K-06).
 *
 * The checks above are the checks of the **reader**: it lists the rounds
 * and reads the body of one of them. The checks of the **bridge** — that
 * the run id of the window is only ever a name to look a round up with,
 * that the list is read first, that the snapshot of a round that is not in
 * the list is never read — live in `bridge.test.ts`, next to the other
 * checks of the bridge of the panel.
 */
