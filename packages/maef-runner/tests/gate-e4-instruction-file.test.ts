/**
 * E4: the instruction file of the repository comes back by its **digest**.
 *
 * The digest of the file is taken when it leaves the repository and it is
 * compared before the file is put back: a file that was changed while it
 * was held is reported and never overwritten.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { holdInstructionFile, restoreInstructionFile } from "../src/lib/instruction-file.js";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("E4 the instruction file", () => {
  it("puts the file back with the same bytes", async () => {
    const fixture = makeRoundFixture();
    try {
      const before = readFileSync(fixture.instructionFile, "utf8");
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.ok).toBe(true);
      expect(outcome.steps.find((step) => step.name === "hold_instruction_file")?.ok).toBe(true);
      expect(outcome.steps.find((step) => step.name === "restore_instruction_file")?.ok).toBe(true);
      expect(existsSync(fixture.instructionFile)).toBe(true);
      expect(readFileSync(fixture.instructionFile, "utf8")).toBe(before);
    } finally {
      fixture.cleanup();
    }
  });

  it("does not put the file back when the held copy was changed", () => {
    const fixture = makeRoundFixture();
    try {
      const held = holdInstructionFile({
        source: fixture.instructionFile,
        target: fixture.paths.holdInstructionFile,
      });
      expect(held.held).toBe(true);
      expect(existsSync(fixture.instructionFile)).toBe(false);

      // The held copy is changed while it waits.
      writeFileSync(fixture.paths.holdInstructionFile, "# a different file\n", { encoding: "utf8" });

      const restored = restoreInstructionFile({
        source: fixture.instructionFile,
        target: fixture.paths.holdInstructionFile,
        digest: held.digest,
      });
      expect(restored.restored).toBe(false);
      expect(restored.reason).toContain("does not have the content it had");
      // The repository holds no instruction file: the changed copy is never
      // put back under the name of the original.
      expect(existsSync(fixture.instructionFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("reports the refusal of the round when the held file was changed", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async () => {
            // The file is changed while the round is alive.
            writeFileSync(fixture.paths.holdInstructionFile, "# a different file\n", {
              encoding: "utf8",
            });
            return {
              children: [],
              discovery: null,
              readiness: null,
              workLoop: null,
              failure: null,
            };
          },
        }) as never,
      });
      const step = outcome.steps.find((entry) => entry.name === "restore_instruction_file");
      expect(step?.ok).toBe(false);
      expect(step?.detail).toContain("does not have the content it had");
      expect(existsSync(fixture.instructionFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("leaves the repository alone when it holds no instruction file", () => {
    const fixture = makeRoundFixture();
    try {
      const missing = join(fixture.root, "no-such-file.md");
      const held = holdInstructionFile({ source: missing, target: join(fixture.root, "held.md") });
      expect(held.held).toBe(false);
      expect(held.digest).toBeNull();
    } finally {
      fixture.cleanup();
    }
  });
});
