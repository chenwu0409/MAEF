/**
 * The main-process reader of the progress snapshot.
 *
 * The board of the desktop panel shows the progress of the work loop of the
 * project of the current session. The panel is **read-only**: it does not
 * open the ledger of the work loop, it does not talk to the host of the
 * work loop and it does not start a Core. It reads the files below the
 * root of the project:
 *
 *   <project root>/.maef/work/progress.json        the current round
 *   <project root>/.maef/work/latest-round.json     the pointer of the host
 *   <project root>/.maef/work/rounds/index.json      the index of the rounds
 *   <project root>/.maef/work/rounds/<run_id>.json   the snapshot of one round
 *
 * The root of the project comes from the main process, which derives it from
 * the session and from the grant a human wrote. The window never names a
 * path and never names a project: it may only name a **run id**, and a run
 * id is only ever used to look a round up in the list — never to build a
 * path. A run id that does not match the safe shape is refused before the
 * file system is touched at all.
 *
 * The reader renders the snapshot with the renderer of `@maef/gui`, so the
 * text of the panel and the text of the CLI are the same word for word.
 */

import {
  buildProgressBoard,
  parseProgressSnapshotText,
  progressProblemReason,
  progressSnapshotReason,
  type ProgressBoard,
} from "../../../packages/maef-gui/src/progress-view";
import {
  renderProgressBoard,
  renderProgressUnavailable,
} from "../../../packages/maef-gui/src/render-progress";
import { joinPath } from "../../../packages/maef-gui/src/discovery";

/** The result of a read of the progress snapshot. */
export type ProgressReadResult =
  | { readonly kind: "ready"; readonly text: string; readonly board: ProgressBoard }
  | { readonly kind: "unavailable"; readonly text: string; readonly reason: string };

/**
 * One round of the project, as the picker of the panel shows it.
 *
 * The round is a summary: the body of it lives in the snapshot of the round
 * and is read only when a human picks that round.
 */
export interface ProgressRoundSummary {
  /** The id of the round; the file name of its snapshot. */
  readonly runId: string;
  /** The word the picker shows; the run id when the host names no label. */
  readonly label: string;
  /** The state the round ended in; empty when nobody wrote it. */
  readonly state: string;
  /** The moment the snapshot of the round was written; empty when unknown. */
  readonly writtenAt: string;
  /** The moment the round itself changed last; empty when unknown. */
  readonly updatedAt: string;
}

/** The result of a read of the list of the rounds. */
export type ProgressRoundsResult =
  | {
      readonly kind: "ready";
      readonly rounds: readonly ProgressRoundSummary[];
      /** The round that runs now; null when the host names none. */
      readonly currentRunId: string | null;
    }
  | { readonly kind: "unavailable"; readonly reason: string };

/** The reader of the progress snapshot. */
export interface ProgressReader {
  /** Read and render the progress of one project root. */
  readProgressForProjectRoot(projectRoot: string): Promise<ProgressReadResult>;
  /** List the rounds of one project root. */
  listRoundsForProjectRoot(projectRoot: string): Promise<ProgressRoundsResult>;
  /** Read and render one round of one project root. */
  readRoundForProjectRoot(projectRoot: string, runId: string): Promise<ProgressReadResult>;
}

/** The options of the reader. */
export interface ProgressReaderOptions {
  /** Reads a text file; returns null when it does not exist. */
  readonly readTextFile: (path: string) => Promise<string | null>;
  /** Lists the files of a directory; returns an empty list when it cannot. */
  readonly readDirectoryEntries?: (
    path: string,
  ) => Promise<readonly { readonly name: string; readonly mtimeMs: number; readonly size: number }[]>;
}

/**
 * The path of the progress snapshot of one project.
 *
 * The path is derived from the root of a project; it is never taken from a
 * request of the window.
 */
export function progressSnapshotPath(projectRoot: string): string {
  return joinPath(joinPath(joinPath(projectRoot, ".maef"), "work"), "progress.json");
}

/**
 * The directory of the rounds of one project.
 *
 * The name of the directory is the one the owner gave; the **files** in it
 * are always named after a `run_id`, so that the two meanings of the word
 * "round" (the specification round of the CLI and the run of the work loop)
 * never end up in the same name.
 */
export function progressRoundsDirectory(projectRoot: string): string {
  return joinPath(joinPath(joinPath(projectRoot, ".maef"), "work"), "rounds");
}

/** The path of the index of the rounds of one project. */
export function progressRoundIndexPath(projectRoot: string): string {
  return joinPath(progressRoundsDirectory(projectRoot), "index.json");
}

/** The path of the pointer to the round that runs now. */
export function progressLatestRoundPath(projectRoot: string): string {
  return joinPath(joinPath(joinPath(projectRoot, ".maef"), "work"), "latest-round.json");
}

/**
 * Whether a run id may be used to look a round up.
 *
 * A run id is a name and nothing else: it may not carry a path, a
 * separator or a dot. A run id that does not match is refused **before**
 * any path is built, so that a window can never make the panel read a file
 * outside the rounds of the project.
 */
export function isSafeRunId(runId: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(runId);
}

/**
 * The path of the snapshot of one round.
 *
 * The run id is checked first: an unsafe run id throws instead of naming a
 * path, and the message names the run id and no path at all.
 */
export function progressRoundSnapshotPath(projectRoot: string, runId: string): string {
  if (!isSafeRunId(runId)) {
    throw new Error(`the run id is not a safe name: ${runId}`);
  }
  return joinPath(progressRoundsDirectory(projectRoot), `${runId}.json`);
}

/** The reason the panel gives when a project has no round at all. */
export const PROGRESS_NO_ROUNDS_REASON = "这个项目还没有任何一轮运行的进度快照。";

/**
 * The index of the rounds, as the plugin reads it.
 *
 * The plugin reads the index **itself** and not through the read model of
 * the GUI: the index is a contract between the host and this panel, and the
 * panel parses it strictly — a bad index is refused and never guessed.
 */
interface ProgressRoundIndex {
  readonly currentRunId: string | null;
  readonly rounds: readonly ProgressRoundSummary[];
}

/**
 * Parse the index of the rounds.
 *
 * The parse is strict and it never throws: an index that is not an object,
 * an index whose `rounds` is not an array and an entry whose run id is
 * unsafe are all refused. An entry with an unsafe run id is **skipped**:
 * the panel never builds a path out of it.
 */
function parseRoundIndexText(text: string): ProgressRoundIndex | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const rawRounds = record["rounds"];
  if (!Array.isArray(rawRounds)) return null;
  const rounds: ProgressRoundSummary[] = [];
  for (const raw of rawRounds) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const runId = entry["run_id"];
    if (typeof runId !== "string" || !isSafeRunId(runId)) continue;
    const state = entry["state"];
    const writtenAt = entry["written_at"];
    const updatedAt = entry["updated_at"];
    rounds.push({
      runId,
      label: runId,
      state: typeof state === "string" ? state : "",
      writtenAt: typeof writtenAt === "string" ? writtenAt : "",
      updatedAt: typeof updatedAt === "string" ? updatedAt : "",
    });
  }
  const current = record["current_run_id"];
  return {
    currentRunId: typeof current === "string" && isSafeRunId(current) ? current : null,
    rounds,
  };
}

/**
 * Create the reader of the progress snapshot.
 *
 * The reader reads files and nothing else. A snapshot that is missing, a
 * snapshot that cannot be read and a snapshot that is not a snapshot all
 * give the board its "没有可用的进度" and the reason of it; none of them
 * gives the board a number that nobody wrote.
 */
export function createProgressReader(options: ProgressReaderOptions): ProgressReader {
  const listDirectory =
    options.readDirectoryEntries ?? (async () => [] as readonly { name: string; mtimeMs: number; size: number }[]);

  /** Read a snapshot text and turn it into a board; never throws. */
  function boardOf(content: string): ProgressReadResult {
    const parsed = parseProgressSnapshotText(content);
    if (!parsed.ok) {
      // The panel fails closed: it says why the snapshot was refused and
      // it never shows a blank page. A snapshot of a version this reader
      // does not know names that version in the reason.
      const reason = progressSnapshotReason(parsed.version);
      return { kind: "unavailable", text: renderProgressUnavailable(reason), reason };
    }
    // One board, two shapes: the structured board and the text that the
    // very same board renders into. The window never has to render it a
    // second time, and the two can never disagree.
    const board = buildProgressBoard(parsed.value);
    return { kind: "ready", text: renderProgressBoard(board), board };
  }

  async function listRounds(projectRoot: string): Promise<ProgressRoundsResult> {
    // The index is the cheap way to learn the rounds: it is one small
    // file. It is read first, and the directory is the fallback for a
    // host that writes only the snapshots of the rounds.
    let index: ProgressRoundIndex | null = null;
    try {
      const content = await options.readTextFile(progressRoundIndexPath(projectRoot));
      if (content !== null) index = parseRoundIndexText(content);
    } catch {
      index = null;
    }
    if (index !== null && index.rounds.length > 0) {
      const rounds = [...index.rounds].sort((left, right) =>
        right.writtenAt.localeCompare(left.writtenAt),
      );
      const currentRunId = await resolveCurrentRunId(projectRoot, rounds, index.currentRunId, options.readTextFile);
      return { kind: "ready", rounds, currentRunId };
    }

    const entries = await listDirectory(progressRoundsDirectory(projectRoot));
    const found: { readonly round: ProgressRoundSummary; readonly mtimeMs: number }[] = [];
    for (const entry of entries) {
      if (!entry.name.endsWith(".json")) continue;
      if (entry.name === "index.json") continue;
      const runId = entry.name.slice(0, entry.name.length - ".json".length);
      if (!isSafeRunId(runId)) continue;
      found.push({
        round: { runId, label: runId, state: "", writtenAt: "", updatedAt: "" },
        mtimeMs: entry.mtimeMs,
      });
    }
    if (found.length === 0) {
      return { kind: "unavailable", reason: PROGRESS_NO_ROUNDS_REASON };
    }
    // The newest file is the newest round: the moment the file was
    // written is the only moment the directory knows.
    found.sort((left, right) => right.mtimeMs - left.mtimeMs);
    const rounds = found.map((entry) => entry.round);
    const currentRunId = await resolveCurrentRunId(projectRoot, rounds, null, options.readTextFile);
    return { kind: "ready", rounds, currentRunId };
  }

  async function readRound(projectRoot: string, runId: string): Promise<ProgressReadResult> {
    // The run id of the window is only ever used to look a round up. An
    // unsafe one is refused here, before any path is built and before
    // any file is read.
    if (!isSafeRunId(runId)) {
      const reason = `这个面板不认识这一轮：${runId}。`;
      return { kind: "unavailable", text: renderProgressUnavailable(reason), reason };
    }
    const path = progressRoundSnapshotPath(projectRoot, runId);
    let content: string | null;
    try {
      content = await options.readTextFile(path);
    } catch {
      const reason = progressProblemReason("unreadable");
      return { kind: "unavailable", text: renderProgressUnavailable(reason), reason };
    }
    if (content === null) {
      const reason = `这一轮的进度快照不在了：${runId}。`;
      return { kind: "unavailable", text: renderProgressUnavailable(reason), reason };
    }
    return boardOf(content);
  }

  return {
    async readProgressForProjectRoot(projectRoot: string): Promise<ProgressReadResult> {
      const path = progressSnapshotPath(projectRoot);
      let content: string | null;
      try {
        content = await options.readTextFile(path);
      } catch {
        const reason = progressProblemReason("unreadable");
        return { kind: "unavailable", text: renderProgressUnavailable(reason), reason };
      }
      if (content === null) {
        // The file of the current round is the authority of the current
        // round, but a host that writes only the rounds still has a
        // current round: the panel reads its snapshot instead of nothing.
        const rounds = await listRounds(projectRoot);
        if (rounds.kind === "ready" && rounds.currentRunId !== null) {
          const round = await readRound(projectRoot, rounds.currentRunId);
          if (round.kind === "ready") return round;
        }
        const reason = progressProblemReason("missing");
        return { kind: "unavailable", text: renderProgressUnavailable(reason), reason };
      }
      return boardOf(content);
    },

    listRoundsForProjectRoot: listRounds,

    readRoundForProjectRoot: readRound,
  };
}

/**
 * The round that runs now.
 *
 * The chain is the chain of the host: the index names it, the pointer of
 * the host names it, and the newest round of the list is it when neither
 * of the two says anything.
 */
async function resolveCurrentRunId(
  projectRoot: string,
  rounds: readonly ProgressRoundSummary[],
  indexRunId: string | null,
  readTextFile: (path: string) => Promise<string | null>,
): Promise<string | null> {
  const known = rounds.some((round) => round.runId === indexRunId);
  if (known && indexRunId !== null) return indexRunId;
  const latest = await latestRunIdWith(readTextFile, projectRoot);
  if (latest !== null && rounds.some((round) => round.runId === latest)) return latest;
  return rounds.length > 0 ? rounds[0]!.runId : null;
}

/**
 * The run id the pointer of the host names.
 *
 * The pointer is written by the host and read by nobody else: the panel
 * only reads it to know which round of the list is the current one.
 */
async function latestRunIdWith(
  readTextFile: (path: string) => Promise<string | null>,
  projectRoot: string,
): Promise<string | null> {
  let content: string | null;
  try {
    content = await readTextFile(progressLatestRoundPath(projectRoot));
  } catch {
    return null;
  }
  if (content === null) return null;
  try {
    const parsed: unknown = JSON.parse(content);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const runId = (parsed as Record<string, unknown>)["run_id"];
    return typeof runId === "string" && isSafeRunId(runId) ? runId : null;
  } catch {
    return null;
  }
}
