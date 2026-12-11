import { describe, expect, it } from "vitest";
import {
  checkScopeSubset,
  isInsideScope,
  parseCommandRule,
  parseScriptWildcard,
  scriptWildcardProblem,
  validateTaskPolicy,
} from "../src/policy";
import { commandBaselinesOf, scopeChecklist, scriptWildcardFormsOf } from "../src/answer-shape";

/**
 * The script wildcard: the one grant that carries a wildcard and is still
 * a grant.
 *
 * The framework used to compare a command with the granted command as one
 * whole string, so a role that wrote its own script in the round could
 * hand the script over and not run it: the script was not in the whitelist
 * and no approval could make it a command.
 *
 * The form that opens it is narrow on purpose:
 *
 *   "<interpreter> <directory>/<name>.<extension>"
 *
 * The interpreter is one of the interpreters, the path is relative to the
 * project, the wildcard is in the name of the file and in no directory of
 * it, and the extension is fixed. The grant covers the scripts of the
 * directory **and of the directories below it**, because the wildcard of
 * the runtime crosses the separators; the host reads the same wildcard, so
 * that a grant is never wider at the runtime than it is on the paper.
 */
describe("the script wildcard of a grant", () => {
  it("reads the form that it names", () => {
    const parsed = parseScriptWildcard("node build/scripts/*.mjs");
    expect(parsed?.kind).toBe("script_wildcard");
    expect(parsed?.interpreter).toBe("node");
    expect(parsed?.directory).toBe("build/scripts");
    expect(parsed?.name).toBe("*");
    expect(parsed?.extension).toBe(".mjs");
  });

  it("is not a command of the two other forms", () => {
    // The script wildcard is a form of its own: it is neither the command
    // itself nor the command with the marker of the arguments.
    expect(parseCommandRule("node build/scripts/*.mjs")).toBeNull();
  });

  it("refuses a wildcard that is in a directory", () => {
    expect(parseScriptWildcard("node build/*/x.mjs")).toBeNull();
    expect(scriptWildcardProblem("node build/*/x.mjs")).toContain("wildcard may only be in the name");
  });

  it("refuses a grant that carries more than the interpreter and the path", () => {
    expect(parseScriptWildcard("node build/scripts/*.mjs --flag")).toBeNull();
    expect(scriptWildcardProblem("node build/scripts/*.mjs --flag")).toContain("two");
  });

  it("refuses an extension that is not the extension of a script", () => {
    expect(parseScriptWildcard("node build/scripts/*.txt")).toBeNull();
    expect(scriptWildcardProblem("node build/scripts/*.txt")).toContain("extension");
  });

  it("refuses a path that leaves the project", () => {
    expect(parseScriptWildcard("node ../outside/*.mjs")).toBeNull();
    expect(parseScriptWildcard("node /etc/*.mjs")).toBeNull();
    expect(parseScriptWildcard("node C:/Windows/*.mjs")).toBeNull();
  });

  it("refuses a grant that names no directory", () => {
    expect(parseScriptWildcard("node *.mjs")).toBeNull();
    expect(scriptWildcardProblem("node *.mjs")).toContain("directory");
  });

  it("refuses a program that is not an interpreter", () => {
    expect(parseScriptWildcard("rm build/scripts/*.sh")).toBeNull();
    expect(scriptWildcardProblem("rm build/scripts/*.sh")).toBeNull();
  });

  it("refuses a wildcard of a shape that is not a name", () => {
    expect(parseScriptWildcard("node build/scripts/?.mjs")).toBeNull();
    expect(parseScriptWildcard("node build/scripts/*?.mjs")).toBeNull();
  });

  it("accepts the policy that carries it", () => {
    expect(
      validateTaskPolicy({
        files: ["build/scripts/**"],
        commands: ["node build/scripts/*.mjs"],
        network: [],
        budget: 4,
        wallClockMs: 900_000,
        requestTimeoutMs: 5_000,
      }),
    ).toEqual([]);
  });

  it("refuses the policy that carries a wildcard of another shape", () => {
    const violations = validateTaskPolicy({
      files: [],
      commands: ["node build/scripts/*.txt"],
      network: [],
      budget: 4,
      wallClockMs: 900_000,
      requestTimeoutMs: 5_000,
    });
    expect(violations.map((violation) => violation.field)).toEqual(["commands"]);
    expect(violations[0]?.reason).toContain("extension");
  });
});

describe("the request of a script", () => {
  const WILDCARD = "node build/scripts/*.mjs";

  it("is inside the grant that names the family", () => {
    expect(isInsideScope("commands", "node build/scripts/leo-recompute.mjs", WILDCARD)).toBe(true);
    expect(isInsideScope("commands", "node build/scripts/claire-verify.mjs", WILDCARD)).toBe(true);
  });

  it("is inside the grant that names the family, below the directory as well", () => {
    // The wildcard of the runtime crosses the separators, so the grant
    // covers the scripts of the directories below the directory of the
    // grant. The host reads the same wildcard and does not narrow it.
    expect(isInsideScope("commands", "node build/scripts/nested/deep.mjs", WILDCARD)).toBe(true);
  });

  it("is outside the grant when it carries arguments of its own", () => {
    expect(isInsideScope("commands", "node build/scripts/leo-recompute.mjs --flag", WILDCARD)).toBe(false);
  });

  it("is outside the grant of another interpreter", () => {
    expect(isInsideScope("commands", "python build/scripts/leo-recompute.mjs", WILDCARD)).toBe(false);
  });

  it("is outside the grant of another directory", () => {
    expect(isInsideScope("commands", "node build/other/leo-recompute.mjs", WILDCARD)).toBe(false);
    expect(isInsideScope("commands", "node build/scriptsx/leo-recompute.mjs", WILDCARD)).toBe(false);
  });

  it("is outside the grant when the extension is another one", () => {
    expect(isInsideScope("commands", "node build/scripts/leo-recompute.js", WILDCARD)).toBe(false);
  });

  it("is outside the grant when the path leaves the project", () => {
    expect(isInsideScope("commands", "node ../outside/leo-recompute.mjs", WILDCARD)).toBe(false);
  });

  it("is outside the grant of another family", () => {
    expect(isInsideScope("commands", "node build/scripts/leo-recompute.mjs", "node build/tools/*.mjs")).toBe(
      false,
    );
  });

  it("is refused by the check of a request of the round", () => {
    expect(
      checkScopeSubset("commands", ["node build/scripts/leo-recompute.mjs"], [WILDCARD]),
    ).toEqual([]);
    expect(
      checkScopeSubset("commands", ["node build/tools/leo-recompute.mjs"], [WILDCARD]),
    ).toHaveLength(1);
  });
});

describe("the checklist of a scope with a script wildcard", () => {
  const policy = {
    files: ["build/scripts/**"],
    commands: ["pnpm run test", "node build/scripts/*.mjs"],
    network: [],
    budget: 4,
    wallClockMs: 900_000,
    requestTimeoutMs: 5_000,
  };

  it("keeps the wildcard out of the list of the bases", () => {
    // A role that copies a wildcard into a request asks for a family of
    // commands instead of one script.
    expect(commandBaselinesOf(policy.commands)).toEqual(["pnpm run test"]);
  });

  it("gives the form of the request of a script", () => {
    expect(scriptWildcardFormsOf(policy.commands)).toEqual(["node build/scripts/<文件名>.mjs"]);
  });

  it("tells the role to write the name of its own script", () => {
    const checklist = scopeChecklist(policy, "builder");
    expect(checklist).toContain("命令通配位");
    expect(checklist).toContain("node build/scripts/<文件名>.mjs");
  });
});
