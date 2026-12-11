/**
 * The write surface of the guardian and the commands it may run.
 *
 * The mode is a strict one: it does not pretend that a shell is isolated by
 * the operating system. What it does instead is hold three facts apart:
 *
 * 1. The **file tools** of the guardian write into its own verification
 *    workspace and nowhere else, and that workspace does not overlap the
 *    write surface of the builder. This part is checked by the program.
 * 2. The **commands** of the guardian are the ones that the owner put on
 *    the approved verification list. Every entry of that list names the
 *    paths it writes, and the paths are the owner's declaration: the
 *    program cannot see where a `.cmd` writes, so it does not claim to
 *    have verified it. A declared path that reaches into the verification
 *    workspace is refused, because a command that writes the evidence of
 *    verification is not a verification.
 * 3. The **network** of the guardian is empty. A reviewer that reaches a
 *    host reaches the vendor as well.
 *
 * The decision of the owner on 2026-11-25 (D1) is the shape of a limited
 * shell: the guardian keeps the right to design its own route of
 * verification, and it may only walk the approved list.
 *
 * The card B1-S1-CT of 2026-11-27 adds three more facts, and they are
 * facts of the **program** and not of the owner:
 *
 * - the **workspace of the reviewer** is derived by the host and isolated
 *   by project and by round. It need not be inside the project: the
 *   default is a workspace **outside** the project, and the shape of the
 *   path, the project that owns it, the round that owns it and the root
 *   that isolates it are facts of the round.
 * - the **five write-location classes** say where a toolchain may write.
 *   Every class is a configured boundary and not an open field: a write
 *   location that is not registered is reported as a gap that names the
 *   class, the toolchain and the missing declaration.
 * - the **path protection** between the write surface of the modifier and
 *   the workspace of the reviewer is hard: the comparison is made on the
 *   resolved paths (a link is followed), on the branch of the tree (a
 *   parent covers a child), on the case (Windows does not hold two files
 *   whose names differ only in their case) and on the links themselves (a
 *   path that reaches the protected area through a link is a conflict as
 *   well). The conflict is reported **before** a session is created, and
 *   it names both paths.
 */
import { lstatSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import {
  checkScopeSubset,
  COMMAND_REQUEST_FIELD,
  comparePathRelation,
  isInsideScope,
  isSafeRelativePath,
  type WorkLoopRole,
} from "@maef/orchestrator";
import type { RoleGrant } from "./role-permissions.js";

/**
 * One command the owner approved the guardian to run, and what it writes.
 *
 * `output_paths` is the declaration of the owner, not a measurement of the
 * program: the program cannot know where a script writes. It is kept
 * because a declaration that is written down can be audited, and a
 * declaration that is not written down cannot be.
 */
export interface GuardianVerificationCommand {
  /** The command, the whole string. */
  readonly command: string;
  /**
   * The paths the command writes.
   *
   * A path inside the project is relative to it; a path outside the
   * project (the log of a trial, for instance) is absolute. A path that
   * is absolute and lies inside the project is refused: one path has one
   * shape, so that a reader does not have to guess which one it is.
   */
  readonly output_paths: readonly string[];
}

/* ------------------------------------------------------------------ *
 * The five write-location classes
 * ------------------------------------------------------------------ */

/**
 * The five classes of a write location.
 *
 * The classes are the answer to the question "where may this toolchain
 * write?". Every class is a **configured** boundary: the program does not
 * decide that a directory may be written, it reads the configuration of
 * the round and checks the write locations against it.
 */
export const WRITE_LOCATION_CLASSES = Object.freeze([
  "install_dependencies",
  "shared_read_only_cache",
  "role_specific_writable_cache",
  "build_output",
  "verification_evidence",
] as const);

export type WriteLocationClass = (typeof WRITE_LOCATION_CLASSES)[number];

/** One registered write location: a class, a toolchain and its boundary. */
export interface WriteLocationRule {
  /** The class this boundary belongs to. */
  readonly class: WriteLocationClass;
  /** The toolchain this boundary is for. */
  readonly toolchain: string;
  /**
   * The paths the toolchain may write.
   *
   * A path inside the project is relative to it; a path outside of it is
   * absolute. The boundary is not open: a path that the rule does not
   * cover is not covered by the class.
   */
  readonly paths: readonly string[];
  /** Whether the boundary is writable or is a cache that is only read. */
  readonly mode?: "writable" | "read_only";
}

/** The five classes of a round, as the configuration registers them. */
export interface WriteLocationRegistry {
  readonly classes: readonly WriteLocationRule[];
}

/** What the program found for one write location. */
export interface WriteLocationMatch {
  /** The class the write location belongs to, when it belongs to one. */
  readonly class: WriteLocationClass | null;
  /** The rule that covers the write location, when one covers it. */
  readonly rule: WriteLocationRule | null;
  /** Whether the boundary is writable. */
  readonly writable: boolean;
}

const NO_MATCH: WriteLocationMatch = Object.freeze({
  class: null,
  rule: null,
  writable: false,
});

/**
 * Read the registry of the write locations out of a configuration.
 *
 * The shape is read strictly: an entry that is not an object, a class
 * that is not one of the five, a toolchain that is not a name or a path
 * that is not a string is refused. The function returns null when the
 * registry cannot be read, and the caller refuses the run.
 */
export function writeLocationRegistryOf(value: unknown): WriteLocationRegistry | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const raw = record["classes"];
  if (!Array.isArray(raw)) return null;
  const classes: WriteLocationRule[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return null;
    const item = entry as Record<string, unknown>;
    const klass = item["class"];
    if (typeof klass !== "string" || !WRITE_LOCATION_CLASSES.includes(klass as WriteLocationClass)) {
      return null;
    }
    const toolchain = item["toolchain"];
    if (typeof toolchain !== "string" || toolchain.trim() === "") return null;
    const paths = item["paths"];
    if (!Array.isArray(paths) || paths.some((path) => typeof path !== "string")) return null;
    const mode = item["mode"];
    if (mode !== undefined && mode !== "writable" && mode !== "read_only") return null;
    classes.push({
      class: klass as WriteLocationClass,
      toolchain: toolchain.trim(),
      paths: paths as readonly string[],
      ...(mode === undefined ? {} : { mode }),
    });
  }
  return { classes };
}

/**
 * The class a write location belongs to.
 *
 * The toolchain decides: a path that is registered for one toolchain is
 * not registered for another one. A write location that no rule of that
 * toolchain covers belongs to no class at all, and the program says so
 * instead of guessing.
 */
export function classifyWriteLocation(
  registry: WriteLocationRegistry,
  toolchain: string,
  path: string,
): WriteLocationMatch {
  for (const rule of registry.classes) {
    if (rule.toolchain !== toolchain) continue;
    for (const bound of rule.paths) {
      if (!boundCovers(bound, path)) continue;
      return {
        class: rule.class,
        rule,
        writable: (rule.mode ?? "writable") === "writable",
      };
    }
  }
  return NO_MATCH;
}

/**
 * The gap that a write location leaves open.
 *
 * The message names the three things that a human needs to close the gap:
 * the **class** that is missing, the **toolchain** that writes there and
 * the **declaration** (`output_paths` of the command) that is missing. It
 * also says what does not happen instead: the location is not opened up,
 * and the round is not opened up again to get around it.
 */
export function writeLocationGapMessage(
  toolchain: string,
  path: string,
  command: string,
): string {
  return (
    `the write location ${path} of the toolchain ${toolchain} is not registered in any of the five write-location classes ` +
    `(${WRITE_LOCATION_CLASSES.join(", ")}): ` +
    `add an output_paths declaration of ${path} to the command ${command} and register the class that holds it; ` +
    `the write location is not opened up instead, and no new round is opened up to get around it`
  );
}

/** Whether one registered boundary covers one write location. */
function boundCovers(bound: string, path: string): boolean {
  if (isAbsolute(bound)) {
    if (!isAbsolute(path)) return false;
    return comparePathRelation(path, bound) !== "none";
  }
  if (isAbsolute(path)) return false;
  return isInsideScope("files", path, bound);
}

/**
 * The toolchain a command belongs to.
 *
 * The name of the helper is the toolchain: `maef-test.cmd` is the
 * toolchain `maef-test`, and `git` is the toolchain `git`. The name is
 * read out of the command itself, so that a command that is not on the
 * list of the round has no toolchain and no write location.
 */
export function toolchainOfCommand(command: string): string {
  const tokens = command.trim().split(/\s+/).filter((token) => token !== "");
  for (const token of tokens) {
    const file = /([A-Za-z0-9._-]+)\.(cmd|bat|exe|mjs|cjs|js|ps1|sh)$/i.exec(token);
    if (file) return (file[1] ?? "").toLowerCase();
  }
  const wrappers = new Set(["cmd", "/c", "/k", "powershell", "pwsh", "sh", "bash", "call"]);
  for (const token of tokens) {
    if (wrappers.has(token.toLowerCase())) continue;
    return token.toLowerCase();
  }
  return "";
}

/* ------------------------------------------------------------------ *
 * The workspace of the reviewer
 * ------------------------------------------------------------------ */

/** The two shapes a verification workspace may have. */
export type ReviewerWorkspaceShape = "external_absolute" | "in_project_relative";

/**
 * The workspace of the reviewer, as the host derived it.
 *
 * The four facts below are the facts of the round (AC-137): the **shape**
 * of the path, the **project** that owns the workspace, the **round** that
 * owns it and the **root** that isolates it from every other workspace of
 * the same project.
 */
export interface ReviewerWorkspace {
  /** The absolute path of the workspace. */
  readonly path: string;
  /** Whether the workspace is outside the project or inside it. */
  readonly shape: ReviewerWorkspaceShape;
  /** The project that owns the workspace. */
  readonly owning_project: string;
  /** The round that owns the workspace. */
  readonly owning_run: string;
  /** The root that holds every round of the project and nothing else. */
  readonly isolation_root: string;
  /** The path of the workspace inside the project, when it is inside. */
  readonly relative_path: string | null;
  /** The base the external workspace is derived from, when it is external. */
  readonly external_base: string | null;
}

/** What the host knows when it derives the workspace of the reviewer. */
export interface ReviewerWorkspaceInput {
  /** The directory of the code of the product. */
  readonly projectDir: string;
  /** The round. */
  readonly runId: string;
  /** The project the round belongs to. */
  readonly projectRef?: string;
  /**
   * The shape of the workspace.
   *
   * The default is **external**: the workspace of the reviewer is derived
   * outside of the project, so that the verification of the reviewer
   * cannot reach the delivery of the modifier. A round that wants the
   * workspace inside the project says so.
   */
  readonly mode?: "external" | "in_project";
  /** The base of the external workspace. */
  readonly externalBase?: string;
  /** The root of the workspace inside the project. */
  readonly inProjectRoot?: string;
  /** The environment the derivation reads. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

/** The default root of the workspace of the reviewer inside the project. */
export const DEFAULT_IN_PROJECT_REVIEW_ROOT = "build/verification/maef-reviewer";

/**
 * Derive the workspace of the reviewer.
 *
 * The workspace is isolated by **project and by round**: the isolation
 * root holds every round of one project and nothing else, and the
 * workspace of one round is a directory below it. Two rounds of two
 * projects therefore never share a workspace, and two rounds of the same
 * project never share one either.
 *
 * The function writes nothing: it derives the path and the facts of that
 * path.
 */
export function deriveReviewerWorkspace(input: ReviewerWorkspaceInput): ReviewerWorkspace {
  const mode = input.mode ?? "external";
  const projectSlug = slugOf(input.projectRef ?? basename(input.projectDir), "project");
  const runSlug = slugOf(input.runId, "run");
  if (mode === "in_project") {
    const relativeRoot = normaliseRelative(input.inProjectRoot ?? DEFAULT_IN_PROJECT_REVIEW_ROOT);
    return {
      path: normaliseAbsolute(resolve(input.projectDir, relativeRoot)),
      shape: "in_project_relative",
      owning_project: projectSlug,
      owning_run: runSlug,
      isolation_root: normaliseAbsolute(resolve(input.projectDir)),
      relative_path: relativeRoot,
      external_base: null,
    };
  }
  const base = externalBaseOf(input);
  const isolationRoot = join(base, projectSlug);
  return {
    path: normaliseAbsolute(join(isolationRoot, runSlug)),
    shape: "external_absolute",
    owning_project: projectSlug,
    owning_run: runSlug,
    isolation_root: normaliseAbsolute(isolationRoot),
    relative_path: null,
    external_base: normaliseAbsolute(base),
  };
}

/**
 * The base the external workspace is derived from.
 *
 * The base is named first by the round, then by the environment of the
 * machine (`MAEF_REVIEWER_BASE`, then the data root `MAEF_HOME`), and
 * only then by the temporary directory of the machine. The last one is
 * volatile: a workspace below it does not survive a cleaning of the
 * machine, and a round that keeps its evidence says where the base is.
 */
function externalBaseOf(input: ReviewerWorkspaceInput): string {
  const environment = input.environment ?? process.env;
  const named = input.externalBase?.trim();
  if (named !== undefined && named !== "") return resolve(named);
  const base = environment["MAEF_REVIEWER_BASE"]?.trim();
  if (base !== undefined && base !== "") return resolve(base);
  const dataRoot = environment["MAEF_HOME"]?.trim();
  if (dataRoot !== undefined && dataRoot !== "") return join(resolve(dataRoot), "core", "reviewer");
  return join(tmpdir(), "maef-reviewer");
}

/* ------------------------------------------------------------------ *
 * The path protection between the modifier and the reviewer
 * ------------------------------------------------------------------ */

/** The four classes of a conflict between two write surfaces. */
export type PathConflictClass = "realpath_link" | "parent_child" | "case_difference" | "link_bypass";

/** One conflict between the write surface of the modifier and the workspace. */
export interface PathConflict {
  /** The class of the conflict. */
  readonly class: PathConflictClass;
  /** The path of the modifier. */
  readonly modifier_path: string;
  /** The path of the workspace of the reviewer. */
  readonly protected_path: string;
  /** Why the two paths are a conflict. */
  readonly reason: string;
}

/**
 * Look for the conflicts between a write surface and a protected area.
 *
 * The comparison is made in four steps, and every step is a class of its
 * own:
 *
 * 1. **parent_child**: the two paths are on the same branch of the tree.
 *    A write surface that covers the parent of the workspace writes the
 *    workspace; a write surface below the workspace is inside it.
 * 2. **case_difference**: the two paths name the same place with a
 *    different case. Windows does not hold two files whose names differ
 *    only in their case, so the difference of the case is a difference of
 *    nothing at all there.
 * 3. **realpath_link**: the two paths do not overlap as they are written,
 *    and they do overlap once the links are resolved. The protected area
 *    is reached through a link, and a string comparison does not see it.
 * 4. **link_bypass**: the write surface of the modifier reaches the
 *    protected area **through a link of its own**. The path as it is
 *    written says nothing about the place it reaches.
 *
 * The function reads the file system and writes nothing.
 */
export function detectPathConflicts(
  project: string,
  modifierRules: readonly string[],
  protectedRoot: string,
): readonly PathConflict[] {
  const conflicts: PathConflict[] = [];
  const protectedAbs = normaliseAbsolute(resolve(protectedRoot));
  const protectedReal = realPathOf(protectedAbs);
  for (const rule of modifierRules) {
    const base = baseOfRule(rule);
    const absolute = normaliseAbsolute(resolve(project, base));
    const literal = comparePathRelation(absolute, protectedAbs);
    if (literal !== "none") {
      conflicts.push({
        class: "parent_child",
        modifier_path: absolute,
        protected_path: protectedAbs,
        reason:
          `the write surface of the modifier (${absolute}) and the verification workspace of the reviewer ` +
          `(${protectedAbs}) are on the same branch of the tree`,
      });
      continue;
    }
    const insensitive = comparePathRelation(absolute, protectedAbs, { caseInsensitive: true });
    if (insensitive !== "none") {
      conflicts.push({
        class: "case_difference",
        modifier_path: absolute,
        protected_path: protectedAbs,
        reason:
          `the write surface of the modifier (${absolute}) and the verification workspace of the reviewer ` +
          `(${protectedAbs}) name the same place with a different case`,
      });
      continue;
    }
    const real = comparePathRelation(realPathOf(absolute), protectedReal, { caseInsensitive: true });
    if (real === "none") continue;
    const throughLink = hasLinkComponent(absolute);
    conflicts.push({
      class: throughLink ? "link_bypass" : "realpath_link",
      modifier_path: absolute,
      protected_path: protectedAbs,
      reason: throughLink
        ? `the write surface of the modifier (${absolute}) reaches the verification workspace of the reviewer ` +
          `(${protectedAbs}) through a link`
        : `the verification workspace of the reviewer (${protectedAbs}) and the write surface of the modifier ` +
          `(${absolute}) are the same place once the links are resolved`,
    });
  }
  return conflicts;
}

/**
 * The base of a path rule: the path the rule speaks about.
 *
 * A rule of a directory is that directory, a rule of a file is that file.
 */
function baseOfRule(rule: string): string {
  if (rule.endsWith("/**")) return rule.slice(0, -3);
  if (rule.endsWith("/*")) return rule.slice(0, -2);
  return rule;
}

/** The path as one string: the separators of one platform, no trailing one. */
function normaliseAbsolute(path: string): string {
  const resolved = resolve(path).split("\\").join("/");
  return resolved.length > 1 ? resolved.replace(/\/+$/, "") : resolved;
}

/** The relative path as one string: the separators of one platform. */
function normaliseRelative(path: string): string {
  return path.split("\\").join("/").replace(/^\.\//, "").replace(/\/+$/, "");
}

/** A name that may be used as a directory of a workspace. */
function slugOf(value: string, fallback: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\.{2,}/g, ".");
  return slug === "" ? fallback : slug;
}

/**
 * The real path of a path: the links are resolved.
 *
 * The deepest part of the path that exists is resolved, and the rest of
 * the path is put back below it. A path that does not exist at all is
 * returned as it is written, with its links unresolved: there is nothing
 * to resolve.
 */
function realPathOf(path: string): string {
  const absolute = resolve(path);
  const parts = absolute.split(/[\\/]+/).filter((part) => part !== "");
  if (parts.length === 0) return normaliseAbsolute(absolute);
  const drive = /^[A-Za-z]:$/.test(parts[0] ?? "") ? parts[0] : null;
  const rest = drive === null ? parts : parts.slice(1);
  const root = absolute.startsWith("/") ? "/" : drive === null ? "" : `${drive}\\`;
  for (let count = rest.length; count >= 0; count -= 1) {
    const candidate = count === 0 ? root : join(root, ...rest.slice(0, count));
    try {
      const real = realpathSync(candidate);
      return normaliseAbsolute(join(real, ...rest.slice(count)));
    } catch {
      // The path is not there (yet): the next prefix is tried.
    }
  }
  return normaliseAbsolute(absolute);
}

/** Whether one of the parts of a path is a link. */
function hasLinkComponent(path: string): boolean {
  const absolute = resolve(path);
  const parts = absolute.split(/[\\/]+/).filter((part) => part !== "");
  if (parts.length === 0) return false;
  const drive = /^[A-Za-z]:$/.test(parts[0] ?? "") ? parts[0] : null;
  const rest = drive === null ? parts : parts.slice(1);
  const root = absolute.startsWith("/") ? "/" : drive === null ? "" : `${drive}\\`;
  let current = root;
  for (const part of rest) {
    current = join(current, part);
    try {
      if (lstatSync(current).isSymbolicLink()) return true;
    } catch {
      return false;
    }
  }
  return false;
}

/* ------------------------------------------------------------------ *
 * The check of the whole write surface
 * ------------------------------------------------------------------ */

/**
 * The facts of the round that the check of the write surface needs.
 *
 * Every field is optional, and a round that names none of them keeps the
 * behaviour it had: a round of an old card is not migrated, and the check
 * of the old shape still runs.
 */
export interface GuardianWorkspaceOptions {
  /** The workspace of the reviewer, as the host derived it. */
  readonly workspace?: ReviewerWorkspace;
  /** The five write-location classes of the round. */
  readonly writeLocations?: WriteLocationRegistry;
  /**
   * The write surface of the modifier.
   *
   * The grant of the builder is used when the round names none.
   */
  readonly modifierWriteRules?: readonly string[];
}

/**
 * Check the write surface of the guardian and the commands it may run.
 *
 * The problems are returned, not thrown: the caller collects them with the
 * other problems of the configuration and refuses the run once, before a
 * session is created and before anything is dispatched.
 */
export function checkGuardianWorkspace(
  project: string,
  root: string,
  grants: Readonly<Partial<Record<WorkLoopRole, RoleGrant>>>,
  allowedCommands: readonly GuardianVerificationCommand[] = [],
  options: GuardianWorkspaceOptions = {},
): readonly string[] {
  const problems: string[] = [];
  if (!isSafeRelativePath(root) || root.includes("*") || root.includes("?") || root === ".") return ["invalid dedicated verification root"];
  const guardian = grants.guardian;
  if (!guardian || !guardian.write.length) return ["guardian has no dedicated verification write surface"];
  if (checkScopeSubset("files", guardian.write, [`${root}/**`]).length) problems.push("guardian writes outside its verification root");
  for (const rule of grants.builder?.write ?? []) {
    if (!checkScopeSubset("files", [root], [rule]).length || !checkScopeSubset("files", [rule], [`${root}/**`]).length) problems.push("builder and guardian write surfaces overlap");
  }
  // The reviewer reaches no host: a network grant of the reviewer is a
  // route to the vendor as well.
  if (guardian.network.length) problems.push("guardian network is not granted in this version: the reviewer reaches no host");
  // The limited shell of the reviewer (the decision of the owner on
  // 2026-11-25): a command that is not on the approved list is refused
  // even when the task ceiling holds it.
  const approved = new Map(allowedCommands.map((entry) => [entry.command, entry]));
  for (const command of guardian.commands) {
    const entry = approved.get(command);
    if (entry === undefined) {
      // The refusal names the way out: a command that is not on the list
      // is not run, and it is not swallowed either. The reviewer asks for
      // it in the channel of the requests, and the host records the
      // request for the owner, who decides by amending the grant.
      problems.push(
        `guardian command is not on the approved verification list: ${command}; ` +
          `the reviewer asks for it in the ${COMMAND_REQUEST_FIELD} field of its report, ` +
          "and the host records the request for the owner without running it",
      );
      continue;
    }
    for (const output of entry.output_paths) {
      if (isAbsolute(output)) {
        // A path outside the project is written down as it is. It is not
        // a project path, so it cannot be a relative one, and it is
        // checked against the verification root by its absolute shape.
        const absolute = output.split("\\").join("/");
        const projectAbs = resolve(project).split("\\").join("/");
        if (absolute === projectAbs || absolute.startsWith(`${projectAbs}/`)) {
          problems.push(`the approved verification command declares an output path inside the project as an absolute path: ${command}: ${output}`);
          continue;
        }
        if (pathsOverlap(absolute, resolve(project, root).split("\\").join("/"))) {
          problems.push(`an approved verification command writes into the verification root of the guardian: ${command}`);
        }
        continue;
      }
      if (!isSafeRelativePath(output) || output.includes("*") || output.includes("?")) {
        problems.push(`the approved verification command declares an output path that is not a relative path inside the project: ${command}`);
        continue;
      }
      // A command that writes the verification root writes the evidence of
      // its own verification. That is refused; a command that writes the
      // shared build output is not: that write is declared, and it is
      // recorded as a declaration, not as a fact the program verified.
      if (pathsOverlap(output, root)) {
        problems.push(`an approved verification command writes into the verification root of the guardian: ${command}`);
      }
    }
  }
  let path = resolve(project);
  try { realpathSync(path); } catch { return [...problems, "project root is unreadable"]; }
  for (const part of root.replace(/\\/g, "/").split("/")) {
    path = join(path, part);
    try { if (lstatSync(path).isSymbolicLink()) problems.push("verification path contains a link"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") problems.push("verification path cannot be verified"); }
  }
  problems.push(...workspaceProblems(project, root, grants, allowedCommands, options));
  return problems;
}

/**
 * The problems of the workspace of the reviewer and of the classes of the
 * write locations.
 *
 * The check runs here and not later: a conflict of the write surfaces is
 * a conflict of the **configuration**, and the configuration is read
 * before a session is created and before a dispatch is sent.
 */
function workspaceProblems(
  project: string,
  root: string,
  grants: Readonly<Partial<Record<WorkLoopRole, RoleGrant>>>,
  allowedCommands: readonly GuardianVerificationCommand[],
  options: GuardianWorkspaceOptions,
): readonly string[] {
  const problems: string[] = [];
  const workspace = options.workspace;
  if (workspace !== undefined) {
    const declared = normaliseAbsolute(resolve(project, root));
    if (declared !== workspace.path) {
      problems.push(
        `the verification root of the reviewer (${declared}) is not the verification workspace of the round (${workspace.path})`,
      );
    }
    const modifierRules = options.modifierWriteRules ?? grants.builder?.write ?? [];
    for (const conflict of detectPathConflicts(project, modifierRules, workspace.path)) {
      problems.push(
        `the write surface of the modifier conflicts with the verification workspace of the reviewer ` +
          `[${conflict.class}]: ${conflict.reason}`,
      );
    }
  }
  const registry = options.writeLocations;
  if (registry !== undefined) {
    const guardian = grants.guardian;
    const approved = new Map(allowedCommands.map((entry) => [entry.command, entry]));
    for (const command of guardian?.commands ?? []) {
      const entry = approved.get(command);
      if (entry === undefined) continue;
      const toolchain = toolchainOfCommand(command);
      for (const output of entry.output_paths) {
        const match = classifyWriteLocation(registry, toolchain, output);
        if (match.class === null) {
          problems.push(writeLocationGapMessage(toolchain, output, command));
        }
      }
    }
    // The write surface of the reviewer has to lie inside a registered
    // class as well: the evidence of the verification is a write
    // location like any other, and it is not open by default.
    const reviewerMatch = classifyWriteLocation(registry, "reviewer", root);
    if (reviewerMatch.class === null) {
      problems.push(writeLocationGapMessage("reviewer", root, "the write surface of the reviewer"));
    }
  }
  return problems;
}

/**
 * Whether two relative paths are on the same branch of the tree.
 *
 * One path that lies below the other is an overlap: a command that writes
 * `…/guardian/logs/run.txt` writes inside the verification root of the
 * guardian, even though the two strings are not equal.
 */
function pathsOverlap(one: string, other: string): boolean {
  const a = one.split("/").filter((part) => part !== "");
  const b = other.split("/").filter((part) => part !== "");
  const prefix = (long: readonly string[], short: readonly string[]): boolean =>
    short.length <= long.length && short.every((part, index) => long[index] === part);
  return prefix(a, b) || prefix(b, a);
}
