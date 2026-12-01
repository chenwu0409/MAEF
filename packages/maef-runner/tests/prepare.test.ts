import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkManagedRound, composeManagedTask, prepareRound } from "../src/prepare.js";
import { packageDigest } from "../src/digest.js";
import { readApproval } from "../src/approval.js";
import { readRoundSpec, scopeFactsOf, resolveRoundPaths } from "../src/round-spec.js";
import { makeRoundFixture, fixtureModelChoice, FIXTURE_CARD_ID } from "./helpers.js";
import { taskBindingText } from "../src/task-binding.js";

describe("standard managed task preparation", () => {
  it("freezes exactly the original request plus the default instructions, without expanding scope or approving", () => {
    const f = makeRoundFixture({ twoRoots: true });
    try {
      const before = readFileSync(f.specFile);
      const oldConfig = readFileSync(f.configFile);
      const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(prepared.ok).toBe(true);
      expect(prepared.approval_created).toBe(false);
      const spec = readRoundSpec(prepared.spec_file!);
      const task = readFileSync(spec.materials.task_input, "utf8");
      expect(task).toBe(composeManagedTask(readFileSync(f.taskInputFile, "utf8"), taskBindingText({
        id: FIXTURE_CARD_ID, title: "the card of the fixture", status: "planned",
        acceptance: ["AC-FIX-001"], cardAcceptance: ["AC-FIX-001"], narrowed: false,
      })));
      expect(task).toContain("首条编排决定的 reason");
      expect(task).toContain("本轮不处理该卡遗留项");
      expect(task).toContain("AC-FIX-001");
      expect(JSON.parse(readFileSync(spec.materials.config, "utf8")).task_input).toBe(task);
      expect(JSON.parse(readFileSync(spec.materials.config, "utf8")).acceptance_ac_ids).toEqual(["AC-FIX-001"]);
      expect(checkManagedRound(prepared.spec_file!)).toBe(true);
      expect(spec.roles).toEqual(f.spec.roles);
      expect(spec.limits).toEqual(f.spec.limits);
      expect(spec.project_dir).toBe(f.spec.project_dir);
      expect(spec.provider.id).toBe(fixtureModelChoice().providerId);
      expect(scopeFactsOf(spec, resolveRoundPaths(spec)).model_id).toBe(fixtureModelChoice().modelId);
      expect(scopeFactsOf(f.spec, f.paths).budget).toBe(spec.limits.budget);
      expect(prepared.package_digest).toBe(packageDigest(spec, prepared.spec_file!));
      expect(() => readApproval(f.approvalFile, {
        now: f.now, packageDigest: prepared.package_digest!,
        requiredRisks: spec.accepted_risks, requiredDependencyException: spec.accepted_dependency_exception,
      })).toThrow("other materials");
      expect(readFileSync(f.specFile)).toEqual(before);
      expect(readFileSync(f.configFile)).toEqual(oldConfig);
      expect(existsSync(f.ledgerFile)).toBe(false);
    } finally { f.cleanup(); }
  });

  it("refuses an already spent attempt before creating any prepared material", () => {
    const f = makeRoundFixture();
    try {
      mkdirSync(join(f.root, "attempt-ledger"));
      writeFileSync(f.ledgerFile, "spent");
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() }).ok).toBe(false);
      expect(existsSync(join(f.paths.packageRoot, "managed"))).toBe(false);
      expect(readFileSync(f.ledgerFile, "utf8")).toBe("spent");
    } finally { f.cleanup(); }
  });

  it("does not overwrite previously prepared material, including on repeated calls", () => {
    const f = makeRoundFixture();
    try {
      const first = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(first.ok).toBe(true);
      const before = readFileSync(first.spec_file!);
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() }).ok).toBe(false);
      expect(readFileSync(first.spec_file!)).toEqual(before);
    } finally { f.cleanup(); }
  });

  it("refuses omitted instructions, a differently configured task and oversized or empty requests", () => {
    const f = makeRoundFixture();
    try {
      expect(checkManagedRound(f.specFile)).toBe(false);
      expect(() => composeManagedTask(" ")).toThrow();
      expect(() => composeManagedTask("x".repeat(20_000))).toThrow();
      const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      const spec = readRoundSpec(prepared.spec_file!);
      const original = readFileSync(spec.materials.task_input, "utf8");
      writeFileSync(spec.materials.task_input, "instructions omitted");
      expect(checkManagedRound(prepared.spec_file!)).toBe(false);
      writeFileSync(spec.materials.task_input, original);
      writeFileSync(spec.materials.config, JSON.stringify({ task_input: "different task" }));
      expect(checkManagedRound(prepared.spec_file!)).toBe(false);
    } finally { f.cleanup(); }
  });
});

describe("the card of the round is bound in the preparation", () => {
  it("refuses a round that names no card at all", () => {
    const f = makeRoundFixture();
    try {
      writeFileSync(f.configFile, JSON.stringify({ run_id: f.spec.run_id }, null, 2));
      const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(prepared.ok).toBe(false);
      expect(prepared.problem).toBe("task_ref_missing");
      expect(existsSync(join(f.paths.packageRoot, "managed"))).toBe(false);
    } finally { f.cleanup(); }
  });

  it("refuses a card that is not in the ledger of the project", () => {
    const f = makeRoundFixture();
    try {
      writeFileSync(f.configFile, JSON.stringify({ run_id: f.spec.run_id, task_ref: "CARD-ELSEWHERE" }, null, 2));
      const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(prepared.ok).toBe(false);
      expect(prepared.problem).toBe("task_card_missing");
      expect(existsSync(join(f.paths.packageRoot, "managed"))).toBe(false);
    } finally { f.cleanup(); }
  });

  it("refuses a card that is closed and a card that names no acceptance entry", () => {
    const f = makeRoundFixture();
    try {
      const ledgerFile = join(f.projectDir, ".sop", "tasks.json");
      const ledger = JSON.parse(readFileSync(ledgerFile, "utf8")) as Record<string, unknown>;
      const tasks = ledger["tasks"] as Record<string, unknown>[];
      tasks[0]!["status"] = "done";
      writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
      const closed = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(closed.ok).toBe(false);
      expect(closed.problem).toBe("task_card_closed");

      tasks[0]!["status"] = "planned";
      tasks[0]!["ac_ids"] = [];
      writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
      const withoutAcceptance = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(withoutAcceptance.ok).toBe(false);
      expect(withoutAcceptance.problem).toBe("task_card_without_acceptance");
    } finally { f.cleanup(); }
  });

  it("states the binding of the card and the leftovers it does not touch in the task book", () => {
    const f = makeRoundFixture();
    try {
      const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(prepared.ok).toBe(true);
      const spec = readRoundSpec(prepared.spec_file!);
      const task = readFileSync(spec.materials.task_input, "utf8");
      expect(task).toContain(`本轮任务卡：\`${FIXTURE_CARD_ID}\``);
      expect(task).toContain("本轮验收条目：`AC-FIX-001`");
      expect(task).toContain("本轮不处理该卡遗留项");
      expect(task).toContain("另开轮次并另绑任务卡");
    } finally { f.cleanup(); }
  });

  it("delivers only the acceptance entries that the ledger gives to this round", () => {
    const f = makeRoundFixture({ cardAcIds: ["AC-FIX-001", "AC-FIX-002"], roundAcceptanceAcIds: ["AC-FIX-001"] });
    try {
      const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(prepared.ok).toBe(true);
      const spec = readRoundSpec(prepared.spec_file!);
      const config = JSON.parse(readFileSync(spec.materials.config, "utf8")) as Record<string, unknown>;
      // The frozen configuration names the entries of the round and the
      // entries of the card: the two are not the same list.
      expect(config["acceptance_ac_ids"]).toEqual(["AC-FIX-001"]);
      expect((config["task_card"] as Record<string, unknown>)["ac_ids"]).toEqual(["AC-FIX-001", "AC-FIX-002"]);
      const task = readFileSync(spec.materials.task_input, "utf8");
      expect(task).toContain("本轮验收条目：`AC-FIX-001`");
      expect(task).toContain("本卡其余验收条目：`AC-FIX-002`");
      expect(task).toContain("本轮不交付、不验收它们");
    } finally { f.cleanup(); }
  });

  it("refuses a card whose column of this round names entries the card does not hold", () => {
    const f = makeRoundFixture({ cardAcIds: ["AC-FIX-001"], roundAcceptanceAcIds: ["AC-FIX-404"] });
    try {
      const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
      expect(prepared.ok).toBe(false);
      expect(prepared.problem).toBe("task_acceptance_subset_invalid");
      expect(existsSync(join(f.paths.packageRoot, "managed"))).toBe(false);
    } finally { f.cleanup(); }
  });
});
