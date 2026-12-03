/**
 * The terminal row of a round.
 *
 * The real round `meetus-004-r8` of the 2nd of December 2026 stopped in
 * the state `active`: the dispatch of the reviewer stood at `sent`, there
 * was no report, no pause row and no closing row, the isolated instance
 * and the Core were both gone, and there was neither an exit code nor a
 * crash stack. A reader of that round could not tell whether the round
 * was still alive, whether it had ended, or whether it had lost its
 * process -- and the framework wrote **nothing** that says.
 *
 * So the framework writes one row, and it writes it in the directory of
 * the round, whatever happened:
 *
 * - the **state**: `completed`, `failed`, `refused` or `lost`;
 * - **who stopped it**: the host, the work loop, the owner or a missing
 *   process;
 * - **whether the round may go on**: `resumable` says it, and it is the
 *   answer to the question a reader asks first;
 * - the **reason**: a fixed code when there is one, and the detail in
 *   the words of the host.
 *
 * The row is written before the evidence of the round and it is never
 * replaced: a round that ran twice has two rows, and the last one is the
 * state of the round.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The name of the file of the terminal row inside the directory of the round. */
export const ROUND_TERMINAL_FILE = "terminal-state.json";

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
  /** Whether the round may be resumed. */
  readonly resumable: boolean;
  /** The fixed code of the reason, when there is one. */
  readonly reason: string | null;
  /** The detail, in the words of the host. */
  readonly detail: string;
  /** When the row was written. */
  readonly ended_at: string;
}

/** The path of the terminal row inside a round directory. */
export function terminalRowPath(roundDir: string): string {
  return join(roundDir, ROUND_TERMINAL_FILE);
}

/**
 * Write the terminal row of a round.
 *
 * The write goes through a temporary file and a rename, so that a crash
 * in the middle of the write leaves the old row and not half of one.
 */
export function writeTerminalRow(roundDir: string, row: Omit<RoundTerminalRow, "schema">): string {
  const file = terminalRowPath(roundDir);
  mkdirSync(dirname(file), { recursive: true });
  const full: RoundTerminalRow = { schema: "maef.round-terminal/0.1.0", ...row };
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
  };
}
