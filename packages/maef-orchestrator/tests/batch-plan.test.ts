import { describe, expect, it } from "vitest";
import { canonicalJson } from "../src/baseline";
import {
  batchIsStopped,
  digestOfBatchPlan,
  evaluateStopConditions,
  nextTaskOf,
  validateBatchPlan,
  type BatchPlan,
  type BatchState,
} from "../src/batch-plan";

/**
 * The plan of a batch, read as a fact of the framework.
 *
 * A batch plan says what the next rounds are, before the first of them
 * runs. These tests fix the four things that make it a plan and not a
 * wish: the digest that the approval binds, the scope that every task
 * has to stay inside, the countable stop conditions, and the next task
 * that is derived instead of decided.
 */

function plan(overrides: Partial<BatchPlan> = {}): BatchPlan {
  return {
    schema_version: "1.0.0",
    batch_id: "EB-1",
    requirement_group: "RG-1",
    goal: "把底座落成",
    cut_reason: "先落底座",
    requirement_refs: ["F-01"],
    scope: { files: ["packages/maef-cli/src/**"], commands: ["pnpm test"], network: [] },
    budget: { dispatches_total: 10, dispatches_per_task: 4, wall_clock_ms: 600000 },
    stop_conditions: {
      max_rework: 2,
      budget_warn_percent: 60,
      budget_stop_percent: 85,
      batch_expires_at: "2026-12-31T00:00:00Z",
    },
    acceptance: { mode: "internal_then_batch", human_tasks: [] },
    tasks: [
      {
        task_ref: "T1",
        title: "第一张",
        objective: "做底座",
        depends_on: [],
        scope: { files: ["packages/maef-cli/src/**"], commands: ["pnpm test"], network: [] },
        budget: { dispatches: 4, wall_clock_ms: 300000 },
        needs_human_acceptance: false,
      },
      {
        task_ref: "T2",
        title: "第二张",
        objective: "接上去",
        depends_on: ["T1"],
        scope: { files: ["packages/maef-cli/src/**"], commands: ["pnpm test"], network: [] },
        budget: { dispatches: 4, wall_clock_ms: 300000 },
        needs_human_acceptance: false,
      },
    ],
    ...overrides,
  };
}

function state(tasks: Record<string, BatchState["tasks"][string]>, batchId = "EB-1"): BatchState {
  return { batch_id: batchId, updated_at: "2026-11-27T00:00:00Z", tasks };
}

const pending = {
  status: "pending",
  rework_count: 0,
  dispatches_used: 0,
  unknown_effects: [],
  out_of_scope_actions: 0,
  human_accepted: false,
} as const;

describe("the digest of a plan", () => {
  it("is the same for the same plan written differently", () => {
    const a = { b: 1, a: { y: 2, x: [1, 2] } };
    const b = { a: { x: [1, 2], y: 2 }, b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(digestOfBatchPlan(a)).toBe(digestOfBatchPlan(b));
  });

  it("is different for a different plan", () => {
    expect(digestOfBatchPlan(plan())).not.toBe(digestOfBatchPlan(plan({ goal: "别的目标" })));
  });
});

describe("whether the plan hangs together", () => {
  it("accepts a plan that hangs together", () => {
    expect(validateBatchPlan(plan())).toEqual([]);
  });

  it("refuses a task that is written twice", () => {
    const broken = plan();
    const problems = validateBatchPlan({
      ...broken,
      tasks: [broken.tasks[0]!, broken.tasks[0]!],
    });
    expect(problems.some((entry) => entry.includes("两次"))).toBe(true);
  });

  it("refuses a dependency that names no task", () => {
    const broken = plan();
    const problems = validateBatchPlan({
      ...broken,
      tasks: [{ ...broken.tasks[0]!, depends_on: ["T9"] }],
    });
    expect(problems.some((entry) => entry.includes("不存在的任务 T9"))).toBe(true);
  });

  it("refuses a dependency that forms a circle", () => {
    const broken = plan();
    const problems = validateBatchPlan({
      ...broken,
      tasks: [
        { ...broken.tasks[0]!, task_ref: "T1", depends_on: ["T2"] },
        { ...broken.tasks[1]!, task_ref: "T2", depends_on: ["T1"] },
      ],
    });
    expect(problems.some((entry) => entry.includes("成环"))).toBe(true);
  });

  it("refuses a task that writes outside the scope of the batch", () => {
    const broken = plan();
    const problems = validateBatchPlan({
      ...broken,
      tasks: [
        {
          ...broken.tasks[0]!,
          scope: { files: ["other/place/**"], commands: ["pnpm test"], network: [] },
        },
      ],
    });
    expect(problems.some((entry) => entry.includes("超出批次范围"))).toBe(true);
  });

  it("refuses a task whose budget is above the budget of the batch", () => {
    const broken = plan();
    const problems = validateBatchPlan({
      ...broken,
      tasks: [{ ...broken.tasks[0]!, budget: { dispatches: 99, wall_clock_ms: 300000 } }],
    });
    expect(problems.some((entry) => entry.includes("超过批次总预算"))).toBe(true);
  });

  it("refuses a task that asks for an acceptance that the plan does not name", () => {
    const broken = plan();
    const problems = validateBatchPlan({
      ...broken,
      tasks: [{ ...broken.tasks[0]!, needs_human_acceptance: true }],
    });
    expect(problems.some((entry) => entry.includes("人工验收"))).toBe(true);
  });

  it("refuses a warn line above the stop line", () => {
    const broken = plan();
    const problems = validateBatchPlan({
      ...broken,
      stop_conditions: { ...broken.stop_conditions, budget_warn_percent: 90, budget_stop_percent: 50 },
    });
    expect(problems.some((entry) => entry.includes("预警比例高于停止比例"))).toBe(true);
  });
});

describe("the next task of a batch", () => {
  it("is the first task when nothing is done", () => {
    expect(nextTaskOf(plan(), state({}))?.task_ref).toBe("T1");
  });

  it("waits for the dependencies", () => {
    const next = nextTaskOf(plan(), state({ T1: { ...pending, status: "running" } }));
    expect(next).toBeNull();
  });

  it("is the task whose dependencies are done", () => {
    const next = nextTaskOf(plan(), state({ T1: { ...pending, status: "done" } }));
    expect(next?.task_ref).toBe("T2");
  });

  it("is null when every task is done", () => {
    const next = nextTaskOf(
      plan(),
      state({
        T1: { ...pending, status: "done" },
        T2: { ...pending, status: "done" },
      }),
    );
    expect(next).toBeNull();
  });
});

describe("the countable stop conditions", () => {
  it("does not stop a batch that is within its conditions", () => {
    const readings = evaluateStopConditions(plan(), state({}), new Date("2026-11-27T00:00:00Z"));
    expect(batchIsStopped(readings)).toBe(false);
  });

  it("stops on the rework limit and says the count and the limit", () => {
    const readings = evaluateStopConditions(
      plan(),
      state({ T1: { ...pending, status: "running", rework_count: 2 } }),
      new Date("2026-11-27T00:00:00Z"),
    );
    const stop = readings.find((entry) => entry.condition === "rework_limit");
    expect(stop?.effect).toBe("stop");
    expect(stop?.count).toBe(2);
    expect(stop?.limit).toBe(2);
    expect(batchIsStopped(readings)).toBe(true);
  });

  it("warns on the warn line and stops on the stop line", () => {
    const warn = evaluateStopConditions(
      plan(),
      state({ T1: { ...pending, status: "running", dispatches_used: 7 } }),
      new Date("2026-11-27T00:00:00Z"),
    );
    expect(warn.find((entry) => entry.condition === "budget_warn")?.effect).toBe("warn");
    expect(batchIsStopped(warn)).toBe(false);

    const stop = evaluateStopConditions(
      plan(),
      state({ T1: { ...pending, status: "running", dispatches_used: 9 } }),
      new Date("2026-11-27T00:00:00Z"),
    );
    expect(stop.find((entry) => entry.condition === "budget_stop")?.effect).toBe("stop");
    expect(batchIsStopped(stop)).toBe(true);
  });

  it("stops on an unknown result and on an out of scope action", () => {
    const readings = evaluateStopConditions(
      plan(),
      state({
        T1: { ...pending, status: "running", unknown_effects: ["一次写入"], out_of_scope_actions: 1 },
      }),
      new Date("2026-11-27T00:00:00Z"),
    );
    expect(readings.some((entry) => entry.condition === "unknown_result" && entry.effect === "stop")).toBe(true);
    expect(readings.some((entry) => entry.condition === "out_of_scope_action" && entry.effect === "stop")).toBe(true);
  });

  it("stops on a task that is done but not accepted by a human", () => {
    const base = plan();
    const broken = plan({
      acceptance: { mode: "human_each_task", human_tasks: ["T1"] },
      tasks: [{ ...base.tasks[0]!, needs_human_acceptance: true }, base.tasks[1]!],
    });
    const readings = evaluateStopConditions(
      broken,
      state({ T1: { ...pending, status: "done", human_accepted: false } }),
      new Date("2026-11-27T00:00:00Z"),
    );
    expect(readings.some((entry) => entry.condition === "needs_human_acceptance")).toBe(true);
  });

  it("stops when the batch has expired", () => {
    const readings = evaluateStopConditions(plan(), state({}), new Date("2027-01-01T00:00:00Z"));
    expect(readings.find((entry) => entry.condition === "batch_expired")?.effect).toBe("stop");
  });
});
