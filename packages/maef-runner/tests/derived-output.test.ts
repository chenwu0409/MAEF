/**
 * The products of a build are not the source of the project.
 *
 * A build writes its output and removes from it whatever it does not
 * produce any more: the class file of a source that was moved away, the
 * bundle of an entry point that was renamed, the report of a test that
 * does not exist any more. A round that reads "a file of the write face
 * was deleted" as a breach judges the **build** and not the work of the
 * roles.
 *
 * That is what happened in the real round of meet-us on 2026-11-28: two
 * stale `.class` files of an earlier round were removed by a normal
 * build, and the whole round was told that the write face was broken.
 *
 * The rule of the round is therefore split in two, and this file holds
 * both halves:
 *
 * | the case | what it shows |
 * |---|---|
 * | "a product of a build that a build removed is not a breach" | the deletion of a build product is recorded and it is not a failure |
 * | "a source file that is deleted is still a breach" | the protection of the source is unchanged |
 * | "a build product outside the write face is not a scope breach" | the build of a project does not stop a round |
 * | "the paths that the project named are products of a build too" | the standing grant may add its own names |
 * | "the default list holds the names of every language" | the rule works without any grant at all |
 */

import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_DERIVED_DIR_NAMES,
  compareRepository,
  compareWriteFace,
  isDerivedArtifact,
  snapshotRepository,
  snapshotScope,
} from "../src/lib/write-face.js";

/** A project with a source tree and a build output directory. */
function makeProject(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "maef-derived-"));
  mkdirSync(join(root, "src", "main"), { recursive: true });
  mkdirSync(join(root, "target", "classes", "com", "meetus"), { recursive: true });
  writeFileSync(join(root, "src", "main", "Service.java"), "the source of the project\n", {
    encoding: "utf8",
  });
  writeFileSync(join(root, "target", "classes", "com", "meetus", "Old.class"), "old bytes\n", {
    encoding: "utf8",
  });
  return {
    root,
    cleanup: () => {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // The temporary directory of a test is left to the operating system.
      }
    },
  };
}

describe("the products of a build", () => {
  it("does not call the deletion of a build product a breach", () => {
    const project = makeProject();
    try {
      const before = snapshotScope(project.root, { prefixes: ["src/**", "target/**"] });
      // The build of the round: the class file of a source that was moved
      // away is removed, and the class file of the new source is written.
      unlinkSync(join(project.root, "target", "classes", "com", "meetus", "Old.class"));
      writeFileSync(join(project.root, "target", "classes", "com", "meetus", "New.class"), "new bytes\n", {
        encoding: "utf8",
      });
      const after = snapshotScope(project.root, { prefixes: ["src/**", "target/**"] });
      const comparison = compareWriteFace(before, after, {
        writeFacePrefixes: ["src/**", "target/**"],
      });
      // The deletion is visible and it is recorded as a product of a build.
      expect(comparison.removed).toEqual(["target/classes/com/meetus/Old.class"]);
      expect(comparison.derived).toContain("target/classes/com/meetus/Old.class");
      expect(comparison.derived).toContain("target/classes/com/meetus/New.class");
      // It is not a breach of the write face.
      expect(comparison.outside).toEqual([]);
    } finally {
      project.cleanup();
    }
  });

  it("still calls the deletion of a source file a breach", () => {
    const project = makeProject();
    try {
      const before = snapshotScope(project.root, { prefixes: ["src/**", "target/**"] });
      unlinkSync(join(project.root, "src", "main", "Service.java"));
      const after = snapshotScope(project.root, { prefixes: ["src/**", "target/**"] });
      const comparison = compareWriteFace(before, after, {
        writeFacePrefixes: ["src/**", "target/**"],
      });
      expect(comparison.removed).toEqual(["src/main/Service.java"]);
      // The source is not a product of a build: the deletion is a breach.
      expect(comparison.derived).toEqual([]);
    } finally {
      project.cleanup();
    }
  });

  it("does not call the change of a build product outside the write face a scope breach", () => {
    const project = makeProject();
    try {
      const repoBefore = snapshotRepository(project.root);
      unlinkSync(join(project.root, "target", "classes", "com", "meetus", "Old.class"));
      const repoAfter = snapshotRepository(project.root);
      const scope = compareRepository(repoBefore, repoAfter, { writeFacePrefixes: ["src/**"] });
      // The build of the project writes its output outside the write face
      // of the round: that is not a breach of the scope.
      expect(scope.breaches).toEqual([]);
    } finally {
      project.cleanup();
    }
  });

  it("sees the paths that the project named as products of a build too", () => {
    const project = makeProject();
    try {
      mkdirSync(join(project.root, "generated"), { recursive: true });
      writeFileSync(join(project.root, "generated", "Old.java"), "generated source\n", {
        encoding: "utf8",
      });
      const before = snapshotScope(project.root, { prefixes: ["generated/**"] });
      unlinkSync(join(project.root, "generated", "Old.java"));
      const after = snapshotScope(project.root, { prefixes: ["generated/**"] });
      const comparison = compareWriteFace(before, after, {
        writeFacePrefixes: ["generated/**"],
        derivedOutputRules: ["generated/**"],
      });
      expect(comparison.removed).toEqual(["generated/Old.java"]);
      expect(comparison.derived).toEqual(["generated/Old.java"]);
      expect(comparison.outside).toEqual([]);
    } finally {
      project.cleanup();
    }
  });

  it("holds the default list of the names that the builds of every language share", () => {
    expect(DEFAULT_DERIVED_DIR_NAMES).toContain("target");
    expect(DEFAULT_DERIVED_DIR_NAMES).toContain("build");
    expect(DEFAULT_DERIVED_DIR_NAMES).toContain("dist");
    expect(DEFAULT_DERIVED_DIR_NAMES).toContain("node_modules");
    expect(DEFAULT_DERIVED_DIR_NAMES).toContain(".dart_tool");
    expect(isDerivedArtifact("Java/meetus-api/target/classes/com/meetus/App.class")).toBe(true);
    expect(isDerivedArtifact("Java/meetus-api/src/main/java/com/meetus/App.java")).toBe(false);
    // The rule of a path is the rule of the framework: `a/**` is the
    // directory and everything below it.
    expect(isDerivedArtifact("generated/Old.java", ["generated/**"])).toBe(true);
    expect(isDerivedArtifact("generated-private/Old.java", ["generated/**"])).toBe(false);
  });
});
