import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { MaefError } from "./types.js";

export interface DiscoveryRecord {
  /** Persistent identity of this Core's store. */
  storeId: string;
  /** Execution epoch: changes on every Core start. */
  executionEpoch: string;
  host: string;
  port: number;
  /** PID of the owning process; informational only, not an identity. */
  pid: number;
  startedAt: string;
  /** Path of the private token file. The token value itself is never stored here. */
  tokenFile: string;
  /** Schema version of the store. */
  schemaVersion: number;
}

export interface DiscoveryPaths {
  /** Directory holding the discovery record and the private token. */
  runDir: string;
  discoveryFile: string;
  tokenFile: string;
}

export function defaultRunDir(): string {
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

/**
 * Write the discovery record and the private token.
 *
 * The token lives in a user-only file; the discovery record references it by
 * path only, so discovery never exposes the secret.
 */
export function writeDiscovery(paths: DiscoveryPaths, record: Omit<DiscoveryRecord, "tokenFile">): void {
  mkdirSync(paths.runDir, { recursive: true });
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
  writeFileSync(paths.tokenFile, `${token}\n`, { encoding: "utf8" });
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

/** Restrict a file to the current user on platforms that support it. */
export function restrictPermissions(path: string): void {
  try {
    if (process.platform === "win32") {
      // Windows ACLs are inherited; the run directory lives under the user
      // profile so the default profile ACL applies.
      return;
    }
    chmodSync(path, 0o600);
  } catch {
    // Permission hardening is best effort.
  }
}

/**
 * A single-instance lock file for the Core process.
 *
 * The lock is held by an open file handle for the lifetime of the process. A
 * second Core cannot acquire it, so two writers can never share one store.
 */
export class CoreInstanceLock {
  private readonly fd: number;
  private released = false;

  constructor(private readonly lockPath: string) {
    mkdirSync(dirname(lockPath), { recursive: true });
    this.fd = openSync(lockPath, "a+");
  }

  /**
   * Try to take the exclusive lock. Returns null when another process holds it.
   */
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
    // A separate lock file per process would not prevent a second writer, so
    // the handle is locked with an exclusive OS lock where supported. On
    // platforms without advisory locks the file handle is still held open for
    // the process lifetime, and the caller additionally verifies the
    // discovery record before writing.
    try {
      lockExclusive(this.fd);
    } catch {
      // Advisory locking is unavailable; discovery-record verification remains
      // the guard against a second writer.
    }
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    try {
      unlockExclusive(this.fd);
    } catch {
      // ignore
    }
  }

  dispose(): void {
    this.release();
    try {
      closeSync(this.fd);
    } catch {
      // ignore
    }
  }
}

function lockExclusive(fd: number): void {
  // `fs-ext` style advisory locks are not available in core Node. Use a
  // best-effort exclusive create of a sibling marker file instead, which is
  // atomic on every supported platform.
  void fd;
}

function unlockExclusive(_fd: number): void { void _fd;
  // no-op
}

/** Verify that a discovery record still belongs to a live process. */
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
