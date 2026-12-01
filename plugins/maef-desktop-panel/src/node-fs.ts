/**
 * The Node file access of the main process.
 *
 * The plugin bundle is loaded by the renderer as well, and the renderer has
 * no `node:fs`. The module is therefore never imported: the built-in is
 * looked up at call time, inside the main process only.
 */

type NodeFs = typeof import("node:fs");

interface ProcessWithBuiltins {
  getBuiltinModule?: (id: string) => unknown;
}

async function loadNodeFs(): Promise<NodeFs> {
  const proc = (globalThis as { process?: ProcessWithBuiltins }).process;
  const builtin = proc?.getBuiltinModule?.("node:fs");
  if (builtin) return builtin as NodeFs;
  const imported = await import("node:fs");
  return imported as unknown as NodeFs;
}

/** Read a text file, or null when it does not exist or cannot be read. */
export async function readTextFile(path: string): Promise<string | null> {
  const fs = await loadNodeFs();
  try {
    return fs.readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** One file of a directory. */
export interface DirectoryEntry {
  readonly name: string;
  /** The moment the file was written last; it orders the rounds. */
  readonly mtimeMs: number;
  /** The size of the file in bytes. */
  readonly size: number;
}

/**
 * The files of a directory; an empty list when it does not exist.
 *
 * The list is **read-only** and it never throws: a directory that is not
 * there, a directory that may not be read and a directory that holds no
 * file are all the same thing to the caller, which is "there is nothing
 * here". The panel uses this to list the rounds of a project, and it
 * must never fail because a folder moved.
 */
export async function readDirectoryEntries(path: string): Promise<readonly DirectoryEntry[]> {
  const fs = await loadNodeFs();
  let names: string[];
  try {
    names = fs
      .readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
  const entries: DirectoryEntry[] = [];
  for (const name of names) {
    try {
      const stat = fs.statSync(`${path.replace(/[\\/]+$/, "")}/${name}`);
      entries.push({ name, mtimeMs: stat.mtimeMs, size: stat.size });
    } catch {
      // A file that went away between the listing and the stat is simply
      // not in the list: the list is a picture of one moment.
    }
  }
  return entries;
}

/**
 * The real path of a directory, or null when it does not exist.
 *
 * The real path is what makes the project mapping safe: it resolves symbolic
 * links and junctions, so a path that only looks like the project root is
 * not accepted as the project root.
 */
export async function realpath(path: string): Promise<string | null> {
  const fs = await loadNodeFs();
  try {
    return fs.realpathSync.native(path);
  } catch {
    try {
      return fs.realpathSync(path);
    } catch {
      return null;
    }
  }
}
