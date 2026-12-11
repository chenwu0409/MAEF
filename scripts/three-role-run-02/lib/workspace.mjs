/**
 * The workspace of the run and the path policy around it.
 *
 * The run creates files outside the repository, under one approved temporary
 * root, and a few files inside the ignored `build/` directory of the
 * repository. Three rules hold there:
 *
 * - nothing is deleted: an earlier directory of the run is a **refusal**,
 *   not a reason to remove it. The evidence of an earlier round and the
 *   native library of an earlier round are evidence, and the run does not
 *   clean them up;
 * - nothing is written through a link: the approved root, its ancestors and
 *   every component of a target are checked, so that a junction cannot
 *   redirect a write or a removal somewhere else;
 * - a file of the run is created **exclusively**: an existing evidence file
 *   is never replaced, and the ledger of the attempts is created once and
 *   only once.
 */

import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { APPROVAL_SCOPE, SAFETY_CODES } from "./contract.mjs";

/**
 * Copy a directory tree.
 *
 * The copy is done file by file: the recursive copy of the runtime of Node
 * is not available on every machine of the laboratory, and a run that cannot
 * prepare its workspace is a refusal, not a surprise in the middle of the
 * run.
 */
function copyTree(source, target) {
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (entry.isDirectory()) {
      copyTree(from, to);
      continue;
    }
    if (entry.isSymbolicLink()) {
      throw new PathPolicyError("the fixture of the run must not contain a link", {
        from,
        code: SAFETY_CODES.path_policy,
      });
    }
    copyFileSync(from, to);
  }
}

/** Normalize a path for the comparison of two paths on Windows. */
export function normalizePath(value) {
  return String(value)
    .replace(/\//g, "\\")
    .replace(/\\+$/, "")
    .toLowerCase();
}

/**
 * True when `target` lies strictly inside `root`.
 *
 * The comparison is lexical and case insensitive. It says nothing about
 * links; the verification of the real path is a second, separate step.
 */
export function isInside(root, target) {
  const normalizedRoot = normalizePath(root);
  const normalizedTarget = normalizePath(target);
  if (normalizedRoot === "" || normalizedTarget === "") return false;
  if (normalizedTarget === normalizedRoot) return false;
  return normalizedTarget.startsWith(`${normalizedRoot}${sep}`);
}

/**
 * The failure of the path policy.
 *
 * The message of this error is always written by this module: it never
 * repeats the text of an untrusted input and never repeats the message of
 * the operating system. The details carry the fixed code of the problem.
 */
export class PathPolicyError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "PathPolicyError";
    this.details = { ...details, safe: true };
  }
}

/**
 * The chain of the components of an absolute path.
 *
 * The chain starts at the root of the drive and ends at the path itself.
 */
function pathChain(target) {
  const parts = [];
  let current = resolve(target);
  for (;;) {
    parts.unshift(current);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return parts;
}

/**
 * Verify that no component of a path is a link.
 *
 * Every component that exists is inspected. A component that is a symbolic
 * link or a junction is refused: the real target of the path would then be
 * a different place than the path that was verified. A component that does
 * not exist yet is skipped, because it cannot redirect anything; the
 * ancestors that do exist are still checked.
 *
 * The known race between the check and the write is not closed here: it is
 * a residual of the design, not a property that this function claims.
 */
export function verifyNoLinkComponents(target, { label = "the path" } = {}) {
  for (const element of pathChain(target)) {
    let stat;
    try {
      stat = lstatSync(element);
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      // The message of the operating system is not repeated: the label and
      // the fixed code of the problem are enough to find the place.
      return {
        ok: false,
        code: SAFETY_CODES.path_unreadable,
        reason: `${label} cannot be inspected (${SAFETY_CODES.path_unreadable})`,
        element,
      };
    }
    if (stat.isSymbolicLink()) {
      return {
        ok: false,
        code: SAFETY_CODES.path_policy,
        reason: `${label} passes through the link ${element}; the real target would differ from the verified path`,
        element,
      };
    }
  }
  return { ok: true, code: null, reason: null, element: null };
}

/**
 * Verify that a directory may be used as the approved root of the run.
 *
 * The root itself and every one of its ancestors have to be a real
 * directory and not a link. A root that is a junction would send the whole
 * run somewhere else, and the real path of the root would leave the place
 * that the owner approved.
 */
export function verifyRootChain(root) {
  return verifyNoLinkComponents(root, { label: "the approved temporary root" });
}

/**
 * Verify that a directory may be removed.
 *
 * The check has four parts:
 *
 * - the target is inside the approved root;
 * - the approved root and its ancestors are real directories and not links;
 * - every element of the chain from the root to the target is a real
 *   directory and not a link;
 * - the real path of the target is inside the real path of the root.
 *
 * The answer is `{ ok: false, reason }` when any part fails. Nothing is
 * removed by this function; it only answers the question.
 */
export function verifyRemovalTarget({ root, target }) {
  const resolvedRoot = resolve(root);
  const resolvedTarget = resolve(target);
  if (!isInside(resolvedRoot, resolvedTarget)) {
    return {
      ok: false,
      code: SAFETY_CODES.path_policy,
      reason: "the target is not inside the approved temporary root",
      realPath: null,
    };
  }
  const rootVerdict = verifyRootChain(resolvedRoot);
  if (!rootVerdict.ok) {
    return { ok: false, code: rootVerdict.code, reason: rootVerdict.reason, realPath: null };
  }
  const chain = [];
  let current = resolvedTarget;
  while (normalizePath(current) !== normalizePath(resolvedRoot)) {
    chain.unshift(current);
    const parent = dirname(current);
    if (parent === current) {
      return {
        ok: false,
        code: SAFETY_CODES.path_policy,
        reason: "the target is not below the approved temporary root",
        realPath: null,
      };
    }
    current = parent;
  }
  for (const element of chain) {
    let stat;
    try {
      stat = lstatSync(element);
    } catch {
      return {
        ok: false,
        code: SAFETY_CODES.path_unreadable,
        reason: `the path cannot be inspected (${SAFETY_CODES.path_unreadable})`,
        realPath: null,
      };
    }
    if (stat.isSymbolicLink()) {
      return {
        ok: false,
        code: SAFETY_CODES.path_policy,
        reason: "the path is a link; the deletion target would differ from the verified path",
        realPath: null,
      };
    }
    if (!stat.isDirectory()) {
      return {
        ok: false,
        code: SAFETY_CODES.path_policy,
        reason: "the path is not a directory",
        realPath: null,
      };
    }
  }
  let realRoot;
  let realTarget;
  try {
    realRoot = realpathSync(resolvedRoot);
    realTarget = realpathSync(resolvedTarget);
  } catch {
    return {
      ok: false,
      code: SAFETY_CODES.path_unreadable,
      reason: `the real path cannot be resolved (${SAFETY_CODES.path_unreadable})`,
      realPath: null,
    };
  }
  if (!isInside(realRoot, realTarget)) {
    return {
      ok: false,
      code: SAFETY_CODES.path_policy,
      reason: "the real path of the target is outside the real path of the approved root",
      realPath: realTarget,
    };
  }
  return { ok: true, code: null, reason: null, realPath: realTarget };
}

/**
 * Verify that a target of the run may be written.
 *
 * The target does not have to exist: a target that does not exist yet is
 * created by the run. What is refused is a target whose chain passes
 * through a link, because such a target would be written somewhere else
 * than the place that was verified.
 */
export function verifyWritableTarget(target, { label = "the target" } = {}) {
  const resolved = resolve(target);
  if (existsSync(resolved)) {
    let stat;
    try {
      stat = lstatSync(resolved);
    } catch {
      return {
        ok: false,
        code: SAFETY_CODES.path_unreadable,
        reason: `${label} cannot be inspected (${SAFETY_CODES.path_unreadable})`,
      };
    }
    if (stat.isSymbolicLink()) {
      return {
        ok: false,
        code: SAFETY_CODES.path_policy,
        reason: `${label} is a link; the write would land somewhere else`,
      };
    }
    if (!stat.isDirectory()) {
      return {
        ok: false,
        code: SAFETY_CODES.path_policy,
        reason: `${label} is not a directory`,
      };
    }
  }
  return verifyNoLinkComponents(resolved, { label });
}

/**
 * Verify the ledger of the one attempt before anything is written.
 *
 * The check runs **before** the first `mkdir` and before the first `open`:
 *
 * - the ledger has to live inside the approved temporary root;
 * - the approved root and its ancestors have to be real directories and not
 *   links, so that the root cannot send the write somewhere else;
 * - the directory of the ledger and the file of the ledger have to be free
 *   of links as well;
 * - a ledger that already exists has to be a readable record of an attempt
 *   of this run. A ledger that is damaged, that is a link, or that describes
 *   something else is a **refusal**: it is never deleted and never reset.
 *
 * The answer is `{ ok, code, reason, file }`. Nothing is written by this
 * function.
 */
export function verifyLedgerTarget({ root, dir, name }) {
  const resolvedRoot = resolve(root);
  const resolvedDir = resolve(dir);
  const file = join(resolvedDir, name);
  if (!isInside(resolvedRoot, resolvedDir)) {
    return {
      ok: false,
      code: SAFETY_CODES.ledger_path,
      reason: "the ledger of the attempt is not inside the approved temporary root",
      file: null,
    };
  }
  const rootVerdict = verifyRootChain(resolvedRoot);
  if (!rootVerdict.ok) {
    return { ok: false, code: rootVerdict.code, reason: rootVerdict.reason, file: null };
  }
  const dirVerdict = verifyNoLinkComponents(resolvedDir, { label: "the directory of the ledger" });
  if (!dirVerdict.ok) {
    return { ok: false, code: dirVerdict.code, reason: dirVerdict.reason, file: null };
  }
  const fileVerdict = verifyNoLinkComponents(file, { label: "the file of the ledger" });
  if (!fileVerdict.ok) {
    return { ok: false, code: fileVerdict.code, reason: fileVerdict.reason, file: null };
  }
  if (existsSync(file)) {
    let stat;
    try {
      stat = lstatSync(file);
    } catch {
      return {
        ok: false,
        code: SAFETY_CODES.ledger_damaged,
        reason:
          "the ledger of the attempt cannot be inspected; the run does not delete it and does not reset it",
        file,
      };
    }
    if (stat.isSymbolicLink()) {
      return {
        ok: false,
        code: SAFETY_CODES.ledger_path,
        reason: "the ledger of the attempt is a link; the run does not write through it",
        file,
      };
    }
    if (!stat.isFile()) {
      return {
        ok: false,
        code: SAFETY_CODES.ledger_damaged,
        reason:
          "the ledger of the attempt is not a file; the run does not delete it and does not reset it",
        file,
      };
    }
    let parsed = null;
    try {
      parsed = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      parsed = null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || parsed.scope !== APPROVAL_SCOPE) {
      return {
        ok: false,
        code: SAFETY_CODES.ledger_damaged,
        reason:
          "the ledger of the attempt is damaged; the run does not delete it and does not reset it",
        file,
      };
    }
  }
  return { ok: true, code: null, reason: null, file };
}

/**
 * Prepare the workspace of the run.
 *
 * Nothing is removed. A directory of the run that already exists is a
 * refusal: the native library of an earlier round and the fixture of an
 * earlier round are evidence, and this run does not delete them and does
 * not run on top of them.
 */
export function prepareWorkspace({ root, projectDir, instanceDataDir, fixtureDir, providerConfigSource }) {
  const resolvedRoot = resolve(root);
  for (const target of [projectDir, instanceDataDir]) {
    if (!isInside(resolvedRoot, resolve(target))) {
      throw new PathPolicyError(
        "the workspace of the run is not inside the approved temporary root",
        { target, code: SAFETY_CODES.path_policy },
      );
    }
  }
  const rootVerdict = verifyRootChain(resolvedRoot);
  if (!rootVerdict.ok) {
    throw new PathPolicyError(rootVerdict.reason, {
      root: resolvedRoot,
      code: rootVerdict.code,
    });
  }
  for (const target of [projectDir, instanceDataDir]) {
    if (existsSync(target)) {
      throw new PathPolicyError(
        "a directory of this run already exists; the run does not delete it and does not run on top of it",
        { target, code: SAFETY_CODES.path_policy },
      );
    }
    const verdict = verifyWritableTarget(target, { label: "the directory of the run" });
    if (!verdict.ok) {
      throw new PathPolicyError(verdict.reason, { target, code: verdict.code });
    }
  }
  mkdirSync(projectDir, { recursive: true });
  mkdirSync(instanceDataDir, { recursive: true });
  // The home of the isolated instance: the runtime looks for the
  // configuration, the plugins and the skills of the user in places that
  // are relative to the home directory, and the home of the instance is a
  // directory of the run and not the home of the user.
  mkdirSync(join(instanceDataDir, "home"), { recursive: true });
  copyTree(fixtureDir, projectDir);
  const instanceConfigDir = join(instanceDataDir, "config", "opencode");
  mkdirSync(instanceConfigDir, { recursive: true });
  copyFileSync(providerConfigSource, join(instanceConfigDir, "opencode.json"));
  return { root: resolvedRoot, projectDir: resolve(projectDir), instanceDataDir: resolve(instanceDataDir) };
}

/**
 * Write the evidence of a run into a new file.
 *
 * The file is created **exclusively**: the check and the creation are one
 * operation, so two runners that pick the same name cannot overwrite each
 * other and an existing evidence file is never replaced.
 */
export function writeEvidenceFile({ dir, name, payload }) {
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // The message of the operating system is not repeated.
    throw new PathPolicyError(
      `the directory of the evidence could not be created (${SAFETY_CODES.evidence_write})`,
      { dir, code: SAFETY_CODES.evidence_write },
    );
  }
  const file = join(dir, name);
  const text = `${JSON.stringify(payload, null, 2)}\n`;
  let handle;
  try {
    handle = openSync(file, "wx", 0o600);
  } catch (error) {
    if (error?.code === "EEXIST") {
      throw new PathPolicyError("the evidence file of this run already exists and is never overwritten", {
        file,
        code: SAFETY_CODES.evidence_exists,
      });
    }
    // The message of the operating system is not repeated.
    throw new PathPolicyError(`the evidence file could not be created (${SAFETY_CODES.evidence_write})`, {
      file,
      code: SAFETY_CODES.evidence_write,
    });
  }
  try {
    writeFileSync(handle, text, { encoding: "utf8" });
  } finally {
    closeSync(handle);
  }
  return file;
}

/**
 * Reserve the one attempt of the run.
 *
 * The ledger is created **exclusively** and it is never removed: a run
 * that failed, a runner that was stopped and a machine that was restarted
 * all find the same file and refuse a second attempt. The reservation
 * happens before the first process of the run starts, so two runners that
 * race each other cannot both run.
 *
 * **The chain of the paths is verified before the first write.** The
 * approved root, its ancestors, the directory of the ledger and the file of
 * the ledger are checked before the first `mkdir` and before the first
 * `open`: a root or a ledger that is a link would send the write outside of
 * the place that the owner approved. A ledger that already exists and that
 * is damaged is a refusal; it is never deleted and never reset.
 */
export function reserveAttempt({ root, dir, name, payload }) {
  const verdict = verifyLedgerTarget({ root, dir, name });
  if (!verdict.ok) {
    throw new PathPolicyError(verdict.reason, {
      code: verdict.code,
      dir,
      file: verdict.file,
    });
  }
  if (existsSync(verdict.file)) {
    throw new PathPolicyError(
      "the one attempt of this run was already reserved; the run is not repeated",
      { file: verdict.file, code: SAFETY_CODES.ledger_reserved },
    );
  }
  mkdirSync(dir, { recursive: true });
  // The directory that was just created is checked again: a link that
  // appeared between the check and the creation is refused before the file
  // is written.
  const afterVerdict = verifyNoLinkComponents(resolve(dir), {
    label: "the directory of the ledger",
  });
  if (!afterVerdict.ok) {
    throw new PathPolicyError(afterVerdict.reason, {
      code: afterVerdict.code,
      dir,
      file: verdict.file,
    });
  }
  let handle;
  try {
    handle = openSync(verdict.file, "wx", 0o600);
  } catch (error) {
    if (error?.code === "EEXIST") {
      throw new PathPolicyError(
        "the one attempt of this run was already reserved; the run is not repeated",
        { file: verdict.file, code: SAFETY_CODES.ledger_reserved },
      );
    }
    throw new PathPolicyError(`the attempt could not be reserved (${SAFETY_CODES.ledger_write})`, {
      file: verdict.file,
      code: SAFETY_CODES.ledger_write,
    });
  }
  try {
    writeFileSync(handle, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8" });
  } finally {
    closeSync(handle);
  }
  return verdict.file;
}

/**
 * True when the one attempt of the run was already reserved.
 *
 * The answer is a plain reading of the ledger. It never removes the file.
 */
export function attemptReserved({ dir, name }) {
  return existsSync(join(dir, name));
}
