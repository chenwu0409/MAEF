/**
 * The closeout of a round: every reading read once, and no acceptance
 * written by the program.
 */

import { describe, expect, it } from "vitest";
import { makeRoundFixture } from "../../maef-runner/tests/helpers.js";
import { readRoundCloseout, renderRoundCloseout } from "../src/closeout.js";

describe("the closeout of a round", () => {
  it("reads every reading of the round at once", () => {
    const fixture = makeRoundFixture();
    try {
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.ok).toBe(true);
      expect(closeout.round_id).toBe(fixture.spec.run_id);
      // The ten readings of the closeout.
      expect(closeout.readings.length).toBe(10);
      const ids = closeout.readings.map((reading) => reading.id);
      expect(ids).toContain("round_state");
      expect(ids).toContain("role_reports");
      expect(ids).toContain("claims_against_calls");
      expect(ids).toContain("verification_checklist");
      expect(ids).toContain("command_requests");
      expect(ids).toContain("write_face");
      expect(ids).toContain("budget");
      expect(ids).toContain("vendor_calls");
      expect(ids).toContain("pauses_and_unknown_effects");
      expect(ids).toContain("owner_acceptance");
    } finally {
      fixture.cleanup();
    }
  });

  it("never writes the acceptance of the owner", () => {
    const fixture = makeRoundFixture();
    try {
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.owner_acceptance).toBe("not_verified");
      const acceptance = closeout.readings.find((reading) => reading.id === "owner_acceptance");
      expect(acceptance?.verdict).toBe("not_verified");
      expect(acceptance?.data).toBeNull();
      // The reason says who owns the acceptance.
      expect(acceptance?.reason).toContain("owner");
      expect(renderRoundCloseout(closeout)).toContain("人工验收由负责人给出");
    } finally {
      fixture.cleanup();
    }
  });

  it("writes a reading that the round did not produce as not_verified", () => {
    const fixture = makeRoundFixture();
    try {
      // The fixture holds no ledger of the round, so the readings that
      // come out of the ledger cannot be taken.
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      const state = closeout.readings.find((reading) => reading.id === "round_state");
      expect(state?.verdict).toBe("not_verified");
      expect(state?.reason).toBeTruthy();
      expect(closeout.not_verified).toBeGreaterThan(0);
    } finally {
      fixture.cleanup();
    }
  });

  it("reads the list of what the round has to prove, item by item", () => {
    const fixture = makeRoundFixture();
    try {
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      // The task book of the fixture carries one item.
      expect(closeout.checklist.length).toBe(1);
      expect(closeout.checklist[0]!.item).toContain("one small step");
      // Nobody covered the item, so the item is not taken: a missing
      // reading is never written as a passed one.
      expect(closeout.checklist[0]!.verdict).toBe("not_taken");
    } finally {
      fixture.cleanup();
    }
  });

  it("says that the spec cannot be read", () => {
    const closeout = readRoundCloseout({ specFile: "this-file-is-not-there.json" });
    expect(closeout.ok).toBe(false);
    expect(closeout.problem).toBe("invalid_spec");
    expect(renderRoundCloseout(closeout)).toContain("未取得");
  });
});
