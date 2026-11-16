import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Core, CoreStore, MaefError } from "@maef/core";
import { FakeAdapter } from "./fake-adapter.js";

let root: string;
let store: CoreStore;
let adapter: FakeAdapter;
let core: Core;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "maef-recovery-"));
  store = new CoreStore(join(root, "store.db"));
  adapter = new FakeAdapter();
  core = new Core({ store, adapter, executionEpoch: "old" });
});
afterEach(() => { vi.restoreAllMocks(); store.close(); rmSync(root, { recursive: true, force: true }); });
const project = () => core.registerProject({ root }).projectId;

it("a new request key reusing an instance still binds that key to its content", async () => {
  const projectId = project();
  await core.initialize({ projectId, mode: "simple", clientRequestId: "a" });
  await core.initialize({ projectId, mode: "simple", clientRequestId: "b" });
  await expect(core.initialize({ projectId, mode: "team", clientRequestId: "b" })).rejects.toMatchObject({ code: "CONFLICT" });
  expect(adapter.sideEffectCount).toBe(1);
});

it("an intent transaction failure rolls back the project slot before any native call", async () => {
  const projectId = project();
  vi.spyOn(store, "createOperationWithIntents").mockImplementationOnce(() => { throw new Error("synthetic commit failure"); });
  await expect(core.initialize({ projectId, mode: "simple", clientRequestId: "a" })).rejects.toThrow();
  expect(core.getActiveInstance(projectId)).toBeNull();
  expect(adapter.sideEffectCount).toBe(0);
});

it("a binding commit failure keeps one external side effect and converges by read-back", async () => {
  const projectId = project();
  vi.spyOn(store, "commitSessionBinding").mockImplementationOnce(() => { throw new Error("synthetic commit failure"); });
  const created = await core.initialize({ projectId, mode: "simple", clientRequestId: "a" });
  expect(created.operation.status).toBe("reconciliation_required");
  await expect(core.resume(created.operation.operationId)).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
  expect(adapter.sideEffectCount).toBe(1);
  // The record exists and matches the intent, so the read-back converges the
  // unknown step without creating anything new.
  const reconciliation = await core.reconcile(projectId);
  expect(reconciliation.problems).toEqual([]);
  expect(reconciliation.verified.ordinary_agent).toBe(true);
  expect(adapter.sideEffectCount).toBe(1);
  expect(core.getOperation(created.operation.operationId).operation.status).toBe("succeeded");
});

it.each(["directory", "agent", "parentId", "sessionId"])("bad %s after creation never permits a second create", async (field) => {
  const original = adapter.createTopLevelSession.bind(adapter);
  vi.spyOn(adapter, "createTopLevelSession").mockImplementation(async (input) => ({ ...await original(input), [field]: "wrong" }));
  const created = await core.initialize({ projectId: project(), mode: "simple", clientRequestId: "a" });
  expect(created.operation.status).toBe("reconciliation_required");
  await expect(core.resume(created.operation.operationId)).rejects.toBeInstanceOf(MaefError);
  expect(adapter.sideEffectCount).toBe(1);
});

it("reopening the database fences the previous epoch and keeps in-flight steps unknown", async () => {
  const projectId = project();
  const result = await core.initialize({ projectId, mode: "simple", clientRequestId: "a" });
  store.setStepStatus({ operationId: result.operation.operationId, role: "ordinary_agent", status: "in_progress", executionEpoch: "old" });
  store.setOperationStatus({ operationId: result.operation.operationId, status: "in_progress", executionEpoch: "old" });
  store.close();
  store = new CoreStore(join(root, "store.db"));
  const restarted = new Core({ store, adapter, executionEpoch: "new" });
  restarted.recoverStaleOperations();
  expect(restarted.getOperation(result.operation.operationId).operation.status).toBe("reconciliation_required");
  expect(() => store.setOperationStatus({ operationId: result.operation.operationId, status: "succeeded", executionEpoch: "old" })).toThrow(/epoch/);
  await expect(restarted.resume(result.operation.operationId)).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
  expect(adapter.sideEffectCount).toBe(1);
});

it("a confirmed first-role failure stays failed and resumes across a real store reopen", async () => {
  adapter = new FakeAdapter({ failAtCall: 1 });
  core = new Core({ store, adapter, executionEpoch: "old" });
  const created = await core.initialize({ projectId: project(), mode: "team", clientRequestId: "a" });
  expect(created.operation.status).toBe("failed");
  store.close();
  store = new CoreStore(join(root, "store.db"));
  const restarted = new Core({ store, adapter, executionEpoch: "new" });
  restarted.recoverStaleOperations();
  const resumed = await restarted.resume(created.operation.operationId);
  expect(resumed.operation.status).toBe("succeeded");
  expect(adapter.sideEffectCount).toBe(3);
});

it("reconcile rejects a changed role, parent or digest rather than verifying a saved value against itself", async () => {
  const projectId = project();
  await core.initialize({ projectId, mode: "simple", clientRequestId: "a" });
  adapter.created[0]!.agent = "other";
  expect((await core.reconcile(projectId)).verified.ordinary_agent).toBe(false);
  adapter.created[0]!.agent = "build";
  store.updateInstanceBinding(projectId, "tampered");
  expect((await core.reconcile(projectId)).problems).toContain("binding digest mismatch");
});

it("a failed live check blocks success-shaped query/reuse, and explicit verification can restore the binding", async () => {
  const projectId = project();
  const created = await core.initialize({ projectId, mode: "simple", clientRequestId: "a" });
  const binding = created.binding!.bindings.ordinary_agent!;
  const sessionId = binding.sessionId;
  adapter.remove(sessionId);
  expect((await core.reconcile(projectId)).problems.length).toBeGreaterThan(0);
  expect(() => core.getOperation(created.operation.operationId)).toThrow(/reconcile/);
  await expect(core.initialize({ projectId, mode: "simple", clientRequestId: "a" })).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
  // The record comes back with exactly the evidence that was confirmed
  // before, so the binding can be restored.
  adapter.add({
    sessionId,
    agent: "build",
    directory: root,
    parentId: null,
    nativeProjectId: binding.nativeProjectId,
    nativeCreatedAt: binding.nativeCreatedAt,
    bindingStatus: "unverified",
  });
  expect((await core.reconcile(projectId)).problems).toEqual([]);
  expect(core.getOperation(created.operation.operationId).operation.status).toBe("succeeded");
  expect(adapter.sideEffectCount).toBe(1);
});

it("a record that reappears with a changed project id or creation time stays pending", async () => {
  const projectId = project();
  const created = await core.initialize({ projectId, mode: "simple", clientRequestId: "a" });
  const binding = created.binding!.bindings.ordinary_agent!;
  const sessionId = binding.sessionId;
  adapter.remove(sessionId);
  // The same id is used again, but the record carries a different project id
  // and a different creation time: an observable change that must not pass.
  adapter.add({
    sessionId,
    agent: "build",
    directory: root,
    parentId: null,
    nativeProjectId: "fake-project-somewhere-else",
    nativeCreatedAt: "2026-11-17T00:00:00.000Z",
    bindingStatus: "unverified",
  });
  const reconciliation = await core.reconcile(projectId);
  expect(reconciliation.verified.ordinary_agent).toBe(false);
  expect(reconciliation.problems.length).toBeGreaterThan(0);
  expect(adapter.sideEffectCount).toBe(1);
});

it("a missing digest stays blocked after a query has already set the binding hold", async () => {
  const projectId = project();
  const result = await core.initialize({ projectId, mode: "simple", clientRequestId: "a" });
  store.updateInstanceBinding(projectId, "");
  expect(() => core.getOperation(result.operation.operationId)).toThrow(/reconcile/);
  expect((await core.reconcile(projectId)).problems).toContain("binding digest mismatch");
  expect(core.getActiveInstance(projectId)!.status).toBe("reconciliation_required");
});
