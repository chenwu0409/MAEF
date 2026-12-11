import { describe, expect, it } from "vitest";
import { materialize, roleRuntime, splitRuntime } from "../../tools/maef-web/runtime-duration.mjs";

/**
 * The runtime of the roles, as the live panel counts it.
 *
 * The rule is the one the owner read on the page: one run of a role is
 * one dispatch — from the moment the host sends the task out to the
 * moment the host records the end of it — and the figure under a round
 * is the figure of that round. The owner ruled on 2026-12-04 that the
 * total of a role is the total of the round that is selected: the
 * rounds before it are not added to it, and a role that was never
 * dispatched in this round has nothing in progress here.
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

  it("counts a round that is still running up to now, not up to its last record", () => {
    const ledger = ledgerOf(
      [{ dispatch_id: "d1", target_role: "guardian", created_at: "2026-11-26T10:00:00Z" }],
      [event("dispatch.sent", "d1", "2026-11-26T10:00:00Z")],
      "2026-11-26T11:00:00Z",
    );

    // A round whose process is still there is counted with `bound: null`:
    // the clock of the round runs with the work.
    const here = materialize(
      splitRuntime(ledger, { bound: null }),
      Date.parse("2026-11-26T11:30:00Z"),
    );

    expect(here.perRole.get("guardian")?.ms).toBe(90 * 60 * 1000);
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

  it("gives a role the runtime of this round, and keeps the rounds before it out of it", () => {
    const here = {
      perRole: new Map([["builder", { ms: 120_000, count: 2, open: 1 }]]),
      open: 1,
    };

    const role = roleRuntime(here, "builder");

    expect(role.ms).toBe(120_000);
    expect(role.count).toBe(2);
    expect(role.open).toBe(1);
  });

  it("answers zero for a role that never ran in this round", () => {
    const empty = { perRole: new Map(), open: 0 };
    const role = roleRuntime(empty, "guardian");

    expect(role).toEqual({ ms: 0, count: 0, open: 0 });
  });
});
