/**
 * A round that the guard of the binding refused.
 *
 * The real round `meet-us-20261204-5` of the 4th of December 2026 was
 * stopped by the guard of the binding: the rules of the run could not be
 * delivered whole, so the run was refused. The host wrote it down as a
 * round that **failed** and that could be **resumed** — the exit code was
 * 1 and the terminal row said `resumable=true` — while the pause row of
 * the very same run said "this run may not be continued: the resume runs
 * the same guard of the binding and is refused as well".
 *
 * Two records of one round contradicted each other, and the reader had no
 * way to tell which one was true.
 *
 * These tests watch the host do it the other way round:
 *
 * - a refusal of the guard ends with the **code 3**, and not with the code
 *   of a round that did not finish;
 * - the terminal row says `refused` and that the round **may not be
 *   continued**;
 * - the terminal row and the pause row say **the same sentence**, so that
 *   the two records of one round cannot drift apart.
 */

import { describe, expect, it } from "vitest";
import { SAFETY_CODES } from "../src/lib/contract.js";
import { readTerminalRows } from "../src/round-terminal.js";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

/**
 * The sentence of the pause row of the run and of the terminal row.
 *
 * It is written down twice — once by the orchestrator, once by the runner
 * — and the project test `tests/project/guard-refusal-wording.test.ts`
 * watches that the two copies are the same words.
 */
const NOT_CONTINUABLE =
  "this run may not be continued: the resume runs the same guard of the binding and is refused as well; a new run and a decision of a human are needed";

describe("a round that the guard of the binding refused", () => {
  it("ends with the code of a refusal and a terminal row that may not be continued", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          // The work loop of the round was refused by the guard of the
          // binding: it ended with the code 3 and it says so in its own
          // words.
          runPhases: async () => ({
            children: [],
            discovery: { storeId: "store-fixture", executionEpoch: 1, pid: 4242, port: 52390 },
            readiness: { attempts: 1 },
            workLoop: {
              exit_code: 3,
              timed_out: false,
              stdout: "",
              stderr: "",
              error: null,
            },
            failure: {
              type: "WorkLoopRefusal",
              message: "the work loop of the round was refused",
              step: "run_work_loop",
              stack: null,
              code: SAFETY_CODES.work_loop_refused,
            },
          }),
          readRunOf: async () => ({
            run_id: fixture.spec.run_id,
            state: "paused",
            deadline_at: "2026-11-19T12:00:00.000Z",
            budget_total: 12,
          }),
        }) as never,
      });

      // The refusal: the code 3, and not the code of a round that did not
      // finish.
      expect(outcome.refused).toBe(true);
      expect(outcome.exitCode).toBe(3);
      expect(outcome.code).toBe(SAFETY_CODES.work_loop_refused);

      // The trace: the terminal row says that the round was refused and
      // that it may not be continued.
      const rows = readTerminalRows(fixture.paths.roundRoot);
      const row = rows[rows.length - 1]!;
      expect(row.state).toBe("refused");
      expect(row.resumable).toBe(false);
      expect(row.who_stopped).toBe("the guard of the binding of the run");
      expect(row.reason).toBe(SAFETY_CODES.work_loop_refused);

      // The terminal row and the pause row of the run say the same thing.
      expect(row.detail).toContain(NOT_CONTINUABLE);
    } finally {
      fixture.cleanup();
    }
  });

  it("keeps the code of a refusal apart from the code of a round that failed", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async () => ({
            children: [],
            discovery: { storeId: "store-fixture", executionEpoch: 1, pid: 4242, port: 52390 },
            readiness: { attempts: 1 },
            workLoop: {
              exit_code: 1,
              timed_out: false,
              stdout: "",
              stderr: "",
              error: null,
            },
            failure: {
              type: "WorkLoopFailure",
              message: "the work loop of the round stopped with the code 1",
              step: "run_work_loop",
              stack: null,
              code: SAFETY_CODES.work_loop_error,
            },
          }),
          readRunOf: async () => ({
            run_id: fixture.spec.run_id,
            state: "paused",
            deadline_at: "2026-11-19T12:00:00.000Z",
            budget_total: 12,
          }),
        }) as never,
      });

      // A round that failed is not a round that was refused: the code
      // stays 1, and the row says "failed".
      expect(outcome.refused).toBe(false);
      expect(outcome.exitCode).toBe(1);
      const rows = readTerminalRows(fixture.paths.roundRoot);
      const row = rows[rows.length - 1]!;
      expect(row.state).toBe("failed");
      expect(row.resumable).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });
});
