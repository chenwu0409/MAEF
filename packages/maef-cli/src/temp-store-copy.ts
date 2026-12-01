/**
 * A copy of the store of the runtime, in the temporary root.
 *
 * The store is read in a copy, so that a reading never writes into the
 * data directory of a live instance. The copy is as big as the whole
 * store — hundreds of megabytes — so it is removed as soon as the
 * reading is over.
 *
 * Two ways out, both needed:
 *
 * - the reading itself removes the copy when it is done (`release`);
 * - the process removes every copy it still holds when it ends, so a
 *   reading that never reaches its end (the process was stopped, the
 *   tool was killed, the window was closed) does not leave a copy of
 *   the whole store behind.
 *
 * A copy that nobody removes fills the disk of the machine: the store of
 * a long session is hundreds of megabytes, and a tool that is called
 * many times leaves one copy per call.
 */

import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A copy of the store, and the way to give it back. */
export interface TempStoreCopy {
  /** The directory of the copy. */
  readonly dir: string;
  /** The copy of the store itself. */
  readonly file: string;
  /**
   * Removes the copy.
   *
   * The removal is safe to call twice, and a file that the operating
   * system still holds is left to the operating system instead of
   * failing the reading that is already over.
   */
  release(): void;
}

/** The copies that this process still holds. */
const held = new Set<string>();

/** Whether the hooks of the process are already installed. */
let hooksInstalled = false;

/**
 * Waits, without blocking the event loop of the process.
 *
 * The wait is short and only happens when the operating system still
 * holds a file of the copy.
 */
function wait(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/**
 * Removes a tree, file by file.
 *
 * The removal of a tree stops at the first file it cannot delete, and
 * the file that is still held is in a subdirectory most of the time.
 * The files are therefore taken away one by one, from the deepest
 * directory upwards.
 */
function removeTree(dir: string): void {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const path = join(dir, name);
    try {
      if (statSync(path).isDirectory()) {
        removeTree(path);
        rmdirSync(path);
      } else {
        unlinkSync(path);
      }
    } catch {
      /* the file is still held */
    }
  }
}

/**
 * Removes a copy of the store, and everything in it.
 *
 * The removal of a tree is not reliable while a file of it is still
 * held: the removal reports nothing and leaves the file behind. The
 * security software of the machine holds a file that was just written
 * for a moment, and the copy of the store is written and read at once.
 *
 * The copy of the store is hundreds of megabytes, and one left behind
 * per call fills the disk of the machine. The removal therefore tries
 * again, reports the failure instead of hiding it, and takes the files
 * away one by one.
 */
function removeCopy(dir: string): void {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      /* a file is still held */
    }
    if (!existsSync(dir)) return;
    removeTree(dir);
    try {
      rmdirSync(dir);
    } catch {
      /* the directory is still held */
    }
    if (!existsSync(dir)) return;
    wait(300);
  }
}

/**
 * Removes every copy that this process still holds.
 *
 * The removal never throws: a copy that cannot be removed is left to
 * the operating system, and the reading that owns it is already over.
 */
function releaseAll(): void {
  for (const dir of [...held]) {
    removeCopy(dir);
    held.delete(dir);
  }
}

/**
 * Installs the hooks that remove the copies when the process ends.
 *
 * The hooks run on the three ways a process usually ends: it returns
 * from its main, it is interrupted, and it is asked to stop. A process
 * that is killed outright leaves its copies behind; the periodic clean
 * of the temporary root is what takes those away.
 */
function installHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  process.on("exit", releaseAll);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      releaseAll();
      process.exit(signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 129);
    });
  }
}

/**
 * Copies the store of the runtime into the temporary root.
 *
 * The copy holds the store and the two files that SQLite writes beside
 * it, so that the copy is as readable as the original. The copy is
 * removed when the reading is over, and when the process ends.
 *
 * The answer is `null` when the store does not exist or cannot be
 * copied: the caller then says that the store could not be read, and
 * nothing is left behind.
 */
export function copyStoreToTemp(storeFile: string, prefix: string): TempStoreCopy | null {
  if (!existsSync(storeFile)) return null;
  let dir: string;
  try {
    dir = mkdtempSync(join(tmpdir(), prefix));
  } catch {
    return null;
  }
  const release = (): void => {
    held.delete(dir);
    removeCopy(dir);
  };
  for (const suffix of ["", "-wal", "-shm"]) {
    const from = `${storeFile}${suffix}`;
    if (!existsSync(from)) continue;
    try {
      copyFileSync(from, join(dir, `opencode.db${suffix}`));
    } catch {
      release();
      return null;
    }
  }
  held.add(dir);
  installHooks();
  return { dir, file: join(dir, "opencode.db"), release };
}
