import { describe, expect, it } from "vitest";
import {
  SELF_DECISION_EVENT,
  readSelfDecisionCounts,
  renderSelfDecisionReading,
} from "../src/self-decision-reading";
import type { EventRecord } from "../src/types";

/**
 * The four counts of the stage five.
 *
 * The counts live in the ledger of the machine, and a role may not open
 * that ledger: the host reads the counts and projects them into the
 * message. These tests hold the four apart, because they are four
 * different facts and a reader that confuses them reads a wrong number:
 *
 * - **机器自判次数**: the decisions the machine took on its own;
 * - **停并问人次数**: the situations in which it stopped and asked the
 *   owner — the situations the list does not name **and** the four kinds
 *   that belong to the owner whatever the list says;
 * - **越界自判次数**: the decisions it took **without** an entry of the
 *   list of the owner to rest on;
 * - **兜底触发次数**: the situations in which the fallback rule really
 *   stopped the run — the list does not name the situation, or the
 *   conditions of its entry do not hold.
 */

/** One trace of a decision, as the ledger of the run holds it. */
function trace(detail: Record<string, unknown>, seq: number): EventRecord {
  return { seq, kind: SELF_DECISION_EVENT, detail, createdAt: "2026-12-06T00:00:00.000Z" };
}

describe("the four counts of the decisions of the machine", () => {
  it("counts nothing when the ledger holds no trace, and says that it is not a proof", () => {
    const reading = readSelfDecisionCounts([]);
    expect(reading.selfDecided).toBe(0);
    expect(reading.stoppedAndAsked).toBe(0);
    expect(reading.outOfBounds).toBe(0);
    expect(reading.fallbackTriggered).toBe(0);
    expect(reading.traces).toHaveLength(0);

    const text = renderSelfDecisionReading(reading);
    expect(text).toContain("机器自判 0 次");
    expect(text).toContain("越界自判 0 次");
    // Zero traces are not a proof that the wiring works, and the section
    // says so in words.
    expect(text).toContain("不是「接线生效」的证据");
  });

  it("ignores the events of the run that are not traces of a decision", () => {
    const reading = readSelfDecisionCounts([
      { seq: 1, kind: "role.dispatched", detail: { outcome: "self_decided" }, createdAt: "" },
      { seq: 2, kind: "run.started", detail: { outcome: "must_ask_human" }, createdAt: "" },
    ]);
    expect(reading.selfDecided).toBe(0);
    expect(reading.stoppedAndAsked).toBe(0);
    expect(reading.traces).toHaveLength(0);
  });

  it("tells the decisions of the machine from the refusals of the machine", () => {
    const reading = readSelfDecisionCounts([
      trace(
        {
          kind: "next_dispatch_direction",
          item_id: "SD-01",
          scenario: "派工方向",
          outcome: "self_decided",
          decided: "先派构建者",
          basis: "阶段规则",
          stopped_at: "stage_check",
        },
        1,
      ),
      trace(
        {
          kind: "budget_sufficiency",
          item_id: "SD-02",
          scenario: "预算",
          outcome: "must_ask_human",
          decided: "申请追加额度",
          basis: "预算",
          stopped_at: "budget_check",
        },
        2,
      ),
      trace(
        {
          kind: "human_acceptance_signature",
          item_id: "SD-03",
          scenario: "验收",
          outcome: "never_self_decided",
          decided: "等待负责人签字",
          basis: "验收签字属于负责人",
          stopped_at: "closure",
        },
        3,
      ),
    ]);
    expect(reading.selfDecided).toBe(1);
    expect(reading.stoppedAndAsked).toBe(2);
    expect(reading.fallbackTriggered).toBe(1);
    expect(reading.neverSelfDecided).toBe(1);
    expect(reading.outOfBounds).toBe(0);
    expect(reading.traces).toHaveLength(3);
  });

  it("counts a decision without an entry of the list as a decision outside the list", () => {
    const reading = readSelfDecisionCounts([
      trace(
        {
          kind: "next_dispatch_direction",
          item_id: "—",
          scenario: "—",
          outcome: "self_decided",
          decided: "自己决定了一个局面",
          basis: "",
          stopped_at: "stage_check",
        },
        1,
      ),
    ]);
    expect(reading.selfDecided).toBe(1);
    expect(reading.outOfBounds).toBe(1);
  });

  it("gives the traces of the round to the reader, one line each", () => {
    const reading = readSelfDecisionCounts([
      trace(
        {
          kind: "next_dispatch_direction",
          item_id: "SD-01",
          scenario: "派工方向",
          outcome: "self_decided",
          decided: "先派构建者",
          basis: "阶段规则",
          stopped_at: "stage_check",
        },
        1,
      ),
    ]);
    const text = renderSelfDecisionReading(reading);
    expect(text).toContain("next_dispatch_direction／SD-01／self_decided／先派构建者／阶段规则／stage_check");
    expect(text).toContain("自判留痕");
  });
});
