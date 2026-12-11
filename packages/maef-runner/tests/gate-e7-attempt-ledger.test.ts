/**
 * E7: the one attempt of a round is reserved once and once only.
 *
 * The ledger of the attempt is created **exclusively**: a round that finds
 * a ledger of its own run is refused, and the runner never deletes it and
 * never resets it.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { attemptLedgerPayload, readAttemptLedger } from "../src/lib/attempt-ledger.js";
import { SAFETY_CODES } from "../src/lib/contract.js";
import { reserveAttempt } from "../src/lib/workspace.js";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("E7 the ledger of the one attempt", () => {
  it("refuses the round when the attempt was reserved already", async () => {
    const fixture = makeRoundFixture();
    try {
      mkdirSync(dirname(fixture.ledgerFile), { recursive: true });
      const payload = attemptLedgerPayload({
        packageDigest: "0".repeat(64),
        approvedBy: "the owner of the fixture",
        approvedAt: "2026-11-19T09:00:00.000Z",
        reservedAt: "2026-11-19T09:30:00.000Z",
        acceptedRisks: fixture.spec.accepted_risks,
        acceptedDependencyException: fixture.spec.accepted_dependency_exception,
      });
      writeFileSync(fixture.ledgerFile, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8" });

      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.refused).toBe(true);
      expect(outcome.code).toBe(SAFETY_CODES.ledger_reserved);
      expect(outcome.steps.find((step) => step.name === "check_attempt")?.ok).toBe(false);
      // The ledger of the earlier attempt was not touched.
      expect(readFileSync(fixture.ledgerFile, "utf8")).toContain(payload.package_digest);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the second reservation of the same attempt", () => {
    const fixture = makeRoundFixture();
    try {
      const payload = attemptLedgerPayload({
        packageDigest: "0".repeat(64),
        approvedBy: "the owner of the fixture",
        approvedAt: "2026-11-19T09:00:00.000Z",
        reservedAt: "2026-11-19T09:30:00.000Z",
        acceptedRisks: fixture.spec.accepted_risks,
        acceptedDependencyException: fixture.spec.accepted_dependency_exception,
      });
      const first = reserveAttempt({
        root: fixture.root,
        dir: dirname(fixture.ledgerFile),
        name: fixture.spec.run_id + "-attempt.json",
        payload,
      });
      expect(existsSync(first)).toBe(true);
      expect(() =>
        reserveAttempt({
          root: fixture.root,
          dir: dirname(fixture.ledgerFile),
          name: fixture.spec.run_id + "-attempt.json",
          payload,
        }),
      ).toThrowError(/already reserved/);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a ledger that describes another round", () => {
    const fixture = makeRoundFixture();
    try {
      mkdirSync(dirname(fixture.ledgerFile), { recursive: true });
      writeFileSync(
        fixture.ledgerFile,
        `${JSON.stringify({ scope: "another-round" }, null, 2)}\n`,
        { encoding: "utf8" },
      );
      const verdict = readAttemptLedger({ file: fixture.ledgerFile });
      expect(verdict.ok).toBe(false);
      expect(verdict.present).toBe(true);
      expect(verdict.code).toBe(SAFETY_CODES.ledger_damaged);
    } finally {
      fixture.cleanup();
    }
  });
});
