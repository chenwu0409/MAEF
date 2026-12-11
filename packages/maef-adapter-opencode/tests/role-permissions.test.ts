import { describe, expect, it } from "vitest";
import type { PermissionRule } from "@maef/orchestrator";
import {
  buildRolePermissions,
  checkCommandArgumentsGrant,
  checkCommandPattern,
  checkRoleWriteSeparation,
  EMPTY_ROLE_GRANT,
  GIT_READ_ONLY_SUBCOMMANDS,
  READ_ONLY_COMMAND_PROGRAMS,
  SHELL_CHAIN_DENY_RESOURCES,
  SHELL_SHAPE_DENY_RESOURCES,
} from "@maef/adapter-opencode";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The separation between the write surface of the reviewer and the write
 * surface of the modifier (AC-140).
 *
 * The reviewer writes in its own workspace and nowhere else; the modifier
 * never reaches it; and the reviewer is never granted the whole project:
 * the authorization of the whole project comes from the grant of the task
 * and the host never widens it.
 */
describe("the separation of the two write surfaces", () => {
  const PROJECT = mkdtempSync(join(tmpdir(), "maef-separation-"));
  const WORKSPACE = join(PROJECT, "build", "verification", "maef-reviewer");

  it("accepts two write surfaces that are apart", () => {
    const problems = checkRoleWriteSeparation(
      {
        guardian: { read: [], write: ["build/verification/maef-reviewer/**"], commands: [], network: [] },
        builder: { read: [], write: ["packages/maef-cli/src/**"], commands: [], network: [] },
      },
      { projectDir: PROJECT, reviewerWorkspaceRoot: WORKSPACE },
    );
    expect(problems).toEqual([]);
  });

  it("refuses a write surface of the reviewer that is outside of its workspace", () => {
    const problems = checkRoleWriteSeparation(
      {
        guardian: { read: [], write: ["packages/maef-cli/src/**"], commands: [], network: [] },
        builder: { read: [], write: [], commands: [], network: [] },
      },
      { projectDir: PROJECT, reviewerWorkspaceRoot: WORKSPACE },
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]?.reason).toContain("not inside its verification workspace");
  });

  it("refuses a write surface of the modifier that reaches the workspace", () => {
    const problems = checkRoleWriteSeparation(
      {
        guardian: { read: [], write: ["build/verification/maef-reviewer/**"], commands: [], network: [] },
        builder: { read: [], write: ["build/verification/**"], commands: [], network: [] },
      },
      { projectDir: PROJECT, reviewerWorkspaceRoot: WORKSPACE },
    );
    expect(problems.some((problem) => problem.reason.includes("reaches the verification workspace"))).toBe(true);
  });

  it("refuses a write surface of the reviewer that covers the whole project", () => {
    const problems = checkRoleWriteSeparation(
      {
        guardian: { read: [], write: ["**"], commands: [], network: [] },
        builder: { read: [], write: [], commands: [], network: [] },
      },
      { projectDir: PROJECT, reviewerWorkspaceRoot: WORKSPACE },
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]?.reason).toContain("never widened by the host");
  });
});
/**
 * The rules of the runtime that express the grants of the roles.
 *
 * The runtime of OpenCode 2.3.0 decides with the last rule that matches,
 * so the order of the rules is part of the meaning: the complete deny
 * comes first and the grants come after it.
 *
 * The tests below hold the two lines that the runtime cannot cross: a
 * grant is never widened to make it fit, and a grant that cannot be
 * expressed exactly is refused instead of being approximated.
 *
 * The cases of the command surface are decided with the matching of the
 * runtime itself, mirrored from the pinned source
 * (`packages/core/src/util/wildcard.ts` and `packages/core/src/permission.ts`
 * of the commit `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7`), so that the
 * decision of the tests is the decision that the runtime takes.
 */

const CEILING = {
  files: ["packages/maef-cli/**", "docs/**", "out/reports/**"],
  commands: ["pnpm exec vitest run", "pnpm exec eslint ."],
  network: [],
};

/**
 * The matching of the runtime, as the pinned source proves.
 *
 * The wildcard `*` becomes `.*`, the wildcard `?` becomes `.`, every
 * other character that the regular expression would read as more than
 * itself is escaped, the pattern is anchored at both ends, and a pattern
 * that ends with ` .*` is rewritten into `( .*)?`. The input is read with
 * the separators of one platform.
 */
function runtimeMatch(input: string, pattern: string): boolean {
  const normalized = input.replaceAll("\\", "/");
  let escaped = pattern
    .replaceAll("\\", "/")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  if (escaped.endsWith(" .*")) escaped = `${escaped.slice(0, -3)}( .*)?`;
  return new RegExp(`^${escaped}$`, "si").test(normalized);
}

/**
 * The decision of the runtime: the last rule that matches decides.
 *
 * A rule of the action `*` matches every action, and a rule of the
 * effect `deny` on the resource `*` takes the tool out of the catalogue
 * of the session, which is what the complete deny does.
 */
function runtimeDecision(rules: readonly PermissionRule[], command: string): "allow" | "deny" {
  let decision: "allow" | "deny" = "deny";
  for (const rule of rules) {
    if (rule.action !== "shell" && rule.action !== "*") continue;
    if (!runtimeMatch(command, rule.resource)) continue;
    decision = rule.effect;
  }
  return decision;
}

function grant(overrides: Partial<{ read: string[]; write: string[]; commands: string[]; network: string[] }> = {}) {
  return {
    read: overrides.read ?? [],
    write: overrides.write ?? [],
    commands: overrides.commands ?? [],
    network: overrides.network ?? [],
  };
}

describe("the rules of the roles", () => {
  it("gives every role the complete deny when the run grants nothing", () => {
    const built = buildRolePermissions(
      { orchestrator: EMPTY_ROLE_GRANT, builder: EMPTY_ROLE_GRANT, guardian: EMPTY_ROLE_GRANT },
      CEILING,
    );
    expect(built.problems).toEqual([]);
    for (const role of ["orchestrator", "builder", "guardian"] as const) {
      expect(built.rules[role]).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
    }
  });

  it("puts the complete deny before the grants, so that the grants win", () => {
    const built = buildRolePermissions(
      { builder: grant({ read: ["docs/**"] }) },
      CEILING,
    );
    expect(built.problems).toEqual([]);
    expect(built.rules.builder).toEqual([
      { action: "*", resource: "*", effect: "deny" },
      { action: "read", resource: "docs", effect: "allow" },
      { action: "read", resource: "docs/*", effect: "allow" },
    ]);
  });

  it("reads a file and writes a file with two different actions", () => {
    const built = buildRolePermissions(
      {
        builder: grant({
          read: ["packages/maef-cli/**"],
          write: ["packages/maef-cli/src/**"],
        }),
      },
      CEILING,
    );
    expect(built.problems).toEqual([]);
    const rules = built.rules.builder;
    expect(rules.some((rule) => rule.action === "edit" && rule.resource === "packages/maef-cli/src/*")).toBe(true);
    expect(rules.some((rule) => rule.action === "read" && rule.resource === "packages/maef-cli/src/*")).toBe(false);
  });

  it("does not let a write grant the name of the directory itself", () => {
    const built = buildRolePermissions(
      { builder: grant({ write: ["packages/maef-cli/**"] }) },
      CEILING,
    );
    expect(built.problems).toEqual([]);
    expect(built.rules.builder.some((rule) => rule.resource === "packages/maef-cli")).toBe(false);
  });

  it("grants a command as the whole command", () => {
    const built = buildRolePermissions(
      { guardian: grant({ commands: ["pnpm exec vitest run"] }) },
      CEILING,
    );
    expect(built.problems).toEqual([]);
    expect(built.rules.guardian).toContainEqual({
      action: "shell",
      resource: "pnpm exec vitest run",
      effect: "allow",
    });
  });

  it("refuses a command that the human did not approve", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["pnpm exec vitest run --watch"] }) },
      CEILING,
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.role).toBe("builder");
    expect(built.problems[0]?.field).toBe("commands");
    // A role with a refused grant gets the complete deny and nothing else.
    expect(built.rules.builder).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  });

  it("refuses a path that the human did not approve", () => {
    const built = buildRolePermissions(
      { builder: grant({ write: ["packages/maef-core/**"] }) },
      CEILING,
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.reason).toContain("outside the files");
    expect(built.rules.builder).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  });

  it("refuses a path that the wildcard of the runtime would widen", () => {
    const built = buildRolePermissions(
      { builder: grant({ read: ["packages/*"] }) },
      { ...CEILING, files: ["packages/*"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.reason).toContain("cannot be expressed");
    expect(built.rules.builder).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  });

  it("refuses a command that carries a wildcard that is not the marker of the arguments", () => {
    const built = buildRolePermissions(
      { guardian: grant({ commands: ["pnpm exec vitest run --reporter=*"] }) },
      { ...CEILING, commands: ["pnpm exec vitest run --reporter=*"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.reason).toContain("wildcard");
  });

  it("accepts a grant that carries the marker of the arguments", () => {
    const built = buildRolePermissions(
      { guardian: grant({ commands: ["cmd /c F:/tools/search.cmd *"] }) },
      { ...CEILING, commands: ["cmd /c F:/tools/search.cmd *"] },
    );
    expect(built.problems).toEqual([]);
    expect(built.rules.guardian).toContainEqual({
      action: "shell",
      resource: "cmd /c F:/tools/search.cmd *",
      effect: "allow",
    });
  });

  it("refuses the grant of the arguments when the ceiling does not carry the marker", () => {
    const built = buildRolePermissions(
      { guardian: grant({ commands: ["cmd /c F:/tools/search.cmd *"] }) },
      { ...CEILING, commands: ["cmd /c F:/tools/search.cmd"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.field).toBe("commands");
  });

  it("denies the chained commands after the grants, so that a chain is refused", () => {
    const built = buildRolePermissions(
      { guardian: grant({ commands: ["cmd /c F:/tools/search.cmd *"] }) },
      { ...CEILING, commands: ["cmd /c F:/tools/search.cmd *"] },
    );
    expect(built.problems).toEqual([]);
    const rules = built.rules.guardian;
    const allow = rules.findIndex((rule) => rule.action === "shell" && rule.effect === "allow");
    const chain = rules.findIndex(
      (rule) => rule.action === "shell" && rule.effect === "deny" && rule.resource === "*&*",
    );
    // The runtime takes the last rule that matches: the denial of the
    // chains has to come after the allow, or the chain would be allowed.
    expect(allow).toBeGreaterThanOrEqual(0);
    expect(chain).toBeGreaterThan(allow);
    expect(rules.some((rule) => rule.resource === "*&*")).toBe(true);
    expect(rules.some((rule) => rule.resource === "*|*")).toBe(true);
    // The decision of the runtime on a chain that starts with a granted
    // command is a refusal.
    expect(runtimeDecision(rules, "cmd /c F:/tools/search.cmd --root Java && del x")).toBe("deny");
  });

  it("refuses a host, because the runtime grants an address", () => {
    const built = buildRolePermissions(
      { builder: grant({ network: ["example.com"] }) },
      { ...CEILING, network: ["example.com"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.field).toBe("network");
  });

  it("keeps the roles apart from each other", () => {
    const built = buildRolePermissions(
      {
        orchestrator: grant({ read: ["docs/**"] }),
        builder: grant({ read: ["docs/**"], write: ["packages/maef-cli/**"], commands: ["pnpm exec vitest run"] }),
        guardian: grant({ read: ["docs/**"], commands: ["pnpm exec vitest run"] }),
      },
      CEILING,
    );
    expect(built.problems).toEqual([]);
    // The Orchestrator may read and may not write and may not run.
    expect(built.rules.orchestrator.some((rule) => rule.action === "edit")).toBe(false);
    expect(built.rules.orchestrator.some((rule) => rule.action === "shell")).toBe(false);
    // The Builder writes and runs, the Guardian runs and does not write.
    expect(built.rules.builder.some((rule) => rule.action === "edit")).toBe(true);
    expect(built.rules.builder.some((rule) => rule.action === "shell")).toBe(true);
    expect(built.rules.guardian.some((rule) => rule.action === "edit")).toBe(false);
    expect(built.rules.guardian.some((rule) => rule.action === "shell")).toBe(true);
  });

  it("accepts a grant that the ceiling covers with a wider rule", () => {
    const built = buildRolePermissions(
      { guardian: grant({ read: ["docs/specification.md"] }) },
      CEILING,
    );
    expect(built.problems).toEqual([]);
    expect(built.rules.guardian).toContainEqual({
      action: "read",
      resource: "docs/specification.md",
      effect: "allow",
    });
  });

  it("does not let a sibling of an approved directory slip in", () => {
    const built = buildRolePermissions(
      { builder: grant({ read: ["docs-private/**"] }) },
      CEILING,
    );
    expect(built.problems).toHaveLength(1);
  });
});

/**
 * The files that write down the boundary of a round (P3).
 *
 * A grant of a role may name a whole directory, and the boundary of the
 * round is inside it. The runtime denies the write of the files of the
 * boundary **after** the grants, because the runtime takes the last rule
 * that matches: a grant that covers one of these files does not carry it.
 */
describe("the files of the boundary are denied to every role that may write", () => {
  const CEILING_WITH_BOUNDARY = {
    ...CEILING,
    files: [...CEILING.files, "templates/**", "schemas/**", ".sop/**"],
  };

  it("denies the write of every file of the boundary after the grants", () => {
    const built = buildRolePermissions(
      { builder: grant({ write: ["templates/**", "schemas/**"] }) },
      CEILING_WITH_BOUNDARY,
    );
    expect(built.problems).toEqual([]);
    const rules = built.rules.builder;
    for (const path of [
      "templates/rounds/standing-grants.json",
      "templates/rounds/standing-grants-maef.json",
      ".sop/tasks.json",
      ".sop/real-round-registry.json",
      "schemas",
      "policies",
      "docs/approvals",
    ]) {
      const deny = rules.findIndex(
        (rule) => rule.action === "edit" && rule.effect === "deny" && rule.resource === path,
      );
      const allow = rules.findIndex(
        (rule) => rule.action === "edit" && rule.effect === "allow" && rule.resource === "templates/*",
      );
      expect(deny).toBeGreaterThanOrEqual(0);
      // The denial comes after the allow: the runtime takes the last rule
      // that matches, so the write of the file of the boundary is denied.
      expect(deny).toBeGreaterThan(allow);
    }
  });

  it("denies the write of a directory of the boundary and of every file below it", () => {
    const built = buildRolePermissions(
      { builder: grant({ write: ["schemas/**"] }) },
      CEILING_WITH_BOUNDARY,
    );
    expect(built.problems).toEqual([]);
    const rules = built.rules.builder;
    expect(
      rules.some(
        (rule) => rule.action === "edit" && rule.effect === "deny" && rule.resource === "schemas",
      ),
    ).toBe(true);
    expect(
      rules.some(
        (rule) => rule.action === "edit" && rule.effect === "deny" && rule.resource === "schemas/*",
      ),
    ).toBe(true);
  });

  it("keeps the complete deny alone for a role that may not write at all", () => {
    const built = buildRolePermissions(
      { guardian: grant({ read: ["docs/**"], commands: ["pnpm exec vitest run"] }) },
      CEILING_WITH_BOUNDARY,
    );
    expect(built.problems).toEqual([]);
    // The role cannot write the files of the boundary, and the complete
    // deny already says so: a rule of its own would only repeat it.
    expect(built.rules.guardian.some((rule) => rule.action === "edit")).toBe(false);
  });
});

describe("the reader of a command pattern", () => {
  it("accepts a pattern of a program that only reads", () => {
    const check = checkCommandPattern("rg*");
    expect(check.accepted).toBe(true);
    expect(check.program).toBe("rg");
  });

  it("accepts a pattern of a subcommand of git that only reads", () => {
    expect(checkCommandPattern("git status*").accepted).toBe(true);
    expect(checkCommandPattern("git diff*").accepted).toBe(true);
    expect(checkCommandPattern("git log*").accepted).toBe(true);
    expect(checkCommandPattern("git show*").accepted).toBe(true);
    expect(checkCommandPattern("git branch*").accepted).toBe(true);
  });

  it("refuses a pattern of a program that writes", () => {
    for (const program of ["rm", "del", "curl", "npx", "powershell", "pnpm"]) {
      const check = checkCommandPattern(`${program}*`);
      expect(check.accepted).toBe(false);
      expect(check.reason).toContain("only read");
    }
  });

  it("refuses a pattern of git that is wider than the subcommands that only read", () => {
    const check = checkCommandPattern("git*");
    expect(check.accepted).toBe(false);
    expect(check.reason).toContain("subcommands");
  });

  it("refuses a pattern of a subcommand of git that writes", () => {
    const check = checkCommandPattern("git push*");
    expect(check.accepted).toBe(false);
    expect(check.reason).toContain("only read");
  });

  it("refuses a pattern that carries a character of the shell", () => {
    for (const pattern of ["rg* && del x", "rg*; del x", "rg* > out.txt", "rg* | tee log", "rg* `id`", "rg* $HOME"]) {
      const check = checkCommandPattern(pattern);
      expect(check.accepted).toBe(false);
      expect(check.reason).toContain("more than one command");
    }
  });

  it("refuses a pattern that names a path outside the project", () => {
    for (const pattern of ["rg* ../../secret", "rg* /etc/passwd", "rg* C:/Windows"]) {
      const check = checkCommandPattern(pattern);
      expect(check.accepted).toBe(false);
    }
  });

  it("keeps the list of the programs that only read small and explicit", () => {
    expect(READ_ONLY_COMMAND_PROGRAMS).toContain("git");
    expect(READ_ONLY_COMMAND_PROGRAMS).toContain("rg");
    expect(READ_ONLY_COMMAND_PROGRAMS).not.toContain("rm");
    expect(READ_ONLY_COMMAND_PROGRAMS).not.toContain("curl");
    expect(GIT_READ_ONLY_SUBCOMMANDS).toContain("status");
    expect(GIT_READ_ONLY_SUBCOMMANDS).not.toContain("push");
  });
});

describe("the reader of a grant that carries the marker of the arguments", () => {
  it("accepts a grant that names the file that the program runs", () => {
    const check = checkCommandArgumentsGrant("cmd /c F:/tools/search.cmd");
    expect(check.accepted).toBe(true);
  });

  it("refuses a grant of a program that runs other programs and names no file", () => {
    for (const base of ["cmd /c", "powershell", "sh -c", "node -e"]) {
      const check = checkCommandArgumentsGrant(base);
      expect(check.accepted).toBe(false);
    }
  });

  it("refuses a grant of a program that is not one of the programs that only read", () => {
    const check = checkCommandArgumentsGrant("pnpm exec vitest run");
    expect(check.accepted).toBe(false);
  });
});

describe("the command surface of a role", () => {
  const COMMAND_CEILING = {
    files: [],
    commands: ["git status*", "rg*", "echo*", "cmd /c F:/tools/search.cmd *"],
    network: [],
  };

  function builderWithCommands() {
    return buildRolePermissions(
      {
        builder: grant({
          commands: ["git status*", "rg*", "echo*", "cmd /c F:/tools/search.cmd *"],
        }),
      },
      COMMAND_CEILING,
    );
  }

  it("lets the read-only commands of the project run", () => {
    const built = builderWithCommands();
    expect(built.problems).toEqual([]);
    const rules = built.rules.builder;
    expect(runtimeDecision(rules, "echo hi")).toBe("allow");
    expect(runtimeDecision(rules, "git status")).toBe("allow");
    expect(runtimeDecision(rules, "rg -n foo packages")).toBe("allow");
    expect(runtimeDecision(rules, "git status --short")).toBe("allow");
    expect(runtimeDecision(rules, "cmd /c F:/tools/search.cmd --root Java")).toBe("allow");
  });

  it("refuses the commands that chain, redirect or leave the project", () => {
    const built = builderWithCommands();
    const rules = built.rules.builder;
    expect(runtimeDecision(rules, "echo hi && del x")).toBe("deny");
    expect(runtimeDecision(rules, "echo hi; del x")).toBe("deny");
    expect(runtimeDecision(rules, "echo hi > file")).toBe("deny");
    expect(runtimeDecision(rules, "cat ../../secret")).toBe("deny");
    expect(runtimeDecision(rules, "git reset --hard")).toBe("deny");
    expect(runtimeDecision(rules, "rm -rf .")).toBe("deny");
    expect(runtimeDecision(rules, 'node -e "console.log(1)"')).toBe("deny");
    expect(runtimeDecision(rules, "curl http://example.com")).toBe("deny");
  });

  it("refuses a chain that starts with a command that a human wrote down", () => {
    const built = builderWithCommands();
    const rules = built.rules.builder;
    expect(runtimeDecision(rules, "cmd /c F:/tools/search.cmd --root Java && del x")).toBe("deny");
    expect(runtimeDecision(rules, "cmd /c F:/tools/search.cmd --root Java > out.txt")).toBe("deny");
  });

  it("puts the denial of the shapes between the patterns and the whole commands", () => {
    const built = builderWithCommands();
    const rules = built.rules.builder;
    const pattern = rules.findIndex((rule) => rule.action === "shell" && rule.effect === "allow");
    const shape = rules.findIndex(
      (rule) => rule.action === "shell" && rule.effect === "deny" && rule.resource === "*..*",
    );
    const whole = rules.findIndex(
      (rule) => rule.action === "shell" && rule.effect === "allow" && rule.resource === "cmd /c F:/tools/search.cmd *",
    );
    // A pattern is refused by the shape, and a command that a human wrote
    // down as one string is not narrowed by it.
    expect(pattern).toBeGreaterThanOrEqual(0);
    expect(shape).toBeGreaterThan(pattern);
    expect(whole).toBeGreaterThan(shape);
    expect(SHELL_SHAPE_DENY_RESOURCES.length).toBeGreaterThan(0);
    expect(SHELL_CHAIN_DENY_RESOURCES.length).toBeGreaterThan(0);
  });

  it("refuses a pattern that the human did not write down", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["git status*", "ls*"] }) },
      { ...COMMAND_CEILING, commands: ["git status*"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.field).toBe("commands");
    expect(built.rules.builder).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  });

  it("refuses a pattern of a program that writes, and writes down why", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["rm*"] }) },
      { ...COMMAND_CEILING, commands: ["rm*"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.reason).toContain("only read");
    expect(built.rules.builder).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  });

  it("refuses a grant of the arguments that names no file", () => {
    const built = buildRolePermissions(
      { guardian: grant({ commands: ["cmd /c *"] }) },
      { ...COMMAND_CEILING, commands: ["cmd /c *"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.field).toBe("commands");
    expect(built.rules.guardian).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  });

  it("keeps the shell out of the catalogue of a role that may not run", () => {
    const built = buildRolePermissions(
      { orchestrator: grant({ read: ["docs/**"] }) },
      { ...COMMAND_CEILING, files: ["docs/**"] },
    );
    expect(built.problems).toEqual([]);
    // The last rule of the action `shell` is the complete deny on the
    // resource `*`, so the runtime takes the shell out of the catalogue.
    const shellRules = built.rules.orchestrator.filter((rule) => rule.action === "shell");
    expect(shellRules).toEqual([]);
    expect(built.rules.orchestrator[0]).toEqual({ action: "*", resource: "*", effect: "deny" });
  });
});
