import { describe, expect, it } from "vitest";
import {
  COMPACTION_SELF_CHECK_QUESTIONS,
  compactionSelfCheck,
  renderCompactionSelfCheck,
} from "../src/compaction-self-check";

/**
 * The five questions of a compaction.
 *
 * A compaction that drops the goal, a hard constraint, the list of the
 * changed files, a numbered reference or the next step costs the session
 * more than the tokens it saved, so the host asks the five questions
 * every time.
 */

describe("the self check of a compaction", () => {
  it("asks five questions", () => {
    expect(COMPACTION_SELF_CHECK_QUESTIONS).toHaveLength(5);
    expect(COMPACTION_SELF_CHECK_QUESTIONS[0]).toContain("目标");
    expect(COMPACTION_SELF_CHECK_QUESTIONS[4]).toContain("下一步");
  });

  it("accepts a summary that answers all five", () => {
    const check = compactionSelfCheck({
      goal: "close the batch",
      constraints: ["no write outside the write face"],
      changed_paths: ["a.ts"],
      numbered_refs: ["AC-187"],
      next_step: "run the gate",
    });
    expect(check.ok).toBe(true);
    expect(check.missing).toEqual([]);
    expect(renderCompactionSelfCheck(check)).toContain("五问齐了");
  });

  it("refuses a summary that lost the goal and the next step", () => {
    const check = compactionSelfCheck({
      goal: "   ",
      constraints: [],
      changed_paths: [],
      numbered_refs: [],
      next_step: null,
    });
    expect(check.ok).toBe(false);
    expect(check.missing).toHaveLength(2);
    expect(check.missing[0]).toContain("目标");
    expect(renderCompactionSelfCheck(check)).toContain("不接受");
  });

  it("treats an empty list of constraints as an answer", () => {
    const check = compactionSelfCheck({
      goal: "g",
      constraints: [],
      changed_paths: [],
      numbered_refs: [],
      next_step: "n",
    });
    expect(check.ok).toBe(true);
  });
});
