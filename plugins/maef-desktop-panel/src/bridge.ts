/**
 * The restricted bridge between the panel's window and its main process.
 *
 * The bridge answers one question and refuses everything else:
 * - the caller must be a window of this app,
 * - the request must name a session, not a directory and not a project,
 * - the answer is the status of the project that session belongs to, and
 *   only when a human granted that project to the panel.
 *
 * There is no method for a file, a URL, a header, a request or a project id,
 * so a window cannot read a path, cannot reach another host and cannot ask
 * for another project.
 *
 * The method of the progress board keeps that rule: the window names a
 * session, the main process decides the project and reads the snapshot of
 * that project, and the window receives the rendered board.
 */

import type { ProgressReplyValue, ProgressRoundsReplyValue, TeamStatusReplyValue } from "./contract";
import type { CoreAccess, ProjectRootAccess } from "./core-access";
import { isSafeRunId, type ProgressReader } from "./progress-read";
import { renderProgressUnavailable } from "../../../packages/maef-gui/src/render-progress";

export interface TeamStatusCaller {
  /** The id of the calling window. */
  readonly window: number;
  /** Aborts when the window aborts the call. */
  readonly signal: AbortSignal;
}

export interface BridgeOptions {
  /** Whether the window id belongs to this app. */
  isKnownWindow: (windowId: number) => boolean;
  /** The main-process access to the Core. */
  access: CoreAccess;
  /** The clock of the reply. */
  now?: () => number;
}

export type TeamStatusMethod = (
  input: { sessionID: string },
  caller: TeamStatusCaller,
) => Promise<TeamStatusReplyValue>;

/** The options of the method of the progress board. */
export interface ProgressBridgeOptions {
  /** Whether the window id belongs to this app. */
  isKnownWindow: (windowId: number) => boolean;
  /**
   * The main-process access to the Core.
   *
   * The part that resolves the project of a session is optional here, so
   * that a host that does not have it answers with a reason instead of
   * guessing a project.
   */
  access: CoreAccess & Partial<ProjectRootAccess>;
  /** The reader of the progress snapshot. */
  progress: ProgressReader;
  /** The clock of the reply. */
  now?: () => number;
}

export type ProgressMethod = (
  input: { sessionID: string; roundId?: string },
  caller: TeamStatusCaller,
) => Promise<ProgressReplyValue>;

/** The method of the list of the rounds. */
export type ProgressRoundsMethod = (
  input: { sessionID: string },
  caller: TeamStatusCaller,
) => Promise<ProgressRoundsReplyValue>;

/**
 * Create the method of the progress board.
 *
 * The method asks the same question as the team status and it answers in
 * the same way: the window names a session, the main process decides the
 * project and the file it reads. A window cannot name a path, cannot name a
 * project and cannot ask for another project.
 *
 * The answer is the **rendered** board. The window never sees the path of
 * the snapshot and never sees the content of it.
 */
export function createProgressMethod(options: ProgressBridgeOptions): ProgressMethod {
  const now = options.now ?? (() => Date.now());
  return async function progress(input, caller) {
    const sessionID = input?.sessionID;
    if (typeof sessionID !== "string" || sessionID.trim() === "") {
      throw new Error("the request names no session");
    }
    if (typeof caller?.window !== "number" || !options.isKnownWindow(caller.window)) {
      throw new Error("the caller is not a window of this app");
    }
    const resolve = options.access.resolveProjectRootForSession;
    if (typeof resolve !== "function") {
      return {
        kind: "unavailable",
        text: renderProgressUnavailable("this panel cannot resolve the project of a session"),
        detail: "this panel cannot resolve the project of a session",
      };
    }
    const resolved = await resolve.call(options.access, sessionID, {
      signal: caller.signal,
    });
    if (resolved.kind !== "granted") {
      // The board has no progress and it says why: the window is not told
      // about a project it may not see and not about a path.
      return {
        kind: "unavailable",
        text: renderProgressUnavailable(resolved.detail),
        detail: resolved.detail,
      };
    }
    const roundId = input.roundId;
    if (typeof roundId === "string" && roundId !== "") {
      // A run id that is not a safe **name** is refused here, before the
      // file system is touched at all: a window can never make the panel
      // read a file outside the rounds of the project.
      if (!isSafeRunId(roundId)) {
        return {
          kind: "unavailable",
          text: renderProgressUnavailable(`这个面板不认识这一轮：${roundId}`),
          detail: `the round id is not a safe name: ${roundId}`,
        };
      }
      // The run id of the window is only ever a **name to look up**: the
      // list is read first and a run id that is not in it is refused
      // before any snapshot of a round is read. The window therefore
      // cannot make the panel read a file it did not earn.
      const list = await options.progress.listRoundsForProjectRoot(resolved.root);
      if (list.kind !== "ready" || !list.rounds.some((round) => round.runId === roundId)) {
        const detail = `this panel does not know the round ${roundId}`;
        return {
          kind: "unavailable",
          text: renderProgressUnavailable(`这个面板不认识这一轮：${roundId}`),
          detail,
        };
      }
      const round = await options.progress.readRoundForProjectRoot(resolved.root, roundId);
      if (round.kind === "ready") {
        return {
          kind: "ready",
          text: round.text,
          board: round.board,
          refreshedAt: now(),
        };
      }
      return { kind: "unavailable", text: round.text, detail: round.reason };
    }
    const result = await options.progress.readProgressForProjectRoot(resolved.root);
    if (result.kind === "ready") {
      // The text and the board are the same board: the text was rendered
      // from it, so the window shows the same numbers as the CLI.
      return {
        kind: "ready",
        text: result.text,
        board: result.board,
        refreshedAt: now(),
      };
    }
    return { kind: "unavailable", text: result.text, detail: result.reason };
  };
}

/**
 * Create the method of the list of the rounds.
 *
 * The method asks the same question as the board of the progress and it
 * answers in the same way: the window names a session, the main process
 * decides the project and reads the rounds of that project. The window
 * never sees a path, and a session that may not be shown is answered
 * with a reason and not with the rounds of another project.
 */
export function createProgressRoundsMethod(options: ProgressBridgeOptions): ProgressRoundsMethod {
  return async function rounds(input, caller) {
    const sessionID = input?.sessionID;
    if (typeof sessionID !== "string" || sessionID.trim() === "") {
      throw new Error("the request names no session");
    }
    if (typeof caller?.window !== "number" || !options.isKnownWindow(caller.window)) {
      throw new Error("the caller is not a window of this app");
    }
    const resolve = options.access.resolveProjectRootForSession;
    if (typeof resolve !== "function") {
      return {
        kind: "unavailable",
        rounds: [],
        currentRunId: null,
        detail: "this panel cannot resolve the project of a session",
      };
    }
    const resolved = await resolve.call(options.access, sessionID, {
      signal: caller.signal,
    });
    if (resolved.kind !== "granted") {
      return { kind: "unavailable", rounds: [], currentRunId: null, detail: resolved.detail };
    }
    const list = await options.progress.listRoundsForProjectRoot(resolved.root);
    if (list.kind !== "ready") {
      return { kind: "unavailable", rounds: [], currentRunId: null, detail: list.reason };
    }
    return {
      kind: "ready",
      rounds: list.rounds,
      currentRunId: list.currentRunId,
    };
  };
}

/**
 * Create the method the main process provides over the Ipc.
 *
 * A rejected request never carries the control token: the main process is
 * the only holder of it, and it redacts it before anything leaves.
 */
export function createTeamStatusMethod(options: BridgeOptions): TeamStatusMethod {
  const now = options.now ?? (() => Date.now());
  return async function status(input, caller) {
    const sessionID = input?.sessionID;
    if (typeof sessionID !== "string" || sessionID.trim() === "") {
      throw new Error("the request names no session");
    }
    if (typeof caller?.window !== "number" || !options.isKnownWindow(caller.window)) {
      throw new Error("the caller is not a window of this app");
    }
    const result = await options.access.readTeamStatusForSession(sessionID, {
      signal: caller.signal,
    });
    if (result.kind === "ready") {
      return {
        kind: "ready",
        text: result.text,
        project: result.project,
        refreshedAt: now(),
      };
    }
    if (result.kind === "unregistered") {
      return { kind: "unregistered", text: "", detail: result.detail };
    }
    if (result.kind === "unauthorized") {
      return { kind: "unauthorized", text: "", detail: result.detail };
    }
    return { kind: "unavailable", text: "", detail: result.detail };
  };
}
