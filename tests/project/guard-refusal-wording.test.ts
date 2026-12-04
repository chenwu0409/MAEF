import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The terminal row of a round and the pause row of its run say the same
 * thing.
 *
 * The real round `meet-us-20261204-5` of the 4th of December 2026 was
 * refused by the guard of the binding. The host wrote the refusal down as
 * a round that failed and that could be resumed, while the pause row of
 * the very same run said "this run may not be continued". Two records of
 * one round contradicted each other.
 *
 * The refusal is now written down twice — once by the runner, which writes
 * the terminal row of the round, and once by the orchestrator, which writes
 * the pause row of the run — and the two copies have to be the same
 * words. This check is what keeps them from drifting apart.
 */

const RUNNER = "packages/maef-runner/src/run.ts";
const ORCHESTRATOR = "packages/maef-orchestrator/src/service.ts";

const NOT_CONTINUABLE =
  "this run may not be continued: the resume runs the same guard of the binding and is refused as well; a new run and a decision of a human are needed";

describe("the two records of a refusal say the same thing", () => {
  it("writes the same sentence into the terminal row and into the pause row", () => {
    const runner = readFileSync(RUNNER, "utf8");
    const orchestrator = readFileSync(ORCHESTRATOR, "utf8");
    expect(runner).toContain(NOT_CONTINUABLE);
    expect(orchestrator).toContain(NOT_CONTINUABLE);
  });
});
