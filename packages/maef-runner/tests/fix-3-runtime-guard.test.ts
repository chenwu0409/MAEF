/**
 * 必修三: while a round is alive the host may not write the repository.
 *
 * The switch refuses such a write and **records** it, and it refuses the
 * gate commands of the SOP that write their state into `.sop/`. The record
 * of the switch lives outside of the repository.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isDiskWritingCommand, RuntimeReadOnlyGuard } from "../src/lib/runtime-guard.js";
import { SAFETY_CODES } from "../src/lib/contract.js";

/** A small repository and a small state directory outside of it. */
function makeGuardTree(): { repo: string; outside: string; cleanup: () => void } {
  const base = mkdtempSync(join(tmpdir(), "maef-guard-"));
  const repo = join(base, "repo");
  const outside = join(base, "outside");
  mkdirSync(repo, { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(repo, "README.md"), "# the repository\n", { encoding: "utf8" });
  return {
    repo,
    outside,
    cleanup: () => {
      try {
        rmSync(base, { recursive: true, force: true });
      } catch {
        // The temporary directory of a test is left to the operating system.
      }
    },
  };
}

describe("必修三 the runtime read-only switch", () => {
  it("refuses a write of the host into the repository and records it", () => {
    const tree = makeGuardTree();
    try {
      const stateFile = join(tree.outside, "violations.json");
      const guard = new RuntimeReadOnlyGuard({
        repoRoot: tree.repo,
        stateFile,
        runId: "run-test-01",
      });
      guard.start();
      const verdict = guard.assertHostWrite(join(tree.repo, "README.md"));
      expect(verdict.allowed).toBe(false);
      expect(verdict.code).toBe(SAFETY_CODES.runtime_write_violation);
      expect(guard.violations()).toHaveLength(1);
      expect(guard.violations()[0]?.kind).toBe("write");
      // The record of the switch lives outside of the repository.
      expect(existsSync(stateFile)).toBe(true);
      expect(readFileSync(stateFile, "utf8")).toContain("run-test-01");
    } finally {
      tree.cleanup();
    }
  });

  it("lets the host write outside of the repository", () => {
    const tree = makeGuardTree();
    try {
      const guard = new RuntimeReadOnlyGuard({ repoRoot: tree.repo });
      guard.start();
      const verdict = guard.assertHostWrite(join(tree.outside, "note.md"));
      expect(verdict.allowed).toBe(true);
      expect(guard.violations()).toHaveLength(0);
    } finally {
      tree.cleanup();
    }
  });

  it("refuses the gate commands of the SOP that write on the disk", () => {
    const tree = makeGuardTree();
    try {
      const guard = new RuntimeReadOnlyGuard({ repoRoot: tree.repo });
      guard.start();
      for (const command of [
        "python .sop/runtime/sop.py sync --stage L2",
        "python .sop/runtime/sop.py check --stage L2",
        "python .sop/runtime/sop.py audit --stage L2",
        "python .sop/runtime/sop.py guard --stage L2",
      ]) {
        const verdict = guard.assertHostCommand(command);
        expect(verdict.allowed).toBe(false);
        expect(verdict.code).toBe(SAFETY_CODES.runtime_write_violation);
      }
      expect(guard.violations()).toHaveLength(4);
      expect(guard.violations().every((violation) => violation.kind === "command")).toBe(true);
    } finally {
      tree.cleanup();
    }
  });

  it("lets a command that does not write the disk pass", () => {
    const tree = makeGuardTree();
    try {
      const guard = new RuntimeReadOnlyGuard({ repoRoot: tree.repo });
      guard.start();
      expect(guard.assertHostCommand("git status --short").allowed).toBe(true);
      expect(guard.assertHostCommand("python .sop/runtime/sop.py --help").allowed).toBe(true);
      expect(guard.violations()).toHaveLength(0);
    } finally {
      tree.cleanup();
    }
  });

  it("is live only between the start and the stop", () => {
    const tree = makeGuardTree();
    try {
      const guard = new RuntimeReadOnlyGuard({ repoRoot: tree.repo });
      expect(guard.assertHostWrite(join(tree.repo, "README.md")).allowed).toBe(true);
      guard.start();
      expect(guard.assertHostWrite(join(tree.repo, "README.md")).allowed).toBe(false);
      guard.stop();
      expect(guard.assertHostWrite(join(tree.repo, "README.md")).allowed).toBe(true);
      expect(guard.violations()).toHaveLength(1);
    } finally {
      tree.cleanup();
    }
  });

  it("knows the commands that write on the disk", () => {
    expect(isDiskWritingCommand("python .sop/runtime/sop.py sync")).toBe(true);
    expect(isDiskWritingCommand("pnpm run build")).toBe(true);
    expect(isDiskWritingCommand("npx tsc -p tsconfig.json")).toBe(true);
    expect(isDiskWritingCommand("git status --short")).toBe(false);
    expect(isDiskWritingCommand("")).toBe(false);
  });
});
