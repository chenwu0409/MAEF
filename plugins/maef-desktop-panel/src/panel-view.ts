/**
 * The view model of the panel of the work loop.
 *
 * The window shows a board of cards, not a wall of text. This module turns
 * the **one** board of `@maef/gui` (`ProgressBoard`) into the model that the
 * view draws: the head of the run, the legend, the timeline, the table of
 * the dispatches, the work orders, the receipts, the pauses and the three
 * role cards.
 *
 * The module is **pure**: it touches no Solid, no DOM and no file. The
 * panel therefore cannot grow a second meaning of its own here: every
 * number it hands to the view comes from the board, and the board comes
 * from the snapshot the host wrote.
 *
 * Two rules hold everywhere in it:
 *
 * - the state of the snapshot is shown **as it is**: the raw string is kept
 *   and only the tone of the pill is decided by this module;
 * - no time is invented: the timeline shows the moments the snapshot carries
 *   and the sequence and the role of a dispatch, never a moment of its own.
 *
 * - the snapshot is the record of what happened and the view is the picture
 *   of it: the events of the kinds in `PANEL_TIMELINE_HIDDEN_KINDS` are in
 *   the snapshot and are not in the timeline, exactly as the web panel
 *   leaves them out of its own query. Nothing is dropped on the way in.
 *
 * Five things of the web panel are **not** in the panel today, on purpose,
 * and they may not be copied back without a change of the contract: four of
 * them are refused for good, and the fifth one (D-20) is ready and waits
 * for the host to write it into the snapshot.
 *
 * - the **实例存活（端口）** (whether the instance of a round still holds
 *   its port): the path of the instance is not below the root of the
 *   project, and asking the runtime whether it is alive would turn a
 *   panel that reads files into a panel that depends on a living process.
 *   It could be copied when the host writes the port and the answer into
 *   the snapshot of the round.
 * - the **占盘** (the size of the directories of the tool): it is a fact
 *   about the observation tool itself and not about the project. It could
 *   be copied when the host writes the two sizes into the snapshot.
 * - the **会话实时活动流** (the live activity of a session): it would ask
 *   the runtime on every write of the snapshot, and the panel reads a file
 *   and nothing else. It could be copied when the host writes the last
 *   few lines of every session into the snapshot — at the price of
 *   copying the answers of the roles into the project.
 * - the **busy/idle of the runtime** (the pill of the web panel): the
 *   snapshot has no such field, and the pill of the panel is derived from
 *   the dispatches of the snapshot, which is the same rule the CLI uses.
 *   It could be copied when the host writes the two moments of the
 *   runtime into the snapshot.
 * - the **消息数与最近更新** of a session (the count of the messages and
 *   the moment of the last update, D-20): the snapshot of the run carries
 *   no such field **today** — the host of the run writes the snapshot, and
 *   the host of the run is not in the writing surface of this round. The
 *   panel is ready for them all the same: the two facts are read out of
 *   the snapshot when they are there, and the card writes "unknown" while
 *   they are not. It comes back as soon as the host writes `messageCount`
 *   and `updatedAt` into the snapshot of the run.
 *
 * The **SQLite 直读** of the ledger of the work loop is not on that list
 * because it was never a candidate: it would give the plugin a native
 * dependency and it would break the "the plugin reads the files of the
 * project and nothing else" rule. The host writes the snapshot of every
 * round instead, and the panel reads that.
 */

import type { ProgressBoard, ProgressEvent } from "../../../packages/maef-gui/src/progress-view";

/** The tone of a pill; the five tones of the panel. */
export type PanelTone = "completed" | "active" | "paused" | "failed" | "idle";

/** The colors of a pill. */
export interface PanelToneColors {
  readonly background: string;
  readonly color: string;
}

/**
 * The colors of the five tones.
 *
 * They are the colors the owner fixed: the tone of the run decides the
 * color of its pill, and the color never decides the state.
 */
export const PANEL_TONE_COLORS: Record<PanelTone, PanelToneColors> = {
  completed: { background: "#1f5c3a", color: "#b9f0d2" },
  active: { background: "#1d4a72", color: "#bfe0ff" },
  paused: { background: "#6b4a12", color: "#ffe0a3" },
  failed: { background: "#6d2020", color: "#ffbcbc" },
  idle: { background: "#333a43", color: "#c8d2dc" },
};

/** The colors of the dots of the timeline. */
export const PANEL_TIMELINE_DOTS = {
  send: "#4a90d9",
  intent: "#b58fd8",
  report: "#7fd39a",
  done: "#6f7d8a",
  ok: "#7fd39a",
  bad: "#ef8b8b",
  plain: "#3b4753",
} as const;

/** The state of the run, as the panel shows it. */
export interface PanelStatusView {
  /** The state of the snapshot, **unchanged**. */
  readonly raw: string;
  /** The tone of the pill that shows the state. */
  readonly tone: PanelTone;
  /** The colors of the pill of that tone. */
  readonly colors: PanelToneColors;
}

/** The use of the budget, as the panel shows it. */
export interface PanelBudgetView {
  readonly total: number;
  readonly reserved: number;
  readonly consumed: number;
  /**
   * How much of the budget is used, as a fraction of the total.
   *
   * It is null when the snapshot names no total at all. It is a **fraction**
   * and not a percentage on purpose: the width of the bar is a length, and
   * no number that the snapshot does not carry is written on the panel.
   */
  readonly usedFraction: number | null;
  /** The same three numbers as the CLI writes them. */
  readonly text: string;
  /** The two numbers the head of the panel shows, with their unit. */
  readonly headText: string;
  /**
   * How long the run had been running when the snapshot was written.
   *
   * It is a difference of two moments of the snapshot and never a moment
   * of the panel's own: the panel has no clock of its own, so this number
   * does not move by itself. It is null when the snapshot names no moment
   * that can be read.
   */
  readonly elapsedSeconds: number | null;
  /** How long the run was allowed to run; the same rule as above. */
  readonly totalSeconds: number | null;
}

/**
 * The moments the snapshot carries about the run.
 *
 * The three of them are the moments of the snapshot. The panel subtracts
 * them from each other and never asks the wall clock what time it is.
 */
export interface PanelRunTimes {
  readonly startedAt: string;
  readonly deadlineAt: string;
  readonly writtenAt: string;
}

/**
 * The length of a run, as the snapshot carries it.
 *
 * The length is the difference of two moments of the snapshot. A moment
 * that cannot be read gives no length at all: the panel shows `--` and
 * never guesses a number.
 */
export interface PanelElapsedView {
  readonly elapsedSeconds: number | null;
  readonly totalSeconds: number | null;
}

/**
 * The length of a run, as the snapshot carries it.
 *
 * The elapsed time is `written_at - started_at`: the moment the snapshot
 * was written and the moment the run began. It is **not** a running
 * clock: it does not move by itself, exactly like every other number of
 * the panel.
 */
export function elapsedView(
  startedAt: string,
  deadlineAt: string,
  writtenAt: string,
): PanelElapsedView {
  const started = Date.parse(startedAt);
  const deadline = Date.parse(deadlineAt);
  const written = Date.parse(writtenAt);
  const elapsedSeconds =
    Number.isFinite(started) && Number.isFinite(written)
      ? Math.max(0, Math.round((written - started) / 1000))
      : null;
  const totalSeconds =
    Number.isFinite(started) && Number.isFinite(deadline)
      ? Math.round((deadline - started) / 1000)
      : null;
  return { elapsedSeconds, totalSeconds };
}

/** The head of the panel: the state, the budget, the span and the write. */
export interface PanelHeaderView {
  readonly status: PanelStatusView;
  readonly budget: PanelBudgetView;
  readonly runId: string;
  readonly taskRef: string;
  readonly projectRef: string;
  /**
   * The span of the run, as the snapshot carries it.
   *
   * The two moments are the moments of the snapshot; the panel does not
   * compute a length of its own, because the snapshot carries no length.
   */
  readonly span: { readonly from: string; readonly to: string; readonly text: string };
  /** The moment the host wrote the snapshot. */
  readonly writtenAt: string;
  /** Whether the snapshot still describes the run as it is now. */
  readonly freshness: { readonly kind: string; readonly note: string };
}

/** The legend of the panel: how the table is to be read. */
export interface PanelLegendView {
  readonly title: string;
  /** The lines of the legend, word for word as the owner wrote them. */
  readonly lines: readonly string[];
}

/** One moment of the timeline, as the panel shows it. */
export interface PanelTimelineEntry {
  /** The sequence of the event in the run. */
  readonly seq: number;
  /** The kind of the event, as the host wrote it. */
  readonly kind: string;
  /** The wording of the moment; the wording of the web panel. */
  readonly label: string;
  /** The moment of the event itself; never a moment of the panel's own. */
  readonly moment: string;
  /**
   * The moment of the event in the local time zone.
   *
   * The web panel shows the local `HH:MM:SS` and keeps the raw moment
   * out of the sight of the reader; the panel shows the same and keeps
   * the raw moment in the tooltip of the entry.
   */
  readonly momentText: string;
  /**
   * The short note of the moment; null when the event carries none.
   *
   * The note is the fact of the event itself (the key of the message, the
   * decision, the outcome), never a word the panel makes up.
   */
  readonly detail: string | null;
  /** The role the moment is about; null when the snapshot does not name one. */
  readonly role: string | null;
  /** The color of the dot of the moment. */
  readonly dot: string;
}

/** One row of the table of the dispatches, as the panel shows it. */
export interface PanelDispatchRow {
  readonly seq: number;
  /** The role the dispatch was sent to, with the name of the panel. */
  readonly targetRole: string;
  /** The role the dispatch came from, with the name of the panel. */
  readonly source: string;
  /** The identifier of the role the dispatch was sent to; for the ledger. */
  readonly targetRoleRaw: string;
  /** The identifier of the role the dispatch came from; for the ledger. */
  readonly sourceRaw: string;
  /** The state of the dispatch, as the snapshot writes it. */
  readonly status: string;
  /** What the dispatch answered with: an intent, a report or nothing. */
  readonly answered: "intent" | "report" | "-";
  /** What the dispatch cost of the budget; null when the snapshot is silent. */
  readonly budgetCost: number | null;
  /** The moment of the dispatch; empty when the snapshot carries none. */
  readonly createdAt: string;
}

/** One work order of a role, as the panel shows it. */
export interface PanelIntentView {
  readonly decision: string;
  /** The role the work order goes to, with the short name of the panel. */
  readonly targetRole: string;
  /** The same role with the full name of the panel; for the card title. */
  readonly targetRoleFull: string;
  readonly reason: string;
  readonly instruction: string;
  readonly knownState: string;
  readonly nextSteps: readonly string[];
  readonly unknownEffects: readonly string[];
}

/** One receipt of a role, as the panel shows it. */
export interface PanelReportView {
  /** The role the receipt comes from, with the short name of the panel. */
  readonly role: string;
  /** The same role with the full name of the panel; for the card title. */
  readonly roleFull: string;
  readonly outcome: string;
  readonly reportId: string;
  readonly summary: string;
  readonly artifacts: readonly string[];
  readonly findings: readonly string[];
}

/** One pause of the run, as the panel shows it. */
export interface PanelPauseView {
  readonly reason: string;
  readonly knownState: string;
  readonly nextSteps: readonly string[];
  readonly unknownEffects: readonly string[];
  readonly evidence: readonly string[];
  readonly createdAt: string;
}

/** One role card of the panel, as the panel shows it. */
export interface PanelSessionView {
  /** The role of the session, as the system names it. */
  readonly role: string;
  /**
   * The name of the role, with the post it holds.
   *
   * The card shows the name of the person and the post of the web panel
   * in one line, and the identifier of the system on the line below.
   */
  readonly title: string;
  /** The short name of the role; for the narrow places of the panel. */
  readonly shortTitle: string;
  /** The id of the session; empty when the snapshot names none. */
  readonly sessionId: string;
  /** The model of the session; empty when the snapshot names none. */
  readonly model: string;
  /**
   * How many messages the session holds; null when the snapshot is silent.
   *
   * The count is an **optional** fact of the snapshot (D-20): a host that
   * cannot count the messages of a session does not write the key, and the
   * panel says that the count is unknown instead of showing a zero that
   * nobody wrote.
   */
  readonly messageCount: number | null;
  /**
   * The moment the session was updated the last time; null when the
   * snapshot is silent about it (the same optional fact as the count).
   */
  readonly updatedAt: string | null;
  /**
   * The line of the model, the count of the messages and the moment of the
   * last update, as the web panel writes it.
   *
   * A fact that the snapshot does not carry is written as "unknown" and
   * never as a number or a moment of the panel's own.
   */
  readonly statsText: string;
  /** Whether the role has a dispatch that is not closed yet. */
  readonly busy: boolean;
  /** The pill of the card. */
  readonly status: {
    readonly text: string;
    readonly tone: PanelTone;
    readonly colors: PanelToneColors;
  };
  /** The rule the pill follows; the card says it out loud. */
  readonly rule: string;
}

/** One round of the project, as the picker of the panel shows it. */
export interface PanelRoundView {
  /** The id of the round; the name of the file of its snapshot. */
  readonly runId: string;
  /** The word the picker shows. */
  readonly label: string;
  /** The state the round ended in; empty when nobody wrote it. */
  readonly state: string;
  /** The moment the snapshot of the round was written. */
  readonly writtenAt: string;
  /** The moment the round itself changed last. */
  readonly updatedAt: string;
  /** Whether this round is the one on the screen. */
  readonly selected: boolean;
}

/** One block of the panel, as the panel shows it. */
export interface PanelBlockView {
  readonly id: string;
  readonly title: string;
  /** How many entries the block carries. */
  readonly count: number;
}

/** One fold of the panel. */
export interface PanelSectionView<T> {
  readonly id: string;
  readonly title: string;
  /** How many entries the fold carries. */
  readonly count: number;
  /** Every fold of the panel starts closed. */
  readonly defaultCollapsed: true;
  readonly items: readonly T[];
}

/** The whole board of the panel. */
export interface PanelBoardView {
  readonly runId: string;
  readonly taskRef: string;
  readonly projectRef: string;
  /** The state of the run, as the snapshot writes it. */
  readonly status: PanelStatusView;
  /** The head of the panel: the state, the budget, the span, the write. */
  readonly header: PanelHeaderView;
  /** The legend of the panel. */
  readonly legend: PanelLegendView;
  /** The timeline of the events of the run. */
  readonly timeline: readonly PanelTimelineEntry[];
  /** The table of the dispatches of the run. */
  readonly dispatchTable: readonly PanelDispatchRow[];
  /** The work orders the roles handed back. */
  readonly intents: readonly PanelIntentView[];
  /** The receipts the roles handed back. */
  readonly reports: readonly PanelReportView[];
  /** The pauses of the run. */
  readonly pauses: readonly PanelPauseView[];
  /** The three role cards. */
  readonly sessions: readonly PanelSessionView[];
  /** The rounds of the project, newest first. */
  readonly rounds: readonly PanelRoundView[];
  /** The round that runs now; null when nobody names one. */
  readonly currentRoundId: string | null;
  /** The round a human picked; null when the current round is shown. */
  readonly selectedRoundId: string | null;
  /** The eight blocks of the panel, in the order of the panel. */
  readonly blocks: readonly PanelBlockView[];
  /** The raw text of the CLI, at the bottom of the panel. */
  readonly rawTextSection: PanelSectionView<string>;
  readonly blockedReason: string | null;
}

/**
 * The board the panel draws.
 *
 * The shape is the shape of `ProgressBoard` of `@maef/gui`, and the panel
 * never has a board of its own. The board that arrives over the Ipc has
 * the very same shape: the contract of the plugin checks it against the
 * read model at compile time.
 */
export type PanelBoard = ProgressBoard;

/**
 * The three roles of the team and the names the owner gave to them.
 *
 * The panel shows **both** names of every role: the name of the person
 * (摩根 Morgan, 利奥 Leo, 克莱尔 Claire — the owner asked for these) and
 * the post the role holds (编排者 Orchestrator, 构建者 Builder, 监督者
 * Guardian — the words of the web panel). The two are never mixed up:
 * the narrow places of the panel use the short name, the titles use the
 * full one, and the identifier of the system stays the identifier.
 */
export const PANEL_ROLE_NAMES: readonly {
  readonly role: string;
  /** The short name: the name of the person. */
  readonly title: string;
  /** The full name: the name of the person and the post she holds. */
  readonly fullName: string;
  /** The name of the person in the English spelling. */
  readonly titleEn: string;
}[] = [
  {
    role: "orchestrator",
    title: "摩根 Morgan",
    fullName: "摩根 Morgan（编排者 Orchestrator）",
    titleEn: "Morgan",
  },
  {
    role: "builder",
    title: "利奥 Leo",
    fullName: "利奥 Leo（构建者 Builder）",
    titleEn: "Leo",
  },
  {
    role: "guardian",
    title: "克莱尔 Claire",
    fullName: "克莱尔 Claire（监督者 Guardian）",
    titleEn: "Claire",
  },
];

/**
 * The full name of a role.
 *
 * A role that the table does not know keeps the identifier it has in the
 * snapshot: the panel never guesses the name of a role it does not know.
 */
export function displayNameOf(role: string): string {
  const entry = PANEL_ROLE_NAMES.find((candidate) => candidate.role === role);
  return entry ? entry.fullName : role;
}

/**
 * The short name of a role.
 *
 * It is the name of the person, without the post: the tables and the
 * timeline are narrow, and the post is on the card of the role.
 */
export function shortNameOf(role: string): string {
  const entry = PANEL_ROLE_NAMES.find((candidate) => candidate.role === role);
  return entry ? entry.title : role;
}

/**
 * The rule of the pill of a role card.
 *
 * The pill is **not** the busy/idle of the runtime: it is derived from the
 * dispatches of the snapshot. A role with a dispatch that is not closed yet
 * is 派发中; every other role is 空闲.
 */
export const PANEL_SESSION_PILL_RULE =
  "口径：有未结派发＝派发中，否则＝空闲。这个 pill 由快照里的派发状态推出来，不是运行时的 busy/idle。";

/**
 * The states of a dispatch that are not closed yet.
 *
 * A dispatch that is closed is "completed", "failed" or "rejected"; every
 * other state is a dispatch that may still be running.
 */
const OPEN_DISPATCH_STATUSES = new Set(["prepared", "claimed", "sent", "acknowledged", "unknown"]);

/**
 * The legend of the panel.
 *
 * The text is the text of the web panel, word for word. The first line
 * speaks of the choice of the run: the panel has that choice now, and it
 * chooses between the rounds of **this** project — the snapshots the host
 * wrote below the root of the project, not the ledgers of the tool.
 */
export const PANEL_LEGEND_LINES: readonly string[] = [
  "· 下拉框＝这个项目的每一轮工作循环运行。每轮都有自己的一份进度快照，跑完就停，不会占着内存或进程，只会留下磁盘上的记录。",
  "· 状态：active＝还在跑；completed＝三角色闭环走完；paused＝宿主按契约暂停（例如某角色的回执不合规）。",
  "· 派发＝宿主和角色之间的一次问答，不是人数。同一个角色会被多次派发：摩根 Morgan（编排者）先派工单，收完构建者的回执再派下一单，收完监督者的回执再收口，所以\"摩根\"会出现 3 次。",
  "· intent＝摩根 Morgan（编排者）交回的派工单（下一步派给谁、为什么、已核实的事实）。report＝构建者/监督者交回的回执（做了什么、结论、有没有缺陷）。一去一回就是一轮。",
];

/**
 * The tone of the pill of a state.
 *
 * The five tones of the panel are the five meanings of the run. A snapshot
 * that names another word is mapped by what the word means, and the word
 * itself is shown unchanged next to the pill.
 */
export function statusTone(state: string): PanelTone {
  const raw = state.trim().toLowerCase();
  if (raw === "completed") return "completed";
  if (raw === "failed") return "failed";
  if (raw.includes("paus")) return "paused";
  if (raw.includes("fail") || raw.includes("error")) return "failed";
  if (raw.includes("active") || raw.includes("running")) return "active";
  if (raw.includes("progress") || raw.includes("dispatch")) return "active";
  if (raw.includes("pend") || raw.includes("wait")) return "paused";
  return "idle";
}

/**
 * The moment of the day, in the local time zone.
 *
 * The web panel shows the local `HH:MM:SS` of a moment and keeps the raw
 * moment out of the sight of the reader. The panel shows the same and
 * keeps the raw moment in the tooltip of the entry.
 *
 * A moment that cannot be read shows `--:--:--`: the panel never writes a
 * moment of its own.
 */
export function formatMomentOf(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "--:--:--";
  return formatMomentOfMs(ms);
}

/**
 * The moment of the day, in the local time zone, of a number of
 * milliseconds.
 */
export function formatMomentOfMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "--:--:--";
  const moment = new Date(ms);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(moment.getHours())}:${pad(moment.getMinutes())}:${pad(moment.getSeconds())}`;
}

/** The use of the budget of a board. */
export function budgetView(
  budget: PanelBoard["budget"],
  times?: PanelRunTimes,
): PanelBudgetView {
  const total = budget.total;
  const reserved = budget.reserved;
  const consumed = budget.consumed;
  const elapsed =
    times === undefined
      ? { elapsedSeconds: null, totalSeconds: null }
      : elapsedView(times.startedAt, times.deadlineAt, times.writtenAt);
  const elapsedText = elapsed.elapsedSeconds === null ? "--" : `${elapsed.elapsedSeconds}s`;
  return {
    total,
    reserved,
    consumed,
    usedFraction: total > 0 ? Math.min(1, Math.max(0, consumed / total)) : null,
    text: `总量 ${total} / 预留 ${reserved} / 已用 ${consumed}`,
    // The unit of the budget is the dispatch: the budget of a run is a
    // number of dispatches and not a number of anything else. The time is
    // the time of the snapshot and not a clock of the panel.
    headText: `预算 ${consumed}/${total} 次派发 · 用时 ${elapsedText}`,
    elapsedSeconds: elapsed.elapsedSeconds,
    totalSeconds: elapsed.totalSeconds,
  };
}

/**
 * The detail of an event, as the host wrote it.
 *
 * The detail is the detail of the event of the host. A detail that is not
 * JSON, or that is not an object, gives the panel nothing: the wording of
 * the moment falls back to the kind of the event, and no field of it is
 * guessed.
 */
function detailOf(event: ProgressEvent): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(event.detail);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // The detail of an event may be no JSON at all; the kind of the event
    // is then all the panel may say about it.
  }
  return {};
}

/** A text of the detail of an event. */
function detailText(detail: Record<string, unknown>, key: string): string | null {
  const value = detail[key];
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * The role a dispatch was sent to.
 *
 * The id of the dispatch is in the snapshot, so the role of the dispatch is
 * found in the snapshot and nowhere else.
 */
function roleOfDispatch(board: PanelBoard, dispatchId: string | null): string | null {
  if (dispatchId === null) return null;
  const dispatch = board.dispatches.find((entry) => entry.dispatchId === dispatchId);
  return dispatch ? dispatch.targetRole : null;
}

/**
 * The kinds of the events that the timeline does not show.
 *
 * The heart beat of the host — `dispatch.waiting` — is a fact of the run
 * and it is **in the snapshot**: the snapshot is the record of what
 * happened and the host does not drop it. The web panel filters the very
 * same kind in its own query (`kind <> 'dispatch.waiting'`), and the panel
 * of the product filters it in the **view**, at the same place and for the
 * same reason: a timeline of 1193 heart beats hides the 32 moments that
 * matter.
 *
 * The filter is here and not in the writer of the snapshot: what is
 * written down is what happened.
 */
export const PANEL_TIMELINE_HIDDEN_KINDS: readonly string[] = ["dispatch.waiting"];

/**
 * The wording of an event the panel knows no wording for.
 *
 * It is a neutral wording and **not** the machine kind of the event: the
 * kind is the fact of the run and it stays in the entry itself, but a label
 * is a text for a human and `dispatch.something` is not one.
 */
export const PANEL_TIMELINE_UNKNOWN_LABEL = "一次未识别的运行事件";

/**
 * The short note of a moment.
 *
 * The note is the fact of the event itself, in the words of the web
 * panel: the key of the message that was sent, the decision that was
 * taken, the outcome that came back, the budget the run began with. A
 * detail that carries none of them gives no note at all, and the panel
 * never writes one of its own.
 */
function detailNoteOf(kind: string, detail: Record<string, unknown>): string | null {
  if (kind === "run.started") {
    const budget = detail["budget_total"];
    return typeof budget === "number" ? `预算 ${budget} 次派发` : null;
  }
  if (kind === "dispatch.sent") {
    const key = detailText(detail, "message_key");
    if (key === null) return null;
    // A key that is shorter than twelve characters is shown as it is:
    // the note names the key, it does not cut a word in half.
    return key.length >= 12 ? `消息键 ${key.slice(0, 12)}…` : `消息键 ${key}`;
  }
  if (kind === "intent.accepted") {
    const decision = detailText(detail, "decision");
    return decision === null ? null : `决定 ${decision}`;
  }
  if (kind === "report.accepted") {
    const outcome = detailText(detail, "outcome");
    return outcome === null ? null : `结论 ${outcome}`;
  }
  return null;
}

/**
 * The timeline of a board.
 *
 * The timeline is made of the **events** of the run and of nothing else:
 * every entry carries the moment of its own event, and a moment that the
 * event does not carry is not shown at all.
 *
 * The events of the kinds in `PANEL_TIMELINE_HIDDEN_KINDS` are not shown:
 * they are facts of the run and they are in the snapshot, but they are the
 * heart beat of the host and not a moment of the run that a human reads.
 */
export function timelineView(board: PanelBoard): PanelTimelineEntry[] {
  const entries: PanelTimelineEntry[] = [];
  for (const event of board.events) {
    if (PANEL_TIMELINE_HIDDEN_KINDS.includes(event.kind)) continue;
    const detail = detailOf(event);
    const dispatchId = detailText(detail, "dispatch_id");
    const kind = event.kind;
    let label = PANEL_TIMELINE_UNKNOWN_LABEL;
    let role: string | null = null;
    let dot: string = PANEL_TIMELINE_DOTS.plain;

    if (kind === "run.started") {
      label = "运行开始";
      dot = PANEL_TIMELINE_DOTS.ok;
    } else if (kind === "run.completed") {
      label = "运行完成（工作循环 completed）";
      dot = PANEL_TIMELINE_DOTS.ok;
    } else if (kind === "run.failed") {
      label = "运行失败（工作循环 failed）";
      dot = PANEL_TIMELINE_DOTS.bad;
    } else if (kind === "run.paused") {
      label = "运行被暂停（宿主按契约停下）";
      dot = PANEL_TIMELINE_DOTS.bad;
    } else if (kind === "run.continued") {
      label = "运行被继续（宿主按契约继续）";
      dot = PANEL_TIMELINE_DOTS.ok;
    } else if (kind === "dispatch.sent") {
      // The wording of the web panel belongs to this kind and to no other:
      // the task was sent to the role at the moment of this event.
      role = detailText(detail, "target_role") ?? roleOfDispatch(board, dispatchId);
      if (role !== null) {
        label = `宿主把这一轮任务发给 ${shortNameOf(role)}`;
        dot = PANEL_TIMELINE_DOTS.send;
      }
    } else if (kind === "dispatch.prepared") {
      // The dispatch is written down but it is **not** sent yet. The panel
      // says that it is prepared and does not claim that the task was on
      // its way: the wording of `dispatch.sent` is not reused here, or
      // every dispatch would be shown as sent twice.
      role = detailText(detail, "target_role") ?? roleOfDispatch(board, dispatchId);
      if (role !== null) {
        label = `宿主准备把这一轮任务发给 ${shortNameOf(role)}`;
        dot = PANEL_TIMELINE_DOTS.send;
      }
    } else if (kind === "dispatch.claimed") {
      role = detailText(detail, "target_role") ?? roleOfDispatch(board, dispatchId);
      label = "宿主领取了这一轮任务";
      dot = PANEL_TIMELINE_DOTS.send;
    } else if (kind === "intent.accepted") {
      role = roleOfDispatch(board, dispatchId);
      const decision = detailText(detail, "decision");
      if (role !== null) {
        label =
          decision === "summarize"
            ? `${shortNameOf(role)} 交回 intent：收口总结`
            : `${shortNameOf(role)} 交回 intent（派工单）`;
        dot = PANEL_TIMELINE_DOTS.intent;
      }
    } else if (kind === "report.accepted") {
      role = detailText(detail, "role") ?? roleOfDispatch(board, dispatchId);
      if (role !== null) {
        label = `${shortNameOf(role)} 交回 report（回执）`;
        dot = PANEL_TIMELINE_DOTS.report;
      }
    } else if (kind === "dispatch.updated") {
      role = roleOfDispatch(board, dispatchId);
      const status = detailText(detail, "status");
      if (role !== null && status === "completed") {
        label = `${shortNameOf(role)} 的这一轮回答完毕`;
        dot = PANEL_TIMELINE_DOTS.done;
      } else if (role !== null && status !== null) {
        label = `${shortNameOf(role)} 的这一轮状态变为 ${status}`;
        dot = PANEL_TIMELINE_DOTS.done;
      }
    }

    entries.push({
      seq: event.seq,
      kind,
      label,
      moment: event.createdAt,
      momentText: formatMomentOf(event.createdAt),
      detail: detailNoteOf(kind, detail),
      role,
      dot,
    });
  }
  return entries;
}

/**
 * The table of the dispatches of a board.
 *
 * The table shows what the snapshot says about every dispatch: its number,
 * the role it went to, the role it came from, its state, what it answered
 * with and what it cost of the budget. The moment of a dispatch is not a
 * column: the row carries it in its tooltip, exactly like the web panel,
 * which shows the moments in the timeline and nowhere else.
 */
export function dispatchTableView(board: PanelBoard): PanelDispatchRow[] {
  return board.dispatches.map((dispatch) => ({
    seq: dispatch.seq,
    targetRole: shortNameOf(dispatch.targetRole),
    // The task book of the host is not a role: the web panel shows it
    // under its own name, and the panel does the same.
    source:
      dispatch.source === "contract" ? "任务书（宿主）" : shortNameOf(dispatch.source),
    targetRoleRaw: dispatch.targetRole,
    sourceRaw: dispatch.source,
    status: dispatch.status,
    answered: dispatch.intentRef !== null ? "intent" : dispatch.reportRef !== null ? "report" : "-",
    budgetCost: dispatch.budgetCost,
    createdAt: dispatch.createdAt,
  }));
}

/**
 * The wording of a work order that names no role.
 *
 * A decision that closes the run is for nobody. The card says so in
 * words: it never shows a role that the snapshot does not carry.
 */
export const PANEL_NO_TARGET_ROLE_LABEL = "（没有目标角色）";

/**
 * The work orders of the roles, as the panel shows them.
 */
export function intentViews(board: PanelBoard): PanelIntentView[] {
  return board.intents.map((intent) => ({
    decision: intent.decision,
    targetRole:
      intent.targetRole === "" ? PANEL_NO_TARGET_ROLE_LABEL : shortNameOf(intent.targetRole),
    targetRoleFull:
      intent.targetRole === "" ? PANEL_NO_TARGET_ROLE_LABEL : displayNameOf(intent.targetRole),
    reason: intent.reason,
    instruction: intent.instruction,
    knownState: intent.knownState,
    nextSteps: intent.nextSteps,
    unknownEffects: intent.unknownEffects,
  }));
}

/**
 * The receipts of the roles, as the panel shows them.
 */
export function reportViews(board: PanelBoard): PanelReportView[] {
  return board.reports.map((report) => ({
    role: shortNameOf(report.role),
    roleFull: displayNameOf(report.role),
    outcome: report.outcome,
    reportId: report.reportId,
    summary: report.summary,
    artifacts: report.artifacts,
    findings: report.findings,
  }));
}

/**
 * The pauses of the run, as the panel shows them.
 */
export function pauseViews(board: PanelBoard): PanelPauseView[] {
  return board.pauses.map((pause) => ({
    reason: pause.reason,
    knownState: pause.knownState,
    nextSteps: pause.nextSteps,
    unknownEffects: pause.unknownEffects,
    evidence: pause.evidence,
    createdAt: pause.createdAt,
  }));
}

/**
 * The three role cards of the panel.
 *
 * The pill of a card is derived from the dispatches of the snapshot: a
 * role that has a dispatch which is not closed yet is 派发中, every other
 * role is 空闲. It is **not** the busy/idle of the runtime, and the card
 * says so.
 *
 * The line of the model carries the two optional facts of a session (D-20)
 * as well: the count of the messages and the moment of the last update.
 * The snapshot of the run carries them only when the host writes them, and
 * the card writes "unknown" when it does not — never a zero.
 */
export function sessionViews(board: PanelBoard): PanelSessionView[] {
  return PANEL_ROLE_NAMES.map((entry) => {
    const session = board.sessions.find((candidate) => candidate.role === entry.role);
    const busy = board.dispatches.some(
      (dispatch) => dispatch.targetRole === entry.role && OPEN_DISPATCH_STATUSES.has(dispatch.status),
    );
    const tone: PanelTone = busy ? "active" : "idle";
    const messageCount = session?.messageCount ?? null;
    const updatedAt = session?.updatedAt ?? null;
    return {
      role: entry.role,
      title: entry.fullName,
      shortTitle: entry.title,
      sessionId: session ? session.sessionId : "",
      model: session ? session.model : "",
      messageCount,
      updatedAt,
      statsText: sessionStatsText(session?.model ?? "", messageCount, updatedAt) + (session?.modelVerifiedAt ? ` · 模型核对于 ${session.modelVerifiedAt}` : " · 模型核对时间未知"),
      busy,
      status: {
        text: busy ? "派发中" : "空闲",
        tone,
        colors: PANEL_TONE_COLORS[tone],
      },
      rule: PANEL_SESSION_PILL_RULE,
    };
  });
}

/**
 * The line of the model of a session, as the web panel writes it.
 *
 * The count of the messages and the moment of the last update are optional
 * facts of the snapshot: a host that does not write them leaves the panel
 * with the word "unknown", and the panel never shows a zero and never a
 * moment of its own clock.
 */
export function sessionStatsText(
  model: string,
  messageCount: number | null,
  updatedAt: string | null,
): string {
  const modelText = model === "" ? "（没有模型）" : model;
  const countText =
    messageCount === null ? "（消息数未知）" : `${messageCount} 条消息`;
  const updatedText =
    updatedAt === null || updatedAt === ""
      ? "（最近更新未知）"
      : `最近更新 ${formatMomentOf(updatedAt)}`;
  return `模型：${modelText} · ${countText} · ${updatedText}`;
}

/**
 * Build the view model of the board.
 *
 * `rawText` is the text the CLI renders; the panel shows it at the bottom,
 * unchanged and folded. It is a parameter and not something this module
 * renders, so that the panel shows the very text the main process rendered
 * and never a second rendering of its own.
 *
 * The rounds are the rounds of the project, newest first. They are a
 * parameter with a default, so that a host that does not have them yet
 * still gets a board.
 */
export function buildPanelView(
  board: PanelBoard,
  rawText: string,
  rounds: readonly PanelRoundView[] = [],
  currentRoundId: string | null = null,
  selectedRoundId: string | null = null,
): PanelBoardView {
  const timeline = timelineView(board);
  const dispatchTable = dispatchTableView(board);
  const intents = intentViews(board);
  const reports = reportViews(board);
  const pauses = pauseViews(board);
  const sessions = sessionViews(board);
  const status: PanelStatusView = {
    raw: board.state,
    tone: statusTone(board.state),
    colors: PANEL_TONE_COLORS[statusTone(board.state)],
  };
  return {
    runId: board.runId,
    taskRef: board.taskRef,
    projectRef: board.projectRef,
    status,
    header: {
      status,
      budget: budgetView(board.budget, {
        startedAt: board.startedAt,
        deadlineAt: board.deadlineAt,
        writtenAt: board.writtenAt,
      }),
      runId: board.runId,
      taskRef: board.taskRef,
      projectRef: board.projectRef,
      span: {
        from: board.startedAt,
        to: board.deadlineAt,
        text: `${board.startedAt} → ${board.deadlineAt}`,
      },
      writtenAt: board.writtenAt,
      freshness: { kind: board.freshness.kind, note: board.freshness.note },
    },
    legend: {
      title: "这张表怎么读：",
      lines: PANEL_LEGEND_LINES,
    },
    timeline,
    dispatchTable,
    intents,
    reports,
    pauses,
    sessions,
    rounds: rounds.map((round) => ({
      ...round,
      selected: round.runId === (selectedRoundId ?? currentRoundId),
    })),
    currentRoundId,
    selectedRoundId,
    blocks: [
      { id: "header", title: "运行详情", count: 1 },
      { id: "legend", title: "图例", count: 1 },
      { id: "timeline", title: "时间轴（谁在什么时候把什么交给谁）", count: timeline.length },
      { id: "dispatches", title: "宿主账本：派发（一次问答 = 一行）", count: dispatchTable.length },
      { id: "intents", title: "intent ＝ 编排者的派工单", count: intents.length },
      { id: "reports", title: "report ＝ 角色交回的回执", count: reports.length },
      { id: "pauses", title: "暂停", count: pauses.length },
      { id: "sessions", title: "三个真实会话（谁是谁）", count: sessions.length },
    ],
    rawTextSection: {
      id: "rawText",
      title: "原始文本（与 CLI 逐字相同）",
      count: rawText.length > 0 ? rawText.split("\n").length : 0,
      defaultCollapsed: true,
      items: rawText.length > 0 ? [rawText] : [],
    },
    blockedReason: board.blockedReason,
  };
}
