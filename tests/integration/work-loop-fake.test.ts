import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FakeWorkLoopPort,
  SchemaRegistry,
  WorkLoopService,
  directPassScript,
  oneReworkScript,
  resolveSchemaDir,
  roleMapOf,
  runFakeDemo,
  validateAgainstSchema,
  writeFixtureProject,
  type RoleBinding,
  type WorkLoopStartInput,
} from "@maef/orchestrator";

/**
 * The synthetic work loop, end to end.
 *
 * One task is started once. The run goes through the Orchestrator, the
 * Builder, the Orchestrator, the Guardian and the Orchestrator, and it
 * ends with a summary. Every answer comes from a script of the stand-in:
 * this proves the behaviour of the host and nothing about the ability of a
 * model.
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
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-integration-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-integration-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_integration" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function makeInput(): WorkLoopStartInput {
  return {
    taskRef: "task_integration",
    projectRef: "project_integration",
    projectDir,
    coreStoreId: "store_integration",
    coreEpoch: "epoch_core_integration",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
  };
}

describe("the synthetic work loop", () => {
  it("shows the task, the run, every dispatch and the budget", async () => {
    const result = await runFakeDemo({ script: directPassScript });
    const text = result.lines.join("\n");

    expect(result.script).toBe("direct_pass");
    expect(result.faultInjection).toBe(false);
    expect(text).toContain("task: task_demo");
    expect(text).toContain("run: ");
    expect(text).toContain("budget: 12 dispatches total");
    expect(text).toContain("dispatch 1: contract -> orchestrator");
    expect(text).toContain("dispatch 2: orchestrator -> builder");
    expect(text).toContain("dispatch 3: builder -> orchestrator");
    expect(text).toContain("dispatch 4: orchestrator -> guardian");
    expect(text).toContain("dispatch 5: guardian -> orchestrator");
    expect(text).toContain("run state: completed");
    expect(text).toContain("budget used: 5 of 12");
  });

  it("shows the defect of the rework script as a fault of the script", async () => {
    const result = await runFakeDemo({ script: oneReworkScript });
    const text = result.lines.join("\n");

    expect(result.faultInjection).toBe(true);
    expect(text).toContain("dispatch 9: guardian -> orchestrator");
    expect(text).toContain("run state: completed");
    expect(text).toContain("budget used: 9 of 12");
    expect(text).toContain("report ");
    expect(text).toContain("defect_found");
  });

  it("writes a run that satisfies the contract of the repository", async () => {
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_integration",
      ownerId: "owner_integration",
    });
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");

      // The export is checked against the contract by the host itself; the
      // test checks it a second time, against the same authority.
      const document = service.exportRun(started.run.runId);
      const registry = new SchemaRegistry(resolveSchemaDir());
      const schema = registry.load("work-loop-run");
      const violations = validateAgainstSchema(document, schema, {
        registry,
        root: schema,
      });
      expect(violations).toEqual([]);

      expect(document["run_id"]).toBe(status.run.runId);
      expect(document["state"]).toBe("completed");
      expect(document["budget"]).toEqual({ total: 12, reserved: 0, consumed: 5 });
      expect(document["policy"]).toEqual({
        files: POLICY.files,
        commands: POLICY.commands,
        network: POLICY.network,
        wall_clock_ms: POLICY.wallClockMs,
        request_timeout_ms: POLICY.requestTimeoutMs,
      });
      expect(document["started_at"]).toBeTruthy();
      expect(document["deadline_at"]).toBeTruthy();

      const dispatches = document["dispatches"] as Record<string, unknown>[];
      expect(dispatches).toHaveLength(5);
      expect(dispatches.map((dispatch) => dispatch["target_role"])).toEqual([
        "orchestrator",
        "builder",
        "orchestrator",
        "guardian",
        "orchestrator",
      ]);
      // Every dispatch of a role names the key it was sent with.
      for (const dispatch of dispatches) {
        expect(String(dispatch["message_key"])).toMatch(/^[A-Za-z]/);
      }
      // Every assignment of a role comes from a decision of the Orchestrator.
      const assignments = dispatches.filter((dispatch) => dispatch["target_role"] !== "orchestrator");
      expect(assignments.every((dispatch) => dispatch["source"] === "orchestrator")).toBe(true);

      const intents = document["intents"] as Record<string, unknown>[];
      expect(intents).toHaveLength(3);
      expect(intents.map((intent) => intent["decision"])).toEqual([
        "dispatch",
        "dispatch",
        "summarize",
      ]);

      const reports = document["reports"] as Record<string, unknown>[];
      expect(reports).toHaveLength(2);
      expect(reports.map((report) => report["role"])).toEqual(["builder", "guardian"]);
    } finally {
      service.close();
    }
  });

  it("never writes outside the directory the host gave it", async () => {
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_integration",
      ownerId: "owner_integration",
    });
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);
      // Ledger/locks and indexed task/contract bodies all live in the run directory.
      const { readdirSync } = await import("node:fs");
      const entries = readdirSync(workspace);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.startsWith("work-loop") || ["contracts", "tasks"].includes(entry)).toBe(true);
      }
    } finally {
      service.close();
    }
  });
});
