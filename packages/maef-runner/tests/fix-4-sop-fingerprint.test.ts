/**
 * 必修四: the fingerprint of the source of the project leaves out the
 * artifacts of a round.
 *
 * The fingerprint of the pinned runtime of the SOP covers the whole project;
 * a round that is alive changes the repository, so the guard of the SOP
 * reports that the sync record is outdated although nothing of the source
 * changed. The fingerprint of this package leaves out the directory of the
 * artifacts of the build (`build/three-role-live/**`) and the databases
 * with their sidecars.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  RUN_STATE_SUFFIXES,
  sopFingerprint,
  sopFingerprintFresh,
  SOP_EXCLUDED_DIRS,
} from "../src/lib/sop-fingerprint.js";

/** A small source tree with one file of source. */
function makeSourceTree(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "maef-fingerprint-"));
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "main.ts"), "export const main = 1;\n", { encoding: "utf8" });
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

describe("必修四 the fingerprint of the source", () => {
  it("does not move when a round writes its artifacts", () => {
    const tree = makeSourceTree();
    try {
      const before = sopFingerprint(tree.root);
      mkdirSync(join(tree.root, "build", "three-role-live", "run-14", "run"), { recursive: true });
      writeFileSync(
        join(tree.root, "build", "three-role-live", "run-14", "run", "work-loop.db"),
        "the ledger of the round\n",
        { encoding: "utf8" },
      );
      writeFileSync(
        join(tree.root, "build", "three-role-live", "run-14", "evidence.json"),
        "{}\n",
        { encoding: "utf8" },
      );
      expect(sopFingerprintFresh(before, sopFingerprint(tree.root))).toBe(true);
    } finally {
      tree.cleanup();
    }
  });

  it("does not move when a database of a process appears", () => {
    const tree = makeSourceTree();
    try {
      const before = sopFingerprint(tree.root);
      writeFileSync(join(tree.root, "src", "state.db"), "the state of a process\n", {
        encoding: "utf8",
      });
      writeFileSync(join(tree.root, "src", "state.db-wal"), "the sidecar\n", { encoding: "utf8" });
      writeFileSync(join(tree.root, "src", "state.db-shm"), "the sidecar\n", { encoding: "utf8" });
      expect(sopFingerprintFresh(before, sopFingerprint(tree.root))).toBe(true);
      expect(RUN_STATE_SUFFIXES).toEqual([".db", ".db-wal", ".db-shm"]);
    } finally {
      tree.cleanup();
    }
  });

  it("moves when the source of the project changes", () => {
    const tree = makeSourceTree();
    try {
      const before = sopFingerprint(tree.root);
      writeFileSync(join(tree.root, "src", "main.ts"), "export const main = 2;\n", {
        encoding: "utf8",
      });
      expect(sopFingerprintFresh(before, sopFingerprint(tree.root))).toBe(false);
    } finally {
      tree.cleanup();
    }
  });

  it("leaves out every directory that the pinned runtime of the SOP leaves out", () => {
    const tree = makeSourceTree();
    try {
      const text = readFileSync(join(process.cwd(), ".sop", "runtime", "sop.py"), "utf8");
      const excluded = text.split("EXCLUDED = {")[1]?.split("}")[0] ?? "";
      const names = [...excluded.matchAll(/"([^"]+)"/g)].map((entry) => entry[1]);
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) {
        expect(SOP_EXCLUDED_DIRS).toContain(name);
      }
      // The one addition of this package: the state of MAEF is the runtime
      // state of the host and is not the source of the project either.
      expect(SOP_EXCLUDED_DIRS).toContain(".maef");
    } finally {
      tree.cleanup();
    }
  });
});
