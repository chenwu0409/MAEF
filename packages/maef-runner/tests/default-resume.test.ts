/**
 * The round that comes next.
 *
 * A round that stopped because the network of the machine broke or
 * because the quota of the plan is gone is **not** a round that is gone:
 * the next round continues **this** round — the same round number, the
 * same ledger, the original message is not sent again.
 *
 * The rule is written once, in `src/resume-policy.ts`, and these tests
 * watch it hold on both sides:
 *
 * - only three situations open a new round, and they are enumerable;
 * - every other stop continues the round that stopped;
 * - a round that stopped on an upstream fault is **resumable**, and the
 *   terminal row says so and names the action that follows;
 * - a round that ended or that was refused may not go on.
 *
 * The three situations are imported from the rule and never written
 * again here: a test that re-types them proves a second copy of the rule.
 */

import { describe, expect, it } from "vitest";
import {
  CONTINUE_THE_SAME_ROUND,
  NEW_ROUND_ALLOWED_SITUATIONS,
  NEW_ROUND_SITUATION_WORDING,
  OPEN_A_NEW_ROUND,
  decideResume,
  type NewRoundSituation,
  type ResumeInput,
} from "../src/resume-policy.js";
import { readTerminalRows, ROUND_TERMINAL_UPSTREAM_FAULT_REASON } from "../src/round-terminal.js";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

/**
 * The three situations of the rule.
 *
 * They are read out of the rule itself and not written here.
 */
const [OWNER_SAYS_RESTART, BOUND_THING_CHANGED, TERMINAL_STATE_CANNOT_CONTINUE] =
  NEW_ROUND_ALLOWED_SITUATIONS;

/**
 * The input of the rule for one situation that holds.
 *
 * The key of the fact is the situation itself, so the test never writes
 * the name of a situation a second time.
 */
function factsOf(situation: NewRoundSituation): ResumeInput {
  return { [situation]: true };
}

/**
 * The answer of a work loop that stopped on an upstream fault.
 *
 * The child of the round prints its answer on its standard output, and
 * the answer carries the continuation of the run: whether the run may
 * go on, the action that follows by default and the fault of the
 * upstream that stopped it.
 */
function answerWithUpstreamFault(fault: "network_error" | "quota_exhausted"): string {
  return JSON.stringify({
    run_id: "run-test-01",
    state: "paused",
    blocked_reason: `model_${fault}`,
    continuation: {
      resumable: true,
      default_action: CONTINUE_THE_SAME_ROUND,
      upstream_fault: fault,
    },
  });
}

/**
 * Run a round whose work loop stopped with the code 1.
 *
 * The run of the ledger is still `active` when the round ends, so that
 * a round that is written down as `lost` is possible: the question the
 * test asks is whether an upstream fault is one of those rounds.
 */
async function runRoundStoppedOn(
  fault: "network_error" | "quota_exhausted",
): Promise<{ outcome: Awaited<ReturnType<typeof runRound>>; row: Record<string, unknown> }> {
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
            stdout: answerWithUpstreamFault(fault),
            stderr: "",
            error: null,
          },
          failure: {
            type: "WorkLoopFailure",
            message: "the work loop of the round stopped with the code 1",
            step: "run_work_loop",
            stack: null,
            code: "MAEFRUN-WKL-001",
          },
        }),
        readRunOf: async () => ({
          run_id: fixture.spec.run_id,
          state: "active",
          deadline_at: "2026-11-19T12:00:00.000Z",
          budget_total: 12,
        }),
      }) as never,
    });
    const rows = readTerminalRows(fixture.paths.roundRoot);
    return { outcome, row: rows[rows.length - 1] as unknown as Record<string, unknown> };
  } finally {
    fixture.cleanup();
  }
}

describe("the situations in which a new round may be opened", () => {
  it("names exactly three situations", () => {
    expect(NEW_ROUND_ALLOWED_SITUATIONS).toHaveLength(3);
    expect(NEW_ROUND_ALLOWED_SITUATIONS).toContain(OWNER_SAYS_RESTART);
    expect(NEW_ROUND_ALLOWED_SITUATIONS).toContain(BOUND_THING_CHANGED);
    expect(NEW_ROUND_ALLOWED_SITUATIONS).toContain(TERMINAL_STATE_CANNOT_CONTINUE);
  });

  it("opens a new round when the owner says so in words", () => {
    const decision = decideResume(factsOf(OWNER_SAYS_RESTART));
    expect(decision.action).toBe(OPEN_A_NEW_ROUND);
    expect(decision.situation).toBe(OWNER_SAYS_RESTART);
    expect(decision.reason).not.toBe("");
  });

  it("opens a new round when the thing the round is bound to really changed", () => {
    const decision = decideResume(factsOf(BOUND_THING_CHANGED));
    expect(decision.action).toBe(OPEN_A_NEW_ROUND);
    expect(decision.situation).toBe(BOUND_THING_CHANGED);
  });

  it("opens a new round when the terminal state really cannot be continued", () => {
    const decision = decideResume(factsOf(TERMINAL_STATE_CANNOT_CONTINUE));
    expect(decision.action).toBe(OPEN_A_NEW_ROUND);
    expect(decision.situation).toBe(TERMINAL_STATE_CANNOT_CONTINUE);
  });

  it("continues the round that stopped when no situation holds", () => {
    const decision = decideResume({});
    expect(decision.action).toBe(CONTINUE_THE_SAME_ROUND);
    expect(decision.situation).toBeNull();
    // The reason names the three situations, so that a reader of the
    // answer learns when a new round may be opened.
    for (const situation of NEW_ROUND_ALLOWED_SITUATIONS) {
      expect(decision.reason).toContain(NEW_ROUND_SITUATION_WORDING[situation]);
    }
    expect(decision.reason).toContain("下一轮默认续同一轮次");
  });
});

describe("a round that stopped on an upstream fault", () => {
  it("is resumable and the terminal row says that this round goes on", async () => {
    const { outcome, row } = await runRoundStoppedOn("network_error");

    // The exit code stays the code of a round that did not finish.
    expect(outcome.exitCode).toBe(1);
    expect(outcome.refused).toBe(false);

    // The answer of the round says that it may go on and names the
    // action that follows.
    expect(outcome.resumable).toBe(true);
    expect(outcome.default_action).toBe(CONTINUE_THE_SAME_ROUND);

    // The terminal row says the same thing, with the fixed code of the
    // reason.
    expect(row["state"]).toBe("failed");
    expect(row["resumable"]).toBe(true);
    expect(row["reason"]).toBe(ROUND_TERMINAL_UPSTREAM_FAULT_REASON);
    expect(row["default_action"]).toBe(CONTINUE_THE_SAME_ROUND);
    expect(row["who_stopped"]).toBe("the upstream of the model");
    expect(String(row["detail"])).toContain("this round may go on");

    // A round that stopped on an upstream fault has not lost its run:
    // the world outside the round broke, the round did not go away.
    expect(row["state"]).not.toBe("lost");
  });
});

describe("a round that ended or that was refused", () => {
  it("may not go on, and the terminal row says so", async () => {
    const fixture = makeRoundFixture();
    try {
      // A round that ended with every step in order.
      const finished = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          readRunOf: async () => ({
            run_id: fixture.spec.run_id,
            state: "active",
            deadline_at: "2026-11-19T12:00:00.000Z",
            budget_total: 12,
          }),
        }) as never,
      });
      expect(finished.ok).toBe(true);
      expect(finished.resumable).toBe(false);
      const rows = readTerminalRows(fixture.paths.roundRoot);
      const done = rows[rows.length - 1]!;
      expect(done.state).toBe("completed");
      expect(done.resumable).toBe(false);
      // A round that is done cannot be continued: the next round is a
      // new one, and that is the third situation of the rule.
      expect(done.default_action).toBe(OPEN_A_NEW_ROUND);
    } finally {
      fixture.cleanup();
    }

    const refusedFixture = makeRoundFixture();
    try {
      // A round that the guard of the binding refused.
      const refused = await runRound({
        specFile: refusedFixture.specFile,
        approvalFile: refusedFixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async () => ({
            children: [],
            discovery: { storeId: "store-fixture", executionEpoch: 1, pid: 4242, port: 52390 },
            readiness: { attempts: 1 },
            workLoop: { exit_code: 3, timed_out: false, stdout: "", stderr: "", error: null },
            failure: {
              type: "WorkLoopRefusal",
              message: "the work loop of the round was refused",
              step: "run_work_loop",
              stack: null,
              code: "MAEFRUN-WKL-002",
            },
          }),
          readRunOf: async () => ({
            run_id: refusedFixture.spec.run_id,
            state: "paused",
            deadline_at: "2026-11-19T12:00:00.000Z",
            budget_total: 12,
          }),
        }) as never,
      });
      expect(refused.refused).toBe(true);
      expect(refused.resumable).toBe(false);
      const refusedRows = readTerminalRows(refusedFixture.paths.roundRoot);
      const row = refusedRows[refusedRows.length - 1]!;
      expect(row.state).toBe("refused");
      expect(row.resumable).toBe(false);
      expect(row.default_action).toBe(OPEN_A_NEW_ROUND);
    } finally {
      refusedFixture.cleanup();
    }
  });
});
