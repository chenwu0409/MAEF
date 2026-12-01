/**
 * The workspace of the run and the path policy around it.
 *
 * 提升自 `scripts/three-role-run-02/lib/workspace.mjs`，原件留档未改。
 *
 * The run creates files outside the repository, under one approved temporary
 * root, and a few files inside the ignored `build/` directory of the
 * repository. Three rules hold there:
 *
 * - nothing is deleted: an earlier directory of the run is a **refusal**,
 *   not a reason to remove it;
 * - nothing is written through a link: the approved root, its ancestors and
 *   every component of a target are checked;
 * - a file of the run is created **exclusively**: an existing evidence file
 *   is never replaced, and the ledger of the attempts is created once and
 *   only once.
 */

import {
  closeSync,
  constants,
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
import { ATTEMPT_LEDGER_SCOPE, SAFETY_CODES } from "./contract.js";

/**
 * Copy a directory tree.
 *
 * The copy is done file by file: the recursive copy of the runtime of Node
 * is not available on every machine of the laboratory.
 */
function copyTree(source: string, target: string): void {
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
export function normalizePath(value: unknown): string {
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
export function isInside(root: string, target: string): boolean {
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
  readonly details: Record<string, unknown>;

  constructor(message: string | null, details: Record<string, unknown> = {}) {
    super(
      typeof message === "string" && message !== ""
        ? message
        : "the path policy refused the target of the run",
    );
    this.name = "PathPolicyError";
    this.details = { ...details, safe: true };
  }
}

/**
 * The chain of the components of an absolute path.
 */
function pathChain(target: string): string[] {
  const parts: string[] = [];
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
 */
export function verifyNoLinkComponents(
  target: string,
  { label = "the path" }: { label?: string } = {},
): { ok: boolean; code: string | null; reason: string | null; element: string | null } {
  for (const element of pathChain(target)) {
    let stat;
    try {
      stat = lstatSync(element);
    } catch (error) {
      if ((error as { code?: string })?.code === "ENOENT") continue;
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
 */
export function verifyRootChain(root: string): {
  ok: boolean;
  code: string | null;
  reason: string | null;
  element: string | null;
} {
  return verifyNoLinkComponents(root, { label: "the approved temporary root" });
}

/**
 * Verify that a directory may be removed.
 */
export function verifyRemovalTarget({
  root,
  target,
}: {
  root: string;
  target: string;
}): { ok: boolean; code: string | null; reason: string | null; realPath: string | null } {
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
  const chain: string[] = [];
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
  let realRoot: string;
  let realTarget: string;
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
 */
export function verifyWritableTarget(
  target: string,
  { label = "the target" }: { label?: string } = {},
): { ok: boolean; code: string | null; reason: string | null } {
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
 * The check runs **before** the first `mkdir` and before the first `open`.
 */
export function verifyLedgerTarget({
  root,
  dir,
  name,
}: {
  root: string;
  dir: string;
  name: string;
}): { ok: boolean; code: string | null; reason: string | null; file: string | null } {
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
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      parsed = null;
    }
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      (parsed as { scope?: unknown }).scope !== ATTEMPT_LEDGER_SCOPE
    ) {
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
 * refusal.
 */
export function prepareWorkspace({
  root,
  projectDir,
  instanceDataDir,
  fixtureDir,
  providerConfigSource,
}: {
  root: string;
  projectDir: string;
  instanceDataDir: string;
  fixtureDir: string;
  providerConfigSource: string;
}): { root: string; projectDir: string; instanceDataDir: string } {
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
  mkdirSync(join(instanceDataDir, "home"), { recursive: true });
  copyTree(fixtureDir, projectDir);
  const instanceConfigDir = join(instanceDataDir, "config", "opencode");
  mkdirSync(instanceConfigDir, { recursive: true });
  copyFileSync(providerConfigSource, join(instanceConfigDir, "opencode.json"));
  return { root: resolvedRoot, projectDir: resolve(projectDir), instanceDataDir: resolve(instanceDataDir) };
}

/**
 * Install the configuration of the provider in the configuration of the
 * isolated instance.
 *
 * 为什么: 隔离实例只在自己的配置目录(`OPENCODE_CONFIG_DIR`)里找 provider 的
 * 配置;那个目录里没有这份文件时,实例根本不认识这个 provider,就绪闸门就只能
 * 等到本轮的截止时间。这一步因此发生在实例启动**之前**,并且只复制那一个文件:
 * 配置里写的是凭据的环境变量名,真实凭据永远不落盘。
 *
 * The copy is **exclusive**: a configuration that is already in place with
 * another content is a refusal and is never overwritten. The round of the
 * run may not run on top of the leftovers of an earlier attempt, and a
 * silent overwrite would hide them. A configuration that is already in place
 * with the same content is accepted: the file is already where it belongs.
 */
export function installProviderConfig({
  instanceDataDir,
  providerConfigSource,
  tempRoot,
}: {
  instanceDataDir: string;
  providerConfigSource: string;
  tempRoot?: string;
}): { installed: boolean; file: string } {
  const resolvedInstanceDataDir = resolve(instanceDataDir);
  if (tempRoot !== undefined && !isInside(resolve(tempRoot), resolvedInstanceDataDir)) {
    throw new PathPolicyError(
      "the data of the isolated instance is not inside the approved temporary root",
      { target: resolvedInstanceDataDir, code: SAFETY_CODES.path_policy },
    );
  }

  // The source is a material of the round: it is read and never written.
  const source = resolve(providerConfigSource);
  const sourceVerdict = verifyNoLinkComponents(source, {
    label: "the configuration of the provider",
  });
  if (!sourceVerdict.ok) {
    throw new PathPolicyError(sourceVerdict.reason, { code: sourceVerdict.code });
  }
  if (!existsSync(source)) {
    throw new PathPolicyError("the configuration of the provider does not exist", {
      file: source,
      code: SAFETY_CODES.path_policy,
    });
  }
  let sourceStat;
  try {
    sourceStat = lstatSync(source);
  } catch {
    throw new PathPolicyError("the configuration of the provider cannot be inspected", {
      file: source,
      code: SAFETY_CODES.path_unreadable,
    });
  }
  if (sourceStat.isSymbolicLink()) {
    throw new PathPolicyError(
      "the configuration of the provider is a link; the run does not read through it",
      { file: source, code: SAFETY_CODES.path_policy },
    );
  }
  if (!sourceStat.isFile()) {
    throw new PathPolicyError("the configuration of the provider is not a file", {
      file: source,
      code: SAFETY_CODES.path_policy,
    });
  }

  // The target is the configuration directory of the isolated instance: it
  // has to be a directory and no component of it may be a link.
  const configDir = join(resolvedInstanceDataDir, "config", "opencode");
  const target = join(configDir, "opencode.json");
  const dirVerdict = verifyWritableTarget(configDir, {
    label: "the configuration directory of the isolated instance",
  });
  if (!dirVerdict.ok) {
    throw new PathPolicyError(dirVerdict.reason, {
      target: configDir,
      code: dirVerdict.code,
    });
  }

  if (existsSync(target)) {
    let targetStat;
    try {
      targetStat = lstatSync(target);
    } catch {
      throw new PathPolicyError(
        "the configuration of the provider in the isolated instance cannot be inspected",
        { file: target, code: SAFETY_CODES.path_unreadable },
      );
    }
    if (targetStat.isSymbolicLink()) {
      throw new PathPolicyError(
        "the configuration of the provider in the isolated instance is a link; the run does not write through it",
        { file: target, code: SAFETY_CODES.path_policy },
      );
    }
    if (!targetStat.isFile()) {
      throw new PathPolicyError(
        "the configuration of the provider in the isolated instance is not a file",
        { file: target, code: SAFETY_CODES.path_policy },
      );
    }
    let same = false;
    try {
      same = readFileSync(target).equals(readFileSync(source));
    } catch {
      same = false;
    }
    if (!same) {
      throw new PathPolicyError(
        "the configuration of the provider is already in the isolated instance with another content; the run does not overwrite it",
        { file: target, code: SAFETY_CODES.path_policy },
      );
    }
    return { installed: false, file: target };
  }

  mkdirSync(configDir, { recursive: true });
  const afterVerdict = verifyNoLinkComponents(target, {
    label: "the configuration of the provider in the isolated instance",
  });
  if (!afterVerdict.ok) {
    throw new PathPolicyError(afterVerdict.reason, { code: afterVerdict.code });
  }
  try {
    copyFileSync(source, target, constants.COPYFILE_EXCL);
  } catch {
    // The message of the operating system is not repeated: it can carry a
    // fragment of the path of the run.
    throw new PathPolicyError(
      "the configuration of the provider could not be installed in the isolated instance",
      { file: target, code: SAFETY_CODES.path_policy },
    );
  }
  return { installed: true, file: target };
}

/**
 * Write the evidence of a run into a new file.
 *
 * The file is created **exclusively**: an existing evidence file is never
 * replaced.
 */
export function writeEvidenceFile({
  dir,
  name,
  payload,
}: {
  dir: string;
  name: string;
  payload: unknown;
}): string {
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    throw new PathPolicyError(
      `the directory of the evidence could not be created (${SAFETY_CODES.evidence_write})`,
      { dir, code: SAFETY_CODES.evidence_write },
    );
  }
  const file = join(dir, name);
  const text = `${JSON.stringify(payload, null, 2)}\n`;
  let handle: number;
  try {
    handle = openSync(file, "wx", 0o600);
  } catch (error) {
    if ((error as { code?: string })?.code === "EEXIST") {
      throw new PathPolicyError("the evidence file of this run already exists and is never overwritten", {
        file,
        code: SAFETY_CODES.evidence_exists,
      });
    }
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
 * The ledger is created **exclusively** and it is never removed.
 */
export function reserveAttempt({
  root,
  dir,
  name,
  payload,
}: {
  root: string;
  dir: string;
  name: string;
  payload: unknown;
}): string {
  const verdict = verifyLedgerTarget({ root, dir, name });
  if (!verdict.ok) {
    throw new PathPolicyError(verdict.reason, {
      code: verdict.code,
      dir,
      file: verdict.file,
    });
  }
  const ledgerFile = verdict.file ?? join(resolve(dir), name);
  if (existsSync(ledgerFile)) {
    throw new PathPolicyError(
      "the one attempt of this run was already reserved; the run is not repeated",
      { file: ledgerFile, code: SAFETY_CODES.ledger_reserved },
    );
  }
  mkdirSync(dir, { recursive: true });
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
  let handle: number;
  try {
    handle = openSync(ledgerFile, "wx", 0o600);
  } catch (error) {
    if ((error as { code?: string })?.code === "EEXIST") {
      throw new PathPolicyError(
        "the one attempt of this run was already reserved; the run is not repeated",
        { file: ledgerFile, code: SAFETY_CODES.ledger_reserved },
      );
    }
    throw new PathPolicyError(`the attempt could not be reserved (${SAFETY_CODES.ledger_write})`, {
      file: ledgerFile,
      code: SAFETY_CODES.ledger_write,
    });
  }
  try {
    writeFileSync(handle, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8" });
  } finally {
    closeSync(handle);
  }
  return ledgerFile;
}

/** True when the one attempt of the run was already reserved. */
export function attemptReserved({ dir, name }: { dir: string; name: string }): boolean {
  return existsSync(join(dir, name));
}
