import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as runner from "../../maef-runner/dist/index.js";
import { makeRoundFixture, fixtureModelChoice } from "../../maef-runner/tests/helpers.js";
import { runRoundCommand, resumeRoundCommand } from "../src/round-commands.js";

vi.mock("../../maef-runner/dist/index.js", async (original) => {
  const actual = await original<typeof runner>();
  return { ...actual, runRound: vi.fn(actual.runRound), resumeRound: vi.fn(actual.resumeRound) };
});
afterEach(() => { vi.clearAllMocks(); });

function outcome(overrides: Partial<runner.RunOutcome> = {}): runner.RunOutcome {
  return {
    ok: true, refused: false, reason: null, code: null, mode: "run", run_id: "round_test",
    package_digest: "fixture", steps: [], evidence: {}, file: "fixture-evidence.json",
    dumps: [], failures: [], violations: [], exitCode: 0, ...overrides,
  };
}

describe("the fixed startup and closure path", () => {
  it("refuses unprepared input before invoking the runner", async () => {
    const f = makeRoundFixture();
    try {
      const result = await runRoundCommand({ specFile: f.specFile, approvalFile: f.approvalFile });
      expect(result.exitCode).toBe(3);
      expect(result.answer.code).toBe("MAEFRUN-WORKFLOW-001");
      expect(runner.runRound).not.toHaveBeenCalled();
    } finally { f.cleanup(); }
  });

  it("automatically writes a fresh summary after completion and again after resume, without marking acceptance", async () => {
    const f = makeRoundFixture();
    try {
      const prepared = runner.prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      mkdirSync(dirname(f.paths.dbFile), { recursive: true });
      const db = new DatabaseSync(f.paths.dbFile);
      db.exec(`
        CREATE TABLE work_loop_runs (run_id TEXT, state TEXT, budget_total INTEGER, budget_consumed INTEGER, budget_reserved INTEGER);
        INSERT INTO work_loop_runs VALUES ('run_closure', 'completed', 9, 5, 0);
        CREATE TABLE work_loop_dispatches (run_id TEXT, status TEXT);
        CREATE TABLE work_loop_reports (run_id TEXT, role TEXT, body TEXT);
        CREATE TABLE work_loop_intents (run_id TEXT);
      `);
      db.close();
      vi.mocked(runner.runRound).mockResolvedValueOnce(outcome({ package_digest: prepared.package_digest }));
      vi.mocked(runner.resumeRound).mockResolvedValueOnce(outcome({ mode: "resume", package_digest: prepared.package_digest }));
      const first = await runRoundCommand({ specFile: prepared.spec_file!, approvalFile: "fixture-approved-by-test" });
      const second = await resumeRoundCommand({ specFile: prepared.spec_file!, approvalFile: "fixture-approved-by-test", note: "fixture continue" });
      expect(first.exitCode).toBe(0);
      expect(second.exitCode).toBe(0);
      expect(first.answer.closure!.file).not.toBe(second.answer.closure!.file);
      const saved = JSON.parse(readFileSync(first.answer.closure!.file!, "utf8"));
      expect(saved.report.acceptance).toBe("not_assessed");
      expect(saved.report.budget.consumed).toBe(5);
    } finally { f.cleanup(); }
  });

  it("does not create summary artifacts for a pre-start refusal, and never hides a failed round", async () => {
    const f = makeRoundFixture();
    try {
      const prepared = runner.prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      vi.mocked(runner.runRound).mockResolvedValueOnce(outcome({ refused: true, ok: false, exitCode: 3, file: null, reason: "fixture refusal" }));
      const refusal = await runRoundCommand({ specFile: prepared.spec_file!, approvalFile: "test-only" });
      expect(refusal.exitCode).toBe(3);
      expect(refusal.answer.closure).toBeUndefined();
      vi.mocked(runner.runRound).mockResolvedValueOnce(outcome({ ok: false, exitCode: 1, reason: "fixture failed", package_digest: prepared.package_digest }));
      const failed = await runRoundCommand({ specFile: prepared.spec_file!, approvalFile: "test-only" });
      expect(failed.exitCode).toBe(1);
      expect(failed.answer.reason).toBe("fixture failed");
      expect(failed.answer.closure!.report.problem).toBe("missing_ledger");
    } finally { f.cleanup(); }
  });

  it("refuses to write automatic closure through material changed during the round", async () => {
    const f = makeRoundFixture();
    try {
      const prepared = runner.prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      vi.mocked(runner.runRound).mockImplementationOnce(async () => {
        writeFileSync(prepared.spec_file!, "{}");
        return outcome({ package_digest: prepared.package_digest });
      });
      const result = await runRoundCommand({ specFile: prepared.spec_file!, approvalFile: "test-only" });
      expect(result.exitCode).toBe(1);
      expect(result.answer.closure!.problem).toBe("closure_write_failed");
      expect(result.answer.closure!.file).toBeNull();
    } finally { f.cleanup(); }
  });
});
