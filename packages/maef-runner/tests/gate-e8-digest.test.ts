/**
 * E8: the digest of the materials binds the approval record.
 *
 * The digest covers the four materials **and** the spec of the round. A
 * round whose materials or whose spec changed after the approval was
 * written is refused: the approval of the owner does not cover these
 * materials.
 */

import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { digestLines, materialEntries, packageDigest } from "../src/digest.js";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("E8 the binding of the digest", () => {
  it("accepts the round whose materials and spec are the approved ones", async () => {
    const fixture = makeRoundFixture();
    try {
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.ok).toBe(true);
      expect(outcome.package_digest).toBeTruthy();
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the round when one byte of a material changed", async () => {
    const fixture = makeRoundFixture();
    try {
      appendFileSync(fixture.taskInputFile, "one more byte\n", { encoding: "utf8" });
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.refused).toBe(true);
      expect(outcome.steps.find((step) => step.name === "read_approval")?.ok).toBe(false);
      expect(outcome.reason).toContain("other materials");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the round when the spec changed after the approval was written", async () => {
    const fixture = makeRoundFixture();
    try {
      // The spec changes without changing its facts: the digest moves, the
      // scope does not.
      appendFileSync(fixture.specFile, "\n", { encoding: "utf8" });
      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps() as never,
      });
      expect(outcome.refused).toBe(true);
      expect(outcome.steps.find((step) => step.name === "read_approval")?.ok).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("covers the spec of the round in the digest and not only the four materials", () => {
    const fixture = makeRoundFixture();
    try {
      const entries = materialEntries(fixture.spec, fixture.specFile);
      const withoutSpec = createHash("sha256")
        .update(digestLines(entries.filter((entry) => entry.label !== "round-spec")).join("\n"), "utf8")
        .digest("hex");
      expect(packageDigest(fixture.spec, fixture.specFile)).not.toBe(withoutSpec);

      // A change of the spec on the disk moves the digest of the round.
      const before = packageDigest(fixture.spec, fixture.specFile);
      appendFileSync(fixture.specFile, "\n", { encoding: "utf8" });
      expect(packageDigest(fixture.spec, fixture.specFile)).not.toBe(before);
    } finally {
      fixture.cleanup();
    }
  });
});
