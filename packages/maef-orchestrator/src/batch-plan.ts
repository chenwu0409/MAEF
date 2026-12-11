/**
 * The batch plan: the persistent object of a project level continuation.
 *
 * The mechanism of MAEF was one task, one round: a task was dispatched,
 * the three roles did their part, the round ended, and the host started
 * the next round by hand. The plan of a batch is the object that says
 * what the next rounds are, before the first of them runs, so that the
 * next task is a fact of the framework and not a decision of a session.
 *
 * Four things are decided here, and they are the four things that made
 * the batch level a plan and not a wish:
 *
 * 1. **The batch plan is a persistent object.** It is written down, it
 *    has a digest, and the approval of the owner binds that digest. A
 *    plan that changed after the approval is a different plan, and the
 *    approval does not hold it.
 * 2. **The scope of the batch is the union of the scopes of its tasks.**
 *    A task that asks for more than the union gets nothing, and the
 *    check is the same check that a single task of a round uses.
 * 3. **The stop conditions are countable.** A number of times, a share of
 *    a budget, a moment in time, or a fact of the run. A condition that
 *    cannot be counted is not a stop condition, it is a worry.
 * 4. **One approval covers the batch.** A task of an approved batch does
 *    not need an approval of its own, as long as it stays inside the
 *    scope of the batch and the batch has not been stopped.
 *
 * The module is pure: it reads a plan and a state and it writes nothing.
 */

import { createHash } from "node:crypto";
import { canonicalJson } from "./baseline.js";
import { checkScopeSubset } from "./policy.js";
import { ADVANCE_BATCH_ACTION, type HostAction } from "./protocol.js";

/** The name of the contract of the plan of a batch. */
export const BATCH_PLAN_SCHEMA_NAME = "batch-plan";

/** The name of the contract of the approval of a batch. */
export const BATCH_APPROVAL_SCHEMA_NAME = "batch-approval";

/** The scope of a batch or of a task. */
export interface BatchScope {
  readonly files: readonly string[];
  readonly commands: readonly string[];
  readonly network: readonly string[];
}

/** The budget of a batch. */
export interface BatchBudget {
  readonly dispatches_total: number;
  readonly dispatches_per_task: number;
  readonly wall_clock_ms: number;
}

/** The countable stop conditions of a batch. */
export interface BatchStopConditions {
  readonly max_rework: number;
  readonly budget_warn_percent: number;
  readonly budget_stop_percent: number;
  readonly batch_expires_at: string;
}

/** How the batch is accepted. */
export interface BatchAcceptance {
  readonly mode: "internal_then_batch" | "human_each_task";
  readonly human_tasks: readonly string[];
}

/** One task of a batch. */
export interface BatchTask {
  readonly task_ref: string;
  readonly title: string;
  readonly objective: string;
  readonly depends_on: readonly string[];
  readonly scope: BatchScope;
  readonly budget: { readonly dispatches: number; readonly wall_clock_ms: number };
  readonly needs_human_acceptance: boolean;
  /**
   * The risks the owner accepts in the round of this task.
   *
   * The approval of the owner binds the digest of the plan, so the risks
   * that are written down here are risks that the owner accepted when it
   * approved this plan. The program never fills this field in: a round
   * whose owner has not said which risks he accepts may not be opened,
   * and the reading says so.
   */
  readonly accepted_risks?: readonly string[];
  /**
   * The limited dependency risk the owner accepts in the round of this
   * task. `none` means that no dependency exception is accepted.
   */
  readonly accepted_dependency_exception?: string;
  /**
   * What the round of this task has to prove: the checklist of the round.
   *
   * A round without a list of what it has to prove is a round whose
   * success nobody can judge, and the program does not write that list
   * on the owner's behalf.
   */
  readonly verification_checklist?: readonly string[];
}

/** The plan of a batch. */
export interface BatchPlan {
  readonly schema_version: string;
  readonly batch_id: string;
  readonly requirement_group: string;
  readonly goal: string;
  readonly cut_reason: string;
  readonly requirement_refs: readonly string[];
  readonly scope: BatchScope;
  readonly budget: BatchBudget;
  readonly stop_conditions: BatchStopConditions;
  readonly acceptance: BatchAcceptance;
  readonly tasks: readonly BatchTask[];
  /**
   * The risks the owner accepts in the rounds of the tasks that name none
   * of their own.
   */
  readonly accepted_risks?: readonly string[];
  /**
   * The limited dependency risk the owner accepts in the rounds of the
   * tasks that name none of their own. `none` means that no dependency
   * exception is accepted.
   */
  readonly accepted_dependency_exception?: string;
}

/**
 * The risks the owner accepts in the round of one task.
 *
 * The task names its own risks when it names any; otherwise the batch
 * names them for the tasks that name none. A plan that names neither
 * accepts nothing, and the round that would need those risks is refused:
 * the acceptance of a risk is the owner's own words.
 */
export function acceptedRisksOf(plan: BatchPlan, task: BatchTask): string[] {
  const named = task.accepted_risks ?? plan.accepted_risks ?? [];
  return [...new Set(named.map((entry) => String(entry).trim()).filter((entry) => entry !== ""))];
}

/**
 * The limited dependency risk the owner accepts in the round of one task.
 *
 * The task names its own when it names one; otherwise the batch names it
 * for the tasks that name none. `none` is the answer when nobody names
 * anything: no dependency exception is accepted.
 */
export function acceptedDependencyExceptionOf(plan: BatchPlan, task: BatchTask): string {
  const named = task.accepted_dependency_exception ?? plan.accepted_dependency_exception ?? "none";
  const clean = String(named).trim();
  return clean === "" ? "none" : clean;
}

/**
 * The list of what the round of one task has to prove.
 *
 * The list is written down in the plan of the batch, because the plan is
 * what the owner approves. A task that names none has no list, and the
 * round that would need one is refused rather than opened without one.
 */
export function verificationChecklistOf(plan: BatchPlan, task: BatchTask): string[] {
  const named = task.verification_checklist ?? [];
  return named.map((entry) => String(entry).trim()).filter((entry) => entry !== "");
}

/** The state of one task of a batch. */
export interface BatchTaskState {
  readonly status: "pending" | "running" | "done" | "paused" | "blocked";
  readonly rework_count: number;
  readonly dispatches_used: number;
  readonly unknown_effects: readonly string[];
  readonly out_of_scope_actions: number;
  readonly human_accepted: boolean;
}

/** The state of a batch: what happened to its tasks so far. */
export interface BatchState {
  readonly batch_id: string;
  readonly updated_at: string;
  readonly tasks: Readonly<Record<string, BatchTaskState>>;
}

/** One stop condition that is met. */
export interface StopConditionReading {
  /** The name of the condition. */
  readonly condition:
    | "rework_limit"
    | "budget_warn"
    | "budget_stop"
    | "out_of_scope_action"
    | "unknown_result"
    | "needs_human_acceptance"
    | "batch_expired";
  /** Whether the condition stops the batch or only warns. */
  readonly effect: "stop" | "warn";
  /** The count that the condition was read from. */
  readonly count: number;
  /** What the count is compared with. */
  readonly limit: number;
  /** The task the condition belongs to, when it belongs to one task. */
  readonly task_ref: string | null;
  /** The condition in the words of the owner. */
  readonly detail: string;
}

/**
 * The digest of a plan.
 *
 * The digest is of the plan as it is written, with the keys of every
 * object in one order, so that the same plan has the same digest on
 * every machine and in every run. The approval of the owner binds this
 * digest.
 */
export function digestOfBatchPlan(plan: unknown): string {
  return createHash("sha256").update(canonicalJson(plan)).digest("hex");
}

/**
 * The problems of a plan that the contract cannot express.
 *
 * The contract of the plan says what a plan is made of; this function
 * says whether the plan hangs together: the tasks are named once, the
 * dependencies name tasks that exist and do not form a circle, every task
 * stays inside the scope of the batch, and the stop conditions can be
 * counted.
 *
 * The function is pure: it reads a plan and it writes nothing.
 */
export function validateBatchPlan(plan: BatchPlan): string[] {
  const problems: string[] = [];
  const refs = new Set<string>();
  for (const task of plan.tasks) {
    if (refs.has(task.task_ref)) problems.push(`任务 ${task.task_ref} 在批次里出现了两次`);
    refs.add(task.task_ref);
  }
  for (const task of plan.tasks) {
    for (const dependency of task.depends_on) {
      if (!refs.has(dependency)) problems.push(`任务 ${task.task_ref} 依赖不存在的任务 ${dependency}`);
      if (dependency === task.task_ref) problems.push(`任务 ${task.task_ref} 依赖它自己`);
    }
  }
  const cycles = dependencyCycles(plan);
  for (const cycle of cycles) problems.push(`任务依赖成环：${cycle.join(" → ")}`);
  for (const task of plan.tasks) {
    const outside = checkScopeSubset("files", task.scope.files, plan.scope.files);
    for (const violation of outside) {
      problems.push(`任务 ${task.task_ref} 的写面超出批次范围：${violation.value}`);
    }
    const commands = checkScopeSubset("commands", task.scope.commands, plan.scope.commands);
    for (const violation of commands) {
      problems.push(`任务 ${task.task_ref} 的命令超出批次范围：${violation.value}`);
    }
    if (task.budget.dispatches > plan.budget.dispatches_total) {
      problems.push(`任务 ${task.task_ref} 的派发预算 ${task.budget.dispatches} 超过批次总预算 ${plan.budget.dispatches_total}`);
    }
    if (task.budget.dispatches > plan.budget.dispatches_per_task) {
      problems.push(`任务 ${task.task_ref} 的派发预算 ${task.budget.dispatches} 超过每任务预算 ${plan.budget.dispatches_per_task}`);
    }
    if (task.needs_human_acceptance && !plan.acceptance.human_tasks.includes(task.task_ref)) {
      problems.push(`任务 ${task.task_ref} 标注了需要人工验收，但批次的验收方式里没有它`);
    }
  }
  const stop = plan.stop_conditions;
  if (stop.budget_warn_percent > stop.budget_stop_percent) {
    problems.push("预算预警比例高于停止比例");
  }
  if (plan.acceptance.mode === "human_each_task" && plan.acceptance.human_tasks.length === 0) {
    problems.push("验收方式是每张任务都要人工验收，但没有列出哪些任务要");
  }
  return problems;
}

/** The cycles of the dependencies of the tasks of a batch. */
function dependencyCycles(plan: BatchPlan): string[][] {
  const cycles: string[][] = [];
  const byRef = new Map(plan.tasks.map((task) => [task.task_ref, task]));
  const visiting = new Set<string>();
  const done = new Set<string>();
  const walk = (ref: string, path: string[]): void => {
    if (done.has(ref)) return;
    if (visiting.has(ref)) {
      const start = path.indexOf(ref);
      cycles.push([...path.slice(start), ref]);
      return;
    }
    visiting.add(ref);
    const task = byRef.get(ref);
    for (const dependency of task?.depends_on ?? []) {
      if (byRef.has(dependency)) walk(dependency, [...path, ref]);
    }
    visiting.delete(ref);
    done.add(ref);
  };
  for (const task of plan.tasks) walk(task.task_ref, []);
  return cycles;
}

/**
 * The next task of a batch.
 *
 * The next task is the first task of the plan whose dependencies are all
 * done and which is not done itself. The order of the plan is the order
 * the team wants, and the dependencies are the hard part of it.
 */
export function nextTaskOf(plan: BatchPlan, state: BatchState): BatchTask | null {
  for (const task of plan.tasks) {
    const taskState = state.tasks[task.task_ref];
    const status = taskState?.status ?? "pending";
    if (status === "done") continue;
    if (status === "running" || status === "paused" || status === "blocked") continue;
    const ready = task.depends_on.every((dependency) => (state.tasks[dependency]?.status ?? "pending") === "done");
    if (!ready) continue;
    return task;
  }
  return null;
}

/**
 * The stop conditions of a batch that are met.
 *
 * Every condition is countable, and the reading names the count it was
 * read from and the limit it was compared with. A condition that stops
 * the batch stops every task of it: the batch is one approval, and one
 * approval is one budget.
 *
 * The function is pure: it reads a plan, a state and a moment and it
 * writes nothing.
 */
export function evaluateStopConditions(
  plan: BatchPlan,
  state: BatchState,
  now: Date = new Date(),
): StopConditionReading[] {
  const readings: StopConditionReading[] = [];
  let used = 0;
  let rework = 0;
  for (const task of plan.tasks) {
    const taskState = state.tasks[task.task_ref];
    if (!taskState) continue;
    used += taskState.dispatches_used;
    rework = Math.max(rework, taskState.rework_count);
    if (taskState.out_of_scope_actions > 0) {
      readings.push({
        condition: "out_of_scope_action",
        effect: "stop",
        count: taskState.out_of_scope_actions,
        limit: 0,
        task_ref: task.task_ref,
        detail: `任务 ${task.task_ref} 有 ${taskState.out_of_scope_actions} 次越界动作`,
      });
    }
    if (taskState.unknown_effects.length > 0) {
      readings.push({
        condition: "unknown_result",
        effect: "stop",
        count: taskState.unknown_effects.length,
        limit: 0,
        task_ref: task.task_ref,
        detail: `任务 ${task.task_ref} 有 ${taskState.unknown_effects.length} 个结果未知项`,
      });
    }
    if (task.needs_human_acceptance && taskState.status === "done" && !taskState.human_accepted) {
      readings.push({
        condition: "needs_human_acceptance",
        effect: "stop",
        count: 1,
        limit: 1,
        task_ref: task.task_ref,
        detail: `任务 ${task.task_ref} 已经做完，但还没有人工验收`,
      });
    }
  }
  if (rework >= plan.stop_conditions.max_rework) {
    readings.push({
      condition: "rework_limit",
      effect: "stop",
      count: rework,
      limit: plan.stop_conditions.max_rework,
      task_ref: null,
      detail: `返工次数 ${rework} 到了上限 ${plan.stop_conditions.max_rework}`,
    });
  }
  const share = plan.budget.dispatches_total === 0 ? 0 : Math.round((used * 100) / plan.budget.dispatches_total);
  if (share >= plan.stop_conditions.budget_stop_percent) {
    readings.push({
      condition: "budget_stop",
      effect: "stop",
      count: share,
      limit: plan.stop_conditions.budget_stop_percent,
      task_ref: null,
      detail: `批次预算已用 ${share}%，到停止线 ${plan.stop_conditions.budget_stop_percent}%`,
    });
  } else if (share >= plan.stop_conditions.budget_warn_percent) {
    readings.push({
      condition: "budget_warn",
      effect: "warn",
      count: share,
      limit: plan.stop_conditions.budget_warn_percent,
      task_ref: null,
      detail: `批次预算已用 ${share}%，到预警线 ${plan.stop_conditions.budget_warn_percent}%`,
    });
  }
  const expires = Date.parse(plan.stop_conditions.batch_expires_at);
  if (Number.isFinite(expires) && now.getTime() > expires) {
    readings.push({
      condition: "batch_expired",
      effect: "stop",
      count: now.getTime(),
      limit: expires,
      task_ref: null,
      detail: `批次已过期：${plan.stop_conditions.batch_expires_at}`,
    });
  }
  return readings;
}

/** Whether the readings hold a condition that stops the batch. */
export function batchIsStopped(readings: readonly StopConditionReading[]): boolean {
  return readings.some((reading) => reading.effect === "stop");
}

/**
 * The reading of one advance of a batch.
 *
 * The advance is the action of the host that moves the batch to the task
 * that comes next. The reading says three things and nothing else:
 *
 * 1. **whether the batch may advance**, and why it may not when it may
 *    not;
 * 2. **which task comes next**, with the scope and the budget it runs
 *    under — the task is derived out of the plan, and the host does not
 *    choose it;
 * 3. **where the batch is stopped**, when it is stopped: the one stop
 *    condition that stops it, named, and the count it was read from.
 */
export interface BatchAdvance {
  /** The action the host takes. */
  readonly action: HostAction;
  /** Whether the batch may advance. */
  readonly ok: boolean;
  /** Why the batch may not advance, when it may not. */
  readonly reason: string | null;
  /** The task that comes next, when the batch may advance. */
  readonly next_task: BatchTask | null;
  /** The scope the next task runs under. */
  readonly scope: BatchScope | null;
  /** The budget the next task runs under. */
  readonly budget: { readonly dispatches: number; readonly wall_clock_ms: number } | null;
  /** Whether the next task needs the acceptance of a human. */
  readonly needs_human_acceptance: boolean | null;
  /** Whether the batch is stopped. */
  readonly stopped: boolean;
  /** The stop condition the batch is stopped on, when it is stopped. */
  readonly stop_condition: StopConditionReading | null;
  /** Every stop condition that is met, stopped or warned. */
  readonly stop_conditions: readonly StopConditionReading[];
}

/**
 * Advance a batch: the next task of the plan, or the place the batch
 * stops.
 *
 * The advance is **derived**, not decided:
 *
 * 1. The countable stop conditions are read first. A batch that is
 *    stopped does not advance, and the reading names the one condition
 *    that stops it — the first one in the order the conditions are
 *    evaluated, so that the reading says the same thing every time.
 * 2. The next task is the first task of the plan whose dependencies are
 *    all done and which is not done itself.
 * 3. A batch whose tasks are all done has no next task: the reading says
 *    so instead of naming a task that is not there.
 *
 * The function is pure: it reads a plan, a state and a moment, and it
 * writes nothing. Whether the approval of the owner covers the plan is
 * not read here — the approval is a file of the owner, and the entry
 * that reads it (`batch-commands.ts`) refuses the advance before it
 * calls this function.
 */
export function advanceBatch(
  plan: BatchPlan,
  state: BatchState,
  now: Date = new Date(),
): BatchAdvance {
  const readings = evaluateStopConditions(plan, state, now);
  const stop = readings.find((reading) => reading.effect === "stop") ?? null;
  if (stop !== null) {
    return {
      action: ADVANCE_BATCH_ACTION,
      ok: false,
      reason: `批次停在停止条件上：${stop.detail}`,
      next_task: null,
      scope: null,
      budget: null,
      needs_human_acceptance: null,
      stopped: true,
      stop_condition: stop,
      stop_conditions: readings,
    };
  }
  const next = nextTaskOf(plan, state);
  if (next === null) {
    return {
      action: ADVANCE_BATCH_ACTION,
      ok: false,
      reason: "批次里没有下一张任务了",
      next_task: null,
      scope: null,
      budget: null,
      needs_human_acceptance: null,
      stopped: false,
      stop_condition: null,
      stop_conditions: readings,
    };
  }
  return {
    action: ADVANCE_BATCH_ACTION,
    ok: true,
    reason: null,
    next_task: next,
    scope: { files: [...next.scope.files], commands: [...next.scope.commands], network: [...next.scope.network] },
    budget: { dispatches: next.budget.dispatches, wall_clock_ms: next.budget.wall_clock_ms },
    needs_human_acceptance: next.needs_human_acceptance,
    stopped: false,
    stop_condition: null,
    stop_conditions: readings,
  };
}

/**
 * The state of the batch after one advance.
 *
 * The advance moves the batch onto the task that comes next and marks it
 * as running. Everything else is left as it was: the counters of the
 * tasks that ran, the rework counts, the unknown effects and the
 * acceptances of a human are facts of the work that came before, and
 * the advance does not touch them.
 *
 * A batch that may not advance keeps its state: there is nothing to move
 * it to.
 *
 * The function is pure: it reads a plan, a state and a moment, and it
 * returns the state that comes after. It writes nothing.
 */
export function advanceBatchState(
  plan: BatchPlan,
  state: BatchState,
  now: Date = new Date(),
): BatchState {
  const advance = advanceBatch(plan, state, now);
  const next = advance.next_task;
  if (!advance.ok || next === null) return state;
  const current = state.tasks[next.task_ref];
  const taskState: BatchTaskState = {
    status: "running",
    rework_count: current?.rework_count ?? 0,
    dispatches_used: current?.dispatches_used ?? 0,
    unknown_effects: [...(current?.unknown_effects ?? [])],
    out_of_scope_actions: current?.out_of_scope_actions ?? 0,
    human_accepted: current?.human_accepted ?? false,
  };
  return {
    batch_id: state.batch_id,
    updated_at: now.toISOString(),
    tasks: { ...state.tasks, [next.task_ref]: taskState },
  };
}
