/**
 * The grant of a command that carries the marker of its arguments.
 *
 * The marker is the form that lets one grant line cover every argument of
 * one command (the standing helper that reads its own arguments). A task
 * writes that line down twice: once in the ceiling of the task and once in
 * the grant of the role that may run it.
 *
 * The comparison of the two lines is not the comparison of a request with a
 * grant. A request carries arguments, and the arguments are read as
 * arguments; a grant line that carries the marker is the line the human
 * wrote down. Reading the grant line as a request made every task that
 * granted such a command unusable: the round refused to start before a
 * single role had been called.
 *
 * This file gives that reading a test that does not need a real round:
 *
 * | the case | what it shows |
 * |---|---|
 * | "the grant line of a role is inside the ceiling line" | the marker form is usable again |
 * | "a command that is not in the ceiling is still refused" | the fix does not open the ceiling |
 * | "a ceiling without the marker does not cover a grant with the marker" | the arguments still need the marker |
 * | "a chained command is refused" | the shape of a grant is still checked |
 * | "a request with the marker is still refused" | the runtime request path is untouched |
 */

import { describe, expect, it } from "vitest";
import { checkScopeSubset, isInsideScope, validateTaskPolicy } from "../src/policy.js";

const HELPER = "cmd /c F:/tools/search.cmd";

/** The policy of a task whose ceiling carries the marker of the arguments. */
function policyWith(roleCommands: readonly string[], ceiling: readonly string[] = [HELPER + " *"]) {
  return {
    files: [],
    commands: [...ceiling],
    network: [],
    budget: 1,
    wallClockMs: 1000,
    requestTimeoutMs: 1000,
    roleCommands: { builder: [...roleCommands] },
  };
}

describe("the grant of a command that carries the marker of its arguments", () => {
  it("says that the grant line of a role is inside the ceiling line", () => {
    expect(validateTaskPolicy(policyWith([HELPER + " *"]) as never)).toEqual([]);
  });

  it("says that a grant line with arguments is inside the ceiling line", () => {
    expect(validateTaskPolicy(policyWith([HELPER + " --root Java"]) as never)).toEqual([]);
  });

  it("still refuses a command that the ceiling does not carry", () => {
    const violations = validateTaskPolicy(policyWith([HELPER + " *", "cmd /c F:/tools/other.cmd *"]) as never);
    expect(violations.map((violation) => violation.field)).toEqual(["commands"]);
    expect(violations.map((violation) => violation.value)).toEqual(["cmd /c F:/tools/other.cmd *"]);
  });

  it("still refuses a grant that carries the marker when the ceiling does not", () => {
    const violations = validateTaskPolicy(policyWith([HELPER + " *"], [HELPER]) as never);
    expect(violations.map((violation) => violation.field)).toEqual(["commands"]);
  });

  it("still refuses a chained command", () => {
    const violations = validateTaskPolicy(policyWith([HELPER + " * && echo x"]) as never);
    expect(violations.map((violation) => violation.field)).toEqual(["commands"]);
    expect(violations[0]?.reason).toBe("the request chains other commands");
  });

  it("leaves the request path of the runtime as it was", () => {
    // A request carries arguments, and the arguments are read as
    // arguments; the marker of a request is a request for a pattern and is
    // refused.
    expect(isInsideScope("commands", HELPER + " --root Java", HELPER + " *")).toBe(true);
    expect(isInsideScope("commands", HELPER + " --root Java && echo x", HELPER + " *")).toBe(false);
    expect(isInsideScope("commands", HELPER + " *", HELPER + " *")).toBe(false);
    expect(checkScopeSubset("commands", [HELPER + " *"], [HELPER + " *"])).toHaveLength(1);
  });
});
