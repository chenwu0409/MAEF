import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ControlApi, Core, CoreStore } from "@maef/core";
import {
  buildProgressBoard,
  parseProgressSnapshot,
  readTeamStatus,
  renderProgressBoard,
  renderStatusView,
} from "@maef/gui";
import { commands, CoreClient } from "../../packages/maef-cli/src/index.js";
import { FakeAdapter, type FakeAdapterOptions } from "../../packages/maef-core/tests/fake-adapter.js";
import {
  PANEL_ROLE_NAMES,
  buildPanelView,
  displayNameOf,
} from "../../plugins/maef-desktop-panel/src/panel-view";

/**
 * The GUI panel and the CLI must show the same facts.
 *
 * The test runs both against the same Core: the GUI through its own read-only
 * reader (discovery record + token file), the CLI through its control client.
 * The rendered text has to be identical.
 */

/** A running Core with its own store, workspace and discovery record. */
interface CoreEnv {
  workspace: string;
  store: CoreStore;
  core: Core;
  api: ControlApi;
  baseUrl: string;
  runDir: string;
  token: string;
}

/**
 * Start a Core with a deterministic adapter and write its discovery record.
 *
 * The adapter options decide how the native runtime answers the create calls,
 * so the Core itself produces the operation states the test reads back.
 */
async function startCoreEnv(adapterOptions: FakeAdapterOptions = {}): Promise<CoreEnv> {
  const workspace = mkdtempSync(join(tmpdir(), "maef-gui-parity-"));
  const runDir = join(workspace, "run");
  const token = "synthetic-gui-token";
  const store = new CoreStore(join(workspace, "core.db"));
  const core = new Core({
    store,
    adapter: new FakeAdapter(adapterOptions),
    executionEpoch: "epoch_gui",
  });
  const api = new ControlApi({ core, token });
  const address = await api.listen("127.0.0.1", 0);
  const baseUrl = `http://127.0.0.1:${address.port}`;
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
  return { workspace, store, core, api, baseUrl, runDir, token };
}

/** Stop a Core and remove its workspace. */
async function closeCoreEnv(env: CoreEnv): Promise<void> {
  await env.api.close();
  env.store.close();
  rmSync(env.workspace, { recursive: true, force: true });
}

/** A CLI client that talks to the given Core. */
function cliClient(env: CoreEnv): CoreClient {
  return new CoreClient({
    baseUrl: env.baseUrl,
    token: env.token,
    discovery: {
      storeId: env.core.storeId,
      executionEpoch: env.core.executionEpoch,
      host: "127.0.0.1",
      port: Number(new URL(env.baseUrl).port),
      pid: process.pid,
      startedAt: new Date().toISOString(),
      tokenFile: join(env.runDir, "core.token"),
      schemaVersion: 1,
    },
  });
}

let workspace: string;
let store: CoreStore;
let core: Core;
let api: ControlApi;
let baseUrl: string;
let runDir: string;
let token: string;

beforeEach(async () => {
  const env = await startCoreEnv();
  workspace = env.workspace;
  store = env.store;
  core = env.core;
  api = env.api;
  baseUrl = env.baseUrl;
  runDir = env.runDir;
  token = env.token;
});

afterEach(async () => {
  await api.close();
  store.close();
  rmSync(workspace, { recursive: true, force: true });
});

async function callWith(
  host: string,
  bearer: string,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
) {
  const response = await fetch(`${host}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${bearer}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : JSON.parse(text) };
}

async function call(method: "GET" | "POST", path: string, body?: unknown) {
  return callWith(baseUrl, token, method, path, body);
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

  it("names the three roles of the GUI the way the desktop panel names them", async () => {
    const project = await call("POST", "/v1/projects", { root: workspace, name: "gui-names" });
    const projectId = project.body.project.projectId;
    await call("POST", `/v1/projects/${projectId}/initializations`, {
      mode: "team",
      client_request_id: "gui-parity-names",
    });

    // The GUI names the three roles of a team by their identifier.
    const view = await readTeamStatus({ projectId, runDir });
    const guiRoles = view.roles.map((role) => role.role);
    expect(guiRoles).toEqual(["orchestrator", "builder", "guardian"]);

    // The desktop panel knows the same three roles and gives every one of
    // them the name of the person and the post she holds. The panel never
    // shows the bare identifier of a role as a name.
    const panelRoles = PANEL_ROLE_NAMES.map((entry) => entry.role);
    expect(panelRoles).toEqual(guiRoles);
    for (const role of guiRoles) {
      const name = displayNameOf(role);
      // The name of the panel is never the bare identifier of the role: it
      // carries the name of the person and the post she holds.
      expect(name).not.toBe(role);
      expect(name.toLowerCase()).toContain(role.toLowerCase());
      // The identifier of the system stays a field of its own.
      expect(PANEL_ROLE_NAMES.find((entry) => entry.role === role)?.role).toBe(role);
    }
  });

  it("refuses to read a Core that does not run", async () => {
    await expect(
      readTeamStatus({ projectId: "proj_missing", runDir: join(workspace, "no-core") }),
    ).rejects.toThrow(/no running MAEF Core/);
  });

  it("renders the same text for a partial operation that kept a bound role", async () => {
    // The second native create is rejected by the runtime: the orchestrator
    // is bound, the builder failed and the guardian was never started. The
    // Core derives the operation status `partial` from those steps.
    const env = await startCoreEnv({ failAtCall: 2 });
    try {
      const project = await callWith(env.baseUrl, env.token, "POST", "/v1/projects", {
        root: env.workspace,
        name: "gui-partial-bound",
      });
      const projectId = project.body.project.projectId;
      const created = await callWith(
        env.baseUrl,
        env.token,
        "POST",
        `/v1/projects/${projectId}/initializations`,
        { mode: "team", client_request_id: "gui-parity-partial-bound" },
      );
      expect(created.status).toBe(201);
      expect(created.body.operation.status).toBe("partial");

      // The GUI reads the same Core through its own reader.
      const view = await readTeamStatus({ projectId, runDir: env.runDir });
      expect(view.operationStatus).toBe("partial");
      expect(view.state).toBe("partial");
      expect(view.roles.find((role) => role.role === "orchestrator")?.state).toBe("bound");
      expect(view.roles.find((role) => role.role === "builder")?.state).toBe("failed");

      // The CLI renders the same read model with the same renderer.
      const lines: string[] = [];
      await commands.status(
        { client: cliClient(env), stdout: (text) => lines.push(text) },
        { projectId, format: "text" },
      );
      const cliText = lines.join("\n");
      expect(cliText).toBe(renderStatusView(view).trimEnd());
      expect(cliText).toContain("state: partial");
    } finally {
      await closeCoreEnv(env);
    }
  });

  it("renders the same text for a partial operation without a bound role", async () => {
    // The first native create is rejected by the runtime. The Core records
    // the confirmed failure of the orchestrator and writes the operation
    // status `partial` before it derives the final status; a Core that stops
    // in that window leaves exactly this state behind: a partial operation
    // whose roles are none of them bound.
    const env = await startCoreEnv({ failAtCall: 1 });
    try {
      const project = await callWith(env.baseUrl, env.token, "POST", "/v1/projects", {
        root: env.workspace,
        name: "gui-partial-unbound",
      });
      const projectId = project.body.project.projectId;
      const created = await callWith(
        env.baseUrl,
        env.token,
        "POST",
        `/v1/projects/${projectId}/initializations`,
        { mode: "team", client_request_id: "gui-parity-partial-unbound" },
      );
      expect(created.status).toBe(201);
      const operationId = created.body.operation.operationId;

      // The Core records the confirmed failure of the orchestrator itself: the
      // step is `explicitly_failed` and the operation is `partial` until the
      // final status is derived. The store is frozen in that persisted state
      // (the state a Core leaves behind when it stops in that window), so the
      // partial operation has no bound role at all.
      expect(created.body.operation.steps[0].status).toBe("explicitly_failed");
      env.store.setOperationStatus({
        operationId,
        status: "partial",
        executionEpoch: env.core.executionEpoch,
      });
      env.store.updateInstanceStatus(projectId, "partial");

      // The GUI reads the same Core through its own reader.
      const view = await readTeamStatus({ projectId, runDir: env.runDir });
      expect(view.operationStatus).toBe("partial");
      expect(view.roles.every((role) => role.state !== "bound")).toBe(true);
      expect(view.state).toBe("failed");

      // The CLI renders the same read model with the same renderer.
      const lines: string[] = [];
      await commands.status(
        { client: cliClient(env), stdout: (text) => lines.push(text) },
        { projectId, format: "text" },
      );
      const cliText = lines.join("\n");
      expect(cliText).toBe(renderStatusView(view).trimEnd());
      expect(cliText).toContain("state: failed");
      expect(cliText).toContain("(partial)");
    } finally {
      await closeCoreEnv(env);
    }
  });
});

/**
 * The words of the desktop panel and the words of the web panel.
 *
 * §10.1 of the specification names the places where the two panels have to
 * say the same thing: the bar on the top, the timeline, the table of the
 * dispatches, the legend, the two names of every role, the card of a role
 * and the titles of the cards of the work orders and of the receipts.
 *
 * The web panel is not in this repository, so the check is made in two
 * parts: the words that the **view model** decides are compared with the
 * words of the web panel one by one, and the words that the **view** writes
 * are checked in the source of the view — the repository has no DOM test
 * bed, and the pixels are checked by the owner in the real Desktop.
 */
describe("integration: the desktop panel says the words of the web panel", () => {
  const here = dirname(fileURLToPath(import.meta.url));

  /** The source of the view of the panel. */
  const panelSource = readFileSync(
    join(here, "..", "..", "plugins", "maef-desktop-panel", "src", "panel.tsx"),
    "utf8",
  );

  /** A snapshot of a run, as the host writes it. */
  function snapshotOfRun(): Record<string, unknown> {
    return {
      schema_version: "0.2.0",
      run_id: "run_parity",
      written_at: "2026-11-19T10:00:00.000Z",
      run: {
        state: "active",
        task_ref: "B1-S1-Q",
        project_ref: "proj-1",
        started_at: "2026-11-19T09:00:00.000Z",
        deadline_at: "2026-11-19T12:00:00.000Z",
        updated_at: "2026-11-19T10:00:00.000Z",
        budget: { total: 8, reserved: 1, consumed: 3 },
      },
      dispatches: [
        {
          seq: 1,
          source: "contract",
          target_role: "orchestrator",
          status: "completed",
          message_key: "msg_1",
          dispatch_id: "dsp_1",
          created_at: "2026-11-19T09:00:00.000Z",
          budget_cost: 1,
          intent_ref: "int_1",
          report_ref: null,
        },
        {
          seq: 2,
          source: "orchestrator",
          target_role: "builder",
          status: "completed",
          message_key: "msg_2",
          dispatch_id: "dsp_2",
          created_at: "2026-11-19T09:10:00.000Z",
          budget_cost: 1,
          intent_ref: "int_2",
          report_ref: "rpt_1",
        },
      ],
      reports: [
        {
          role: "builder",
          outcome: "delivered",
          report_id: "rpt_1",
          summary: "the builder did the work",
          artifacts: ["packages/maef-gui/src/progress-view.ts"],
          findings: ["one finding of the builder"],
        },
      ],
      pauses: [],
      events: [
        {
          seq: 1,
          kind: "run.started",
          detail: JSON.stringify({ run_id: "run_parity", budget_total: 8 }),
          created_at: "2026-11-19T09:00:00.000Z",
        },
        {
          seq: 2,
          kind: "dispatch.sent",
          detail: JSON.stringify({
            dispatch_id: "dsp_1",
            target_role: "orchestrator",
            message_key: "msg_1234abcd5678",
          }),
          created_at: "2026-11-19T09:01:00.000Z",
        },
        {
          seq: 3,
          kind: "intent.accepted",
          detail: JSON.stringify({ dispatch_id: "dsp_1", decision: "dispatch" }),
          created_at: "2026-11-19T09:05:00.000Z",
        },
        {
          seq: 4,
          kind: "report.accepted",
          detail: JSON.stringify({ dispatch_id: "dsp_2", role: "builder", outcome: "delivered" }),
          created_at: "2026-11-19T09:40:00.000Z",
        },
      ],
      intents: [
        {
          decision: "dispatch",
          target_role: "builder",
          reason: "the builder has to do the work",
          instruction: "write the code",
          known_state: "the files are read",
          next_steps: ["the builder writes the code"],
          unknown_effects: ["the build may fail"],
        },
      ],
      sessions: [
        { role: "orchestrator", session_id: "ses_orch", model: "the-model" },
        { role: "builder", session_id: "ses_builder", model: "the-model" },
        { role: "guardian", session_id: "ses_guardian", model: "the-model" },
      ],
      blocked_reason: null,
    };
  }

  const raw = snapshotOfRun();
  const board = (() => {
    const parsed = parseProgressSnapshot(raw);
    if (!parsed.ok) {
      throw new Error(`the snapshot was refused: ${parsed.problems.join("; ")}`);
    }
    return buildProgressBoard(parsed.value);
  })();
  const view = buildPanelView(board, renderProgressBoard(board));

  it("says the words of the bar of the web panel", () => {
    // The bar of the web panel: the title, the budget with its unit and
    // the time of the run, the clock of the panel and the note that the
    // panel only reads.
    expect(panelSource).toContain("MAEF 实时面板");
    expect(panelSource).toContain("只读 · 每 2 秒刷新");
    expect(panelSource).toContain("更新于");
    expect(panelSource).toContain("快照写于");
    expect(view.header.budget.headText).toBe("预算 3/8 次派发 · 用时 3600s");
    // The raw state of the run is shown as it is.
    expect(view.status.raw).toBe("active");
  });

  it("says the words of the timeline of the web panel", () => {
    // One line per moment: the local moment, the point of the web panel and
    // the words of the moment, with the note of it at the end.
    expect(view.timeline).toHaveLength(4);
    expect(view.timeline[0]?.momentText).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(view.timeline[0]?.label).toBe("运行开始");
    expect(view.timeline[0]?.detail).toBe("预算 8 次派发");
    expect(view.timeline[1]?.label).toBe("宿主把这一轮任务发给 摩根 Morgan");
    expect(view.timeline[1]?.detail).toBe("消息键 msg_1234abcd…");
    // The point of the web panel stands between the moment and the words.
    expect(panelSource).toContain('const TIMELINE_SEPARATOR = "·";');
    const moment = panelSource.indexOf("{entry.momentText}");
    const separator = panelSource.indexOf("{TIMELINE_SEPARATOR}");
    const words = panelSource.indexOf("{entry.label}");
    expect(separator).toBeGreaterThan(moment);
    expect(words).toBeGreaterThan(separator);
  });

  it("says the words of the table of the dispatches of the web panel", () => {
    // Six columns and no more; the task book of the host has its own name
    // and the roles have the name of the person.
    expect((panelSource.match(/<th\b/g) ?? []).length).toBe(6);
    const headers = ["#", "发给谁", "来自", "状态", "交回", "预算"];
    let at = -1;
    for (const header of headers) {
      const next = panelSource.indexOf(`>${header}</th>`, at + 1);
      expect(next).toBeGreaterThan(at);
      at = next;
    }
    expect(view.dispatchTable[0]?.source).toBe("任务书（宿主）");
    expect(view.dispatchTable[0]?.targetRole).toBe("摩根 Morgan");
    expect(view.dispatchTable[1]?.source).toBe("摩根 Morgan");
    // The moment of a dispatch is in the tooltip of the row and not in a
    // column of its own.
    expect(panelSource).toContain("title={`${row.seq} · ${row.createdAt}`}");
  });

  it("says the words of the legend of the web panel", () => {
    expect(view.legend.lines).toHaveLength(4);
    expect(view.legend.lines[0]).toContain("· 下拉框＝");
    expect(view.legend.lines[1]).toContain("状态：active＝还在跑");
    expect(view.legend.lines[2]).toContain("派发＝宿主和角色之间的一次问答");
    expect(view.legend.lines[3]).toContain("intent＝");
    // The legend names the person and not only the post.
    expect(view.legend.lines.join("\n")).toContain("摩根");
  });

  it("carries the two names of every role", () => {
    // The card of a role carries the name of the person and the post of the
    // web panel; the narrow places carry the short name only.
    expect(view.sessions.map((session) => session.title)).toEqual([
      "摩根 Morgan（编排者 Orchestrator）",
      "利奥 Leo（构建者 Builder）",
      "克莱尔 Claire（监督者 Guardian）",
    ]);
    expect(view.sessions.map((session) => session.shortTitle)).toEqual([
      "摩根 Morgan",
      "利奥 Leo",
      "克莱尔 Claire",
    ]);
    expect(displayNameOf("orchestrator")).toContain("摩根");
    expect(PANEL_ROLE_NAMES.map((entry) => entry.role)).toEqual([
      "orchestrator",
      "builder",
      "guardian",
    ]);
  });

  it("says the words of the card of a role of the web panel", () => {
    // The card carries the identifier of the system, the pill, the session
    // and the line of the model, the count of the messages and the moment
    // of the last update. The two last facts are unknown while the host
    // writes them not, and they are never a zero.
    for (const session of view.sessions) {
      expect(["orchestrator", "builder", "guardian"]).toContain(session.role);
      expect(["派发中", "空闲"]).toContain(session.status.text);
      expect(session.statsText).toContain("模型：the-model");
      expect(session.statsText).toContain("（消息数未知）");
      expect(session.statsText).toContain("（最近更新未知）");
      expect(session.statsText).not.toContain("0 条消息");
    }

    // The two facts of the host make the line of the web panel: the count
    // of the messages and the moment of the last update.
    const withFacts = snapshotOfRun();
    const sessions = withFacts["sessions"] as Record<string, unknown>[];
    sessions[1]!["message_count"] = 12;
    sessions[1]!["updated_at"] = "2026-11-19T10:00:00.000Z";
    const parsed = parseProgressSnapshot(withFacts);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const other = buildProgressBoard(parsed.value);
    const otherView = buildPanelView(other, renderProgressBoard(other));
    expect(otherView.sessions[1]?.statsText).toContain("12 条消息");
    expect(otherView.sessions[1]?.statsText).toMatch(/最近更新 \d{2}:\d{2}:\d{2}/);
  });

  it("writes the titles of the cards of the work orders and of the receipts", () => {
    // The web panel writes "决定 … · 下一步派给 …" over a work order and
    // "… · 结论 …" over a receipt.
    expect(panelSource).toContain("决定 ${intent.decision} · 下一步派给 ${intent.targetRoleFull}");
    expect(panelSource).toContain("${report.roleFull} · 结论 ${report.outcome}");
    expect(panelSource).not.toContain("intent 派工单 ·");
    expect(panelSource).not.toContain("report 回执 ·");
    expect(view.intents[0]?.targetRoleFull).toBe("利奥 Leo（构建者 Builder）");
    expect(view.reports[0]?.roleFull).toBe("利奥 Leo（构建者 Builder）");
  });
});

/**
 * The two views of the desktop panel are one panel (run-23).
 *
 * The panel of the side region may be seen full screen, and there are two
 * ways to it: a layer the plugin draws itself over the window, and a side
 * region that takes the width of the window. Both of them show the **same**
 * component with the **same** poll and the **same** bridge of the main
 * process.
 *
 * The repository has no DOM test bed, so the checks below are checks of the
 * source of the plugin and of the words of the panel. What a reader sees on
 * the screen is checked by the owner in the real Desktop.
 */
describe("integration: the two views of the desktop panel are one panel", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const pluginSrc = join(here, "..", "..", "plugins", "maef-desktop-panel", "src");

  /** The source of a file of the plugin. */
  function sourceOf(name: string): string {
    return readFileSync(join(pluginSrc, name), "utf8");
  }

  /** How many times a text is in a text. */
  function countOf(haystack: string, needle: string): number {
    return haystack.split(needle).length - 1;
  }

  /** The opening tag of the panel of the team. */
  const TAG = "<" + "TeamPanel";

  it("draws the full-screen view with the same panel of the side region", () => {
    const gui = sourceOf("gui.tsx");
    const panel = sourceOf("panel.tsx");
    expect(countOf(panel, "export function TeamPanel(")).toBe(1);
    expect(countOf(panel, TAG)).toBe(1);
    expect(countOf(gui, TAG)).toBe(1);
  });

  it("polls the board once every two seconds in both views", () => {
    const gui = sourceOf("gui.tsx");
    const files = [
      "bridge.ts",
      "contract.ts",
      "core-access.ts",
      "gui.tsx",
      "main.ts",
      "node-fs.ts",
      "panel-controller.ts",
      "panel-view.ts",
      "panel.tsx",
      "progress-read.ts",
      "team-avatars.ts",
    ];
    let polls = 0;
    for (const name of files) polls += countOf(sourceOf(name), "setInterval(");
    expect(polls).toBe(1);
    expect(gui).toContain("}, 2000);");
    expect(countOf(gui, "client.")).toBe(3);
  });

  it("keeps the three agreements of the panel in the two views", () => {
    const gui = sourceOf("gui.tsx");
    const panel = sourceOf("panel.tsx");
    expect(panel).toContain("<select");
    expect(panel).toContain("<option");
    expect(panel).toContain("只读 · 每 2 秒刷新");
    expect(gui).toContain("}, 2000);");
    expect(panel).toContain("title={entry.moment}");
    expect(panel).toContain('"border-radius": "50%"');
    expect(panel).toContain('left: "-22px"');
    expect(sourceOf("panel-view.ts")).toContain("moment.getHours()");
  });
});

