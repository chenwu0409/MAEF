import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf, type FakePortOptions } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript, pauseScript, type FakeScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * What happens when the host does not know what a role did.
 *
 * A send that fails, an answer that does not match the key and a session
 * that does not show the input all end as unknown. An unknown dispatch is
 * never sent again: the host reads, it does not write, and it waits for an
 * explicit decision of a human.
 */

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

let workspace: string;
let projectDir: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-recovery-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-recovery-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_recovery" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function makePort(script: FakeScript, options: Partial<FakePortOptions> = {}): FakeWorkLoopPort {
  return new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script, ...options });
}

function makeInput(): WorkLoopStartInput {
  return {
    taskRef: "task_recovery",
    projectRef: "project_recovery",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
  };
}

function openService(port: FakeWorkLoopPort, epoch: string, ownerId: string): WorkLoopService {
  return WorkLoopService.open({ runDir: workspace, port, epoch, ownerId });
}

describe("a send that fails", () => {
  it("ends as unknown and is not sent again", async () => {
    // The session refused the message before it was accepted. The host
    // cannot tell what happened, so the dispatch stays unknown.
    const port = makePort(directPassScript, { sendMode: "reject_before_accept" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      const dispatch = status.dispatches[0];
      expect(dispatch?.status).toBe("unknown");
      expect(port.sendCount).toBe(1);
      // The message was never accepted, so the session holds no input.
      expect(port.accepted).toHaveLength(0);

      // The reconciliation reads; it does not send.
      const reconciled = await service.reconcile(started.run.runId);
      expect(reconciled.outcome).toBe("still_unknown");
      expect(port.sendCount).toBe(1);
      expect(reconciled.status.dispatches[0]?.status).toBe("unknown");
    } finally {
      service.close();
    }
  });

  it("ends as unknown when the answer of the session was lost after the acceptance", async () => {
    // The message was accepted and the side effect happened; only the
    // answer was lost. The dispatch may not be sent again.
    const port = makePort(directPassScript, { sendMode: "accept_lost_ack" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.dispatches[0]?.status).toBe("unknown");
      expect(port.accepted).toHaveLength(1);
      expect(port.sideEffects).toBe(1);
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("send_failed");
    } finally {
      service.close();
    }
  });

  it("ends as unknown when the send runs into the deadline of the request", async () => {
    // The port ignores the abort signal of the host: the host gives up
    // after the deadline and never sends the message a second time.
    const port = makePort(directPassScript, { sendMode: "hang" });
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_one",
      ownerId: "owner_one",
    });
    try {
      const started = service.start({
        ...makeInput(),
        policy: { ...POLICY, requestTimeoutMs: 50 },
      });
      const status = await service.advance(started.run.runId);

      expect(status.dispatches[0]?.status).toBe("unknown");
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("send_timeout");
      expect(port.sendCount).toBe(1);
    } finally {
      service.close();
    }
  });

  it("ends as unknown when the answer does not match the key", async () => {
    const port = makePort(directPassScript, { sendMode: "wrong_ack" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.dispatches[0]?.status).toBe("unknown");
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("ack_mismatch");
    } finally {
      service.close();
    }
  });

  it("ends as unknown when the session does not show the input", async () => {
    const port = makePort(directPassScript, { hideInputs: true });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.dispatches[0]?.status).toBe("unknown");
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("input_not_found");
    } finally {
      service.close();
    }
  });
});

describe("a run that is taken over", () => {
  it("does not send a dispatch of the old owner again", async () => {
    const port = makePort(directPassScript);
    const first = openService(port, "epoch_one", "owner_one");
    const started = first.start(makeInput());
    // The first owner dies before it sent anything.
    first.close();
    expect(port.sendCount).toBe(0);

    const second = openService(port, "epoch_two", "owner_two");
    try {
      const reconciled = await second.reconcile(started.run.runId);
      expect(reconciled.outcome).toBe("still_unknown");
      expect(reconciled.status.dispatches[0]?.status).toBe("unknown");
      expect(port.sendCount).toBe(0);
      const event = reconciled.status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("owner_changed_before_send");
    } finally {
      second.close();
    }
  });

  it("does not reset the budget", async () => {
    const port = makePort(directPassScript);
    const first = openService(port, "epoch_one", "owner_one");
    const started = first.start(makeInput());
    await first.advance(started.run.runId);
    const before = first.status(started.run.runId).run;
    first.close();

    const second = openService(port, "epoch_two", "owner_two");
    try {
      const after = second.status(started.run.runId).run;
      expect(after.budgetTotal).toBe(before.budgetTotal);
      expect(after.budgetConsumed).toBe(before.budgetConsumed);
      expect(after.budgetReserved).toBe(before.budgetReserved);
    } finally {
      second.close();
    }
  });

  it("converges when the answer can still be tied to the dispatch", async () => {
    const port = makePort(directPassScript, { sendMode: "wrong_ack" });
    const first = openService(port, "epoch_one", "owner_one");
    const started = first.start(makeInput());
    await first.advance(started.run.runId);
    expect(first.status(started.run.runId).dispatches[0]?.status).toBe("unknown");
    const sendsBefore = port.sendCount;
    first.close();

    const second = openService(port, "epoch_two", "owner_two");
    try {
      const reconciled = await second.reconcile(started.run.runId);
      // The output of the Orchestrator is there and belongs to the input of
      // the dispatch: the run continues without a second send.
      expect(reconciled.outcome).toBe("converged");
      expect(port.sendCount).toBe(sendsBefore);
      expect(reconciled.status.dispatches[0]?.status).toBe("completed");
      expect(reconciled.status.dispatches[0]?.intentRef).not.toBeNull();
    } finally {
      second.close();
    }
  });
});

describe("the explicit resume of a human", () => {
  it("records that a human accepted the unknown effect and keeps the dispatch unknown", async () => {
    const port = makePort(directPassScript, { sendMode: "reject_before_accept" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      const unknown = service.status(started.run.runId).dispatches[0]!;

      const resumed = service.resume(started.run.runId, {
        dispatchId: unknown.dispatchId,
        action: "abandon",
        note: "the human looked at the session",
      });

      // The effect of the dispatch may still happen: the dispatch stays
      // unknown and the run pauses.
      expect(resumed.run.state).toBe("paused");
      expect(resumed.dispatches[0]?.status).toBe("unknown");
      expect(resumed.pauses.some((pause) => pause.reason === "unknown_effect_accepted")).toBe(
        true,
      );
      // The session of the dispatch stays bound to the run.
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
      // Nothing was sent again.
      expect(port.sendCount).toBe(1);
      expect(resumed.dispatches).toHaveLength(1);
    } finally {
      service.close();
    }
  });

  it("refuses to send the dispatch again with a new key", async () => {
    const port = makePort(directPassScript, { sendMode: "reject_before_accept" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      const unknown = service.status(started.run.runId).dispatches[0]!;

      expect(() =>
        service.resume(started.run.runId, {
          dispatchId: unknown.dispatchId,
          action: "retry",
          note: "the human wants it tried again",
        }),
      ).toThrowError(/never sent again with a new key/);

      const status = service.status(started.run.runId);
      // No new dispatch was prepared and nothing was sent.
      expect(status.dispatches).toHaveLength(1);
      expect(port.sendCount).toBe(1);
      const refused = status.events.find((event) => event.kind === "dispatch.retry_refused");
      expect(refused).toBeTruthy();
    } finally {
      service.close();
    }
  });

  it("refuses a resume of a run that is over", async () => {
    // The state of a finished run is final. The resume of a completed run
    // is refused before the dispatch is even looked at, and nothing is
    // written: a run that ended does not become a paused run again.
    const port = makePort(directPassScript);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");
      expect(() =>
        service.resume(started.run.runId, {
          dispatchId: status.dispatches[0]!.dispatchId,
          action: "abandon",
        }),
      ).toThrowError(/is completed and may not be continued/);
      // The run is still the run that ended: no pause was written.
      const after = service.status(started.run.runId);
      expect(after.run.state).toBe("completed");
      expect(after.pauses).toHaveLength(0);
    } finally {
      service.close();
    }
  });

  it("refuses a resume of a dispatch that is not unknown", async () => {
    const port = makePort(pauseScript);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      // The dispatch of the paused run ended: it does not need a resume.
      expect(() =>
        service.resume(started.run.runId, {
          dispatchId: status.dispatches[0]!.dispatchId,
          action: "abandon",
        }),
      ).toThrowError(/does not need a resume/);
    } finally {
      service.close();
    }
  });

  it("continues a paused run with a fresh dispatch and a new key", async () => {
    const port = makePort(pauseScript);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      expect(service.status(started.run.runId).run.state).toBe("paused");

      const resumed = service.resume(started.run.runId, {
        action: "continue",
        note: "a human read the session and continues the run",
      });
      const next = resumed.dispatches[resumed.dispatches.length - 1]!;
      expect(next.targetRole).toBe("orchestrator");
      expect(next.status).toBe("prepared");
      expect(resumed.run.state).toBe("active");
    } finally {
      service.close();
    }
  });

  it("refuses a continue without the note of the human", async () => {
    const port = makePort(pauseScript);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      expect(() =>
        service.resume(started.run.runId, { action: "continue", note: "  " }),
      ).toThrowError(/note of the human/);
    } finally {
      service.close();
    }
  });
});

/**
 * The release of an unknown dispatch.
 *
 * An unknown dispatch keeps its session bound to the run: the role may
 * still be working on it. A human may decide that the attempt is over.
 * Then the dispatch ends without an answer, the session of the role is
 * free again, and the run waits for the next decision of the human.
 */
describe("the release of an unknown dispatch", () => {
  it("ends the attempt, frees the session of the role and pauses the run", async () => {
    const port = makePort(directPassScript, { sendMode: "reject_before_accept" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      const unknown = service.status(started.run.runId).dispatches[0]!;
      expect(unknown.status).toBe("unknown");

      const released = service.resume(started.run.runId, {
        dispatchId: unknown.dispatchId,
        action: "release",
        note: "the human looked at the session and released it",
      });

      // The attempt is over: the dispatch is closed without an answer.
      expect(released.dispatches[0]?.status).toBe("failed");
      // The run waits for the next decision of the human.
      expect(released.run.state).toBe("paused");
      expect(released.pauses.some((pause) => pause.reason === "unknown_effect_released")).toBe(
        true,
      );
      // The decision of the human is in the ledger of the run.
      const event = released.events.find((entry) => entry.kind === "dispatch.released");
      expect(event).toBeTruthy();
      expect(event?.detail["dispatch_id"]).toBe(unknown.dispatchId);
      expect(event?.detail["note"]).toBe("the human looked at the session and released it");
      // The session of the role is free: no open dispatch holds it.
      expect(service.database.listOpenDispatches(started.run.runId)).toHaveLength(0);
      // Nothing was sent again.
      expect(port.sendCount).toBe(1);
    } finally {
      service.close();
    }
  });

  it("lets the session of the role take the next message of the run", async () => {
    const port = makePort(directPassScript, { sendMode: "reject_before_accept" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      const unknown = service.status(started.run.runId).dispatches[0]!;
      service.resume(started.run.runId, {
        dispatchId: unknown.dispatchId,
        action: "release",
        note: "the human looked at the session and released it",
      });

      // The session of the role may take the next message: the one open
      // dispatch per session is free again.
      service.database.commitResume({
        runId: started.run.runId,
        dispatch: {
          runId: started.run.runId,
          source: "orchestrator",
          targetRole: "orchestrator",
          targetSessionId: unknown.targetSessionId,
          messageKey: "msg_after_release",
          body: "the second attempt of the run",
          budgetCost: 1,
        },
      });
      const open = service.database.listOpenDispatches(started.run.runId);
      expect(open).toHaveLength(1);
      expect(open[0]?.targetSessionId).toBe(unknown.targetSessionId);
      expect(open[0]?.messageKey).toBe("msg_after_release");
    } finally {
      service.close();
    }
  });

  it("refuses the release of a dispatch that is not unknown", async () => {
    const port = makePort(pauseScript);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(() =>
        service.resume(started.run.runId, {
          dispatchId: status.dispatches[0]!.dispatchId,
          action: "release",
          note: "the human wants to release it",
        }),
      ).toThrowError(/does not need a release/);
      // Nothing was written: the dispatch kept its state.
      const after = service.status(started.run.runId);
      expect(after.dispatches[0]?.status).not.toBe("failed");
      expect(after.events.some((event) => event.kind === "dispatch.released")).toBe(false);
    } finally {
      service.close();
    }
  });

  it("refuses the release of a dispatch whose decision was consumed already", async () => {
    const port = makePort(directPassScript, { sendMode: "reject_before_accept" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      const unknown = service.status(started.run.runId).dispatches[0]!;
      service.resume(started.run.runId, {
        dispatchId: unknown.dispatchId,
        action: "release",
        note: "the human looked at the session and released it",
      });
      const before = service.status(started.run.runId);

      // The second submission of the same decision is refused: a decision
      // of a human is consumed once.
      expect(() =>
        service.resume(started.run.runId, {
          dispatchId: unknown.dispatchId,
          action: "release",
          note: "the human looks at the session and releases it again",
        }),
      ).toThrowError(/already consumed/);

      const after = service.status(started.run.runId);
      // The refusal is in the ledger of the run.
      const refusal = after.events.find((event) => event.kind === "dispatch.release_repeated");
      expect(refusal).toBeTruthy();
      expect(refusal?.detail["dispatch_id"]).toBe(unknown.dispatchId);
      // The decision was consumed once, and the counts of the run did not
      // move.
      expect(after.events.filter((event) => event.kind === "dispatch.released")).toHaveLength(1);
      expect(after.dispatches.length).toBe(before.dispatches.length);
      expect(after.reports.length).toBe(before.reports.length);
      expect(after.run.budgetConsumed).toBe(before.run.budgetConsumed);
      expect(after.run.budgetReserved).toBe(before.run.budgetReserved);
      expect(after.dispatches[0]?.status).toBe("failed");
    } finally {
      service.close();
    }
  });

  it("refuses a release without the note of the human", async () => {
    const port = makePort(directPassScript, { sendMode: "reject_before_accept" });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      const unknown = service.status(started.run.runId).dispatches[0]!;
      expect(() =>
        service.resume(started.run.runId, {
          dispatchId: unknown.dispatchId,
          action: "release",
          note: "   ",
        }),
      ).toThrowError(/note of the human/);
      const after = service.status(started.run.runId);
      expect(after.dispatches[0]?.status).toBe("unknown");
      expect(after.run.state).not.toBe("paused");
    } finally {
      service.close();
    }
  });

  it("refuses the release of a run that is over", async () => {
    const port = makePort(directPassScript);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");
      expect(() =>
        service.resume(started.run.runId, {
          dispatchId: status.dispatches[0]!.dispatchId,
          action: "release",
          note: "the human wants to release it",
        }),
      ).toThrowError(/is completed and may not be continued/);
      const after = service.status(started.run.runId);
      expect(after.run.state).toBe("completed");
      expect(after.pauses).toHaveLength(0);
    } finally {
      service.close();
    }
  });
});
