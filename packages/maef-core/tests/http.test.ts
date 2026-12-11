import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ControlApi, Core, CoreStore } from "@maef/core";
import { FakeAdapter } from "./fake-adapter.js";

let workspace: string;
let store: CoreStore;
let adapter: FakeAdapter;
let core: Core;
let api: ControlApi;
let baseUrl: string;
const token = "test-token-value";

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "maef-http-test-"));
  store = new CoreStore(join(workspace, "core.db"));
  adapter = new FakeAdapter();
  core = new Core({ store, adapter, executionEpoch: "epoch_test" });
  api = new ControlApi({ core, token });
  const address = await api.listen("127.0.0.1", 0);
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await api.close();
  store.close();
  rmSync(workspace, { recursive: true, force: true });
});

async function call(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  auth: string | null = token,
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : JSON.parse(text) };
}

describe("strict control contract", () => {
  it("rejects extra initialization fields before a native call", async () => {
    const projectId = core.registerProject({ root: workspace }).projectId;
    expect((await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "simple", client_request_id: "strict", ignored: true,
    })).status).toBe(400);
    expect(adapter.sideEffectCount).toBe(0);
  });

  it("rejects unsupported versions and deceptive localhost origins", async () => {
    const version = await fetch(`${baseUrl}/v1/info`, { headers: { authorization: `Bearer ${token}`, "x-maef-api-version": "99.0.0" } });
    expect(version.status).toBe(400);
    expect(await version.json()).toMatchObject({ error: { code: "UNSUPPORTED_VERSION" } });
    const origin = await fetch(`${baseUrl}/v1/info`, { headers: { authorization: `Bearer ${token}`, origin: "http://localhost:80@evil.example" } });
    expect(origin.status).toBe(403);
  });

  it("rejects a stop for another Core identity", async () => {
    expect((await call("POST", "/v1/stop", { store_id: "other", execution_epoch: core.executionEpoch })).status).toBe(409);
  });

  it("project status returns the persisted operation", async () => {
    const projectId = core.registerProject({ root: workspace }).projectId;
    const result = await core.initialize({ projectId, mode: "simple", clientRequestId: "status" });
    expect((await call("GET", `/v1/projects/${projectId}/initializations/`)).body).toMatchObject({ operation: { operationId: result.operation.operationId } });
  });
});

describe("control API authentication", () => {
  it("rejects a missing token", async () => {
    const response = await call("GET", "/v1/info", undefined, null as unknown as string | null);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects a wrong token", async () => {
    const response = await call("GET", "/v1/info", undefined, "wrong-token");
    expect(response.status).toBe(401);
  });

  it("accepts the correct token", async () => {
    const response = await call("GET", "/v1/info");
    expect(response.status).toBe(200);
    expect(response.body.storeId).toBeTruthy();
  });

  it("does not create a session for an unauthenticated registration", async () => {
    const response = await call("POST", "/v1/projects", { root: workspace }, null);
    expect(response.status).toBe(401);
    expect(adapter.sideEffectCount).toBe(0);
    expect(core.listProjects()).toHaveLength(0);
  });
});

describe("control API validation", () => {
  it("rejects an unknown field", async () => {
    const response = await call("POST", "/v1/projects", { root: workspace, unexpected: true });
    expect(response.status).toBe(400);
  });

  it("rejects a missing root", async () => {
    const response = await call("POST", "/v1/projects", {});
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_INPUT");
  });

  it("rejects a relative root", async () => {
    const response = await call("POST", "/v1/projects", { root: "relative" });
    expect(response.status).toBe(400);
  });

  it("rejects an unknown mode", async () => {
    const project = await call("POST", "/v1/projects", { root: workspace });
    const response = await call("POST", `/v1/projects/${project.body.project.projectId}/initializations`, {
      mode: "swarm",
      client_request_id: "r1",
    });
    expect(response.status).toBe(400);
    expect(adapter.sideEffectCount).toBe(0);
  });
});

describe("control API initialization", () => {
  it("creates a team instance and returns 201", async () => {
    const project = await call("POST", "/v1/projects", { root: workspace });
    const projectId = project.body.project.projectId;
    const created = await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "team",
      client_request_id: "r1",
    });
    expect(created.status).toBe(201);
    expect(created.body.operation.status).toBe("succeeded");
    expect(Object.keys(created.body.binding.bindings)).toHaveLength(3);

    const repeated = await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "team",
      client_request_id: "r1",
    });
    expect(repeated.status).toBe(200);
    expect(repeated.body.reused).toBe(true);
    expect(adapter.sideEffectCount).toBe(3);
  });

  it("returns 409 for a mode conflict", async () => {
    const project = await call("POST", "/v1/projects", { root: workspace });
    const projectId = project.body.project.projectId;
    await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "team",
      client_request_id: "r1",
    });
    const conflict = await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "simple",
      client_request_id: "r2",
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("MODE_CONFLICT");
  });

  it("returns 409 for a conflicting request key", async () => {
    const project = await call("POST", "/v1/projects", { root: workspace });
    const projectId = project.body.project.projectId;
    await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "simple",
      client_request_id: "r1",
    });
    const conflict = await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "team",
      client_request_id: "r1",
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("CONFLICT");
  });

  it("returns 404 for an unknown project", async () => {
    const response = await call("POST", "/v1/projects/prj_missing/initializations", {
      mode: "simple",
      client_request_id: "r1",
    });
    expect(response.status).toBe(404);
  });
});
