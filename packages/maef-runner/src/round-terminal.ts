/**
 * The terminal rows of a round.
 *
 * The real round `meetus-004-r8` of the 2nd of December 2026 stopped in
 * the state `active`: the dispatch of the reviewer stood at `sent`, there
 * was no report, no pause row and no closing row, the isolated instance
 * and the Core were both gone, and there was neither an exit code nor a
 * crash stack. A reader of that round could not tell whether the round
 * was still alive, whether it had ended, or whether it had lost its
 * process -- and the framework wrote **nothing** that says.
 *
 * So the framework writes a row, and it writes it in the directory of the
 * round, whatever happened:
 *
 * - the **state**: `completed`, `failed`, `refused` or `lost`;
 * - **who stopped it**: the host, the work loop, the guard of the binding
 *   of the run, the owner or a missing process;
 * - **whether the round may go on**: `resumable` says it, and it is the
 *   answer to the question a reader asks first;
 * - **what follows by default**: `default_action` names it, and it is
 *   there when the machine has a claim — the round that may go on says
 *   so, and a reader does not have to guess whether the round that
 *   stopped is the round that goes on;
 * - the **reason**: a fixed code when there is one, and the detail in the
 *   words of the host.
 *
 * A round that runs more than once has **more than one row**, and the
 * last row is the state of the round. The rows live in files of their
 * own, so that no row ever replaces another one.
 *
 * That is not a new rule: the interface book already says it ("一行一
 * 终态，不覆盖：同一轮跑两次就有两行，最后一行是这一轮的终态"), and the
 * code did not do it. The real round `meet-us-20261204-5` of the 4th of
 * December 2026 showed the difference: every attempt wrote the **same**
 * file, and the file ended up holding the row of the last attempt only.
 * A reader of that round could not tell what the earlier attempts had
 * said, and the row that was left said `failed` while the ledger of the
 * run said that the round could not go on at all.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The name of the file of the first terminal row inside the directory of the round. */
export const ROUND_TERMINAL_FILE = "terminal-state.json";

/** The prefix of the name of every file of a terminal row. */
export const ROUND_TERMINAL_PREFIX = "terminal-state";

/**
 * The fixed code of the reason of a round that stopped on an upstream fault.
 *
 * A network fault of the machine and an exhausted quota of the plan are
 * faults of the world outside the round: the round is not gone, it may go
 * on where it stopped, and the next round continues it. The code is
 * written here, once, so that the place that writes it and the place that
 * reads it never drift apart.
 */
export const ROUND_TERMINAL_UPSTREAM_FAULT_REASON = "upstream_fault";

/** The state a round may end in. */
export type RoundTerminalState = "completed" | "failed" | "refused" | "lost";

/** One terminal row of a round. */
export interface RoundTerminalRow {
  /** The contract of the row. */
  readonly schema: "maef.round-terminal/0.1.0";
  /** The round this row belongs to. */
  readonly run_id: string;
  /** The state the round ended in. */
  readonly state: RoundTerminalState;
  /** Who stopped the round. */
  readonly who_stopped: string;
  /**
   * Whether the round may be resumed.
   *
   * A round that stopped on an upstream fault — a network fault of the
   * machine, an exhausted quota of the plan — may go on where it stopped:
   * the row says `true` and its reason is `upstream_fault`. A round that
   * ended in `completed` or in `refused` may not go on: the row says
   * `false`.
   */
  readonly resumable: boolean;
  /** The fixed code of the reason, when there is one. */
  readonly reason: string | null;
  /** The detail, in the words of the host. */
  readonly detail: string;
  /** When the row was written. */
  readonly ended_at: string;
  /**
   * The attempt that wrote this row.
   *
   * It is the source of the row: `run` for the attempt that started the
   * round, `resume` for an attempt that continued it. A reader of a round
   * that ran twice needs it to tell the two attempts apart.
   */
  readonly source?: string;
  /**
   * The action that follows by default.
   *
   * It is the named action of the machine: `continue_the_same_round`
   * when the round may go on where it stopped, `open_a_new_round` when
   * one of the three situations allows a new round. A row without this
   * field says nothing about what follows — the machine has no claim.
   */
  readonly default_action?: string;
}

/** The path of the terminal row inside a round directory. */
export function terminalRowPath(roundDir: string): string {
  return join(roundDir, ROUND_TERMINAL_FILE);
}

/**
 * The name of the file of a terminal row that is not the first one.
 *
 * The stamp of the row is in the name, so that the rows of a round can be
 * told apart by looking at the directory alone.
 */
function stampedRowName(endedAt: string, taken: number): string {
  const stamp = endedAt.replace(/[^0-9A-Za-z]+/g, "-").replace(/-+$/, "");
  return taken <= 1
    ? `${ROUND_TERMINAL_PREFIX}.${stamp}.json`
    : `${ROUND_TERMINAL_PREFIX}.${stamp}-${taken}.json`;
}

/**
 * Write the terminal row of a round.
 *
 * The write goes through a temporary file and a rename, so that a crash
 * in the middle of the write leaves the old row and not half of one.
 *
 * The row never replaces another row: the first row of a round keeps the
 * name that the round directory always has, and every later row goes into
 * a file of its own.
 */
export function writeTerminalRow(roundDir: string, row: Omit<RoundTerminalRow, "schema">): string {
  mkdirSync(roundDir, { recursive: true });
  const full: RoundTerminalRow = { schema: "maef.round-terminal/0.1.0", ...row };
  const primary = terminalRowPath(roundDir);
  let file = primary;
  if (existsSync(primary)) {
    let taken = 1;
    let candidate = join(roundDir, stampedRowName(row.ended_at, taken));
    while (existsSync(candidate)) {
      taken += 1;
      candidate = join(roundDir, stampedRowName(row.ended_at, taken));
    }
    file = candidate;
  }
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(full, null, 2)}\n`, "utf8");
  renameSync(temporary, file);
  return file;
}

/**
 * The terminal row of a round, as it is on the disk.
 *
 * A round that has no row is a round that is still running, or a round
 * of a host that was too old to write one. The answer says which.
 */
export function readTerminalRow(file: string): RoundTerminalRow | null {
  if (!existsSync(file)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const state = record["state"];
  if (state !== "completed" && state !== "failed" && state !== "refused" && state !== "lost") {
    return null;
  }
  return {
    schema: "maef.round-terminal/0.1.0",
    run_id: typeof record["run_id"] === "string" ? record["run_id"] : "",
    state,
    who_stopped: typeof record["who_stopped"] === "string" ? record["who_stopped"] : "",
    resumable: record["resumable"] === true,
    reason: typeof record["reason"] === "string" ? record["reason"] : null,
    detail: typeof record["detail"] === "string" ? record["detail"] : "",
    ended_at: typeof record["ended_at"] === "string" ? record["ended_at"] : "",
    ...(typeof record["source"] === "string" ? { source: record["source"] } : {}),
    ...(typeof record["default_action"] === "string" ? { default_action: record["default_action"] } : {}),
  };
}

/**
 * Every terminal row of a round, in the order of the time they were
 * written.
 *
 * The rows of a round that ran more than once are all here: the reader
 * sees what every attempt said, and the last row is the state of the
 * round.
 */
export function readTerminalRows(roundDir: string): RoundTerminalRow[] {
  let names: string[];
  try {
    names = readdirSync(roundDir);
  } catch {
    return [];
  }
  const rows: RoundTerminalRow[] = [];
  for (const name of names) {
    if (!name.startsWith(ROUND_TERMINAL_PREFIX) || !name.endsWith(".json")) continue;
    const row = readTerminalRow(join(roundDir, name));
    if (row !== null) rows.push(row);
  }
  rows.sort((left, right) => {
    if (left.ended_at === right.ended_at) return 0;
    return left.ended_at < right.ended_at ? -1 : 1;
  });
  return rows;
}

/**
 * The last terminal row of a round: the state the round is in.
 *
 * A round without a row has no terminal row: it is still running, or it
 * is a round of a host that was too old to write one.
 */
export function readLatestTerminalRow(roundDir: string): RoundTerminalRow | null {
  const rows = readTerminalRows(roundDir);
  return rows.length === 0 ? null : rows[rows.length - 1]!;
}
