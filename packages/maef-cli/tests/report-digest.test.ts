/**
 * The digest of the role reports.
 *
 * The test builds a ledger of a round outside of the repository and reads
 * it through the module, so that nothing of the real ledger is touched. It
 * checks the two things the digest has to be honest about: the conclusion
 * is cut at the cap, and the full text stays where it was.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { readReportDigest, renderReportDigest } from "../src/report-digest.js";

const roots: string[] = [];

/** A ledger with two reports: one short, one longer than the cap. */
function makeLedger(): { readonly specFile: string; readonly ledger: string } {
  const root = mkdtempSync(join(tmpdir(), "maef-report-digest-"));
  roots.push(root);
  const packageRoot = join(root, "build", "three-role-live", "run-01");
  mkdirSync(join(packageRoot, "run"), { recursive: true });
  const ledger = join(packageRoot, "run", "work-loop.db");
  const db = new DatabaseSync(ledger);
  db.exec(
    "CREATE TABLE work_loop_reports (report_id TEXT PRIMARY KEY, run_id TEXT, dispatch_id TEXT,"
    + " role TEXT, session_id TEXT, body TEXT, created_at TEXT);",
  );
  const insert = db.prepare(
    "INSERT INTO work_loop_reports (report_id, run_id, dispatch_id, role, session_id, body, created_at)"
    + " VALUES (?,?,?,?,?,?,?)",
  );
  insert.run(
    "rep_short",
    "run-01",
    "d1",
    "builder",
    "ses_1",
    JSON.stringify({
      outcome: "delivered",
      summary: "交付了三个文件，验证通过。",
      artifacts: [{ kind: "file", path: "a.ts" }],
      findings: [],
    }),
    "2026-11-26T10:00:00Z",
  );
  insert.run(
    "rep_long",
    "run-01",
    "d2",
    "guardian",
    "ses_2",
    JSON.stringify({
      outcome: "defect_found",
      summary: "长".repeat(1200),
      artifacts: [],
      findings: [{ summary: "一" }, { summary: "二" }],
    }),
    "2026-11-26T10:05:00Z",
  );
  db.close();

  const specFile = join(root, "spec.json");
  const spec = {
    schema_version: "0.1.0",
    run_id: "run-01",
    project_dir: root,
    framework_root: root,
    instance_port: 45100,
    core_port: 45101,
    provider: {
      id: "acme",
      model: "model-1",
      credential_env: "ACME_TOKEN",
      config_path: join(root, "config.json"),
      native_binary: { path: join(root, "opencode.exe"), sha256: "a".repeat(64) },
    },
    limits: { budget: 10, wall_clock_ms: 600000, request_timeout_ms: 120000 },
    materials: {
      config: join(root, "config.json"),
      instance_config: join(root, "instance.json"),
      task_input: join(root, "task.md"),
      plan: join(root, "plan.md"),
    },
    roles: {
      orchestrator: { read: [], write: [], commands: [], network: [] },
      builder: { read: [], write: [], commands: [], network: [] },
      guardian: { read: [], write: [], commands: [], network: [] },
    },
    evidence_dir: join(root, "evidence"),
    temp_root: join(root, "temp"),
    instance_data_dir: join(root, "temp", "data"),
    attempt_ledger: join(root, "temp", "attempt.json"),
    instruction_file: { path: join(root, "instruction.md"), sha256: "b".repeat(64) },
    hold_instruction_file: { path: join(root, "hold.md") },
    accepted_risks: [],
    accepted_dependency_exception: "none",
  };
  // The spec is validated against the contract of the repository, so it is
  // written with the fields that the contract requires and nothing else.
  writeFileSync(specFile, JSON.stringify(spec, null, 2), "utf8");
  return { specFile, ledger };
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("the digest of the role reports", () => {
  it("cuts the conclusion and keeps the pointer to the full text", () => {
    const { specFile } = makeLedger();
    const digest = readReportDigest({ specFile, summaryCap: 100 });
    expect(digest.ok).toBe(true);
    expect(digest.reports.length).toBe(2);
    const long = digest.reports.find((report) => report.report_id === "rep_long");
    expect(long?.summary.length).toBe(100);
    expect(long?.summary_truncated).toBe(true);
    expect(long?.summary_chars).toBe(1200);
    expect(long?.findings).toBe(2);
    // The full text is somewhere the reader can go to, and not in the digest.
    expect(long?.body_pointer).toContain("rep_long");
    expect(digest.returned_chars).toBeLessThan(digest.body_chars);
  });

  it("leaves a short conclusion whole", () => {
    const { specFile } = makeLedger();
    const digest = readReportDigest({ specFile, summaryCap: 400 });
    const short = digest.reports.find((report) => report.report_id === "rep_short");
    expect(short?.summary_truncated).toBe(false);
    expect(short?.summary).toContain("交付了三个文件");
    expect(short?.outcome).toBe("delivered");
    expect(short?.artifacts).toBe(1);
  });

  it("writes the full text into the directory of the caller and points at it", () => {
    const { specFile } = makeLedger();
    const root = mkdtempSync(join(tmpdir(), "maef-report-digest-out-"));
    roots.push(root);
    const digest = readReportDigest({ specFile, outDir: root });
    const long = digest.reports.find((report) => report.report_id === "rep_long");
    expect(long?.body_file).not.toBeNull();
    const written = JSON.parse(readFileSync(long!.body_file!, "utf8")) as { summary: string };
    expect(written.summary.length).toBe(1200);
  });

  it("names a ledger that is absent instead of reading it as empty", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-report-digest-none-"));
    roots.push(root);
    const digest = readReportDigest({ specFile: join(root, "no-spec.json") });
    expect(digest.ok).toBe(false);
    expect(digest.problem).toBe("invalid_spec");
    expect(digest.reports).toHaveLength(0);
  });

  it("renders the digest as text and names the full text", () => {
    const { specFile } = makeLedger();
    const digest = readReportDigest({ specFile, summaryCap: 100 });
    const text = renderReportDigest(digest);
    expect(text).toContain("角色报告摘要");
    expect(text).toContain("全文");
  });
});
