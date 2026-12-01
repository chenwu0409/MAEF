import { describe, expect, it } from "vitest";
import {
  DEFAULT_STAGE_READING_BUDGET,
  MAX_REWORK_ROUNDS,
  renderStageReading,
  type StageReading,
} from "../src/stage-reading";

/**
 * The reading of the host about the stage of a run.
 *
 * These tests prove what the reading says and how it shrinks. They prove
 * nothing about a model: every reading here is built by hand.
 */

const IDS = ["fact-decision-core", "fact-background-scope", "fact-guide-safety"];

function readingOf(overrides: Partial<StageReading> = {}): StageReading {
  return {
    ids: IDS,
    next: "builder",
    deliveries: 0,
    reviews: 0,
    reworkSpent: 0,
    ...overrides,
  };
}

describe("the reading of the host about the stage of a run", () => {
  it("names the rule of the stage", () => {
    const text = renderStageReading(readingOf());

    // The rule is the reading: it says who works before whom.
    expect(text).toContain("阶段规则");
    expect(text).toContain("先由施工角色交付，再由审查角色评审");
    expect(text).toContain(`一轮最多返工 ${MAX_REWORK_ROUNDS} 次`);
  });

  it("names the role that may be dispatched now", () => {
    // No delivery yet: the Builder may be dispatched.
    expect(renderStageReading(readingOf({ next: "builder" }))).toContain(
      "builder（施工角色）",
    );
    // A delivery that waits for a review: the Guardian may be dispatched.
    expect(
      renderStageReading(readingOf({ next: "guardian", deliveries: 1 })),
    ).toContain("guardian（审查角色）");
    // A review that approved: the round is over.
    expect(renderStageReading(readingOf({ next: "close", deliveries: 1 }))).toContain(
      "不要再派工",
    );
    // The reworks are spent: a human decides.
    expect(
      renderStageReading(
        readingOf({ next: "human", deliveries: 1, reworkSpent: MAX_REWORK_ROUNDS }),
      ),
    ).toContain("等一个人来决定");
  });

  it("names the counts of the round", () => {
    const text = renderStageReading(
      readingOf({ deliveries: 2, reviews: 1, reworkSpent: 1 }),
    );

    expect(text).toContain("已交付 2 次");
    expect(text).toContain("已评审 1 次");
    expect(text).toContain(`返工已用 1/${MAX_REWORK_ROUNDS}`);
  });

  it("names the ids that a decision may point at", () => {
    const text = renderStageReading(readingOf());

    // The ids are the facts of the project whose status is `current`.
    for (const id of IDS) {
      expect(text).toContain(id);
    }
    expect(text).toContain("knowledge_refs");
  });

  it("says that the field may be left empty when the project has no facts", () => {
    const text = renderStageReading(readingOf({ ids: [] }));

    expect(text).toContain("knowledge_refs");
    expect(text).toContain("留空即可");
  });

  it("drops the list of the ids before it drops the rule", () => {
    const many = Array.from({ length: 40 }, (_, index) => `fact-${index}`);
    const text = renderStageReading(readingOf({ ids: many }), 300);

    // The rule and the state are still there.
    expect(text).toContain("阶段规则");
    expect(text).toContain("当前可派工");
    // The list of the ids is shorter: the reading fits the budget.
    expect(text.length).toBeLessThanOrEqual(300);
    const named = many.filter((id) => text.includes(id));
    expect(named.length).toBeLessThan(many.length);
  });

  it("keeps the rule even when the budget is very small", () => {
    const text = renderStageReading(readingOf({ ids: IDS }), 120);

    expect(text).toContain("阶段规则");
    expect(text.length).toBeLessThanOrEqual(120);
  });

  it("fits into the default budget", () => {
    const many = Array.from({ length: 40 }, (_, index) => `fact-${index}`);
    const text = renderStageReading(readingOf({ ids: many }));

    expect(text.length).toBeLessThanOrEqual(DEFAULT_STAGE_READING_BUDGET);
  });

  it("carries no judgment of a role", () => {
    const text = renderStageReading(readingOf({ next: "builder" }));

    // The reading names the rule and the state; it does not judge the work
    // of a role, and it does not say that a delivery is good or bad.
    expect(text).not.toContain("不合格");
    expect(text).not.toContain("优秀");
    expect(text).not.toContain("错误");
    expect(text).not.toContain("失败");
  });
});
