import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { API_VERSION } from "../../../packages/maef-gui/src/core-http";
import { createCoreAccess } from "../src/core-access";
import { createProgressMethod, createTeamStatusMethod } from "../src/bridge";
import {
  createProgressReader,
  progressRoundIndexPath,
  progressRoundSnapshotPath,
} from "../src/progress-read";
import { readTextFile, realpath } from "../src/node-fs";

/**
 * The main side of the panel: the restricted bridge and the Core access.
 *
 * The test drives the real code against two real loopback HTTP servers: the
 * MAEF Core and the desktop app's own OpenCode server. So the requests, the
 * headers and the scope of the reads are the real ones.
 */

const TOKEN = "synthetic-gui-token";
const STORE_ID = "store_bridge";
const EPOCH = "epoch_bridge";

interface Recorded {
  method: string;
  url: string;
  authorization: string | undefined;
}

let workspace: string;
let runDir: string;
let scopePath: string;
let server: Server;
let baseUrl: string;
let requests: Recorded[] = [];
let info: { storeId: string; executionEpoch: string };
let infoError: string | null = null;
let projects: { projectId: string; root: string; name: string }[] = [];
let initialization: unknown;

/** The app's own server: the session id -> the directory of the session. */
let nativeSessions: Record<string, string> = {};
let nativeServer: Server;
let nativeBaseUrl: string;
let nativeRequests: string[] = [];

function answer(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, { "content-type": "application/json" });
  response.end(text);
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = request.url ?? "";
  requests.push({
    method: request.method ?? "",
    url,
    authorization: request.headers.authorization,
  });
  if (url === "/v1/info") {
    if (infoError !== null) {
      answer(response, 500, { error: { code: "INTERNAL", message: infoError } });
      return;
    }
    answer(response, 200, {
      api_version: API_VERSION,
      storeId: info.storeId,
      executionEpoch: info.executionEpoch,
      adapter: {
        name: "fake",
        version: "0.0.0",
        datastoreIdentity: { status: "unproven", detail: "the fake runtime has no identity" },
      },
    });
    return;
  }
  if (url === "/v1/projects") {
    answer(response, 200, { projects });
    return;
  }
  if (url.startsWith("/v1/projects/") && url.includes("/initializations")) {
    answer(response, 200, initialization);
    return;
  }
  answer(response, 404, { error: { code: "NOT_FOUND", message: "unknown path" } });
}

async function handleNative(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = request.url ?? "";
  nativeRequests.push(url);
  const match = /^\/api\/session\/([^/?]+)$/.exec(url);
  const sessionId = match ? decodeURIComponent(match[1]!) : "";
  const directory = nativeSessions[sessionId];
  if (!directory) {
    answer(response, 404, { error: { code: "NOT_FOUND", message: "unknown session" } });
    return;
  }
  answer(response, 200, { data: { id: sessionId, location: { directory } } });
}

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "maef-bridge-"));
  runDir = join(workspace, "run");
  scopePath = join(workspace, "panel-scope.json");
  mkdirSync(runDir, { recursive: true });
  requests = [];
  nativeRequests = [];
  info = { storeId: STORE_ID, executionEpoch: EPOCH };
  infoError = null;
  projects = [];
  initialization = { operation: null, binding: null };
  nativeSessions = {};
  server = createServer((request, response) => {
    void handle(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the test server has no port");
  baseUrl = `http://127.0.0.1:${address.port}`;
  nativeServer = createServer((request, response) => {
    void handleNative(request, response);
  });
  await new Promise<void>((resolve) => nativeServer.listen(0, "127.0.0.1", resolve));
  const nativeAddress = nativeServer.address();
  if (nativeAddress === null || typeof nativeAddress === "string") {
    throw new Error("the native test server has no port");
  }
  nativeBaseUrl = `http://127.0.0.1:${nativeAddress.port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => nativeServer.close(() => resolve()));
  rmSync(workspace, { recursive: true, force: true });
});

function writeDiscovery(overrides: { storeId?: string; executionEpoch?: string } = {}): void {
  writeFileSync(
    join(runDir, "core.json"),
    `${JSON.stringify({
      storeId: overrides.storeId ?? STORE_ID,
      executionEpoch: overrides.executionEpoch ?? EPOCH,
      host: "127.0.0.1",
      port: Number(new URL(baseUrl).port),
      pid: process.pid,
      startedAt: new Date().toISOString(),
      tokenFile: join(runDir, "core.token"),
      schemaVersion: 1,
    })}\n`,
    "utf8",
  );
  writeFileSync(join(runDir, "core.token"), `${TOKEN}\n`, "utf8");
}

/** The grant a human writes. Without it the panel shows nothing. */
function writeScope(projectIds: string[]): void {
  writeFileSync(scopePath, `${JSON.stringify({ projects: projectIds })}\n`, "utf8");
}

function createMethod(options: { windows?: number[]; native?: boolean } = {}) {
  const access = createCoreAccess({
    runDir,
    scopePath,
    readTextFile,
    realpath,
    nativeServer: () =>
      options.native === false
        ? undefined
        : { url: nativeBaseUrl, headers: { authorization: "Bearer native-secret" } },
  });
  return createTeamStatusMethod({
    isKnownWindow: (windowId) => (options.windows ?? [1]).includes(windowId),
    access,
  });
}

function caller(window = 1) {
  return { window, signal: new AbortController().signal };
}

describe("the main-process bridge", () => {
  it("answers with the team status of the granted project of the session", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];
    nativeSessions["ses_a"] = workspace;
    initialization = {
      operation: {
        operationId: "op_a",
        projectId: "proj_a",
        mode: "simple",
        status: "succeeded",
        steps: [{ role: "ordinary_agent", status: "completed", nativeSessionId: "ses_a" }],
      },
      binding: {
        projectId: "proj_a",
        mode: "simple",
        operationId: "op_a",
        status: "succeeded",
        bindings: {
          ordinary_agent: {
            sessionId: "ses_a",
            agent: "build",
            directory: workspace,
            bindingStatus: "verified",
          },
        },
      },
    };

    const reply = await createMethod()({ sessionID: "ses_a" }, caller());

    expect(reply.kind).toBe("ready");
    expect(reply.text).toContain("project: project-a (proj_a)");
    expect(reply.text).toContain("state: ready");
    expect(reply.project?.projectId).toBe("proj_a");
    expect(reply.refreshedAt).toBeTypeOf("number");
  });

  it("takes the directory from the runtime, not from the request", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];
    nativeSessions["ses_a"] = workspace;

    await createMethod()({ sessionID: "ses_a" }, caller());

    // The window never names a directory: it names a session, and the main
    // process asks the app's own server where that session is.
    expect(nativeRequests).toEqual(["/api/session/ses_a"]);
    expect(requests.map((request) => request.url)).not.toContain("/v1/projects/proj_b");
  });

  it("refuses a known window that names the session of another project", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    mkdirSync(join(workspace, "a"), { recursive: true });
    mkdirSync(join(workspace, "b"), { recursive: true });
    projects = [
      { projectId: "proj_a", root: join(workspace, "a"), name: "project-a" },
      { projectId: "proj_b", root: join(workspace, "b"), name: "project-b" },
    ];
    nativeSessions["ses_b"] = join(workspace, "b");

    const reply = await createMethod()({ sessionID: "ses_b" }, caller());

    expect(reply.kind).toBe("unauthorized");
    expect(reply.text).toBe("");
    expect(reply.detail).toContain("not authorized");
    // The team status of the other project is never read.
    expect(requests.map((request) => request.url)).toEqual(["/v1/info", "/v1/projects"]);
  });

  it("reads the child project when the parent was registered first", async () => {
    writeDiscovery();
    writeScope(["proj_child"]);
    const parent = join(workspace, "parent");
    const child = join(parent, "child");
    mkdirSync(child, { recursive: true });
    projects = [
      { projectId: "proj_parent", root: parent, name: "project-parent" },
      { projectId: "proj_child", root: child, name: "project-child" },
    ];
    nativeSessions["ses_child"] = child;

    const reply = await createMethod()({ sessionID: "ses_child" }, caller());

    expect(reply.kind).toBe("ready");
    expect(reply.project?.projectId).toBe("proj_child");
    expect(reply.text).toContain("project-child");
  });

  it("reads the child project when the child was registered first", async () => {
    writeDiscovery();
    writeScope(["proj_child"]);
    const parent = join(workspace, "parent");
    const child = join(parent, "child");
    mkdirSync(child, { recursive: true });
    projects = [
      { projectId: "proj_child", root: child, name: "project-child" },
      { projectId: "proj_parent", root: parent, name: "project-parent" },
    ];
    nativeSessions["ses_child"] = child;

    const reply = await createMethod()({ sessionID: "ses_child" }, caller());

    expect(reply.kind).toBe("ready");
    expect(reply.project?.projectId).toBe("proj_child");
  });

  it("shows nothing when no human granted the panel", async () => {
    writeDiscovery();
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];
    nativeSessions["ses_a"] = workspace;

    const reply = await createMethod()({ sessionID: "ses_a" }, caller());

    expect(reply.kind).toBe("unauthorized");
    expect(reply.detail).toContain("not authorized for any project");
    expect(requests.map((request) => request.url)).toEqual(["/v1/info", "/v1/projects"]);
  });

  it("shows nothing when the grant file cannot be read as a grant", async () => {
    writeDiscovery();
    writeFileSync(scopePath, "not json at all", "utf8");
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];
    nativeSessions["ses_a"] = workspace;

    const reply = await createMethod()({ sessionID: "ses_a" }, caller());

    expect(reply.kind).toBe("unauthorized");
    expect(requests.map((request) => request.url)).toEqual(["/v1/info", "/v1/projects"]);
  });

  it("reads the Core with the control token and never returns it", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];
    nativeSessions["ses_a"] = workspace;

    const reply = await createMethod()({ sessionID: "ses_a" }, caller());

    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(request.authorization).toBe(`Bearer ${TOKEN}`);
    }
    expect(JSON.stringify(reply)).not.toContain(TOKEN);
    expect(reply.text).not.toContain(TOKEN);
  });

  it("does not read the team status of a session that is not registered", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    mkdirSync(join(workspace, "registered"), { recursive: true });
    mkdirSync(join(workspace, "elsewhere"), { recursive: true });
    projects = [{ projectId: "proj_a", root: join(workspace, "registered"), name: "project-a" }];
    nativeSessions["ses_else"] = join(workspace, "elsewhere");

    const reply = await createMethod()({ sessionID: "ses_else" }, caller());

    expect(reply.kind).toBe("unregistered");
    expect(reply.text).toBe("");
    expect(requests.map((request) => request.url)).toEqual(["/v1/info", "/v1/projects"]);
  });

  it("does not read the team status of a session the app does not know", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];

    const reply = await createMethod()({ sessionID: "ses_unknown" }, caller());

    expect(reply.kind).toBe("unregistered");
    expect(reply.detail).toContain("not one of this app's own sessions");
    expect(requests).toHaveLength(0);
  });

  it("reads no project at all when the discovery record does not match the Core", async () => {
    writeDiscovery({ storeId: "store_other" });
    writeScope(["proj_a"]);
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];
    nativeSessions["ses_a"] = workspace;

    const reply = await createMethod()({ sessionID: "ses_a" }, caller());

    expect(reply.kind).toBe("unavailable");
    expect(reply.detail).toContain("does not belong to the running Core");
    expect(requests.map((request) => request.url)).toEqual(["/v1/info"]);
  });

  it("refuses a caller that is not a window of this app", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];
    nativeSessions["ses_a"] = workspace;

    await expect(createMethod()({ sessionID: "ses_a" }, caller(99))).rejects.toThrow(
      /not a window/,
    );
    expect(requests).toHaveLength(0);
    expect(nativeRequests).toHaveLength(0);
  });

  it("refuses a request that names no session", async () => {
    writeDiscovery();

    await expect(
      createMethod()({ sessionID: "   " } as { sessionID: string }, caller()),
    ).rejects.toThrow(/no session/);
    expect(requests).toHaveLength(0);
    expect(nativeRequests).toHaveLength(0);
  });

  it("reports that the app's own server is not known without asking anything", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];

    const reply = await createMethod({ native: false })({ sessionID: "ses_a" }, caller());

    expect(reply.kind).toBe("unavailable");
    expect(reply.detail).toContain("server is not known");
    expect(requests).toHaveLength(0);
  });

  it("reports a Core that does not run without asking anything", async () => {
    writeScope(["proj_a"]);
    nativeSessions["ses_a"] = workspace;

    const reply = await createMethod()({ sessionID: "ses_a" }, caller());

    expect(reply.kind).toBe("unavailable");
    expect(reply.detail).toContain("no running MAEF Core");
    expect(requests).toHaveLength(0);
  });

  it("keeps the token out of an error the window would show", async () => {
    writeDiscovery();
    writeScope(["proj_a"]);
    projects = [{ projectId: "proj_a", root: workspace, name: "project-a" }];
    nativeSessions["ses_a"] = workspace;
    // The Core answers with a message that repeats the token.
    infoError = `the token ${TOKEN} was refused`;

    const reply = await createMethod()({ sessionID: "ses_a" }, caller());

    expect(reply.kind).toBe("unavailable");
    expect(reply.detail).not.toContain(TOKEN);
    expect(reply.detail).toContain("[redacted]");
    expect(JSON.stringify(reply)).not.toContain(TOKEN);
  });
});

/**
 * The bridge of the board and the rounds of the project (D-01, K-06).
 *
 * The run id of the window is only ever a **name to look a round up with**:
 * the list of the rounds is read first, and the snapshot of a round that is
 * not in the list is never read. A run id that is not a safe name is
 * refused before the disk is touched at all.
 */
describe("the bridge of the board and the rounds of the project", () => {
  const caller = { window: 1, signal: new AbortController().signal };
  const root = "/projects/demo";

  /** The snapshot of one round; only the id of the run differs. */
  function snapshotTextOfRun(runId: string): string {
    return JSON.stringify({
      schema_version: "0.2.0",
      run_id: runId,
      written_at: "2026-11-19T10:00:00.000Z",
      run: {
        state: "completed",
        task_ref: "B1-S1-Q",
        project_ref: "proj-1",
        started_at: "2026-11-19T09:00:00.000Z",
        deadline_at: "2026-11-19T12:00:00.000Z",
        updated_at: "2026-11-19T10:00:00.000Z",
        budget: { total: 8, reserved: 1, consumed: 3 },
      },
      dispatches: [],
      reports: [],
      pauses: [],
      events: [],
      intents: [],
      sessions: [],
      blocked_reason: null,
    });
  }

  /** The index of the rounds, as the host writes it. */
  function indexText(currentRunId: string, runIds: readonly string[]): string {
    return JSON.stringify({
      schema_version: "0.1.0",
      current_run_id: currentRunId,
      rounds: runIds.map((runId) => ({
        run_id: runId,
        state: "completed",
        written_at: "2026-11-19T10:00:00.000Z",
        updated_at: "2026-11-19T10:00:00.000Z",
      })),
    });
  }

  /** The method of the board, with a project that is granted. */
  function methodOf(reader: ReturnType<typeof createProgressReader>) {
    return createProgressMethod({
      isKnownWindow: () => true,
      access: {
        readTeamStatusForSession: async () => ({ kind: "unavailable", detail: "not used" }),
        resolveProjectRootForSession: async () => ({
          kind: "granted",
          projectId: "proj-1",
          root,
        }),
      },
      progress: reader,
    });
  }

  it("reads the round the window names", async () => {
    const read: string[] = [];
    const reader = createProgressReader({
      readTextFile: async (path) => {
        read.push(path);
        if (path === progressRoundIndexPath(root)) return indexText("run_a", ["run_a"]);
        if (path === progressRoundSnapshotPath(root, "run_a")) return snapshotTextOfRun("run_a");
        return null;
      },
    });

    const reply = await methodOf(reader)({ sessionID: "ses_1", roundId: "run_a" }, caller);

    expect(reply.kind).toBe("ready");
    if (reply.kind !== "ready") return;
    // The body of the panel is the body of the round the window named.
    expect(reply.board?.runId).toBe("run_a");
    expect(reply.text).toContain("run_a");
    // The snapshot of that round is the file that was read.
    expect(read).toContain(progressRoundSnapshotPath(root, "run_a"));
  });

  it("refuses a round that is not in the list and reads no snapshot of it", async () => {
    const read: string[] = [];
    const reader = createProgressReader({
      readTextFile: async (path) => {
        read.push(path);
        if (path === progressRoundIndexPath(root)) return indexText("run_a", ["run_a"]);
        return null;
      },
    });

    const reply = await methodOf(reader)({ sessionID: "ses_1", roundId: "run_zzz" }, caller);

    expect(reply.kind).toBe("unavailable");
    if (reply.kind === "unavailable") {
      expect(reply.detail).toContain("run_zzz");
    }
    // The snapshot of a round that is not in the list is never read: the
    // window cannot make the panel read a file it did not earn. Only the
    // index was read, to know that the round is not in the list.
    expect(read).not.toContain(progressRoundSnapshotPath(root, "run_zzz"));
    expect(read).toEqual([progressRoundIndexPath(root)]);
  });

  it("refuses a run id that is not a safe name before it touches the disk", async () => {
    const read: string[] = [];
    const reader = createProgressReader({
      readTextFile: async (path) => {
        read.push(path);
        return null;
      },
    });

    const reply = await methodOf(reader)({ sessionID: "ses_1", roundId: "../../secrets" }, caller);

    expect(reply.kind).toBe("unavailable");
    // Not one file was read at all.
    expect(read).toEqual([]);
  });
});
