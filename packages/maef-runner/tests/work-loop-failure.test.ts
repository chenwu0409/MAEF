/**
 * The failure of a round whose work loop stopped.
 *
 * The output of a child is text that may carry a secret, so it is never
 * repeated in a reason or in a step. A round that stopped anyway still has
 * to name the problem: a bare exit code leaves the operator with nothing to
 * act on. The name is a fixed code and a pointer to the evidence.
 */

import { describe, expect, it } from "vitest";
import { workLoopFailureOf } from "../src/run.js";
import { SAFETY_CODES } from "../src/lib/contract.js";

describe("the failure of a stopped work loop", () => {
  it("gives no failure when the work loop ended with the code zero", () => {
    expect(workLoopFailureOf({ exit_code: 0, timed_out: false })).toBeNull();
  });

  it("names the fixed code of the problem and points at the evidence", () => {
    const failure = workLoopFailureOf({ exit_code: 1, timed_out: false, stderr: "some output" });
    expect(failure).not.toBeNull();
    expect(failure!.code).toBe(SAFETY_CODES.work_loop_error);
    expect(failure!.step).toBe("run_work_loop");
    expect(failure!.message).toContain(SAFETY_CODES.work_loop_error);
    expect(failure!.message).toContain("evidence");
  });

  it("does not repeat the output of the child", () => {
    const secret = "fake-credential-value-0000";
    const failure = workLoopFailureOf({
      exit_code: 1,
      timed_out: false,
      stderr: `{"error":{"code":"INVALID_INPUT","message":"the credential ${secret} is wrong"}}`,
    });
    expect(failure!.message).not.toContain(secret);
    expect(failure!.message).not.toContain("INVALID_INPUT");
  });

  it("gives the code of a timeout when the work loop ran out of time", () => {
    const failure = workLoopFailureOf({ exit_code: null, timed_out: true });
    expect(failure).not.toBeNull();
    expect(failure!.code).toBe(SAFETY_CODES.work_loop_timeout);
    expect(failure!.message).toContain(SAFETY_CODES.work_loop_timeout);
  });
});
