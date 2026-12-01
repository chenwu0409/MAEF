import { describe, expect, it } from "vitest";
import {
  checkScopeSubset,
  comparePathRelation,
  isInsideScope,
  isSafeCommand,
  isSafeCommandArguments,
  isSafeHost,
  isSafeRelativePath,
  parseCommandRule,
  parsePathRule,
  validateTaskPolicy,
} from "../src/policy";

/**
 * The scope a human grants to one task.
 *
 * The scope is the ceiling of the run: a role that asks for more than the
 * ceiling gets nothing, not a smaller scope. These tests check the ceiling
 * itself and the check of a request against it.
 *
 * The rules of the scope changed with the repair package 1: a request is
 * checked on its own shape first, and the comparison is on components
 * instead of on characters. A path rule says what it covers, a command is
 * the granted command in full, and a host is the granted host unless the
 * human wrote the wildcard.
 */

describe("the paths of a scope", () => {
  it("accepts a relative path inside the project", () => {
    expect(isSafeRelativePath("packages/maef-orchestrator/src")).toBe(true);
    expect(isSafeRelativePath("docs/reviews/report.md")).toBe(true);
    expect(isSafeRelativePath("./packages")).toBe(true);
  });

  it("refuses a path that leaves the project", () => {
    expect(isSafeRelativePath("../outside")).toBe(false);
    expect(isSafeRelativePath("packages/../../outside")).toBe(false);
    expect(isSafeRelativePath("/etc/passwd")).toBe(false);
    expect(isSafeRelativePath("C:/Windows/System32")).toBe(false);
    expect(isSafeRelativePath("~/.ssh/id_rsa")).toBe(false);
    expect(isSafeRelativePath("")).toBe(false);
    expect(isSafeRelativePath("   ")).toBe(false);
  });

  it("refuses a path with more than one meaning", () => {
    expect(isSafeRelativePath("docs/report.md:stream")).toBe(false);
    expect(isSafeRelativePath("\\\\host\\share\\file")).toBe(false);
    expect(isSafeRelativePath("docs/report.")).toBe(false);
    expect(isSafeRelativePath("docs/report ")).toBe(false);
    expect(isSafeRelativePath("docs/con")).toBe(false);
  });

  it("reads a backslash path like a slash path", () => {
    expect(isSafeRelativePath("packages\\maef-orchestrator\\src")).toBe(true);
    expect(isSafeRelativePath("packages\\..\\outside")).toBe(false);
  });
});

describe("the commands of a scope", () => {
  it("accepts one command", () => {
    expect(isSafeCommand("pnpm run test")).toBe(true);
    expect(isSafeCommand("python scripts/validate-kit.py")).toBe(true);
  });

  it("refuses a chain of commands", () => {
    expect(isSafeCommand("pnpm run test && rm -rf /")).toBe(false);
    expect(isSafeCommand("pnpm run test; rm -rf /")).toBe(false);
    expect(isSafeCommand("pnpm run test | tee log.txt")).toBe(false);
    expect(isSafeCommand("pnpm run test `whoami`")).toBe(false);
    expect(isSafeCommand("pnpm run test $HOME")).toBe(false);
    expect(isSafeCommand("pnpm run test > out.txt")).toBe(false);
    expect(isSafeCommand("pnpm run test\nrm -rf /")).toBe(false);
    expect(isSafeCommand("")).toBe(false);
  });
});

describe("a granted command that carries its arguments", () => {
  it("tells the plain command from the command with arguments", () => {
    expect(parseCommandRule("cmd /c F:/tools/search.cmd")?.kind).toBe("exact");
    expect(parseCommandRule("cmd /c F:/tools/search.cmd *")?.kind).toBe("with_arguments");
    expect(parseCommandRule("cmd /c F:/tools/search.cmd *")?.base).toBe("cmd /c F:/tools/search.cmd");
  });

  it("refuses a rule that is a pattern and not a command", () => {
    expect(parseCommandRule("pnpm run test --reporter=*")).toBeNull();
    expect(parseCommandRule("pnpm run test?")).toBeNull();
    expect(parseCommandRule("pnpm run test * --reporter=dot")).toBeNull();
    // The marker at the end is the one form that is a command with its
    // arguments and not a pattern.
    expect(parseCommandRule("pnpm run *")?.kind).toBe("with_arguments");
    expect(parseCommandRule("")).toBeNull();
    expect(parseCommandRule("pnpm run test && rm -rf /")).toBeNull();
  });

  it("accepts arguments that stay inside the project", () => {
    expect(isSafeCommandArguments("--root Java/meetus-api/src/main/java")).toBe(true);
    expect(isSafeCommandArguments("--pattern convertEnumField")).toBe(true);
    expect(isSafeCommandArguments("Java/meetus-api/src/main/java/com/meetus/X.java")).toBe(true);
  });

  it("refuses arguments that chain, redirect or expand", () => {
    expect(isSafeCommandArguments("--root a && echo x")).toBe(false);
    expect(isSafeCommandArguments("--root a | tee log.txt")).toBe(false);
    expect(isSafeCommandArguments("--root a; echo x")).toBe(false);
    expect(isSafeCommandArguments("--root a > out.txt")).toBe(false);
    expect(isSafeCommandArguments("--root $HOME")).toBe(false);
    expect(isSafeCommandArguments("--root `whoami`")).toBe(false);
    expect(isSafeCommandArguments("--root a\nrm -rf /")).toBe(false);
  });

  it("refuses arguments that leave the project", () => {
    expect(isSafeCommandArguments("--root C:/Windows")).toBe(false);
    expect(isSafeCommandArguments("/etc/passwd")).toBe(false);
    expect(isSafeCommandArguments("..\\outside")).toBe(false);
    expect(isSafeCommandArguments("--include ../*.java")).toBe(false);
    expect(isSafeCommandArguments("")).toBe(false);
  });

  // The two forms that the command surface was opened to on 2026-11-27: a
  // quoted literal and a path pattern. Before that, a grant of one line
  // could not stand for the family of its uses, and every phrase and every
  // pattern needed a grant of its own.
  it("accepts a quoted literal and a path pattern", () => {
    expect(isSafeCommandArguments("--pattern \"quoted\"")).toBe(true);
    expect(isSafeCommandArguments("--include *.java")).toBe(true);
    expect(isSafeCommandArguments("--root Java/meetus-api/src/**/*.java")).toBe(true);
  });

  it("still refuses a quoted literal that chains or redirects", () => {
    expect(isSafeCommandArguments("--pattern \"a && b\"")).toBe(false);
    expect(isSafeCommandArguments("--pattern \"a > out.txt\"")).toBe(false);
    expect(isSafeCommandArguments("--pattern \"a")).toBe(false);
  });

  it("lets a command with arguments match the grant that carries the marker", () => {
    expect(
      isInsideScope("commands", "cmd /c F:/tools/search.cmd --root Java", "cmd /c F:/tools/search.cmd *"),
    ).toBe(true);
    // The plain grant does not carry the arguments.
    expect(
      isInsideScope("commands", "cmd /c F:/tools/search.cmd --root Java", "cmd /c F:/tools/search.cmd"),
    ).toBe(false);
    // The arguments of the grant are checked on their own shape.
    expect(
      isInsideScope("commands", "cmd /c F:/tools/search.cmd --root Java && echo x", "cmd /c F:/tools/search.cmd *"),
    ).toBe(false);
  });

  it("accepts a policy that grants a command with arguments", () => {
    expect(
      validateTaskPolicy({
        files: [],
        commands: ["cmd /c F:/tools/search.cmd *"],
        network: [],
        budget: 1,
        wallClockMs: 1000,
        requestTimeoutMs: 1000,
      }),
    ).toEqual([]);
  });

  it("refuses a policy that grants a pattern", () => {
    const violations = validateTaskPolicy({
      files: [],
      commands: ["pnpm run test --reporter=*"],
      network: [],
      budget: 1,
      wallClockMs: 1000,
      requestTimeoutMs: 1000,
    });
    expect(violations.map((violation) => violation.field)).toEqual(["commands"]);
  });
});

describe("the hosts of a scope", () => {
  it("accepts a host name", () => {
    expect(isSafeHost("registry.npmjs.org")).toBe(true);
    expect(isSafeHost("localhost")).toBe(true);
  });

  it("refuses an entry that is not a host name", () => {
    expect(isSafeHost("https://registry.npmjs.org")).toBe(false);
    expect(isSafeHost("user@host")).toBe(false);
    expect(isSafeHost("host:8080")).toBe(false);
    expect(isSafeHost("")).toBe(false);
  });
});

describe("the policy a human wrote", () => {
  it("accepts a policy that stays inside the project", () => {
    expect(
      validateTaskPolicy({
        files: ["packages/maef-orchestrator/src/**"],
        commands: ["pnpm run test"],
        network: [],
        budget: 12,
        wallClockMs: 900_000,
        requestTimeoutMs: 5_000,
      }),
    ).toEqual([]);
  });

  it("refuses a policy with a hole in it", () => {
    const violations = validateTaskPolicy({
      files: ["packages/maef-orchestrator/src", "../outside"],
      commands: ["pnpm run test && rm -rf /"],
      network: ["https://example.com"],
      budget: -1,
      wallClockMs: 900_000,
      requestTimeoutMs: 5_000,
    });
    expect(violations.map((violation) => violation.field).sort()).toEqual([
      "budget",
      "commands",
      "files",
      "network",
    ]);
  });

  it("refuses a policy without a deadline", () => {
    const violations = validateTaskPolicy({
      files: [],
      commands: [],
      network: [],
      budget: 1,
      wallClockMs: 0,
      requestTimeoutMs: 0,
    });
    expect(violations.map((violation) => violation.field)).toEqual([
      "wall_clock",
      "wall_clock",
    ]);
  });
});

describe("the rules of a path", () => {
  it("tells a file, a directory and a subtree apart", () => {
    expect(parsePathRule("docs/report.md")?.kind).toBe("exact");
    expect(parsePathRule("docs/*")?.kind).toBe("children");
    expect(parsePathRule("docs/**")?.kind).toBe("subtree");
    expect(parsePathRule("../outside")).toBeNull();
  });

  it("covers only what the rule says", () => {
    expect(isInsideScope("files", "docs/report.md", "docs/report.md")).toBe(true);
    expect(isInsideScope("files", "docs/report.md", "docs/*")).toBe(true);
    expect(isInsideScope("files", "docs/deep/report.md", "docs/*")).toBe(false);
    expect(isInsideScope("files", "docs/deep/report.md", "docs/**")).toBe(true);
    expect(isInsideScope("files", "docs", "docs/**")).toBe(true);
    expect(isInsideScope("files", "docs-2/report.md", "docs/**")).toBe(false);
  });
});

describe("a request against the granted scope", () => {
  it("accepts a path that the rule covers", () => {
    expect(
      checkScopeSubset("files", ["packages/maef-orchestrator/src"], [
        "packages/maef-orchestrator/src",
      ]),
    ).toEqual([]);
    expect(
      checkScopeSubset("files", ["packages/maef-orchestrator/src/store.ts"], [
        "packages/maef-orchestrator/src/**",
      ]),
    ).toEqual([]);
  });

  it("refuses a path that leaves the granted directory", () => {
    // The rule of the subtree does not cover the way out of it.
    const violations = checkScopeSubset("files", ["packages/maef-orchestrator/../../outside"], [
      "packages/maef-orchestrator/**",
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.field).toBe("files");
  });

  it("refuses a path that only shares a prefix", () => {
    const violations = checkScopeSubset(
      "files",
      ["packages/maef-orchestrator/src-private"],
      ["packages/maef-orchestrator/src"],
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.field).toBe("files");
  });

  it("refuses a path outside the granted scope", () => {
    const violations = checkScopeSubset("files", ["secrets/private"], [
      "packages/maef-orchestrator/src",
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.value).toBe("secrets/private");
  });

  it("refuses a command that only starts with the granted command", () => {
    // The command is granted in full: an extra argument has to be granted
    // as well.
    const violations = checkScopeSubset("commands", ["pnpm run test --reporter=dot"], [
      "pnpm run test",
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.field).toBe("commands");
  });

  it("accepts a command that was granted in full", () => {
    expect(
      checkScopeSubset("commands", ["pnpm run test --reporter=dot"], [
        "pnpm run test",
        "pnpm run test --reporter=dot",
      ]),
    ).toEqual([]);
  });

  it("refuses a command that only shares a prefix", () => {
    expect(checkScopeSubset("commands", ["pnpm run tester"], ["pnpm run test"])).toHaveLength(1);
    expect(checkScopeSubset("commands", ["rm -rf /"], ["pnpm run test"])).toHaveLength(1);
  });

  it("refuses a command that chains another command", () => {
    const violations = checkScopeSubset("commands", ["pnpm run test && echo synthetic"], [
      "pnpm run test",
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.reason).toContain("chains");
  });

  it("accepts the granted host and the hosts of an explicit wildcard", () => {
    expect(checkScopeSubset("network", ["example.com"], ["example.com"])).toEqual([]);
    expect(checkScopeSubset("network", ["build.example.com"], ["*.example.com"])).toEqual([]);
  });

  it("refuses a host that only ends with the granted name", () => {
    expect(checkScopeSubset("network", ["notexample.com"], ["example.com"])).toHaveLength(1);
    expect(checkScopeSubset("network", ["example.com.evil.test"], ["example.com"])).toHaveLength(1);
    // The scope is not widened by the name of the host.
    expect(checkScopeSubset("network", ["build.example.com"], ["example.com"])).toHaveLength(1);
  });

  it("refuses every entry that is outside, not only the first one", () => {
    const violations = checkScopeSubset(
      "files",
      ["packages/maef-orchestrator/src", "secrets/private", "/etc/passwd"],
      ["packages/maef-orchestrator/src"],
    );
    expect(violations).toHaveLength(2);
  });
});

describe("the scope relation itself", () => {
  it("keeps the three fields apart", () => {
    expect(isInsideScope("files", "a/b", "a/**")).toBe(true);
    expect(isInsideScope("commands", "a b", "a")).toBe(false);
    expect(isInsideScope("commands", "a", "a")).toBe(true);
    expect(isInsideScope("network", "b.a", "*.a")).toBe(true);
    expect(isInsideScope("network", "ab", "*.a")).toBe(false);
  });
});

/**
 * The relation of two paths, compared on their components (AC-140).
 *
 * The comparison is the one that tells a conflict of two write surfaces
 * apart from a coincidence of two names: a path that lies below another
 * one is inside it, and a path that only shares a prefix of characters
 * with another one is not.
 */
describe("the relation of two paths", () => {
  it("tells the same place from the two places around it", () => {
    expect(comparePathRelation("a/b", "a/b")).toBe("equal");
    expect(comparePathRelation("a/b", "a/b/")).toBe("equal");
    expect(comparePathRelation("a/b", "a\\b")).toBe("equal");
  });

  it("tells the parent from the child", () => {
    expect(comparePathRelation("a", "a/b")).toBe("ancestor");
    expect(comparePathRelation("a/b", "a")).toBe("descendant");
    expect(comparePathRelation("a/b/c", "a/b")).toBe("descendant");
  });

  it("keeps a name that only shares a prefix apart", () => {
    expect(comparePathRelation("a/b", "a/b-private")).toBe("none");
    expect(comparePathRelation("a/b", "a/c")).toBe("none");
    expect(comparePathRelation("a/b", "x/a/b")).toBe("none");
  });

  it("compares the absolute paths of a machine as well", () => {
    expect(comparePathRelation("C:/p/build", "C:/p/build/verify")).toBe("ancestor");
    expect(comparePathRelation("C:/p/build/verify", "C:/p/build")).toBe("descendant");
    expect(comparePathRelation("C:/p/build", "D:/p/build")).toBe("none");
  });

  it("ignores the case only when it is asked to", () => {
    expect(comparePathRelation("Build/Verify", "build/verify")).toBe("none");
    expect(
      comparePathRelation("Build/Verify", "build/verify", { caseInsensitive: true }),
    ).toBe("equal");
    expect(
      comparePathRelation("Build", "build/verify", { caseInsensitive: true }),
    ).toBe("ancestor");
  });
});
