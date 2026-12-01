import {
  chmodSync,
  existsSync,
  mkdirSync,
  statSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import { MaefError } from "./types.js";

export interface DiscoveryRecord {
  storeId: string;
  executionEpoch: string;
  host: string;
  port: number;
  pid: number;
  startedAt: string;
  tokenFile: string;
  schemaVersion: number;
}

export interface DiscoveryPaths {
  runDir: string;
  discoveryFile: string;
  tokenFile: string;
}

/**
 * The run directory of the Core: the place where the discovery record and
 * the token live.
 *
 * The data root of MAEF decides where this is. A release package puts its
 * data root in `MAEF_HOME`, and the fixed entries of that package (start,
 * status, stop) already use `MAEF_HOME/core/run`. The full command line of
 * the same package has to read the **same** place: two places would mean that
 * the fixed status answers about one Core while `maef info` looks for
 * another one, and that a Core of an older session is found instead of the
 * one that is running.
 *
 * The machine keeps its own state under `core/` of that data root: the
 * database, the leases, the logs. The rounds of the projects live beside it
 * under `projects/`.
 *
 * Without a data root the convention of the machine is used, and nothing
 * else changes.
 */
export function defaultRunDir(): string {
  const dataHome = process.env.MAEF_HOME?.trim();
  if (dataHome !== undefined && dataHome !== "") return join(dataHome, "core", "run");
  const home = process.env.USERPROFILE ?? process.env.HOME ?? ".";
  return join(home, ".maef", "run");
}

export function discoveryPaths(runDir: string = defaultRunDir()): DiscoveryPaths {
  return {
    runDir,
    discoveryFile: join(runDir, "core.json"),
    tokenFile: join(runDir, "core.token"),
  };
}

export function writeDiscovery(paths: DiscoveryPaths, record: Omit<DiscoveryRecord, "tokenFile">): void {
  mkdirSync(paths.runDir, { recursive: true });
  restrictPermissions(paths.runDir);
  const full: DiscoveryRecord = { ...record, tokenFile: paths.tokenFile };
  writeFileSync(paths.discoveryFile, `${JSON.stringify(full, null, 2)}\n`, { encoding: "utf8" });
  restrictPermissions(paths.discoveryFile);
}

export function readDiscovery(paths: DiscoveryPaths): DiscoveryRecord | null {
  if (!existsSync(paths.discoveryFile)) return null;
  try {
    const parsed = JSON.parse(readFileSync(paths.discoveryFile, "utf8")) as DiscoveryRecord;
    if (typeof parsed.storeId !== "string" || typeof parsed.executionEpoch !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeToken(paths: DiscoveryPaths, token: string): void {
  mkdirSync(paths.runDir, { recursive: true });
  restrictPermissions(paths.runDir);
  writeFileSync(paths.tokenFile, `${token}\n`, { encoding: "utf8", mode: 0o600 });
  restrictPermissions(paths.tokenFile);
}

export function readToken(paths: DiscoveryPaths): string | null {
  if (!existsSync(paths.tokenFile)) return null;
  try {
    const value = readFileSync(paths.tokenFile, "utf8").trim();
    return value === "" ? null : value;
  } catch {
    return null;
  }
}

export function removeDiscovery(paths: DiscoveryPaths): void {
  if (existsSync(paths.discoveryFile)) {
    try {
      unlinkSync(paths.discoveryFile);
    } catch {
      // ignore
    }
  }
}

export function restrictPermissions(path: string): void {
  try {
    if (process.platform === "win32") {
      // The path is an environment value, never interpolated into shell code.
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
$ErrorActionPreference = 'Stop'
$path = $env:MAEF_PRIVATE_PATH
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$directory = [System.IO.Directory]::Exists($path)
if ($directory) { $acl = [System.IO.Directory]::GetAccessControl($path) }
else { $acl = [System.IO.File]::GetAccessControl($path) }
$acl.SetAccessRuleProtection($true, $false)
foreach ($rule in @($acl.Access)) { [void]$acl.RemoveAccessRuleSpecific($rule) }
if ($directory) {
  $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
} else {
  $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'Allow')
}
$acl.AddAccessRule($rule)
if ($directory) {
  [System.IO.Directory]::SetAccessControl($path, $acl)
  $actual = [System.IO.Directory]::GetAccessControl($path)
} else {
  [System.IO.File]::SetAccessControl($path, $acl)
  $actual = [System.IO.File]::GetAccessControl($path)
}
if (!$actual.AreAccessRulesProtected) { throw 'Inherited permissions remain enabled' }
foreach ($entry in $actual.Access) {
  if ($entry.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value -ne $sid.Value) { throw 'Unexpected permission principal' }
}
`], { env: { ...process.env, MAEF_PRIVATE_PATH: path }, stdio: "pipe", windowsHide: true, timeout: 15_000 });
      return;
    }
    chmodSync(path, statSync(path).isDirectory() ? 0o700 : 0o600);
  } catch (error) {
    const failure = new MaefError("FORBIDDEN", "cannot establish private runtime permissions");
    failure.cause = error;
    throw failure;
  }
}

/**
 * Single-instance lock for the Core process.
 *
 * A dedicated SQLite file holds an exclusive transaction for this owner's
 * lifetime. OS locks release on process death; never unlink a live lock file.
 */
export class CoreInstanceLock {
  private db: Database.Database | undefined;
  private released = false;

  constructor(private readonly lockPath: string) {
    mkdirSync(dirname(lockPath), { recursive: true });
  }

  static tryAcquire(lockPath: string): CoreInstanceLock | null {
    const lock = new CoreInstanceLock(lockPath);
    try {
      lock.acquire();
    } catch {
      lock.dispose();
      return null;
    }
    return lock;
  }

  acquire(): void {
    this.db = new Database(this.lockPath, { timeout: 0 });
    this.db.pragma("busy_timeout = 0");
    this.db.exec("BEGIN EXCLUSIVE");
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    if (this.db?.inTransaction) this.db.exec("ROLLBACK");
  }

  dispose(): void {
    this.release();
    this.db?.close();
    this.db = undefined;
  }
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function assertDiscoveryMatches(
  discovery: DiscoveryRecord,
  expected: { storeId: string; executionEpoch: string },
): void {
  if (discovery.storeId !== expected.storeId) {
    throw new MaefError("BINDING_MISMATCH", "discovery record belongs to another Core store", {
      expectedStoreId: expected.storeId,
      actualStoreId: discovery.storeId,
    });
  }
  if (discovery.executionEpoch !== expected.executionEpoch) {
    throw new MaefError("BINDING_MISMATCH", "discovery record belongs to another execution epoch", {
      expectedEpoch: expected.executionEpoch,
      actualEpoch: discovery.executionEpoch,
    });
  }
}

// newToken and nowIso are exported from util.ts to avoid duplication.
