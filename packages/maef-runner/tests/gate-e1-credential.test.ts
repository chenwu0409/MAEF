/**
 * E1: the credential gate runs **before** the ledger of the attempt is
 * reserved.
 *
 * A round whose credential is missing does not spend its one attempt: the
 * ledger of the attempt stays absent and no process of the round is
 * started.
 */

import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runRound } from "../src/run.js";
import { SAFETY_CODES } from "../src/lib/contract.js";
import { CREDENTIAL_ENV, makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("E1 the credential gate", () => {
  it("refuses the round without the credential and does not reserve the attempt", async () => {
    const fixture = makeRoundFixture();
    try {
      let phasesRan = false;
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: {},
        deps: runnerDeps({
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
      expect(outcome.code).toBe(SAFETY_CODES.credential_missing);
      expect(outcome.steps.map((step) => step.name)).toContain("read_credential");
      expect(outcome.steps.find((step) => step.name === "read_credential")?.ok).toBe(false);
      // The attempt of the round was not spent.
      expect(existsSync(fixture.ledgerFile)).toBe(false);
      expect(outcome.steps.some((step) => step.name === "reserve_attempt")).toBe(false);
      // No process of the round was started.
      expect(phasesRan).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("keeps the credential out of the refusal record", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: {},
        deps: runnerDeps() as never,
      });
      expect(outcome.refused).toBe(true);
      expect(outcome.reason).toContain(CREDENTIAL_ENV);
      expect(JSON.stringify(outcome)).not.toContain("fixture-secret-value-0000");
    } finally {
      fixture.cleanup();
    }
  });

  it("reserves the attempt when the credential is there", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.ok).toBe(true);
      expect(existsSync(fixture.ledgerFile)).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });
});
