import { describe, expect, it } from "vitest";
import {
  HOST_CHARS_PER_TOKEN,
  HOST_WINDOW_TOKENS,
  occupancyPctOfPayload,
  renderWaterLevelLine,
  waterLevelOf,
  WATER_LEVEL_THRESHOLDS,
} from "../src/context-water-level";
import { renderTaskInput } from "../src/task-contract";

/**
 * The ladder of the window.
 *
 * The ladder has three thresholds and four bands, and the action of a band
 * is written down once and only once: the reading of a session and the
 * instruction of a round read the same ladder, so that the two may never
 * say different things about the same occupancy.
 *
 * The tests below hold three lines:
 *
 * - the boundaries of the bands are the ones of the plan: 60, 75 and 85;
 * - the occupancy that the host computes is the payload it delivered, at
 *   3.00 characters per token, over the window of the model;
 * - the line that the host writes into the task input says what was
 *   measured, and the action of the band.
 */

describe("the ladder of the window", () => {
  it("puts the boundaries where the plan puts them", () => {
    expect(WATER_LEVEL_THRESHOLDS.trim).toBe(60);
    expect(WATER_LEVEL_THRESHOLDS.handover).toBe(75);
    expect(WATER_LEVEL_THRESHOLDS.wrap_up).toBe(85);
    expect(waterLevelOf(59.9).band).toBe("under_60");
    expect(waterLevelOf(60).band).toBe("60_75");
    expect(waterLevelOf(74.9).band).toBe("60_75");
    expect(waterLevelOf(75).band).toBe("75_85");
    expect(waterLevelOf(84.9).band).toBe("75_85");
    expect(waterLevelOf(85).band).toBe("over_85");
    expect(waterLevelOf(100).band).toBe("over_85");
  });

  it("says that a missing reading is a missing reading and not an empty window", () => {
    const level = waterLevelOf(null);
    expect(level.occupancy_pct).toBeNull();
    expect(level.action).toContain("没有读数");
  });

  it("gives every band the action of that band", () => {
    expect(waterLevelOf(50).action).toContain("正常");
    expect(waterLevelOf(70).action).toContain("裁剪");
    expect(waterLevelOf(80).action).toContain("交接");
    expect(waterLevelOf(90).action).toContain("收尾");
  });

  it("computes the occupancy of the payload the host delivered", () => {
    // A payload of one window in characters: the window in tokens, at
    // 3.00 characters per token, is a full window.
    const oneWindow = HOST_WINDOW_TOKENS * HOST_CHARS_PER_TOKEN;
    expect(occupancyPctOfPayload(oneWindow)).toBeCloseTo(100, 6);
    expect(occupancyPctOfPayload(oneWindow / 2)).toBeCloseTo(50, 6);
    expect(occupancyPctOfPayload(0)).toBe(0);
    // A reading that does not exist is not a reading of zero.
    expect(occupancyPctOfPayload(-1)).toBe(0);
  });

  it("writes a line that says what was measured and what to do", () => {
    const level = waterLevelOf(occupancyPctOfPayload(30_000));
    const line = renderWaterLevelLine(level, 30_000);
    expect(line).toContain("30000");
    expect(line).toContain(level.band);
    expect(line).toContain(level.action);
    expect(line).toContain(String(HOST_WINDOW_TOKENS));
  });

  it("puts the line and the read positions into the task input", () => {
    const text = renderTaskInput({
      sentence: "本轮任务：做一件事。",
      entries: [
        {
          path: "docs/tasks/task-input.md",
          summary: "任务书全文",
          chars: 120,
          sha256: "a".repeat(64),
          section: "整份读完",
        },
      ],
      round: 2,
      increment: "第 2 轮相对第 1 轮：没有新增的报告。",
      waterLevel: renderWaterLevelLine(waterLevelOf(12.5), 77_000),
      readPosition: "已读位置台账 · 需要读（新增或已改动 1 份）：docs/tasks/task-input.md",
    });
    expect(text).toContain("--- 水位（宿主自有读数）---");
    expect(text).toContain("--- 已读位置 ---");
    expect(text).toContain("已读位置台账");
    // The order of the parts of the task input does not move: the
    // sentence, the index, the increment, and then the two readings.
    expect(text.indexOf("--- 索引")).toBeGreaterThan(text.indexOf("本轮任务"));
    expect(text.indexOf("--- 本轮增量")).toBeGreaterThan(text.indexOf("--- 索引"));
    expect(text.indexOf("--- 水位")).toBeGreaterThan(text.indexOf("--- 本轮增量"));
    expect(text.indexOf("--- 已读位置")).toBeGreaterThan(text.indexOf("--- 水位"));
  });

  it("leaves the task input as it was when there is no reading to write", () => {
    const text = renderTaskInput({
      sentence: "本轮任务：做一件事。",
      entries: [],
      round: 1,
      increment: "首轮：没有上一轮可比。",
    });
    expect(text).not.toContain("--- 水位");
    expect(text).not.toContain("--- 已读位置");
  });
});
