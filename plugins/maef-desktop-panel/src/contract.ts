import { Schema } from "effect";
import { Ipc } from "@opencode/plugin/gui";
import type { ProgressBoard } from "../../../packages/maef-gui/src/progress-view";

/**
 * The contract between the desktop panel's window and its main process.
 *
 * The window may ask one question: what is the team status of the project of
 * the session I am in? It names a session, never a directory and never a
 * project, so the request cannot choose what is shown: the main process
 * reads the directory from the app's own server and the project from the
 * grant a human wrote.
 *
 * The reply carries the rendered status of the current project and nothing
 * else. The control token of the Core never appears in it.
 *
 * The second method answers the progress board of the work loop. It asks
 * the same question — the session of the current route — and it answers with
 * the rendered text of the progress snapshot of the project of that
 * session. The window still cannot name a path or a project.
 */

export const TeamStatusReply = Schema.Struct({
  kind: Schema.Literals(["ready", "unregistered", "unauthorized", "unavailable"]),
  text: Schema.String,
  detail: Schema.optional(Schema.String),
  project: Schema.optional(
    Schema.Struct({
      projectId: Schema.String,
      name: Schema.String,
      root: Schema.String,
    }),
  ),
  refreshedAt: Schema.optional(Schema.Number),
});

export type TeamStatusReplyValue = Schema.Schema.Type<typeof TeamStatusReply>;

/**
 * The structured board of the progress, as the window receives it.
 *
 * The shape is the shape of the board of `@maef/gui`
 * (`ProgressBoard`), written with Effect Schema because it travels over the
 * Ipc: every field is a plain value that can be serialized, and nothing that
 * the window may not see (no path, no project, no credential) is in it.
 *
 * The board and the text of a reply come from **one** source: the main
 * process builds the board once and renders that same board with
 * `renderProgressBoard`. The window therefore shows the same numbers as the
 * CLI, and the window never has to read a file to know them.
 */
export const ProgressBoardReply = Schema.Struct({
  runId: Schema.String,
  writtenAt: Schema.String,
  state: Schema.String,
  taskRef: Schema.String,
  projectRef: Schema.String,
  startedAt: Schema.String,
  deadlineAt: Schema.String,
  budget: Schema.Struct({
    total: Schema.Number,
    reserved: Schema.Number,
    consumed: Schema.Number,
  }),
  dispatches: Schema.Array(
    Schema.Struct({
      seq: Schema.Number,
      source: Schema.String,
      targetRole: Schema.String,
      status: Schema.String,
      messageKey: Schema.String,
      dispatchId: Schema.String,
      createdAt: Schema.String,
      budgetCost: Schema.NullOr(Schema.Number),
      intentRef: Schema.NullOr(Schema.String),
      reportRef: Schema.NullOr(Schema.String),
    }),
  ),
  reports: Schema.Array(
    Schema.Struct({
      role: Schema.String,
      outcome: Schema.String,
      reportId: Schema.String,
      summary: Schema.String,
      artifacts: Schema.Array(Schema.String),
      findings: Schema.Array(Schema.String),
    }),
  ),
  pauses: Schema.Array(
    Schema.Struct({
      reason: Schema.String,
      knownState: Schema.String,
      nextSteps: Schema.Array(Schema.String),
      unknownEffects: Schema.Array(Schema.String),
      evidence: Schema.Array(Schema.String),
      createdAt: Schema.String,
    }),
  ),
  events: Schema.Array(
    Schema.Struct({
      seq: Schema.Number,
      kind: Schema.String,
      detail: Schema.String,
      createdAt: Schema.String,
    }),
  ),
  intents: Schema.Array(
    Schema.Struct({
      decision: Schema.String,
      targetRole: Schema.String,
      reason: Schema.String,
      instruction: Schema.String,
      knownState: Schema.String,
      nextSteps: Schema.Array(Schema.String),
      unknownEffects: Schema.Array(Schema.String),
    }),
  ),
  sessions: Schema.Array(
    Schema.Struct({
      role: Schema.String,
      sessionId: Schema.String,
      model: Schema.String,
      // The two optional facts of a session (D-20): a host that does not
      // write them leaves them out, and the panel says that they are
      // unknown instead of showing a zero that nobody wrote.
      messageCount: Schema.optional(Schema.Number),
      updatedAt: Schema.optional(Schema.String),
    }),
  ),
  blockedReason: Schema.NullOr(Schema.String),
  freshness: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("current"), note: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("stale"), note: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("ended"), note: Schema.String }),
  ]),
});

export type ProgressBoardReplyValue = Schema.Schema.Type<typeof ProgressBoardReply>;

/**
 * The board of the reply is the board of the read model.
 *
 * The check below is a check of the compiler: when the shape of the schema
 * and the shape of `ProgressBoard` drift apart, the build of the plugin
 * fails instead of the panel showing one board and the CLI another.
 */
type AssertBoardShape = ProgressBoardReplyValue extends ProgressBoard
  ? ProgressBoard extends ProgressBoardReplyValue
    ? true
    : never
  : never;
export const PROGRESS_BOARD_MATCHES_THE_READ_MODEL: AssertBoardShape = true;

/**
 * The reply of the progress board.
 *
 * The window receives the **rendered** text of the progress board and
 * nothing else: no path, no project, no credential. The text is empty when
 * the board could not be read, and the detail says why.
 *
 * The `board` is the same board in its structured shape: it is optional, so
 * that a host that answers with text only still works, and when it is there
 * it is the board the text was rendered from.
 */
export const ProgressReply = Schema.Struct({
  kind: Schema.Literals(["ready", "unavailable"]),
  text: Schema.String,
  detail: Schema.optional(Schema.String),
  refreshedAt: Schema.optional(Schema.Number),
  board: Schema.optional(ProgressBoardReply),
});

export type ProgressReplyValue = Schema.Schema.Type<typeof ProgressReply>;

/**
 * One round of the project, as the picker of the window shows it.
 *
 * The window may only name a round by its **id**: the label is a word for
 * a human, and the state is the state the host wrote.
 */
export const ProgressRoundSummaryReply = Schema.Struct({
  runId: Schema.String,
  label: Schema.String,
  state: Schema.String,
  writtenAt: Schema.String,
  updatedAt: Schema.String,
});

export type ProgressRoundSummaryReplyValue = Schema.Schema.Type<typeof ProgressRoundSummaryReply>;

/**
 * The reply of the list of the rounds.
 *
 * The window asks for the rounds of the project of its session and gets
 * the ids of them back. It never gets a path: the run id is only ever a
 * name to look a round up with.
 */
export const ProgressRoundsReply = Schema.Struct({
  kind: Schema.Literals(["ready", "unavailable"]),
  rounds: Schema.Array(ProgressRoundSummaryReply),
  currentRunId: Schema.NullOr(Schema.String),
  detail: Schema.optional(Schema.String),
});

export type ProgressRoundsReplyValue = Schema.Schema.Type<typeof ProgressRoundsReply>;

/**
 * The Ipc token of this plugin.
 *
 * The id is derived from the plugin id the host assigns, because the host
 * only accepts an Ipc whose id is the plugin's id or below it.
 */
export function createTeamIpc(pluginId: string) {
  return Ipc.define({
    id: `${pluginId}.team`,
    methods: {
      status: {
        input: Schema.Struct({ sessionID: Schema.String }),
        output: TeamStatusReply,
      },
      progress: {
        // The window names a session and nothing else: it may not name a
        // path, a project or a run. The `roundId` is a **name** to look a
        // round up with; the main process decides which file it names.
        input: Schema.Struct({
          sessionID: Schema.String,
          roundId: Schema.optional(Schema.String),
        }),
        output: ProgressReply,
      },
      rounds: {
        // The window names a session and nothing else: the list of the
        // rounds is the list of the project of that session.
        input: Schema.Struct({ sessionID: Schema.String }),
        output: ProgressRoundsReply,
      },
    },
  });
}

export type TeamIpc = ReturnType<typeof createTeamIpc>;
