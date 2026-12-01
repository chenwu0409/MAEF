import { describe, expect, it } from "vitest";
import {
  mergeRuntimes,
  materialize,
  roleRuntime,
  splitRuntime,
} from "../../tools/maef-web/runtime-duration.mjs";

/**
 * The runtime of the roles, as the live panel counts it.
 *
 * The rule is the one the owner read on the page: one run of a role is
 * one dispatch — from the moment the host sends the task out to the
 * moment the host records the end of it — and the total of a role is the
 * sum of its runs over every round.
 *
 * Before this counting lived in the file of the panel, which sat on the
 * desktop of the owner: the rules of the repository, its checks and its
 * tests did not reach it. The counting is now a module of the
 * repository, and these are the cases that hold it in place.
 */

type Dispatch = { dispatch_id: string; target_role: string; created_at: string };
type Event = { kind: string; detail: string; created_at: string };

function ledgerOf(dispatches: Dispatch[], events: Event[], lastEventAt: string | null = null) {
  return { dispatches, events, lastEventAt };
}

function event(kind: string, dispatchId: string, at: string, status?: string): Event {
  return {
    kind,
    detail: JSON.stringify(status === undefined ? { dispatch_id: dispatchId } : { dispatch_id: dispatchId, status }),
    created_at: at,
  };
}

describe("the runtime of a role, as the panel counts it", () => {
  it("counts one dispatch as one run, from the moment it was sent to the moment it ended", () => {
    const ledger = ledgerOf(
      [{ dispatch_id: "d1", target_role: "builder", created_at: "2026-11-26T10:00:00Z" }],
      [
        event("dispatch.sent", "d1", "2026-11-26T10:00:00Z"),
        event("dispatch.updated", "d1", "2026-11-26T10:03:30Z", "completed"),
      ],
      "2026-11-26T10:03:30Z",
    );

    const runtime = splitRuntime(ledger);
    const here = materialize(runtime, Date.parse("2026-11-26T12:00:00Z"));

    expect(here.perRole.get("builder")).toEqual({ ms: 210_000, count: 1, open: 0 });
    expect(here.open).toBe(0);
  });

  it("counts a dispatch that is still running up to now", () => {
    const ledger = ledgerOf(
      [{ dispatch_id: "d1", target_role: "guardian", created_at: "2026-11-26T10:00:00Z" }],
      [event("dispatch.sent", "d1", "2026-11-26T10:00:00Z")],
      "2026-11-26T11:00:00Z",
    );

    const here = materialize(splitRuntime(ledger), Date.parse("2026-11-26T10:05:00Z"));

    expect(here.perRole.get("guardian")).toEqual({ ms: 300_000, count: 1, open: 1 });
    expect(here.open).toBe(1);
  });

  it("counts a round that stopped long ago up to its own last record, not up to today", () => {
    const ledger = ledgerOf(
      [{ dispatch_id: "d1", target_role: "builder", created_at: "2026-11-18T10:00:00Z" }],
      [event("dispatch.sent", "d1", "2026-11-18T10:00:00Z")],
      "2026-11-18T12:00:00Z",
    );

    const here = materialize(splitRuntime(ledger), Date.parse("2026-11-26T12:00:00Z"));

    // Two hours, not eight days.
    expect(here.perRole.get("builder")?.ms).toBe(2 * 60 * 60 * 1000);
  });

  it("counts a dispatch that was never sent from the moment it was prepared", () => {
    const ledger = ledgerOf(
      [{ dispatch_id: "d1", target_role: "orchestrator", created_at: "2026-11-26T10:00:00Z" }],
      [],
      null,
    );

    const runtime = splitRuntime(ledger);
    const here = materialize(runtime, Date.parse("2026-11-26T10:00:30Z"));

    expect(here.perRole.get("orchestrator")?.ms).toBe(30_000);
    expect(here.open).toBe(1);
  });

  it("keeps the first moment of the send and the last moment of the end", () => {
    const ledger = ledgerOf(
      [{ dispatch_id: "d1", target_role: "builder", created_at: "2026-11-26T10:00:00Z" }],
      [
        event("dispatch.sent", "d1", "2026-11-26T10:00:00Z"),
        event("dispatch.sent", "d1", "2026-11-26T10:00:30Z"),
        event("dispatch.updated", "d1", "2026-11-26T10:01:00Z", "completed"),
        event("dispatch.updated", "d1", "2026-11-26T10:02:00Z", "completed"),
      ],
      "2026-11-26T10:02:00Z",
    );

    const here = materialize(splitRuntime(ledger), Date.parse("2026-11-26T11:00:00Z"));

    expect(here.perRole.get("builder")?.ms).toBe(120_000);
    expect(here.perRole.get("builder")?.count).toBe(1);
  });

  it("leaves a round whose ledger cannot be read out of the total and says how many", () => {
    const readable = materialize(
      splitRuntime(
        ledgerOf(
          [{ dispatch_id: "d1", target_role: "builder", created_at: "2026-11-26T10:00:00Z" }],
          [
            event("dispatch.sent", "d1", "2026-11-26T10:00:00Z"),
            event("dispatch.updated", "d1", "2026-11-26T10:01:00Z", "completed"),
          ],
          "2026-11-26T10:01:00Z",
        ),
      ),
      Date.parse("2026-11-26T12:00:00Z"),
    );

    const merged = mergeRuntimes([
      { name: "run-69", runtime: readable },
      { name: "run-70", runtime: null },
    ]);

    expect(merged.counted).toBe(1);
    expect(merged.unreadable).toBe(1);
    expect(merged.perRole.get("builder")?.ms).toBe(60_000);
  });

  it("adds this round to the rounds before it, and keeps the two apart", () => {
    const here = {
      perRole: new Map([["builder", { ms: 120_000, count: 2, open: 1 }]]),
      open: 1,
    };
    const before = {
      perRole: new Map([["builder", { ms: 600_000, count: 5, open: 0 }]]),
      open: 0,
    };

    const role = roleRuntime(here, before, "builder");

    expect(role.roundMs).toBe(120_000);
    expect(role.totalMs).toBe(720_000);
    expect(role.roundCount).toBe(2);
    expect(role.totalCount).toBe(7);
    expect(role.open).toBe(1);
  });

  it("answers zero for a role that never ran", () => {
    const empty = { perRole: new Map(), open: 0 };
    const role = roleRuntime(empty, empty, "guardian");

    expect(role).toEqual({
      roundMs: 0,
      totalMs: 0,
      roundCount: 0,
      totalCount: 0,
      open: 0,
    });
  });
});
