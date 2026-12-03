import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { makeRoundFixture } from "../../maef-runner/tests/helpers.js";

const cli = resolve("packages/maef-cli/dist/cli.js");

/**
 * The environment of a caller of the framework.
 *
 * `work-loop prepare` is a low-level entry: it refuses a caller that
 * reaches for it from the outside. This test is the framework itself
 * (it prepares the materials of a round to read the report of it), so
 * it says who it is.
 */
function internalEnv(): NodeJS.ProcessEnv {
  return { ...process.env, MAEF_FRAMEWORK_INTERNAL: "1" };
}

describe("compiled report command (no provider or Core)", () => {
  it("prints the existing ledger in JSON and text without an approval or new run", () => {
    const f = makeRoundFixture();
    try {
      mkdirSync(dirname(f.paths.dbFile), { recursive: true });
      const db = new DatabaseSync(f.paths.dbFile);
      db.exec(`
        CREATE TABLE work_loop_runs (run_id TEXT, state TEXT, budget_total INTEGER, budget_consumed INTEGER, budget_reserved INTEGER);
        INSERT INTO work_loop_runs VALUES ('run-cli-report', 'paused', 9, 6, 0);
        CREATE TABLE work_loop_dispatches (run_id TEXT, status TEXT);
        INSERT INTO work_loop_dispatches VALUES ('run-cli-report', 'rejected');
        CREATE TABLE work_loop_reports (run_id TEXT, role TEXT, body TEXT);
        CREATE TABLE work_loop_intents (run_id TEXT);
      `);
      db.close();
      const args = [cli, "work-loop", "report", "--spec", f.specFile];
      const report = JSON.parse(execFileSync(process.execPath, [...args, "--format", "json"], { encoding: "utf8", timeout: 20_000 }));
      expect(report.state).toBe("paused");
      expect(report.dispatches.rejected).toBe(1);
      expect(report.acceptance).toBe("not_assessed");
      expect(execFileSync(process.execPath, args, { encoding: "utf8", timeout: 20_000 })).toContain("已暂停");
    } finally { f.cleanup(); }
  });

  it("returns usage errors and a missing-ledger refusal without falling into execution", () => {
    const invoke = (args: string[]) => spawnSync(process.execPath, [cli, "work-loop", "report", ...args], { encoding: "utf8", timeout: 20_000 });
    expect(invoke([]).status).toBe(2);
    const f = makeRoundFixture();
    try {
      expect(invoke(["--spec", f.specFile, "--format", "invalid"]).status).toBe(2);
      expect(invoke(["--spec", f.specFile, "--run-id"]).status).toBe(2);
      const absent = invoke(["--spec", f.specFile, "--format", "json"]);
      expect(absent.status).toBe(3);
      expect(JSON.parse(absent.stdout).problem).toBe("missing_ledger");
    } finally { f.cleanup(); }
  });

  it("prepares frozen task material through the compiled CLI without starting a team or issuing approval", () => {
    const f = makeRoundFixture();
    try {
      const text = execFileSync(process.execPath, [cli, "work-loop", "prepare", "--spec", f.specFile, "--request", f.taskInputFile, "--provider", "minimax-cn-coding-plan-go", "--model", "fixture-model", "--choice-source", "synthetic-owner-reply"], { encoding: "utf8", timeout: 20_000, env: internalEnv() });
      const prepared = JSON.parse(text);
      expect(prepared.ok).toBe(true);
      expect(prepared.approval_created).toBe(false);
      expect(prepared.package_digest).toMatch(/^[a-f0-9]{64}$/);
      const refused = spawnSync(process.execPath, [cli, "work-loop", "run", "--spec", f.specFile, "--approval", f.approvalFile], { encoding: "utf8", timeout: 20_000 });
      expect(refused.status).toBe(3);
      expect(JSON.parse(refused.stdout).code).toBe("MAEFRUN-WORKFLOW-001");
    } finally { f.cleanup(); }
  });

  it("asks without a selection, and shares only explicitly remembered choices across CLI processes", () => {
    const f = makeRoundFixture({ twoRoots: true });
    const invoke = (args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 20_000, env: internalEnv() });
    try {
      const prepareArgs = ["work-loop", "prepare", "--spec", f.specFile, "--request", f.taskInputFile];
      const first = invoke(prepareArgs);
      expect(first.status).toBe(3);
      expect(JSON.parse(first.stdout).problem).toBe("model_selection_required");
      expect(invoke([...prepareArgs, "--provider", "minimax-cn-coding-plan-go", "--model", "fixture-model", "--choice-source", "synthetic-owner-reply", "--remember-model"]).status).toBe(0);
      const paths = ["--project-root", f.projectDir, "--framework-root", f.frameworkDir];
      const status = JSON.parse(invoke(["model", "status", ...paths]).stdout);
      expect(status.requires_confirmation).toBe(false);
      expect(status.roles.builder.model_id).toBe("fixture-model");
      expect(JSON.parse(invoke(["model", "forget", ...paths]).stdout).requires_confirmation).toBe(true);
      expect(JSON.parse(invoke(["model", "status", ...paths]).stdout).requires_confirmation).toBe(true);
    } finally { f.cleanup(); }
  });
  it("accepts a role selection file and reuses its three separate choices in a new CLI process", () => {
    const f = makeRoundFixture({ twoRoots: true });
    try {
      const roles = {
        orchestrator: { provider_id: "minimax-cn-coding-plan-go", model_id: "reasoning-model" },
        builder: { provider_id: "minimax-cn-coding-plan-go", model_id: "coding-model" },
        guardian: { provider_id: "minimax-cn-coding-plan", model_id: "review-model" },
      };
      const file = resolve(f.root, "role-models.json"); writeFileSync(file, JSON.stringify(roles));
      const result = spawnSync(process.execPath, [cli, "work-loop", "prepare", "--spec", f.specFile,
        "--request", f.taskInputFile, "--role-models", file, "--choice-source", "synthetic-cli-owner-reply", "--remember-model"], { encoding: "utf8", timeout: 20_000, env: internalEnv() });
      expect(result.status).toBe(0); expect(JSON.parse(result.stdout).model_selection.roles).toEqual(roles);
      const next = spawnSync(process.execPath, [cli, "model", "status", "--project-root", f.projectDir, "--framework-root", f.frameworkDir], { encoding: "utf8", timeout: 20_000 });
      expect(next.status).toBe(0); expect(JSON.parse(next.stdout).roles).toEqual(roles);
    } finally { f.cleanup(); }
  });

});
