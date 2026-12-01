import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { makeRoundFixture } from "../../maef-runner/tests/helpers.js";

const cli = resolve("packages/maef-cli/dist/cli.js");

function ledgerWithPause(dbFile: string): void {
  mkdirSync(dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec(`
    CREATE TABLE work_loop_runs (run_id TEXT, state TEXT, budget_total INTEGER, budget_consumed INTEGER, budget_reserved INTEGER);
    INSERT INTO work_loop_runs VALUES ('run-cli-control', 'paused', 9, 4, 0);
    CREATE TABLE work_loop_dispatches (run_id TEXT, status TEXT);
    INSERT INTO work_loop_dispatches VALUES ('run-cli-control', 'rejected');
    CREATE TABLE work_loop_reports (run_id TEXT, role TEXT, body TEXT);
    CREATE TABLE work_loop_intents (run_id TEXT);
    CREATE TABLE work_loop_pauses (run_id TEXT, reason TEXT, created_at TEXT);
    INSERT INTO work_loop_pauses VALUES ('run-cli-control', 'policy_violation', '2026-01-01T00:00:00Z');
  `);
  db.close();
}

/** A trusted root of the host: the approvals live under it. */
function trustedRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "maef-trust-root-"));
  // The trusted root holds the contract of the spec of a round as well.
  const schemas = join(root, "schemas");
  mkdirSync(schemas, { recursive: true });
  for (const name of readdirSync(resolve("schemas"))) {
    if (!name.endsWith(".json")) continue;
    writeFileSync(join(schemas, name), readFileSync(join(resolve("schemas"), name), "utf8"), "utf8");
  }
  mkdirSync(join(root, "docs", "approvals"), { recursive: true });
  return root;
}

describe("the build-control command (no provider and no new run)", () => {
  it("reports the narrowed state of the bound round", () => {
    const f = makeRoundFixture();
    try {
      ledgerWithPause(f.paths.dbFile);
      const out = execFileSync(process.execPath, [cli, "build-control", "report", "--spec", f.specFile], { encoding: "utf8", timeout: 30_000 });
      const answer = JSON.parse(out);
      expect(answer.ok).toBe(true);
      expect(answer.run_id).toBe("run-cli-control");
      expect(answer.state).toBe("paused");
      expect(answer.next).toBe("request_continue_decision");
      expect(answer.budget).toEqual({ total: 9, consumed: 4, reserved: 0 });
      expect(out).not.toContain("policy_violation");
    } finally { f.cleanup(); }
  });

  it("writes a draft of the decision that carries the binding and no approval", () => {
    const f = makeRoundFixture();
    try {
      ledgerWithPause(f.paths.dbFile);
      const outFile = resolve(f.root, "draft.json");
      const out = execFileSync(process.execPath, [cli, "build-control", "decision-draft", "--spec", f.specFile, "--out", outFile], { encoding: "utf8", timeout: 30_000 });
      const answer = JSON.parse(out);
      expect(answer.ok).toBe(true);
      expect(answer.draft.status).toBe("draft");
      expect(answer.draft.scope).toBe("run-cli-control");
      expect(answer.draft.run_id).toBe("run-cli-control");
      expect(answer.draft.package_digest).toMatch(/^[a-f0-9]{64}$/);
      expect(answer.draft.answer_source).toBe("");
      expect(answer.draft.note).toBe("");
      expect(answer.draft.approved_by).toBe("");
      expect(answer.draft.scope_facts).toBeTruthy();
    } finally { f.cleanup(); }
  });

  it("never overwrites what is already there with a draft", () => {
    const f = makeRoundFixture();
    try {
      ledgerWithPause(f.paths.dbFile);
      const outFile = resolve(f.root, "existing.json");
      writeFileSync(outFile, "{\"status\":\"approved\"}\n", "utf8");
      const refused = spawnSync(process.execPath, [cli, "build-control", "decision-draft", "--spec", f.specFile, "--out", outFile], { encoding: "utf8", timeout: 30_000 });
      expect(refused.status).toBe(3);
      expect(JSON.parse(refused.stdout).ok).toBe(false);
      expect(readFileSync(outFile, "utf8")).toBe("{\"status\":\"approved\"}\n");
    } finally { f.cleanup(); }
  });

  it("refuses a request that tries to choose the approval source", () => {
    const f = makeRoundFixture();
    try {
      ledgerWithPause(f.paths.dbFile);
      const refused = spawnSync(process.execPath, [cli, "build-control", "resume", "--spec", f.specFile, "--decision", "draft", "--approvals-dir", f.root], { encoding: "utf8", timeout: 30_000 });
      expect(refused.status).toBe(2);
      expect(refused.stderr).toContain("cannot be chosen by the request");
    } finally { f.cleanup(); }
  });

  it("refuses a continue whose decision is a draft and runs nothing", () => {
    const f = makeRoundFixture();
    try {
      ledgerWithPause(f.paths.dbFile);
      const root = trustedRoot();
      const outFile = resolve(f.root, "draft.json");
      execFileSync(process.execPath, [cli, "build-control", "decision-draft", "--spec", f.specFile, "--out", outFile], { encoding: "utf8", timeout: 30_000 });
      writeFileSync(join(root, "docs", "approvals", "draft.json"), readFileSync(outFile, "utf8"), "utf8");
      const refused = spawnSync(process.execPath, [cli, "build-control", "resume", "--spec", f.specFile, "--decision", "draft"], {
        encoding: "utf8", timeout: 30_000, env: { ...process.env, MAEF_REPO_ROOT: root },
      });
      expect(refused.status).toBe(3);
      const answer = JSON.parse(refused.stdout);
      expect(answer.ok).toBe(false);
      expect(["CONTROL_DECISION_REQUIRED", "CONTROL_DECISION_UNVERIFIED"]).toContain(answer.code);
    } finally { f.cleanup(); }
  });

  it("refuses a continue whose decision only says approved and names a source of its own", () => {
    const f = makeRoundFixture();
    try {
      ledgerWithPause(f.paths.dbFile);
      const root = trustedRoot();
      writeFileSync(join(root, "docs", "approvals", "synthetic.json"), JSON.stringify({
        status: "approved", source: "not-a-real-owner-reply",
      }), "utf8");
      const refused = spawnSync(process.execPath, [cli, "build-control", "resume", "--spec", f.specFile, "--decision", "synthetic"], {
        encoding: "utf8", timeout: 30_000, env: { ...process.env, MAEF_REPO_ROOT: root },
      });
      expect(refused.status).toBe(3);
      const answer = JSON.parse(refused.stdout);
      expect(answer.ok).toBe(false);
      expect(answer.code).toBe("CONTROL_DECISION_UNVERIFIED");
    } finally { f.cleanup(); }
  });

  it("refuses a round whose ledger cannot be read, without starting anything", () => {
    const f = makeRoundFixture();
    try {
      const refused = spawnSync(process.execPath, [cli, "build-control", "report", "--spec", f.specFile], { encoding: "utf8", timeout: 30_000 });
      expect(refused.status).toBe(3);
      expect(JSON.parse(refused.stdout).code).toBe("CONTROL_UNAVAILABLE");
    } finally { f.cleanup(); }
  });

  it("refuses a request without a spec", () => {
    const usage = spawnSync(process.execPath, [cli, "build-control", "report"], { encoding: "utf8", timeout: 30_000 });
    expect(usage.status).toBe(2);
  });
});
