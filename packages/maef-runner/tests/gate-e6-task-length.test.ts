/**
 * E6: the length of the task book is a gate that runs before the attempt.
 *
 * A task book that the contract of the host would refuse is refused by the
 * plan and by the runner, and the one attempt of the round is not spent.
 */

import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planRound } from "../src/plan.js";
import { runRound } from "../src/run.js";
import { SAFETY_CODES, TASK_INPUT_MAX_CHARS } from "../src/lib/contract.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

/** A task book that is longer than the contract of the host accepts. */
const TOO_LONG = "x".repeat(TASK_INPUT_MAX_CHARS + 1);

describe("E6 the length of the task book", () => {
  it("reports the problem in the plan, before anything is started", () => {
    const fixture = makeRoundFixture({ taskInput: TOO_LONG });
    try {
      const plan = planRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        now: fixture.now,
      });
      expect(plan.ok).toBe(false);
      expect(plan.task_input_chars).toBe(TASK_INPUT_MAX_CHARS + 1);
      expect(plan.problems.join("; ")).toContain(SAFETY_CODES.task_input_too_long);
      // The plan does not spend the attempt of the round.
      expect(existsSync(fixture.ledgerFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the round and does not reserve the attempt", async () => {
    const fixture = makeRoundFixture({ taskInput: TOO_LONG });
    try {
      let phasesRan = false;
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async () => {
            phasesRan = true;
            return {
              children: [],
              discovery: null,
              readiness: null,
              workLoop: null,
              failure: null,
            };
          },
        }) as never,
      });
      expect(outcome.ok).toBe(false);
      expect(outcome.refused).toBe(true);
      expect(outcome.code).toBe(SAFETY_CODES.task_input_too_long);
      expect(outcome.steps.find((step) => step.name === "check_task_length")?.ok).toBe(false);
      expect(existsSync(fixture.ledgerFile)).toBe(false);
      expect(phasesRan).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("accepts a task book that fits the contract of the host", () => {
    const fixture = makeRoundFixture({ taskInput: "x".repeat(TASK_INPUT_MAX_CHARS) });
    try {
      const plan = planRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        now: fixture.now,
      });
      expect(plan.task_input_chars).toBe(TASK_INPUT_MAX_CHARS);
      expect(plan.problems.join("; ")).not.toContain(SAFETY_CODES.task_input_too_long);
    } finally {
      fixture.cleanup();
    }
  });
});
