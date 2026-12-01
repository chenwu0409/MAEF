import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import type {
  PortExecutionState,
  PortMessage,
  PortPage,
  PortReadOptions,
  PortSendRequest,
  PortSendResult,
  WorkLoopPort,
} from "../src/port";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The patience of the host is not a step of the run.
 *
 * A role that is at work needs time. The host that waits for such a role
 * has to wait as long as the deadline of the run allows, and the wait must
 * not spend the budget of the steps of the run: a role that needs minutes
 * may not be cut off because the host counted its own reads as steps of the
 * run.
 *
 * The stand-in of the roles is not a model. These tests prove what the host
 * waits for, what it stops at and what it writes; they prove nothing about
 * what a model can do.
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

/**
 * A port whose Builder is at work for a number of reads.
 *
 * The state of the other sessions is the state of the stand-in itself. The
 * Builder is at work until the reads run out; after that it is idle and
 * its answer may be collected.
 */
class BusyBuilderPort implements WorkLoopPort {
  /** The number of reads of the state of the Builder. */
  reads = 0;

  constructor(
    private readonly inner: FakeWorkLoopPort,
    private readonly busyReads: number,
  ) {}

  send(request: PortSendRequest): Promise<PortSendResult> {
    return this.inner.send(request);
  }

  findInput(sessionId: string, messageKey: string, signal?: AbortSignal): Promise<PortMessage | null> {
    return this.inner.findInput(sessionId, messageKey, signal);
  }

  readMessages(sessionId: string, options: PortReadOptions): Promise<PortPage> {
    return this.inner.readMessages(sessionId, options);
  }

  async executionState(sessionId: string, signal?: AbortSignal): Promise<PortExecutionState> {
    if (sessionId === "synthetic-session-builder") {
      this.reads += 1;
      if (this.reads <= this.busyReads) return { state: "running" };
      return { state: "idle" };
    }
    return this.inner.executionState(sessionId, signal);
  }
}

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-advance-wait-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

function makeInput(
  projectDir: string,
  policy: Partial<typeof POLICY> = {},
): WorkLoopStartInput {
  return {
    taskRef: "task_wait",
    projectRef: "project_wait",
    projectDir,
    coreStoreId: "store_wait",
    coreEpoch: "epoch_core_wait",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: { ...POLICY, ...policy },
  };
}

function openService(
  name: string,
  port: WorkLoopPort,
  options: { readonly clock?: () => number } = {},
): WorkLoopService {
  return WorkLoopService.open({
    runDir: join(workspace, name),
    port,
    epoch: "epoch_wait",
    ownerId: "owner_wait",
    ...(options.clock ? { clock: options.clock } : {}),
  });
}

describe("the patience of the host", () => {
  it("waits for a role that is at work for longer than the budget of the steps", async () => {
    // The budget of the steps of the run is twelve steps. The Builder is at
    // work for more reads than that budget allows: a host that counted its
    // own reads as steps of the run would give up before the answer of the
    // Builder arrives.
    const projectDir = join(workspace, "project");
    writeFixtureProject(projectDir, { taskRef: "task_wait" });
    const inner = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const port = new BusyBuilderPort(inner, 40);
    const service = openService("run-long-wait", port);
    try {
      const started = service.start(makeInput(projectDir));
      const status = await service.advance(started.run.runId, {
        maxSteps: 12,
        waitForRoles: true,
        pollIntervalMs: 1,
      });
      expect(port.reads).toBeGreaterThan(12);
      expect(status.reports.map((report) => report.role)).toContain("builder");
      expect(status.run.state).toBe("completed");
    } finally {
      service.close();
    }
  });

  it("stops the run at the budget of the steps", async () => {
    // The budget of the steps still bounds the steps of the run: one step
    // sends the contract and the run waits for the answer of the
    // Orchestrator.
    const projectDir = join(workspace, "project");
    writeFixtureProject(projectDir, { taskRef: "task_wait" });
    const inner = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService("run-one-step", inner);
    try {
      const started = service.start(makeInput(projectDir));
      const status = await service.advance(started.run.runId, {
        maxSteps: 1,
        waitForRoles: true,
        pollIntervalMs: 1,
      });
      expect(status.run.state).toBe("active");
      expect(status.dispatches[0]?.status).toBe("sent");
      expect(status.reports).toHaveLength(0);
    } finally {
      service.close();
    }
  });

  it("stops the wait at the deadline of the run", async () => {
    // The wait is bounded by the deadline of the run and not by the number
    // of the reads of the host: a clock that runs fast reaches the deadline
    // while the role is still at work.
    const projectDir = join(workspace, "project");
    writeFixtureProject(projectDir, { taskRef: "task_wait" });
    const inner = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const port = new BusyBuilderPort(inner, 10_000);
    let now = Date.now();
    const clock = () => {
      now += 10_000;
      return now;
    };
    const service = openService("run-deadline", port, { clock });
    try {
      const started = service.start(
        makeInput(projectDir, { requestTimeoutMs: 600_000 }),
      );
      const status = await service.advance(started.run.runId, {
        waitForRoles: true,
        pollIntervalMs: 1,
      });
      expect(status.run.state).toBe("paused");
      expect(status.pauses.some((pause) => pause.reason === "wall_clock_exhausted")).toBe(true);
      expect(status.reports).toHaveLength(0);
    } finally {
      service.close();
    }
  });
});
