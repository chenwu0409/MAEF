/**
 * 这一轮停了之后，下一轮是什么：宿主侧的判定。
 *
 * 这一组用例盯住三件事：
 *
 * 1. **默认是续同一轮次**：没有终态行的时候，宿主不据此新开一轮；终态行
 *    写了 `resumable: true` 的时候，宿主读出「续同一轮次」。
 * 2. **机器写下的判断，宿主照抄**：终态行自己写了 `default_action`，宿主
 *    原样读出来，不另算一套。
 * 3. **旧轮次（没有 `default_action`）按规则算一次**，而规则只有一份：
 *    终态确实不可续时是「可以新开一轮」，其余都是「续同一轮次」。宿主
 *    永远不替负责人说「重开」——那一条只有负责人的原话算数。
 *
 * 这些用例只读字面上的行，不跑任何一轮，也不碰仓库里的任何文件。
 */

import { describe, expect, it } from "vitest";
import { continuationOfTerminalRow } from "../src/round-continuation.js";
import type { RoundTerminalRow } from "../../maef-runner/dist/round-terminal.js";

/** One terminal row of a round, with the fields the reader reads. */
function rowOf(extra: Partial<RoundTerminalRow>): RoundTerminalRow {
  return {
    round_id: "maef-test-1",
    ended_at: "2026-12-05T00:00:00.000Z",
    state: "failed",
    resumable: true,
    reason: null,
    ...extra,
  } as RoundTerminalRow;
}

describe("宿主读「这一轮停了怎么办」", () => {
  it("没有终态行的时候，默认续同一轮次，不因此新开一轮", () => {
    const reading = continuationOfTerminalRow(null);
    expect(reading.action).toBe("continue_the_same_round");
    expect(reading.resumable).toBe(true);
    expect(reading.case_id).toBeNull();
    expect(reading.wording).toContain("续同一轮次");
  });

  it("终态行写了 default_action，宿主照抄", () => {
    const reading = continuationOfTerminalRow(
      rowOf({ default_action: "continue_the_same_round", reason: "upstream_fault" }),
    );
    expect(reading.action).toBe("continue_the_same_round");
    expect(reading.resumable).toBe(true);
    expect(reading.reason).toBe("upstream_fault");
  });

  it("终态行说「不可续」，宿主照抄「新开一轮」", () => {
    const reading = continuationOfTerminalRow(
      rowOf({ resumable: false, default_action: "open_a_new_round", reason: "MAEFRUN-GRD-001" }),
    );
    expect(reading.action).toBe("open_a_new_round");
    expect(reading.resumable).toBe(false);
    expect(reading.case_id).toBe("terminal_state_cannot_continue");
  });

  it("旧轮次没有 default_action：可续就是续同一轮次", () => {
    const reading = continuationOfTerminalRow(rowOf({ resumable: true }));
    expect(reading.action).toBe("continue_the_same_round");
    expect(reading.case_id).toBeNull();
  });

  it("旧轮次没有 default_action：终态确实不可续就是可以新开一轮", () => {
    const reading = continuationOfTerminalRow(rowOf({ resumable: false, state: "refused" }));
    expect(reading.action).toBe("open_a_new_round");
    expect(reading.case_id).toBe("terminal_state_cannot_continue");
  });

  it("说给负责人的话里把那三种情况都点了名", () => {
    const reading = continuationOfTerminalRow(rowOf({ resumable: true }));
    expect(reading.wording).toContain("负责人明说重开一轮");
    expect(reading.wording).toContain("这一轮绑着的东西真变了");
    expect(reading.wording).toContain("这一轮的终态确实不可续");
  });
});
