import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ControlApi, Core, CoreStore } from "@maef/core";
import { FakeAdapter } from "../../packages/maef-core/tests/fake-adapter.js";

let workspace: string;
let store: CoreStore;
let adapter: FakeAdapter;
let core: Core;
let api: ControlApi;
let baseUrl: string;
const token = "integration-token";

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "maef-integration-"));
  store = new CoreStore(join(workspace, "core.db"));
  adapter = new FakeAdapter();
  core = new Core({ store, adapter, executionEpoch: "epoch_integration" });
  api = new ControlApi({ core, token });
  const address = await api.listen("127.0.0.1", 0);
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await api.close();
  store.close();
  rmSync(workspace, { recursive: true, force: true });
});

async function call(method: "GET" | "POST", path: string, body?: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : JSON.parse(text) };
}

describe("integration: CLI -> HTTP -> Core -> SQLite", () => {
  it("registers, initializes simple, and queries the same instance", async () => {
    const project = await call("POST", "/v1/projects", { root: workspace });
    expect(project.status).toBe(201);
    const projectId = project.body.project.projectId;

    const created = await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "simple",
      client_request_id: "integration-r1",
    });
    expect(created.status).toBe(201);
    expect(created.body.operation.status).toBe("succeeded");

    const info = await call("GET", "/v1/info");
    expect(info.status).toBe(200);
    expect(info.body.storeId).toBeTruthy();

    const query = await call(
      "GET",
      `/v1/projects/${projectId}/initializations/${created.body.operation.operationId}`,
    );
    expect(query.status).toBe(200);
    expect(query.body.operation.operationId).toBe(created.body.operation.operationId);

    // Repeat does not create a second session.
    const repeated = await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "simple",
      client_request_id: "integration-r2",
    });
    expect(repeated.body.reused).toBe(true);
    expect(adapter.sideEffectCount).toBe(1);
  });

  it("rejects cross-project operation access", async () => {
    const projectA = await call("POST", "/v1/projects", { root: workspace });
    const projectB = await call("POST", "/v1/projects", { root: join(workspace, "b") });
    expect(projectB.status).toBe(400);
    // projectB root doesn't exist, so create it.
    const fs = await import("node:fs");
    fs.mkdirSync(join(workspace, "b"), { recursive: true });
    const projectB2 = await call("POST", "/v1/projects", { root: join(workspace, "b") });

    const created = await call(
      "POST",
      `/v1/projects/${projectA.body.project.projectId}/initializations`,
      { mode: "simple", client_request_id: "r1" },
    );
    const operationId = created.body.operation.operationId;

    // Using projectB's path with projectA's operationId must be rejected.
    const cross = await call(
      "GET",
      `/v1/projects/${projectB2.body.project.projectId}/initializations/${operationId}`,
    );
    expect(cross.status).toBe(404);
  });

  it("rejects an unknown origin", async () => {
    const response = await fetch(`${baseUrl}/v1/info`, {
      headers: { authorization: `Bearer ${token}`, origin: "http://evil.example.com" },
    });
    expect(response.status).toBe(403);
  });
});
