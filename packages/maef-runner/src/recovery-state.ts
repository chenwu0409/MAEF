/** Fixed read-only recovery lookup. Never guesses a latest run or creates a store. */
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function readRecoveryRun(file: string): Record<string, unknown> | null {
  if (!existsSync(file)) return null;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.exec("BEGIN");
    const rows = db
      .prepare("SELECT run_id, state, deadline_at, budget_total FROM work_loop_runs LIMIT 2")
      .all();
    return rows.length === 1 ? { ...rows[0] } : null;
  } catch {
    return null;
  } finally { db?.close(); }
}

/**
 * The decisions of a human that the ledger has already consumed.
 *
 * The decision of a human about a dispatch whose outcome the host does not
 * know is consumed **once**: the ledger writes the event
 * `dispatch.released` when it consumes it, and that event is the proof.
 *
 * A second submission of the same decision is refused by the host, and
 * this is the reading that lets it refuse: the host reads the ledger of
 * the run before it starts anything and sees that the decision was
 * consumed already.
 *
 * The reading never guesses: a ledger that holds no such event holds no
 * consumed decision, and a ledger that cannot be read at all holds no
 * proof of one.
 */
export function readConsumedDecisions(file: string, runId: string): string[] {
  if (!existsSync(file)) return [];
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.exec("BEGIN");
    const rows = db
      .prepare(
        "SELECT detail FROM work_loop_events WHERE run_id = ? AND kind = 'dispatch.released'",
      )
      .all(runId) as { detail: string }[];
    const consumed: string[] = [];
    for (const row of rows) {
      try {
        const detail = JSON.parse(String(row.detail)) as Record<string, unknown>;
        const id = detail["dispatch_id"];
        if (typeof id === "string" && id !== "" && !consumed.includes(id)) consumed.push(id);
      } catch {
        // An event that is not a row of decisions is not a proof of one.
      }
    }
    return consumed;
  } catch {
    return [];
  } finally { db?.close(); }
}
