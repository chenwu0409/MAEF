/**
 * The batch plan and the batch approval, read by the owner and by the host.
 *
 * These are the entries that make a project level continuation a fact of
 * the framework:
 *
 * - `maef work-loop batch validate` reads a plan and says whether it
 *   hangs together, with the digest that an approval would bind;
 * - `maef work-loop batch show` reads a plan and the state of the batch
 *   and says where the batch stands, which task comes next and which
 *   stop conditions are met;
 * - `maef work-loop batch next` says what the next task of the batch is
 *   and whether the approval of the owner covers it. **This is the entry
 *   of the decision of the owner coming back into MAEF**: the owner
 *   approves the batch once, and the next tasks of the batch are derived
 *   from that approval, without a new approval per task.
 * - `maef work-loop batch advance` is the advance of the batch itself:
 *   the action of the host that the protocol knows as `advance_batch`.
 *   It reads the next task out of the plan, checks the countable stop
 *   conditions and says where the batch stands — task after task, under
 *   one approval, until a stop condition that can be counted stops it.
 *   It says **which** condition stopped the batch. When it is told where
 *   to write (`--out`), it writes the state of the batch after the
 *   advance, so that the next advance reads a batch that moved.
 *
 * The entries read files, and the advance writes the state of the batch
 * and nothing else. They do not start a round, they do not grant
 * anything, and they do not decide anything: a batch that has no
 * approval of the owner is a plan, and the reading says so.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  ADVANCE_BATCH_ACTION,
  BATCH_APPROVAL_SCHEMA_NAME,
  BATCH_PLAN_SCHEMA_NAME,
  SchemaRegistry,
  advanceBatch,
  advanceBatchState,
  batchIsStopped,
  digestOfBatchPlan,
  evaluateStopConditions,
  nextTaskOf,
  validateAgainstSchema,
  validateBatchPlan,
  type BatchPlan,
  type BatchState,
  type BatchTask,
  type StopConditionReading,
} from "@maef/orchestrator";

/** The approval of a batch, as it is read from its file. */
export interface BatchApproval {
  readonly approval_id: string;
  readonly batch_id: string;
  readonly plan_path: string;
  readonly plan_sha256: string;
  readonly created_at: string;
  readonly expires_at: string;
  readonly scope: { readonly files: string[]; readonly commands: string[]; readonly network: string[] };
  readonly budget: { readonly dispatches_total: number; readonly dispatches_per_task: number; readonly wall_clock_ms: number };
  readonly stop_conditions: {
    readonly max_rework: number;
    readonly budget_warn_percent: number;
    readonly budget_stop_percent: number;
    readonly batch_expires_at: string;
  };
  readonly acceptance_mode: string;
  readonly state: string;
  readonly decision: unknown;
}

export interface BatchPlanReading {
  readonly ok: boolean;
  readonly problem: "invalid_plan" | "invalid_state" | "invalid_approval" | null;
  readonly batch_id: string | null;
  readonly digest: string | null;
  readonly problems: readonly string[];
  readonly violations: readonly string[];
  readonly tasks: readonly {
    readonly task_ref: string;
    readonly title: string;
    readonly status: string;
    readonly depends_on: readonly string[];
    readonly needs_human_acceptance: boolean;
  }[];
  readonly next_task: string | null;
  readonly stop_conditions: readonly StopConditionReading[];
  readonly stopped: boolean;
  readonly approval: {
    readonly state: string | null;
    readonly covers_the_plan: boolean | null;
    readonly reason: string | null;
  };
  readonly note: string;
}

const NOTE =
  "只读读数：没有开新一轮，没有启动任何角色，没有改授权档，也没有代替负责人裁定。";

/** The registry of the contracts of the batch. */
function registry(schemaDir?: string): SchemaRegistry {
  return new SchemaRegistry(schemaDir ?? `${process.cwd()}/schemas`);
}

/** Read a plan file and check it against the contract and against itself. */
export function readBatchPlan(
  planFile: string,
  schemaDir?: string,
): { readonly ok: boolean; readonly plan: BatchPlan | null; readonly digest: string | null; readonly problems: string[]; readonly violations: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(planFile, "utf8"));
  } catch {
    return { ok: false, plan: null, digest: null, problems: [], violations: ["批次计划文件读不出来"] };
  }
  const contract = registry(schemaDir);
  const violations = validateAgainst(contract, BATCH_PLAN_SCHEMA_NAME, parsed);
  const plan = parsed as BatchPlan;
  const problems = violations.length === 0 ? validateBatchPlan(plan) : [];
  const digest = digestOfBatchPlan(parsed);
  return { ok: violations.length === 0 && problems.length === 0, plan, digest, problems, violations };
}

/** Check one document against one contract, and name every failure. */
function validateAgainst(contract: SchemaRegistry, name: string, value: unknown): string[] {
  const schema = contract.load(name);
  return validateAgainstSchema(value, schema, { registry: contract, root: schema }).map(
    (violation) => `${violation.path} ${violation.message}`,
  );
}

/** Read the state of a batch, when there is one. */
export function readBatchState(stateFile: string): BatchState | null {
  if (!existsSync(stateFile)) return null;
  try {
    const parsed = JSON.parse(readFileSync(stateFile, "utf8")) as BatchState;
    if (typeof parsed?.batch_id !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

/** The reading of the approval record of a batch. */
export interface BatchApprovalReading {
  /** The record, when it is there and it holds together. */
  readonly approval: BatchApproval | null;
  /** Why the record is not usable, when it is not. */
  readonly reason: string | null;
  /** The failures of the contract of the record. */
  readonly violations: readonly string[];
}

/**
 * Read the approval record of a batch.
 *
 * A record that is there and does not hold together is **not** the same
 * as no record at all: one of them says that the owner has not decided,
 * the other says that what is written down cannot be read as a decision.
 * The reading keeps the two apart, so that the owner sees which one it
 * is.
 */
export function readBatchApproval(approvalFile: string, schemaDir?: string): BatchApprovalReading {
  if (!existsSync(approvalFile)) {
    return { approval: null, reason: "没有批次批准记录", violations: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(approvalFile, "utf8"));
  } catch {
    return { approval: null, reason: "批次批准记录读不出来", violations: [] };
  }
  let violations: string[];
  try {
    violations = validateAgainst(registry(schemaDir), BATCH_APPROVAL_SCHEMA_NAME, parsed);
  } catch (error) {
    return {
      approval: null,
      reason: `批次批准记录的契约读不出来：${error instanceof Error ? error.message : String(error)}`,
      violations: [],
    };
  }
  if (violations.length > 0) {
    return { approval: null, reason: "批次批准记录不符合它的契约", violations };
  }
  const approval = parsed as BatchApproval;
  // The state and the decision have to agree with each other: a record
  // that says "approved" and carries no decision of a human is not a
  // decision, and a record that waits may not carry one.
  const hasDecision = approval.decision !== null && approval.decision !== undefined;
  if (approval.state === "approved" && !hasDecision) {
    return { approval: null, reason: "批准记录的状态是 approved，但里面没有负责人的决定", violations: [] };
  }
  if (approval.state === "pending" && hasDecision) {
    return { approval: null, reason: "批准记录还在等，却已经写进了决定", violations: [] };
  }
  return { approval, reason: null, violations: [] };
}

/**
 * Whether the approval of the owner covers the plan.
 *
 * The approval binds a digest. A plan whose digest is not the one of the
 * approval is a different plan, and it is not covered: this is the check
 * that makes one approval of a batch worth something.
 */
export function approvalCoversPlan(
  approval: BatchApproval | null,
  digest: string | null,
  batchId: string | null,
  now: Date = new Date(),
): { readonly covers: boolean; readonly reason: string } {
  if (approval === null) return { covers: false, reason: "没有批次批准记录" };
  if (approval.state !== "approved") return { covers: false, reason: `批准记录的状态是 ${approval.state}` };
  if (approval.decision === null || approval.decision === undefined) {
    return { covers: false, reason: "批准记录里没有负责人的决定" };
  }
  if (digest !== null && approval.plan_sha256 !== digest) {
    return { covers: false, reason: "批准记录绑定的计划摘要与现在的计划不一致" };
  }
  if (batchId !== null && approval.batch_id !== batchId) {
    return { covers: false, reason: "批准记录绑的是另一个批次" };
  }
  const expires = Date.parse(approval.expires_at);
  if (Number.isFinite(expires) && now.getTime() > expires) {
    return { covers: false, reason: "批准记录已过期" };
  }
  return { covers: true, reason: "批准记录覆盖这个计划" };
}

/** The reading of a batch: where it stands and what comes next. */
export function readBatch(
  planFile: string,
  options: { readonly stateFile?: string; readonly approvalFile?: string; readonly schemaDir?: string } = {},
): BatchPlanReading {
  const plan = readBatchPlan(planFile, options.schemaDir);
  if (!plan.ok || plan.plan === null) {
    return {
      ok: false,
      problem: "invalid_plan",
      batch_id: null,
      digest: plan.digest,
      problems: plan.problems,
      violations: plan.violations,
      tasks: [],
      next_task: null,
      stop_conditions: [],
      stopped: false,
      approval: { state: null, covers_the_plan: null, reason: null },
      note: NOTE,
    };
  }
  const batch = plan.plan;
  const state = options.stateFile ? readBatchState(options.stateFile) : null;
  const approvalReading = options.approvalFile
    ? readBatchApproval(options.approvalFile, options.schemaDir)
    : { approval: null, reason: "没有批次批准记录", violations: [] as readonly string[] };
  const approval = approvalReading.approval;
  const readings = evaluateStopConditions(batch, state ?? emptyState(batch.batch_id));
  const next = nextTaskOf(batch, state ?? emptyState(batch.batch_id));
  const cover = approvalCoversPlan(approval, plan.digest, batch.batch_id);
  return {
    ok: true,
    problem: null,
    batch_id: batch.batch_id,
    digest: plan.digest,
    problems: plan.problems,
    violations: plan.violations,
    tasks: batch.tasks.map((task) => ({
      task_ref: task.task_ref,
      title: task.title,
      status: state?.tasks[task.task_ref]?.status ?? "pending",
      depends_on: task.depends_on,
      needs_human_acceptance: task.needs_human_acceptance,
    })),
    next_task: next?.task_ref ?? null,
    stop_conditions: readings,
    stopped: batchIsStopped(readings),
    approval: {
      state: approval?.state ?? null,
      covers_the_plan: approval === null ? null : cover.covers,
      reason: approval === null ? approvalReading.reason : cover.reason,
    },
    note: NOTE,
  };
}

/** The empty state of a batch that has not run yet. */
function emptyState(batchId: string): BatchState {
  return { batch_id: batchId, updated_at: new Date(0).toISOString(), tasks: {} };
}

/**
 * The next task of the batch, with the scope and the budget it runs under.
 *
 * The task is returned only when the approval of the owner covers the
 * plan and no stop condition of the batch is met. That is the whole
 * point of the batch level: one approval, and the tasks that follow are
 * derived from it.
 */
export function readNextTask(
  planFile: string,
  options: { readonly stateFile?: string; readonly approvalFile?: string; readonly schemaDir?: string } = {},
): {
  readonly ok: boolean;
  readonly reason: string | null;
  readonly task: BatchTask | null;
  readonly scope: { readonly files: string[]; readonly commands: string[]; readonly network: string[] } | null;
  readonly budget: { readonly dispatches: number; readonly wall_clock_ms: number } | null;
  readonly needs_human_acceptance: boolean | null;
  readonly digest: string | null;
} {
  const reading = readBatch(planFile, options);
  if (!reading.ok || reading.batch_id === null) {
    return { ok: false, reason: "批次计划读不出来或读不通", task: null, scope: null, budget: null, needs_human_acceptance: null, digest: reading.digest };
  }
  if (reading.stopped) {
    const stop = reading.stop_conditions.find((entry) => entry.effect === "stop");
    return {
      ok: false,
      reason: `批次已停在停止条件上：${stop?.detail ?? "未知"}`,
      task: null,
      scope: null,
      budget: null,
      needs_human_acceptance: null,
      digest: reading.digest,
    };
  }
  const approvalReading = options.approvalFile
    ? readBatchApproval(options.approvalFile, options.schemaDir)
    : { approval: null, reason: "没有批次批准记录", violations: [] as readonly string[] };
  const cover = approvalCoversPlan(approvalReading.approval, reading.digest, reading.batch_id);
  if (!cover.covers) {
    return {
      ok: false,
      reason: `批次批准不覆盖这个计划：${cover.reason}`,
      task: null,
      scope: null,
      budget: null,
      needs_human_acceptance: null,
      digest: reading.digest,
    };
  }
  const plan = readBatchPlan(planFile, options.schemaDir).plan;
  const state = options.stateFile ? readBatchState(options.stateFile) : null;
  const next = plan === null ? null : nextTaskOf(plan, state ?? emptyState(reading.batch_id));
  if (next === null) {
    return { ok: false, reason: "批次里没有下一张任务了", task: null, scope: null, budget: null, needs_human_acceptance: null, digest: reading.digest };
  }
  return {
    ok: true,
    reason: null,
    task: next,
    scope: { files: [...next.scope.files], commands: [...next.scope.commands], network: [...next.scope.network] },
    budget: { dispatches: next.budget.dispatches, wall_clock_ms: next.budget.wall_clock_ms },
    needs_human_acceptance: next.needs_human_acceptance,
    digest: reading.digest,
  };
}

/** The reading of the next task as text, for the owner. */
export function renderNextTask(reading: {
  readonly ok: boolean;
  readonly reason: string | null;
  readonly task: BatchTask | null;
  readonly scope: { readonly files: string[]; readonly commands: string[]; readonly network: string[] } | null;
  readonly budget: { readonly dispatches: number; readonly wall_clock_ms: number } | null;
  readonly needs_human_acceptance: boolean | null;
  readonly digest: string | null;
}): string {
  const lines: string[] = [];
  if (!reading.ok) {
    lines.push(`下一张任务取不到：${reading.reason ?? "原因未知"}`);
    lines.push(NOTE);
    return `${lines.join("\n")}\n`;
  }
  const task = reading.task;
  lines.push(`下一张任务：${task?.task_ref ?? "未知"} ${task?.title ?? ""}`);
  lines.push(`目标：${task?.objective ?? ""}`);
  lines.push(`写面：${(reading.scope?.files ?? []).join("、") || "无"}`);
  lines.push(`命令：${(reading.scope?.commands ?? []).join("、") || "无"}`);
  lines.push(`预算：${reading.budget?.dispatches ?? 0} 次派发 / ${reading.budget?.wall_clock_ms ?? 0} 毫秒`);
  lines.push(`人工验收：${reading.needs_human_acceptance ? "需要" : "不需要"}`);
  lines.push(`计划摘要：${reading.digest ?? "未知"}`);
  lines.push(NOTE);
  return `${lines.join("\n")}\n`;
}

/** The reading as text, for the owner. */
export function renderBatch(reading: BatchPlanReading): string {
  const lines: string[] = [];
  if (!reading.ok) {
    lines.push("批次计划读不出来。");
    for (const violation of reading.violations) lines.push(`· 契约：${violation}`);
    for (const problem of reading.problems) lines.push(`· 问题：${problem}`);
    lines.push(reading.note);
    return `${lines.join("\n")}\n`;
  }
  lines.push(`批次 ${reading.batch_id}（计划摘要 ${reading.digest ?? "未知"}）`);
  lines.push("任务清单：");
  for (const task of reading.tasks) {
    const depends = task.depends_on.length > 0 ? `，依赖 ${task.depends_on.join("、")}` : "";
    const human = task.needs_human_acceptance ? "，需人工验收" : "";
    lines.push(`· ${task.task_ref} ${task.title}｜状态 ${task.status}${depends}${human}`);
  }
  lines.push(`下一张任务：${reading.next_task ?? "没有"}`);
  lines.push("停止条件：");
  if (reading.stop_conditions.length === 0) lines.push("· 没有触发");
  for (const condition of reading.stop_conditions) {
    lines.push(`· ${condition.effect === "stop" ? "停止" : "预警"}：${condition.detail}`);
  }
  lines.push(`批次状态：${reading.stopped ? "已停" : "在推进"}`);
  lines.push(
    `批准记录：${reading.approval.state ?? "没有"}${
      reading.approval.covers_the_plan === null ? "" : reading.approval.covers_the_plan ? "（覆盖这个计划）" : `（不覆盖：${reading.approval.reason ?? "原因未知"}）`
    }`,
  );
  lines.push(reading.note);
  return `${lines.join("\n")}\n`;
}

/**
 * The reading of the advance of a batch.
 *
 * The advance is the action of the host that moves the batch on. The
 * reading says whether the batch may advance, which task comes next with
 * the scope and the budget it runs under, and — when the batch is
 * stopped — which stop condition stops it.
 */
export interface BatchAdvanceReading {
  /** Whether the batch may advance. */
  readonly ok: boolean;
  /** The action of the host that this reading is about. */
  readonly action: string;
  /** Why the batch may not advance, when it may not. */
  readonly reason: string | null;
  /** The batch the reading is about. */
  readonly batch_id: string | null;
  /** The digest of the plan. */
  readonly digest: string | null;
  /** The task that comes next. */
  readonly next_task: string | null;
  /** The title of the task that comes next. */
  readonly title: string | null;
  /** The objective of the task that comes next. */
  readonly objective: string | null;
  /** The scope the next task runs under. */
  readonly scope: {
    readonly files: readonly string[];
    readonly commands: readonly string[];
    readonly network: readonly string[];
  } | null;
  /** The budget the next task runs under. */
  readonly budget: { readonly dispatches: number; readonly wall_clock_ms: number } | null;
  /** Whether the next task needs the acceptance of a human. */
  readonly needs_human_acceptance: boolean | null;
  /** Whether the batch is stopped. */
  readonly stopped: boolean;
  /** The stop condition the batch is stopped on. */
  readonly stop_condition: StopConditionReading | null;
  /** Every stop condition that is met, stopped or warned. */
  readonly stop_conditions: readonly StopConditionReading[];
  /** The state of the approval of the owner. */
  readonly approval: {
    readonly state: string | null;
    readonly covers_the_plan: boolean | null;
    readonly reason: string | null;
  };
  /** The file the state of the batch after the advance was written to. */
  readonly state_written: string | null;
  /** What this reading did not do. */
  readonly note: string;
}

/**
 * Advance a batch: the next task of the plan, or the place the batch
 * stops.
 *
 * The advance happens **under one approval**: the approval of the owner
 * has to cover the plan of the batch, and the same check that
 * `batch next` makes refuses the advance when it does not cover it. The
 * next task is then derived out of the plan and the state of the batch,
 * and the countable stop conditions are read before the task is named:
 * a batch that is stopped does not advance, and the reading says which
 * condition stopped it.
 *
 * The entry reads files and writes one thing when it is told where to
 * write it: the state of the batch after the advance. It does not start
 * a round.
 */
export function readBatchAdvance(
  planFile: string,
  options: {
    readonly stateFile?: string;
    readonly approvalFile?: string;
    readonly outFile?: string;
    readonly schemaDir?: string;
  } = {},
): BatchAdvanceReading {
  const plan = readBatchPlan(planFile, options.schemaDir);
  if (!plan.ok || plan.plan === null) {
    return {
      ok: false,
      action: ADVANCE_BATCH_ACTION,
      reason: "批次计划读不出来或读不通",
      batch_id: null,
      digest: plan.digest,
      next_task: null,
      title: null,
      objective: null,
      scope: null,
      budget: null,
      needs_human_acceptance: null,
      stopped: false,
      stop_condition: null,
      stop_conditions: [],
      approval: { state: null, covers_the_plan: null, reason: null },
      state_written: null,
      note: NOTE,
    };
  }
  const batch = plan.plan;
  const approvalReading = options.approvalFile
    ? readBatchApproval(options.approvalFile, options.schemaDir)
    : { approval: null, reason: "没有批次批准记录", violations: [] as readonly string[] };
  const cover = approvalCoversPlan(approvalReading.approval, plan.digest, batch.batch_id);
  if (!cover.covers) {
    return {
      ok: false,
      action: ADVANCE_BATCH_ACTION,
      reason: `批次批准不覆盖这个计划：${cover.reason}`,
      batch_id: batch.batch_id,
      digest: plan.digest,
      next_task: null,
      title: null,
      objective: null,
      scope: null,
      budget: null,
      needs_human_acceptance: null,
      stopped: false,
      stop_condition: null,
      stop_conditions: [],
      approval: {
        state: approvalReading.approval?.state ?? null,
        covers_the_plan: approvalReading.approval === null ? null : false,
        reason: cover.reason,
      },
      state_written: null,
      note: NOTE,
    };
  }
  const state = options.stateFile ? readBatchState(options.stateFile) : null;
  const current = state ?? emptyState(batch.batch_id);
  const now = new Date();
  const advance = advanceBatch(batch, current, now);
  const next = advance.next_task;
  // The state of the batch is written only when the batch advances: a
  // batch that is stopped keeps the state it had, and the reading says
  // that nothing was written.
  let stateWritten: string | null = null;
  if (advance.ok && options.outFile !== undefined) {
    const after = advanceBatchState(batch, current, now);
    writeFileSync(options.outFile, `${JSON.stringify(after, null, 2)}\n`, "utf8");
    stateWritten = options.outFile;
  }
  return {
    ok: advance.ok,
    action: advance.action,
    reason: advance.reason,
    batch_id: batch.batch_id,
    digest: plan.digest,
    next_task: next?.task_ref ?? null,
    title: next?.title ?? null,
    objective: next?.objective ?? null,
    scope: advance.scope,
    budget: advance.budget,
    needs_human_acceptance: advance.needs_human_acceptance,
    stopped: advance.stopped,
    stop_condition: advance.stop_condition,
    stop_conditions: advance.stop_conditions,
    approval: {
      state: approvalReading.approval?.state ?? null,
      covers_the_plan: true,
      reason: cover.reason,
    },
    state_written: stateWritten,
    note:
      stateWritten === null
        ? NOTE
        : `写出了批次的下一状态：${stateWritten}。没有开新一轮，没有启动任何角色，没有改授权档，也没有代替负责人裁定。`,
  };
}

/** The reading of the advance as text, for the owner. */
export function renderBatchAdvance(reading: BatchAdvanceReading): string {
  const lines: string[] = [];
  if (!reading.ok) {
    lines.push(`批次不能推进：${reading.reason ?? "原因未知"}`);
    if (reading.stop_condition !== null) {
      lines.push(
        `停在哪一条：${reading.stop_condition.condition}（${reading.stop_condition.effect === "stop" ? "停止" : "预警"}）——${reading.stop_condition.detail}`,
      );
    }
    lines.push(reading.note);
    return `${lines.join("\n")}\n`;
  }
  lines.push(`批次 ${reading.batch_id ?? "未知"}（计划摘要 ${reading.digest ?? "未知"}）`);
  lines.push(`动作：${reading.action}`);
  lines.push(`下一张任务：${reading.next_task ?? "未知"} ${reading.title ?? ""}`);
  lines.push(`目标：${reading.objective ?? ""}`);
  lines.push(`写面：${(reading.scope?.files ?? []).join("、") || "无"}`);
  lines.push(`命令：${(reading.scope?.commands ?? []).join("、") || "无"}`);
  lines.push(`预算：${reading.budget?.dispatches ?? 0} 次派发 / ${reading.budget?.wall_clock_ms ?? 0} 毫秒`);
  lines.push(`人工验收：${reading.needs_human_acceptance ? "需要" : "不需要"}`);
  lines.push("停止条件：");
  if (reading.stop_conditions.length === 0) lines.push("· 没有触发");
  for (const condition of reading.stop_conditions) {
    lines.push(`· ${condition.effect === "stop" ? "停止" : "预警"}：${condition.detail}`);
  }
  lines.push(`批次状态：${reading.stopped ? "已停" : "在推进"}`);
  lines.push(`状态写出：${reading.state_written ?? "没有写"}`);
  lines.push(
    `批准记录：${reading.approval.state ?? "没有"}${
      reading.approval.covers_the_plan === null ? "" : reading.approval.covers_the_plan ? "（覆盖这个计划）" : `（不覆盖：${reading.approval.reason ?? "原因未知"}）`
    }`,
  );
  lines.push(reading.note);
  return `${lines.join("\n")}\n`;
}
