/**
 * E2: a port that is taken is a refusal, and the runner does **not** end the
 * process that holds it.
 *
 * The foreign process belongs to somebody else: the runner refuses the
 * round, it never sends a signal to a process that it does not own.
 */

import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runRound } from "../src/run.js";
import { LOOPBACK_HOST } from "../src/lib/contract.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("E2 the port gate", () => {
  it("refuses the round when the instance port is taken and kills nobody", async () => {
    const fixture = makeRoundFixture();
    try {
      const killed: number[] = [];
      let phasesRan = false;
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          portFree: async (port: number) => port !== fixture.spec.instance_port,
          killImpl: (pid: number) => killed.push(pid),
          runPhases: async () => {
            phasesRan = true;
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

      expect(outcome.ok).toBe(false);
      expect(outcome.refused).toBe(true);
      expect(outcome.reason).toContain(String(fixture.spec.instance_port));
      expect(outcome.steps.find((step) => step.name === "check_ports")?.ok).toBe(false);
      // The attempt of the round was not spent and no phase ran.
      expect(existsSync(fixture.ledgerFile)).toBe(false);
      expect(phasesRan).toBe(false);
      // The foreign process was left alone.
      expect(killed).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the round when the Core port is taken", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          portFree: async (port: number) => port !== fixture.spec.core_port,
        }) as never,
      });
      expect(outcome.refused).toBe(true);
      expect(outcome.steps.find((step) => step.name === "check_ports")?.ok).toBe(false);
      expect(existsSync(fixture.ledgerFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("asks the port of the loopback host and not of the machine", async () => {
    const fixture = makeRoundFixture();
    try {
      const asked: string[] = [];
      await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          portFree: async (_port: number, host: string) => {
            asked.push(host);
            return true;
          },
        }) as never,
      });
      expect(asked.length).toBeGreaterThan(0);
      expect(new Set(asked)).toEqual(new Set([LOOPBACK_HOST]));
    } finally {
      fixture.cleanup();
    }
  });
});
