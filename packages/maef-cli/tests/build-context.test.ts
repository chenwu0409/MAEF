/**
 * The three fixed entries of the Build context maintenance.
 *
 * They are read-only: the gate reading, the ledger reading by task and the
 * continuation package. A test builds a small project outside of the
 * repository and reads it through the modules, so that nothing of the real
 * repository is touched.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readBuildGate } from "../src/build-gate.js";
import { boundNarrative, extractAcText, readBuildContext, riskIdsIn } from "../src/build-context.js";
import { buildHandoff, renderBuildHandoff } from "../src/build-handoff.js";

/** A project with a ledger, a requirements document, risks and a gate run. */
function makeProject(): string {
  const root = mkdtempSync(join(tmpdir(), "maef-build-context-"));
  mkdirSync(join(root, ".sop", "docs"), { recursive: true });
  mkdirSync(join(root, ".sop", "evidence", "run-01"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });

  writeFileSync(
    join(root, ".sop", "tasks.json"),
    `${JSON.stringify({
      schema_version: "0.1.0",
      release: { id: "fixture", required_task_ids: [], required_ac_ids: [] },
      tasks: [
        {
          id: "T-001",
          title: "the card of the fixture",
          status: "in_progress",
          verification: "partial",
          ac_ids: ["AC-001", "AC-002"],
          depends_on: [],
          owner: "the owner",
          next_action: "run the remaining gate",
          status_note: "the work is half done; see R-FIX-001 and R-FIX-002",
          implementation: ["docs/plan.md"],
          tests: ["scripts/check.py"],
          evidence: ["docs/plan.md"],
        },
        {
          id: "T-002",
          title: "another card",
          status: "planned",
          verification: "not_run",
          ac_ids: ["AC-002"],
          depends_on: [],
          implementation: [],
          tests: [],
          evidence: [],
        },
      ],
    }, null, 2)}\n`,
    "utf8",
  );

  writeFileSync(
    join(root, ".sop", "docs", "requirements.md"),
    [
      "# the requirements of the fixture",
      "",
      "| AC ID | 故事 | Then 可观察结果 |",
      "|---|---|---|",
      "| AC-001 | S-1 | the first observable result |",
      "| AC-002 | S-2 | the second observable result |",
      "",
      "- **AC-003**（第三条）",
      "  续行说明。",
      "",
      "- **AC-004**（第四条）：单行。",
    ].join("\n"),
    "utf8",
  );

  writeFileSync(
    join(root, ".sop", "docs", "risk.md"),
    [
      "# the risks of the fixture",
      "",
      "| 编号 | 风险 |",
      "|---|---|",
      "| R-FIX-001 | the first risk |",
      "| R-FIX-002 | the second risk |",
    ].join("\n"),
    "utf8",
  );

  writeFileSync(
    join(root, ".sop", "docs", "risk-triage.md"),
    [
      "| 风险 id | 分类 | 裁定依据 | 负责人决议 | 登记日期 |",
      "|---|---|---|---|---|",
      "| R-FIX-001 | owner_decision | the reading | 待负责人裁定口径 | 2026-11-25 |",
      "| R-FIX-002 | rule_closed | the rule | 规则已闭合，无需负责人动作 | 2026-11-25 |",
    ].join("\n"),
    "utf8",
  );

  writeFileSync(
    join(root, ".sop", "state.json"),
    `${JSON.stringify({
      schema_version: 1,
      target_stage: "L0",
      last_sync: { stage: "L0", fingerprint: "abc123", synced_at: "2026-11-25T12:00:00+00:00" },
    }, null, 2)}\n`,
    "utf8",
  );

  writeFileSync(
    join(root, "docs", "PROJECT_STATUS.md"),
    "# the status of the fixture\n\n## 2026-11-25 最新的小节\n\n内容。\n\n## 更早的小节\n\n旧内容。\n",
    "utf8",
  );

  writeFileSync(join(root, "docs", "plan.md"), "the plan of the fixture\n", "utf8");
  writeFileSync(join(root, "scripts-check-placeholder.txt"), "x\n", "utf8");

  writeFileSync(
    join(root, ".sop", "evidence", "run-01", "build.log"),
    "the build wrote 3 files\n",
    "utf8",
  );
  writeFileSync(
    join(root, ".sop", "evidence", "run-01", "test.log"),
    "ok 1 - first\nnot ok 2 - second\nAssertionError: the value was wrong\n",
    "utf8",
  );
  writeFileSync(
    join(root, ".sop", "evidence", "run-01", "report.json"),
    `${JSON.stringify({
      schema_version: 2,
      run_id: "run-01",
      generated_at: "2026-11-25T12:00:00+00:00",
      scope: "full",
      gates: ["build", "test"],
      config_sha256: "cfg",
      source_sha256: "src",
      source_unchanged: true,
      lifecycle: { setup: { status: "not_configured" }, cleanup: { status: "not_configured" } },
      results: {
        build: { status: "passed", exit_code: 0, log: ".sop/evidence/run-01/build.log", log_sha256: "a" },
        test: { status: "failed", exit_code: 1, log: ".sop/evidence/run-01/test.log", log_sha256: "b" },
      },
    }, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(
    join(root, ".sop", "evidence", "latest.json"),
    readFileSync(join(root, ".sop", "evidence", "run-01", "report.json"), "utf8"),
    "utf8",
  );

  writeFileSync(
    join(root, "templates-placeholder.txt"),
    "x\n",
    "utf8",
  );
  return root;
}

describe("the thin reading of a gate run", () => {
  it("names the conclusion, the failing gate and the evidence", () => {
    const project = makeProject();
    const gate = readBuildGate({ projectDir: project });
    expect(gate.ok).toBe(true);
    expect(gate.conclusion).toBe("fail");
    expect(gate.gates.map((entry) => entry.gate)).toEqual(["build", "test"]);
    expect(gate.failures.length).toBe(1);
    expect(gate.failures[0]!.gate).toBe("test");
    expect(gate.failures[0]!.exit_code).toBe(1);
    // The failure is not hidden: the line that failed is in the reading.
    expect(gate.failures[0]!.highlights.join("\n")).toContain("AssertionError");
    expect(gate.integrity.source_unchanged).toBe(true);
    expect(gate.evidence_dir).toContain(".sop");
  });

  it("returns the whole report only when it is asked for", () => {
    const project = makeProject();
    const thin = readBuildGate({ projectDir: project });
    expect(thin.full).toBeUndefined();
    const full = readBuildGate({ projectDir: project, full: true });
    expect((full.full as { run_id: string }).run_id).toBe("run-01");
  });

  it("refuses a project without a report instead of calling it a pass", () => {
    const project = mkdtempSync(join(tmpdir(), "maef-build-gate-empty-"));
    const gate = readBuildGate({ projectDir: project });
    expect(gate.ok).toBe(false);
    expect(gate.problem).toBe("missing_evidence");
    expect(gate.conclusion).toBe("unknown");
    expect(gate.gates.length).toBe(0);
  });
});

describe("the ledger read by task", () => {
  it("returns the card, its acceptance entries and its risks", () => {
    const project = makeProject();
    const context = readBuildContext({ projectDir: project, taskId: "T-001" });
    expect(context.ok).toBe(true);
    expect(context.task?.id).toBe("T-001");
    expect(context.task?.status).toBe("in_progress");
    expect(context.acs.map((entry) => entry.ac_id)).toEqual(["AC-001", "AC-002"]);
    expect(context.acs[0]!.text).toContain("the first observable result");
    expect(context.risks.map((entry) => entry.risk_id)).toEqual(["R-FIX-001", "R-FIX-002"]);
    expect(context.risks[0]!.triage).toBe("owner_decision");
    expect(context.risks[1]!.triage).toBe("rule_closed");
    expect(context.state.target_stage).toBe("L0");
    expect(context.status_heading).toContain("2026-11-25");
  });

  it("names the source and the version of every file it read", () => {
    const project = makeProject();
    const context = readBuildContext({ projectDir: project, taskId: "T-001" });
    const ledger = context.sources.find((entry) => entry.path === ".sop/tasks.json");
    expect(ledger).toBeDefined();
    expect(ledger!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(ledger!.bytes).toBeGreaterThan(0);
    expect(context.task?.source.sha256).toBe(ledger!.sha256);
  });

  it("reads by acceptance entry and names the cards that carry it", () => {
    const project = makeProject();
    const context = readBuildContext({ projectDir: project, acId: "AC-002" });
    expect(context.ok).toBe(true);
    expect(context.tasks_with_ac).toEqual(["T-001", "T-002"]);
    expect(context.task?.id).toBe("T-001");
  });

  it("refuses a card that does not exist", () => {
    const project = makeProject();
    const context = readBuildContext({ projectDir: project, taskId: "T-404" });
    expect(context.ok).toBe(false);
    expect(context.problem).toBe("task_not_found");
  });

  it("reads an acceptance entry in both of the shapes it has", () => {
    const project = makeProject();
    const document = readFileSync(join(project, ".sop", "docs", "requirements.md"), "utf8");
    expect(extractAcText(document, "AC-001")).toContain("the first observable result");
    expect(extractAcText(document, "AC-003")).toContain("续行说明");
    expect(extractAcText(document, "AC-004")).toContain("单行");
    expect(extractAcText(document, "AC-404")).toBeNull();
  });

  it("finds the risks that a text names", () => {
    expect(riskIdsIn("see R-FIX-155 and R-NW-12, not R-FIX-155 twice")).toEqual(["R-FIX-155", "R-NW-12"]);
  });
});

describe("the bound of a narrative field", () => {
  it("leaves a short field untouched", () => {
    const bounded = boundNarrative("a short note");
    expect(bounded.truncated).toBe(false);
    expect(bounded.text).toBe("a short note");
    expect(bounded.full_chars).toBe("a short note".length);
  });

  it("keeps the head and the tail of a long field and says what was left out", () => {
    const head = "HEAD-FACT";
    const tail = "TAIL-FACT";
    const note = `${head}${"中".repeat(9000)}${tail}`;
    const bounded = boundNarrative(note, 2000);
    expect(bounded.truncated).toBe(true);
    expect(bounded.full_chars).toBe(note.length);
    expect(bounded.text).toContain(head);
    expect(bounded.text).toContain(tail);
    expect(bounded.text).toContain("中段省略");
    // The bounded text is bounded: it does not carry the whole history.
    expect(bounded.text!.length).toBeLessThan(note.length / 4);
  });

  it("bounds the narrative of a card and reports the length in the ledger", () => {
    const project = makeProject();
    const long = `OPENING${"x".repeat(9000)}CLOSING`;
    const ledgerPath = join(project, ".sop", "tasks.json");
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8")) as {
      tasks: { id: string; status_note?: string; next_action?: string }[];
    };
    for (const task of ledger.tasks) {
      if (task.id === "T-001") {
        task.status_note = long;
        task.next_action = `NEXT${"y".repeat(5000)}END`;
      }
    }
    writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");

    const context = readBuildContext({ projectDir: project, taskId: "T-001" });
    expect(context.task?.status_note_truncated).toBe(true);
    expect(context.task?.status_note_full_chars).toBe(long.length);
    expect(context.task?.status_note).toContain("OPENING");
    expect(context.task?.status_note).toContain("CLOSING");
    expect(context.task?.status_note!.length).toBeLessThan(3000);
    expect(context.task?.next_action_truncated).toBe(true);
    expect(context.task?.next_action_full_chars).toBe(5007);
    expect(context.task?.next_action!.length).toBeLessThan(3000);
  });

  it("still reads a risk that the omitted middle named", () => {
    const project = makeProject();
    const long = `OPENING${"x".repeat(9000)} R-FIX-002 ${"y".repeat(100)}`;
    const ledgerPath = join(project, ".sop", "tasks.json");
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8")) as {
      tasks: { id: string; status_note?: string }[];
    };
    for (const task of ledger.tasks) {
      if (task.id === "T-001") task.status_note = long;
    }
    writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");

    const context = readBuildContext({ projectDir: project, taskId: "T-001" });
    // The risk is in the part that the bound omitted, and it is still read.
    expect(context.risks.map((entry) => entry.risk_id)).toContain("R-FIX-002");
  });

  it("says in the continuation package that the narrative was cut", () => {
    const project = makeProject();
    const long = `OPENING${"x".repeat(9000)}CLOSING`;
    const ledgerPath = join(project, ".sop", "tasks.json");
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8")) as {
      tasks: { id: string; status_note?: string }[];
    };
    for (const task of ledger.tasks) {
      if (task.id === "T-001") task.status_note = long;
    }
    writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");

    const handoff = buildHandoff({ projectDir: project, taskId: "T-001" });
    expect(handoff.completed.join("\n")).toContain("叙述字段已截断");
    expect(handoff.completed.join("\n")).toContain(String(long.length));
  });
});

describe("the continuation package", () => {
  it("carries the goal, the authorization, the verification and the blockers", () => {
    const project = makeProject();
    const handoff = buildHandoff({ projectDir: project, taskId: "T-001", now: () => 1_700_000_000_000 });
    expect(handoff.ok).toBe(true);
    expect(handoff.schema).toBe("maef.build-handoff/1");
    expect(handoff.goal).toBe("the card of the fixture");
    expect(handoff.task?.id).toBe("T-001");
    expect(handoff.acs.length).toBe(2);
    expect(handoff.verification?.conclusion).toBe("fail");
    expect(handoff.verification?.failures[0]?.gate).toBe("test");
    expect(handoff.blockers.join("\n")).toContain("R-FIX-001");
    expect(handoff.next_steps.join("\n")).toContain("run the remaining gate");
    expect(handoff.changed_files.some((file) => file.path === "docs/plan.md" && file.exists)).toBe(true);
    expect(handoff.changed_files.some((file) => file.path === "scripts/check.py" && !file.exists)).toBe(true);
  });

  it("names the facts that a continuation has to verify again", () => {
    const project = makeProject();
    const handoff = buildHandoff({ projectDir: project, taskId: "T-001" });
    expect(handoff.must_reverify.length).toBe(3);
    expect(handoff.must_reverify.join("\n")).toContain("未知副作用");
    expect(handoff.note).toContain("派生材料");
  });

  it("writes a text that carries the same facts", () => {
    const project = makeProject();
    const handoff = buildHandoff({ projectDir: project, taskId: "T-001" });
    const text = renderBuildHandoff(handoff);
    expect(text).toContain("Build 接续包");
    expect(text).toContain("the card of the fixture");
    expect(text).toContain("R-FIX-001");
    expect(text).toContain("失败：test");
  });

  it("refuses to invent a package when the ledger is absent", () => {
    const project = mkdtempSync(join(tmpdir(), "maef-build-handoff-empty-"));
    const handoff = buildHandoff({ projectDir: project });
    expect(handoff.ok).toBe(false);
    expect(handoff.problem).toBe("missing_context");
    expect(renderBuildHandoff(handoff)).toContain("未成形");
  });
});
