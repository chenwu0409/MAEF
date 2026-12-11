import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf, type FakePortOptions } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import type { PortPage, PortReadOptions } from "../src/port";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The report of a role that the host could not read back.
 *
 * The real round `run-70r3` of the 27th of November 2026 showed what
 * happens when the host reads a session once and gives up: the reviewer
 * had done its work — its probes and its targeted tests were green — and
 * the report was never written down, because the instance answered the
 * read with an error. The dispatch stayed "not converged", the report was
 * nowhere, and the count of the reviews that passed stayed at zero.
 *
 * Two things were wrong with that, and both of them are watched here:
 *
 * 1. **One failed read was the end of the world.** The instance is a
 *    process on the machine: a process that is busy, restarting or
 *    half-way through a restart answers with an error instead of an
 *    answer. The host reads again, and only a read that failed again and
 *    again is a fact about the round.
 * 2. **A report that was not submitted had no state of its own.** The run
 *    stayed **active** with an unknown dispatch: a reader could not tell
 *    whether the round was still running or whether it was over. Now the
 *    run pauses with a reason of its own and says what a human may do
 *    next.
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
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-report-delivered-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-report-delivered-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_report_delivered" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function makeInput(): WorkLoopStartInput {
  return {
    taskRef: "task_report_delivered",
    projectRef: "project_report_delivered",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
  };
}

function openService(port: FakeWorkLoopPort): WorkLoopService {
  return WorkLoopService.open({ runDir: workspace, port, epoch: "epoch_one", ownerId: "owner_one" });
}

/**
 * A port whose reads of the session fail a number of times.
 *
 * The failure is the one of the instance of the 27th of November 2026: the
 * request itself failed, and the answer of the session was never read.
 */
class FlakyReadPort extends FakeWorkLoopPort {
  /** How many reads fail before the port answers. */
  failures: number;
  /** How many reads the port was asked for. */
  reads = 0;

  constructor(options: FakePortOptions, failures: number) {
    super(options);
    this.failures = failures;
  }

  override async readMessages(sessionId: string, options: PortReadOptions): Promise<PortPage> {
    this.reads += 1;
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error("the native request failed: fetch failed");
    }
    return super.readMessages(sessionId, options);
  }
}

describe("a report of a role that the host could not read", () => {
  it("reads the session again when the first read failed", async () => {
    const port = new FlakyReadPort(
      { roleBySession: roleMapOf(ROLES), script: directPassScript },
      1,
    );
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The first read failed and the second one answered: the dispatch
      // converged and the run went on.
      expect(port.reads).toBeGreaterThan(1);
      expect(status.dispatches[0]?.status).toBe("completed");
      expect(status.pauses.map((pause) => pause.reason)).not.toContain("session_read_failed");
    } finally {
      service.close();
    }
  });

  it("leaves a run that waits with a reason when the session cannot be read", async () => {
    const port = new FlakyReadPort(
      { roleBySession: roleMapOf(ROLES), script: directPassScript },
      99,
    );
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The dispatch stays unknown: the host cannot tell whether the role
      // worked on it.
      expect(status.dispatches[0]?.status).toBe("unknown");

      // The run waits with a reason of its own: it is not "active" any
      // more, and a reader can tell that the round is over for now.
      expect(status.run.state).toBe("paused");
      const pause = status.pauses.find((entry) => entry.reason === "session_read_failed");
      expect(pause).toBeDefined();
      expect(pause?.knownState).toContain("unknown");

      // The pause says what happened and what a human may do next.
      expect(pause?.evidence.join(" ")).toContain("the report of the role was not submitted");
      expect(pause?.nextSteps.join(" ")).toContain("the dispatch stays unknown");
      expect(pause?.nextSteps.join(" ")).toContain("a new dispatch of this role needs a new run");

      // The number of attempts is written down: three reads, and then the
      // host stopped.
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["attempts"]).toBe(3);
    } finally {
      service.close();
    }
  });
});
