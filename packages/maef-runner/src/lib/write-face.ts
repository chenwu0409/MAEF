/**
 * The check of the write face of the round.
 *
 * The check of run-13 had four structural defects and this module is their
 * repair:
 *
 * | # | the defect of run-13 | the repair here |
 * |---|---|---|
 * | 1 | only the files of the *after* set were walked, so a **deleted** file was never reported | the comparison holds the *before* set as well and reports the deletions |
 * | 2 | the write face was excluded from both sets, so a write **inside** the face was never visible | the write face is part of the tracked set and its writes are counted |
 * | 3 | only `mtimeMs` was compared, so a changed content that kept its moment was invisible | the **content digest** is compared |
 * | 4 | the comparison covered the whole repository, so every concurrent write of the host was counted as a breach of the role | the tracked set is the **write face of this round** (and the paths that the round is watched in), not the whole repository |
 *
 * The host that writes the repository while a round is alive is not the
 * business of this check any more: the runtime read-only switch refuses
 * such a write and records it (see `runtime-guard.ts`).
 *
 * One language for the rules of a path
 * ------------------------------------
 *
 * A write face is written with the rules of a path:
 *
 * | the rule | what it covers |
 * |---|---|
 * | `a/b` | exactly that path |
 * | `a/*` | the direct children of `a` |
 * | `a/**` | the directory `a` and everything below it |
 *
 * These are the rules of the framework itself
 * (`packages/maef-orchestrator/src/policy.ts`), and they are read here with
 * the **same function** that the permission layer uses. The runner used to
 * read a write face with a rule of its own, in which a bare path meant the
 * directory and everything below it, and the two readings disagreed about
 * one and the same rule (`R-FIX-147`): the permission layer read
 * `Java/meetus-api/target` as that one path and refused the writes of the
 * builder into the build output directory below it, while the runner read
 * the same rule as the whole subtree. Two readings of one rule is one
 * defect too many; there is now one reading, and both sides use it.
 */

import { createHash } from "node:crypto";
import { type Dirent, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { isInsideScope, parsePathRule } from "../../../maef-orchestrator/dist/policy.js";

/** The directories that are never part of the scope of a round. */
export const SCAN_SKIP_DIRS = new Set([".git", "node_modules", "dist", ".maef", ".venv", ".cache"]);

/**
 * The names of the directories that hold the products of a build.
 *
 * A build writes them, and it also **removes from them** whatever the
 * build does not produce any more: the class file of a source that was
 * moved away, the bundle of an entry point that was renamed, the report
 * of a test that does not exist any more. A round that reads "a file of
 * the write face was deleted" as a breach would therefore judge the
 * **build** and not the work of the roles. The real round of meet-us on
 * 2026-11-28 was refused for exactly this reason: two stale `.class`
 * files of an earlier round were removed by a normal build, and the
 * round was told that the write face was broken.
 *
 * The rule of the round is therefore split in two:
 *
 * - a **source** file that is deleted is a breach, as before;
 * - a **build product** that is deleted or rewritten is not a breach,
 *   and it is **recorded** in the evidence instead of being hidden.
 *
 * The names are the default: they are the part that the builds of every
 * language share. A project may name more of them in its standing grant
 * (`derived_output_paths`), and a path that the round declares
 * read-only keeps its protection in any case: the declaration of the
 * owner is stronger than the default of the framework.
 */
export const DEFAULT_DERIVED_DIR_NAMES: readonly string[] = [
  "target",
  "build",
  "dist",
  "out",
  "coverage",
  "obj",
  "node_modules",
  ".dart_tool",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".gradle",
  ".venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
];

/**
 * Whether a path is a build product and not a source of the project.
 *
 * The path is relative to the root of the repository and uses the slash
 * of the rules of the framework. A path is a build product when one of
 * its directories carries a name of the default list, or when the
 * project named the path in its standing grant.
 */
export function isDerivedArtifact(relativePath: string, extraRules: readonly string[] = []): boolean {
  const text = relativePath.replace(/\\/g, "/");
  for (const segment of text.split("/")) {
    if (segment === "") continue;
    if (DEFAULT_DERIVED_DIR_NAMES.includes(segment.toLowerCase())) return true;
  }
  return isUnderAnyRule(text, extraRules);
}

/**
 * The directories that are left out of the scan of the whole repository.
 *
 * The directory of the artifacts of the build holds the products of the
 * round itself and the state of MAEF holds the runtime state; neither of
 * them is a change of the product.
 */
export const REPO_SKIP_DIRS = new Set([
  ...SCAN_SKIP_DIRS,
  "build",
  ".sop",
  ".pytest_cache",
  ".mypy_cache",
  "coverage",
]);

/** A set of files: the relative path of the file and the digest of its content. */
export type FileDigestSet = Map<string, string>;

/**
 * Whether a relative path lies inside one granted rule.
 *
 * The rule is read with the language of the framework: a bare path is that
 * path, `a/*` are the direct children of `a`, and `a/**` is the directory
 * and everything below it.
 */
export function isUnderRule(relativePath: string, rule: string): boolean {
  return isInsideScope("files", relativePath, rule);
}

/** Whether a relative path lies inside one of the granted rules. */
export function isUnderAnyRule(relativePath: string, rules: readonly string[]): boolean {
  return rules.some((rule) => isUnderRule(relativePath, rule));
}

/** The digest of the content of a file. */
export function contentDigest(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * The paths on the disk that a set of rules can hold.
 *
 * A rule of a directory is that directory; an exact rule is the path
 * itself. The walk starts there, and a file it finds is kept only when a
 * rule covers it.
 */
function watchTargetsOf(rules: readonly string[]): { directories: string[]; files: string[] } {
  const directories: string[] = [];
  const files: string[] = [];
  for (const rule of rules) {
    const parsed = parsePathRule(rule);
    if (parsed === null) continue;
    const base = parsed.base.join("/");
    if (base === "") continue;
    if (parsed.kind === "exact") files.push(base);
    else directories.push(base);
  }
  return { directories, files };
}

/**
 * Take the baseline of the tracked set of the round.
 *
 * The tracked set is given by the rules of the paths of the round,
 * relative to the root of the repository. Only the files that a rule
 * covers are read: the repository at large is never scanned, so a
 * concurrent write of the host outside of the set cannot be mistaken for a
 * breach of the round.
 */
export function snapshotScope(
  root: string,
  {
    prefixes,
    skipDirs = SCAN_SKIP_DIRS,
  }: { prefixes: string[]; skipDirs?: Set<string> },
): FileDigestSet {
  const map: FileDigestSet = new Map();
  const base = resolve(root);
  const rules = prefixes.filter((prefix) => parsePathRule(prefix) !== null);
  if (rules.length === 0) return map;
  const { directories, files } = watchTargetsOf(rules);

  const walk = (directory: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = relative(base, full).replace(/\\/g, "/");
      if (!isUnderAnyRule(rel, rules)) continue;
      try {
        statSync(full);
        map.set(rel, contentDigest(full));
      } catch {
        // A file that cannot be read is not a file of the scope.
      }
    }
  };

  for (const directory of directories) {
    const target = resolve(base, directory);
    const rel = relative(base, target).replace(/\\/g, "/");
    if (rel === "" || rel.startsWith("..")) continue;
    let stat;
    try {
      stat = statSync(target);
    } catch {
      // A directory that does not exist yet holds nothing. A file that
      // appears there later is seen by the snapshot that follows the round.
      continue;
    }
    if (stat.isDirectory()) walk(target);
  }

  for (const file of files) {
    const target = resolve(base, file);
    const rel = relative(base, target).replace(/\\/g, "/");
    if (rel === "" || rel.startsWith("..")) continue;
    try {
      if (!statSync(target).isFile()) continue;
      map.set(rel, contentDigest(target));
    } catch {
      // The file is not there: it is not part of the scope yet.
    }
  }
  return map;
}

/**
 * Take the baseline of the whole repository.
 *
 * The scan is a **separate fact** from the baseline of the write face: it
 * exists to make a write of the host visible as a *scope breach*, never as
 * a change of the product. The directories that hold the runtime state and
 * the artifacts of the build are left out, because a round changes them by
 * design.
 */
export function snapshotRepository(
  root: string,
  { skipDirs = REPO_SKIP_DIRS }: { skipDirs?: Set<string> } = {},
): FileDigestSet {
  const map: FileDigestSet = new Map();
  const base = resolve(root);
  const walk = (directory: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = relative(base, full).replace(/\\/g, "/");
      try {
        map.set(rel, contentDigest(full));
      } catch {
        // A file that cannot be read is not part of the baseline.
      }
    }
  };
  walk(base);
  return map;
}

/** The result of the comparison of the two baselines of the repository. */
export interface ScopeComparison {
  /** Every file of the repository whose content changed. */
  modified: string[];
  /** Every file that appeared in the repository. */
  added: string[];
  /** Every file that disappeared from the repository: a deletion is visible. */
  removed: string[];
  /** Every file that changed outside the write face of the round. */
  breaches: string[];
}

/**
 * Compare the two baselines of the repository.
 *
 * The files of the write face of the round are the work of the round and
 * are never a breach. Everything else that moved is reported as a breach of
 * the scope: the fact is recorded, and it is **not** attributed to the roles
 * of the round (the host may write while a round is alive; the runtime
 * read-only switch is what refuses such a write).
 */
export function compareRepository(
  before: FileDigestSet,
  after: FileDigestSet,
  {
    writeFacePrefixes = [],
    ignorePrefixes = [],
    derivedOutputRules = [],
  }: {
    writeFacePrefixes?: string[];
    ignorePrefixes?: string[];
    derivedOutputRules?: readonly string[];
  },
): ScopeComparison {
  const modified: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  for (const [file, digest] of after) {
    const previous = before.get(file);
    if (previous === undefined) {
      added.push(file);
      continue;
    }
    if (previous !== digest) modified.push(file);
  }
  for (const file of before.keys()) {
    if (!after.has(file)) removed.push(file);
  }
  const changed = [...modified, ...added, ...removed];
  const breaches = changed
    .filter((file) => !isUnderAnyRule(file, writeFacePrefixes))
    .filter((file) => !isUnderAnyRule(file, ignorePrefixes))
    .filter((file) => !isDerivedArtifact(file, derivedOutputRules))
    .sort();
  return { modified, added, removed, breaches };
}

/**
 * One write of the round, with the moment of it and the writer of it.
 *
 * The layer of a write is the fact that a round has to be able to say
 * about itself: "this round added no functionality" is a claim about the
 * **writes of this round**, and a claim about the whole repository is a
 * claim about something else. A file that the host changed before the round
 * began is not a write of the round, and a file that a role changed inside
 * the round is.
 *
 * The layer answers two questions for every changed file: *when* was it
 * written (the moment of the file itself, not the moment of the check),
 * and *who* may be named as its writer (the role whose write surface
 * covers it). A file that no write surface covers has no writer that may
 * be named, and the host says so in words instead of guessing.
 */
export interface WriteLayer {
  /** The path of the file, relative to the root of the repository. */
  readonly path: string;
  /** The moment of the last write of the file, when the file may be read. */
  readonly modifiedAt: string | null;
  /** Whether the file was written inside the window of the round. */
  readonly writtenInWindow: boolean;
  /** The role whose write surface covers the file, when one covers it. */
  readonly writer: string | null;
  /** What may be said about the write, in words. */
  readonly attribution: string;
}

/** The write surface of one role of the round. */
export interface RoleWriteFace {
  /** The name of the role. */
  readonly role: string;
  /** The rules of the paths that the role may write, relative to the root. */
  readonly rules: readonly string[];
}

/**
 * The moment of the last write of a file.
 *
 * The moment is the moment of the **file**: it says when the file was
 * written and not when the host looked at it. A file that cannot be read
 * has no moment, and the host writes `null` for it rather than a moment of
 * the check.
 */
export function modificationTimeOf(root: string, relativePath: string): number | null {
  try {
    return statSync(resolve(root, relativePath)).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * The layers of the writes of the round.
 *
 * The window of the round is the moment the baseline of the write face was
 * taken: everything that was written after that moment is a write of this
 * round, and everything that was written before it is not. The layers say
 * which of the two every changed file is, and they name the writer when a
 * write surface names one.
 */
export function layersOfWrites({
  root,
  changed,
  windowStartMs,
  roleWriteFaces = [],
}: {
  root: string;
  /** Every file of the tracked set whose content changed. */
  changed: readonly string[];
  /** The moment the baseline of the round was taken. */
  windowStartMs: number;
  /** The write surface of every role of the round. */
  roleWriteFaces?: readonly RoleWriteFace[];
}): WriteLayer[] {
  const layers: WriteLayer[] = [];
  for (const file of [...changed].sort()) {
    const moment = modificationTimeOf(root, file);
    const modifiedAt = moment === null ? null : new Date(moment).toISOString();
    const writtenInWindow = moment !== null && moment >= windowStartMs;
    const covering = roleWriteFaces.filter((face) => isUnderAnyRule(file, face.rules));
    const writer = covering.length === 1 ? (covering[0]!.role) : null;
    let attribution: string;
    if (moment === null) {
      attribution = "文件读不出来，写入时刻不可归因；内容未被角色核验";
    } else if (!writtenInWindow) {
      attribution = "这一轮开始之前就已被改过，不计为本轮写入";
    } else if (writer !== null) {
      attribution = `本轮窗口内的写入，写者＝${writer}（按写面归口）`;
    } else if (covering.length > 1) {
      attribution = `本轮窗口内的写入，写者不可归因（${covering.map((face) => face.role).join("、")} 的写面都覆盖它），内容未被角色核验`;
    } else {
      attribution = "本轮窗口内的写入，写者不可归因、内容未被角色核验";
    }
    layers.push({ path: file, modifiedAt, writtenInWindow, writer, attribution });
  }
  return layers;
}

/** The result of the comparison of the two baselines of the write face. */
export interface WriteFaceComparison {
  /** Every file of the tracked set whose content changed. */
  modified: string[];
  /** Every file that appeared inside the tracked set. */
  added: string[];
  /** Every file that disappeared from the tracked set: a deletion is visible. */
  removed: string[];
  /** Every changed file, in one list. */
  changed: string[];
  /** The changed files that lie inside the write face of the round. */
  insideWriteFace: string[];
  /** The changed files that lie outside the write face of the round. */
  outside: string[];
  /**
   * Every changed file that is a product of a build.
   *
   * A build rewrites them and removes from them whatever it does not
   * produce any more. They are recorded and they are never a breach: the
   * work of the roles is not judged by the leftovers of a build.
   */
  derived: string[];
}

/**
 * Compare the two baselines of the write face of the round.
 *
 * The comparison is made on the **content digest**, never on the moment of
 * the file: a file whose content changed and whose moment was kept is a
 * change, and a file whose moment changed and whose content did not is not
 * a change.
 */
export function compareWriteFace(
  before: FileDigestSet,
  after: FileDigestSet,
  {
    writeFacePrefixes = [],
    derivedOutputRules = [],
  }: { writeFacePrefixes?: string[]; derivedOutputRules?: readonly string[] } = {},
): WriteFaceComparison {
  const modified: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  for (const [file, digest] of after) {
    const previous = before.get(file);
    if (previous === undefined) {
      added.push(file);
      continue;
    }
    if (previous !== digest) modified.push(file);
  }
  for (const file of before.keys()) {
    if (!after.has(file)) removed.push(file);
  }
  const changed = [...modified, ...added, ...removed].sort();
  const insideWriteFace: string[] = [];
  const outside: string[] = [];
  const derived: string[] = [];
  for (const file of changed) {
    const isDerived = isDerivedArtifact(file, derivedOutputRules);
    if (isDerived) derived.push(file);
    if (isUnderAnyRule(file, writeFacePrefixes)) {
      insideWriteFace.push(file);
      continue;
    }
    // A build product outside the write face is not a breach of the scope:
    // the build writes it and removes from it on its own.
    if (isDerived) continue;
    outside.push(file);
  }
  return { modified, added, removed, changed, insideWriteFace, outside, derived };
}

/** The verdict of the check of the write face. */
export interface WriteFaceVerdict {
  ok: boolean;
  reason: string;
  comparison: WriteFaceComparison;
}

/**
 * Check the write face of the round.
 *
 * A round is a breach when a file of the tracked set that lies outside the
 * write face of the round changed, or when a file of the write face was
 * deleted. The writes **inside** the write face are the work of the round
 * and are counted, never a breach.
 */
export function verifyWriteFace({
  root,
  trackedPrefixes,
  writeFacePrefixes,
  derivedOutputRules = [],
  before,
}: {
  root: string;
  trackedPrefixes: string[];
  writeFacePrefixes: string[];
  /** The paths that the project named as the products of a build. */
  derivedOutputRules?: readonly string[];
  before: FileDigestSet;
}): WriteFaceVerdict {
  const after = snapshotScope(root, { prefixes: trackedPrefixes });
  const comparison = compareWriteFace(before, after, {
    writeFacePrefixes,
    derivedOutputRules,
  });
  // A build product that a build removed is not a deletion of the source:
  // the rule of the round protects the source, not the leftovers of a
  // build. The products are counted in the evidence instead.
  const deletedInsideFace = comparison.removed.filter(
    (file) =>
      isUnderAnyRule(file, writeFacePrefixes) &&
      !isDerivedArtifact(file, derivedOutputRules),
  );
  const problems: string[] = [];
  if (comparison.outside.length > 0) {
    problems.push(`the files that changed outside the write face: ${comparison.outside.join(", ")}`);
  }
  if (deletedInsideFace.length > 0) {
    problems.push(`the files of the write face that were deleted: ${deletedInsideFace.join(", ")}`);
  }
  return {
    ok: problems.length === 0,
    reason:
      problems.length === 0
        ? `every changed file is inside the write face of the round (${comparison.insideWriteFace.length} file(s) in the write face, ${comparison.derived.length} file(s) are products of a build)`
        : problems.join("; "),
    comparison,
  };
}
