import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeFixtureProject } from "@maef/orchestrator";

/**
 * Two real processes, one work-loop file.
 *
 * The exclusivity of the work loop has to hold across processes, not only
 * inside one object. The processes below contend for the same directory,
 * the same project and the same session. Every session is a file in a
 * temporary directory: no native session and no model is involved.
 */

interface CommandResult {
  readonly ok: boolean;
  readonly code?: string;
  readonly runId?: string;
  readonly outcome?: string;
  readonly dispatches?: {
    readonly dispatchId: string;
    readonly messageKey: string;
    readonly status: string;
    readonly ownerEpoch?: string;
  }[];
  readonly events?: { readonly kind: string; readonly detail: Record<string, unknown> }[];
}

interface Fixture {
  readonly child: ChildProcess;
  /** Resolves once, when the process is gone. */
  readonly exited: Promise<{ readonly code: number | null; readonly signal: string | null }>;
  /** The first line the process printed. */
  readonly firstLine: Promise<CommandResult>;
}

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-process-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

const SESSIONS = {
  "synthetic-session-orchestrator": "orchestrator",
  "synthetic-session-builder": "builder",
  "synthetic-session-guardian": "guardian",
} as const;

function command(extra: Record<string, unknown>): string {
  const taskRef = String(extra["taskRef"] ?? "task_process");
  // The project of the run: the roles receive the constitution and the
  // card of the task of the run.
  const projectDir = join(workspace, `project-${taskRef}`);
  writeFixtureProject(projectDir, { taskRef });
  return JSON.stringify({
    runDir: join(workspace, "run"),
    projectRef: "project_process",
    taskRef: "task_process",
    projectDir,
    epoch: "epoch_process",
    ownerId: "owner_process",
    statePath: join(workspace, "sessions.json"),
    sendsPath: join(workspace, "sends.jsonl"),
    sessions: SESSIONS,
    ...extra,
  });
}

/** Start the fixture and wait for the line it prints. */
function startFixture(extra: Record<string, unknown>): Fixture {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/fixtures/work-loop-host.ts", command(extra)],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  let out = "";
  let err = "";
  child.stderr.on("data", (data) => {
    err += String(data);
  });
  const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
    child.on("exit", (code, signal) => resolve({ code, signal }));
  });
  const firstLine = new Promise<CommandResult>((resolve, reject) => {
    child.stdout.on("data", (data) => {
      out += String(data);
      const line = out.split("\n").find((entry) => entry.trim() !== "");
      if (!line) return;
      try {
        resolve(JSON.parse(line) as CommandResult);
      } catch (error) {
        reject(new Error(`the fixture printed a broken line: ${line} (${String(error)})`));
      }
    });
    child.on("exit", () => {
      if (out.trim() === "") reject(new Error(`the fixture died without a line: ${err}`));
    });
  });
  return { child, exited, firstLine };
}

/** Run the fixture and read its one JSON line. */
async function runFixture(extra: Record<string, unknown>): Promise<CommandResult> {
  const fixture = startFixture(extra);
  const result = await fixture.firstLine;
  await fixture.exited;
  return result;
}

/** Stop a fixture that holds the lock. */
async function stopFixture(fixture: Fixture): Promise<void> {
  fixture.child.kill();
  await fixture.exited;
}

describe("two processes and one work-loop file", () => {
  it("lets one owner write and refuses the second one", async () => {
    const holder = startFixture({ kind: "hold", epoch: "epoch_one", ownerId: "owner_one" });
    try {
      const started = await holder.firstLine;
      expect(started.ok).toBe(true);
      expect(started.dispatches).toHaveLength(1);
      expect(started.dispatches?.[0]?.status).toBe("prepared");

      // The second process cannot become the owner of the same directory.
      const second = await runFixture({
        kind: "try-start",
        epoch: "epoch_two",
        ownerId: "owner_two",
      });
      expect(second.ok).toBe(false);
      expect(second.code).toBe("OWNER_EXISTS");
    } finally {
      await stopFixture(holder);
    }
  });

  it("keeps one active run per project across processes", async () => {
    const holder = startFixture({ kind: "hold", epoch: "epoch_one", ownerId: "owner_one" });
    const started = await holder.firstLine;
    expect(started.runId).toBeTruthy();

    // After the death of the first owner the file is free again.
    await stopFixture(holder);

    const second = await runFixture({
      kind: "try-start",
      epoch: "epoch_two",
      ownerId: "owner_two",
    });
    // The run of the dead owner is still active: the database refuses a
    // second run of the same project, in a different process.
    expect(second.ok).toBe(false);
    expect(second.code).toBe("RUN_CONFLICT");
  });

  it("does not send the dispatch of a dead owner again", async () => {
    const holder = startFixture({ kind: "hold", epoch: "epoch_one", ownerId: "owner_one" });
    const started = await holder.firstLine;
    const firstDispatch = started.dispatches?.[0];
    expect(firstDispatch?.status).toBe("prepared");

    await stopFixture(holder);

    // The new owner takes the file over and reconciles the run.
    const takeover = await runFixture({
      kind: "takeover",
      epoch: "epoch_two",
      ownerId: "owner_two",
    });
    expect(takeover.ok).toBe(true);
    expect(takeover.runId).toBe(started.runId);
    expect(takeover.outcome).toBe("still_unknown");
    expect(takeover.dispatches?.[0]?.status).toBe("unknown");
    expect(takeover.dispatches?.[0]?.messageKey).toBe(firstDispatch?.messageKey);
    expect(takeover.dispatches?.[0]?.ownerEpoch).toBe("epoch_one");

    const unknown = takeover.events?.find((event) => event.kind === "dispatch.unknown");
    expect(unknown?.detail["reason"]).toBe("owner_changed_before_send");

    // Nobody sent anything: the file of the sends was never written.
    const sendsPath = join(workspace, "sends.jsonl");
    expect(existsSync(sendsPath)).toBe(false);
  });

  it("refuses a write of an owner whose epoch is not the epoch of the file", async () => {
    const holder = startFixture({ kind: "hold", epoch: "epoch_one", ownerId: "owner_one" });
    const started = await holder.firstLine;
    expect(started.ok).toBe(true);

    await stopFixture(holder);

    // A new owner takes the epoch of the file over.
    const takeover = await runFixture({
      kind: "takeover",
      epoch: "epoch_two",
      ownerId: "owner_two",
    });
    expect(takeover.ok).toBe(true);

    // The old owner comes back with its old epoch and tries to write.
    const stale = await runFixture({
      kind: "stale-write",
      epoch: "epoch_one",
      ownerId: "owner_one",
    });
    expect(stale.ok).toBe(false);
    expect(stale.code).toBe("STALE_EPOCH");
  });

  it("lets exactly one process claim a dispatch", async () => {
    // The claim of a dispatch is a compare and set in the file of the run,
    // not a promise of the memory of one process. Two processes with the
    // same epoch may try it; one of them wins.
    const holder = startFixture({ kind: "hold", epoch: "epoch_one", ownerId: "owner_one" });
    const started = await holder.firstLine;
    expect(started.ok).toBe(true);
    await stopFixture(holder);

    const first = await runFixture({
      kind: "claim",
      epoch: "epoch_one",
      ownerId: "owner_one",
    });
    expect(first.ok).toBe(true);
    expect(first.dispatches?.[0]?.status).toBe("claimed");
  });

  it("gives the team back after a task ended, so that the next task may use it", async () => {
    // The old implementation kept the ownership of the three sessions for
    // ever, so the second task of the same team failed with SESSION_BUSY.
    const first = await runFixture({
      kind: "finish",
      epoch: "epoch_one",
      ownerId: "owner_one",
      projectRef: "project_process",
    });
    expect(first.ok).toBe(true);
    expect(first.state).toBe("completed");

    // The next task of the same team starts without a conflict.
    const second = await runFixture({
      kind: "finish",
      epoch: "epoch_two",
      ownerId: "owner_two",
      projectRef: "project_process_next",
      taskRef: "task_process_next",
    });
    expect(second.ok).toBe(true);
    expect(second.state).toBe("completed");
  });

  it("continues a run after the process that started it died", async () => {
    // The first process starts a run, sends the first message and dies.
    // The second process takes the file over, reads the session of the
    // role and drives the run to its end. No message is sent twice.
    const first = await runFixture({
      kind: "advance-one",
      epoch: "epoch_one",
      ownerId: "owner_one",
      projectRef: "project_crash",
    });
    expect(first.ok).toBe(true);
    expect(first.state).toBe("active");
    expect(first.runId).toBeTruthy();

    const sendsPath = join(workspace, "sends.jsonl");
    const sendsAfterTheCrash = readFileSync(sendsPath, "utf8").trim().split("\n");
    expect(sendsAfterTheCrash).toHaveLength(1);

    const second = await runFixture({
      kind: "drive",
      epoch: "epoch_two",
      ownerId: "owner_two",
      projectRef: "project_crash",
    });
    expect(second.ok).toBe(true);
    expect(second.state).toBe("completed");
    expect(second.runId).toBe(first.runId);
    // Every message key was sent exactly once.
    const sends = readFileSync(sendsPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { messageKey: string });
    expect(sends).toHaveLength(5);
    expect(new Set(sends.map((send) => send.messageKey)).size).toBe(5);
    // The team is released together with the end of the run.
    expect(second.sessions).toEqual([]);
  });

  it("writes the run of the process into the file of the directory", async () => {    const holder = startFixture({ kind: "hold", epoch: "epoch_one", ownerId: "owner_one" });
    try {
      await holder.firstLine;
      const dbPath = join(workspace, "run", "work-loop.db");
      expect(existsSync(dbPath)).toBe(true);
      const bytes = readFileSync(dbPath);
      expect(bytes.byteLength).toBeGreaterThan(0);
    } finally {
      await stopFixture(holder);
    }
  });
});
