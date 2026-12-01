/**
 * The materials of a round: the plan is written before the freeze, and a
 * refusal names the field that has to be fixed.
 *
 * Two things went wrong in the real rounds, and both are covered here:
 *
 *   - the preparation refused a round and said only "prepare_refused", so
 *     nobody could tell which field of the round was wrong;
 *   - an execution plan that is empty would be approved as it is, and the
 *     round would run without a plan.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planRound } from "../src/plan.js";
import { prepareRound } from "../src/prepare.js";
import { makeRoundFixture, fixtureModelChoice } from "./helpers.js";

describe("the preparation names the field that has to be fixed", () => {
  it("says which field of the round breaks the contract", () => {
    const fixture = makeRoundFixture();
    try {
      const spec = JSON.parse(readFileSync(fixture.specFile, "utf8")) as Record<string, unknown>;
      spec["accepted_dependency_exception"] = "";
      writeFileSync(fixture.specFile, JSON.stringify(spec, null, 2), "utf8");
      const prepared = prepareRound({
        specFile: fixture.specFile,
        requestFile: fixture.taskInputFile,
        ownerChoice: fixtureModelChoice(),
      });
      expect(prepared.ok).toBe(false);
      expect(prepared.problem).toBe("prepare_refused");
      expect(prepared.reason).toBeTruthy();
      expect(prepared.reason).toContain("accepted_dependency_exception");
    } finally {
      fixture.cleanup();
    }
  });
});

describe("an empty execution plan is refused", () => {
  it("names the file that has to be written", () => {
    const fixture = makeRoundFixture();
    try {
      writeFileSync(fixture.paths.planFile, "   \n", "utf8");
      const plan = planRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        now: fixture.now,
      });
      expect(plan.ok).toBe(false);
      expect(plan.problems.join("; ")).toContain("the execution plan of the round is empty");
      expect(plan.problems.join("; ")).toContain(fixture.paths.planFile);
    } finally {
      fixture.cleanup();
    }
  });

  it("accepts a plan that has words", () => {
    const fixture = makeRoundFixture();
    try {
      const plan = planRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        now: fixture.now,
      });
      expect(plan.problems.join("; ")).not.toContain("the execution plan of the round is empty");
    } finally {
      fixture.cleanup();
    }
  });
});
