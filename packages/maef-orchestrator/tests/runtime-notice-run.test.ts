import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf, type FakePortOptions } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The notice of the runtime inside a real run of the host.
 *
 * The test drives the whole host with the synthetic stand-in and lets the
 * runtime write a notice into every session, the way the native runtime
 * writes it when a background command of the role has ended. The run has
 * to close: the notice is a record of the runtime, not an input of
 * somebody else.
 *
 * The two counter-examples are in the same file: an input of a human and a
 * synthetic input that is not a notice are both still refused.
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
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-notice-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-notice-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_notice" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function makePort(options: Partial<FakePortOptions> = {}): FakeWorkLoopPort {
  return new FakeWorkLoopPort({
    roleBySession: roleMapOf(ROLES),
    script: directPassScript,
    ...options,
  });
}

function makeInput(overrides: Partial<WorkLoopStartInput> = {}): WorkLoopStartInput {
  return {
    taskRef: "task_notice",
    projectRef: "project_notice",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
    ...overrides,
  };
}

function openService(port: FakeWorkLoopPort): WorkLoopService {
  return WorkLoopService.open({
    runDir: workspace,
    port,
    epoch: "epoch_one",
    ownerId: "owner_one",
  });
}

describe("a run in which the runtime writes a notice", () => {
  it("closes the run when every session receives the notice of a background command", async () => {
    const port = makePort({
      injectAfterInput: ({ sessionId, role }) => ({
        id: `syn-msg-notice-${sessionId}`,
        role,
        sessionId,
        kind: "notice",
        text: '<shell id="sh_1" state="completed" command="cmd /c verify-all.cmd">',
        finish: null,
        complete: true,
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("completed");
      expect(status.pauses).toHaveLength(0);
      expect(status.blockedReason).toBeNull();
      expect(status.reports.map((report) => report.role)).toEqual(["builder", "guardian"]);
    } finally {
      service.close();
    }
  });

  it("still refuses an input of a human that reaches the session", async () => {
    const port = makePort({
      injectAfterInput: ({ sessionId, role }) => ({
        id: `syn-msg-foreign-${sessionId}`,
        role,
        sessionId,
        kind: "user",
        text: "an input of somebody else",
        finish: null,
        complete: true,
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("foreign_input");
      expect(status.reports).toHaveLength(0);
    } finally {
      service.close();
    }
  });

  it("still refuses a synthetic input that is not the notice of a command", async () => {
    const port = makePort({
      injectAfterInput: ({ sessionId, role }) => ({
        id: `syn-msg-synthetic-${sessionId}`,
        role,
        sessionId,
        kind: "synthetic",
        text: "an input that the runtime wrote for somebody else",
        finish: null,
        complete: true,
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("foreign_input");
      expect(status.reports).toHaveLength(0);
    } finally {
      service.close();
    }
  });
});
