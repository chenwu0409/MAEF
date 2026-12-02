/**
 * The unified start of the package has to say what really happened.
 *
 * The entries of the package bring the Core and the web panel up together:
 * the Core first, the panel second, each one confirmed before the result is
 * written. These checks run the **runtime of the package** on a machine
 * that holds nothing of the person who built it:
 *
 *   - the runtime is copied into a **fake package** of its own, whose Core
 *     and whose panel are **stubs of this test** (they write a discovery
 *     record, they answer a health question, they exit early or they never
 *     answer). The stubs are the processes of the test, so every case is
 *     decided by this test and not by the machine;
 *   - the data root is a directory of the test, in the temporary directory
 *     of the system;
 *   - no model is started, no credential is read, no service of the person
 *     is touched, and no port of the person is used.
 *
 * What is checked here:
 *
 *   - a normal start: both come up, and the result says where they are;
 *   - a second start: the running instances are reused, not started again;
 *   - a port that another program holds: the panel is refused, the other
 *     program is not adopted and is not touched;
 *   - a partial success: the Core is up and the panel is not; the Core
 *     keeps running and the result says so;
 *   - a panel that exits before it is ready, and a panel that never becomes
 *     ready: both are reported with the place of the log, and the record of
 *     this package is cleaned up;
 *   - the panel alone can be stopped and started again;
 *   - the unified stop stops both;
 *   - a record that cannot prove that a process is ours is a **refusal**:
 *     the process of somebody else stays alive.
 */

import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const RUNTIME = join(REPO, "scripts", "pack", "entry", "maef-runtime.mjs");

/**
 * The stub of the Core of the fake package.
 *
 * It writes a discovery record the way the Core does, stays alive, and
 * stops when the package asks it to stop.
 */
const STUB_CLI = `
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
function flag(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}
if (args[0] === "core" && args[1] === "start") {
  const runDir = flag("--run-dir") || path.join(process.env.MAEF_HOME || "", "run");
  fs.mkdirSync(runDir, { recursive: true });
  const record = {
    storeId: "stub-store",
    executionEpoch: "stub-epoch",
    host: "127.0.0.1",
    port: 45999,
    pid: process.pid,
    startedAt: new Date().toISOString(),
    tokenFile: path.join(runDir, "core.token"),
    schemaVersion: 1,
  };
  fs.writeFileSync(path.join(runDir, "core.json"), JSON.stringify(record, null, 2) + "\\n");
  fs.writeFileSync(path.join(runDir, "core.token"), "stub-token\\n");
  setInterval(() => {}, 1000);
} else if (args[0] === "core" && args[1] === "stop") {
  const runDir = flag("--run-dir") || path.join(process.env.MAEF_HOME || "", "run");
  try {
    const record = JSON.parse(fs.readFileSync(path.join(runDir, "core.json"), "utf8"));
    try { process.kill(record.pid); } catch {}
  } catch {}
  process.exit(0);
} else {
  process.exit(0);
}
`;

/**
 * The stub of the web panel of the fake package.
 *
 * The mode decides how the panel behaves: `ready` answers the health
 * question, `exit` goes out at once, `hang` stays alive and never answers.
 */
const STUB_PANEL = `
import http from "node:http";
const port = Number(process.argv[2]);
const mode = process.env.MAEF_STUB_PANEL_MODE || "ready";
if (mode === "exit") {
  process.exit(7);
}
if (mode === "hang") {
  setInterval(() => {}, 1000);
} else {
  const server = http.createServer((request, response) => {
    if (request.url === "/api/health") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({
        panel: "maef-live-panel",
        instance: process.env.MAEF_PANEL_INSTANCE ?? null,
        pid: process.pid,
        port,
        root: null,
      }));
      return;
    }
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    response.end("ok");
  });
  server.listen(port, "127.0.0.1");
}
`;

/** A value of JSON, as the runtime of the package answers it. */
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
/** An answer of the runtime of the package. */
type Json = { [key: string]: JsonValue };

interface Lab {
  /** The root of the fake package. */
  root: string;
  /** The data root of the test. */
  home: string;
  /** The runtime of the fake package. */
  runtime: string;
  /** The port of the web panel. */
  port: number;
  /** Run a command of the runtime and read its answer. */
  run: (command: string, env?: Record<string, string>) => { code: number; json: Json | null; stdout: string; stderr: string };
  /** Stop everything the runtime started. */
  cleanup: () => void;
}

/** A port that nothing holds at this moment. */
function freePort(): Promise<number> {
  return new Promise((done, failed) => {
    const server = net.createServer();
    server.once("error", failed);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => done(port));
    });
  });
}

/** Build a fake package with stubs of its own, and an isolated data root. */
async function makeLab(): Promise<Lab> {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const root = join(tmpdir(), `maef-runtime-lab-${stamp}`);
  const home = join(root, "data-home");
  const app = join(root, "app");
  mkdirSync(join(app, "tools", "maef-runtime"), { recursive: true });
  mkdirSync(join(app, "tools", "maef-web"), { recursive: true });
  mkdirSync(join(app, "packages", "maef-cli", "dist"), { recursive: true });
  mkdirSync(home, { recursive: true });
  mkdirSync(join(home, "core", "run"), { recursive: true });
  copyFileSync(RUNTIME, join(app, "tools", "maef-runtime", "maef-runtime.mjs"));
  writeFileSync(join(app, "packages", "maef-cli", "dist", "cli.js"), STUB_CLI, "utf8");
  writeFileSync(join(app, "tools", "maef-web", "live-panel.mjs"), STUB_PANEL, "utf8");
  const runtime = join(app, "tools", "maef-runtime", "maef-runtime.mjs");
  const port = await freePort();

  const run = (command: string, extraEnv: Record<string, string> = {}) => {
    const result = spawnSync(process.execPath, [runtime, command], {
      encoding: "utf8",
      timeout: 120_000,
      env: {
        ...process.env,
        MAEF_HOME: home,
        MAEF_WORKSPACE: join(root, "workspace"),
        MAEF_PANEL_PORT: String(port),
        MAEF_AUTOMATION: "1",
        MAEF_NO_BROWSER: "1",
        MAEF_PANEL_START_TIMEOUT_MS: "3000",
        // The diagnosis of the test never asks the service of the person
        // of this machine: it is pointed at a port that nothing answers on.
        MAEF_OPENCODE_URL: "http://127.0.0.1:9",
        ...extraEnv,
      },
    });
    let json: Json | null = null;
    try {
      json = JSON.parse(result.stdout);
    } catch {
      json = null;
    }
    return { code: result.status ?? -1, json, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };

  return {
    root,
    home,
    runtime,
    port,
    run,
    cleanup: () => {
      try {
        run("stop");
      } catch {
        // The stop may fail; the fallback below ends what is left.
      }
      for (const name of ["maef-core.pid", "maef-panel.pid"]) {
        const file = join(home, "core", "run", name);
        if (!existsSync(file)) continue;
        try {
          const record = JSON.parse(readFileSync(file, "utf8"));
          process.kill(record.pid);
        } catch {
          // The process may already be gone.
        }
        rmSync(file, { force: true });
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** A process of the test that lives long enough to be a stranger. */
function startStranger(): { pid: number; kill: () => void } {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return {
    pid: child.pid ?? -1,
    kill: () => {
      try {
        process.kill(child.pid ?? -1);
      } catch {
        // The process may already be gone.
      }
    },
  };
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const labs: Lab[] = [];
afterEach(() => {
  while (labs.length > 0) {
    const lab = labs.pop();
    lab?.cleanup();
  }
});

describe("the unified start of the package", () => {
  it(
    "brings the Core and the web panel up, and says where they are",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const start = lab.run("start");
      expect(start.code).toBe(0);
      expect(start.json?.started).toBe(true);
      expect(start.json?.complete).toBe(true);
      expect(start.json?.partial).toBe(false);
      expect(start.json?.core?.status).toBe("running");
      expect(start.json?.panel?.status).toBe("running");
      expect(start.json?.panel?.url).toBe(`http://127.0.0.1:${lab.port}`);
      // An automated run never takes over the screen of the person.
      expect(start.json?.browser?.opened).toBe(false);

      const status = lab.run("status");
      expect(status.code).toBe(0);
      expect(status.json?.core?.running).toBe(true);
      expect(status.json?.panel?.running).toBe(true);
      expect(status.json?.panel?.url).toBe(`http://127.0.0.1:${lab.port}`);
    },
    120_000,
  );

  it(
    "reuses the instances that are already running instead of starting them again",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const first = lab.run("start");
      expect(first.code).toBe(0);
      const second = lab.run("start");
      expect(second.code).toBe(0);
      expect(second.json?.core?.reused).toBe(true);
      expect(second.json?.panel?.reused).toBe(true);
      expect(second.json?.core?.pid).toBe(first.json?.core?.pid);
      expect(second.json?.panel?.pid).toBe(first.json?.panel?.pid);
    },
    120_000,
  );

  it(
    "refuses a port that another program holds, and leaves that program alone",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      let requests = 0;
      const other = net.createServer((socket) => {
        requests += 1;
        socket.destroy();
      });
      await new Promise<void>((done) => other.listen(lab.port, "127.0.0.1", () => done()));
      try {
        const start = lab.run("start");
        expect(start.code).toBe(4);
        expect(start.json?.started).toBe(true);
        expect(start.json?.complete).toBe(false);
        expect(start.json?.partial).toBe(true);
        expect(start.json?.panel?.status).toBe("failed");
        expect(String(start.json?.panel?.reason)).toContain("already in use");
        // The program that holds the port is not our panel: it was never
        // asked whether it is ready, and it was never ended.
        expect(requests).toBe(0);
        const status = lab.run("status");
        expect(status.json?.panel?.running).toBe(false);
        expect(status.json?.core?.running).toBe(true);
      } finally {
        await new Promise<void>((done) => other.close(() => done()));
      }
    },
    120_000,
  );

  it(
    "reports a panel that exits before it is ready, and cleans up its own record",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const start = lab.run("start", { MAEF_STUB_PANEL_MODE: "exit" });
      expect(start.code).toBe(4);
      expect(start.json?.core?.status).toBe("running");
      expect(start.json?.panel?.status).toBe("failed");
      expect(String(start.json?.panel?.reason)).toContain("exited before it was ready");
      expect(String(start.json?.panel?.reason)).toContain("panel.log");
      // The record of this package is removed: it names a process that is
      // gone, and a later start has to be able to start a new one.
      expect(existsSync(join(lab.home, "core", "run", "maef-panel.pid"))).toBe(false);
    },
    120_000,
  );

  it(
    "reports a panel that never becomes ready, and cleans up its own record",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const start = lab.run("start", { MAEF_STUB_PANEL_MODE: "hang" });
      expect(start.code).toBe(4);
      expect(start.json?.panel?.status).toBe("failed");
      expect(String(start.json?.panel?.reason)).toContain("did not become ready");
      expect(String(start.json?.panel?.reason)).toContain("panel.log");
      expect(existsSync(join(lab.home, "core", "run", "maef-panel.pid"))).toBe(false);
    },
    120_000,
  );

  it(
    "keeps the Core running when the panel fails",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const start = lab.run("start", { MAEF_STUB_PANEL_MODE: "exit" });
      expect(start.json?.core?.status).toBe("running");
      const status = lab.run("status");
      expect(status.json?.core?.running).toBe(true);
      // The work that is already running is not aborted, and nothing is
      // rolled back.
      const stop = lab.run("stop");
      expect(stop.code).toBe(0);
    },
    120_000,
  );

  it(
    "stops and starts the web panel on its own, for troubleshooting",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      expect(lab.run("start").code).toBe(0);
      const firstPid = lab.run("status").json?.panel?.pid;
      const stop = lab.run("panel-stop");
      expect(stop.code).toBe(0);
      expect(lab.run("status").json?.panel?.running).toBe(false);
      const again = lab.run("panel");
      expect(again.code).toBe(0);
      expect(again.json?.status).toBe("running");
      expect(lab.run("status").json?.panel?.pid).not.toBe(firstPid);
      // The Core was not touched by the stop and the start of the panel.
      expect(lab.run("status").json?.core?.running).toBe(true);
    },
    120_000,
  );

  it(
    "stops the Core and the web panel together, and nothing else",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const start = lab.run("start");
      const corePid = start.json?.core?.pid;
      const panelPid = start.json?.panel?.pid;
      const stop = lab.run("stop");
      expect(stop.code).toBe(0);
      expect(stop.json?.stopped).toBe(true);
      expect(stop.json?.core?.stopped).toBe(true);
      expect(stop.json?.panel?.stopped).toBe(true);
      await new Promise((done) => setTimeout(done, 500));
      expect(alive(corePid)).toBe(false);
      expect(alive(panelPid)).toBe(false);
      const status = lab.run("status");
      expect(status.json?.core?.running).toBe(false);
      expect(status.json?.panel?.running).toBe(false);
    },
    120_000,
  );

  it(
    "opens the panel for the person, but never in an automated run",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const opened = lab.run("panel-open");
      expect(opened.code).toBe(0);
      expect(opened.json?.opened).toBe(false);
      expect(opened.json?.url).toBe(`http://127.0.0.1:${lab.port}`);
    },
    120_000,
  );
});

describe("a record that cannot prove that a process is ours", () => {
  it(
    "refuses to end the process of a stranger, and keeps the record",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const stranger = startStranger();
      const panelRecord = join(lab.home, "core", "run", "maef-panel.pid");
      writeFileSync(
        panelRecord,
        `${JSON.stringify(
          {
            pid: stranger.pid,
            started_at: new Date().toISOString(),
            start_token: "synthetic-a-moment-of-another-process",
            entry: join(lab.root, "app", "tools", "maef-web", "live-panel.mjs"),
            args: [String(lab.port)],
            log: "the record of an earlier session",
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
      const stop = lab.run("panel-stop");
      expect(stop.code).toBe(3);
      expect(String(stop.json?.refused)).not.toBe("");
      expect(alive(stranger.pid)).toBe(true);
      expect(existsSync(panelRecord)).toBe(true);
      stranger.kill();
    },
    120_000,
  );

  it(
    "refuses to end the process of a stranger when the record has no start time",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const stranger = startStranger();
      const coreRecord = join(lab.home, "core", "run", "maef-core.pid");
      writeFileSync(
        coreRecord,
        `${JSON.stringify(
          {
            pid: stranger.pid,
            start_token: "synthetic-a-moment-of-another-process",
            entry: join(lab.root, "app", "packages", "maef-cli", "dist", "cli.js"),
            args: ["core", "start", "--data-dir", join(lab.home, "core", "data"), "--run-dir", join(lab.home, "core", "run")],
            log: "the record of an earlier session",
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
      const stop = lab.run("stop");
      expect(stop.code).toBe(3);
      expect(String(stop.json?.core?.refused)).not.toBe("");
      expect(alive(stranger.pid)).toBe(true);
      expect(existsSync(coreRecord)).toBe(true);
      stranger.kill();
    },
    120_000,
  );

  it(
    "refuses to end the process of a stranger when the record names another program",
    async () => {
      const lab = await makeLab();
      labs.push(lab);
      const stranger = startStranger();
      const panelRecord = join(lab.home, "core", "run", "maef-panel.pid");
      writeFileSync(
        panelRecord,
        `${JSON.stringify(
          {
            pid: stranger.pid,
            started_at: new Date().toISOString(),
            start_token: "synthetic-a-moment-of-another-process",
            entry: join(lab.root, "app", "packages", "maef-cli", "dist", "cli.js"),
            args: [String(lab.port)],
            log: "the record of an earlier session",
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
      const stop = lab.run("panel-stop");
      expect(stop.code).toBe(3);
      expect(String(stop.json?.refused)).not.toBe("");
      expect(alive(stranger.pid)).toBe(true);
      stranger.kill();
    },
    120_000,
  );
});
