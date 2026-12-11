import { createMemo, For, onCleanup, onMount, Show } from "solid-js";
import type { PanelState, ProgressPanelState } from "./panel-controller";
import {
  buildPanelView,
  formatMomentOf,
  formatMomentOfMs,
  type PanelBoardView,
  type PanelRoundView,
  type PanelSessionView,
} from "./panel-view";
import { teamAvatarOf } from "./team-avatars";

/**
 * The view of the MAEF team panel.
 *
 * The view shows what the controller holds: the status of the current
 * project, or the reason there is none. It shows no other project, no
 * project list and no credential.
 *
 * The board of the work loop is a second part of the same view. It is
 * drawn as **cards**, not as a wall of text, and it has the eight blocks
 * the board of the web panel has:
 *
 *   1. the head of the run (the state, the budget, the span, the write),
 *   2. the legend (how the table is to be read),
 *   3. the timeline of the events of the run,
 *   4. the table of the dispatches,
 *   5. the work orders (the intents) of the roles,
 *   6. the receipts (the reports) of the roles,
 *   7. the pauses of the run,
 *   8. the three role cards.
 *
 * The raw text of the CLI stays at the bottom, folded by default: it is a
 * property of MAEF and the web panel does not have it, but it may not be
 * lost.
 *
 * Every number the panel shows comes from the one board of `@maef/gui`; the
 * view itself decides nothing.
 *
 * The bar on the top is the bar of the web panel: one row, in Chinese,
 * from the title over the choice of the round and the state of the run to
 * the clock and the note that the panel only reads. Four things of the
 * web panel are **not** in the panel, on purpose: the **占盘** (the size
 * of the directories of the tool), the **实例存活** (whether the instance
 * of a round still holds its port), the **会话实时活动流** (the live
 * activity of a session) and the **busy/idle of the runtime**. A fifth
 * one — the **消息数与最近更新** of a session (D-20) — is ready in the
 * panel and waits for the host of the run to write the two facts into the
 * snapshot; until then the card says that they are unknown. The reason
 * of every one of them is written in `panel-view.ts`.
 */

/** The colors of the panel; the values the owner fixed. */
const COLORS = {
  page: "#0f1216",
  card: "#161b21",
  border: "#232b34",
  title: "#e7edf3",
  text: "#dfe4ea",
  sectionTitle: "#9fb0c0",
  muted: "#8d9bab",
  small: "#8d9bab",
  success: "#7fd39a",
  danger: "#ef8b8b",
  warning: "#e0b062",
  timelineLine: "#262f39",
  timelineMoment: "#7e8b98",
  tableHead: "#8d9bab",
  rowLine: "#212932",
  entryLine: "#2b3540",
} as const;

/** The name of the panel; the web panel writes it in Chinese too. */
const PANEL_TITLE = "MAEF 实时面板";

/**
 * The look of the small buttons of the bar.
 *
 * The buttons of the bar are the same size and the same colour: the bar of
 * the panel is one row, and the two new buttons (the full-screen view and
 * the wider side region) sit beside the refresh of the web panel.
 */
const BAR_BUTTON = {
  background: COLORS.card,
  color: COLORS.text,
  border: "1px solid " + COLORS.border,
  "border-radius": "8px",
  padding: "3px 10px",
  "font-size": "12px",
  cursor: "pointer",
} as const;

/**
 * The separator between the moment and the words of a moment of the timeline.
 *
 * The web panel writes every moment of its timeline as **one line**:
 * `21:03:11 · 宿主把这一轮任务发给 摩根 Morgan （消息键 msg_1234abcd…）`.
 * The point of the line is the `·` (U+00B7) between the moment and the
 * words of the moment; the panel writes the same point and in the same
 * order (D-13, §5.1).
 */
const TIMELINE_SEPARATOR = "·";

/** The pill of the state of the run. */
function Pill(props: { colors: { background: string; color: string }; text: string }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 10px",
        "border-radius": "999px",
        "font-weight": "600",
        "font-size": "12px",
        background: props.colors.background,
        color: props.colors.color,
      }}
    >
      {props.text}
    </span>
  );
}

const FONT = '"Segoe UI", "Microsoft YaHei", system-ui, sans-serif';

export interface TeamPanelProps {
  state: () => PanelState;
  onRefresh: () => void;
  refreshing: boolean;
  /** The state of the progress board; absent when there is none. */
  progress?: () => ProgressPanelState;
  /** Picks one round of the project; absent when the host has none. */
  onSelectRound?: (runId: string) => void;
  /**
   * Opens the full-screen view of the panel; absent when the view that
   * holds this panel cannot open one (the full-screen view itself).
   */
  onFullScreen?: () => void;
  /**
   * Widens the side region of the panel to the width of the window;
   * absent when the view that holds this panel cannot widen it.
   */
  onWiden?: () => void;
}

/**
 * The panel of the team.
 *
 * The bar on the top is one row: the title, the choice of the round, the
 * state of the run, the budget, the clock and the note that the panel
 * only reads. Everything under it is the board of the work loop.
 */
export function TeamPanel(props: TeamPanelProps) {
  const progress = (): ProgressPanelState | undefined => props.progress?.();
  // The view model is built once per board: the bar, the cards, the
  // folds and the counts of them all read the same one.
  const view = createMemo(() => {
    const state = progress();
    if (!state || !state.board) return null;
    return buildPanelView(
      state.board,
      state.text,
      state.rounds.map((round) => ({ ...round })),
      state.currentRunId,
      state.selectedRunId,
    );
  });
  return (
    <div
      style={{
        background: COLORS.page,
        color: COLORS.text,
        "font-family": FONT,
        "font-size": "14px",
        "line-height": "1.65",
        padding: "12px",
        "box-sizing": "border-box",
        "min-height": "0",
        "max-height": "100%",
        overflow: "hidden",
        display: "flex",
        "flex-direction": "column",
      }}
    >
      <PanelBar
        view={view()}
        rounds={progress()?.rounds ?? []}
        currentRunId={progress()?.currentRunId ?? null}
        selectedRunId={progress()?.selectedRunId ?? null}
        refreshedAt={progress()?.refreshedAt ?? null}
        onSelectRound={props.onSelectRound}
        onRefresh={() => props.onRefresh()}
        refreshing={props.refreshing}
        onFullScreen={props.onFullScreen}
        onWiden={props.onWiden}
      />
      <Show when={props.state().detail}>
        <p style={{ margin: "0 0 10px 0", color: COLORS.warning, "white-space": "pre-wrap" }}>
          {props.state().detail}
        </p>
      </Show>
      <Show when={props.state().status === "ready"}>
        <pre
          style={{
            margin: "0 0 12px 0",
            "font-family": "monospace",
            "white-space": "pre-wrap",
            "font-size": "12px",
            color: COLORS.text,
          }}
        >
          {props.state().text}
        </pre>
      </Show>
      <Show when={props.progress}>
        <ProgressBoard state={props.progress!} view={view()} />
      </Show>
    </div>
  );
}

/**
 * The bar on the top of the panel.
 *
 * It is one row, like the bar of the web panel: the title, the choice of
 * the round, the state of the run, the budget and the time, the clock of
 * the panel and the note that it only reads. The button of the manual
 * refresh sits at the very right, next to the note of the automatic one.
 */
function PanelBar(props: {
  view: PanelBoardView | null;
  rounds: readonly PanelRoundView[];
  currentRunId: string | null;
  selectedRunId: string | null;
  refreshedAt: number | null;
  onSelectRound?: (runId: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  /** Opens the full-screen view; absent when there is none. */
  onFullScreen?: () => void;
  /** Widens the side region; absent when there is none. */
  onWiden?: () => void;
}) {
  const chosen = (): string => props.selectedRunId ?? props.currentRunId ?? "";
  return (
    <div
      style={{
        display: "flex",
        gap: "12px",
        "align-items": "center",
        "flex-wrap": "wrap",
        padding: "10px 12px",
        background: COLORS.card,
        border: `1px solid ${COLORS.border}`,
        "border-radius": "8px",
        "margin-bottom": "12px",
      }}
    >
      <h1
        style={{
          margin: "0",
          color: COLORS.title,
          "font-size": "18px",
          "letter-spacing": "0.5px",
        }}
      >
        {PANEL_TITLE}
      </h1>
      <select
        value={chosen()}
        disabled={props.rounds.length === 0 || props.onSelectRound === undefined}
        onChange={(event) => props.onSelectRound?.(event.currentTarget.value)}
        style={{
          background: COLORS.card,
          color: COLORS.text,
          border: "1px solid #2b3540",
          "border-radius": "6px",
          padding: "4px 8px",
          "font-size": "12px",
          "max-width": "220px",
        }}
      >
        <For each={props.rounds}>{(round) => <option value={round.runId}>{roundText(round)}</option>}</For>
      </select>
      <Show when={props.rounds.length === 0}>
        <span style={{ color: COLORS.muted, "font-size": "12px" }}>
          这个项目还没有任何一轮运行的进度快照。
        </span>
      </Show>
      <Show when={props.view}>
        {(view) => (
          <>
            <Pill colors={view().status.colors} text={view().status.raw} />
            <span style={{ color: COLORS.muted, "font-size": "12px" }}>
              {view().header.budget.headText}
            </span>
          </>
        )}
      </Show>
      <span style={{ color: COLORS.muted, "font-size": "12px" }}>
        {`更新于 ${formatMomentOfMs(props.refreshedAt)}`}
      </span>
      <Show when={props.view}>
        {(view) => (
          <span style={{ color: COLORS.muted, "font-size": "12px" }}>
            {`快照写于 ${formatMomentOf(view().header.writtenAt)}`}
          </span>
        )}
      </Show>
      <span style={{ color: COLORS.muted, "font-size": "12px", "margin-left": "auto" }}>
        只读 · 每 2 秒刷新
      </span>
      <button
        onClick={() => props.onRefresh()}
        disabled={props.refreshing}
        style={{
          background: COLORS.card,
          color: COLORS.text,
          border: `1px solid ${COLORS.border}`,
          "border-radius": "8px",
          padding: "3px 10px",
          "font-size": "12px",
          cursor: props.refreshing ? "default" : "pointer",
        }}
      >
        {props.refreshing ? "刷新中…" : "立即刷新"}
      </button>
      <Show when={props.onFullScreen}>
        <button
          onClick={() => props.onFullScreen?.()}
          style={BAR_BUTTON}
          title="把面板铺满整个窗口（Esc 关闭）"
        >
          全屏查看
        </button>
      </Show>
      <Show when={props.onWiden}>
        <button
          onClick={() => props.onWiden?.()}
          style={BAR_BUTTON}
          title="把侧栏放大到窗口的宽度"
        >
          放大侧栏
        </button>
      </Show>
    </div>
  );
}

/**
 * The word of one round in the choice of the round.
 *
 * The name of the round is the name the host gave it, and the state of
 * the round follows it in grey: a human has to be able to tell two rounds
 * of the same project apart.
 */
function roundText(round: PanelRoundView): string {
  const label = round.label === "" ? round.runId : round.label;
  return round.state === "" ? label : `${label}（${round.state}）`;
}

/**
 * The board of the work loop.
 *
 * The board shows the cards of the progress of the project of the current
 * session. When the main process could not read the snapshot, the text says
 * that there is no progress and why — the window never fills the gap with
 * a guess.
 *
 * The container of the board is constrained with **flex** and not with a
 * height of its own: the parent gives it `min-height: 0` and the child
 * takes what is left with `flex: 1 1 auto`. A panel that is very low
 * therefore shows the bottom of the board instead of cutting it away, and
 * the scrollbar of the board is the one that moves.
 */
export function ProgressBoard(props: {
  state: () => ProgressPanelState;
  view: PanelBoardView | null;
}) {
  return (
    <section
      style={{
        "margin-top": "16px",
        display: "flex",
        "flex-direction": "column",
        "min-height": "0",
        flex: "1 1 auto",
      }}
    >
      <Show
        when={props.view}
        fallback={
          <p
            style={{
              margin: "0",
              color: COLORS.warning,
              "white-space": "pre-wrap",
              "font-size": "12px",
            }}
          >
            {props.state().text || props.state().detail || "没有可用的进度"}
          </p>
        }
      >
        {(view) => <BoardCards view={view()} />}
      </Show>
    </section>
  );
}

/**
 * The title of one block of the board.
 *
 * The titles of the blocks live in the view model (`panel-view.ts`), and
 * they are the headings of the web panel, word for word (D-09). The view
 * asks for them by the id of the block and never writes a title of its own,
 * so that the board and the cards cannot drift apart.
 */
function blockTitleOf(view: PanelBoardView, id: string): string {
  const block = view.blocks.find((candidate) => candidate.id === id);
  return block === undefined ? "" : block.title;
}

/**
 * The heading of one block of the board.
 *
 * The web panel writes a heading over every block; the plugin draws its
 * board as cards, so the heading of a block that has cards of its own is
 * the heading of the group of them.
 */
function BlockHeading(props: { view: PanelBoardView; id: string }) {
  const title = blockTitleOf(props.view, props.id);
  if (title === "") return null;
  return (
    <div style={{ color: COLORS.sectionTitle, "font-size": "13px" }}>{title}</div>
  );
}

/**
 * The cards of the board.
 *
 * The content lives in a container that is constrained by flex alone: the
 * parent has `min-height: 0`, the container has `flex: 1 1 auto` and its
 * own scrollbar. The old `max-height: calc(100vh - 180px)` together with
 * `min-height: 120px` is gone: it cut the bottom of the board away in a
 * low panel and the cut could not be scrolled to (R-FIX-30).
 */
function BoardCards(props: { view: PanelBoardView }) {
  const view = props.view;
  return (
    <div
      style={{
        "min-height": "0",
        flex: "1 1 auto",
        "overflow-y": "auto",
        "overflow-x": "hidden",
        "padding-right": "4px",
        display: "flex",
        "flex-direction": "column",
        gap: "10px",
      }}
    >
      <HeaderCard view={view} />
      <LegendCard view={view} />
      <TimelineCard view={view} />
      <DispatchTableCard view={view} />
      <Show when={view.intents.length > 0}>
        <BlockHeading view={view} id="intents" />
      </Show>
      <For each={view.intents}>{(intent) => <IntentCard intent={intent} />}</For>
      <Show when={view.reports.length > 0}>
        <BlockHeading view={view} id="reports" />
      </Show>
      <For each={view.reports}>{(report) => <ReportCard report={report} />}</For>
      <Show when={view.pauses.length > 0}>
        <BlockHeading view={view} id="pauses" />
      </Show>
      <For each={view.pauses}>{(pause) => <PauseCard pause={pause} />}</For>
      <BlockHeading view={view} id="sessions" />
      <div
        style={{
          // The web panel puts the three cards in a grid of two columns.
          // The panel of the product lives in the **side** region of the
          // app, and the width of that region is the width of the app: a
          // grid of two columns there would squeeze the cards into
          // unreadable strips. The grid below therefore collapses into one
          // column whenever the region is narrow, and it opens into two
          // columns by itself when the region is wide enough. This is the
          // one difference of the layout that is kept on purpose (D-23).
          display: "grid",
          "grid-template-columns": "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "10px",
        }}
      >
        <For each={view.sessions}>{(session) => <SessionCard session={session} />}</For>
      </div>
      <RawTextSection view={view} />
    </div>
  );
}

/** A card: the frame every part of the board is drawn in. */
function Card(props: { title: unknown; children?: unknown }) {
  return (
    <div
      style={{
        background: COLORS.card,
        border: `1px solid ${COLORS.border}`,
        "border-radius": "8px",
        padding: "10px 12px",
      }}
    >
      <div style={{ color: COLORS.title, "font-size": "13px", "margin-bottom": "6px" }}>
        {props.title as never}
      </div>
      {props.children as never}
    </div>
  );
}

/** A small section title inside a card. */
function SectionTitle(props: { children: unknown }) {
  return (
    <div style={{ color: COLORS.sectionTitle, "font-size": "12px", "margin-bottom": "4px" }}>
      {props.children as never}
    </div>
  );
}

/** A line of a card: a label and its value. */
function Field(props: { label: string; value: string }) {
  return (
    <div style={{ "margin-bottom": "4px" }}>
      <span style={{ color: COLORS.sectionTitle, "font-size": "12px" }}>{`${props.label}：`}</span>
      <span style={{ color: COLORS.text, "font-size": "13px", "white-space": "pre-wrap" }}>
        {props.value}
      </span>
    </div>
  );
}

/**
 * The first block: the head of the run.
 *
 * The state of the run and the budget of the run are on the bar of the
 * panel, so that the bar says the same as the bar of the web panel. What
 * is left is what the bar has no room for: the ids of the run, the
 * moments of the snapshot, the references and the reason of a block.
 */
function HeaderCard(props: { view: PanelBoardView }) {
  const header = props.view.header;
  const lastDispatch = props.view.dispatchTable[props.view.dispatchTable.length - 1];
  return (
    <Card title={blockTitleOf(props.view, "header")}>
      <div style={{ display: "flex", "align-items": "center", gap: "8px", "flex-wrap": "wrap" }}>
        <span style={{ color: COLORS.muted, "font-size": "12px" }}>{header.runId}</span>
      </div>
      <Field label="快照写于" value={header.writtenAt} />
      <Field label="任务引用" value={header.taskRef} />
      <Field label="项目引用" value={header.projectRef} />
      <Show when={props.view.blockedReason}>
        <div style={{ color: COLORS.danger, "font-size": "12px", "margin-top": "4px" }}>
          {`阻塞原因: ${props.view.blockedReason}`}
        </div>
      </Show>
      <Field
        label="最近一次派发于"
        value={
          lastDispatch === undefined || lastDispatch.createdAt === ""
            ? "-"
            : `${formatMomentOf(lastDispatch.createdAt)}（${lastDispatch.createdAt}）`
        }
      />
      <div style={{ color: COLORS.muted, "font-size": "12px", "margin-top": "4px" }}>
        {header.freshness.note}
      </div>
    </Card>
  );
}

/**
 * The second block: the legend.
 *
 * The text is the text of the web panel, word for word, with the line
 * about the choice of the round written for this project.
 */
function LegendCard(props: { view: PanelBoardView }) {
  return (
    <Card title={props.view.legend.title}>
      <For each={props.view.legend.lines}>
        {(line) => (
          <div style={{ color: COLORS.muted, "font-size": "12px" }}>{line}</div>
        )}
      </For>
    </Card>
  );
}

/**
 * The third block: the timeline of the events of the run.
 *
 * Every entry is **one line**: the moment of the event, the `·` of the web
 * panel, the wording of the moment and the short note of it. The dot of
 * the entry rides on the vertical line at the left, exactly like the dot
 * of the web panel.
 */
function TimelineCard(props: { view: PanelBoardView }) {
  const title = blockTitleOf(props.view, "timeline");
  return (
    <Card title={`${title} · ${props.view.timeline.length}`}>
      <div
        style={{
          "border-left": `2px solid ${COLORS.timelineLine}`,
          "margin-left": "7px",
          "padding-left": "16px",
        }}
      >
        <For each={props.view.timeline}>
          {(entry) => (
            <div
              title={entry.moment}
              style={{
                position: "relative",
                margin: "0 0 12px 0",
                display: "flex",
                gap: "6px",
                "align-items": "baseline",
              }}
            >
              <span
                style={{
                  position: "absolute",
                  left: "-22px",
                  top: "6px",
                  width: "9px",
                  height: "9px",
                  "border-radius": "50%",
                  background: entry.dot,
                }}
              />
              <span
                style={{
                  color: COLORS.timelineMoment,
                  "font-size": "12px",
                  "flex": "0 0 auto",
                }}
              >
                {entry.momentText}
              </span>
              <span
                style={{
                  color: COLORS.timelineMoment,
                  "font-size": "12px",
                  "flex": "0 0 auto",
                }}
              >
                {TIMELINE_SEPARATOR}
              </span>
              <span style={{ color: COLORS.text, "font-size": "13px" }}>{entry.label}</span>
              <Show when={entry.detail}>
                <span style={{ color: COLORS.muted, "font-size": "12px" }}>
                  {`（${entry.detail}）`}
                </span>
              </Show>
            </div>
          )}
        </For>
        <Show when={props.view.timeline.length === 0}>
          <div style={{ color: COLORS.muted, "font-size": "12px" }}>还没有事件。</div>
        </Show>
      </div>
    </Card>
  );
}

/**
 * The fourth block: the table of the dispatches.
 *
 * The columns are the columns of the web panel: the number, the role it
 * went to, the role it came from, its state, what it answered with and
 * what it cost of the budget. The moment of a dispatch is not a column:
 * the row carries it in its tooltip.
 */
function DispatchTableCard(props: { view: PanelBoardView }) {
  const rows = props.view.dispatchTable;
  const title = blockTitleOf(props.view, "dispatches");
  return (
    <Card title={`${title} · ${rows.length}`}>
      <Show
        when={rows.length > 0}
        fallback={<div style={{ color: COLORS.muted, "font-size": "12px" }}>没有派发。</div>}
      >
        <table style={{ width: "100%", "border-collapse": "collapse", "font-size": "13px" }}>
          <thead>
            <tr style={{ color: COLORS.tableHead }}>
              <th style={{ "text-align": "left", padding: "5px 8px" }}>#</th>
              <th style={{ "text-align": "left", padding: "5px 8px" }}>发给谁</th>
              <th style={{ "text-align": "left", padding: "5px 8px" }}>来自</th>
              <th style={{ "text-align": "left", padding: "5px 8px" }}>状态</th>
              <th style={{ "text-align": "left", padding: "5px 8px" }}>交回</th>
              <th style={{ "text-align": "left", padding: "5px 8px" }}>预算</th>
            </tr>
          </thead>
          <tbody>
            <For each={rows}>
              {(row) => (
                <tr
                  title={`${row.seq} · ${row.createdAt}`}
                  style={{ "border-top": `1px solid ${COLORS.rowLine}` }}
                >
                  <td style={{ padding: "5px 8px", color: COLORS.text }}>{row.seq}</td>
                  <td style={{ padding: "5px 8px", color: COLORS.text }}>{row.targetRole}</td>
                  <td style={{ padding: "5px 8px", color: COLORS.muted }}>{row.source}</td>
                  <td style={{ padding: "5px 8px", color: COLORS.text }}>{row.status}</td>
                  <td style={{ padding: "5px 8px", color: COLORS.muted }}>{row.answered}</td>
                  <td style={{ padding: "5px 8px", color: COLORS.muted }}>
                    {row.budgetCost === null ? "-" : row.budgetCost}
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </Card>
  );
}

/**
 * The fifth block: the work orders (the intents) of the roles.
 *
 * The title of the card is the decision and the role it goes to, the way
 * the web panel writes it, and the five lines below it are the five
 * facts of the work order.
 */
function IntentCard(props: { intent: PanelBoardView["intents"][number] }) {
  const intent = props.intent;
  return (
    <Card title={`决定 ${intent.decision} · 下一步派给 ${intent.targetRoleFull}`}>
      <Field label="为什么" value={intent.reason} />
      <Field label="已核实" value={intent.knownState} />
      <Field label="交代" value={intent.instruction} />
      <div style={{ "margin-bottom": "4px" }}>
        <SectionTitle>下一步</SectionTitle>
        <For each={intent.nextSteps}>
          {(step) => <EntryLine text={step} />}
        </For>
        <Show when={intent.nextSteps.length === 0}>
          <div style={{ color: COLORS.muted, "font-size": "12px" }}>（没有下一步）</div>
        </Show>
      </div>
      <div style={{ "margin-bottom": "4px" }}>
        <div style={{ color: COLORS.warning, "font-size": "12px", "margin-bottom": "4px" }}>
          仍未知
        </div>
        <For each={intent.unknownEffects}>
          {(effect) => <EntryLine text={effect} />}
        </For>
        <Show when={intent.unknownEffects.length === 0}>
          <div style={{ color: COLORS.muted, "font-size": "12px" }}>（没有未知的副作用）</div>
        </Show>
      </div>
    </Card>
  );
}

/**
 * The sixth block: the receipts (the reports) of the roles.
 */
function ReportCard(props: { report: PanelBoardView["reports"][number] }) {
  const report = props.report;
  return (
    <Card title={`${report.roleFull} · 结论 ${report.outcome}`}>
      <Field label="summary" value={report.summary} />
      <div style={{ "margin-bottom": "4px" }}>
        <SectionTitle>改动的文件</SectionTitle>
        <For each={report.artifacts}>
          {(artifact) => <EntryLine text={artifact} />}
        </For>
        <Show when={report.artifacts.length === 0}>
          <div style={{ color: COLORS.muted, "font-size": "12px" }}>（没有改动的文件）</div>
        </Show>
      </div>
      <div style={{ "margin-bottom": "4px" }}>
        <SectionTitle>findings</SectionTitle>
        <For each={report.findings}>
          {(finding) => <EntryLine text={finding} />}
        </For>
        <Show when={report.findings.length === 0}>
          <div style={{ color: COLORS.muted, "font-size": "12px" }}>（没有 findings）</div>
        </Show>
      </div>
    </Card>
  );
}

/**
 * The seventh block: the pauses of the run.
 */
function PauseCard(props: { pause: PanelBoardView["pauses"][number] }) {
  const pause = props.pause;
  return (
    <Card title={pause.reason}>
      <Field label="原因" value={pause.reason} />
      <div style={{ "margin-bottom": "4px" }}>
        <SectionTitle>证据</SectionTitle>
        <For each={pause.evidence}>
          {(item) => <EntryLine text={item} />}
        </For>
        <Show when={pause.evidence.length === 0}>
          <div style={{ color: COLORS.muted, "font-size": "12px" }}>（没有证据）</div>
        </Show>
      </div>
      <div style={{ "margin-bottom": "4px" }}>
        <SectionTitle>仍未知</SectionTitle>
        <For each={pause.unknownEffects}>
          {(effect) => <EntryLine text={effect} />}
        </For>
        <Show when={pause.unknownEffects.length === 0}>
          <div style={{ color: COLORS.muted, "font-size": "12px" }}>（没有未知的副作用）</div>
        </Show>
      </div>
      <Field label="发生于" value={pause.createdAt === "" ? "-" : pause.createdAt} />
    </Card>
  );
}

/**
 * The eighth block: the three role cards.
 *
 * The card names the role twice: the name of the person with the post she
 * holds (摩根 Morgan（编排者 Orchestrator）) and the identifier of the
 * system (orchestrator). The card also carries the **face** of the role:
 * the picture comes out of `team-avatars.ts` as a base64 data URL that is
 * inside the bundle of the plugin, so the window reads no file and names
 * no outside place for it.
 *
 * The line under the pill carries the model, the count of the messages and
 * the moment of the last update, the way the web panel writes it. The two
 * last facts are optional in the snapshot (D-20): while the host of the
 * run does not write them, the line says that they are unknown.
 *
 * The pill follows the rule of the panel and the card says that rule out
 * loud, so that nobody reads it as the busy/idle of the runtime.
 */
function SessionCard(props: { session: PanelSessionView }) {
  const session = props.session;
  const avatar = teamAvatarOf(session.role);
  return (
    <Card
      title={
        <div style={{ display: "flex", "align-items": "center", gap: "8px" }}>
          <Show when={avatar !== null}>
            <img
              src={avatar as string}
              alt={session.title}
              width={28}
              height={28}
              style={{
                width: "28px",
                height: "28px",
                "border-radius": "50%",
                "flex": "0 0 auto",
                "object-fit": "cover",
              }}
            />
          </Show>
          <span>{session.title}</span>
        </div>
      }
    >
      <div style={{ color: COLORS.muted, "font-size": "12px" }}>{session.role}</div>
      <div style={{ display: "flex", "align-items": "center", gap: "8px", "margin-top": "4px" }}>
        <Pill colors={session.status.colors} text={session.status.text} />
        <span style={{ color: COLORS.text, "font-size": "12px" }}>
          {session.sessionId === "" ? "（没有会话）" : session.sessionId}
        </span>
      </div>
      <div style={{ color: COLORS.muted, "font-size": "12px", "margin-top": "4px" }}>
        {session.statsText}
      </div>
      <div style={{ color: COLORS.muted, "font-size": "12px", "margin-top": "4px" }}>
        {session.rule}
      </div>
    </Card>
  );
}

/** One entry of a list inside a card; it carries the left line of the entries. */
function EntryLine(props: { text: string }) {
  return (
    <div
      style={{
        "border-left": `2px solid ${COLORS.entryLine}`,
        "padding-left": "8px",
        color: COLORS.text,
        "font-size": "12px",
        "white-space": "pre-wrap",
      }}
    >
      {props.text}
    </div>
  );
}

/** A fold of the board: closed by default, with the number of its entries. */
function Fold(props: { title: string; count: number; children?: unknown }) {
  return (
    <details
      style={{
        background: COLORS.card,
        border: `1px solid ${COLORS.border}`,
        "border-radius": "8px",
        padding: "10px 12px",
      }}
    >
      <summary
        style={{
          cursor: "pointer",
          color: COLORS.title,
          "font-size": "13px",
          "list-style": "none",
        }}
      >
        {`${props.title}（${props.count}）`}
      </summary>
      <div style={{ "margin-top": "8px" }}>{props.children as never}</div>
    </details>
  );
}

/** The fold of the raw text: the text of the CLI, word for word. */
function RawTextSection(props: { view: PanelBoardView }) {
  const section = props.view.rawTextSection;
  return (
    <Fold title={section.title} count={section.count}>
      <pre
        style={{
          margin: "0",
          "font-family": "monospace",
          "white-space": "pre-wrap",
          "font-size": "12px",
          color: COLORS.text,
        }}
      >
        {section.items.join("\n")}
      </pre>
    </Fold>
  );
}

/**
 * The full-screen view of the panel.
 *
 * It is a layer the plugin draws itself: the **same** `TeamPanel`
 * component, the same state and the same poll as the panel of the side
 * region. The side panel is not touched by it and keeps working when the
 * layer closes.
 *
 * The layer takes the whole window: it is a fixed box over the viewport.
 * The contract of the host does not write down how large the container of
 * a dialog is, so the layer falls back gracefully: it asks for the whole
 * viewport, it never asks for more than the viewport, and it scrolls when
 * the host gives it less room than the board needs. Whether the host lets
 * the layer cover the whole window is checked by the owner in the real
 * Desktop; this round cannot prove it.
 */
export interface TeamFullScreenProps {
  state: () => PanelState;
  onRefresh: () => void;
  refreshing: boolean;
  /** The state of the progress board; absent when there is none. */
  progress?: () => ProgressPanelState;
  /** Picks one round of the project; absent when the host has none. */
  onSelectRound?: (runId: string) => void;
  /** Closes the full-screen view. */
  onClose: () => void;
}

/**
 * The full-screen view of the panel.
 */
export function TeamFullScreen(props: TeamFullScreenProps) {
  // The Escape key closes the view: the layer is the only thing the user
  // is looking at, and the host may not close a dialog of its own accord.
  onMount(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  return (
    <div
      style={{
        position: "fixed",
        inset: "0",
        width: "100vw",
        height: "100vh",
        "max-width": "100vw",
        "max-height": "100vh",
        "z-index": "2147483647",
        background: COLORS.page,
        color: COLORS.text,
        display: "flex",
        "flex-direction": "column",
        "box-sizing": "border-box",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          "align-items": "center",
          "justify-content": "flex-end",
          gap: "8px",
          padding: "6px 10px",
          background: COLORS.card,
          border: "1px solid " + COLORS.border,
          "box-sizing": "border-box",
          "flex": "0 0 auto",
        }}
      >
        <span style={{ color: COLORS.muted, "font-size": "12px" }}>全屏 · 与侧栏同一个面板</span>
        <button onClick={() => props.onClose()} style={BAR_BUTTON}>
          关闭全屏（Esc）
        </button>
      </div>
      <div
        style={{
          flex: "1 1 auto",
          "min-height": "0",
          overflow: "hidden",
          display: "flex",
          "flex-direction": "column",
        }}
      >
        <TeamPanel
          state={props.state}
          onRefresh={() => props.onRefresh()}
          refreshing={props.refreshing}
          progress={props.progress}
          onSelectRound={props.onSelectRound}
        />
      </div>
    </div>
  );
}
