import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildPanelView,
  budgetView,
  displayNameOf,
  elapsedView,
  formatMomentOf,
  PANEL_LEGEND_LINES,
  PANEL_NO_TARGET_ROLE_LABEL,
  PANEL_SESSION_PILL_RULE,
  PANEL_TIMELINE_HIDDEN_KINDS,
  PANEL_TIMELINE_UNKNOWN_LABEL,
  PANEL_TONE_COLORS,
  shortNameOf,
  statusTone,
  timelineView,
  type PanelBoard,
} from "../src/panel-view";
import {
  TEAM_AVATAR_DATA_URLS,
  TEAM_AVATAR_DATA_URL_PREFIX,
  teamAvatarOf,
} from "../src/team-avatars";
import {
  buildProgressBoard,
  parseProgressSnapshot,
  type ProgressSnapshot,
} from "../../../packages/maef-gui/src/progress-view";
import { renderProgressBoard } from "../../../packages/maef-gui/src/render-progress";

/**
 * The tests of the view model of the panel.
 *
 * The panel shows the eight blocks of the board of the web panel. The view
 * model is what decides what the cards say, and these tests watch:
 *
 * - the eight blocks and the number of the entries of every one of them;
 * - the table of the dispatches and the timeline of the events;
 * - the mapping of the state of the snapshot to the tone of the pill, and
 *   the fact that the raw state is shown unchanged;
 * - the rule of the pill of a role card, which is **not** the busy/idle of
 *   the runtime;
 * - the names of the three roles (Morgan, Leo, Claire) and the face of
 *   every one of them;
 * - the consistency of the whole view with the snapshot: the panel may not
 *   show a number that the snapshot does not carry.
 */

const here = dirname(fileURLToPath(import.meta.url));

const SNAPSHOT_VERSION = "0.2.0";

/** A snapshot that is valid. */
function snapshotOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: SNAPSHOT_VERSION,
    run_id: "run_panel_view",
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
        findings: ["one finding of the builder"],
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
        detail: JSON.stringify({ run_id: "run_panel_view" }),
        created_at: "2026-11-19T09:00:00.000Z",
      },
      {
        seq: 2,
        kind: "dispatch.sent",
        detail: JSON.stringify({ dispatch_id: "dsp_1", seq: 1, target_role: "orchestrator" }),
        created_at: "2026-11-19T09:00:00.000Z",
      },
      {
        seq: 3,
        kind: "intent.accepted",
        detail: JSON.stringify({ dispatch_id: "dsp_1", decision: "dispatch" }),
        created_at: "2026-11-19T09:05:00.000Z",
      },
      {
        seq: 4,
        kind: "report.accepted",
        detail: JSON.stringify({ dispatch_id: "dsp_2", role: "builder" }),
        created_at: "2026-11-19T09:40:00.000Z",
      },
      {
        seq: 5,
        kind: "dispatch.updated",
        detail: JSON.stringify({ dispatch_id: "dsp_2", status: "completed" }),
        created_at: "2026-11-19T09:41:00.000Z",
      },
      {
        seq: 6,
        kind: "run.paused",
        detail: JSON.stringify({ reason: "budget_exhausted" }),
        created_at: "2026-11-19T10:00:00.000Z",
      },
      {
        seq: 7,
        kind: "run.completed",
        detail: JSON.stringify({ reason: "the team is closed" }),
        created_at: "2026-11-19T10:05:00.000Z",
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
    schema_version: SNAPSHOT_VERSION,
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

/** The board of a snapshot, or a failure when the snapshot is refused. */
function boardOf(raw: Record<string, unknown>): PanelBoard {
  const parsed = parseProgressSnapshot(raw);
  if (!parsed.ok) throw new Error(`the snapshot was refused: ${parsed.problems.join("; ")}`);
  const board = buildProgressBoard(parsed.value as ProgressSnapshot);
  return board;
}

/** The raw text of the CLI for a snapshot. */
function rawTextOf(raw: Record<string, unknown>): string {
  return renderProgressBoard(boardOf(raw));
}

/**
 * Every text the panel shows.
 *
 * The helper walks the view model and collects the texts of it, so that a
 * test can ask what the panel puts on the screen. The legend is left out:
 * it is the fixed text of the owner and not a fact of the snapshot. The
 * fraction of the bar is left out too: it is the length of a bar and not a
 * number of the snapshot. The colors are left out as well: a color is a
 * fixed value of the style and never a number of the snapshot.
 */
function shownTexts(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") {
    into.push(value);
    return into;
  }
  if (typeof value === "number" || value === null || value === undefined) return into;
  if (Array.isArray(value)) {
    for (const entry of value) shownTexts(entry, into);
    return into;
  }
  if (typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      if (key === "legend") continue;
      if (key === "usedFraction") continue;
      if (key === "colors") continue;
      if (key === "dot") continue;
      // The two texts below are **derived** from the moments of the
      // snapshot and are not carried by it: the local `HH:MM:SS` of an
      // event and the number of seconds between two moments of the run.
      // They are checked against the snapshot by their own assertions.
      if (key === "momentText") continue;
      if (key === "headText") continue;
      shownTexts(entry, into);
    }
  }
  return into;
}

/** The numbers of a text. */
function numbersOf(text: string): string[] {
  return text.match(/[0-9]+(?:\.[0-9]+)?/g) ?? [];
}

describe("the eight blocks of the panel", () => {
  const raw = snapshotOf();
  const view = buildPanelView(boardOf(raw), rawTextOf(raw));

  it("has the eight blocks of the board of the web panel", () => {
    expect(view.blocks.map((block) => block.id)).toEqual([
      "header",
      "legend",
      "timeline",
      "dispatches",
      "intents",
      "reports",
      "pauses",
      "sessions",
    ]);
    expect(view.blocks).toHaveLength(8);
  });

  it("names every block with the heading of the web panel", () => {
    // D-09: the headings of the blocks are the words of the web panel,
    // word for word. The view of the panel takes them from here.
    const titles = view.blocks.map((block) => block.title);
    expect(titles).toContain("时间轴（谁在什么时候把什么交给谁）");
    expect(titles).toContain("宿主账本：派发（一次问答 = 一行）");
    expect(titles).toContain("intent ＝ 编排者的派工单");
    expect(titles).toContain("report ＝ 角色交回的回执");
    expect(titles).toContain("暂停");
    expect(titles).toContain("三个真实会话（谁是谁）");
    expect(titles).toContain("运行详情");
  });

  it("counts the entries of every block", () => {
    expect(view.blocks.find((block) => block.id === "timeline")?.count).toBe(7);
    expect(view.blocks.find((block) => block.id === "dispatches")?.count).toBe(2);
    expect(view.blocks.find((block) => block.id === "intents")?.count).toBe(1);
    expect(view.blocks.find((block) => block.id === "reports")?.count).toBe(1);
    expect(view.blocks.find((block) => block.id === "pauses")?.count).toBe(1);
    expect(view.blocks.find((block) => block.id === "sessions")?.count).toBe(3);
  });

  it("shows the head of the run with the unit of the budget", () => {
    expect(view.header.status.raw).toBe("active");
    expect(view.header.budget.total).toBe(8);
    expect(view.header.budget.consumed).toBe(3);
    // The bar of the web panel: the budget and the time of the run are
    // one line of the bar (D-03).
    expect(view.header.budget.headText).toBe("预算 3/8 次派发 · 用时 3600s");
    expect(view.header.span.text).toContain("2026-11-19T09:00:00.000Z");
    expect(view.header.span.text).toContain("2026-11-19T12:00:00.000Z");
    expect(view.header.writtenAt).toBe("2026-11-19T10:00:00.000Z");
  });

  it("shows the four lines of the legend of the web panel", () => {
    // The web panel has four lines and the first one speaks of the choice
    // of the round (D-10). The panel has that choice now.
    expect(view.legend.lines).toHaveLength(4);
    expect(view.legend.lines[0]).toContain("下拉框＝");
    expect(view.legend.lines[1]).toContain("状态：active＝还在跑");
    expect(view.legend.lines[2]).toContain("派发＝宿主和角色之间的一次问答");
    expect(view.legend.lines[3]).toContain("intent＝");
    expect(PANEL_LEGEND_LINES).toEqual([...view.legend.lines]);
  });

  it("names the people of the team in the legend and not only the posts", () => {
    // D-11: the legend speaks of 摩根 Morgan and not of the bare post of
    // the web panel.
    expect(view.legend.lines.join("\n")).toContain("摩根");
    expect(view.legend.lines.join("\n")).not.toContain("编排者先派工单");
  });

  it("keeps the raw text of the CLI word for word", () => {
    expect(view.rawTextSection.items).toEqual([rawTextOf(snapshotOf())]);
    expect(view.rawTextSection.defaultCollapsed).toBe(true);
  });
});

describe("the table of the dispatches", () => {
  const view = buildPanelView(boardOf(snapshotOf()), rawTextOf(snapshotOf()));

  it("shows a row for every dispatch of the snapshot", () => {
    expect(view.dispatchTable).toHaveLength(2);
    expect(view.dispatchTable[0]?.seq).toBe(1);
    // D-12: the table shows the name of the person and not the identifier
    // of the role; the identifier stays on the row for the ledger.
    expect(view.dispatchTable[0]?.targetRole).toBe("摩根 Morgan");
    // D-18: the task book of the host is not a role and it has its own
    // name, the name of the web panel.
    expect(view.dispatchTable[0]?.source).toBe("任务书（宿主）");
    expect(view.dispatchTable[0]?.targetRoleRaw).toBe("orchestrator");
    expect(view.dispatchTable[0]?.sourceRaw).toBe("contract");
    expect(view.dispatchTable[0]?.status).toBe("completed");
    expect(view.dispatchTable[1]?.targetRole).toBe("利奥 Leo");
    expect(view.dispatchTable[1]?.source).toBe("摩根 Morgan");
    expect(view.dispatchTable[1]?.sourceRaw).toBe("orchestrator");
  });

  it("says what every dispatch answered with", () => {
    expect(view.dispatchTable[0]?.answered).toBe("intent");
    expect(view.dispatchTable[1]?.answered).toBe("-");
  });

  it("shows the cost and the moment of every dispatch", () => {
    expect(view.dispatchTable[0]?.budgetCost).toBe(1);
    expect(view.dispatchTable[0]?.createdAt).toBe("2026-11-19T09:00:00.000Z");
    expect(view.dispatchTable[1]?.createdAt).toBe("2026-11-19T09:10:00.000Z");
  });

  it("keeps the order of the run and numbers the rows from one", () => {
    // D-19: the moment of a dispatch is not a column of the table. The
    // order of the rows is the order of the run — the `seq` of the
    // snapshot, the same order the web panel asks its query for — and
    // every row carries its own moment in its tooltip.
    const raw = snapshotOf();
    const dispatches = raw["dispatches"] as Record<string, unknown>[];
    dispatches.push({
      seq: 3,
      source: "orchestrator",
      target_role: "guardian",
      status: "completed",
      message_key: "msg_3",
      dispatch_id: "dsp_3",
      created_at: "2026-11-19T09:20:00.000Z",
      budget_cost: 1,
      intent_ref: null,
      report_ref: null,
    });
    const other = buildPanelView(boardOf(raw), rawTextOf(raw));
    expect(other.dispatchTable.map((row) => row.seq)).toEqual([1, 2, 3]);
    expect(other.dispatchTable.map((row) => row.createdAt)).toEqual([
      "2026-11-19T09:00:00.000Z",
      "2026-11-19T09:10:00.000Z",
      "2026-11-19T09:20:00.000Z",
    ]);
  });

  it("shows no cost and no moment that the snapshot does not carry", () => {
    const raw = snapshotOf();
    const dispatches = raw["dispatches"] as Record<string, unknown>[];
    delete dispatches[0]!["budget_cost"];
    delete dispatches[0]!["created_at"];
    const other = buildPanelView(boardOf(raw), rawTextOf(raw));
    expect(other.dispatchTable[0]?.budgetCost).toBeNull();
    expect(other.dispatchTable[0]?.createdAt).toBe("");
  });
});

describe("the timeline of the panel", () => {
  const board = boardOf(snapshotOf());
  const entries = timelineView(board);

  it("has one entry for every event of the run", () => {
    expect(entries).toHaveLength(7);
    expect(entries.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("says the moments of the web panel", () => {
    expect(entries[0]?.label).toBe("运行开始");
    // D-11: the wording of the web panel with the name of the person.
    expect(entries[1]?.label).toBe("宿主把这一轮任务发给 摩根 Morgan");
    expect(entries[2]?.label).toBe("摩根 Morgan 交回 intent（派工单）");
    expect(entries[3]?.label).toBe("利奥 Leo 交回 report（回执）");
    expect(entries[4]?.label).toBe("利奥 Leo 的这一轮回答完毕");
    expect(entries[5]?.label).toBe("运行被暂停（宿主按契约停下）");
    expect(entries[6]?.label).toBe("运行完成（工作循环 completed）");
  });

  it("gives every entry the local moment of its own event and keeps the raw one", () => {
    // D-14: the moment is the local `HH:MM:SS` and the raw moment of the
    // snapshot stays in the entry for the tooltip of the view.
    for (const entry of entries) {
      expect(entry.momentText).toMatch(/^\d{2}:\d{2}:\d{2}$/);
      expect(entry.momentText).toBe(formatMomentOf(entry.moment));
    }
    expect(entries[0]?.moment).toBe("2026-11-19T09:00:00.000Z");
    expect(entries[3]?.moment).toBe("2026-11-19T09:40:00.000Z");
    expect(entries[6]?.moment).toBe("2026-11-19T10:05:00.000Z");
  });

  it("gives the short note of the moment of the web panel", () => {
    // D-15: the note is the fact of the event itself and never a word
    // the panel makes up.
    const raw = snapshotOf();
    const events = raw["events"] as Record<string, unknown>[];
    events[1]!["detail"] = JSON.stringify({
      dispatch_id: "dsp_1",
      target_role: "orchestrator",
      message_key: "msg_1234abcd5678",
    });
    events[2]!["detail"] = JSON.stringify({ dispatch_id: "dsp_1", decision: "dispatch" });
    events[3]!["detail"] = JSON.stringify({
      dispatch_id: "dsp_2",
      role: "builder",
      outcome: "delivered",
    });
    const other = timelineView(boardOf(raw));
    expect(other[1]?.detail).toBe("消息键 msg_1234abcd…");
    expect(other[2]?.detail).toBe("决定 dispatch");
    expect(other[3]?.detail).toBe("结论 delivered");
    // An event that carries no such fact gets no note at all.
    expect(other[0]?.detail).toBeNull();
  });

  it("gives the budget of the run as the note of its first moment", () => {
    // §5.2: the note of the start of the run is the budget the run was
    // given, in the unit of the budget: the number of the dispatches.
    const raw = snapshotOf();
    const events = raw["events"] as Record<string, unknown>[];
    events[0]!["detail"] = JSON.stringify({ run_id: "run_panel_view", budget_total: 8 });
    const other = timelineView(boardOf(raw));
    expect(other[0]?.detail).toBe("预算 8 次派发");
  });

  it("gives no note to a moment whose fact is not there", () => {
    // §5.2: a decision and an outcome that are null are no facts at all.
    // The web panel shows no note for them and the panel shows none.
    const raw = snapshotOf();
    const events = raw["events"] as Record<string, unknown>[];
    events[2]!["detail"] = JSON.stringify({ dispatch_id: "dsp_1", decision: null });
    events[3]!["detail"] = JSON.stringify({
      dispatch_id: "dsp_2",
      role: "builder",
      outcome: null,
    });
    const other = timelineView(boardOf(raw));
    expect(other[2]?.detail).toBeNull();
    expect(other[3]?.detail).toBeNull();
  });

  it("shows a message key that is short as it is", () => {
    // §5.2: a key of less than twelve characters is shown as it is; the
    // note names the key and does not cut a word in half.
    const raw = snapshotOf();
    const events = raw["events"] as Record<string, unknown>[];
    events[1]!["detail"] = JSON.stringify({
      dispatch_id: "dsp_1",
      target_role: "orchestrator",
      message_key: "msg_1",
    });
    const other = timelineView(boardOf(raw));
    expect(other[1]?.detail).toBe("消息键 msg_1");
  });

  it("says that a dispatch that is only prepared is not sent yet", () => {
    const raw = snapshotOf();
    const events = raw["events"] as Record<string, unknown>[];
    events[1]!["kind"] = "dispatch.prepared";
    const other = timelineView(boardOf(raw));
    // The wording of `dispatch.sent` is not reused for a dispatch that is
    // only written down: every dispatch would be shown as sent twice.
    expect(other[1]?.label).toBe("宿主准备把这一轮任务发给 摩根 Morgan");
    expect(other[1]?.label).not.toBe("宿主把这一轮任务发给 摩根 Morgan");
  });

  it("says that an intent that closes the run is a summary", () => {
    const raw = snapshotOf();
    const events = raw["events"] as Record<string, unknown>[];
    events[2]!["detail"] = JSON.stringify({ dispatch_id: "dsp_1", decision: "summarize" });
    const other = timelineView(boardOf(raw));
    expect(other[2]?.label).toBe("摩根 Morgan 交回 intent：收口总结");
  });

  it("gives every entry the moment of its own event", () => {
    expect(entries[0]?.moment).toBe("2026-11-19T09:00:00.000Z");
    expect(entries[3]?.moment).toBe("2026-11-19T09:40:00.000Z");
    expect(entries[6]?.moment).toBe("2026-11-19T10:05:00.000Z");
  });

  it("gives no moment to an event that carries none", () => {
    const raw = snapshotOf();
    const events = raw["events"] as Record<string, unknown>[];
    delete events[0]!["created_at"];
    // A snapshot without a moment of an event is refused as a whole: the
    // panel never shows a moment it made up.
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(false);
  });

  it("keeps the kind of the event next to the wording of it", () => {
    expect(entries[0]?.kind).toBe("run.started");
    expect(entries[3]?.kind).toBe("report.accepted");
  });
});

/**
 * The clock of the panel (D-06).
 *
 * The panel shows the local moment of the day of a moment of the snapshot
 * and keeps the raw moment for the tooltip. A moment it cannot read gives
 * no moment at all: the panel never writes a moment of its own.
 */
describe("the clock of the panel", () => {
  it("shows the local moment of the day of a moment of the snapshot", () => {
    expect(formatMomentOf("2026-11-19T13:05:09Z")).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });

  it("shows no moment at all when the moment cannot be read", () => {
    expect(formatMomentOf("")).toBe("--:--:--");
    expect(formatMomentOf("not a moment")).toBe("--:--:--");
  });
});

describe("the tone of the pill of a state", () => {
  it("knows the five tones", () => {
    expect(statusTone("completed")).toBe("completed");
    expect(statusTone("failed")).toBe("failed");
    expect(statusTone("paused")).toBe("paused");
    expect(statusTone("active")).toBe("active");
    expect(statusTone("idle")).toBe("idle");
  });

  it("maps a state that is not one of the five words to a tone", () => {
    expect(statusTone("in_progress")).toBe("active");
    expect(statusTone("running")).toBe("active");
    expect(statusTone("waiting_for_human")).toBe("paused");
    expect(statusTone("error")).toBe("failed");
    expect(statusTone("queued")).toBe("idle");
  });

  it("shows the raw state of the snapshot and never rewrites it", () => {
    const raw = snapshotOf();
    (raw["run"] as Record<string, unknown>)["state"] = "weird_state";
    const view = buildPanelView(boardOf(raw), rawTextOf(raw));
    expect(view.status.raw).toBe("weird_state");
    expect(view.status.tone).toBe("idle");
    expect(view.header.status.raw).toBe("weird_state");
  });

  it("gives the pill of every tone its own colors", () => {
    expect(PANEL_TONE_COLORS.completed).toEqual({ background: "#1f5c3a", color: "#b9f0d2" });
    expect(PANEL_TONE_COLORS.active).toEqual({ background: "#1d4a72", color: "#bfe0ff" });
    expect(PANEL_TONE_COLORS.paused).toEqual({ background: "#6b4a12", color: "#ffe0a3" });
    expect(PANEL_TONE_COLORS.failed).toEqual({ background: "#6d2020", color: "#ffbcbc" });
    expect(PANEL_TONE_COLORS.idle).toEqual({ background: "#333a43", color: "#c8d2dc" });

    const view = buildPanelView(boardOf(snapshotOf()), rawTextOf(snapshotOf()));
    expect(view.status.colors).toEqual(PANEL_TONE_COLORS.active);
  });
});

describe("the cards of the roles", () => {
  const view = buildPanelView(boardOf(snapshotOf()), rawTextOf(snapshotOf()));

  it("has one card for every role of the team", () => {
    expect(view.sessions).toHaveLength(3);
    expect(view.sessions.map((session) => session.role)).toEqual([
      "orchestrator",
      "builder",
      "guardian",
    ]);
    // The owner asked for the three roles to be called by their names, and
    // the panel shows the name of the person **and** the post of the web
    // panel in one line (D-11, §9).
    expect(view.sessions.map((session) => session.title)).toEqual([
      "摩根 Morgan（编排者 Orchestrator）",
      "利奥 Leo（构建者 Builder）",
      "克莱尔 Claire（监督者 Guardian）",
    ]);
    expect(view.sessions.map((session) => session.shortTitle)).toEqual([
      "摩根 Morgan",
      "利奥 Leo",
      "克莱尔 Claire",
    ]);
  });

  it("keeps the identifier of the system on the card next to the name", () => {
    // The name of a person and the identifier of the system are two
    // different things, and the card shows both of them.
    for (const session of view.sessions) {
      expect(session.title).toContain(session.shortTitle);
      expect(session.title).toContain("（");
      expect(["orchestrator", "builder", "guardian"]).toContain(session.role);
    }
  });

  it("shows the session and the model of every role", () => {
    expect(view.sessions[1]?.sessionId).toBe("ses_builder");
    expect(view.sessions[1]?.model).toBe("the-model");
  });

  it("says that a role with an open dispatch is at work", () => {
    // The builder has a dispatch that is not closed yet.
    expect(view.sessions[1]?.busy).toBe(true);
    expect(view.sessions[1]?.status.text).toBe("派发中");
    expect(view.sessions[1]?.status.tone).toBe("active");
  });

  it("says that a role without an open dispatch is idle", () => {
    expect(view.sessions[0]?.busy).toBe(false);
    expect(view.sessions[0]?.status.text).toBe("空闲");
    expect(view.sessions[0]?.status.tone).toBe("idle");
    expect(view.sessions[2]?.busy).toBe(false);
    expect(view.sessions[2]?.status.text).toBe("空闲");
  });

  it("writes the rule of the pill on the card", () => {
    // The pill is derived from the dispatches of the snapshot; it is not
    // the busy/idle of the runtime, and the card says so.
    for (const session of view.sessions) {
      expect(session.rule).toBe(PANEL_SESSION_PILL_RULE);
      expect(session.rule).toContain("未结派发");
      expect(session.rule).toContain("busy/idle");
    }
  });

  /**
   * The two optional facts of a session (D-20).
   *
   * The count of the messages and the moment of the last update are
   * optional in the snapshot: the host of the run writes them when it can
   * and leaves them out when it cannot. The card shows them when they are
   * there and says that they are unknown when they are not — it never
   * shows a zero that nobody wrote.
   */
  it("says that the count of the messages and the last update are unknown", () => {
    for (const session of view.sessions) {
      expect(session.messageCount).toBeNull();
      expect(session.updatedAt).toBeNull();
      expect(session.statsText).toContain("（消息数未知）");
      expect(session.statsText).toContain("（最近更新未知）");
      // The card never shows a zero that nobody wrote.
      expect(session.statsText).not.toContain("0 条消息");
    }
  });

  it("shows the count of the messages and the last update when the snapshot has them", () => {
    const raw = snapshotOf();
    const sessions = raw["sessions"] as Record<string, unknown>[];
    sessions[1]!["message_count"] = 12;
    sessions[1]!["updated_at"] = "2026-11-19T10:00:00.000Z";
    const other = buildPanelView(boardOf(raw), rawTextOf(raw));
    const builder = other.sessions[1];
    expect(builder?.messageCount).toBe(12);
    expect(builder?.updatedAt).toBe("2026-11-19T10:00:00.000Z");
    expect(builder?.statsText).toContain("12 条消息");
    expect(builder?.statsText).toContain("最近更新");
    // The moment of the last update is the local `HH:MM:SS` of the
    // snapshot, like every other moment of the panel.
    expect(builder?.statsText).toMatch(/最近更新 \d{2}:\d{2}:\d{2}/);
    // The roles the snapshot says nothing about stay unknown.
    expect(other.sessions[0]?.statsText).toContain("（消息数未知）");
  });
});

describe("the use of the budget", () => {
  it("shows the three counts of the snapshot", () => {
    const budget = budgetView({ total: 8, reserved: 1, consumed: 3 });
    expect(budget.total).toBe(8);
    expect(budget.reserved).toBe(1);
    expect(budget.consumed).toBe(3);
    expect(budget.text).toBe("总量 8 / 预留 1 / 已用 3");
    // The bar of the web panel. Without the moments of the run the time is
    // unknown and the panel says `--` instead of guessing a number.
    expect(budget.headText).toBe("预算 3/8 次派发 · 用时 --");
    expect(budget.elapsedSeconds).toBeNull();
    expect(budget.totalSeconds).toBeNull();
  });

  it("takes the time of the run from the two moments of the snapshot", () => {
    // D-03: the elapsed time is the difference of two moments of the
    // snapshot and never a moment of the panel's own clock.
    const elapsed = elapsedView(
      "2026-11-19T00:00:00Z",
      "2026-11-19T00:10:00Z",
      "2026-11-19T00:01:00Z",
    );
    expect(elapsed.elapsedSeconds).toBe(60);
    expect(elapsed.totalSeconds).toBe(600);
    // A moment that cannot be read gives no length at all.
    expect(elapsedView("not a moment", "2026-11-19T00:10:00Z", "2026-11-19T00:01:00Z").elapsedSeconds)
      .toBeNull();
    expect(elapsedView("", "", "").totalSeconds).toBeNull();
  });

  it("shows how much of the budget is used", () => {
    expect(budgetView({ total: 8, reserved: 1, consumed: 4 }).usedFraction).toBe(0.5);
    expect(budgetView({ total: 8, reserved: 1, consumed: 0 }).usedFraction).toBe(0);
  });

  it("shows no use at all when the snapshot names no total", () => {
    expect(budgetView({ total: 0, reserved: 0, consumed: 0 }).usedFraction).toBeNull();
  });

  it("never shows more than the whole budget", () => {
    expect(budgetView({ total: 8, reserved: 1, consumed: 20 }).usedFraction).toBe(1);
  });
});

/**
 * The names of the three roles (D-11, D-12, §9).
 *
 * The panel shows **both** names of every role: the name of the person
 * that the owner asked for and the post that the web panel uses. The
 * narrow places use the short name and the titles use the full one.
 */
describe("the names of the roles", () => {
  it("shows the name of the person and the post of the web panel", () => {
    expect(displayNameOf("orchestrator")).toBe("摩根 Morgan（编排者 Orchestrator）");
    expect(displayNameOf("builder")).toBe("利奥 Leo（构建者 Builder）");
    expect(displayNameOf("guardian")).toBe("克莱尔 Claire（监督者 Guardian）");
    expect(displayNameOf("orchestrator")).toContain("摩根");
  });

  it("shows the short name in the narrow places of the panel", () => {
    expect(shortNameOf("orchestrator")).toBe("摩根 Morgan");
    expect(shortNameOf("builder")).toBe("利奥 Leo");
    expect(shortNameOf("guardian")).toBe("克莱尔 Claire");
  });

  it("keeps the identifier of a role it does not know", () => {
    // The panel never guesses the name of a role it does not know: the
    // identifier of the snapshot stays the identifier.
    expect(displayNameOf("nobody")).toBe("nobody");
    expect(shortNameOf("nobody")).toBe("nobody");
    expect(displayNameOf("")).toBe("");
  });
});

/**
 * The choice of the round (D-01).
 *
 * The rounds of the project are a parameter of the view: the panel shows
 * the list of them and the one that is on the screen.
 */
describe("the choice of the round", () => {
  const rounds = [
    {
      runId: "run_a",
      label: "run_a",
      state: "completed",
      writtenAt: "2026-11-19T09:00:00.000Z",
      updatedAt: "2026-11-19T09:00:00.000Z",
      selected: false,
    },
    {
      runId: "run_b",
      label: "run_b",
      state: "active",
      writtenAt: "2026-11-19T10:00:00.000Z",
      updatedAt: "2026-11-19T10:00:00.000Z",
      selected: false,
    },
  ];

  it("puts the rounds of the project on the view", () => {
    const view = buildPanelView(
      boardOf(snapshotOf()),
      rawTextOf(snapshotOf()),
      rounds,
      "run_b",
    );
    expect(view.rounds.map((round) => round.runId)).toEqual(["run_a", "run_b"]);
    expect(view.currentRoundId).toBe("run_b");
    expect(view.selectedRoundId).toBeNull();
    // The round that runs now is the one that is on the screen.
    expect(view.rounds.find((round) => round.runId === "run_b")?.selected).toBe(true);
    expect(view.rounds.find((round) => round.runId === "run_a")?.selected).toBe(false);
  });

  it("shows the round a human picked and not the round that runs now", () => {
    const view = buildPanelView(
      boardOf(snapshotOf()),
      rawTextOf(snapshotOf()),
      rounds,
      "run_b",
      "run_a",
    );
    expect(view.selectedRoundId).toBe("run_a");
    expect(view.rounds.find((round) => round.runId === "run_a")?.selected).toBe(true);
    expect(view.rounds.find((round) => round.runId === "run_b")?.selected).toBe(false);
  });

  it("has no round at all when the host names none", () => {
    const view = buildPanelView(boardOf(snapshotOf()), rawTextOf(snapshotOf()));
    expect(view.rounds).toEqual([]);
    expect(view.currentRoundId).toBeNull();
    expect(view.selectedRoundId).toBeNull();
  });
});

describe("the panel and the snapshot agree", () => {
  it("shows no number that the snapshot does not carry", () => {
    const raw = snapshotOf();
    const snapshotText = JSON.stringify(raw);
    const view = buildPanelView(boardOf(raw), rawTextOf(raw));

    // Every number the panel shows is a number of the snapshot, and the
    // snapshot is the only source of the panel.
    for (const text of shownTexts(view)) {
      for (const number of numbersOf(text)) {
        expect(snapshotText).toContain(number);
      }
    }
  });

  it("takes every number of the board from the snapshot", () => {
    const raw = snapshotOf();
    const view = buildPanelView(boardOf(raw), rawTextOf(raw));

    // The three counts of the budget.
    expect(view.header.budget.total).toBe(8);
    expect(view.header.budget.reserved).toBe(1);
    expect(view.header.budget.consumed).toBe(3);

    // The number of every dispatch, and what every dispatch cost.
    expect(view.dispatchTable.map((row) => row.seq)).toEqual([1, 2]);
    expect(view.dispatchTable.map((row) => row.budgetCost)).toEqual([1, 1]);

    // The number of every moment of the timeline.
    expect(view.timeline.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);

    // The number of the entries of every block.
    expect(view.blocks.map((block) => block.count)).toEqual([1, 1, 7, 2, 1, 1, 1, 3]);
  });

  it("shows the counts of the budget of the snapshot", () => {
    const raw = snapshotOf();
    const view = buildPanelView(boardOf(raw), rawTextOf(raw));
    expect(view.header.budget.total).toBe(8);
    expect(view.header.budget.reserved).toBe(1);
    expect(view.header.budget.consumed).toBe(3);
  });

  it("shows no time that the snapshot does not carry", () => {
    const raw = snapshotOf();
    const snapshotText = JSON.stringify(raw);
    const view = buildPanelView(boardOf(raw), rawTextOf(raw));
    for (const entry of view.timeline) {
      expect(snapshotText).toContain(entry.moment);
    }
    expect(snapshotText).toContain(view.header.span.from);
    expect(snapshotText).toContain(view.header.span.to);
    expect(snapshotText).toContain(view.header.writtenAt);
  });

  it("shows no percentage and no count that the snapshot does not have", () => {
    const raw = snapshotOf();
    const text = rawTextOf(raw);
    const view = buildPanelView(boardOf(raw), text);

    // The panel shows the three counts of the budget and nothing else:
    // no percentage, no sum, no average.
    expect(view.header.budget.text).toBe("总量 8 / 预留 1 / 已用 3");
    expect(view.header.budget.text).not.toContain("%");
    expect(text).not.toContain("%");
    for (const shown of shownTexts(view)) {
      expect(shown).not.toContain("0.375");
      expect(shown).not.toContain("%");
    }
  });
});

/**
 * The panel and the snapshot of a real run.
 *
 * The defect of run-09 was here in two ways: the panel refused the
 * snapshot of its own host, and its timeline held the 1193 heart beats of
 * the host. These tests use the shape of the snapshot a real run wrote.
 */
describe("the panel and the snapshot of a real run", () => {
  const raw = realSnapshotOf();
  const view = buildPanelView(boardOf(raw), rawTextOf(raw));

  it("has the eight blocks and their counts", () => {
    expect(view.blocks.map((block) => block.id)).toEqual([
      "header",
      "legend",
      "timeline",
      "dispatches",
      "intents",
      "reports",
      "pauses",
      "sessions",
    ]);
    // The timeline holds the 32 moments of the run and not the 1193 heart
    // beats of the host.
    expect(view.blocks.find((block) => block.id === "timeline")?.count).toBe(32);
    expect(view.blocks.find((block) => block.id === "dispatches")?.count).toBe(5);
    expect(view.blocks.find((block) => block.id === "intents")?.count).toBe(3);
    expect(view.blocks.find((block) => block.id === "reports")?.count).toBe(2);
    expect(view.blocks.find((block) => block.id === "pauses")?.count).toBe(0);
    expect(view.blocks.find((block) => block.id === "sessions")?.count).toBe(3);
  });

  it("keeps the heart beats of the host in the snapshot", () => {
    // The filter is in the view and not in the writer: the snapshot is
    // the record of what happened.
    const board = boardOf(raw);
    expect(board.events).toHaveLength(REAL_EVENT_COUNT);
    expect(board.events.filter((event) => event.kind === "dispatch.waiting")).toHaveLength(
      REAL_WAITING_COUNT,
    );
    expect(PANEL_TIMELINE_HIDDEN_KINDS).toContain("dispatch.waiting");
  });

  it("shows the 32 moments of the run and not the heart beats of the host", () => {
    expect(view.timeline).toHaveLength(32);
    expect(view.timeline.length).toBe(REAL_EVENT_COUNT - REAL_WAITING_COUNT);
  });

  it("shows no label that is the machine kind of an event", () => {
    for (const entry of view.timeline) {
      expect(entry.label).not.toBe("dispatch.waiting");
      // The kind of the event is the fact of the run and it stays in the
      // entry; the label is a text for a human.
      expect(entry.label).not.toBe(entry.kind);
    }
  });

  it("gives a kind it knows no wording for a neutral wording", () => {
    const other = snapshotOf();
    const events = other["events"] as Record<string, unknown>[];
    events[0]!["kind"] = "dispatch.something.new";
    const entries = timelineView(boardOf(other));
    expect(entries[0]?.label).toBe(PANEL_TIMELINE_UNKNOWN_LABEL);
    expect(entries[0]?.label).not.toBe("dispatch.something.new");
    expect(entries[0]?.kind).toBe("dispatch.something.new");
  });

  it("shows no role for the work order that closes the run", () => {
    const closing = view.intents[2];
    expect(closing?.decision).toBe("summarize");
    // The panel shows the absence of a role and it makes no role up.
    expect(closing?.targetRole).toBe(PANEL_NO_TARGET_ROLE_LABEL);
    expect(closing?.targetRole).not.toBe("builder");
    expect(closing?.targetRole).not.toBe("guardian");
    expect(closing?.targetRole).not.toBe("orchestrator");
  });

  it("shows the roles the snapshot names for the other work orders", () => {
    expect(view.intents[0]?.targetRole).toBe("利奥 Leo");
    expect(view.intents[1]?.targetRole).toBe("克莱尔 Claire");
    // The card of the work order shows the full name (D-24).
    expect(view.intents[0]?.targetRoleFull).toBe("利奥 Leo（构建者 Builder）");
    expect(view.intents[1]?.targetRoleFull).toBe("克莱尔 Claire（监督者 Guardian）");
  });

  it("says that every role of the team is idle when every dispatch is closed", () => {
    // The pill follows the dispatches of the snapshot and not the
    // busy/idle of the runtime.
    for (const session of view.sessions) {
      expect(session.busy).toBe(false);
      expect(session.status.text).toBe("空闲");
      expect(session.rule).toBe(PANEL_SESSION_PILL_RULE);
    }
  });

  it("shows no number that the snapshot of a real run does not carry", () => {
    const snapshotText = JSON.stringify(raw);
    for (const text of shownTexts(view)) {
      for (const number of numbersOf(text)) {
        expect(snapshotText).toContain(number);
      }
    }
  });

  it("shows the budget of the snapshot with its unit", () => {
    expect(view.header.budget.total).toBe(20);
    expect(view.header.budget.reserved).toBe(0);
    expect(view.header.budget.consumed).toBe(5);
    expect(view.header.budget.headText).toBe("预算 5/20 次派发 · 用时 5400s");
    expect(view.header.status.raw).toBe("completed");
  });
});

/**
 * The faces of the three roles.
 *
 * The picture of a role has to be **inside** the bundle of the plugin: the
 * window may not read the disk and it may not name an outside URL. The
 * proof is the shape of what the module hands to the view: a base64 data
 * URL and nothing else.
 */
describe("the faces of the three roles", () => {
  it("gives every role of the team a picture of its own", () => {
    expect(Object.keys(TEAM_AVATAR_DATA_URLS).sort()).toEqual([
      "builder",
      "guardian",
      "orchestrator",
    ]);
    const pictures = Object.values(TEAM_AVATAR_DATA_URLS);
    // Three different faces: no role shows the picture of another role.
    expect(new Set(pictures).size).toBe(3);
  });

  it("hands the picture as a base64 data URL and never as a path or a link", () => {
    for (const [role, picture] of Object.entries(TEAM_AVATAR_DATA_URLS)) {
      expect(picture.startsWith(TEAM_AVATAR_DATA_URL_PREFIX)).toBe(true);
      expect(picture).toContain("data:image/png;base64,");
      // No file of the disk and no place on the network.
      expect(picture).not.toContain("http://");
      expect(picture).not.toContain("https://");
      expect(picture).not.toContain("node:");
      expect(picture).not.toContain("assets/");
      expect(picture.length).toBeGreaterThan(1000);
      expect(teamAvatarOf(role)).toBe(picture);
    }
  });

  it("gives no picture to a role that has none", () => {
    expect(teamAvatarOf("nobody")).toBeNull();
    expect(teamAvatarOf("")).toBeNull();
  });

  it("draws the picture on the card of the role", () => {
    // The card of a role takes its picture from the module of the faces and
    // not from the disk: the view of the panel draws it as an image whose
    // source is the data URL.
    const source = readFileSync(join(here, "..", "src", "panel.tsx"), "utf8");
    expect(source).toContain("team-avatars");
    expect(source).toContain("teamAvatarOf");
    expect(source).toContain("<img");
  });
});

/**
 * The panel and the **frozen** snapshot of a real run.
 *
 * The fixture is the redacted copy of the snapshot that run-11 really
 * wrote. It carries a work order with `decision` `pause` and **no** target
 * role at all: the defect R-FIX-32 was that the reader refused the whole
 * snapshot because of it.
 *
 * The fixture is read **here only**: the product never reads it, and the
 * tests of this file assert invariants and not the counts of that one run.
 */
describe("the panel and the frozen snapshot of run-11", () => {
  const raw = JSON.parse(
    readFileSync(join(here, "fixtures", "run-11-progress.redacted.json"), "utf8"),
  ) as Record<string, unknown>;

  /** A copy of the fixture that a test may change. */
  function copyOf(): Record<string, unknown> {
    return JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  }

  it("reads the snapshot of the run even though a work order names no role", () => {
    const parsed = parseProgressSnapshot(raw);
    // Before the fix this snapshot was refused as a whole.
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const pausing = parsed.value.intents.find((intent) => intent.decision === "pause");
    expect(pausing).toBeDefined();
    // The absence of a role is kept as the absence of a role.
    expect(pausing?.targetRole).toBe("");
  });

  it("draws the three cards with their names and their system identifiers", () => {
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value as ProgressSnapshot);
    const view = buildPanelView(board, renderProgressBoard(board));

    expect(view.sessions.map((session) => session.title)).toEqual([
      "摩根 Morgan（编排者 Orchestrator）",
      "利奥 Leo（构建者 Builder）",
      "克莱尔 Claire（监督者 Guardian）",
    ]);
    expect(view.sessions.map((session) => session.role)).toEqual([
      "orchestrator",
      "builder",
      "guardian",
    ]);
  });

  it("shows no role for the work order that names none", () => {
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value as ProgressSnapshot);
    const view = buildPanelView(board, renderProgressBoard(board));

    const pausing = view.intents.find((intent) => intent.decision === "pause");
    expect(pausing?.targetRole).toBe(PANEL_NO_TARGET_ROLE_LABEL);
    expect(pausing?.targetRole).not.toBe("builder");
    expect(pausing?.targetRole).not.toBe("guardian");
    expect(pausing?.targetRole).not.toBe("orchestrator");
  });

  it("still refuses a work order that dispatches and names no role", () => {
    const broken = copyOf();
    const intents = broken["intents"] as Record<string, unknown>[];
    intents[0]!["decision"] = "dispatch";
    delete intents[0]!["target_role"];

    const parsed = parseProgressSnapshot(broken);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    // The wording of the refusal is the wording of the contract, word for
    // word.
    expect(parsed.problems.join("; ")).toContain(
      "the intent 0 of the progress snapshot names no target role",
    );
  });

  it("still refuses a work order whose target role is not a text", () => {
    const broken = copyOf();
    const intents = broken["intents"] as Record<string, unknown>[];
    intents[0]!["target_role"] = 42;

    const parsed = parseProgressSnapshot(broken);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problems.join("; ")).toContain(
      "the intent 0 of the progress snapshot carries a target role that is not a text",
    );
  });

  it("shows no number that the frozen snapshot does not carry", () => {
    const parsed = parseProgressSnapshot(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const board = buildProgressBoard(parsed.value as ProgressSnapshot);
    const view = buildPanelView(board, renderProgressBoard(board));

    // The face of a role is **not** part of the view model: the data URL
    // stays out of it, so the rule that the panel shows no number that the
    // snapshot does not carry still holds for the whole view.
    const snapshotText = JSON.stringify(raw);
    for (const text of shownTexts(view)) {
      for (const number of numbersOf(text)) {
        expect(snapshotText).toContain(number);
      }
    }
  });
});

/**
 * The bundle of the plugin and the boundary of the window.
 *
 * The plugin is packed into **one** file (`dist/gui-experimental.cjs`) and
 * the window may neither read the disk nor name an outside URL. The face
 * of a role therefore has to be **inside** that file: the check below
 * counts the data URLs of the pictures in the bytes of the bundle.
 *
 * The check of the boundary itself lives in `boundary.test.ts`. It is
 * **mirrored** here for the three files of the window, because the test
 * of the boundary is not part of the commands of this round and the
 * mirror gives an executed proof instead of a promise.
 */
describe("the bundle of the plugin and the boundary of the window", () => {
  const WINDOW_SOURCES = ["../src/gui.tsx", "../src/panel.tsx", "../src/panel-controller.ts"];
  const bundlePath = join(here, "..", "dist", "gui-experimental.cjs");

  it("reads no file of the disk on the side of the window", () => {
    for (const relative of WINDOW_SOURCES) {
      const text = readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
      expect(text).not.toContain("node:fs");
      expect(text).not.toContain("node:path");
      expect(text).not.toContain("core-access");
      expect(text).not.toContain("node-fs");
    }
  });

  it("reads no file of the disk in the module of the faces either", () => {
    const text = readFileSync(
      fileURLToPath(new URL("../src/team-avatars.ts", import.meta.url)),
      "utf8",
    );
    expect(text).not.toContain("node:fs");
    expect(text).not.toContain("node:path");
    expect(text).not.toContain("core-access");
    expect(text).not.toContain("node-fs");
  });

  it.skipIf(!existsSync(bundlePath))(
    "carries the three faces of the roles inside the bundle",
    () => {
      const bundle = readFileSync(bundlePath, "utf8");
      const parts = bundle.split("data:image/png;base64,");
      // The first part is the text before the first picture; the three
      // parts after it are the three pictures.
      expect(parts.length - 1).toBe(3);
      const pictures = parts.slice(1);
      // Three different faces: the bundle carries the picture of every role
      // and not the picture of one role three times.
      expect(new Set(pictures).size).toBe(3);
      for (const picture of pictures) {
        expect(picture.length).toBeGreaterThan(1000);
      }
      // The picture is in the bundle: the bundle names no file of the disk
      // of the assets and no place on the network for it.
      expect(bundle).not.toContain("assets/team-avatars");
      expect(bundle).not.toContain("panel/morgan.png");
      expect(bundle).not.toContain("panel/leo.png");
      expect(bundle).not.toContain("panel/claire.png");
    },
  );
});
