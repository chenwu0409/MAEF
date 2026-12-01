/**
 * 必修一: the finalization of a round is protected, the **original** error
 * lands in the evidence file, and the evidence is written before the dumps.
 *
 * The negative cases of this file are the three places that run-13 left
 * without a protection (`openLedger`, `exportDumps` and the two
 * `waitPortReleased` calls) and the rule that a round that could not write
 * its evidence never exports a dump.
 */

import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("必修一 the protected finalization", () => {
  it("writes the original error of a failure into the evidence file", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async (context: { record: (name: string, ok: boolean, detail: string) => void }) => {
            context.record("start_instance", false, "the instance did not come up");
            throw new TypeError("the original failure of the fixture: the child died with the code 7");
          },
        }) as never,
      });

      expect(outcome.ok).toBe(false);
      expect(outcome.file).not.toBeNull();
      const evidence = JSON.parse(readFileSync(String(outcome.file), "utf8")) as {
        failure: { type: string; message: string; step: string; stack: string | null };
      };
      expect(evidence.failure.type).toBe("TypeError");
      expect(evidence.failure.message).toBe(
        "the original failure of the fixture: the child died with the code 7",
      );
      expect(evidence.failure.step).toBe("start_instance");
      expect(evidence.failure.stack).toContain("the child died with the code 7");
    } finally {
      fixture.cleanup();
    }
  });

  it("does not export a dump when the evidence could not be written", async () => {
    const fixture = makeRoundFixture();
    try {
      let dumpsExported = 0;
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async () => {
            // The evidence directory is taken by a file: the evidence of the
            // round cannot be written.
            rmSync(fixture.evidenceDir, { recursive: true, force: true });
            writeFileSync(fixture.evidenceDir, "not a directory\n", { encoding: "utf8" });
            return {
              children: [],
              discovery: null,
              readiness: null,
              workLoop: null,
              failure: null,
            };
          },
          exportDumps: async () => {
            dumpsExported += 1;
            return { ok: true, written: ["dump-runs.json"], problems: [], failure: null };
          },
        }) as never,
      });

      expect(outcome.ok).toBe(false);
      expect(outcome.file).toBeNull();
      expect(outcome.steps.find((step) => step.name === "write_evidence")?.ok).toBe(false);
      // The rule: a round that could not write its evidence never exports a
      // dump.
      expect(dumpsExported).toBe(0);
      expect(outcome.dumps).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  it("keeps the evidence when the export of the dumps fails", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          exportDumps: async () => {
            throw new Error("the original failure of the export: the ledger is locked");
          },
        }) as never,
      });

      expect(outcome.ok).toBe(false);
      // The evidence was written before the export was tried.
      expect(outcome.file).not.toBeNull();
      expect(existsSync(String(outcome.file))).toBe(true);
      const step = outcome.steps.find((entry) => entry.name === "export_dumps");
      expect(step?.ok).toBe(false);
      expect(step?.detail).toContain("the ledger is locked");
      const failures = outcome.failures.map((failure) => failure.message);
      expect(failures.join("; ")).toContain("the ledger is locked");
    } finally {
      fixture.cleanup();
    }
  });

  it("survives a failure of the check of the ports of the finalization", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          waitPortReleased: async () => {
            throw new Error("the original failure of the port check: the socket is stuck");
          },
        }) as never,
      });
      expect(outcome.file).not.toBeNull();
      const step = outcome.steps.find((entry) => entry.name === "verify_core_port");
      expect(step?.ok).toBe(false);
      expect(step?.detail).toContain("the socket is stuck");
    } finally {
      fixture.cleanup();
    }
  });

  it("writes the evidence before the dumps of the ledger", async () => {
    const fixture = makeRoundFixture();
    try {
      let evidenceWasThere = false;
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          exportDumps: async () => {
            // The export of the dumps starts only when the evidence of the
            // round is already on the disk.
            const files = existsSync(fixture.evidenceDir) ? readdirSync(fixture.evidenceDir) : [];
            evidenceWasThere = files.some((name) => name.includes("execution"));
            return { ok: true, written: [], problems: [], failure: null };
          },
        }) as never,
      });
      expect(evidenceWasThere).toBe(true);
      expect(outcome.file).not.toBeNull();
    } finally {
      fixture.cleanup();
    }
  });
});
