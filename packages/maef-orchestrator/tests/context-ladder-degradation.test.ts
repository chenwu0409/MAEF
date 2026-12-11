import { describe, expect, it } from "vitest";
import {
  MAX_TOOL_RETURN_CHARS,
  degradationPlanOf,
  occupancyPctOfPayload,
  sliceForDelivery,
  trimListing,
  waterLevelOf,
} from "../src/context-water-level";

/**
 * The ladder of the window, as the host acts on it.
 *
 * The ladder was advice until now: the host read the band and told the
 * role what to do, and the role decided. The host now decides what it
 * hands over: slices instead of whole bodies, listings without their
 * noise, and a handover before the window is full.
 */

describe("the ladder of the window", () => {
  it("changes nothing under sixty percent", () => {
    const plan = degradationPlanOf(waterLevelOf(30));
    expect(plan.band).toBe("under_60");
    expect(plan.read_in_slices).toBe(false);
    expect(plan.wrap_up_only).toBe(false);
  });

  it("hands over slices from sixty percent on", () => {
    const plan = degradationPlanOf(waterLevelOf(60));
    expect(plan.band).toBe("60_75");
    expect(plan.read_in_slices).toBe(true);
    expect(plan.trim_listings).toBe(true);
    expect(plan.write_handover).toBe(false);
  });

  it("asks for a new session from seventy five percent on", () => {
    const plan = degradationPlanOf(waterLevelOf(75));
    expect(plan.band).toBe("75_85");
    expect(plan.write_handover).toBe(true);
    expect(plan.wrap_up_only).toBe(false);
  });

  it("only wraps up from eighty five percent on", () => {
    const plan = degradationPlanOf(waterLevelOf(85));
    expect(plan.band).toBe("over_85");
    expect(plan.wrap_up_only).toBe(true);
    expect(plan.max_tool_chars).toBeLessThan(MAX_TOOL_RETURN_CHARS);
  });

  it("measures the occupancy of the payload the host delivered", () => {
    expect(occupancyPctOfPayload(0)).toBe(0);
    expect(occupancyPctOfPayload(3 * 204_800)).toBeCloseTo(100, 5);
  });
});

describe("the slice of a body", () => {
  it("keeps a body that fits", () => {
    const slice = sliceForDelivery("one\ntwo", 1_000);
    expect(slice.text).toBe("one\ntwo");
    expect(slice.marker).toBe("");
  });

  it("cuts a body that does not fit and names the lines it left out", () => {
    const lines = Array.from({ length: 100 }, (_, index) => `line ${index + 1}`);
    const slice = sliceForDelivery(lines.join("\n"), 200);
    expect(slice.lines).toBe(100);
    expect(slice.marker).toContain("of 100");
    expect(slice.text).toContain("line 1");
    expect(slice.text).toContain("line 100");
    expect(slice.text).toContain("不要整读");
  });
});

describe("the noise of a listing", () => {
  it("drops the entries that no one has to read and says how much it saved", () => {
    const listing = [
      "src/index.ts",
      "node_modules/vitest/index.js",
      "packages/maef-cli/dist/cli.js",
      "docs/readme.md",
    ];
    const trimmed = trimListing(listing);
    expect(trimmed.lines).toEqual(["src/index.ts", "docs/readme.md"]);
    expect(trimmed.dropped).toHaveLength(2);
    expect(trimmed.saved_chars).toBeGreaterThan(0);
  });
});
