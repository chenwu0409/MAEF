/**
 * E3: the ownership of the directories of the round.
 *
 * The evidence of a round has to live inside the `evidence_dir` of that
 * round, and the family `run-N-execution-*` of a round is never run twice:
 * the evidence of an earlier attempt of the **same** round blocks the
 * round, and the evidence of another round does not.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRoundSpec } from "../src/round-spec.js";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("E3 the ownership of the directories", () => {
  it("refuses a spec whose evidence directory is outside the project directory", () => {
    const fixture = makeRoundFixture({
      mutateSpec: (spec) => {
        spec.evidence_dir = join(fixtureRootPlaceholder(), "somewhere-else");
      },
    });
    try {
      expect(() => readRoundSpec(fixture.specFile)).toThrowError(/evidence directory/);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the round when the evidence of an earlier attempt of the same round is there", async () => {
    const fixture = makeRoundFixture();
    try {
      mkdirSync(fixture.evidenceDir, { recursive: true });
      writeFileSync(
        join(fixture.evidenceDir, `${fixture.spec.run_id}-execution-2026-11-19T10-00-00-000Z.json`),
        "{}\n",
        { encoding: "utf8" },
      );
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.refused).toBe(true);
      expect(outcome.steps.find((step) => step.name === "check_ownership")?.ok).toBe(false);
      expect(outcome.reason).toContain(fixture.spec.run_id);
    } finally {
      fixture.cleanup();
    }
  });

  it("does not refuse the round because of the evidence of another round", async () => {
    const fixture = makeRoundFixture();
    try {
      mkdirSync(fixture.evidenceDir, { recursive: true });
      writeFileSync(
        join(fixture.evidenceDir, "run-other-execution-2026-11-19T10-00-00-000Z.json"),
        "{}\n",
        { encoding: "utf8" },
      );
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.steps.find((step) => step.name === "check_ownership")?.ok).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });
});

/** The root of the temporary directory of the machine, for the negative case. */
function fixtureRootPlaceholder(): string {
  return "C:/outside-of-the-project";
}
