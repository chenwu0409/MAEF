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
