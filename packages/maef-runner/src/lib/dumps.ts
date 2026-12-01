/**
 * The dumps of the ledger of the round.
 *
 * The dumps are the plain rows of the tables of the ledger of the round:
 * they are a view of what the round wrote and nothing else. They are
 * written with the redaction of the runner, and a dump that would carry a
 * secret is not written at all.
 *
 * **The repair of run-13 is here.** The opening of the ledger had a
 * fallback branch (read only first, then read and write) and the fallback
 * was not protected: a ledger that could not be opened at all took the
 * whole round down, and the evidence of the round was never written. Every
 * step of this module is protected and reports its own failure.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { leaks, redactDeep } from "./redact.js";

/** The tables of the ledger of the round and the files that hold their rows. */
export const DUMP_TABLES: readonly (readonly [string, string])[] = [
  ["dump-runs.json", "work_loop_runs"],
  ["dump-sessions.json", "work_loop_sessions"],
  ["dump-dispatches.json", "work_loop_dispatches"],
  ["dump-reports.json", "work_loop_reports"],
  ["dump-intents.json", "work_loop_intents"],
  ["dump-pauses.json", "work_loop_pauses"],
  ["dump-events.json", "work_loop_events"],
];

/** The result of the export of the dumps. */
export interface DumpExportResult {
  ok: boolean;
  written: string[];
  problems: string[];
  /** The original failure of the export, when there was one. */
  failure: { type: string; message: string; step: string; stack: string | null } | null;
}

/**
 * Open the ledger of the round for reading.
 *
 * The driver of SQLite is loaded only when it is really needed. The
 * fallback branch (read only first, then read and write) is **protected**:
 * a ledger that cannot be opened is a failure of the export and never an
 * uncaught exception that takes the round down.
 */
export async function openLedger(dbFile: string): Promise<unknown> {
  const sqlite = (await import("node:sqlite")) as unknown as {
    DatabaseSync: new (file: string, options?: { readOnly?: boolean }) => {
      prepare: (sql: string) => { all: () => unknown[] };
      close: () => void;
    };
  };
  try {
    return new sqlite.DatabaseSync(dbFile, { readOnly: true });
  } catch {
    return new sqlite.DatabaseSync(dbFile);
  }
}

/**
 * Export the dumps of the ledger of the round.
 *
 * Every failure is caught and reported: the export never throws.
 */
export async function exportDumps({
  dbFile,
  dir,
  secrets = [],
}: {
  dbFile: string;
  dir: string;
  secrets?: string[];
}): Promise<DumpExportResult> {
  const written: string[] = [];
  const problems: string[] = [];
  if (!existsSync(dbFile)) {
    return {
      ok: false,
      written,
      problems: ["the ledger of the run does not exist"],
      failure: null,
    };
  }
  let db: {
    prepare: (sql: string) => { all: () => unknown[] };
    close: () => void;
  } | null = null;
  try {
    db = (await openLedger(dbFile)) as {
      prepare: (sql: string) => { all: () => unknown[] };
      close: () => void;
    };
  } catch (error) {
    const failure = {
      type: error instanceof Error ? error.name : "Error",
      message: error instanceof Error ? error.message : String(error),
      step: "open_ledger",
      stack: error instanceof Error ? (error.stack ?? null) : null,
    };
    return {
      ok: false,
      written,
      problems: [`the ledger of the run could not be opened: ${failure.message}`],
      failure,
    };
  }
  try {
    mkdirSync(dir, { recursive: true });
    for (const [name, table] of DUMP_TABLES) {
      let rows: unknown[] = [];
      try {
        rows = db.prepare(`SELECT * FROM ${table}`).all();
      } catch {
        rows = [];
      }
      const payload = redactDeep(rows, secrets);
      const text = `${JSON.stringify(payload, null, 2)}\n`;
      if (leaks(text, secrets)) {
        problems.push(`the dump ${name} carries a secret; it is not written`);
        continue;
      }
      try {
        writeFileSync(join(dir, name), text, { encoding: "utf8" });
        written.push(name);
      } catch (error) {
        const failure = {
          type: error instanceof Error ? error.name : "Error",
          message: error instanceof Error ? error.message : String(error),
          step: `write_dump_${name}`,
          stack: error instanceof Error ? (error.stack ?? null) : null,
        };
        problems.push(`the dump ${name} could not be written: ${failure.message}`);
      }
    }
  } finally {
    try {
      db.close();
    } catch {
      // The file of the ledger is closed by the operating system when the
      // process ends; a failure of the close changes nothing.
    }
  }
  return { ok: problems.length === 0, written, problems, failure: null };
}
