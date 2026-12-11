import { describe, expect, it } from "vitest";
import {
  DEFAULT_STALE_AFTER_MS,
  judgeRound,
  judgeSentence,
  pickDataRoot,
} from "../../tools/maef-web/round-state.mjs";

/**
 * The state of a round, as the live panel tells it.
 *
 * The rule the owner read on the page before this module existed was:
 * the state is what the ledger says, and the time is "now minus the
 * start". Both are wrong for a round that is over — a round that took
 * sixteen minutes was counted as nine hours — and a round whose process
 * died kept the label "running" next to the words "no process left".
 *
 * These are the cases that hold the new rule in place.
 */

const AT = (text: string) => Date.parse(text);

describe("the state of a round, as the panel tells it", () => {
  it("stops the clock of a finished round at its last record", () => {
    const judgement = judgeRound(
      {
        state: "completed",
        startedAt: "2026-12-04T23:37:34Z",
        deadlineAt: "2026-12-05T02:37:34Z",
        lastEventAt: "2026-12-04T23:53:45Z",
        alive: false,
      },
      { now: AT("2026-12-05T09:00:00Z") },
    );

    expect(judgement.status).toBe("completed");
    expect(judgement.terminal).toBe(true);
    // Sixteen minutes and eleven seconds, not nine hours.
    expect(judgement.elapsedMs).toBe(971_000);
    expect(judgement.limitMs).toBe(3 * 60 * 60 * 1000);
    expect(judgement.idleMs).toBe(AT("2026-12-05T09:00:00Z") - AT("2026-12-04T23:53:45Z"));
  });

  it("does not call a round that finished in time a round that ran over", () => {
    const judgement = judgeRound(
      {
        state: "completed",
        startedAt: "2026-12-04T23:37:34Z",
        deadlineAt: "2026-12-05T02:37:34Z",
        lastEventAt: "2026-12-04T23:53:45Z",
        alive: false,
      },
      { now: AT("2026-12-05T09:00:00Z") },
    );

    expect(judgement.overDeadline).toBe(false);
    expect(judgement.overtimeMs).toBe(0);
  });

  it("calls a round that finished after its deadline a round that ran over", () => {
    const judgement = judgeRound(
      {
        state: "completed",
        startedAt: "2026-12-04T23:37:34Z",
        deadlineAt: "2026-12-05T00:00:00Z",
        lastEventAt: "2026-12-05T00:20:00Z",
        alive: false,
      },
      { now: AT("2026-12-05T09:00:00Z") },
    );

    expect(judgement.overDeadline).toBe(true);
    expect(judgement.overtimeMs).toBe(20 * 60 * 1000);
  });

  it("stops the clock of a paused round at its last record too", () => {
    const judgement = judgeRound(
      {
        state: "paused",
        startedAt: "2026-12-03T00:00:00Z",
        deadlineAt: "2026-12-03T03:00:00Z",
        lastEventAt: "2026-12-03T02:00:00Z",
        alive: false,
      },
      { now: AT("2026-12-04T09:00:00Z") },
    );

    expect(judgement.status).toBe("paused");
    expect(judgement.elapsedMs).toBe(2 * 60 * 60 * 1000);
  });

  it("counts a running round to now, and says so", () => {
    const judgement = judgeRound(
      {
        state: "active",
        startedAt: "2026-12-04T09:00:00Z",
        deadlineAt: "2026-12-04T12:00:00Z",
        lastEventAt: "2026-12-04T09:55:00Z",
        alive: true,
      },
      { now: AT("2026-12-04T10:00:00Z") },
    );

    expect(judgement.status).toBe("active");
    expect(judgement.elapsedMs).toBe(60 * 60 * 1000);
    expect(judgement.overDeadline).toBe(false);
  });

  it("calls a round that says it runs but has stopped talking suspected stuck", () => {
    const judgement = judgeRound(
      {
        state: "active",
        startedAt: "2026-12-04T01:02:00Z",
        deadlineAt: "2026-12-04T04:05:48Z",
        lastEventAt: "2026-12-04T03:42:14Z",
        alive: false,
      },
      { now: AT("2026-12-04T09:12:00Z") },
    );

    expect(judgement.status).toBe("stuck");
    expect(judgement.label).toBe("疑似卡住");
    expect(judgement.terminal).toBe(false);
    // The clock stops where the evidence stops: the last record of the
    // round, not now.
    expect(judgement.elapsedMs).toBe(AT("2026-12-04T03:42:14Z") - AT("2026-12-04T01:02:00Z"));
    expect(judgement.overDeadline).toBe(true);
    expect(judgement.reasons.length).toBeGreaterThan(0);
  });

  it("calls a round that has passed its deadline suspected stuck, even when its process is there", () => {
    const judgement = judgeRound(
      {
        state: "active",
        startedAt: "2026-12-04T01:02:00Z",
        deadlineAt: "2026-12-04T04:05:48Z",
        lastEventAt: "2026-12-04T03:42:14Z",
        alive: true,
      },
      { now: AT("2026-12-04T09:12:00Z") },
    );

    expect(judgement.status).toBe("stuck");
    expect(judgement.reasons).toContain("期限已过");
  });

  it("calls a round that has written nothing for a long time suspected stuck", () => {
    const judgement = judgeRound(
      {
        state: "active",
        startedAt: "2026-12-04T01:02:00Z",
        deadlineAt: "2026-12-04T12:00:00Z",
        lastEventAt: "2026-12-04T02:00:00Z",
        alive: true,
      },
      { now: AT("2026-12-04T02:00:00Z") + DEFAULT_STALE_AFTER_MS + 60_000 },
    );

    expect(judgement.status).toBe("stuck");
    expect(judgement.reasons.some((reason) => reason.includes("分钟没有新记录"))).toBe(true);
  });

  it("says why a round is stuck, in one sentence", () => {
    const judgement = judgeRound(
      {
        state: "active",
        startedAt: "2026-12-04T01:02:00Z",
        deadlineAt: "2026-12-04T04:05:48Z",
        lastEventAt: "2026-12-04T03:42:14Z",
        alive: false,
      },
      { now: AT("2026-12-04T09:12:00Z") },
    );

    const sentence = judgeSentence(judgement);
    expect(sentence).toContain("疑似卡住");
    expect(sentence).toContain("期限已过");
    expect(judgeSentence(judgement)).not.toContain("undefined");
  });

  it("goes down into the projects directory when the root points one level too high", () => {
    expect(pickDataRoot("F:/maef-runtime", true)).toEqual({
      root: "F:/maef-runtime/projects",
      adjusted: true,
    });
    expect(pickDataRoot("F:/maef-runtime/projects", false)).toEqual({
      root: "F:/maef-runtime/projects",
      adjusted: false,
    });
    expect(pickDataRoot("F:/maef-runtime/", true).root).toBe("F:/maef-runtime/projects");
  });
});

/**
 * The round that ended, and the ledger that did not know it.
 *
 * The real round `maef-20261206-1` of the 6th of December 2026 ended
 * with its process lost: the round wrote a terminal row of its own
 * (`lost`, resumable, `continue_the_same_round`), while the ledger of
 * the run kept the state `active` until the end. The panel read only
 * the ledger, so it counted the round as running, found no process and
 * no new record, and told the owner the round was **suspected stuck** —
 * a round that had ended two hours before and could go on.
 *
 * These cases hold the terminal row above the ledger, and keep a row
 * that belongs to an earlier attempt of the round from speaking about
 * the round now.
 */
describe("a round that wrote a terminal row of its own", () => {
  const LOST_ROW = {
    state: "lost",
    endedAt: "2026-12-06T03:39:55Z",
    resumable: true,
    reason: "MAEFRUN-WKL-001",
    detail: "the run of the round was still active when the round ended",
  };

  it("is over, whatever the ledger says", () => {
    const judgement = judgeRound(
      {
        state: "active",
        terminalRow: LOST_ROW,
        startedAt: "2026-12-06T03:09:54Z",
        deadlineAt: "2026-12-06T06:09:54Z",
        lastEventAt: "2026-12-06T03:39:49Z",
        alive: false,
      },
      { now: AT("2026-12-06T12:00:00Z") },
    );

    expect(judgement.status).toBe("lost");
    expect(judgement.label).toBe("已中断（可续）");
    expect(judgement.terminal).toBe(true);
    expect(judgement.state).toBe("lost");
    // The ledger still says the round runs; the row says it ended.
    expect(judgement.ledgerState).toBe("active");
    expect(judgement.resumable).toBe(true);
    expect(judgement.terminalReason).toBe("MAEFRUN-WKL-001");
    expect(judgement.reasons).toEqual([]);
    // The clock stops at the moment the round wrote its row.
    expect(judgement.elapsedMs).toBe(AT("2026-12-06T03:39:55Z") - AT("2026-12-06T03:09:54Z"));
  });

  it("says in one sentence that the round ended and that it may go on", () => {
    const judgement = judgeRound(
      {
        state: "active",
        terminalRow: LOST_ROW,
        startedAt: "2026-12-06T03:09:54Z",
        deadlineAt: "2026-12-06T06:09:54Z",
        lastEventAt: "2026-12-06T03:39:49Z",
        alive: false,
      },
      { now: AT("2026-12-06T12:00:00Z") },
    );

    const sentence = judgeSentence(judgement);
    expect(sentence).not.toContain("疑似卡住");
    expect(sentence).toContain("进程丢了");
    expect(sentence).toContain("它可以接着跑。");
  });

  it("says that a round that may not go on may not go on", () => {
    const judgement = judgeRound(
      {
        state: "active",
        terminalRow: { ...LOST_ROW, resumable: false },
        startedAt: "2026-12-06T03:09:54Z",
        deadlineAt: "2026-12-06T06:09:54Z",
        lastEventAt: "2026-12-06T03:39:49Z",
        alive: false,
      },
      { now: AT("2026-12-06T12:00:00Z") },
    );

    expect(judgeSentence(judgement)).toContain("它不能接着跑。");
  });

  it("does not let a row of an earlier attempt speak about the round now", () => {
    // The row is older than the last record of the round: the round was
    // resumed and went on after that row.
    const judgement = judgeRound(
      {
        state: "active",
        terminalRow: { ...LOST_ROW, endedAt: "2026-12-06T02:00:00Z" },
        startedAt: "2026-12-06T03:09:54Z",
        deadlineAt: "2026-12-06T06:09:54Z",
        lastEventAt: "2026-12-06T03:39:49Z",
        alive: false,
      },
      { now: AT("2026-12-06T12:00:00Z") },
    );

    expect(judgement.terminal).toBe(false);
    expect(judgement.terminalState).toBeNull();
    expect(judgement.status).toBe("stuck");
  });

  it("keeps reading the ledger when the round wrote no row", () => {
    const judgement = judgeRound(
      {
        state: "completed",
        startedAt: "2026-12-06T03:09:54Z",
        deadlineAt: "2026-12-06T06:09:54Z",
        lastEventAt: "2026-12-06T03:39:49Z",
        alive: false,
      },
      { now: AT("2026-12-06T12:00:00Z") },
    );

    expect(judgement.status).toBe("completed");
    expect(judgement.terminal).toBe(true);
    expect(judgement.terminalState).toBeNull();
  });
});
