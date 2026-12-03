import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  advanceBatch,
  advanceBatchState,
  type BatchPlan,
  type BatchState,
} from "../src/batch-plan";
import { ADVANCE_BATCH_ACTION, HOST_ACTIONS, isHostAction } from "../src/protocol";

/**
 * The advance of a batch.
 *
 * The advance is the action of the host that moves a batch from the task
 * it stands on to the task that comes next. These tests fix three things
 * about it:
 *
 * 1. It is an action of the host, and it is **not** a decision of a role:
 *    the contract of the intent still knows three decisions, and a role
 *    that answers with the advance is refused by that contract.
 * 2. The next task is **derived** out of the plan: the first task whose
 *    dependencies are done and which is not done itself.
 * 3. The batch **stops** on a countable stop condition, and the reading
 *    says which condition stopped it.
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

const done = { ...pending, status: "done" } as const;

describe("the advance as an action of the host", () => {
  it("is one of the actions of the host", () => {
    expect(HOST_ACTIONS).toContain(ADVANCE_BATCH_ACTION);
    expect(isHostAction(ADVANCE_BATCH_ACTION)).toBe(true);
    expect(isHostAction("dispatch")).toBe(true);
    expect(isHostAction("pause")).toBe(true);
    expect(isHostAction("summarize")).toBe(true);
  });

  it("is not an action the host takes on a name it does not know", () => {
    expect(isHostAction("advance")).toBe(false);
    expect(isHostAction("")).toBe(false);
    expect(isHostAction(null)).toBe(false);
  });

  it("is not a decision of a role: the contract of the intent knows three", () => {
    const contract = JSON.parse(readFileSync("schemas/work-loop-intent.schema.json", "utf8")) as {
      properties: { decision: { enum: string[] } };
    };
    expect(contract.properties.decision.enum).toEqual(["dispatch", "pause", "summarize"]);
    expect(contract.properties.decision.enum).not.toContain(ADVANCE_BATCH_ACTION);
  });
});

describe("the task the advance comes to", () => {
  it("is the first task when the batch has not run", () => {
    const advance = advanceBatch(plan(), state({}));
    expect(advance.ok).toBe(true);
    expect(advance.action).toBe(ADVANCE_BATCH_ACTION);
    expect(advance.next_task?.task_ref).toBe("T1");
    expect(advance.scope?.files).toEqual(["packages/maef-cli/src/**"]);
    expect(advance.budget?.dispatches).toBe(4);
    expect(advance.needs_human_acceptance).toBe(false);
    expect(advance.stopped).toBe(false);
  });

  it("is the task whose dependencies are done", () => {
    const advance = advanceBatch(plan(), state({ T1: done }));
    expect(advance.next_task?.task_ref).toBe("T2");
  });

  it("is none when every task is done", () => {
    const advance = advanceBatch(plan(), state({ T1: done, T2: done }));
    expect(advance.ok).toBe(false);
    expect(advance.reason).toContain("没有下一张任务");
    expect(advance.next_task).toBeNull();
  });
});

describe("where the batch stops", () => {
  it("stops on the budget line and names the condition", () => {
    const advance = advanceBatch(plan(), state({ T1: { ...pending, dispatches_used: 9 } }));
    expect(advance.ok).toBe(false);
    expect(advance.stopped).toBe(true);
    expect(advance.stop_condition?.condition).toBe("budget_stop");
    expect(advance.reason).toContain("批次预算已用 90%");
  });

  it("stops on the rework line and names the condition", () => {
    const advance = advanceBatch(plan(), state({ T1: { ...pending, rework_count: 2 } }));
    expect(advance.ok).toBe(false);
    expect(advance.stopped).toBe(true);
    expect(advance.stop_condition?.condition).toBe("rework_limit");
  });

  it("stops on a task that is done and waits for the acceptance of a human", () => {
    const withHuman = plan({
      acceptance: { mode: "internal_then_batch", human_tasks: ["T1"] },
      tasks: [{ ...plan().tasks[0]!, needs_human_acceptance: true }, plan().tasks[1]!],
    });
    const advance = advanceBatch(withHuman, state({ T1: done }));
    expect(advance.ok).toBe(false);
    expect(advance.stopped).toBe(true);
    expect(advance.stop_condition?.condition).toBe("needs_human_acceptance");
  });

  it("warns without stopping when the budget is only at the warning line", () => {
    const advance = advanceBatch(plan(), state({ T1: { ...pending, dispatches_used: 7 } }));
    expect(advance.ok).toBe(true);
    expect(advance.stopped).toBe(false);
    expect(advance.stop_conditions.map((entry) => entry.condition)).toContain("budget_warn");
  });

  it("stops when the batch has expired", () => {
    const advance = advanceBatch(plan(), state({}), new Date("2027-01-05T00:00:00Z"));
    expect(advance.ok).toBe(false);
    expect(advance.stop_condition?.condition).toBe("batch_expired");
  });
});

describe("the state of the batch after the advance", () => {
  it("marks the task that comes next as running and touches nothing else", () => {
    const before = state({ T1: { ...done, dispatches_used: 3, human_accepted: true } });
    const after = advanceBatchState(plan(), before, new Date("2026-11-27T10:00:00Z"));
    expect(after.tasks["T1"]).toEqual(before.tasks["T1"]);
    expect(after.tasks["T2"]?.status).toBe("running");
    expect(after.tasks["T2"]?.rework_count).toBe(0);
    expect(after.updated_at).toBe("2026-11-27T10:00:00.000Z");
  });

  it("keeps the state of a batch that may not advance", () => {
    const before = state({ T1: { ...pending, dispatches_used: 9 } });
    const after = advanceBatchState(plan(), before);
    expect(after).toBe(before);
  });
});
