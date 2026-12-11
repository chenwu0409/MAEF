import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WorkLoopError } from "../src/errors";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import { MAX_RUN_ENVELOPE_LENGTH } from "../src/protocol";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The volume ceiling of a run and the grant of a human.
 *
 * A run measures the messages it already sent and refuses to send one more
 * when the sum would be over the ceiling of the protocol. That ceiling is
 * the default and it stays the default: only an explicit, recorded grant of
 * a human gives one run more room, the way a grant gives a run more
 * dispatches or more time.
 *
 * These tests write their own project, their own run and their own team.
 */
const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "vg-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "vg-session-builder", synthetic: true },
  { role: "guardian", sessionId: "vg-session-guardian", synthetic: true },
];

const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

interface VolumeFixture {
  readonly service: WorkLoopService;
  readonly port: FakeWorkLoopPort;
  readonly input: WorkLoopStartInput;
  /** The clock of the host: a test moves it when it needs a deadline. */
  readonly clock: { value: number };
  close(): void;
}

function volumeFixture(options: { readonly maxRunEnvelopeLength?: number } = {}): VolumeFixture {
  const runDir = mkdtempSync(join(tmpdir(), "maef-volume-run-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-volume-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_volume" });
  const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: directPassScript });
  const clock = { value: Date.parse("2026-11-24T00:00:00.000Z") };
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_volume",
    ownerId: "owner_volume",
    clock: () => clock.value,
    ...(options.maxRunEnvelopeLength === undefined
      ? {}
      : { maxRunEnvelopeLength: options.maxRunEnvelopeLength }),
  });
  const input: WorkLoopStartInput = {
    taskRef: "task_volume",
    projectRef: "project_volume",
    projectDir,
    coreStoreId: "store_volume",
    coreEpoch: "epoch_core_volume",
    taskInput: "# 任务书\n\n交付约定俗成的最小可核验成果。",
    roles: ROLES,
    policy: POLICY,
  };
  return {
    service,
    port,
    input,
    clock,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

describe("the volume ceiling of a run and the grant of a human", () => {
  it("measures the first message of a run so that the ceiling of a test is a real one", async () => {
    // The ceiling of a test is not a number that is written in the test:
    // it is the size of the messages that the run really sends.
    const probe = volumeFixture();
    try {
      const started = probe.service.start(probe.input);
      await probe.service.advance(started.run.runId);
      expect(probe.port.sends.length).toBeGreaterThan(0);
      expect(probe.port.sends[0]?.text.length ?? 0).toBeGreaterThan(0);
    } finally {
      probe.close();
    }
  });

  it("stops the run when the messages of the run would not fit into the ceiling of the protocol", async () => {
    // The ceiling of the protocol is the default and it is fail-closed: the
    // run stops before it sends a message that would carry the total over
    // the ceiling, and it does not shorten the message.
    const probe = volumeFixture();
    let first = 0;
    try {
      const started = probe.service.start(probe.input);
      await probe.service.advance(started.run.runId);
      first = probe.port.sends[0]?.text.length ?? 0;
    } finally {
      probe.close();
    }
    const { service, input, port, close } = volumeFixture({ maxRunEnvelopeLength: first + 16 });
    let failure: unknown = null;
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
    } catch (error) {
      failure = error;
    } finally {
      close();
    }
    expect(failure).toBeInstanceOf(WorkLoopError);
    expect((failure as WorkLoopError).code).toBe("BUDGET_EXCEEDED");
    expect((failure as WorkLoopError).message).toContain("the messages of the run");
    expect(port.sends.length).toBeLessThanOrEqual(1);
  });

  it("gives a run the room that the grant of a human wrote into its policy", async () => {
    // The grant is the only way the ceiling of one run moves. The grant is
    // written into the ledger of the run and the room it gives is visible
    // in the policy of the run.
    const probe = volumeFixture();
    let first = 0;
    try {
      const started = probe.service.start(probe.input);
      await probe.service.advance(started.run.runId);
      first = probe.port.sends[0]?.text.length ?? 0;
    } finally {
      probe.close();
    }
    const { service, input, port, clock, close } = volumeFixture({ maxRunEnvelopeLength: first + 16 });
    try {
      const started = service.start(input);
      const runId = started.run.runId;
      let failure: unknown = null;
      try {
        await service.advance(runId);
      } catch (error) {
        failure = error;
      }
      expect((failure as WorkLoopError).code).toBe("BUDGET_EXCEEDED");

      // The run waits for a human: the wall clock of the run is over.
      clock.value += POLICY.wallClockMs + 1_000;
      await service.advance(runId);
      const paused = service.status(runId);
      expect(paused.run.state).toBe("paused");

      const grant = {
        schema_version: "0.1.0",
        id: "grant_volume_1",
        run_id: runId,
        approved_by: "the owner of the test",
        source: "the words of the owner in the test",
        note: "the run may hold the messages that are left",
        expires_at: new Date(clock.value + 60_000).toISOString(),
        expected_total: paused.run.budgetTotal,
        expected_deadline: paused.run.deadlineAt,
        additional_dispatches: 0,
        extend_ms: 60_000,
        additional_characters: 500_000,
      };
      const granted = service.grantBudget(runId, grant);
      expect(granted.reused).toBe(false);
      const after = service.status(runId);
      expect(after.run.policy.additionalEnvelopeCharacters).toBe(500_000);
      const event = after.events.find((entry) => entry.kind === "budget.granted");
      expect(event?.detail["new_characters"]).toBe(500_000);
      expect(event?.detail["money_authorized"]).toBe(false);

      // The grant gave the run more time as well: the clock is inside the
      // new deadline and the next message of the run goes out.
      clock.value = Date.parse(after.run.deadlineAt) - 1_000;
      service.resume(runId, { action: "continue", note: "the run goes on" });
      await service.advance(runId);
      expect(port.sends.length).toBeGreaterThan(1);
    } finally {
      close();
    }
  });

  it("refuses a grant that adds nothing to the run", async () => {
    const { service, input, close } = volumeFixture();
    try {
      const started = service.start(input);
      const runId = started.run.runId;
      const status = service.status(runId);
      let failure: unknown = null;
      try {
        service.grantBudget(runId, {
          schema_version: "0.1.0",
          id: "grant_volume_2",
          run_id: runId,
          approved_by: "the owner of the test",
          source: "the words of the owner in the test",
          note: "nothing is granted",
          expires_at: new Date(Date.now() + 60_000).toISOString(),
          expected_total: status.run.budgetTotal,
          expected_deadline: status.run.deadlineAt,
          additional_dispatches: 0,
          extend_ms: 0,
          additional_characters: 0,
        });
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(WorkLoopError);
      expect((failure as WorkLoopError).code).toBe("INVALID_INPUT");
    } finally {
      close();
    }
  });

  it("keeps the ceiling of the protocol for a run that nobody granted anything to", () => {
    // The default is the default: a run that nobody granted anything to
    // holds the ceiling of the protocol and not one character more.
    const { service, input, close } = volumeFixture();
    try {
      const started = service.start(input);
      expect(started.run.policy.additionalEnvelopeCharacters).toBeUndefined();
      expect(MAX_RUN_ENVELOPE_LENGTH).toBe(508_009);
    } finally {
      close();
    }
  });
});
