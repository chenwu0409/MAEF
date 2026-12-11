import { describe, expect, it } from "vitest";
import type { PermissionRule } from "@maef/orchestrator";
import {
  buildRolePermissions,
  checkScriptWildcardGrant,
  SCRIPT_WILDCARD_FORM,
} from "@maef/adapter-opencode";

/**
 * The script wildcard at the runtime.
 *
 * The grant that names the scripts of a directory is a pattern for the
 * runtime, and the runtime matches the whole command string: the wildcard
 * of the runtime crosses the separators. The tests decide with the
 * matching of the runtime itself, mirrored from the pinned source
 * (`packages/core/src/util/wildcard.ts` and `packages/core/src/permission.ts`
 * of the commit `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7`), so that the
 * decision of the tests is the decision that the runtime takes.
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

/** The decision of the runtime: the last rule that matches decides. */
function runtimeDecision(rules: readonly PermissionRule[], command: string): "allow" | "deny" {
  let decision: "allow" | "deny" = "deny";
  for (const rule of rules) {
    if (rule.action !== "shell" && rule.action !== "*") continue;
    if (!runtimeMatch(command, rule.resource)) continue;
    decision = rule.effect;
  }
  return decision;
}

const CEILING = {
  files: ["build/scripts/**"],
  commands: ["node build/scripts/*.mjs"],
  network: [],
};

function grant(overrides: Partial<{ read: string[]; write: string[]; commands: string[]; network: string[] }> = {}) {
  return {
    read: overrides.read ?? [],
    write: overrides.write ?? [],
    commands: overrides.commands ?? [],
    network: overrides.network ?? [],
  };
}

describe("the script wildcard at the runtime", () => {
  it("accepts the grant that the ceiling carries word for word", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["node build/scripts/*.mjs"] }) },
      CEILING,
    );
    expect(built.problems).toEqual([]);
    expect(built.rules.builder).toContainEqual({
      action: "shell",
      resource: "node build/scripts/*.mjs",
      effect: "allow",
    });
  });

  it("runs the script of the directory and refuses the script of another one", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["node build/scripts/*.mjs"] }) },
      CEILING,
    );
    const rules = built.rules.builder;
    expect(runtimeDecision(rules, "node build/scripts/leo-recompute.mjs")).toBe("allow");
    expect(runtimeDecision(rules, "node build/tools/leo-recompute.mjs")).toBe("deny");
  });

  it("covers the scripts of the directories below the directory of the grant", () => {
    // The wildcard of the runtime crosses the separators: the grant covers
    // the scripts below the directory as well, and the host reads the same
    // wildcard, so that the grant is never wider at the runtime than it is
    // on the paper.
    const built = buildRolePermissions(
      { builder: grant({ commands: ["node build/scripts/*.mjs"] }) },
      CEILING,
    );
    expect(runtimeDecision(built.rules.builder, "node build/scripts/nested/deep.mjs")).toBe("allow");
  });

  it("refuses the grant that the ceiling does not carry", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["node build/scripts/*.mjs"] }) },
      { ...CEILING, commands: ["node build/tools/*.mjs"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.field).toBe("commands");
    expect(built.rules.builder).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  });

  it("refuses a grant that tries to be one and is not", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["node build/scripts/*.txt"] }) },
      { ...CEILING, commands: ["node build/scripts/*.txt"] },
    );
    expect(built.problems).toHaveLength(1);
    expect(built.problems[0]?.reason).toContain("extension");
    expect(built.problems[0]?.reason).toContain(SCRIPT_WILDCARD_FORM);
    expect(built.rules.builder).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  });

  it("keeps the denial of the chain after the grant", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["node build/scripts/*.mjs"] }) },
      CEILING,
    );
    expect(runtimeDecision(built.rules.builder, "node build/scripts/leo-recompute.mjs && rm -rf /")).toBe(
      "deny",
    );
  });

  it("keeps the denial of the shape after the grant", () => {
    const built = buildRolePermissions(
      { builder: grant({ commands: ["node build/scripts/*.mjs"] }) },
      CEILING,
    );
    expect(runtimeDecision(built.rules.builder, "node ../outside/leo-recompute.mjs")).toBe("deny");
  });

  it("reads the form of the grant", () => {
    const check = checkScriptWildcardGrant("node build/scripts/*.mjs");
    expect(check.accepted).toBe(true);
    expect(check.program).toBe("node");
    expect(check.reason).toBeNull();
  });

  it("says which rule of the form a grant breaks", () => {
    const check = checkScriptWildcardGrant("node build/*/x.mjs");
    expect(check.accepted).toBe(false);
    expect(check.reason).toContain("wildcard may only be in the name");
  });
});
