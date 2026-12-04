/**
 * 批次批准之后自动起下一轮：接线的那一段。
 *
 * 这一组用例盯住四件事：
 *
 * 1. 批次批准覆盖计划时，派生出来的那张任务真的变成一轮已经备好料的
 *    真实轮：它有轮次名、有卡片绑定、有冻结件、有批准记录。
 * 2. **一次批准批次代替每张任务各自的批准**：这一轮的批准记录由批次
 *    批准转录而来，运行器读它的时候不拒——这是「批次批准代替逐轮批准」
 *    这句话唯一能站住的读数。
 * 3. 缺的东西一律停在说清缺什么的地方：没有写风险接受、没有覆盖计划
 *    的批准、批次已经停在停止条件上、卡不在账本里，一个轮次都不起。
 * 4. 这一轮的写面是批次任务的写面：常设授权档被收窄到任务的写面，
 *    收窄不出来的任务被拒，而不是放宽。
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { digestOfBatchPlan } from "@maef/orchestrator";
import {
  modelPreferenceRoot,
  packageDigest,
  readApproval,
  readRoundSpec,
  resolveRoundPaths,
  saveProjectRoleModelChoice,
  scopeFactsOf,
} from "../../maef-runner/dist/index.js";
import { startNextBatchRound } from "../src/batch-start.js";

const ROOT = process.cwd();
const SCHEMAS = join(ROOT, "schemas");
const providerId = "minimax-cn-coding-plan-go";
const modelId = "synthetic-model";

interface Fixture {
  readonly root: string;
  readonly project: string;
  readonly installRoot: string;
  readonly runtimeRoot: string;
  readonly env: NodeJS.ProcessEnv;
  readonly planFile: string;
  readonly approvalFile: string;
  readonly plan: Record<string, unknown>;
}

/** The profile of the owner: the ceiling of the project and three faces. */
function syntheticProfile(): unknown {
  const empty = { read: [], write: [], commands: [], network: [] };
  return {
    profile_id: "synthetic-batch",
    ceiling: { files: ["src/**"], commands: [], network: [] },
    roles: {
      orchestrator: { ...empty },
      builder: { ...empty, write: ["src/**"] },
      guardian: { ...empty },
    },
  };
}

/** The plan of a batch with one task, and the approval of the owner. */
function batchPlanOf(task: Record<string, unknown>): Record<string, unknown> {
  return {
    schema_version: "1.0.0",
    batch_id: "EB-SYNTH-01",
    requirement_group: "RG-SYNTH",
    goal: "把合成批次的两张任务推完",
    cut_reason: "合成用例",
    requirement_refs: ["AC-001"],
    scope: { files: ["src/**"], commands: [], network: [] },
    budget: { dispatches_total: 8, dispatches_per_task: 8, wall_clock_ms: 3600000 },
    stop_conditions: {
      max_rework: 2,
      budget_warn_percent: 70,
      budget_stop_percent: 100,
      batch_expires_at: "2027-01-01T00:00:00Z",
    },
    acceptance: { mode: "internal_then_batch", human_tasks: [] },
    tasks: [
      {
        task_ref: "SYNTH-010",
        title: "合成任务",
        objective: "把合成任务做完，并交出读数",
        depends_on: [],
        scope: { files: ["src/**"], commands: [], network: [] },
        budget: { dispatches: 4, wall_clock_ms: 1800000 },
        needs_human_acceptance: false,
        ...task,
      },
    ],
  };
}

/** The approval of the owner over a plan. */
function batchApprovalOf(plan: Record<string, unknown>, digest?: string): Record<string, unknown> {
  return {
    schema_version: "1.0.0",
    approval_id: "apr-batch-synth-01",
    project_id: "SYNTH",
    batch_id: "EB-SYNTH-01",
    plan_path: "synthetic-plan.json",
    plan_sha256: digest ?? digestOfBatchPlan(plan),
    created_at: "2026-12-04T00:00:00Z",
    expires_at: "2027-01-01T00:00:00Z",
    scope: { files: ["src/**"], commands: [], network: [] },
    budget: { dispatches_total: 8, dispatches_per_task: 8, wall_clock_ms: 3600000 },
    stop_conditions: {
      max_rework: 2,
      budget_warn_percent: 70,
      budget_stop_percent: 100,
      batch_expires_at: "2027-01-01T00:00:00Z",
    },
    acceptance_mode: "internal_then_batch",
    state: "approved",
    decision: {
      actor_type: "human",
      actor_id: "synthetic-owner",
      decided_at: "2026-12-04T00:00:00Z",
      reason: "合成用例里负责人的原话：这个批次批了",
      verification_record: "synthetic-verification.json",
    },
  };
}

function fixture(task: Record<string, unknown> = {}, approvalDigest?: string): Fixture {
  const root = mkdtempSync(join(tmpdir(), "maef-batch-start-"));
  const project = join(root, "project");
  const installRoot = join(root, "install");
  const runtimeRoot = join(root, "runtime");
  mkdirSync(join(project, "src"), { recursive: true });
  mkdirSync(join(project, ".sop"), { recursive: true });
  mkdirSync(join(project, "maef"), { recursive: true });
  mkdirSync(installRoot, { recursive: true });
  mkdirSync(runtimeRoot, { recursive: true });
  writeFileSync(join(project, "src", "kept.ts"), "export const kept = 1;\n", "utf8");
  writeFileSync(
    join(project, ".sop", "tasks.json"),
    JSON.stringify({
      tasks: [
        {
          id: "SYNTH-010",
          title: "合成卡片",
          status: "in_progress",
          ac_ids: ["AC-001"],
          verification_plan: {
            expected: ["读数一：编排者派了三件活", "读数二：复核者独立重跑过"],
          },
        },
      ],
    }),
    "utf8",
  );
  writeFileSync(
    join(project, "maef", "standing-grants.json"),
    JSON.stringify(syntheticProfile()),
    "utf8",
  );
  const binary = join(root, "synthetic-binary");
  writeFileSync(binary, "not executable", "utf8");
  saveProjectRoleModelChoice(modelPreferenceRoot(runtimeRoot, false), project, {
    roles: {
      orchestrator: { provider_id: providerId, model_id: modelId },
      builder: { provider_id: providerId, model_id: modelId },
      guardian: { provider_id: providerId, model_id: modelId },
    },
    source: "synthetic-owner-reply",
    reuse: "project",
  });
  const plan = batchPlanOf(task);
  const planFile = join(root, "plan.json");
  const approvalFile = join(root, "approval.json");
  writeFileSync(planFile, JSON.stringify(plan, null, 2), "utf8");
  writeFileSync(
    approvalFile,
    JSON.stringify(batchApprovalOf(plan, approvalDigest), null, 2),
    "utf8",
  );
  return {
    root,
    project,
    installRoot,
    runtimeRoot,
    env: { MAEF_OPENCODE_BINARY: binary },
    planFile,
    approvalFile,
    plan,
  };
}

describe("批次批准之后自动起下一轮", () => {
  it("把派生出来的那张任务变成一轮已经备好料的真实轮", async () => {
    const f = fixture({ accepted_risks: ["R-FIX-01"] });
    const started = await startNextBatchRound({
      planFile: f.planFile,
      approvalFile: f.approvalFile,
      projectDir: f.project,
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      schemaDir: SCHEMAS,
      env: f.env,
      prepareOnly: true,
    });
    expect(started.problem).toBeNull();
    expect(started.ok).toBe(true);
    expect(started.task_ref).toBe("SYNTH-010");
    expect(started.run_id).toMatch(/^[a-z0-9-]+-\d{8}-\d+$/);
    expect(started.spec_file).not.toBeNull();
    expect(existsSync(started.spec_file!)).toBe(true);
    expect(existsSync(started.approval_file!)).toBe(true);
    // 这一轮的卡片绑定是派生任务带来的那张卡：请求稿里写着这张卡与它
    // 的验收条目，冻结件里的接受风险是计划里写的那一份。
    const spec = readRoundSpec(started.spec_file!);
    expect(started.task_ref).toBe("SYNTH-010");
    expect(spec.accepted_risks).toEqual(["R-FIX-01"]);
    expect(readFileSync(started.request_file!, "utf8")).toContain("SYNTH-010");
  });

  it("一次批准批次代替每张任务各自的批准：运行器读这一轮的批准记录时不拒", async () => {
    const f = fixture({ accepted_risks: ["R-FIX-01", "R-FIX-08"] });
    const started = await startNextBatchRound({
      planFile: f.planFile,
      approvalFile: f.approvalFile,
      projectDir: f.project,
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      schemaDir: SCHEMAS,
      env: f.env,
      prepareOnly: true,
    });
    expect(started.ok).toBe(true);
    const spec = readRoundSpec(started.spec_file!);
    const paths = resolveRoundPaths(spec);
    // 这就是「批次批准代替逐轮批准」的读数：运行器自己读这一轮的批准
    // 记录，用它自己的摘要与范围来读，读得出来。
    const record = readApproval(started.approval_file!, {
      scopeFacts: scopeFactsOf(spec, paths),
      packageDigest: packageDigest(spec, started.spec_file!),
      requiredRisks: spec.accepted_risks,
      requiredDependencyException: spec.accepted_dependency_exception,
    });
    expect(record.answer_source).toBe("human");
    expect(record.accepted_risks).toEqual(["R-FIX-01", "R-FIX-08"]);
    // 记录里带着负责人的原话，程序没有自签。
    expect(record["self_signed"]).toBe(false);
    expect(String(record["owner_words"])).toContain("这个批次批了");
  });

  it("这一轮的写面是批次任务的写面：常设授权档被收窄，收窄不出来就拒", async () => {
    const f = fixture({ accepted_risks: ["R-FIX-01"] });
    const started = await startNextBatchRound({
      planFile: f.planFile,
      approvalFile: f.approvalFile,
      projectDir: f.project,
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      schemaDir: SCHEMAS,
      env: f.env,
      prepareOnly: true,
    });
    expect(started.ok).toBe(true);
    const spec = readRoundSpec(started.spec_file!);
    const builder = spec.roles["builder"];
    expect(builder?.write).toEqual(["src/**"]);

    // 一个写面在常设授权档之外的任务：一个轮次都不起。（批次的批准
    // 覆盖了它，所以拒它的不是批准，是常设授权档。）
    const outside = fixture({ accepted_risks: ["R-FIX-01"] });
    const plan = JSON.parse(readFileSync(outside.planFile, "utf8")) as Record<string, unknown>;
    const tasks = plan["tasks"] as Record<string, unknown>[];
    (tasks[0]!["scope"] as Record<string, unknown>)["files"] = ["other/**"];
    (plan["scope"] as Record<string, unknown>)["files"] = ["src/**", "other/**"];
    writeFileSync(outside.planFile, JSON.stringify(plan, null, 2), "utf8");
    const approval = batchApprovalOf(plan);
    (approval["scope"] as Record<string, unknown>)["files"] = ["src/**", "other/**"];
    writeFileSync(outside.approvalFile, JSON.stringify(approval, null, 2), "utf8");
    const refused = await startNextBatchRound({
      planFile: outside.planFile,
      approvalFile: outside.approvalFile,
      projectDir: outside.project,
      runtimeRoot: outside.runtimeRoot,
      installRoot: outside.installRoot,
      schemaDir: SCHEMAS,
      env: outside.env,
      prepareOnly: true,
    });
    expect(refused.ok).toBe(false);
    expect(refused.problem).toBe("task_scope_outside_grant");
    expect(refused.spec_file).toBeNull();
  });

  it("要验清单从已经写下来的地方来：卡上的 verification_plan.expected", async () => {
    const f = fixture({ accepted_risks: ["R-FIX-01"] });
    const started = await startNextBatchRound({
      planFile: f.planFile,
      approvalFile: f.approvalFile,
      projectDir: f.project,
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      schemaDir: SCHEMAS,
      env: f.env,
      prepareOnly: true,
    });
    expect(started.ok).toBe(true);
    expect(started.verification_checklist).toEqual([
      "读数一：编排者派了三件活",
      "读数二：复核者独立重跑过",
    ]);
    const request = readFileSync(started.request_file!, "utf8");
    expect(request).toContain("## 要验清单");
    expect(request).toContain("读数一：编排者派了三件活");
  });

  it("没有写风险接受就停在说清缺什么的地方：一个轮次都不起", async () => {
    const f = fixture({});
    const started = await startNextBatchRound({
      planFile: f.planFile,
      approvalFile: f.approvalFile,
      projectDir: f.project,
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      schemaDir: SCHEMAS,
      env: f.env,
      prepareOnly: true,
    });
    expect(started.ok).toBe(false);
    expect(started.problem).toBe("accepted_risks_missing");
    expect(started.reason).toContain("风险接受是负责人的事");
    expect(started.spec_file).toBeNull();
    expect(started.run_id).toBeNull();
  });

  it("批次批准不覆盖这个计划的时候，一个轮次都不起", async () => {
    const f = fixture({ accepted_risks: ["R-FIX-01"] }, "a".repeat(64));
    const started = await startNextBatchRound({
      planFile: f.planFile,
      approvalFile: f.approvalFile,
      projectDir: f.project,
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      schemaDir: SCHEMAS,
      env: f.env,
      prepareOnly: true,
    });
    expect(started.ok).toBe(false);
    expect(started.problem).toBe("batch_approval_does_not_cover");
    expect(started.spec_file).toBeNull();
  });

  it("批次停在可数停止条件上的时候，一个轮次都不起", async () => {
    const f = fixture({ accepted_risks: ["R-FIX-01"] });
    const stateFile = join(f.root, "state.json");
    writeFileSync(
      stateFile,
      JSON.stringify({
        batch_id: "EB-SYNTH-01",
        updated_at: "2026-12-04T00:00:00Z",
        tasks: {
          "SYNTH-010": {
            status: "running",
            rework_count: 5,
            dispatches_used: 1,
            unknown_effects: [],
            out_of_scope_actions: 0,
            human_accepted: false,
          },
        },
      }),
      "utf8",
    );
    const started = await startNextBatchRound({
      planFile: f.planFile,
      approvalFile: f.approvalFile,
      projectDir: f.project,
      stateFile,
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      schemaDir: SCHEMAS,
      env: f.env,
      prepareOnly: true,
    });
    expect(started.ok).toBe(false);
    expect(started.problem).toBe("batch_stopped");
    expect(started.reason).toContain("返工");
    expect(started.spec_file).toBeNull();
  });

  it("卡不在本项目的账本里的时候，一个轮次都不起", async () => {
    const f = fixture({ accepted_risks: ["R-FIX-01"] });
    const plan = JSON.parse(readFileSync(f.planFile, "utf8")) as Record<string, unknown>;
    const tasks = plan["tasks"] as Record<string, unknown>[];
    tasks[0]!["task_ref"] = "SYNTH-999";
    writeFileSync(f.planFile, JSON.stringify(plan, null, 2), "utf8");
    writeFileSync(f.approvalFile, JSON.stringify(batchApprovalOf(plan), null, 2), "utf8");
    const started = await startNextBatchRound({
      planFile: f.planFile,
      approvalFile: f.approvalFile,
      projectDir: f.project,
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      schemaDir: SCHEMAS,
      env: f.env,
      prepareOnly: true,
    });
    expect(started.ok).toBe(false);
    expect(started.problem).toBe("task_card_missing");
    expect(started.spec_file).toBeNull();
  });
});
