/**
 * The temporary directories that the tests leave behind.
 *
 * Most tests build a working directory in the temporary root and do
 * not remove it when they are done. Over a day of runs that fills the
 * disk of the machine: the temporary root of a developer holds tens of
 * thousands of directories, and a run that is interrupted leaves them
 * there for good.
 *
 * The tests cannot be trusted to clean up after themselves, so the
 * test run does it for them: the directories that exist before the run
 * are remembered, and the ones that appear during the run are removed
 * when the run ends.
 *
 * The removal of a tree stops at the first file it cannot delete, and
 * the file that is still held is usually in a subdirectory. The files
 * are therefore taken away one by one, from the deepest directory
 * upwards. A file that the workers of the run still hold is given to a
 * small helper that goes on removing it after the run has ended.
 *
 * Only the direct children of the temporary root whose name starts
 * with `maef` are touched. The temporary root also holds the working
 * directory of the tools, and the files of other programs.
 */

import { spawn } from "node:child_process";
import {
  existsSync,
  readdirSync,
  rmSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The directories that were already there when the run started. */
let before = new Set<string>();

/**
 * The direct children of the temporary root whose name starts with
 * `maef`.
 */
function maefDirectories(): string[] {
  let entries: string[];
  try {
    entries = readdirSync(tmpdir());
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const name of entries) {
    if (!name.toLowerCase().startsWith("maef")) continue;
    const path = join(tmpdir(), name);
    try {
      if (!statSync(path).isDirectory()) continue;
    } catch {
      continue;
    }
    found.push(path);
  }
  return found;
}

/** Remembers the directories that are already in the temporary root. */
export function setup(): void {
  before = new Set(maefDirectories());
}

/**
 * Waits, without blocking the event loop of the process.
 *
 * The wait is short and only happens when the operating system still
 * holds a file of a directory.
 */
function wait(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/**
 * Removes the files of a tree, one by one, from the deepest directory
 * upwards.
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
      /* the operating system keeps the file it still holds */
    }
  }
}

/**
 * Removes the directories that the run created, and returns the ones
 * that are still there.
 */
function removeAll(paths: readonly string[]): string[] {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const left = paths.filter((path) => existsSync(path));
    if (left.length === 0) return [];
    for (const path of left) {
      try {
        rmSync(path, { recursive: true, force: true });
      } catch {
        /* the operating system keeps the file it still holds */
      }
      if (!existsSync(path)) continue;
      removeTree(path);
      try {
        rmdirSync(path);
      } catch {
        /* the directory is still held */
      }
    }
    wait(500);
  }
  return paths.filter((path) => existsSync(path));
}

/**
 * Hands the directories that are still held to a helper that goes on
 * removing them after the run has ended.
 */
function removeInBackground(paths: readonly string[]): void {
  const program = `
    const { rmSync, existsSync, readdirSync, rmdirSync, statSync, unlinkSync } = require("node:fs");
    const { join } = require("node:path");
    const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    const removeTree = (dir) => {
      let entries = [];
      try { entries = readdirSync(dir); } catch { return; }
      for (const name of entries) {
        const path = join(dir, name);
        try {
          if (statSync(path).isDirectory()) { removeTree(path); rmdirSync(path); }
          else unlinkSync(path);
        } catch {}
      }
    };
    for (const dir of process.argv.slice(1)) {
      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (!existsSync(dir)) break;
        try { rmSync(dir, { recursive: true, force: true }); } catch {}
        if (!existsSync(dir)) break;
        removeTree(dir);
        try { rmdirSync(dir); } catch {}
        if (!existsSync(dir)) break;
        sleep(1000);
      }
    }
  `;
  try {
    const child = spawn(process.execPath, ["-e", program, ...paths], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
  } catch {
    /* the directories are left to the periodic clean of the temporary root */
  }
}

/**
 * Removes the directories that the run created.
 *
 * A directory that cannot be removed is left to the operating system:
 * a test that still holds a file open is not a reason to fail the run.
 */
export function teardown(): void {
  const created = maefDirectories().filter((path) => !before.has(path));
  const left = removeAll(created);
  if (left.length > 0) removeInBackground(left);
}
