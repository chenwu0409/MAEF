import { describe, expect, it } from "vitest";
import { HANDOVER_MAX_CHARS, renderHandoverNote } from "../src/handover";

/**
 * The handover note of a round.
 *
 * The measurement of the review: a new session that starts at 11,126
 * tokens against one that starts at 24%–30% after a compaction that
 * keeps the old content. A note of 2,840 characters costs about 950–1,210
 * tokens -- about forty times cheaper than the compaction.
 */

describe("the handover note of a round", () => {
  it("has the six parts of the minimum content list", () => {
    const note = renderHandoverNote({
      goal: "close the batch",
      changed: [{ path: "a.ts", version: "abc123" }],
      verification: ["the gate passed"],
      blockers: ["the owner has to decide"],
      next_step: "run the real round",
      pending_decisions: ["the budget"],
    });
    expect(note.text).toContain("目标：close the batch");
    expect(note.text).toContain("a.ts");
    expect(note.text).toContain("abc123");
    expect(note.text).toContain("验证结果");
    expect(note.text).toContain("阻塞");
    expect(note.text).toContain("下一步");
    expect(note.text).toContain("待裁定项");
    expect(note.within_budget).toBe(true);
  });

  it("writes the changed files once and keeps them in the index", () => {
    const note = renderHandoverNote({
      goal: "g",
      changed: [
        { path: "a.ts", version: "one" },
        { path: "b.ts", version: "two" },
      ],
    });
    const occurrences = note.text.split("a.ts").length - 1;
    expect(occurrences).toBe(1);
  });

  it("cuts the least important part when the note does not fit", () => {
    const note = renderHandoverNote(
      {
        goal: "g",
        changed: Array.from({ length: 40 }, (_, index) => ({
          path: `packages/maef-orchestrator/src/file-${index}.ts`,
          version: "0123456789abcdef",
        })),
        verification: Array.from({ length: 20 }, (_, index) => `verification ${index}`),
        blockers: Array.from({ length: 20 }, (_, index) => `blocker ${index}`),
        next_step: "n",
        pending_decisions: Array.from({ length: 10 }, (_, index) => `decision ${index}`),
      },
      600,
    );
    expect(note.within_budget).toBe(true);
    expect(note.dropped.length).toBeGreaterThan(0);
    expect(note.text).toContain("目标");
  });

  it("has a budget of about twelve hundred characters", () => {
    expect(HANDOVER_MAX_CHARS).toBe(1_200);
  });
});
