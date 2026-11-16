import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ControlApi, Core, CoreStore } from "@maef/core";
import { readTeamStatus, renderStatusView } from "@maef/gui";
import { commands, CoreClient } from "../../packages/maef-cli/src/index.js";
import { FakeAdapter } from "../../packages/maef-core/tests/fake-adapter.js";

/**
 * The GUI panel and the CLI must show the same facts.
 *
 * The test runs both against the same Core: the GUI through its own read-only
 * reader (discovery record + token file), the CLI through its control client.
 * The rendered text has to be identical.
 */

let workspace: string;
let store: CoreStore;
let core: Core;
let api: ControlApi;
let baseUrl: string;
let runDir: string;
let token: string;

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "maef-gui-parity-"));
  runDir = join(workspace, "run");
  token = "synthetic-gui-token";
  store = new CoreStore(join(workspace, "core.db"));
  core = new Core({ store, adapter: new FakeAdapter(), executionEpoch: "epoch_gui" });
  api = new ControlApi({ core, token });
  const address = await api.listen("127.0.0.1", 0);
  baseUrl = `http://127.0.0.1:${address.port}`;
  // The discovery record and the token file of a running Core.
  mkdirSync(runDir, { recursive: true });
  writeFileSync(
    join(runDir, "core.json"),
    `${JSON.stringify(
      {
        storeId: core.storeId,
        executionEpoch: core.executionEpoch,
        host: "127.0.0.1",
        port: address.port,
        pid: process.pid,
        startedAt: new Date().toISOString(),
        tokenFile: join(runDir, "core.token"),
        schemaVersion: 1,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  writeFileSync(join(runDir, "core.token"), `${token}\n`, "utf8");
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

describe("integration: the GUI panel and the CLI show the same team status", () => {
  it("renders the same text for a team of three roles", async () => {
    const project = await call("POST", "/v1/projects", { root: workspace, name: "gui-project" });
    const projectId = project.body.project.projectId;
    const created = await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "team",
      client_request_id: "gui-parity-1",
    });
    expect(created.status).toBe(201);
    expect(created.body.operation.status).toBe("succeeded");

    // The GUI reads the same Core through its own reader.
    const view = await readTeamStatus({ projectId, runDir });
    expect(view.mode).toBe("team");
    expect(view.state).toBe("ready");
    expect(view.roles.map((role) => role.role)).toEqual(["orchestrator", "builder", "guardian"]);

    // The CLI renders the same read model with the same renderer.
    const lines: string[] = [];
    await commands.status(
      {
        client: new CoreClient({
          baseUrl,
          token,
          discovery: {
            storeId: core.storeId,
            executionEpoch: core.executionEpoch,
            host: "127.0.0.1",
            port: Number(new URL(baseUrl).port),
            pid: process.pid,
            startedAt: new Date().toISOString(),
            tokenFile: join(runDir, "core.token"),
            schemaVersion: 1,
          },
        }),
        stdout: (text) => lines.push(text),
      },
      { projectId, format: "text" },
    );
    expect(lines.join("\n")).toBe(renderStatusView(view).trimEnd());
  });

  it("renders the same text for the simple mode with one ordinary agent", async () => {
    const project = await call("POST", "/v1/projects", { root: workspace, name: "gui-simple" });
    const projectId = project.body.project.projectId;
    await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "simple",
      client_request_id: "gui-parity-2",
    });

    const view = await readTeamStatus({ projectId, runDir });
    expect(view.mode).toBe("simple");
    expect(view.roles).toHaveLength(1);

    const lines: string[] = [];
    await commands.status(
      {
        client: new CoreClient({
          baseUrl,
          token,
          discovery: {
            storeId: core.storeId,
            executionEpoch: core.executionEpoch,
            host: "127.0.0.1",
            port: Number(new URL(baseUrl).port),
            pid: process.pid,
            startedAt: new Date().toISOString(),
            tokenFile: join(runDir, "core.token"),
            schemaVersion: 1,
          },
        }),
        stdout: (text) => lines.push(text),
      },
      { projectId, format: "text" },
    );
    expect(lines.join("\n")).toBe(renderStatusView(view).trimEnd());
  });

  it("refuses to read a Core that does not run", async () => {
    await expect(
      readTeamStatus({ projectId: "proj_missing", runDir: join(workspace, "no-core") }),
    ).rejects.toThrow(/no running MAEF Core/);
  });
});
