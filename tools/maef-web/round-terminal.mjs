/**
 * The terminal rows of a round, read from the disk.
 *
 * A round that ends writes a row of its own into the directory of the
 * round: the state it ended in, who stopped it, whether it may go on,
 * and the reason. The rows are never overwritten — a round that ran twice
 * has two rows, and the last one is the state of the round.
 *
 * The panel used to read only the ledger of the round, and the ledger
 * has no column for the end of a round: a round that ended with its
 * process lost kept the state `active` in the ledger, so the panel
 * showed an **ended** round as "suspected stuck". The rows are what
 * says that the round is over, and this module is what reads them.
 *
 * The reader here mirrors the reader of the runner
 * (`packages/maef-runner/src/round-terminal.ts`), which writes the rows.
 * The panel is plain JavaScript and cannot import the runner, so the
 * two are kept in step by a test that compares the words they accept
 * (`tests/maef-web/round-terminal.test.ts`).
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** The name of the file of the first terminal row inside the directory of the round. */
export const ROUND_TERMINAL_FILE = "terminal-state.json";

/** The prefix of the name of every file of a terminal row. */
export const ROUND_TERMINAL_PREFIX = "terminal-state";

/**
 * One terminal row of a round, as it is on the disk.
 *
 * A file that cannot be read, or that does not hold a row, is not a
 * row: the reader answers null, and the caller falls back to what the
 * ledger says.
 */
export function readTerminalRow(file) {
  if (!existsSync(file)) return null;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed;
  const state = record.state;
  if (typeof state !== "string" || state.trim() === "") return null;
  return {
    state,
    run_id: typeof record.run_id === "string" ? record.run_id : "",
    who_stopped: typeof record.who_stopped === "string" ? record.who_stopped : "",
    resumable: record.resumable === true,
    reason: typeof record.reason === "string" ? record.reason : null,
    detail: typeof record.detail === "string" ? record.detail : "",
    ended_at: typeof record.ended_at === "string" ? record.ended_at : "",
    source: typeof record.source === "string" ? record.source : null,
    default_action: typeof record.default_action === "string" ? record.default_action : null,
  };
}

/**
 * Every terminal row of a round, in the order of the time they were
 * written. The last row is the state of the round.
 */
export function readTerminalRows(roundDir) {
  let names;
  try {
    names = readdirSync(roundDir);
  } catch {
    return [];
  }
  const rows = [];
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
 * A round without a row is a round that is still running, or a round of
 * a host that was too old to write one.
 */
export function readLatestTerminalRow(roundDir) {
  const rows = readTerminalRows(roundDir);
  return rows.length === 0 ? null : rows[rows.length - 1];
}
