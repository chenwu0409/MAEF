import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  digestOfBatchPlan,
  validateBatchPlan,
  type BatchPlan,
} from "../../packages/maef-orchestrator/src/batch-plan.js";

/**
 * The merged batch of 2026-12-05, and the approval that has to wait for it.
 *
 * One batch carries the work that is left: the local side, the side that
 * only a real round can take, the reading of the next generation, and the
 * closing. The plan is written down and the owner approves it once.
 *
 * Two things are guarded here, and they are guarded because they are the
 * two ways this kind of plan goes wrong:
 *
 * 1. **The plan and the approval are the same plan.** The approval binds
 *    the digest of the plan. If the plan is edited afterwards, the digest
 *    changes and the approval no longer covers it. The check compares the
 *    digest that is written down with the digest of the file.
 * 2. **The fields of the owner are the words of a human, and only of a
 *    human.** The risks this batch accepts, the one dependency exception
 *    it accepts and the list of what each round has to prove are the
 *    words of the owner. The program does not fill them: while the owner
 *    has not decided, the plan says nothing about them instead of
 *    carrying an empty promise that looks like a permission; once the
 *    owner has approved, all three are there and each task says what it
 *    has to prove.
 */

const PLAN_PATH = "docs/plans/batches/EB-2026-12-05-01.json";
const APPROVAL_PATH = "docs/plans/batches/EB-2026-12-05-01.approval.json";
const LEDGER_PATH = ".sop/tasks.json";
const REQUIREMENTS_PATH = ".sop/docs/requirements.md";

interface Approval {
  readonly batch_id: string;
  readonly plan_path: string;
  readonly plan_sha256: string;
  readonly state: string;
  readonly decision: unknown;
}

interface Card {
  readonly id: string;
  readonly ac_ids: string[];
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

describe("the merged batch of 2026-12-05", () => {
  it("hangs together: the tasks are named once and stay inside the scope of the batch", () => {
    const plan = readJson(PLAN_PATH) as BatchPlan;
    expect(validateBatchPlan(plan)).toEqual([]);
    expect(plan.tasks.length).toBeGreaterThan(0);
  });

  it("the approval binds the digest of the plan that is on disk", () => {
    const plan = readJson(PLAN_PATH) as BatchPlan;
    const approval = readJson(APPROVAL_PATH) as Approval;
    expect(approval.batch_id).toBe(plan.batch_id);
    expect(approval.plan_path).toBe(PLAN_PATH);
    expect(approval.plan_sha256).toBe(digestOfBatchPlan(plan));
  });

  it("the approval is a record of the owner: waiting it says so, given it says who", () => {
    const approval = readJson(APPROVAL_PATH) as Approval;
    expect(["pending", "approved", "rejected", "expired", "revoked"]).toContain(approval.state);
    if (approval.state === "pending") {
      expect(approval.decision).toBeNull();
    }
    if (approval.state === "approved") {
      const decision = approval.decision as {
        actor_type?: string;
        reason?: string;
        verification_record?: string;
      };
      expect(decision.actor_type).toBe("human");
      expect((decision.reason ?? "").length).toBeGreaterThan(0);
      expect((decision.verification_record ?? "").length).toBeGreaterThan(0);
    }
  });

  it("the fields of the owner are the words of a human: waiting they are empty, given they are there", () => {
    const plan = readJson(PLAN_PATH) as BatchPlan & {
      accepted_risks?: unknown;
      accepted_dependency_exception?: unknown;
    };
    const approval = readJson(APPROVAL_PATH) as Approval;
    const tasks = plan.tasks as (BatchPlan["tasks"][number] & {
      accepted_risks?: unknown;
      accepted_dependency_exception?: unknown;
      verification_checklist?: unknown;
    })[];
    if (approval.state !== "approved") {
      // While the owner has not decided, the plan says nothing about the
      // risks this batch accepts: an empty promise would look like a
      // permission that nobody gave.
      expect(plan.accepted_risks).toBeUndefined();
      expect(plan.accepted_dependency_exception).toBeUndefined();
      for (const task of tasks) {
        expect(task.accepted_risks).toBeUndefined();
        expect(task.accepted_dependency_exception).toBeUndefined();
        expect(task.verification_checklist).toBeUndefined();
      }
      return;
    }
    // Once the owner has approved, the three columns are there: the batch
    // says which risks it accepts, which dependency exception it accepts
    // (or that it accepts none), and what every task has to prove.
    expect(Array.isArray(plan.accepted_risks)).toBe(true);
    expect((plan.accepted_risks as string[]).length).toBeGreaterThan(0);
    expect(typeof plan.accepted_dependency_exception).toBe("string");
    expect((plan.accepted_dependency_exception as string).length).toBeGreaterThan(0);
    for (const task of tasks) {
      expect(Array.isArray(task.verification_checklist), `${task.task_ref} has no checklist`).toBe(true);
      expect((task.verification_checklist as string[]).length).toBeGreaterThan(0);
      for (const line of task.verification_checklist as string[]) {
        expect(line.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("every task of the batch is a card of the ledger", () => {
    const plan = readJson(PLAN_PATH) as BatchPlan;
    const ledger = readJson(LEDGER_PATH) as { tasks: Card[] };
    const ids = ledger.tasks.map((task) => task.id);
    for (const task of plan.tasks) {
      expect(ids, `the task ${task.task_ref} is not a card of the ledger`).toContain(task.task_ref);
    }
  });

  it("the closing task of the batch carries the acceptance entry of the batch", () => {
    const ledger = readJson(LEDGER_PATH) as { tasks: Card[] };
    const card = ledger.tasks.find((task) => task.id === "B1-S1-DN");
    expect(card).toBeDefined();
    expect(card!.ac_ids).toContain("AC-221");
    const requirements = readFileSync(REQUIREMENTS_PATH, "utf8");
    expect(requirements).toContain("AC-221");
  });
});
