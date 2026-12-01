import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { readRoundReport, renderRoundReport } from "../src/report.js";
import { makeRoundFixture } from "./helpers.js";

function ledger(file: string): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE work_loop_runs (run_id TEXT, state TEXT, budget_total INTEGER, budget_consumed INTEGER, budget_reserved INTEGER);
    CREATE TABLE work_loop_dispatches (run_id TEXT, status TEXT);
    CREATE TABLE work_loop_reports (run_id TEXT, role TEXT, body TEXT);
    CREATE TABLE work_loop_intents (run_id TEXT);
    INSERT INTO work_loop_runs VALUES ('run-real-1', 'completed', 14, 6, 0);
    INSERT INTO work_loop_dispatches VALUES ('run-real-1', 'completed'), ('run-real-1', 'unknown');
    INSERT INTO work_loop_intents VALUES ('run-real-1');
  `);
  return db;
}
const digest = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");

describe("fixed read-only round closure report", () => {
  it("reports the ledger counts without task text, approval, credentials, ledger or task writes", () => {
    const f = makeRoundFixture({ twoRoots: true });
    try {
      const db = ledger(f.paths.dbFile);
      const insert = db.prepare("INSERT INTO work_loop_reports VALUES (?, ?, ?)");
      insert.run("run-real-1", "builder", JSON.stringify({ outcome: "delivered", summary: "PRIVATE_REPORT_TEXT" }));
      insert.run("run-real-1", "guardian", JSON.stringify({ outcome: "approved" }));
      insert.run("unrelated", "guardian", JSON.stringify({ outcome: "approved" }));
      db.close();
      const before = digest(f.paths.dbFile);
      const taskBefore = digest(f.taskInputFile);
      const report = readRoundReport({ specFile: f.specFile });
      expect(report.ok).toBe(true);
      expect(report.budget).toEqual({ total: 14, consumed: 6, reserved: 0 });
      expect(report.dispatches).toEqual({ total: 2, completed: 1, failed: 0, rejected: 0, unresolved: 1 });
      expect(report.reports).toEqual({ total: 2, builder_delivered: 1, guardian_approved: 1, unknown: 0 });
      expect(report.intents).toBe(1);
      expect(report.acceptance).toBe("not_assessed");
      expect(JSON.stringify(report)).not.toContain("PRIVATE_REPORT_TEXT");
      expect(renderRoundReport(report)).toContain("不是人工验收");
      expect(digest(f.paths.dbFile)).toBe(before);
      expect(digest(f.taskInputFile)).toBe(taskBefore);
      expect(existsSync(f.ledgerFile)).toBe(false);
    } finally { f.cleanup(); }
  });

  it("does not create a missing database or spend an attempt", () => {
    const f = makeRoundFixture();
    try {
      expect(readRoundReport({ specFile: f.specFile }).problem).toBe("missing_ledger");
      expect(existsSync(f.paths.dbFile)).toBe(false);
      expect(existsSync(f.ledgerFile)).toBe(false);
    } finally { f.cleanup(); }
  });

  it("refuses ambiguous runs instead of silently choosing the latest, and filters an explicit ID", () => {
    const f = makeRoundFixture();
    try {
      const db = ledger(f.paths.dbFile);
      db.exec("INSERT INTO work_loop_runs VALUES ('run-other', 'paused', 9, 2, 0)");
      db.close();
      expect(readRoundReport({ specFile: f.specFile }).problem).toBe("ambiguous_run");
      const report = readRoundReport({ specFile: f.specFile, runId: "run-other" });
      expect(report.state).toBe("paused");
      expect(report.dispatches.total).toBe(0);
      expect(report.acceptance).toBe("not_assessed");
      expect(readRoundReport({ specFile: f.specFile, runId: "absent" }).problem).toBe("run_not_found");
    } finally { f.cleanup(); }
  });

  it("counts malformed reports as unknown and never echoes them or database errors", () => {
    const f = makeRoundFixture();
    try {
      const db = ledger(f.paths.dbFile);
      db.prepare("INSERT INTO work_loop_reports VALUES ('run-real-1', 'guardian', ?)").run("private-malformed-text");
      db.close();
      const report = readRoundReport({ specFile: f.specFile });
      expect(report.ok).toBe(true);
      expect(report.reports.unknown).toBe(1);
      expect(JSON.stringify(report)).not.toContain("private-malformed-text");
      writeFileSync(f.paths.dbFile, "private-corrupt-database-text");
      const bad = readRoundReport({ specFile: f.specFile });
      expect(bad.problem).toBe("unreadable_ledger");
      expect(JSON.stringify(bad)).not.toContain("private-corrupt");
    } finally { f.cleanup(); }
  });

  it("does not turn malformed counts or unknown states into a successful completed run", () => {
    const f = makeRoundFixture();
    try {
      const db = ledger(f.paths.dbFile);
      db.exec("UPDATE work_loop_runs SET state = 'private-state-text'");
      expect(readRoundReport({ specFile: f.specFile }).state).toBe("unknown");
      db.exec("UPDATE work_loop_runs SET budget_total = -1");
      db.close();
      expect(readRoundReport({ specFile: f.specFile }).problem).toBe("unreadable_ledger");
    } finally { f.cleanup(); }
  });
});
