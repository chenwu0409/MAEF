/**
 * The lifecycle of the two processes of the run.
 *
 * 提升自 `scripts/three-role-run-02/lib/lifecycle.mjs`，原件留档未改。
 *
 * The runner starts the processes of the run and owns all of them. The
 * runner stops the processes separately and never touches a process that it
 * did not start. The identity of a self started process is the pair of its
 * process id and the time at which the **operating system** says that it
 * was born. The clock of the runner is not an identity: a wall clock can
 * be wrong, and a process id can be reused. A process whose identity cannot
 * be confirmed is not stopped; the cleanup is reported as failed instead.
 */

import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";
import { SAFETY_CODES } from "./contract.js";

const execFileAsync = promisify(execFile);

/**
 * The failure of the process lifecycle.
 *
 * The message of this error is always written by this module: it never
 * repeats the text of an untrusted input and never repeats the message of
 * the operating system. The details carry the fixed code of the problem.
 */
export class LifecycleError extends Error {
  readonly details: Record<string, unknown>;

  constructor(message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "LifecycleError";
    this.details = { ...details, safe: true };
  }
}

/**
 * The digest of a file.
 *
 * The reading is read-only and the digest is remembered for the life of the
 * process: an installation is read once per run, not once per question.
 */
const digestCache = new Map<string, string>();

export function fileDigestCached(file: string): string {
  const cached = digestCache.get(file);
  if (typeof cached === "string") return cached;
  const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
  digestCache.set(file, digest);
  return digest;
}

/**
 * Verify the installation of the runtime before anything is started.
 *
 * The check reads the bytes of the installation and compares their digest
 * with the fixed digest of the contract. A missing installation, an
 * installation that cannot be read and an installation with another digest
 * are three refusals. The runner starts **nothing** in that case: the check
 * runs before the first process of the run.
 */
export function verifyNativeInstallation({
  path,
  expectedSha256,
  digestImpl = fileDigestCached,
  statImpl = statSync,
}: {
  path: string;
  expectedSha256: string;
  digestImpl?: (file: string) => string;
  statImpl?: (file: string) => { isFile?: () => boolean };
}): {
  ok: boolean;
  code: string | null;
  reason: string | null;
  digest: string | null;
} {
  const label = "the installation of the runtime";
  let stat: { isFile?: () => boolean } | null = null;
  try {
    stat = statImpl(path);
  } catch {
    return {
      ok: false,
      code: SAFETY_CODES.installation_missing,
      reason: `${label} is missing or cannot be inspected (${SAFETY_CODES.installation_missing})`,
      digest: null,
    };
  }
  if (!stat?.isFile?.()) {
    return {
      ok: false,
      code: SAFETY_CODES.installation_missing,
      reason: `${label} is not a file (${SAFETY_CODES.installation_missing})`,
      digest: null,
    };
  }
  let digest: string | null = null;
  try {
    digest = digestImpl(path);
  } catch {
    // The message of the operating system is not repeated.
    return {
      ok: false,
      code: SAFETY_CODES.installation_unreadable,
      reason: `${label} cannot be read (${SAFETY_CODES.installation_unreadable})`,
      digest: null,
    };
  }
  if (
    typeof digest !== "string" ||
    digest.trim().toLowerCase() !== String(expectedSha256).trim().toLowerCase()
  ) {
    return {
      ok: false,
      code: SAFETY_CODES.installation_digest_mismatch,
      reason: `${label} does not have the digest of the contract (${SAFETY_CODES.installation_digest_mismatch})`,
      digest: null,
    };
  }
  return { ok: true, code: null, reason: null, digest };
}

/**
 * Read the birth time of a process from the operating system.
 *
 * The answer is the creation time of the process in UTC. The query is a
 * read of the process table of the machine; it starts nothing and it sends
 * no signal. When the operating system cannot answer, the answer is
 * `null`: the identity of the process is unknown and the process is not
 * stopped.
 */
export function readProcessBirthTime(
  pid: number,
  execSyncImpl = execFileSync,
): string | null {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return null;
  const script =
    `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue; ` +
    `if ($p -ne $null) { $p.CreationDate.ToUniversalTime().ToString("o") }`;
  let output: string;
  try {
    output = execSyncImpl("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      encoding: "utf8",
      timeout: 20000,
      windowsHide: true,
    }) as unknown as string;
  } catch {
    return null;
  }
  const text = String(output ?? "")
    .trim()
    .replace(/(\.\d{3})\d+/, "$1");
  if (text === "") return null;
  const stamp = Date.parse(text);
  if (!Number.isFinite(stamp)) return null;
  return new Date(stamp).toISOString();
}

/** A child process that the runner started and owns. */
export interface StartedChild {
  pid: number | null;
  startedAt: string | null;
  birthTime: string | null;
  command: string;
  args: string[];
  child: unknown;
  spawnErrorArrived: boolean;
  spawnErrorCode: string | null;
  startFailed: boolean;
}

/**
 * Start a child process and keep its identity.
 *
 * The child is started hidden (`windowsHide`), so that no window of the run
 * appears on the desktop of the user. The identity of the child is the pair
 * of its process id and its birth time as the operating system reports it.
 *
 * **The receiver of the error is installed before anything else is looked
 * at.** Node reports the failure of a spawn asynchronously.
 */
export function startChild({
  command,
  args = [],
  env,
  cwd,
  spawnImpl = spawn,
  now = () => Date.now(),
  windowsHide = true,
  birthTimeImpl = readProcessBirthTime,
}: {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  spawnImpl?: typeof spawn;
  now?: () => number;
  windowsHide?: boolean;
  birthTimeImpl?: (pid: number) => string | null;
}): StartedChild {
  const child = spawnImpl(command, args, {
    env,
    cwd,
    windowsHide,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const started: StartedChild = {
    pid: null,
    startedAt: null,
    birthTime: null,
    command,
    args: [...args],
    child,
    // The message of the failure of the spawn is never kept: it may carry
    // a fragment of the command line. Only the fact that it arrived and
    // the fixed code of the problem are kept.
    spawnErrorArrived: false,
    spawnErrorCode: null,
    startFailed: false,
  };
  // The receiver comes first: the failure of the spawn arrives later.
  if (child && typeof (child as { on?: unknown }).on === "function") {
    (child as { on: (event: string, handler: (error: unknown) => void) => void }).on(
      "error",
      (error: unknown) => {
        started.spawnErrorArrived = true;
        started.spawnErrorCode = spawnErrorCode(error);
      },
    );
  }
  if (!child || typeof child.pid !== "number") {
    started.startFailed = true;
    started.spawnErrorCode = started.spawnErrorCode ?? SAFETY_CODES.spawn_no_process_id;
    return started;
  }
  started.pid = child.pid;
  started.startedAt = new Date(now()).toISOString();
  try {
    started.birthTime = birthTimeImpl(child.pid) ?? null;
  } catch {
    started.birthTime = null;
  }
  return started;
}

/**
 * The fixed code of the failure of a spawn.
 *
 * The message of the operating system is never repeated; only the code is
 * kept, so that the reason of a failure can be reported without carrying
 * the text that caused it.
 */
export function spawnErrorCode(error: unknown): string {
  const code = String((error as { code?: unknown })?.code ?? "").toUpperCase();
  if (code === "ENOENT") return SAFETY_CODES.spawn_enoent;
  if (code === "EACCES" || code === "EPERM") return SAFETY_CODES.spawn_eacces;
  return SAFETY_CODES.spawn_async_error;
}

/**
 * Wait for the failure of a spawn that never got a process id.
 */
export function awaitSpawnFailure(
  started: StartedChild | null,
  { waitMs = 2000 }: { waitMs?: number } = {},
): Promise<{ code: string | null; arrived: boolean }> {
  if (!started || !started.startFailed) {
    return Promise.resolve({
      code: started?.spawnErrorCode ?? null,
      arrived: started?.spawnErrorArrived === true,
    });
  }
  if (started.spawnErrorArrived === true) {
    return Promise.resolve({
      code: started.spawnErrorCode ?? SAFETY_CODES.spawn_async_error,
      arrived: true,
    });
  }
  const child = started.child as
    | { once?: (event: string, handler: () => void) => void; removeListener?: (event: string, handler: () => void) => void }
    | null;
  if (!child || typeof child.once !== "function") {
    return Promise.resolve({
      code: started.spawnErrorCode ?? SAFETY_CODES.spawn_no_process_id,
      arrived: false,
    });
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (arrived: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.removeListener?.("error", onError);
      resolve({
        code: arrived
          ? started.spawnErrorCode ?? SAFETY_CODES.spawn_async_error
          : started.spawnErrorCode ?? SAFETY_CODES.spawn_no_process_id,
        arrived,
      });
    };
    const onError = (): void => finish(true);
    child.once?.("error", onError);
    const timer = setTimeout(() => finish(false), waitMs);
    if (typeof (timer as { unref?: () => void }).unref === "function") {
      (timer as { unref: () => void }).unref();
    }
  });
}

/**
 * Verify the identity of a self started process.
 *
 * The identity is confirmed when the operating system reports the same
 * birth time for the process id as the one that was recorded at the start.
 */
export function verifyProcessIdentity(
  started: StartedChild | null,
  birthTimeImpl = readProcessBirthTime,
): { verified: boolean; reason: string | null; birthTime: string | null } {
  if (!started || typeof started.pid !== "number") {
    return { verified: false, reason: "the process was never started", birthTime: null };
  }
  if (typeof started.birthTime !== "string" || started.birthTime === "") {
    return {
      verified: false,
      reason: `the birth time of the process ${started.pid} was not recorded; the run does not end a process whose identity it cannot confirm`,
      birthTime: null,
    };
  }
  let current: string | null = null;
  try {
    current = birthTimeImpl(started.pid) ?? null;
  } catch {
    current = null;
  }
  if (typeof current !== "string" || current === "") {
    return {
      verified: false,
      reason: `the birth time of the process ${started.pid} cannot be read from the operating system; the run does not end a process whose identity it cannot confirm`,
      birthTime: null,
    };
  }
  if (current !== started.birthTime) {
    return {
      verified: false,
      reason: `the process id ${started.pid} belongs to another process now; the run does not end it`,
      birthTime: current,
    };
  }
  return { verified: true, reason: null, birthTime: current };
}

/**
 * End a self started process.
 *
 * The process is only ended when its identity still matches the identity
 * that the operating system reported at the start. A process that already
 * exited is not touched at all.
 */
export function terminateChild({
  started,
  killImpl,
  aliveImpl,
  birthTimeImpl = readProcessBirthTime,
}: {
  started: StartedChild | null;
  killImpl?: (pid: number) => void;
  aliveImpl?: (pid: number) => void;
  birthTimeImpl?: (pid: number) => string | null;
}): { stopped: boolean; reason: string | null; code?: string; identity?: string | null } {
  if (!started) return { stopped: true, reason: "the process was never started" };
  if (typeof started.pid !== "number") {
    return { stopped: true, reason: "the process never got a process id" };
  }
  const alive = processAliveSync(started.pid, aliveImpl);
  if (!alive) return { stopped: true, reason: "the process had already exited" };
  const identity = verifyProcessIdentity(started, birthTimeImpl);
  if (!identity.verified) {
    return { stopped: false, reason: identity.reason };
  }
  const kill = killImpl ?? ((pid: number) => process.kill(pid));
  try {
    kill(started.pid);
  } catch {
    // The message of the operating system is not repeated.
    return {
      stopped: false,
      reason: "the process could not be stopped",
      code: SAFETY_CODES.internal_error,
    };
  }
  return { stopped: true, reason: "the process was told to stop", identity: identity.birthTime };
}

/**
 * Stop a self started process and wait for its real exit.
 */
export async function stopChild({
  started,
  killImpl,
  aliveImpl,
  birthTimeImpl = readProcessBirthTime,
  waitMs = 20000,
  now = () => Date.now(),
}: {
  started: StartedChild | null;
  killImpl?: (pid: number) => void;
  aliveImpl?: (pid: number) => void;
  birthTimeImpl?: (pid: number) => string | null;
  waitMs?: number;
  now?: () => number;
}): Promise<{ stopped: boolean; reason: string | null }> {
  if (!started) return { stopped: true, reason: "the process was never started" };
  const result = terminateChild({ started, killImpl, aliveImpl, birthTimeImpl });
  if (!result.stopped) return { stopped: false, reason: result.reason };
  if (result.reason === "the process had already exited") {
    return { stopped: true, reason: "the process had already exited" };
  }
  const deadline = now() + waitMs;
  while (now() < deadline) {
    if (!processAliveSync(started.pid, aliveImpl)) {
      return { stopped: true, reason: "the process confirmed its exit" };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { stopped: false, reason: "the process did not confirm its exit before the deadline" };
}

/** True when a process id is still alive. */
export function processAlive(pid: number, aliveImpl?: (pid: number) => void): Promise<boolean> {
  return Promise.resolve(processAliveSync(pid, aliveImpl));
}

/** The synchronous form of the probe of the liveness of a process. */
export function processAliveSync(pid: number | null, aliveImpl?: (pid: number) => void): boolean {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  const probe = aliveImpl ?? ((target: number) => process.kill(target, 0));
  try {
    probe(pid);
    return true;
  } catch (error) {
    if ((error as { code?: string })?.code === "ESRCH") return false;
    // A process that exists but may not be signalled is alive.
    return true;
  }
}

/**
 * True when nothing listens on the port.
 *
 * The probe is a real connection attempt to the loopback port: a refused
 * connection means that the port is free.
 */
export function isPortFree(port: number, host = "127.0.0.1", timeoutMs = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (free: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(free);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(false));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(true));
    socket.connect(port, host);
  });
}

/**
 * Wait until the port is free.
 *
 * The wait fails when the deadline passes: a port that is still taken after
 * the shutdown is a failed cleanup, not a success.
 */
export async function waitForPortReleased({
  port,
  host = "127.0.0.1",
  timeoutMs = 20000,
  now = () => Date.now(),
  sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  probe = isPortFree,
}: {
  port: number;
  host?: string;
  timeoutMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  probe?: (port: number, host: string) => Promise<boolean>;
}): Promise<{ released: boolean }> {
  const deadline = now() + timeoutMs;
  for (;;) {
    if (await probe(port, host)) return { released: true };
    if (now() >= deadline) return { released: false };
    await sleep(200);
  }
}

/**
 * The process ids that listen on a port.
 *
 * The list comes from the system, so it shows the owner of a port that the
 * runner did not start. It is used to show that the daily service of the
 * user was not touched.
 */
export async function listListeningPids(
  port: number,
  execFileImpl = execFileAsync,
): Promise<number[]> {
  if (process.platform !== "win32") return [];
  let output = "";
  try {
    const result = await execFileImpl("netstat", ["-ano"]);
    output = typeof result === "string" ? result : String(result?.stdout ?? "");
  } catch {
    // The message of the operating system is not repeated: the reason names
    // the port and the fixed code of the problem.
    throw new LifecycleError(`the listening processes of the port ${port} cannot be read`, {
      code: SAFETY_CODES.internal_error,
      port,
    });
  }
  const pids = new Set<number>();
  for (const line of output.split(/\r?\n/)) {
    if (!line.includes(`:${port}`)) continue;
    if (!/LISTENING/i.test(line)) continue;
    const parts = line.trim().split(/\s+/);
    const pid = Number.parseInt(parts[parts.length - 1] ?? "", 10);
    if (Number.isInteger(pid) && pid > 0) pids.add(pid);
  }
  return [...pids];
}

/**
 * Read the discovery record of the Core.
 *
 * The record is the real identity of the Core: the run configuration does
 * not carry a store id or an epoch of its own any more.
 */
export function readCoreDiscovery(runDir: string): Record<string, unknown> {
  const file = join(runDir, "core.json");
  if (!existsSync(file)) {
    throw new LifecycleError("the Core did not write a discovery record", { file });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // The message of the parser is not repeated: it can carry a fragment of
    // the file that was read.
    throw new LifecycleError("the discovery record of the Core is not valid JSON", {
      file,
      code: SAFETY_CODES.internal_error,
    });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new LifecycleError("the discovery record of the Core is not an object", { file });
  }
  const record = parsed as Record<string, unknown>;
  for (const name of ["storeId", "executionEpoch", "host", "port", "pid", "startedAt"]) {
    if (record[name] === undefined || record[name] === null) {
      throw new LifecycleError("the discovery record of the Core does not name its identity", {
        file,
        name,
      });
    }
  }
  return record;
}
