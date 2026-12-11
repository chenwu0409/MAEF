/**
 * The counterexamples of the residual fix of the executor of run-02.
 *
 * The file holds the counterexamples that the independent review of the
 * executor asked for:
 *
 * - E3-a: a start that fails is a recorded failure. The receiver of the
 *   failure of the spawn is installed **before** the process id is read, a
 *   start without a process id never throws and never leaves an unhandled
 *   error of Node behind. The counterexample uses the real `spawn` of Node,
 *   because the behaviour that matters (no process id, then an asynchronous
 *   error) is the behaviour of Node itself.
 * - E3-b: a timeout is irreversible. An exit with the code 0 that arrives
 *   after the deadline is the exit of the cleanup and not a success.
 * - E4: the chain of the paths of the ledger is verified before the first
 *   write of the run. A root, an ancestor, a directory or a file of the
 *   ledger that is a link, and a ledger that is damaged, are refusals; the
 *   run never deletes the ledger and never writes outside of the place that
 *   was verified.
 * - E5: a broken file, the message of an exception of the operating system
 *   and the output of the command line never repeat the text that caused
 *   them. The fixed code of the problem and the step are enough.
 *
 * Every counterexample is written against the real code of the runner: the
 * stand-ins replace the processes and the answers of the runtime, never the
 * logic that is under test.
 */
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  APPROVED_CREDENTIAL_ENV,
  APPROVAL_SCOPE,
  ATTEMPT_LEDGER_NAME,
  CORE_PORT,
  MODEL_ID,
  NATIVE_BINARY,
  NATIVE_BINARY_SHA256,
  PROVIDER_ID,
  REQUIRED_ACCEPTED_RISKS,
  REQUIRED_DEPENDENCY_EXCEPTION,
  RUN_ID,
  SAFETY_CODES,
} from "../../scripts/three-role-run-02/lib/contract.mjs";
import {
  awaitSpawnFailure,
  fileDigest,
  startChild,
  verifyNativeInstallation,
} from "../../scripts/three-role-run-02/lib/lifecycle.mjs";
import {
  executeRun,
  fixedScopeFacts,
  packageDigest,
  readApproval,
  runChildToCompletion,
  safeReason,
  validatePackage,
} from "../../scripts/three-role-run-02/lib/run-02-runner.mjs";
import {
  reserveAttempt,
  verifyLedgerTarget,
  writeEvidenceFile,
} from "../../scripts/three-role-run-02/lib/workspace.mjs";
import { runPathsWithMaterials } from "./materialize.js";

const REPO_ROOT = resolve(__dirname, "..", "..");
const RUN_PATHS = runPathsWithMaterials(REPO_ROOT);
const PACKAGE_CONFIG = JSON.parse(readFileSync(RUN_PATHS.configFile, "utf8"));
const PACKAGE_DIGEST = packageDigest(RUN_PATHS);
const SCOPE_FACTS = fixedScopeFacts(RUN_PATHS, PACKAGE_CONFIG);
const CLI_FILE = resolve(REPO_ROOT, "scripts", "three-role-run-02", "run-02.mjs");

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-run-02-residual-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

/** A stand-in for a child process. */
class FakeChild extends EventEmitter {
  pid: number;
  stdout = new PassThrough();
  stderr = new PassThrough();

  constructor(pid: number) {
    super();
    this.pid = pid;
  }
}

/**
 * A stand-in for a child that never got a process id.
 *
 * This is the shape that Node produces when the command does not exist: the
 * object exists, the process id does not and the failure arrives later.
 */
class FakeChildWithoutPid extends EventEmitter {
  pid: undefined = undefined;
  stdout = new PassThrough();
  stderr = new PassThrough();
}

/**
 * The stand-in of the processes of the run.
 *
 * The stand-in keeps the birth time of every process that it starts, so
 * that the identity check of the runner can be exercised, and it records
 * every kill, so that a kill of a process that already exited is visible.
 */
function fakeSpawnPlan(options: {
  runDir: string;
  workLoopExit?: number;
  workLoopStdout?: string;
  workLoopNeverExits?: boolean;
}) {
  const calls: Array<{ command: string; args: string[]; env: Record<string, string> }> = [];
  const kills: number[] = [];
  const alive = new Set<number>();
  const birthTimes = new Map<number, string>();
  let nextPid = 5100;
  const spawnImpl = (command: string, args: string[], options2: { env: Record<string, string> }) => {
    calls.push({ command, args: [...args], env: options2?.env ?? {} });
    const child = new FakeChild(nextPid);
    nextPid += 1;
    alive.add(child.pid);
    birthTimes.set(child.pid, `2026-11-18T00:00:00.${String(child.pid).padStart(3, "0")}Z`);
    if (args.includes("core")) {
      // The Core writes its discovery record when it starts.
      mkdirSync(options.runDir, { recursive: true });
      writeFileSync(
        join(options.runDir, "core.json"),
        JSON.stringify({
          storeId: "store-test",
          executionEpoch: "epoch-test",
          host: "127.0.0.1",
          port: CORE_PORT,
          pid: child.pid,
          startedAt: new Date().toISOString(),
          tokenFile: join(options.runDir, "core.token"),
          schemaVersion: 1,
        }),
        "utf8",
      );
    }
    if (args.includes("work-loop")) {
      if (options.workLoopStdout !== undefined) child.stdout.write(options.workLoopStdout);
      if (options.workLoopNeverExits !== true) {
        setTimeout(() => {
          alive.delete(child.pid);
          child.emit("exit", options.workLoopExit ?? 0, null);
        }, 5);
      }
    }
    return child;
  };
  const aliveImpl = (pid: number) => {
    if (!alive.has(pid)) {
      const error = new Error("no such process");
      (error as unknown as { code: string }).code = "ESRCH";
      throw error;
    }
  };
  const killImpl = (pid: number) => {
    kills.push(pid);
    alive.delete(pid);
  };
  const birthTimeImpl = (pid: number) => birthTimes.get(pid) ?? null;
  return { calls, kills, alive, birthTimes, spawnImpl, aliveImpl, killImpl, birthTimeImpl };
}

/**
 * A stand-in whose start of one phase fails.
 *
 * The phase is named by a piece of the command line. The stand-in returns a
 * child without a process id and reports the failure of the spawn later,
 * exactly like Node does.
 */
function spawnPlanWithFailingPhase(failOn: string, errorCode: string | null) {
  const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
  const failing = {
    ...fake,
    spawnImpl: (command: string, args: string[], options2: { env: Record<string, string> }) => {
      if (!args.some((entry) => entry.includes(failOn))) {
        return fake.spawnImpl(command, args, options2);
      }
      const child = new FakeChildWithoutPid();
      setTimeout(() => {
        const error = new Error("synthetic-fictional-secret-of-the-spawn-abcdef");
        if (errorCode !== null) {
          (error as unknown as { code: string }).code = errorCode;
        }
        child.emit("error", error);
      }, 5);
      return child;
    },
  };
  return failing;
}

/** An approval record that is complete. */
function approvalRecord(overrides: Record<string, unknown> = {}, now = Date.now()) {
  return {
    scope: APPROVAL_SCOPE,
    status: "approved",
    approved_by: "owner-of-the-run",
    approved_at: new Date(now - 60_000).toISOString(),
    expires_at: new Date(now + 3_600_000).toISOString(),
    answer_source: "the written answer of the owner in the review of this run",
    package_digest: PACKAGE_DIGEST,
    scope_facts: SCOPE_FACTS,
    accepted_risks: [...REQUIRED_ACCEPTED_RISKS],
    accepted_dependency_exception: REQUIRED_DEPENDENCY_EXCEPTION,
    ...overrides,
  };
}

function writeApproval(overrides: Record<string, unknown> = {}, now = Date.now()): string {
  const file = join(workspace, "approval.json");
  writeFileSync(file, JSON.stringify(approvalRecord(overrides, now), null, 2), "utf8");
  return file;
}

/**
 * The dependencies of a run with stand-ins.
 *
 * The liveness probe, the kill and the birth time come from the stand-in of
 * the processes: a process that the stand-in killed is not alive any more,
 * so that the cleanup of the runner does not wait for an exit that the
 * stand-in never reports.
 *
 * The installation of the runtime is stood in for as well: the runner reads
 * its bytes before the first write and before the first process, and a
 * machine that does not have that installation (a build machine, a runner)
 * cannot show it. The stand-in says that the installation is there and that
 * its bytes have the digest that the contract fixes. The cases that
 * exercise a missing, an unreadable or a different installation replace
 * this stand-in themselves.
 */
function standInDeps(
  fake: { spawnImpl: unknown; aliveImpl?: unknown; killImpl?: unknown; birthTimeImpl?: unknown },
  extra: Record<string, unknown> = {},
) {
  return {
    spawnImpl: fake.spawnImpl as never,
    aliveImpl: (fake.aliveImpl ?? (() => {})) as never,
    killImpl: (fake.killImpl ?? (() => {})) as never,
    birthTimeImpl: (fake.birthTimeImpl ?? (() => "2026-11-18T00:00:00.000Z")) as never,
    statImpl: (() => ({ isFile: () => true })) as never,
    digestImpl: (() => NATIVE_BINARY_SHA256) as never,
    fetchImpl: (async () => ({
      status: 200,
      json: async () => ({ data: [{ providerID: PROVIDER_ID, id: MODEL_ID, status: "active", enabled: true }] }),
    })) as never,
    execFileImpl: (async () => ({ stdout: "" })) as never,
    portFree: async () => true,
    waitPortReleased: async () => ({ released: true }),
    now: () => Date.now(),
    workspaceRoot: workspace,
    projectDir: join(workspace, "project"),
    instanceDataDir: join(workspace, "instance-data"),
    ledgerDir: join(workspace, "attempt-ledger"),
    spawnFailureWaitMs: 500,
    ...extra,
  };
}

/** The paths of a run that writes into the temporary directory of the test. */
function standInPaths(overrides: Record<string, string> = {}) {
  return {
    ...RUN_PATHS,
    runDir: join(workspace, "run"),
    evidenceDir: join(workspace, "evidence"),
    coreDataDir: join(workspace, "core-data"),
    ...overrides,
  };
}

describe("E3-a: a start that fails is a recorded failure", () => {
  it("installs the receiver of the failure before it reads the process id", async () => {
    // The real `spawn` of Node: the command does not exist, so there is no
    // process id and the failure arrives in a later tick.
    const started = startChild({
      command: resolve(workspace, "no-such-binary-xyz.exe"),
      args: [],
      env: { PATH: process.env.PATH ?? "" },
      cwd: workspace,
    });
    // The start did not throw and it did not produce a process id.
    expect(started.pid).toBeNull();
    expect(started.startFailed).toBe(true);
    // The failure arrives later and it is reported with a fixed code.
    const outcome = await awaitSpawnFailure(started, { waitMs: 3000 });
    expect(outcome.arrived).toBe(true);
    expect(outcome.code).toBe(SAFETY_CODES.spawn_enoent);
    // The message of the operating system is not kept anywhere.
    expect((started as unknown as Record<string, unknown>).spawnError).toBeUndefined();
    expect(JSON.stringify(started.spawnErrorCode)).not.toContain("ENOENT");
  });

  it("reports a start without a process id when the failure never arrives", async () => {
    const child = new FakeChildWithoutPid();
    const started = startChild({
      command: "whatever",
      args: [],
      env: {},
      cwd: workspace,
      spawnImpl: (() => child) as never,
    });
    expect(started.startFailed).toBe(true);
    const outcome = await awaitSpawnFailure(started, { waitMs: 20 });
    expect(outcome.arrived).toBe(false);
    expect(outcome.code).toBe(SAFETY_CODES.spawn_no_process_id);
  });

  it("records a failed start of the instance and leaves no process behind", async () => {
    const approvalFile = writeApproval();
    const fake = spawnPlanWithFailingPhase("serve", "ENOENT");
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.ok).toBe(false);
    const step = result.steps.find((entry: { name: string }) => entry.name === "start_instance");
    expect(step).toBeDefined();
    expect(step.ok).toBe(false);
    expect(step.detail).toContain(SAFETY_CODES.spawn_enoent);
    // The text of the failure of the spawn is never repeated.
    expect(JSON.stringify(result)).not.toContain("synthetic-fictional-secret-of-the-spawn");
    // Nothing was started, so nothing had to be stopped.
    expect(result.steps.map((entry: { name: string }) => entry.name)).not.toContain("stop_core");
  });

  it("records a failed start of the Core and stops the instance that it did start", async () => {
    const approvalFile = writeApproval();
    const fake = spawnPlanWithFailingPhase("core", "ENOENT");
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.ok).toBe(false);
    const names = result.steps.map((entry: { name: string }) => entry.name);
    expect(names).toContain("start_instance");
    expect(names).toContain("start_core");
    const coreStep = result.steps.find((entry: { name: string }) => entry.name === "start_core");
    expect(coreStep.ok).toBe(false);
    expect(coreStep.detail).toContain(SAFETY_CODES.spawn_enoent);
    // The instance that was started before the failure is stopped.
    expect(names).toContain("stop_instance");
    const stopInstance = result.steps.find((entry: { name: string }) => entry.name === "stop_instance");
    expect(stopInstance.ok).toBe(true);
  });

  it("records a failed start of the work loop without an unhandled error", async () => {
    const approvalFile = writeApproval();
    const fake = spawnPlanWithFailingPhase("work-loop", null);
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.ok).toBe(false);
    const step = result.steps.find((entry: { name: string }) => entry.name === "run_work_loop");
    expect(step.ok).toBe(false);
    expect(step.detail).toContain(SAFETY_CODES.spawn_async_error);
    expect(JSON.stringify(result)).not.toContain("synthetic-fictional-secret-of-the-spawn");
  });
});

describe("E3-b: a timeout is irreversible", () => {
  const BIRTH_TIME = "2026-11-18T00:00:00.000Z";

  function startedChild(pid: number) {
    const child = new FakeChild(pid);
    return { child, started: { pid, birthTime: BIRTH_TIME, child } };
  }

  it("keeps the timeout when the child exits with the code 0 after the deadline", async () => {
    const { child, started } = startedChild(6001);
    const promise = runChildToCompletion({
      started,
      timeoutMs: 50,
      exitWaitMs: 5000,
      killImpl: () => {},
      aliveImpl: () => {},
      birthTimeImpl: () => BIRTH_TIME,
    });
    // The deadline passes and the runner stops the child.
    await new Promise((resolve2) => setTimeout(resolve2, 300));
    child.emit("exit", 0, null);
    const result = await promise;
    expect(result.code).toBe(0);
    expect(result.exitConfirmed).toBe(true);
    // The exit with the code 0 does not clear the timeout.
    expect(result.timedOut).toBe(true);
  });

  it("keeps the timeout when the child exits with another code after the deadline", async () => {
    const { child, started } = startedChild(6002);
    const promise = runChildToCompletion({
      started,
      timeoutMs: 50,
      exitWaitMs: 5000,
      killImpl: () => {},
      aliveImpl: () => {},
      birthTimeImpl: () => BIRTH_TIME,
    });
    await new Promise((resolve2) => setTimeout(resolve2, 300));
    child.emit("exit", 3, null);
    const result = await promise;
    expect(result.code).toBe(3);
    expect(result.timedOut).toBe(true);
  });

  it("says that no exit was confirmed when the child never exits", async () => {
    const { started } = startedChild(6003);
    const result = await runChildToCompletion({
      started,
      timeoutMs: 50,
      exitWaitMs: 100,
      killImpl: () => {},
      aliveImpl: () => {},
      birthTimeImpl: () => BIRTH_TIME,
    });
    expect(result.timedOut).toBe(true);
    expect(result.exitConfirmed).toBe(false);
    expect(result.code).toBeNull();
  });

  it("does not call an exit before the deadline a timeout", async () => {
    const { child, started } = startedChild(6004);
    const promise = runChildToCompletion({
      started,
      timeoutMs: 5000,
      exitWaitMs: 100,
      killImpl: () => {},
      aliveImpl: () => {},
      birthTimeImpl: () => BIRTH_TIME,
    });
    child.emit("exit", 0, null);
    const result = await promise;
    expect(result.timedOut).toBe(false);
    expect(result.exitConfirmed).toBe(true);
    expect(result.code).toBe(0);
  });

  it("reports the timeout of the work loop as a failure of the run", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run"), workLoopNeverExits: true });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, { wallClockMs: 60, exitWaitMs: 200 }),
    });
    expect(result.ok).toBe(false);
    const step = result.steps.find((entry: { name: string }) => entry.name === "run_work_loop");
    expect(step.ok).toBe(false);
    expect(step.detail).toMatch(/timeout/);
  });
});

describe("E4: the chain of the paths of the ledger is verified before the first write", () => {
  it("refuses a root of the run that is a link and writes nothing outside of it", async () => {
    const outside = join(workspace, "outside-root");
    mkdirSync(outside, { recursive: true });
    const linkedRoot = join(workspace, "linked-root");
    symlinkSync(outside, linkedRoot, "junction");
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, {
        workspaceRoot: linkedRoot,
        projectDir: join(linkedRoot, "project"),
        instanceDataDir: join(linkedRoot, "instance-data"),
        ledgerDir: join(linkedRoot, "attempt-ledger"),
      }),
    });
    expect(result.ok).toBe(false);
    expect(result.refused).toBe(true);
    const step = result.steps.find((entry: { name: string }) => entry.name === "check_attempt");
    expect(step.ok).toBe(false);
    expect(step.detail).toContain(SAFETY_CODES.path_policy);
    // Nothing was written through the link.
    expect(readdirSync(outside)).toEqual([]);
  });

  it("refuses a root whose ancestor is a link", () => {
    const outside = join(workspace, "outside-ancestor");
    mkdirSync(outside, { recursive: true });
    const linkedAncestor = join(workspace, "linked-ancestor");
    symlinkSync(outside, linkedAncestor, "junction");
    const root = join(linkedAncestor, "root");
    const verdict = verifyLedgerTarget({
      root,
      dir: join(root, "attempt-ledger"),
      name: ATTEMPT_LEDGER_NAME,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.code).toBe(SAFETY_CODES.path_policy);
    expect(readdirSync(outside)).toEqual([]);
  });

  it("refuses a directory of the ledger that is a link", () => {
    const outside = join(workspace, "outside-ledger");
    mkdirSync(outside, { recursive: true });
    const linkedLedger = join(workspace, "linked-ledger");
    symlinkSync(outside, linkedLedger, "junction");
    const verdict = verifyLedgerTarget({
      root: workspace,
      dir: linkedLedger,
      name: ATTEMPT_LEDGER_NAME,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.code).toBe(SAFETY_CODES.path_policy);
    expect(readdirSync(outside)).toEqual([]);
  });

  it("refuses a file of the ledger that is a link", () => {
    const outside = join(workspace, "outside-file.json");
    writeFileSync(outside, JSON.stringify({ scope: APPROVAL_SCOPE }), "utf8");
    const dir = join(workspace, "attempt-ledger");
    mkdirSync(dir, { recursive: true });
    symlinkSync(outside, join(dir, ATTEMPT_LEDGER_NAME), "junction");
    const verdict = verifyLedgerTarget({
      root: workspace,
      dir,
      name: ATTEMPT_LEDGER_NAME,
    });
    expect(verdict.ok).toBe(false);
    // The chain of the file of the ledger is refused before the file itself
    // is inspected, so the code of the path policy is reported.
    expect([SAFETY_CODES.path_policy, SAFETY_CODES.ledger_path]).toContain(verdict.code);
    // The file that the link points at is never written through the link.
    expect(readFileSync(outside, "utf8")).toBe(JSON.stringify({ scope: APPROVAL_SCOPE }));
  });

  it("refuses a damaged ledger and never deletes it and never resets it", () => {
    const dir = join(workspace, "attempt-ledger");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, ATTEMPT_LEDGER_NAME);
    const damaged = `{"scope": "${APPROVAL_SCOPE}", "approved_by": synthetic-`;
    writeFileSync(file, damaged, "utf8");
    const verdict = verifyLedgerTarget({
      root: workspace,
      dir,
      name: ATTEMPT_LEDGER_NAME,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.code).toBe(SAFETY_CODES.ledger_damaged);
    expect(readFileSync(file, "utf8")).toBe(damaged);
  });

  it("refuses a ledger that describes another scope", () => {
    const dir = join(workspace, "attempt-ledger");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, ATTEMPT_LEDGER_NAME);
    writeFileSync(file, JSON.stringify({ scope: "another-run" }), "utf8");
    const verdict = verifyLedgerTarget({
      root: workspace,
      dir,
      name: ATTEMPT_LEDGER_NAME,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.code).toBe(SAFETY_CODES.ledger_damaged);
  });

  it("writes nothing outside of the verified place when the chain is refused", () => {
    const outside = join(workspace, "outside-target");
    mkdirSync(outside, { recursive: true });
    const linked = join(workspace, "linked-ledger-dir");
    symlinkSync(outside, linked, "junction");
    expect(() =>
      reserveAttempt({
        root: workspace,
        dir: linked,
        name: ATTEMPT_LEDGER_NAME,
        payload: { scope: APPROVAL_SCOPE },
      }),
    ).toThrow(/link/);
    expect(readdirSync(outside)).toEqual([]);
  });

  it("checks the chain before the first write of the real run", async () => {
    const outside = join(workspace, "outside-order");
    mkdirSync(outside, { recursive: true });
    const linked = join(workspace, "linked-order");
    symlinkSync(outside, linked, "junction");
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, {
        workspaceRoot: workspace,
        ledgerDir: linked,
      }),
    });
    expect(result.ok).toBe(false);
    const names = result.steps.map((entry: { name: string }) => entry.name);
    // The chain is checked before the attempt is reserved, so the run
    // refuses before it writes anything.
    expect(names).toContain("check_attempt");
    expect(names).not.toContain("reserve_attempt");
    expect(names).not.toContain("start_instance");
    const check = result.steps.find((entry: { name: string }) => entry.name === "check_attempt");
    expect(check.ok).toBe(false);
    // No ledger was written through the link.
    expect(readdirSync(outside)).toEqual([]);
  });
});

describe("E1: the installation of the runtime is verified before the first start", () => {
  it("accepts an installation whose digest is the digest of the contract", () => {
    const file = join(workspace, "opencode.exe");
    writeFileSync(file, "synthetic-bytes-of-an-installation", "utf8");
    const digest = fileDigest(file);
    const verdict = verifyNativeInstallation({ path: file, expectedSha256: digest });
    expect(verdict.ok).toBe(true);
    expect(verdict.digest).toBe(digest);
  });

  it("refuses an installation with another digest", () => {
    const file = join(workspace, "opencode.exe");
    writeFileSync(file, "synthetic-bytes-of-an-installation", "utf8");
    const verdict = verifyNativeInstallation({
      path: file,
      expectedSha256: "0".repeat(64),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.code).toBe(SAFETY_CODES.installation_digest_mismatch);
    expect(verdict.digest).toBeNull();
  });

  it("refuses an installation that cannot be read", () => {
    const file = join(workspace, "opencode.exe");
    writeFileSync(file, "synthetic-bytes-of-an-installation", "utf8");
    const verdict = verifyNativeInstallation({
      path: file,
      expectedSha256: "0".repeat(64),
      digestImpl: () => {
        throw new Error("synthetic-fictional-secret-of-the-installation-abcdef");
      },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.code).toBe(SAFETY_CODES.installation_unreadable);
    expect(verdict.reason).not.toContain("synthetic-fictional-secret");
  });

  it("refuses an installation that is missing", () => {
    const verdict = verifyNativeInstallation({
      path: join(workspace, "no-such-installation.exe"),
      expectedSha256: "0".repeat(64),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.code).toBe(SAFETY_CODES.installation_missing);
  });

  it("starts nothing and writes nothing when the digest of the installation is wrong", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, { digestImpl: () => "0".repeat(64) }),
    });
    expect(result.ok).toBe(false);
    expect(result.refused).toBe(true);
    const step = result.steps.find((entry: { name: string }) => entry.name === "verify_installation");
    expect(step.ok).toBe(false);
    expect(step.detail).toContain(SAFETY_CODES.installation_digest_mismatch);
    // Zero spawn: no process of the run was started.
    expect(fake.calls.length).toBe(0);
    // Zero write: the one attempt of the run was not consumed.
    expect(existsSync(join(workspace, "attempt-ledger", ATTEMPT_LEDGER_NAME))).toBe(false);
  });

  it("starts nothing when the installation cannot be read", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, {
        digestImpl: () => {
          throw new Error("synthetic-fictional-secret-of-the-installation-abcdef");
        },
      }),
    });
    expect(result.ok).toBe(false);
    const step = result.steps.find((entry: { name: string }) => entry.name === "verify_installation");
    expect(step.detail).toContain(SAFETY_CODES.installation_unreadable);
    expect(JSON.stringify(result)).not.toContain("synthetic-fictional-secret");
    expect(fake.calls.length).toBe(0);
  });

  it("starts nothing when the installation is missing", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, {
        statImpl: () => {
          throw new Error("synthetic-fictional-secret-of-the-installation-abcdef");
        },
      }),
    });
    expect(result.ok).toBe(false);
    const step = result.steps.find((entry: { name: string }) => entry.name === "verify_installation");
    expect(step.detail).toContain(SAFETY_CODES.installation_missing);
    expect(fake.calls.length).toBe(0);
  });

  // The installation of the runtime of this machine is checked against the
  // digest of the contract. A machine that does not have that installation
  // (a build machine, a runner) cannot show that the bytes are the ones of
  // the round: the case is skipped there, and it is not a failure.
  it.skipIf(!existsSync(NATIVE_BINARY))(
    "verifies the real installation of this machine against the digest of the contract",
    async () => {
      const verdict = verifyNativeInstallation({
        path: NATIVE_BINARY,
        expectedSha256: NATIVE_BINARY_SHA256,
      });
      expect(verdict.ok).toBe(true);
      expect(verdict.digest).toBe(NATIVE_BINARY_SHA256);
    },
  );
});

describe("E5: a failure never repeats the text that caused it", () => {
  it("reports a broken configuration with a fixed code and without its text", () => {
    const file = join(workspace, "work-loop.config.json");
    const secret = "synthetic-fictional-secret-of-the-config-abcdef";
    writeFileSync(file, `{"provider_id": ${secret}, oops}`, "utf8");
    const verdict = validatePackage({ ...RUN_PATHS, configFile: file });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(SAFETY_CODES.config_invalid_json);
    expect(verdict.problems.join(" ")).not.toContain(secret);
  });

  it("reports a broken approval with a fixed code and without its text", () => {
    const file = join(workspace, "approval.json");
    const secret = "synthetic-fictional-secret-of-the-approval-abcdef";
    writeFileSync(file, `{"approved_by": ${secret}, oops}`, "utf8");
    let refusal = null;
    try {
      readApproval(file, { now: () => Date.now(), scopeFacts: SCOPE_FACTS, packageDigest: PACKAGE_DIGEST });
    } catch (error) {
      refusal = error as Error & { details?: { code?: string } };
    }
    expect(refusal).not.toBeNull();
    expect(refusal?.message).toContain(SAFETY_CODES.approval_invalid_json);
    expect(refusal?.message).not.toContain(secret);
  });

  it("reports an exception of the runtime with a fixed code and without its text", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const secret = "synthetic-fictional-secret-of-the-runtime-abcdef";
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, {
        readinessTimeoutMs: 50,
        readinessPollMs: 10,
        fetchImpl: (async () => {
          throw new Error(secret);
        }) as never,
      }),
    });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(secret);
    // The failure of the runtime is reported with the fixed code of the
    // readiness gate and with the step that failed.
    expect(result.evidence.failure).toContain(SAFETY_CODES.readiness_failed);
    const step = result.steps.find((entry: { name: string }) => entry.name === "readiness_gate");
    expect(step.ok).toBe(false);
    expect(step.detail).not.toContain(secret);
  });

  it("reports a failure of the write of the evidence with a fixed code", () => {
    const file = join(workspace, "evidence-file");
    writeFileSync(file, "not a directory", "utf8");
    let failure = null;
    try {
      writeEvidenceFile({
        dir: join(file, "evidence"),
        name: "run-02-execution.json",
        payload: { ok: true },
      });
    } catch (error) {
      failure = error as Error & { details?: { code?: string } };
    }
    expect(failure).not.toBeNull();
    expect(failure?.details?.code).toBe(SAFETY_CODES.evidence_write);
    expect(failure?.message).not.toMatch(/ENOTDIR/);
  });

  it("reports a failure of the write of the evidence of the run with a fixed code", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const blocker = join(workspace, "evidence-blocker");
    writeFileSync(blocker, "not a directory", "utf8");
    const result = await executeRun({
      paths: standInPaths({ evidenceDir: join(blocker, "evidence") }),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain(SAFETY_CODES.evidence_write);
    expect(result.reason).not.toMatch(/ENOTDIR/);
  });

  it("keeps the text of a safe reason of the runner free of the input", () => {
    const secret = "synthetic-fictional-secret-of-the-reason-abcdef";
    const reason = safeReason(new Error(secret), "the step");
    expect(reason).not.toContain(secret);
    expect(reason).toContain(SAFETY_CODES.internal_error);
  });

  it("prints no text of a broken file on the command line of the run", () => {
    const repo = join(workspace, "repo");
    const configDir = join(repo, "build", "three-role-live", RUN_ID, "config");
    mkdirSync(configDir, { recursive: true });
    const secret = "synthetic-fictional-secret-of-the-cli-abcdef";
    writeFileSync(join(configDir, "work-loop.config.json"), `{"provider_id": ${secret}, oops}`, "utf8");
    let output = "";
    let status = 0;
    try {
      output = execFileSync(process.execPath, [CLI_FILE, "--mode", "execute", "--repo", repo], {
        encoding: "utf8",
        cwd: workspace,
      });
    } catch (error) {
      // A refusal exits with the code 3 and still prints its payload.
      const failure = error as { status?: number; stdout?: string };
      status = failure.status ?? 0;
      output = failure.stdout ?? "";
    }
    expect(status).toBe(3);
    expect(output).toContain(SAFETY_CODES.config_invalid_json);
    expect(output).not.toContain(secret);
  });

  it("prints no text of a broken file on the command line of the plan of the run", () => {
    const repo = join(workspace, "repo-plan");
    const configDir = join(repo, "build", "three-role-live", RUN_ID, "config");
    mkdirSync(configDir, { recursive: true });
    const secret = "synthetic-fictional-secret-of-the-plan-abcdef";
    writeFileSync(join(configDir, "work-loop.config.json"), `{"provider_id": ${secret}, oops}`, "utf8");
    let output = "";
    let status = 0;
    try {
      output = execFileSync(process.execPath, [CLI_FILE, "--mode", "plan", "--repo", repo], {
        encoding: "utf8",
        cwd: workspace,
      });
    } catch (error) {
      const failure = error as { status?: number; stdout?: string };
      status = failure.status ?? 0;
      output = failure.stdout ?? "";
    }
    expect(status).toBe(1);
    expect(output).toContain(SAFETY_CODES.config_invalid_json);
    expect(output).not.toContain(secret);
  });
});
