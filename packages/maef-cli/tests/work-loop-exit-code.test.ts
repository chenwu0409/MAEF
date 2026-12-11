/**
 * The exit code of a command of the work loop.
 *
 * The host has to be able to tell three different things apart:
 *
 * - the run is over and it ended the way it was supposed to (**0**);
 * - the run was **refused** by the guard of the binding and it may not be
 *   continued (**3**);
 * - the run did not finish — it waits for a human, it ran out of its
 *   budget, or a step of it failed (**1**).
 *
 * The real round `meet-us-20261204-5` showed what happens when the second
 * one is reported as the third one: the refusal of the guard ended with the
 * code 1 and the terminal row said "failed, and it may be resumed", while
 * the pause row of the same run said "this run may not be continued".
 */

import { describe, expect, it } from "vitest";
import { workLoopExitCodeOf } from "../src/work-loop-commands.js";

describe("the exit code of a command of the work loop", () => {
  it("gives the code of a finished run", () => {
    expect(workLoopExitCodeOf({ state: "completed", blocked_reason: null })).toBe(0);
  });

  it("gives the code of a refusal when the guard of the binding refused the run", () => {
    expect(workLoopExitCodeOf({ state: "paused", blocked_reason: "baseline_version_mismatch" })).toBe(3);
  });

  it("gives the code of a round that did not finish when it waits for a human", () => {
    expect(workLoopExitCodeOf({ state: "paused", blocked_reason: "unknown_outcome" })).toBe(1);
    expect(workLoopExitCodeOf({ state: "paused", blocked_reason: "budget_exhausted" })).toBe(1);
    expect(workLoopExitCodeOf({ state: "active", blocked_reason: null })).toBe(1);
  });

  it("gives the code of a finished run even when the run carries an old pause", () => {
    expect(workLoopExitCodeOf({ state: "completed", blocked_reason: "baseline_version_mismatch" })).toBe(0);
  });
});
