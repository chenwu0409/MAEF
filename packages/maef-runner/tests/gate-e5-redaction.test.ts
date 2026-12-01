/**
 * E5: the evidence of a round is washed before it is written.
 *
 * A secret that reaches the output in another shape, in another case for
 * example, is a hit as well: the evidence is **not written** at all.
 */

import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leaks, redact, redactDeep, REDACTED } from "../src/lib/redact.js";
import { runRound } from "../src/run.js";
import { CREDENTIAL_ENV, FAKE_SECRET, makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("E5 the redaction of the evidence", () => {
  it("removes the exact secret and reports the other shapes of it", () => {
    expect(redact(`the value is ${FAKE_SECRET}`, [FAKE_SECRET])).toBe(`the value is ${REDACTED}`);
    expect(redact(`the value is ${FAKE_SECRET.toUpperCase()}`, [FAKE_SECRET])).toBe(
      `the value is ${FAKE_SECRET.toUpperCase()}`,
    );
    expect(leaks(`the value is ${FAKE_SECRET.toUpperCase()}`, [FAKE_SECRET])).toBe(true);
    expect(leaks(`the value is ${FAKE_SECRET}`, [FAKE_SECRET])).toBe(true);
    expect(leaks("the value is nothing to hide", [FAKE_SECRET])).toBe(false);
  });

  it("washes the keys and the values of any shape", () => {
    const washed = redactDeep(
      { outer: { [FAKE_SECRET]: `the value is ${FAKE_SECRET}` }, list: [`${FAKE_SECRET}`] },
      [FAKE_SECRET],
    );
    expect(JSON.stringify(washed)).not.toContain(FAKE_SECRET);
    expect(JSON.stringify(washed)).toContain(REDACTED);
  });

  it("does not write the evidence when the output carries the secret in another case", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async () => ({
            children: [],
            discovery: null,
            readiness: null,
            workLoop: {
              exit_code: 0,
              timed_out: false,
              stdout: `the child said ${FAKE_SECRET.toUpperCase()}`,
              stderr: "",
              error: null,
            },
            failure: null,
          }),
        }) as never,
      });

      expect(outcome.ok).toBe(false);
      expect(outcome.file).toBeNull();
      expect(outcome.reason).toContain("carries a secret");
      // The file of the evidence is not on the disk.
      const files = existsSync(fixture.evidenceDir) ? readdirSync(fixture.evidenceDir) : [];
      expect(files.filter((name) => name.includes("execution"))).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  it("keeps the credential out of the evidence of a round that went well", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.ok).toBe(true);
      expect(outcome.file).not.toBeNull();
      expect(JSON.stringify(outcome.evidence)).not.toContain(FAKE_SECRET);
      expect(outcome.steps.some((step) => step.detail.includes(CREDENTIAL_ENV))).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });
});
