/**
 * The roots of a round: the business, the installation and the runtime.
 *
 * A round of the newer releases keeps three places apart:
 *
 * - the **project directory** is the code of the product and the
 *   knowledge of the business;
 * - the **installation directory** is MAEF itself: the program, the
 *   contract, the role assets and the templates. It is read only;
 * - the **runtime data root** is the place of the machine where the
 *   round lives: the materials, the ledger of the run, the data of the
 *   isolated instance, the evidence, the snapshots and the logs.
 *
 * These tests watch the four things that make the separation real:
 *
 * - the paths of the round are derived from the root they belong to: the
 *   program of the runner comes from the installation, the artifacts of
 *   the round come from the runtime data root, and the write face comes
 *   from the project directory;
 * - the evidence of the round has to live inside the runtime data root,
 *   and an evidence that lies in the project directory or in the
 *   installation is refused;
 * - the scope facts of the round carry the installation and the runtime
 *   data root, because the approval of the owner is bound to them: a
 *   round that changed a root changed its scope and needs a new approval;
 * - the id of the round is written into the path of the round exactly
 *   once.
 *
 * A round of the older releases names a framework root and no runtime
 * data root: it keeps the behaviour it always had, so that the approval
 * records of the rounds that already went on stay valid.
 */

import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { checkScopeFacts, resolveRoundPaths, scopeFactsOf } from "../src/round-spec.js";
import { makeRoundFixture } from "./helpers.js";

describe("the roots of a round", () => {
  it("takes the program of the runner from the installation and the artifacts of the round from the runtime data root", () => {
    const fixture = makeRoundFixture({ threeRoots: true });
    try {
      const paths = resolveRoundPaths(fixture.spec);
      expect(paths.repoRoot).toBe(fixture.projectDir);
      expect(paths.installRoot).toBe(fixture.spec.install_root);
      expect(paths.runtimeRoot).toBe(fixture.spec.runtime_root);
      expect(paths.projectRef).toBe("fixture");
      expect(paths.cliFile.startsWith(paths.installRoot)).toBe(true);
      expect(paths.cliFile).toContain("maef-cli");
      expect(paths.packageRoot.startsWith(paths.runtimeRoot)).toBe(true);
      expect(paths.runDir.startsWith(paths.runtimeRoot)).toBe(true);
      expect(paths.evidenceDir.startsWith(paths.runtimeRoot)).toBe(true);
      // The write face of the round is the code of the product: it is
      // never in the runtime data root.
      expect(paths.evidenceDir.startsWith(fixture.projectDir)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("writes the id of the round into the path of the round exactly once", () => {
    const fixture = makeRoundFixture({ threeRoots: true });
    try {
      const paths = resolveRoundPaths(fixture.spec);
      const relative = paths.roundRoot.slice(paths.runtimeRoot.length);
      expect(relative.split(/[\\/]/).filter((part) => part === fixture.spec.run_id)).toHaveLength(1);
      expect(paths.roundRoot).toContain(join("projects", "fixture", "runs"));
    } finally {
      fixture.cleanup();
    }
  });

  it("accepts the spec of a round whose evidence lives in the runtime data root", () => {
    const fixture = makeRoundFixture({ threeRoots: true });
    try {
      expect(checkScopeFacts(fixture.spec)).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a round whose evidence lives in the project directory of the business", () => {
    const fixture = makeRoundFixture({ threeRoots: true });
    try {
      const spec = { ...fixture.spec, evidence_dir: `${fixture.projectDir}\\evidence` };
      const problems = checkScopeFacts(spec);
      expect(problems.join("; ")).toContain(
        "the evidence directory of the round is inside the project directory of the business",
      );
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a round whose temporary root lies outside the runtime data root", () => {
    const fixture = makeRoundFixture({ threeRoots: true });
    try {
      const spec = { ...fixture.spec, temp_root: "C:/somewhere-else/runs" };
      const problems = checkScopeFacts(spec);
      expect(problems.join("; ")).toContain(
        "the temporary root of the round is not inside the runtime data root",
      );
    } finally {
      fixture.cleanup();
    }
  });

  it("binds the approval of the owner to the installation and to the runtime data root", () => {
    const fixture = makeRoundFixture({ threeRoots: true });
    try {
      const facts = scopeFactsOf(fixture.spec, fixture.paths);
      expect(facts["install_root"]).toBe(fixture.paths.installRoot.toLowerCase());
      expect(facts["runtime_root"]).toBe(fixture.paths.runtimeRoot.toLowerCase());
      expect(facts["project_ref"]).toBe("fixture");
      expect(facts["project_dir"]).toBe(fixture.projectDir.toLowerCase());
    } finally {
      fixture.cleanup();
    }
  });

  it("keeps the round of the older releases as it was: the artifacts come from the framework root", () => {
    const fixture = makeRoundFixture({ twoRoots: true });
    try {
      const paths = resolveRoundPaths(fixture.spec);
      expect(paths.repoRoot).toBe(fixture.projectDir);
      expect(paths.runtimeRoot).toBe(fixture.frameworkDir);
      expect(paths.legacyLayout).toBe(true);
      expect(paths.packageRoot.startsWith(fixture.frameworkDir)).toBe(true);
      expect(paths.runDir.startsWith(fixture.frameworkDir)).toBe(true);
      expect(paths.evidenceDir.startsWith(fixture.frameworkDir)).toBe(true);
      expect(paths.evidenceDir.startsWith(fixture.projectDir)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("keeps the one-root round as it was: no framework root in the scope facts", () => {
    const fixture = makeRoundFixture();
    try {
      expect(fixture.spec.framework_root).toBeUndefined();
      const paths = resolveRoundPaths(fixture.spec);
      expect(paths.runtimeRoot).toBe(fixture.projectDir);
      expect(paths.packageRoot.startsWith(fixture.projectDir)).toBe(true);
      const facts = scopeFactsOf(fixture.spec, paths);
      expect(Object.prototype.hasOwnProperty.call(facts, "framework_root")).toBe(false);
      expect(checkScopeFacts(fixture.spec)).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });
});
