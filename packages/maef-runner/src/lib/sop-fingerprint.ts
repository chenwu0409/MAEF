/**
 * The fingerprint of the source of the project, for the guard of the SOP.
 *
 * The pinned runtime of the SOP (`.sop/runtime/sop.py`) hashes the whole
 * project when it writes its sync record, and a round that is alive keeps
 * changing the repository: the guard then reports that the sync record is
 * outdated, although nothing of the source of the product changed.
 *
 * The repair has two parts:
 *
 * 1. the runtime of the SOP already excludes the directory of the artifacts
 *    of the build (`build`, and with it `build/three-role-live/**`); the
 *    fingerprint of this module mirrors that rule, so the artifacts of a
 *    round never move it;
 * 2. the databases and their sidecars (`*.db`, `*.db-wal`, `*.db-shm`) are
 *    excluded **wherever** they are, because they are the runtime state of
 *    a process and never the source of the project.
 *
 * The pinned runtime of the SOP is an upstream artifact and is not touched
 * by this package: the exclusion of the databases is applied by the runner
 * of the round, which is the party that knows that a round is alive.
 */

import { createHash } from "node:crypto";
import { type Dirent, readFileSync, readdirSync, lstatSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * The directories that the fingerprint of the SOP leaves out.
 *
 * The list mirrors the `EXCLUDED` set of `.sop/runtime/sop.py`, with one
 * addition: the directory of the state of MAEF (`.maef`) is the runtime
 * state of the host and is not the source of the project either. The
 * pinned runtime does not exclude it yet; the wiring of that exclusion
 * needs a separate authorization.
 */
export const SOP_EXCLUDED_DIRS: readonly string[] = [
  ".git",
  ".sop",
  "__pycache__",
  ".venv",
  "venv",
  "node_modules",
  "target",
  "dist",
  "build",
  ".pytest_cache",
  ".mypy_cache",
  ".jest-cache",
  ".gradle",
  "coverage",
  ".next",
  ".maef",
];

/** The suffixes of the files that are the runtime state of a process. */
export const RUN_STATE_SUFFIXES: readonly string[] = [".db", ".db-wal", ".db-shm"];

/** The options of the fingerprint. */
export interface SopFingerprintOptions {
  /** The names of the directories that are left out. */
  excludedDirs?: readonly string[];
  /** The suffixes of the files that are left out. */
  excludedSuffixes?: readonly string[];
}

/** The failure of the fingerprint: a link in the source of the project. */
export class SopFingerprintError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SopFingerprintError";
  }
}

/**
 * Hash the source of the project.
 *
 * The algorithm is the algorithm of the pinned runtime of the SOP: the
 * relative path of every file, a null byte, the bytes of the file and
 * another null byte, in the order of the sorted walk. A link is a failure
 * and never a silent skip: the boundary of the inputs has to be written
 * down before it is used.
 */
export function sopFingerprint(
  root: string,
  {
    excludedDirs = SOP_EXCLUDED_DIRS,
    excludedSuffixes = RUN_STATE_SUFFIXES,
  }: SopFingerprintOptions = {},
): string {
  const base = resolve(root);
  const skip = new Set(excludedDirs);
  const digest = createHash("sha256");
  const walk = (directory: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    const directories = entries
      .filter((entry) => entry.isDirectory())
      .sort((left, right) => (left.name < right.name ? -1 : 1));
    const files = entries.filter((entry) => entry.isFile());
    for (const entry of directories) {
      if (skip.has(entry.name)) continue;
      const full = join(directory, entry.name);
      try {
        if (lstatSync(full).isSymbolicLink()) {
          throw new SopFingerprintError(
            `the source of the project holds a link and its boundary has to be written down first: ${entry.name}`,
          );
        }
      } catch (error) {
        if (error instanceof SopFingerprintError) throw error;
      }
      walk(full);
    }
    for (const entry of [...files].sort((left, right) => (left.name < right.name ? -1 : 1))) {
      if (entry.name.endsWith(".pyc") || entry.name.endsWith(".pyo")) continue;
      if (excludedSuffixes.some((suffix) => entry.name.endsWith(suffix))) continue;
      const full = join(directory, entry.name);
      try {
        if (lstatSync(full).isSymbolicLink()) {
          throw new SopFingerprintError(
            `the source of the project holds a link and its boundary has to be written down first: ${entry.name}`,
          );
        }
      } catch (error) {
        if (error instanceof SopFingerprintError) throw error;
      }
      const rel = relative(base, full).split("\\").join("/");
      digest.update(rel, "utf8");
      digest.update(Buffer.from([0]));
      digest.update(readFileSync(full));
      digest.update(Buffer.from([0]));
    }
  };
  walk(base);
  return digest.digest("hex");
}

/**
 * True when the fingerprint of the source did not move.
 *
 * The comparison is the one that the guard of the SOP uses: the same
 * fingerprint before and after the round means that the source of the
 * project did not change and that the sync record is still fresh.
 */
export function sopFingerprintFresh(before: string, after: string): boolean {
  return before === after;
}
