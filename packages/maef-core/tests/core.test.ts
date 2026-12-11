import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Core, CoreStore, deriveStatus, MaefError, type Role } from "@maef/core";
import { FakeAdapter } from "./fake-adapter.js";

let workspace: string;
let store: CoreStore;
let adapter: FakeAdapter;
let core: Core;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-core-test-"));
  store = new CoreStore(join(workspace, "core.db"));
  adapter = new FakeAdapter();
  core = new Core({ store, adapter, executionEpoch: "epoch_test" });
});

afterEach(() => {
  store.close();
  rmSync(workspace, { recursive: true, force: true });
});

function registerProject(root = workspace): string {
  return core.registerProject({ root }).projectId;
}

describe("project registration", () => {
  it("registers an absolute project root and is idempotent", () => {
    const first = core.registerProject({ root: workspace });
    const second = core.registerProject({ root: workspace });
    expect(second.projectId).toBe(first.projectId);
    expect(core.listProjects()).toHaveLength(1);
  });

  it("rejects a relative root", () => {
    expect(() => core.registerProject({ root: "relative/path" })).toThrowError(MaefError);
  });

  it("rejects a root outside the allowed area", () => {
    const restricted = new Core({
      store,
      adapter,
      executionEpoch: "epoch_restricted",
      allowedRoot: join(workspace, "allowed"),
    });
    expect(() => restricted.registerProject({ root: workspace })).toThrowError(/outside the allowed/);
  });

  it("rejects a nonexistent root", () => {
    expect(() => core.registerProject({ root: join(workspace, "missing") })).toThrowError(MaefError);
  });
});

describe("initialization", () => {
  it("simple mode creates exactly one ordinary agent session", async () => {
    const projectId = registerProject();
    const result = await core.initialize({ projectId, mode: "simple", clientRequestId: "r1" });
    expect(result.operation.status).toBe("succeeded");
    expect(result.operation.steps.map((step) => step.role)).toEqual(["ordinary_agent"]);
    expect(adapter.sideEffectCount).toBe(1);
    expect(Object.keys(result.binding!.bindings)).toEqual(["ordinary_agent"]);
  });

  it("team mode creates exactly three independent top-level sessions", async () => {
    const projectId = registerProject();
    const result = await core.initialize({ projectId, mode: "team", clientRequestId: "r1" });
    expect(result.operation.status).toBe("succeeded");
    const roles = result.operation.steps.map((step) => step.role);
    expect(roles).toEqual(["orchestrator", "builder", "guardian"]);
    expect(adapter.sideEffectCount).toBe(3);
    const sessionIds = Object.values(result.binding!.bindings).map((binding) => binding.sessionId);
    expect(new Set(sessionIds).size).toBe(3);
    for (const binding of Object.values(result.binding!.bindings)) {
      expect(binding.parentId).toBeNull();
    }
  });

  it("rejects an unknown mode", async () => {
    const projectId = registerProject();
    await expect(
      core.initialize({ projectId, mode: "swarm" as never, clientRequestId: "r1" }),
    ).rejects.toThrowError(/mode must be one of/);
    expect(adapter.sideEffectCount).toBe(0);
  });

  it("returns the existing operation for the same request key", async () => {
    const projectId = registerProject();
    const first = await core.initialize({ projectId, mode: "team", clientRequestId: "r1" });
    const second = await core.initialize({ projectId, mode: "team", clientRequestId: "r1" });
    expect(second.reused).toBe(true);
    expect(second.operation.operationId).toBe(first.operation.operationId);
    expect(adapter.sideEffectCount).toBe(3);
  });

  it("reports CONFLICT when the same key carries different content", async () => {
    const projectId = registerProject();
    await core.initialize({ projectId, mode: "simple", clientRequestId: "r1" });
    await expect(
      core.initialize({ projectId, mode: "team", clientRequestId: "r1" }),
    ).rejects.toThrowError(/reused with different content/);
    expect(adapter.sideEffectCount).toBe(1);
  });

  it("does not create a second instance for a different key in the same mode", async () => {
    const projectId = registerProject();
    const first = await core.initialize({ projectId, mode: "team", clientRequestId: "r1" });
    const second = await core.initialize({ projectId, mode: "team", clientRequestId: "r2" });
    expect(second.reused).toBe(true);
    expect(second.operation.operationId).toBe(first.operation.operationId);
    expect(adapter.sideEffectCount).toBe(3);
  });

  it("reports MODE_CONFLICT when another mode is requested", async () => {
    const projectId = registerProject();
    await core.initialize({ projectId, mode: "team", clientRequestId: "r1" });
    await expect(
      core.initialize({ projectId, mode: "simple", clientRequestId: "r2" }),
    ).rejects.toThrowError(/active instance in another mode/);
    expect(adapter.sideEffectCount).toBe(3);
  });

  it("keeps the project slot for an unknown operation", async () => {
    const projectId = registerProject();
    const losing = new FakeAdapter({ loseResponseAtCall: 1 });
    const failingCore = new Core({ store, adapter: losing, executionEpoch: "epoch_losing" });
    const result = await failingCore.initialize({
      projectId,
      mode: "simple",
      clientRequestId: "r1",
    });
    expect(result.operation.status).toBe("reconciliation_required");
    expect(losing.sideEffectCount).toBe(1);

    await expect(
      core.initialize({ projectId, mode: "team", clientRequestId: "r2" }),
    ).rejects.toThrowError(/active instance in another mode/);
  });
});

describe("unknown creation outcome", () => {
  it("marks the step unknown and does not resend the native call", async () => {
    const losing = new FakeAdapter({ loseResponseAtCall: 2 });
    const losingCore = new Core({ store, adapter: losing, executionEpoch: "epoch_losing" });
    const projectId = registerProject();
    const result = await losingCore.initialize({
      projectId,
      mode: "team",
      clientRequestId: "r1",
    });
    expect(result.operation.status).toBe("reconciliation_required");
    // One session really exists in the fake runtime; the third was never sent.
    expect(losing.sideEffectCount).toBe(2);
    const builder = result.operation.steps.find((step) => step.role === "builder");
    expect(builder?.status).toBe("unknown");
  });

  it("refuses to resume an operation with an unknown step", async () => {
    const losing = new FakeAdapter({ loseResponseAtCall: 1 });
    const losingCore = new Core({ store, adapter: losing, executionEpoch: "epoch_losing" });
    const projectId = registerProject();
    const result = await losingCore.initialize({
      projectId,
      mode: "simple",
      clientRequestId: "r1",
    });
    await expect(losingCore.resume(result.operation.operationId)).rejects.toThrowError(
      /unknown step outcome/,
    );
    expect(losing.sideEffectCount).toBe(1);
  });
});

describe("confirmed failure", () => {
  it("marks explicitly_failed steps and keeps completed ones", async () => {
    const failing = new FakeAdapter({ failAtCall: 2 });
    const failingCore = new Core({ store, adapter: failing, executionEpoch: "epoch_failing" });
    const projectId = registerProject();
    const result = await failingCore.initialize({
      projectId,
      mode: "team",
      clientRequestId: "r1",
    });
    expect(result.operation.status).toBe("partial");
    const orchestrator = result.operation.steps.find((step) => step.role === "orchestrator");
    const builder = result.operation.steps.find((step) => step.role === "builder");
    expect(orchestrator?.status).toBe("completed");
    expect(builder?.status).toBe("explicitly_failed");
    expect(failing.sideEffectCount).toBe(1);
  });

  it("explicit resume retries only the failed step", async () => {
    const failing = new FakeAdapter({ failAtCall: 2 });
    const failingCore = new Core({ store, adapter: failing, executionEpoch: "epoch_failing" });
    const projectId = registerProject();
    const result = await failingCore.initialize({
      projectId,
      mode: "team",
      clientRequestId: "r1",
    });
    expect(result.operation.status).toBe("partial");
    // Keep the same external runtime: the confirmed orchestrator must still exist.
    const healthy = failing;
    const healthyCore = new Core({ store, adapter: healthy, executionEpoch: "epoch_healthy" });
    // An explicitly failed step may be taken over by a new epoch; the completed
    // step is never repeated.
    const resumed = await healthyCore.resume(result.operation.operationId);
    expect(resumed.operation.status).toBe("succeeded");
    expect(resumed.operation.steps.find((step) => step.role === "orchestrator")?.status).toBe(
      "completed",
    );
    expect(healthy.sideEffectCount).toBe(3);
  });
});

describe("execution epoch guard", () => {
  it("refuses a late write from a stale executor", async () => {
    const projectId = registerProject();
    const first = await core.initialize({ projectId, mode: "simple", clientRequestId: "r1" });
    expect(first.operation.status).toBe("succeeded");

    const operation = store.getOperation(first.operation.operationId)!;
    expect(() =>
      store.setOperationStatus({
        operationId: operation.operationId,
        status: "failed",
        executionEpoch: "epoch_stale",
      }),
    ).toThrowError(/execution epoch/);
  });
});

describe("query and reconcile", () => {
  it("returns the real session state for a known operation", async () => {
    const projectId = registerProject();
    const result = await core.initialize({ projectId, mode: "team", clientRequestId: "r1" });
    const query = core.getOperation(result.operation.operationId);
    expect(query.operation.status).toBe("succeeded");
    expect(Object.keys(query.binding!.bindings)).toHaveLength(3);
  });

  it("reconciles confirmed sessions", async () => {
    const projectId = registerProject();
    await core.initialize({ projectId, mode: "simple", clientRequestId: "r1" });
    const reconciliation = await core.reconcile(projectId);
    expect(reconciliation.problems).toHaveLength(0);
    expect(reconciliation.verified["ordinary_agent"]).toBe(true);
  });

  it("reports a problem when a native session cannot be confirmed", async () => {
    const projectId = registerProject();
    const result = await core.initialize({ projectId, mode: "simple", clientRequestId: "r1" });
    // Simulate the native session disappearing from the runtime.
    adapter.remove(result.binding!.bindings.ordinary_agent!.sessionId);
    const reconciliation = await core.reconcile(projectId);
    expect(reconciliation.problems.length).toBeGreaterThan(0);
    expect(core.getActiveInstance(projectId)!.status).toBe("reconciliation_required");
    expect(result.binding).not.toBeNull();
  });
});

describe("status derivation", () => {
  const base = {
    operationId: "op",
    projectId: "prj",
    mode: "team" as const,
    clientRequestId: "r",
    requestDigest: "d",
    executionEpoch: "e",
    createdAt: "now",
    updatedAt: "now",
  };

  it("prefers reconciliation_required over partial", () => {
    const operation = {
      ...base,
      status: "in_progress" as const,
      steps: [
        { role: "orchestrator" as Role, status: "completed" as const, updatedAt: "now" },
        { role: "builder" as Role, status: "unknown" as const, updatedAt: "now" },
        { role: "guardian" as Role, status: "explicitly_failed" as const, updatedAt: "now" },
      ],
    };
    expect(deriveStatus(operation)).toBe("reconciliation_required");
  });

  it("reports partial when some steps completed and others failed", () => {
    const operation = {
      ...base,
      status: "in_progress" as const,
      steps: [
        { role: "orchestrator" as Role, status: "completed" as const, updatedAt: "now" },
        { role: "builder" as Role, status: "explicitly_failed" as const, updatedAt: "now" },
        { role: "guardian" as Role, status: "not_started" as const, updatedAt: "now" },
      ],
    };
    expect(deriveStatus(operation)).toBe("partial");
  });
});
