/**
 * A decision of a human is consumed once.
 *
 * The real round `meet-us-20261204-5` of the 4th of December 2026 showed
 * what happens when it is not: the second submission of the same decision
 * was not refused. The ledger only wrote "this time no decision of a
 * human is needed", the round went on, and the command ended with the
 * code 1 -- so a reader could not tell a refusal from a round that
 * simply did not finish.
 *
 * The host reads the ledger of the run before it starts anything, and
 * these tests watch it do that:
 *
 * - a decision that was consumed already is refused **there and then**,
 *   with the code 3 and the reason that names the consumption;
 * - the refusal leaves a trace: the row of the round says that the
 *   attempt was refused and why;
 * - the counts of the run do not move: the refusal costs the round
 *   nothing and settles nothing;
 * - a decision that was not consumed yet goes on.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { packageDigest } from "../src/digest.js";
import { attemptLedgerPayload } from "../src/lib/attempt-ledger.js";
import { SAFETY_CODES } from "../src/lib/contract.js";
import { readTerminalRows } from "../src/round-terminal.js";
import { resumeRound } from "../src/resume.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

/** The dispatch whose decision the fixture consumed already. */
const CONSUMED_DISPATCH = "dsp_already_consumed";

/**
 * The ledger of a run that waits for a human.
 *
 * The run is paused, and the decision about one dispatch was consumed
 * already: the ledger holds the event `dispatch.released` that is the
 * proof of it.
 */
function writeLedgerOfWaitingRun(dbFile: string, runId: string): void {
  mkdirSync(dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS work_loop_runs (
        run_id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        deadline_at TEXT NOT NULL,
        budget_total INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS work_loop_events (
        run_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (run_id, seq)
      );
    `);
    db.prepare(
      `INSERT OR REPLACE INTO work_loop_runs (run_id, state, deadline_at, budget_total) VALUES (?, ?, ?, ?)`,
    ).run(runId, "paused", "2026-11-19T12:00:00.000Z", 12);
    db.prepare(
      `INSERT INTO work_loop_events (run_id, seq, kind, detail, created_at) VALUES (?, ?, ?, ?, ?)`,
    ).run(
      runId,
      1,
      "dispatch.released",
      JSON.stringify({
        dispatch_id: CONSUMED_DISPATCH,
        target_role: "orchestrator",
        note: "负责人决定：接受并接续这一轮",
      }),
      "2026-11-19T09:30:00.000Z",
    );
  } finally {
    db.close();
  }
}

/** The counts of the run, as a reader of the ledger sees them. */
function countsOfRun(dbFile: string, runId: string): { events: number; budget: number } {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const events = db
      .prepare("SELECT COUNT(*) AS n FROM work_loop_events WHERE run_id = ?")
      .get(runId) as { n: number };
    const run = db
      .prepare("SELECT budget_total FROM work_loop_runs WHERE run_id = ?")
      .get(runId) as { budget_total: number };
    return { events: Number(events.n), budget: Number(run.budget_total) };
  } finally {
    db.close();
  }
}

describe("a decision of a human is consumed once", () => {
  it("refuses the second submission of the same decision and leaves the run where it was", async () => {
    const fixture = makeRoundFixture();
    try {
      mkdirSync(dirname(fixture.ledgerFile), { recursive: true });
      writeFileSync(
        fixture.ledgerFile,
        `${JSON.stringify(
          attemptLedgerPayload({
            packageDigest: packageDigest(fixture.spec, fixture.specFile),
            approvedBy: "the owner of the fixture",
            approvedAt: "2026-11-19T09:00:00.000Z",
            reservedAt: "2026-11-19T09:30:00.000Z",
            acceptedRisks: fixture.spec.accepted_risks,
            acceptedDependencyException: fixture.spec.accepted_dependency_exception,
          }),
          null,
          2,
        )}\n`,
        { encoding: "utf8" },
      );
      const runId = fixture.spec.run_id;
      writeLedgerOfWaitingRun(fixture.paths.dbFile, runId);
      const before = countsOfRun(fixture.paths.dbFile, runId);

      const outcome = await resumeRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        note: "负责人决定：接受并接续这一轮",
        env: runnerEnv(),
        deps: runnerDeps({
          readRunOf: async () => ({
            run_id: runId,
            state: "paused",
            deadline_at: "2026-11-19T12:00:00.000Z",
            budget_total: 12,
          }),
        }) as never,
        releaseDispatchId: CONSUMED_DISPATCH,
      });

      // The refusal: the code 3, and the reason that names the
      // consumption.
      expect(outcome.refused).toBe(true);
      expect(outcome.exitCode).toBe(3);
      expect(outcome.code).toBe(SAFETY_CODES.resume_decision_consumed);
      expect(outcome.reason).toContain("already consumed");
      expect(outcome.steps.find((step) => step.name === "check_release_decision")?.ok).toBe(false);

      // The trace: the row of the round says that the attempt was refused
      // and why.
      const rows = readTerminalRows(fixture.paths.roundRoot);
      const refused = rows.find((row) => row.state === "refused");
      expect(refused?.reason).toBe(SAFETY_CODES.resume_decision_consumed);
      expect(refused?.resumable).toBe(true);

      // The counts of the run did not move.
      const after = countsOfRun(fixture.paths.dbFile, runId);
      expect(after).toEqual(before);
    } finally {
      fixture.cleanup();
    }
  });

  it("lets a decision that was not consumed yet go on", async () => {
    const fixture = makeRoundFixture();
    try {
      mkdirSync(dirname(fixture.ledgerFile), { recursive: true });
      writeFileSync(
        fixture.ledgerFile,
        `${JSON.stringify(
          attemptLedgerPayload({
            packageDigest: packageDigest(fixture.spec, fixture.specFile),
            approvedBy: "the owner of the fixture",
            approvedAt: "2026-11-19T09:00:00.000Z",
            reservedAt: "2026-11-19T09:30:00.000Z",
            acceptedRisks: fixture.spec.accepted_risks,
            acceptedDependencyException: fixture.spec.accepted_dependency_exception,
          }),
          null,
          2,
        )}\n`,
        { encoding: "utf8" },
      );
      const runId = fixture.spec.run_id;
      // The same ledger of a waiting run, but without the proof that a
      // decision was consumed.
      writeLedgerOfWaitingRun(fixture.paths.dbFile, runId);
      const db = new DatabaseSync(fixture.paths.dbFile);
      try {
        db.prepare("DELETE FROM work_loop_events WHERE kind = 'dispatch.released'").run();
      } finally {
        db.close();
      }

      const outcome = await resumeRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        note: "负责人决定：接受并接续这一轮",
        env: runnerEnv(),
        deps: runnerDeps({
          readRunOf: async () => ({
            run_id: runId,
            state: "paused",
            deadline_at: "2026-11-19T12:00:00.000Z",
            budget_total: 12,
          }),
        }) as never,
        releaseDispatchId: CONSUMED_DISPATCH,
      });

      expect(outcome.refused).toBe(false);
      expect(outcome.steps.find((step) => step.name === "check_release_decision")?.ok).toBe(true);
      expect(outcome.exitCode).toBe(0);
    } finally {
      fixture.cleanup();
    }
  });
});
