import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Core, CoreStore } from "@maef/core";
import { FakeAdapter } from "./fake-adapter.js";

let workspace: string;
let store: CoreStore;
let adapter: FakeAdapter;
let core: Core;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-binding-test-"));
  store = new CoreStore(join(workspace, "core.db"));
  adapter = new FakeAdapter();
  core = new Core({ store, adapter, executionEpoch: "epoch_one" });
});

afterEach(() => {
  vi.restoreAllMocks();
  store.close();
  rmSync(workspace, { recursive: true, force: true });
});

const project = () => core.registerProject({ root: workspace }).projectId;

describe("session binding", () => {
  it("persists one native session id per role with the intent and uses it for the create", async () => {
    const result = await core.initialize({ projectId: project(), mode: "team", clientRequestId: "a" });
    const ids = result.operation.steps.map((step) => step.nativeSessionId);
    expect(ids.every((id) => typeof id === "string" && id.startsWith("ses_"))).toBe(true);
    expect(new Set(ids).size).toBe(3);
    // The native call used exactly the persisted ids.
    const requested = adapter.calls.filter((call) => call.startsWith("create:"));
    expect(requested.map((call) => call.split(":")[2])).toEqual(ids);
    expect(result.operation.status).toBe("succeeded");
  });

  it("commits the binding only after an exact read-back confirmed the record", async () => {
    const result = await core.initialize({ projectId: project(), mode: "simple", clientRequestId: "a" });
    const binding = result.binding!.bindings.ordinary_agent!;
    expect(binding.bindingStatus).toBe("verified");
    expect(binding.sessionId).toBe(result.operation.steps[0]!.nativeSessionId);
    expect(binding.nativeProjectId).toBeTruthy();
    expect(binding.nativeCreatedAt).toBeTruthy();
    expect(binding.parentId).toBeNull();
    expect(binding.directory).toBe(workspace);
  });

  it("rejects a duplicate id that answers with the pre-existing record", async () => {
    const taken = "ses_preexisting01";
    const seeded = new FakeAdapter({
      preexisting: [
        {
          sessionId: taken,
          agent: "plan",
          directory: workspace,
          parentId: null,
          nativeProjectId: "prj_other",
          nativeCreatedAt: "2026-11-16T00:00:00.000Z",
          bindingStatus: "unverified",
        },
      ],
    });
    const seededCore = new Core({ store, adapter: seeded, executionEpoch: "epoch_one" });
    const original = store.createOperationWithIntents.bind(store);
    vi.spyOn(store, "createOperationWithIntents").mockImplementation((input) =>
      original({ ...input, nativeSessionIds: { ...input.nativeSessionIds, ordinary_agent: taken } }),
    );
    const result = await seededCore.initialize({ projectId: project(), mode: "simple", clientRequestId: "a" });
    // The runtime answered with the pre-existing record; the request was not
    // applied, so the role does not match and the binding is refused.
    expect(seeded.reusedIds).toEqual([taken]);
    expect(result.operation.status).toBe("reconciliation_required");
    expect(result.operation.steps[0]!.status).toBe("unknown");
    expect(seeded.sideEffectCount).toBe(1);
  });

  it("keeps the step pending when the read-back does not match the intent", async () => {
    const original = adapter.createTopLevelSession.bind(adapter);
    vi.spyOn(adapter, "createTopLevelSession").mockImplementation(async (input) => {
      const created = await original(input);
      // The stored record drifts away from the requested role.
      adapter.created[0]!.agent = "plan";
      return created;
    });
    const result = await core.initialize({ projectId: project(), mode: "simple", clientRequestId: "a" });
    expect(result.operation.status).toBe("reconciliation_required");
    expect(result.operation.steps[0]!.status).toBe("unknown");
    expect(result.binding!.bindings.ordinary_agent).toBeUndefined();
    expect(adapter.sideEffectCount).toBe(1);
  });

  it("never creates a second session for a repeated initialization with another key", async () => {
    const projectId = project();
    const first = await core.initialize({ projectId, mode: "team", clientRequestId: "a" });
    const second = await core.initialize({ projectId, mode: "team", clientRequestId: "b" });
    expect(second.reused).toBe(true);
    expect(second.operation.operationId).toBe(first.operation.operationId);
    expect(adapter.sideEffectCount).toBe(3);
    expect(new Set(adapter.created.map((session) => session.sessionId)).size).toBe(3);
  });
});

describe("reconnect after a restart", () => {
  it("reconnects to the original sessions by their persisted ids", async () => {
    const projectId = project();
    const result = await core.initialize({ projectId, mode: "team", clientRequestId: "a" });
    const ids = result.operation.steps.map((step) => step.nativeSessionId);

    store.close();
    store = new CoreStore(join(workspace, "core.db"));
    const restarted = new Core({ store, adapter, executionEpoch: "epoch_two" });
    restarted.recoverStaleOperations();

    const reconciliation = await restarted.reconcile(projectId);
    expect(reconciliation.problems).toEqual([]);
    expect(Object.values(reconciliation.verified)).toEqual([true, true, true]);
    expect(adapter.sideEffectCount).toBe(3);
    expect(restarted.getOperation(result.operation.operationId).operation.steps.map((s) => s.nativeSessionId)).toEqual(ids);
  });

  it("converges an unknown step by read-back after a restart without creating anything", async () => {
    const losing = new FakeAdapter({ loseResponseAtCall: 1 });
    const losingCore = new Core({ store, adapter: losing, executionEpoch: "epoch_one" });
    const projectId = project();
    const created = await losingCore.initialize({ projectId, mode: "simple", clientRequestId: "a" });
    expect(created.operation.status).toBe("reconciliation_required");
    expect(losing.sideEffectCount).toBe(1);

    store.close();
    store = new CoreStore(join(workspace, "core.db"));
    const restarted = new Core({ store, adapter: losing, executionEpoch: "epoch_two" });
    restarted.recoverStaleOperations();

    const reconciliation = await restarted.reconcile(projectId);
    expect(reconciliation.problems).toEqual([]);
    expect(reconciliation.verified.ordinary_agent).toBe(true);
    // The original session was reused; no second record was created.
    expect(losing.sideEffectCount).toBe(1);
    expect(restarted.getOperation(created.operation.operationId).operation.status).toBe("succeeded");
  });

  it("keeps an unknown step pending when the record is not visible and creates nothing", async () => {
    const losing = new FakeAdapter({ loseResponseAtCall: 1 });
    const losingCore = new Core({ store, adapter: losing, executionEpoch: "epoch_one" });
    const projectId = project();
    await losingCore.initialize({ projectId, mode: "simple", clientRequestId: "a" });
    // The record is not (yet) visible in the data domain the Core reads.
    for (const session of [...losing.created]) losing.remove(session.sessionId);

    const reconciliation = await losingCore.reconcile(projectId);
    expect(reconciliation.problems.length).toBeGreaterThan(0);
    expect(losing.sideEffectCount).toBe(0);
    const repeated = await losingCore.initialize({ projectId, mode: "simple", clientRequestId: "b" });
    expect(repeated.reused).toBe(true);
    expect(repeated.operation.status).toBe("reconciliation_required");
    expect(losing.sideEffectCount).toBe(0);
  });
});

describe("a binding that was already committed", () => {
  it("converges the own binding instead of refusing it as a foreign id", async () => {
    const projectId = project();
    // The local commit really happens; only the caller learns about it
    // afterwards. This is the window where the binding of the own role must
    // not be mistaken for an id that belongs to somebody else.
    const original = store.commitSessionBinding.bind(store);
    vi.spyOn(store, "commitSessionBinding").mockImplementationOnce((input) => {
      original(input);
      throw new Error("synthetic failure after the commit");
    });

    const created = await core.initialize({ projectId, mode: "simple", clientRequestId: "a" });
    expect(created.operation.status).toBe("reconciliation_required");
    expect(created.operation.steps[0]!.status).toBe("unknown");
    // The binding is there: the commit really took effect.
    expect(core.getActiveInstance(projectId)!.bindings.ordinary_agent!.sessionId)
      .toBe(created.operation.steps[0]!.nativeSessionId);
    expect(adapter.sideEffectCount).toBe(1);

    const reconciliation = await core.reconcile(projectId);
    expect(reconciliation.problems).toEqual([]);
    expect(reconciliation.verified.ordinary_agent).toBe(true);
    // The recovery is a read-back only: no second native session.
    expect(adapter.sideEffectCount).toBe(1);
    expect(adapter.calls.filter((call) => call.startsWith("create:"))).toHaveLength(1);
    expect(core.getOperation(created.operation.operationId).operation.status).toBe("succeeded");
  });

  it("still refuses an id that another role owns", async () => {
    const projectId = project();
    const created = await core.initialize({ projectId, mode: "team", clientRequestId: "a" });
    const steps = created.operation.steps;
    const [first, second] = steps;
    // The second role takes over the id of the first role.
    store.commitSessionBinding({
      operationId: created.operation.operationId,
      role: second!.role,
      session: {
        sessionId: first!.nativeSessionId!,
        agent: second!.role,
        directory: workspace,
        parentId: null,
        nativeProjectId: "fake-project-foreign",
        nativeCreatedAt: "2026-11-16T00:00:09.000Z",
        bindingStatus: "verified",
      },
      executionEpoch: "epoch_one",
    });
    store.setStepStatus({
      operationId: created.operation.operationId,
      role: first!.role,
      status: "unknown",
      error: "synthetic unknown outcome",
      executionEpoch: "epoch_one",
    });

    const reconciliation = await core.reconcile(projectId);
    expect(reconciliation.verified[first!.role]).toBe(false);
    expect(reconciliation.problems.length).toBeGreaterThan(0);
    expect(adapter.sideEffectCount).toBe(3);
  });
});
