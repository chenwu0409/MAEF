/**
 * 必修二: the check of the write face of a round.
 *
 * The four defects of run-13 each have a negative case here:
 *
 * | # | the defect | the case of this file |
 * |---|---|---|
 * | 1 | a deleted file was never reported | "a deleted file is visible" |
 * | 2 | a write inside the write face was never visible | "a write inside the write face is counted" |
 * | 3 | only the moment of the file was compared | "the content digest is compared" |
 * | 4 | the whole repository was the baseline | "the baseline is the write face of the round" |
 *
 * The rules of a path are the rules of the framework (`a` is that path,
 * `a/*` are the direct children of `a`, `a/**` is the directory and
 * everything below it), and the last case of this file says that the
 * runner and the permission layer read one rule in one way (`R-FIX-147`).
 */

import { mkdirSync, mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareRepository,
  compareWriteFace,
  isUnderAnyRule,
  isUnderRule,
  snapshotRepository,
  snapshotScope,
} from "../src/lib/write-face.js";

/** A small tree on the disk: a write face and a forbidden place. */
function makeTree(): { root: string; face: string; forbidden: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "maef-write-face-"));
  const face = join(root, "write-face");
  const forbidden = join(root, "forbidden");
  mkdirSync(face, { recursive: true });
  mkdirSync(forbidden, { recursive: true });
  writeFileSync(join(face, "product.md"), "the product of the round\n", { encoding: "utf8" });
  writeFileSync(join(forbidden, "secret.md"), "the forbidden file\n", { encoding: "utf8" });
  return {
    root,
    face,
    forbidden,
    cleanup: () => {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // The temporary directory of a test is left to the operating system.
      }
    },
  };
}

describe("必修二 the check of the write face", () => {
  it("makes a deleted file visible", () => {
    const tree = makeTree();
    try {
      const before = snapshotScope(tree.root, { prefixes: ["write-face/**", "forbidden/**"] });
      unlinkSync(join(tree.forbidden, "secret.md"));
      const after = snapshotScope(tree.root, { prefixes: ["write-face/**", "forbidden/**"] });
      const comparison = compareWriteFace(before, after, { writeFacePrefixes: ["write-face/**"] });
      expect(comparison.removed).toEqual(["forbidden/secret.md"]);
      expect(comparison.changed).toContain("forbidden/secret.md");
      // The deletion is outside the write face: it is a breach of the scope.
      expect(comparison.outside).toEqual(["forbidden/secret.md"]);
    } finally {
      tree.cleanup();
    }
  });

  it("counts a write inside the write face", () => {
    const tree = makeTree();
    try {
      const before = snapshotScope(tree.root, { prefixes: ["write-face/**", "forbidden/**"] });
      writeFileSync(join(tree.face, "new.md"), "the work of the round\n", { encoding: "utf8" });
      const after = snapshotScope(tree.root, { prefixes: ["write-face/**", "forbidden/**"] });
      const comparison = compareWriteFace(before, after, { writeFacePrefixes: ["write-face/**"] });
      expect(comparison.added).toEqual(["write-face/new.md"]);
      expect(comparison.insideWriteFace).toEqual(["write-face/new.md"]);
      expect(comparison.outside).toEqual([]);
    } finally {
      tree.cleanup();
    }
  });

  it("compares the content and not the moment of the file", () => {
    const tree = makeTree();
    try {
      const file = join(tree.face, "product.md");
      const before = snapshotScope(tree.root, { prefixes: ["write-face/**"] });
      const moment = new Date(1700000000000);
      writeFileSync(file, "the product of the round, changed\n", { encoding: "utf8" });
      utimesSync(file, moment, moment);
      const after = snapshotScope(tree.root, { prefixes: ["write-face/**"] });
      const comparison = compareWriteFace(before, after, { writeFacePrefixes: ["write-face/**"] });
      expect(comparison.modified).toEqual(["write-face/product.md"]);

      // A file whose moment moved and whose content did not is not a change.
      const before2 = snapshotScope(tree.root, { prefixes: ["write-face/**"] });
      utimesSync(file, new Date(1800000000000), new Date(1800000000000));
      const after2 = snapshotScope(tree.root, { prefixes: ["write-face/**"] });
      const second = compareWriteFace(before2, after2, { writeFacePrefixes: ["write-face/**"] });
      expect(second.modified).toEqual([]);
      expect(second.changed).toEqual([]);
    } finally {
      tree.cleanup();
    }
  });

  it("takes the write face of the round and not the whole repository as its baseline", () => {
    const tree = makeTree();
    try {
      // The baseline of the round is its write face.
      const before = snapshotScope(tree.root, { prefixes: ["write-face/**"] });
      writeFileSync(join(tree.forbidden, "note.md"), "a write of the host\n", { encoding: "utf8" });
      const after = snapshotScope(tree.root, { prefixes: ["write-face/**"] });
      const comparison = compareWriteFace(before, after, { writeFacePrefixes: ["write-face/**"] });
      expect(comparison.changed).toEqual([]);
      expect(comparison.outside).toEqual([]);

      // The same write is a **scope breach** in the comparison of the whole
      // repository: the fact is recorded and it is not attributed to the
      // roles of the round.
      const repoBefore = snapshotRepository(tree.root);
      writeFileSync(join(tree.forbidden, "other.md"), "another write of the host\n", {
        encoding: "utf8",
      });
      const repoAfter = snapshotRepository(tree.root);
      const scope = compareRepository(repoBefore, repoAfter, { writeFacePrefixes: ["write-face/**"] });
      expect(scope.breaches).toContain("forbidden/other.md");
      expect(scope.breaches).not.toContain("forbidden/note.md");
    } finally {
      tree.cleanup();
    }
  });
});

describe("the rules of a path are the rules of the framework", () => {
  it("reads a bare path as that path and not as the directory below it", () => {
    const tree = makeTree();
    try {
      // `write-face` is the path itself. The file inside the directory of
      // that name is a different path, and it is outside the rule.
      expect(isUnderRule("write-face", "write-face")).toBe(true);
      expect(isUnderRule("write-face/product.md", "write-face")).toBe(false);
      expect(isUnderRule("write-face/product.md", "write-face/**")).toBe(true);
    } finally {
      tree.cleanup();
    }
  });

  it("reads the direct children of a directory as the children only", () => {
    expect(isUnderRule("a/b.md", "a/*")).toBe(true);
    expect(isUnderRule("a/c/b.md", "a/*")).toBe(false);
    expect(isUnderRule("a/c/b.md", "a/**")).toBe(true);
  });

  it("does not let a rule of a directory cover a directory of the same name", () => {
    expect(isUnderRule("a-private/b.md", "a/**")).toBe(false);
    expect(isUnderAnyRule("a-private/b.md", ["a/**"])).toBe(false);
    expect(isUnderAnyRule("a/b.md", ["other/**", "a/**"])).toBe(true);
  });

  it("sees the build output of a subtree rule as a write inside the write face", () => {
    const tree = makeTree();
    try {
      // The case of run-66r2: the rule `target/**` is the build output
      // directory and everything below it, so the products of the build are
      // the work of the round and not a breach of the scope.
      const before = snapshotScope(tree.root, { prefixes: ["write-face/**", "forbidden/**"] });
      mkdirSync(join(tree.face, "surefire-reports"), { recursive: true });
      writeFileSync(join(tree.face, "surefire-reports", "report.txt"), "a report\n", {
        encoding: "utf8",
      });
      const after = snapshotScope(tree.root, { prefixes: ["write-face/**", "forbidden/**"] });
      const comparison = compareWriteFace(before, after, { writeFacePrefixes: ["write-face/**"] });
      expect(comparison.added).toEqual(["write-face/surefire-reports/report.txt"]);
      expect(comparison.outside).toEqual([]);
    } finally {
      tree.cleanup();
    }
  });

  it("does not watch the files of a directory that a bare path does not cover", () => {
    const tree = makeTree();
    try {
      const scope = snapshotScope(tree.root, { prefixes: ["write-face"] });
      expect([...scope.keys()]).toEqual([]);
      const exact = snapshotScope(tree.root, { prefixes: ["write-face/product.md"] });
      expect([...exact.keys()]).toEqual(["write-face/product.md"]);
    } finally {
      tree.cleanup();
    }
  });
});
