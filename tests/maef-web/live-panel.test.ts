import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const Database = createRequire(import.meta.url)("better-sqlite3");

/**
 * The panel itself, read through its own answers.
 *
 * The panel is a program that answers on a port, so these cases start
 * it against a data root that holds rounds written by hand, and then
 * ask it the questions the owner asked:
 *
 *   - a round that is over must stop the clock at its last record;
 *   - a round that says it runs but has stopped talking must be called
 *     out, not left as "running";
 *   - a round that was never there must be answered as an error, not
 *     with another round;
 *   - a data root that points one level too high must still find the
 *     rounds, and must say which root it reads.
 */

const PANEL = fileURLToPath(new URL("../../tools/maef-web/live-panel.mjs", import.meta.url));

const SCHEMA = `
CREATE TABLE work_loop_runs (
  run_id TEXT PRIMARY KEY, task_ref TEXT NOT NULL, task_input TEXT NOT NULL DEFAULT '',
  project_ref TEXT NOT NULL, project_dir TEXT NOT NULL DEFAULT '', state TEXT NOT NULL,
  budget_total INTEGER NOT NULL DEFAULT 0, budget_reserved INTEGER NOT NULL DEFAULT 0,
  budget_consumed INTEGER NOT NULL DEFAULT 0, started_at TEXT NOT NULL DEFAULT '',
  deadline_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE work_loop_dispatches (
  dispatch_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, seq INTEGER NOT NULL, source TEXT NOT NULL,
  target_role TEXT NOT NULL, target_session_id TEXT NOT NULL DEFAULT '', message_key TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL, intent_ref TEXT, report_ref TEXT,
  budget_cost INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE work_loop_intents (
  run_id TEXT NOT NULL, intent_id TEXT NOT NULL, dispatch_id TEXT, body TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE work_loop_reports (
  run_id TEXT NOT NULL, report_id TEXT NOT NULL, dispatch_id TEXT, role TEXT, body TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE work_loop_pauses ( run_id TEXT NOT NULL, reason TEXT, evidence TEXT, created_at TEXT NOT NULL DEFAULT '' );
CREATE TABLE work_loop_bindings ( run_id TEXT NOT NULL, session_id TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT '' );
CREATE TABLE work_loop_events ( run_id TEXT NOT NULL, seq INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT '' );
`;

function iso(milliseconds: number) {
  return new Date(milliseconds).toISOString();
}

/** Writes one round into the data root, with the records the panel reads. */
function writeRound(root: string, name: string, options: {
  state: string;
  startedAt: number;
  deadlineAt: number;
  lastEventAt: number;
  baseUrl?: string;
  terminal?: { state: string; endedAt: number; resumable?: boolean };
}) {
  const round = join(root, "projects", "proj", "runs", name);
  mkdirSync(join(round, "run"), { recursive: true });
  const db = new Database(join(round, "run", "work-loop.db"));
  db.exec(SCHEMA);
  db.prepare(
    "INSERT INTO work_loop_runs(run_id, task_ref, task_input, project_ref, project_dir, state, budget_total, budget_consumed, started_at, deadline_at, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    `run-${name}`, `REQ-${name}`, "做一件事", "proj", "F:/proj", options.state, 16, 1,
    iso(options.startedAt), iso(options.deadlineAt), iso(options.startedAt), iso(options.lastEventAt),
  );
  db.prepare(
    "INSERT INTO work_loop_dispatches(dispatch_id, run_id, seq, source, target_role, message_key, body, status, budget_cost, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    `d-${name}`, `run-${name}`, 1, "contract", "orchestrator", `k-${name}`, "{}", "completed", 1,
    iso(options.startedAt), iso(options.lastEventAt),
  );
  db.prepare(
    "INSERT INTO work_loop_events(run_id, seq, kind, detail, created_at) VALUES(?,?,?,?,?)",
  ).run(`run-${name}`, 1, "run.started", "{}", iso(options.startedAt));
  db.prepare(
    "INSERT INTO work_loop_events(run_id, seq, kind, detail, created_at) VALUES(?,?,?,?,?)",
  ).run(
    `run-${name}`, 2,
    options.state === "completed" ? "run.completed" : "dispatch.sent",
    JSON.stringify({ dispatch_id: `d-${name}` }),
    iso(options.lastEventAt),
  );
  db.close();
  if (options.terminal) {
    // The row the round writes when it ends: the state it ended in,
    // whether it may go on, and the reason.
    writeFileSync(
      join(round, "terminal-state.json"),
      JSON.stringify(
        {
          schema: "maef.round-terminal/0.1.0",
          run_id: `run-${name}`,
          state: options.terminal.state,
          who_stopped: "the process of the round was lost",
          resumable: options.terminal.resumable !== false,
          reason: "MAEFRUN-WKL-001",
          detail: "the run of the round was still active when the round ended",
          ended_at: iso(options.terminal.endedAt),
          source: "run",
          default_action: "continue_the_same_round",
        },
        null,
        2,
      ),
      "utf8",
    );
  }
  if (options.baseUrl) {
    mkdirSync(join(round, "materials", "config"), { recursive: true });
    writeFileSync(
      join(round, "materials", "config", "work-loop.config.json"),
      JSON.stringify({ base_url: options.baseUrl }),
      "utf8",
    );
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForPanel(port: number, deadlineMs = 30_000): Promise<void> {
  const started = Date.now();
  for (;;) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return;
    } catch {
      /* the panel is not up yet */
    }
    if (Date.now() - started > deadlineMs) throw new Error("the panel did not start");
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

describe("the live panel, read through its own answers", () => {
  it("tells the truth about a round that is over, a round that is stuck, and a round that was never there", async () => {
    const root = mkdtempSync(join(tmpdir(), "maef-panel-"));
    const panelPort = await freePort();
    const livePort = await freePort();
    const deadPort = await freePort();
    const now = Date.now();

    writeRound(root, "run-done", {
      state: "completed",
      startedAt: now - 971_000,
      deadlineAt: now - 971_000 + 10_800_000,
      lastEventAt: now,
    });
    writeRound(root, "run-live", {
      state: "active",
      startedAt: now - 60_000,
      deadlineAt: now - 60_000 + 10_800_000,
      lastEventAt: now - 5_000,
      baseUrl: `http://127.0.0.1:${livePort}`,
    });
    writeRound(root, "run-stuck", {
      state: "active",
      startedAt: now - 6 * 3_600_000,
      deadlineAt: now - 3_600_000,
      lastEventAt: now - 5 * 3_600_000,
      baseUrl: `http://127.0.0.1:${deadPort}`,
    });
    // A round that ended with its process lost: the ledger still says
    // `active`, and the round wrote a terminal row of its own.
    writeRound(root, "run-lost", {
      state: "active",
      startedAt: now - 6 * 3_600_000,
      deadlineAt: now - 3_600_000,
      lastEventAt: now - 5 * 3_600_000,
      baseUrl: `http://127.0.0.1:${deadPort}`,
      terminal: { state: "lost", endedAt: now - 5 * 3_600_000 + 6_000 },
    });

    // The listener of the live round: the panel asks its port whether the
    // process of the round is still there.
    const live = createServer();
    await new Promise<void>((resolve) => live.listen(livePort, "127.0.0.1", () => resolve()));

    const panel = spawn(process.execPath, [PANEL, String(panelPort)], {
      env: { ...process.env, MAEF_PANEL_ROOT: root, MAEF_PANEL_TEMP_ROOT: join(root, "temp") },
      stdio: "ignore",
    });
    try {
      await waitForPanel(panelPort);

      const health = await (await fetch(`http://127.0.0.1:${panelPort}/api/health`)).json();
      // The root pointed one level too high: the panel goes down into
      // the projects directory and says so.
      expect(health.rootAdjusted).toBe(true);
      expect(health.root.replace(/\\/g, "/")).toContain("/projects");

      const list = await (await fetch(`http://127.0.0.1:${panelPort}/api/state`)).json();
      expect(list.roundCount).toBe(4);

      const done = await (
        await fetch(`http://127.0.0.1:${panelPort}/api/state?round=proj/run-done`)
      ).json();
      expect(done.round.status).toBe("completed");
      expect(done.round.terminal).toBe(true);
      // Sixteen minutes, not the time since it started.
      expect(done.round.elapsedMs).toBeGreaterThan(970_000);
      expect(done.round.elapsedMs).toBeLessThan(972_000);
      expect(done.round.limitMs).toBe(10_800_000);
      expect(done.round.overDeadline).toBe(false);

      const liveState = await (
        await fetch(`http://127.0.0.1:${panelPort}/api/state?round=proj/run-live`)
      ).json();
      expect(liveState.round.status).toBe("active");
      expect(liveState.round.alive).toBe(true);
      expect(liveState.round.elapsedMs).toBeGreaterThan(59_000);

      const stuck = await (
        await fetch(`http://127.0.0.1:${panelPort}/api/state?round=proj/run-stuck`)
      ).json();
      expect(stuck.round.status).toBe("stuck");
      expect(stuck.round.label).toBe("疑似卡住");
      expect(stuck.round.overDeadline).toBe(true);
      // The clock of a stuck round stops at its last record.
      expect(stuck.round.elapsedMs).toBeLessThanOrEqual(3 * 3_600_000);
      expect(stuck.round.sentence).toContain("疑似卡住");

      // A round that ended with its process lost is not suspected stuck:
      // the row it wrote says so, and it says the round may go on.
      const lost = await (
        await fetch(`http://127.0.0.1:${panelPort}/api/state?round=proj/run-lost`)
      ).json();
      expect(lost.round.status).toBe("lost");
      expect(lost.round.label).toBe("已中断（可续）");
      expect(lost.round.terminal).toBe(true);
      expect(lost.round.resumable).toBe(true);
      expect(lost.round.sentence).not.toContain("疑似卡住");
      expect(lost.round.sentence).toContain("它可以接着跑。");

      // The two tables are the round that is selected, and only it.
      expect(stuck.businessOverview.requirements).toHaveLength(1);
      expect(stuck.businessOverview.round).toBe("run-stuck");
      expect(stuck.businessOverview.inputCount).toBe(1);
      expect(done.businessOverview.round).toBe("run-done");

      // A round that was never there is an error of its own.
      const missing = await fetch(`http://127.0.0.1:${panelPort}/api/state?round=proj/no-such-round`);
      expect(missing.status).toBe(404);
      const body = await missing.json();
      expect(body.error).toContain("no-such-round");
      expect(body.round).toBeNull();

      // The page itself carries the rules of the panel.
      const page = await (await fetch(`http://127.0.0.1:${panelPort}/`)).text();
      expect(page).toContain("escapeHtml");
      expect(page).toContain("formatStamp");
    } finally {
      panel.kill();
      live.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
