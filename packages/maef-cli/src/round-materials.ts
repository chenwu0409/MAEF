/**
 * The materials of a round, as three fixed commands.
 *
 * The materials of a round used to be written by hand, once per round, by
 * three scripts that the host kept next to the round (`make-package.mjs`,
 * `make-approval.mjs` and a recompute script). The hand-typed part of that
 * work is exactly the part that failed once: run-60 was refused twice because
 * the digest of the runtime was typed into the spec and typed again into the
 * config, and the two copies did not match.
 *
 * These three functions make the host a caller instead of an author:
 *
 * - `packageRound` builds the draft of a round out of the standing grant of
 *   the owner. The digests of the runtime and of the instruction file are
 *   READ FROM THE DISK, never typed.
 * - `approvalRecord` builds the approval record out of the FROZEN package
 *   and the words of the owner. The digest and the scope facts are read from
 *   the frozen package, never typed.
 * - `recomputeRound` compares the project against the snapshot that
 *   `packageRound` took before the round, and says what the round wrote.
 */

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { isInsideScope, parsePathRule } from "@maef/orchestrator";
import { checkReadFaces } from "./read-face-check.js";
import {
  deriveReviewerWorkspace,
  detectPathConflicts,
  type ReviewerWorkspace,
  type WriteLocationRule,
} from "@maef/adapter-opencode";
import { packageDigest } from "../../maef-runner/dist/digest.js";
import { readRoundSpec, resolveRoundPaths, scopeFactsOf, defaultRuntimeRoot, repositoryRoot } from "../../maef-runner/dist/round-spec.js";
import { VERIFIED_PROVIDER_ROUTES } from "../../maef-adapter-opencode/dist/provider-route.js";

/** The profile of the standing grant of the owner. */
export interface StandingGrantProfile {
  readonly profile_id: string;
  readonly ceiling: {
    readonly files: readonly string[];
    readonly commands: readonly string[];
    readonly network: readonly string[];
  };
  /**
   * The five classes of the write locations of the round.
   *
   * The classes are the configured answer to the question "where may this
   * toolchain write?". Every entry is a class, a toolchain and the paths
   * that the toolchain may write. A write location that no entry covers
   * is a gap that the round reports, and it is not opened up.
   */
  readonly write_location_classes?: readonly WriteLocationRule[];
  /**
   * The workspace of the reviewer, as the grant of the owner names it.
   *
   * The default of the framework is a workspace **outside** the project.
   * A grant that wants the workspace inside the project says so, and the
   * host derives the path of the workspace and writes the facts of it
   * into the round.
   */
  readonly reviewer_workspace?: ReviewerWorkspaceGrant;
  /**
   * The instruction sources that the owner approved for the rounds of
   * this grant.
   *
   * A source is a file that the runtime may read as an instruction
   * besides the prompt that the host writes. Every entry names the
   * file by an absolute path and carries the digest of its content: a
   * file whose content changed is not the approved file, and the round
   * is refused until a human approves the new content.
   *
   * The list is empty in a grant that approves nothing, and then the
   * round approves no external instruction source at all.
   */
  readonly instruction_sources?: readonly {
    readonly kind: string;
    readonly name: string;
    readonly sha256: string;
  }[];
  /**
   * The paths that the owner declares as the products of a build.
   *
   * They are **additional** to the default list of the framework, which
   * holds the names that the builds of every language share (`target`,
   * `build`, `dist`, `out`, `coverage`, `obj`, `node_modules`,
   * `.dart_tool`, …). A path under one of them is a product of a build:
   * a build rewrites it and removes from it whatever it does not produce
   * any more, and that is recorded in the evidence instead of being
   * judged as a breach of the write face.
   *
   * The rule of the source is unchanged: a source file that is deleted is
   * a breach, as before.
   */
  readonly derived_output_paths?: readonly string[];
  readonly roles: Readonly<Record<"orchestrator" | "builder" | "guardian", {
    readonly read: readonly string[];
    readonly write: readonly string[];
    readonly commands: readonly string[];
    readonly network: readonly string[];
    readonly vendor_bearing_commands?: readonly {
      /** The command the role may run: the counting wrapper. */
      command: string;
      /** The key of the call inside the grant; the wrapper counts by it. */
      key?: string;
      /** The command that really reaches the vendor; the wrapper runs it. */
      vendor_command?: string;
      max_calls_per_round: number;
      note?: string;
    }[];
    /**
     * The dedicated root of the verification of the guardian.
     *
     * The field is what makes the write surface of the reviewer
     * checkable: the program needs the root to hold the write surface
     * inside it and to hold it apart from the write surface of the
     * builder.
     */
    readonly verification_root?: string;
    /**
     * The commands the owner approved the guardian to run, and the paths
     * every one of them declares to write.
     *
     * The decision of the owner on 2026-11-25 (D1): the reviewer keeps
     * the right to design its own route of verification, and it may only
     * walk this list. The declaration of the output paths is the owner's;
     * the program does not claim to have verified it.
     */
    readonly verification_commands?: readonly { command: string; output_paths: readonly string[]; note?: string }[];
  }>>;
}

/** The face of one role, as the round spec carries it. */
export interface RoleFace {
  readonly read: string[];
  readonly write: string[];
  readonly commands: string[];
  readonly network: string[];
}

/**
 * The workspace of the reviewer, as the grant of the owner names it.
 *
 * The grant names the **shape** and the **base**; the host derives the
 * path of the workspace and writes the facts of it into the round. A
 * grant that names no shape at all gets the default of the framework,
 * which is a workspace outside of the project.
 */
export interface ReviewerWorkspaceGrant {
  /** The shape of the workspace. */
  readonly mode?: "external" | "in_project";
  /** The base of the external workspace. */
  readonly external_base?: string;
  /** The root of the workspace inside the project. */
  readonly in_project_root?: string;
  /** The project the workspace belongs to. */
  readonly project_ref?: string;
}

/** What one round needs to know about itself. */
export interface PackageOptions {
  /** The standing grant of the owner (the profile of the round). */
  readonly profileFile: string;
  /** The identity of the round. */
  readonly runId: string;
  /** The code of the product (the repository the roles work in). */
  readonly projectDir: string;
  /**
   * The installation directory of MAEF: the program, the contract, the
   * role assets and the templates. It is read only.
   */
  readonly installRoot?: string;
  /**
   * The runtime data root of MAEF: the place of the machine where the
   * round lives. The round is written into
   * `<runtime root>/projects/<project ref>/runs/<run id>/`.
   */
  readonly runtimeRoot?: string;
  /**
   * The identifier of the project inside the runtime data root. It is the
   * project of the round (`project_ref` of the configuration).
   */
  readonly projectRef?: string;
  /**
   * The directory the package is written into.
   *
   * The directory is derived from the runtime data root. A host that
   * names another directory is refused: the round has one place, and it
   * is the place the runtime data root says.
   */
  readonly packageRoot?: string;
  /** The port of the isolated instance and the port of the Core. */
  readonly instancePort: number;
  readonly corePort: number;
  /** The limits of the round. */
  readonly budget: number;
  readonly wallClockMs?: number;
  readonly requestTimeoutMs?: number;
  /** The model route of the round (three roles share it unless the owner says otherwise). */
  readonly providerId: string;
  readonly modelId: string;
  /** The installation of the runtime and the instruction file of the project. */
  readonly nativeBinaryPath: string;
  readonly instructionFilePath: string;
  /**
   * The card of the ledger that this round is bound to.
   *
   * The field is **not** optional in meaning: the host states the card of
   * the round explicitly, and a round that names no card is refused. A
   * default would let a round of one goal run the card of another goal,
   * which is what run-65 did (the card `MEETUS-002` of another goal was
   * taken because nobody named one). The card is checked against the
   * ledger of the project in the preparation phase.
   */
  readonly taskRef?: string;
  /**
   * The commands of the round that the owner took out of the standing
   * grant. Each entry is the WHOLE command; the removal is exact, and it is
   * written into the facts of the package so that it can be reported.
   */
  readonly excludeCommands?: readonly string[];
  /** The risks the owner accepts in this round, and the limited dependency risk. */
  readonly acceptedRisks?: readonly string[];
  readonly acceptedDependencyException?: string;
  /** The paths of the project whose content the round may write. */
  readonly baselineRoots?: readonly string[];
  /**
   * The paths that one role may not write in this round.
   *
   * The field is how the narrowing of the task book becomes a fact that
   * the machine can judge: the write face of the role loses the paths
   * that the round declares read-only, so that the runtime refuses a
   * write there and the recompute counts a change there as a change
   * outside the write face.
   *
   * The narrowing only takes away: it never adds a path that the
   * standing grant does not hold.
   */
  readonly readOnlyWrite?: readonly ReadOnlyWrite[];
  /**
   * The target of the calls that reach the vendor, for every role that
   * has one.
   *
   * A target of zero is a fact that the machine can enforce: the
   * commands that reach the vendor are taken out of the command list of
   * the role, so that the runtime may not call them at all, and the
   * round may not even offer them.
   *
   * A target above zero is a number that only the round itself can
   * count. The program records it and does not claim that it counted
   * it: the counting of a call that the program lets run is a matter of
   * the command that the owner approves, and the owner has not approved
   * one yet.
   */
  readonly vendorCallTargets?: readonly VendorCallTarget[];
}

/**
 * The target of the calls that reach the vendor, for one role.
 *
 * The target is a number of calls of one role in one round.
 */
export interface VendorCallTarget {
  readonly role: "orchestrator" | "builder" | "guardian";
  readonly calls: number;
}

/**
 * One path that one role may not write in this round.
 *
 * The rule is a path rule of the same language as the write face: a bare
 * path is that path, `a/*` are the direct children of `a` and `a/**` is
 * the directory and everything below it.
 */
export interface ReadOnlyWrite {
  readonly role: "orchestrator" | "builder" | "guardian";
  readonly rule: string;
}

export interface PackageResult {
  readonly ok: boolean;
  readonly problem: string | null;
  readonly specFile: string | null;
  readonly configFile: string | null;
  readonly roleModelsFile: string | null;
  readonly baselineFile: string | null;
  readonly factsFile: string | null;
  /**
   * The file the execution plan of the round has to be written into.
   *
   * The plan is one of the materials the digest of the round covers, so it
   * has to be written **before** the preparation: a plan that is written
   * afterwards changes the digest, and the approval of the owner no longer
   * covers the materials of the round.
   */
  readonly planFile: string | null;
  readonly facts: Record<string, unknown> | null;
}

/** The default roots the snapshot of a round covers. */
const DEFAULT_BASELINE_ROOTS = [
  "Java/meetus-api/src/main/java",
  "Java/meetus-api/src/test/java",
  "SQL",
  "docs",
];

/**
 * The sha256 of a file.
 */
function digestOf(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * The instruction sources that the standing grant of the owner approves.
 *
 * The grant names a file by an absolute path and carries the digest of
 * its content. The digest is checked here and now: a file whose
 * content is not the approved content is not the approved file, and a
 * round that went on with it would run with a file that no human
 * approved.
 *
 * The reading is strict: an entry that is not an object, a kind that
 * is not a file, a name that is not an absolute path and a digest that
 * is not a digest are all refusals of the materials of the round.
 */
function instructionSourcesOfGrant(profile: StandingGrantProfile): {
  sources: { kind: string; name: string; sha256: string }[];
  problem: string | null;
} {
  const declared = profile.instruction_sources ?? [];
  const sources: { kind: string; name: string; sha256: string }[] = [];
  for (const [index, entry] of declared.entries()) {
    if (entry === null || typeof entry !== "object") {
      return {
        sources: [],
        problem: `the approved instruction source ${index} of the standing grant is not an object`,
      };
    }
    const kind = typeof entry.kind === "string" ? entry.kind.trim() : "";
    if (kind !== "file") {
      return {
        sources: [],
        problem: `the approved instruction source ${index} of the standing grant is of the kind ${kind}, which is not supported`,
      };
    }
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (name === "" || !isAbsolute(name)) {
      return {
        sources: [],
        problem: `the approved instruction source ${index} of the standing grant is not named by an absolute path`,
      };
    }
    const sha256 = typeof entry.sha256 === "string" ? entry.sha256.trim().toLowerCase() : "";
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      return {
        sources: [],
        problem: `the approved instruction source ${index} of the standing grant does not carry a digest of 64 hexadecimal digits`,
      };
    }
    if (!existsSync(name)) {
      return {
        sources: [],
        problem: `the approved instruction source ${name} of the standing grant is not there`,
      };
    }
    let digest: string;
    try {
      digest = digestOf(name);
    } catch {
      return {
        sources: [],
        problem: `the approved instruction source ${name} of the standing grant cannot be read`,
      };
    }
    if (digest.toLowerCase() !== sha256) {
      return {
        sources: [],
        problem: `the approved instruction source ${name} of the standing grant does not have the approved content`,
      };
    }
    sources.push({ kind: "file", name, sha256 });
  }
  return { sources, problem: null };
}

/**
 * The paths that the standing grant of the owner declares as the products
 * of a build.
 *
 * The list is **additional** to the default list of the framework. A path
 * that is not a relative path inside the project is a refusal: a rule of
 * the write face that points outside of the project would protect a
 * directory that the round does not own.
 */
function derivedOutputPathsOfGrant(profile: StandingGrantProfile): {
  paths: string[];
  problem: string | null;
} {
  const declared = profile.derived_output_paths ?? [];
  const paths: string[] = [];
  for (const [index, entry] of declared.entries()) {
    if (typeof entry !== "string") {
      return {
        paths: [],
        problem: `the derived output path ${index} of the standing grant is not a string`,
      };
    }
    const text = entry.trim();
    if (text === "") {
      return {
        paths: [],
        problem: `the derived output path ${index} of the standing grant is empty`,
      };
    }
    const normalized = text.replace(/\\/g, "/");
    if (isAbsolute(text) || normalized.startsWith("../") || normalized === "..") {
      return {
        paths: [],
        problem: `the derived output path ${text} of the standing grant is not a relative path inside the project`,
      };
    }
    // A directory that is named without a wildcard is that directory and
    // everything below it: the rule of the framework reads `a/**` that
    // way, and a path of a build that names a directory means the whole
    // of it.
    paths.push(normalized.endsWith("/**") || normalized.endsWith("/*") ? normalized : `${normalized}/**`);
  }
  return { paths, problem: null };
}

/** The four fields the runtime knows; the notes of the profile stay in the profile. */
function faceOf(role: {
  read: readonly string[];
  write: readonly string[];
  commands: readonly string[];
  network: readonly string[];
}): RoleFace {
  return {
    read: [...role.read],
    write: [...role.write],
    commands: [...role.commands],
    network: [...role.network],
  };
}

/**
 * The digest of every file under the roots, keyed by the path of the file
 * relative to the project. The keys use `/` on every platform, so that the
 * snapshot of one machine can be compared with the snapshot of another.
 */
export function snapshotOf(projectDir: string, roots: readonly string[]): Record<string, string> {
  return snapshotWithGaps(projectDir, roots).files;
}

/**
 * A snapshot and the paths that could not be read.
 *
 * A file that cannot be read is not a file that did not change: it is a
 * hole in the reading. The holes are reported, so that a comparison never
 * says "nothing changed" about a place that was never read.
 */
export interface Snapshot {
  readonly files: Record<string, string>;
  /** The paths of the project that could not be read. */
  readonly unreadable: readonly string[];
}

export function snapshotWithGaps(projectDir: string, roots: readonly string[]): Snapshot {
  const out: Record<string, string> = {};
  const unreadable: string[] = [];
  const stack = roots.map((root) => join(projectDir, root));
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: { name: string; isDirectory(): boolean }[];
    try {
      entries = readdirSync(dir, { withFileTypes: true, encoding: "utf8" })
        .map((entry) => ({ name: entry.name, isDirectory: () => entry.isDirectory() }));
    } catch (error) {
      // A directory that is not there is a directory that holds no file. A
      // directory that cannot be READ is a hole in the reading, and it is
      // reported as one.
      const code = error !== null && typeof error === "object"
        ? (error as { code?: unknown }).code : undefined;
      if (code !== "ENOENT") {
        unreadable.push(relative(projectDir, dir).split("\\").join("/"));
      }
      continue;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) { stack.push(full); continue; }
      try {
        out[relative(projectDir, full).split("\\").join("/")] = digestOf(full);
      } catch {
        unreadable.push(relative(projectDir, full).split("\\").join("/"));
      }
    }
  }
  return { files: out, unreadable };
}

/**
 * The snapshot of a round, as it is written to the disk.
 *
 * The snapshot carries the roots it covers, because a flat map of digests
 * cannot say where a new file would be found: without the roots, a file
 * that appears in a directory that held no file before is invisible to the
 * comparison.
 */
export interface Baseline {
  readonly roots: readonly string[];
  readonly files: Record<string, string>;
  /**
   * The shape of the snapshot that was read.
   *
   * `flat` is the old shape: a map of digests without the roots. Such a
   * snapshot cannot see a file that appears in a directory that held no
   * file, so a conclusion that is drawn from it is limited to the files it
   * names.
   */
  readonly shape: "roots" | "flat";
}

/** Reads a snapshot, in the shape this module writes it. */
export function readBaseline(file: string): Baseline | null {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, "utf8")); } catch { return null; }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as { roots?: unknown; files?: unknown };
  if (Array.isArray(record.roots) && record.roots.every((r) => typeof r === "string")
    && record.files !== null && typeof record.files === "object" && !Array.isArray(record.files)) {
    const files: Record<string, string> = {};
    for (const [file, digest] of Object.entries(record.files as Record<string, unknown>)) {
      if (typeof digest !== "string") return null;
      files[file.split("\\").join("/")] = digest;
    }
    return { roots: record.roots as string[], files, shape: "roots" };
  }
  // A snapshot that is a flat map of digests is read as one; the roots are
  // then the directories the files live in, which misses a file that
  // appears in an empty directory. The newer shape is written by the
  // package command; this keeps an old snapshot readable, and it says
  // that the reading of an old snapshot is limited.
  const flat: Record<string, string> = {};
  for (const [file, digest] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof digest !== "string") return null;
    flat[file.split("\\").join("/")] = digest;
  }
  const roots = [...new Set(Object.keys(flat).map((file) => file.split("/").slice(0, -1).join("/")))];
  return { roots, files: flat, shape: "flat" };
}

/**
 * One file of the copy of the delivery that the reviewer verifies.
 */
export interface ReviewerCopyFile {
  /** The path of the file, relative to the copy, with `/`. */
  readonly path: string;
  /** The digest of the content of the file. */
  readonly sha256: string;
}

/**
 * The provenance of the copy of the delivery (AC-138).
 *
 * The provenance is the proof of **what** was copied and **from where**:
 * the root of the original, the list of the files and the digest of the
 * content of every file. The reviewer verifies the copy, and the copy is
 * bound to the delivery it was made of.
 */
export interface ReviewerCopyProvenance {
  /** The absolute path of the original that was copied. */
  readonly original_root: string;
  /** The absolute path of the copy. */
  readonly copy_root: string;
  /** The files of the copy and the digest of their content. */
  readonly files: readonly ReviewerCopyFile[];
  /** One digest over the whole list, so that the version is one name. */
  readonly delivery_digest: string;
  /** When the copy was made. */
  readonly created_at: string;
}

/** What one copy of the delivery needs. */
export interface CopyForReviewOptions {
  /** The directory of the code of the product. */
  readonly projectDir: string;
  /** The roots of the project that are copied. */
  readonly roots: readonly string[];
  /** The directory the copy is written into. */
  readonly copyRoot: string;
  /** The clock of the host. */
  readonly createdAt?: string;
}

/** What one copy of the delivery produced. */
export interface CopyForReviewResult {
  readonly ok: boolean;
  readonly problem: string | null;
  readonly provenance: ReviewerCopyProvenance | null;
}

/**
 * Copy the delivery for the reviewer.
 *
 * The copy is **independent**: the reviewer works on the copy, and the
 * original is only read. The function writes the copy and nothing else:
 * it never writes into the original, and it never removes anything from
 * it.
 *
 * The provenance of the copy is the list of the files and the digest of
 * their content. The verification of the reviewer is bound to that list:
 * a delivery that changed after the copy was made is not the delivery the
 * reviewer verified.
 */
export function copyForReview(options: CopyForReviewOptions): CopyForReviewResult {
  const projectDir = resolve(options.projectDir);
  const copyRoot = resolve(options.copyRoot);
  const files: ReviewerCopyFile[] = [];
  try {
    for (const root of options.roots) {
      const base = join(projectDir, root);
      for (const file of filesUnder(base)) {
        const relativePath = relative(projectDir, file).split("\\").join("/");
        const target = join(copyRoot, ...relativePath.split("/"));
        mkdirSync(dirnameOf(target), { recursive: true });
        copyFileSync(file, target);
        files.push({ path: relativePath, sha256: digestOf(file) });
      }
    }
  } catch (error) {
    return {
      ok: false,
      problem: `the copy of the delivery cannot be written: ${String((error as Error | undefined)?.message ?? error)}`,
      provenance: null,
    };
  }
  files.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  return {
    ok: true,
    problem: null,
    provenance: {
      original_root: projectDir.split("\\").join("/"),
      copy_root: copyRoot.split("\\").join("/"),
      files,
      delivery_digest: deliveryDigestOf(files),
      created_at: options.createdAt ?? new Date().toISOString(),
    },
  };
}

/** The digest of a list of files: one name for one version of a delivery. */
export function deliveryDigestOf(files: readonly ReviewerCopyFile[]): string {
  const hash = createHash("sha256");
  for (const file of files) hash.update(`${file.path} ${file.sha256}\n`);
  return hash.digest("hex");
}

/** Read the provenance of a copy from the disk. */
export function readCopyProvenance(file: string): ReviewerCopyProvenance | null {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, "utf8")); } catch { return null; }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const filesRaw = record["files"];
  if (!Array.isArray(filesRaw)) return null;
  const files: ReviewerCopyFile[] = [];
  for (const entry of filesRaw) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return null;
    const item = entry as Record<string, unknown>;
    if (typeof item["path"] !== "string" || typeof item["sha256"] !== "string") return null;
    files.push({ path: item["path"], sha256: item["sha256"] });
  }
  if (typeof record["original_root"] !== "string" || typeof record["copy_root"] !== "string") return null;
  return {
    original_root: record["original_root"],
    copy_root: record["copy_root"],
    files,
    delivery_digest: typeof record["delivery_digest"] === "string" ? record["delivery_digest"] : deliveryDigestOf(files),
    created_at: typeof record["created_at"] === "string" ? record["created_at"] : "",
  };
}

/**
 * The changes of the copy of the delivery.
 *
 * The changes of the copy are counted **apart** from the changes of the
 * delivery: a file that the reviewer wrote in its own workspace is a
 * change of the copy and not a change of the delivery of the implementer.
 */
export function countCopyChanges(
  copyRoot: string,
  provenance: ReviewerCopyProvenance,
): { readonly added: readonly string[]; readonly modified: readonly string[]; readonly removed: readonly string[] } {
  const before: Record<string, string> = {};
  for (const file of provenance.files) before[file.path] = file.sha256;
  const after: Record<string, string> = {};
  for (const file of filesUnder(resolve(copyRoot))) {
    const relativePath = relative(resolve(copyRoot), file).split("\\").join("/");
    try { after[relativePath] = digestOf(file); } catch { /* the file cannot be read */ }
  }
  const added: string[] = [];
  const modified: string[] = [];
  const removed: string[] = [];
  for (const path of Object.keys(after)) {
    if (before[path] === undefined) added.push(path);
    else if (before[path] !== after[path]) modified.push(path);
  }
  for (const path of Object.keys(before)) if (after[path] === undefined) removed.push(path);
  return { added: added.sort(), modified: modified.sort(), removed: removed.sort() };
}

/**
 * Bind a verification to the delivery it was made of.
 *
 * The verification is bound to the **exact** version of the delivery: the
 * digests of the original are compared with the digests of the copy. A
 * file that changed, a file that is gone and a file that appeared are
 * three different reasons to refuse, and the reason names the file.
 */
export function bindVerificationToDelivery(
  provenance: ReviewerCopyProvenance,
  currentDigests: Readonly<Record<string, string>>,
): { readonly valid: boolean; readonly reason: string | null } {
  const before: Record<string, string> = {};
  for (const file of provenance.files) before[file.path] = file.sha256;
  for (const file of provenance.files) {
    const current = currentDigests[file.path];
    if (current === undefined) {
      return {
        valid: false,
        reason: `the delivery does not hold the file ${file.path} any more: the verification was made on a delivery that holds it`,
      };
    }
    if (current !== file.sha256) {
      return {
        valid: false,
        reason:
          `the file ${file.path} of the delivery changed after the copy was made: ` +
          `the verification was made on ${file.sha256} and the delivery holds ${current}`,
      };
    }
  }
  for (const path of Object.keys(currentDigests)) {
    if (before[path] !== undefined) continue;
    return {
      valid: false,
      reason: `the delivery holds the file ${path}, which the copy of the verification does not hold`,
    };
  }
  return { valid: true, reason: null };
}

/** The files below one directory. A link is not copied. */
function filesUnder(root: string): string[] {
  const out: string[] = [];
  const stack = [resolve(root)];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: { name: string; isDirectory(): boolean; isSymbolicLink(): boolean }[];
    try {
      entries = readdirSync(dir, { withFileTypes: true, encoding: "utf8" }).map((entry) => ({
        name: entry.name,
        isDirectory: () => entry.isDirectory(),
        isSymbolicLink: () => entry.isSymbolicLink(),
      }));
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { stack.push(full); continue; }
      out.push(full);
    }
  }
  return out;
}

/** The directory of a file. */
function dirnameOf(file: string): string {
  const index = Math.max(file.lastIndexOf("\\"), file.lastIndexOf("/"));
  return index <= 0 ? file.slice(0, 1) : file.slice(0, index);
}

/**
 * Builds the draft of a round out of the standing grant of the owner.
 *
 * The spec and the config come from ONE object, so that they cannot
 * disagree; and the digests of the runtime and of the instruction file are
 * read from the disk, so that they cannot be mistyped.
 */
export function packageRound(options: PackageOptions): PackageResult {
  const failed = (problem: string): PackageResult => ({
    ok: false, problem, specFile: null, configFile: null, roleModelsFile: null,
    baselineFile: null, factsFile: null, planFile: null, facts: null,
  });
  let profile: StandingGrantProfile;
  try {
    profile = JSON.parse(readFileSync(options.profileFile, "utf8")) as StandingGrantProfile;
  } catch {
    return failed("the standing grant of the owner cannot be read");
  }
  if (!profile.ceiling || !profile.roles) return failed("the standing grant of the owner carries no ceiling and no roles");
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    if (!profile.roles[role]) return failed("the standing grant of the owner does not name every role");
  }
  if (options.instancePort === options.corePort) return failed("the instance port and the Core port are the same");

  // The instruction sources that the standing grant approves. They are
  // read before the materials of the round are written: a grant that
  // names a source whose content is not the approved content is a
  // refusal, and the refusal belongs to the materials of the round.
  const approvedSources = instructionSourcesOfGrant(profile);
  if (approvedSources.problem !== null) return failed(approvedSources.problem);

  // The paths that the owner declares as the products of a build. They
  // are read with the grant: a grant that names a path outside of the
  // project is a refusal, like every other reading of the grant.
  const derivedPaths = derivedOutputPathsOfGrant(profile);
  if (derivedPaths.problem !== null) return failed(derivedPaths.problem);

  // The card of the round is named by the host. There is no default: a
  // default card is a card of another goal, and a round that runs the card
  // of another goal does the work of the other goal instead of its own.
  const taskRef = (options.taskRef ?? "").trim();
  if (taskRef === "") {
    return failed(
      "the round names no task card: the host states the card of the round explicitly with --task-ref; " +
        "a round without a card would run whatever card a default names",
    );
  }

  const route = VERIFIED_PROVIDER_ROUTES.find((entry) => entry.providerId === options.providerId);
  if (!route) return failed("the provider of the round is not a verified route");

  // The target of the calls that reach the vendor, for every role that
  // has one. The target is read before anything else: a target of zero
  // takes the commands of the vendor out of the round, and that has to
  // happen before the faces of the roles are used.
  //
  // The command that really reaches the vendor is never granted. The role
  // reaches the vendor through the counting wrapper of the grant, so that
  // a call cannot be made without being counted: the raw command is taken
  // out of every command list of the round, whoever holds it.
  const vendorTargets = options.vendorCallTargets ?? [];
  const vendorGate: Record<string, {
    target: number;
    granted_max: number;
    removed_commands: string[];
    enforcement: "removed_from_command_list" | "counted_by_wrapper";
    counted_commands: { command: string; key: string; vendor_command: string; max_calls_per_round: number }[];
  }> = {};
  const vendorRemoved: string[] = [];
  const vendorRaw: string[] = [];
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    for (const entry of profile.roles[role].vendor_bearing_commands ?? []) {
      const raw = (entry.vendor_command ?? "").trim();
      if (raw !== "" && !vendorRaw.includes(raw)) vendorRaw.push(raw);
    }
  }
  for (const target of vendorTargets) {
    if (!Number.isInteger(target.calls) || target.calls < 0) {
      return failed(`the target of the calls that reach the vendor of the role ${target.role} is not a number of calls`);
    }
    const grant = profile.roles[target.role];
    if (!grant) {
      return failed(`the round names a target of calls that reach the vendor for a role that the grant of the owner does not name: ${target.role}`);
    }
    const bearing = grant.vendor_bearing_commands ?? [];
    const grantedMax = bearing.reduce((sum, entry) => sum + entry.max_calls_per_round, 0);
    if (target.calls > grantedMax) {
      return failed(
        `the round asks for ${target.calls} calls that reach the vendor for the role ${target.role}, ` +
          `and the standing grant of the owner allows ${grantedMax}`,
      );
    }
    const removed: string[] = [];
    const counted = bearing.map((entry) => ({
      command: entry.command,
      key: entry.key ?? "",
      vendor_command: entry.vendor_command ?? "",
      max_calls_per_round: entry.max_calls_per_round,
    }));
    for (const entry of counted) {
      if (target.calls === 0) {
        if (!vendorRemoved.includes(entry.command)) vendorRemoved.push(entry.command);
        removed.push(entry.command);
      }
    }
    vendorGate[target.role] = {
      target: target.calls,
      granted_max: grantedMax,
      removed_commands: removed,
      enforcement: target.calls === 0 ? "removed_from_command_list" : "counted_by_wrapper",
      counted_commands: target.calls === 0 ? [] : counted,
    };
  }

  // The commands that the owner took out of the round, the commands that
  // the target of zero calls took out of it, and the commands that really
  // reach the vendor. All of them are taken out the same way: the round
  // does not hold them, and the facts of the package say which ones were
  // taken out and why. The command of the vendor is among them in every
  // round: the role reaches the vendor only through the counted wrapper.
  const excluded = [...(options.excludeCommands ?? []), ...vendorRemoved, ...vendorRaw];
  const roles: Record<"orchestrator" | "builder" | "guardian", RoleFace> = {
    orchestrator: faceOf(profile.roles.orchestrator),
    builder: faceOf(profile.roles.builder),
    guardian: faceOf(profile.roles.guardian),
  };
  for (const role of Object.values(roles)) {
    for (const command of excluded) {
      const at = role.commands.indexOf(command);
      if (at >= 0) role.commands.splice(at, 1);
    }
  }
  // A call that reaches the vendor has to be counted. The counted command
  // of the grant has to be in the command list of the role, or the round
  // would let the vendor be reached without a count.
  for (const [role, gate] of Object.entries(vendorGate)) {
    if (gate.enforcement !== "counted_by_wrapper") continue;
    const face = roles[role as "orchestrator" | "builder" | "guardian"];
    for (const entry of gate.counted_commands) {
      if (face.commands.includes(entry.command)) continue;
      return failed(
        `the counted command of the role ${role} is not in the command list of the role: ${entry.command}; ` +
          "the round would let a call reach the vendor without a count",
      );
    }
  }
  // The self check of the read face of the round (the lesson of the real
  // round `meetus-004-r8`, which hit ten read refusals because the
  // whitelist of the commands asked for scripts and lists that the read
  // face did not hold): every script and every list that the command
  // whitelist of a role names has to be inside the read face of that
  // role. A path that the ceiling of the owner covers is added to the
  // read face of the role, and the addition is a fact of the round; a
  // path that the ceiling does not cover refuses the materials, and the
  // refusal names the role, the command and the path.
  const readFace = checkReadFaces({
    roles,
    ceilingFiles: profile.ceiling.files,
    projectDir: options.projectDir,
  });
  for (const verdict of readFace.roles) {
    if (verdict.added.length === 0) continue;
    const key = verdict.role as "orchestrator" | "builder" | "guardian";
    roles[key] = { ...roles[key], read: [...roles[key].read, ...verdict.added] };
  }
  if (readFace.gaps.length > 0) {
    return failed(
      "the read face of the round is too narrow for the commands of the round: " +
        readFace.gaps
          .map((gap) => `${gap.role} · ${gap.path}（命令 ${gap.command}，来源 ${gap.found_in === "command" ? "命令本身" : "命令所指的脚本"}）`)
          .join("; ") +
        "；请在常设授权档的读面里加上这些路径（天花板上有的已经自动补进读面，天花板上没有的由负责人授权）",
    );
  }
  // The narrowing of the round: the paths that this round declares
  // read-only are taken away from the write face of the role. The
  // narrowing only takes away, and it is refused when it cannot be
  // expressed without a rule that is wider than the approval.
  const readOnlyWrite: ReadOnlyWrite[] = [...(options.readOnlyWrite ?? [])];
  const readOnlyByRole: Record<string, string[]> = {};
  for (const entry of readOnlyWrite) {
    if (parsePathRule(entry.rule) === null) {
      return failed(`the read-only rule ${entry.rule} of the role ${entry.role} is not a path rule inside the project`);
    }
    if (!roles[entry.role]) {
      return failed(`the round narrows the write face of a role it does not name: ${entry.role}`);
    }
    (readOnlyByRole[entry.role] ??= []).push(entry.rule);
  }
  for (const [role, rules] of Object.entries(readOnlyByRole)) {
    const key = role as "orchestrator" | "builder" | "guardian";
    const narrowed = narrowWriteFace(roles[key].write, rules);
    if (!narrowed.ok) return failed(narrowed.problem);
    roles[key] = { ...roles[key], write: narrowed.write };
  }
  // A command that the owner took out of the round may not come back
  // through the ceiling: the ceiling is the approval boundary of the round.
  const ceilingCommands = profile.ceiling.commands.filter((command) => !excluded.includes(command));
  // The write surface of the reviewer and the commands it may run (the
  // decision of the owner on 2026-11-25, D1 and D4). Both are derived from
  // the standing grant, so that a round cannot quietly widen them: the
  // program reads the grant and writes the derived facts.
  const guardianGrant = profile.roles.guardian;
  const guardianRoot = (guardianGrant.verification_root ?? "").trim();
  if (roles.guardian.write.length > 0 && guardianRoot === "") {
    return failed(
      "the standing grant of the owner gives the guardian a write surface but names no verification root",
    );
  }
  const guardianVerificationCommands = (guardianGrant.verification_commands ?? [])
    .filter((entry) => !excluded.includes(entry.command))
    .map((entry) => ({ command: entry.command, output_paths: [...entry.output_paths] }));
  const approvedGuardianCommands = new Set(guardianVerificationCommands.map((entry) => entry.command));
  for (const command of roles.guardian.commands) {
    if (!approvedGuardianCommands.has(command)) {
      // The refusal names the way out. The list of the approved commands is
      // the decision of the owner, and the owner changes it in the grant:
      // a command of the reviewer that is not on that list is granted by
      // adding it to verification_commands of the grant, and never by the
      // round itself.
      return failed(
        `the standing grant of the owner gives the guardian a command that is not on the approved verification list: ${command}; ` +
          "the owner grants it by adding it to roles.guardian.verification_commands of the grant, " +
          "and the reviewer asks for a command it does not have in the command_requests field of its report",
      );
    }
  }
  // The five classes of the write locations (AC-139). The classes come
  // from the standing grant of the owner and are never widened here: a
  // class that the grant does not name is a class that does not exist,
  // and a write location that no class covers is reported as a gap.
  const writeLocationClasses: WriteLocationRule[] = [];
  for (const entry of profile.write_location_classes ?? []) {
    const toolchain = (entry.toolchain ?? "").trim();
    if (toolchain === "") {
      return failed("the standing grant of the owner names a write-location class without a toolchain");
    }
    if (!Array.isArray(entry.paths) || entry.paths.length === 0) {
      return failed(`the write-location class ${entry.class} of the toolchain ${toolchain} names no path`);
    }
    writeLocationClasses.push({
      class: entry.class,
      toolchain,
      paths: [...entry.paths],
      ...(entry.mode === undefined ? {} : { mode: entry.mode }),
    });
  }
  // The scope of the round is the union of what the roles may touch.
  const files = new Set<string>();
  const commands = new Set<string>();
  const hosts = new Set<string>();
  for (const role of Object.values(roles)) {
    for (const entry of role.read) files.add(entry);
    for (const entry of role.write) files.add(entry);
    for (const entry of role.commands) commands.add(entry);
    for (const entry of role.network) hosts.add(entry);
  }

  let binarySha: string;
  try {
    binarySha = digestOf(options.nativeBinaryPath);
  } catch {
    return failed("the installation of the runtime cannot be read");
  }
  // The instruction file of the round may not be there. A project that
  // holds no `AGENTS.md` is a project that the runtime reads no
  // instruction from, and the round holds nothing away: the start of a
  // run knows that case since long, and the materials of the round
  // used to refuse it before the run began. A file that is there and
  // that cannot be read is a different case, and it is a refusal.
  let instructionSha: string | null = null;
  if (existsSync(options.instructionFilePath)) {
    try {
      instructionSha = digestOf(options.instructionFilePath);
    } catch {
      return failed("the instruction file of the round cannot be read");
    }
  }

  const projectDir = resolve(options.projectDir);
  // The three roots of the round:
  //
  // - the **project directory** is the business: the code of the product
  //   and the knowledge of the business;
  // - the **installation directory** is MAEF itself: the program, the
  //   contract, the role assets and the templates. It is read only;
  // - the **runtime data root** is the place of the machine where the
  //   round lives. The rounds are grouped by project and by round:
  //
  //   <runtime root>/projects/<project ref>/runs/<run id>/
  //     materials/ run/ instance/ evidence/ snapshots/ logs/
  const installRoot = resolve(options.installRoot ?? repositoryRoot());
  const runtimeRoot = resolve(options.runtimeRoot ?? defaultRuntimeRoot());
  const projectRef = (options.projectRef ?? "meetus").trim() || "meetus";
  // The id of the round is written into the path exactly once. A base that
  // already names the round is refused instead of being appended a second
  // time: the path of a round that is read by a human has to say where it
  // is, and it may not say it twice.
  if (basename(runtimeRoot) === options.runId) {
    return failed(
      `the runtime data root ${runtimeRoot} already names the round ${options.runId}: ` +
        "the base directory is wanted, and the round is added to it once",
    );
  }
  const trial = join(runtimeRoot, "projects", projectRef, "runs", options.runId);
  const packageRoot = join(trial, "materials");
  if (options.packageRoot !== undefined && resolve(options.packageRoot) !== packageRoot) {
    return failed(
      `the directory of the materials is derived from the runtime data root: ${packageRoot}`,
    );
  }
  // The workspace of the reviewer (AC-137): the host derives it and
  // writes the facts of it into the round. The shape, the project that
  // owns it, the round that owns it and the root that isolates it are
  // facts of the round and not a guess of the reader.
  const workspaceGrant = profile.reviewer_workspace;
  const workspace: ReviewerWorkspace | null = workspaceGrant === undefined
    ? null
    : deriveReviewerWorkspace({
      projectDir,
      runId: options.runId,
      projectRef: workspaceGrant.project_ref ?? options.projectRef,
      mode: workspaceGrant.mode ?? "external",
      ...(workspaceGrant.external_base === undefined ? {} : { externalBase: workspaceGrant.external_base }),
      ...(workspaceGrant.in_project_root === undefined ? {} : { inProjectRoot: workspaceGrant.in_project_root }),
    });
  // The path protection (AC-140): the write surface of the modifier and
  // the workspace of the reviewer may not overlap. The conflict is
  // reported here, before a session exists and before anything is
  // dispatched, and it names both paths.
  if (workspace !== null) {
    const conflicts = detectPathConflicts(projectDir, roles.builder.write, workspace.path);
    if (conflicts.length > 0) {
      return failed(
        `the write surface of the modifier conflicts with the verification workspace of the reviewer: ` +
          conflicts.map((conflict) => `${conflict.class}: ${conflict.reason}`).join("; "),
      );
    }
  }
  const spec = {
    schema_version: "0.1.0",
    run_id: options.runId,
    project_dir: projectDir.split("\\").join("/"),
    install_root: installRoot.split("\\").join("/"),
    runtime_root: runtimeRoot.split("\\").join("/"),
    project_ref: projectRef,
    instance_port: options.instancePort,
    core_port: options.corePort,
    provider: {
      id: options.providerId,
      model: options.modelId,
      credential_env: route.credentialEnv,
      config_path: join(packageRoot, "instance-config", "opencode.json"),
      native_binary: { path: options.nativeBinaryPath, sha256: binarySha },
    },
    limits: {
      budget: options.budget,
      wall_clock_ms: options.wallClockMs ?? 10_800_000,
      request_timeout_ms: options.requestTimeoutMs ?? 600_000,
    },
    materials: {
      config: join(packageRoot, "config", "work-loop.config.json"),
      instance_config: join(packageRoot, "instance-config", "opencode.json"),
      task_input: join(packageRoot, "tasks", "owner-request.md"),
      plan: join(packageRoot, "plan", `${options.runId}-execution-plan.md`),
    },
    roles,
    ...(readOnlyWrite.length > 0 ? { read_only_write_faces: readOnlyByRole } : {}),
    ...(workspace === null ? {} : { reviewer_workspace: workspace }),
    // The five classes of the write locations travel with the spec as well:
    // the spec is the one source of the facts of the round, and a class
    // that is not written down here cannot be checked against a write
    // location later.
    ...(writeLocationClasses.length === 0
      ? {}
      : { write_location_classes: { classes: writeLocationClasses } }),
    evidence_dir: join(trial, "evidence").split("\\").join("/"),
    temp_root: trial.split("\\").join("/"),
    instance_data_dir: join(trial, "instance").split("\\").join("/"),
    attempt_ledger: join(trial, "run", "attempt-ledger", `${options.runId}-attempt.json`).split("\\").join("/"),
    instruction_file: { path: options.instructionFilePath, sha256: instructionSha },
    // The instruction sources that the owner approved: they are a part
    // of the scope of the round, and the approval record of the owner
    // is bound to them.
    ...(approvedSources.sources.length > 0 ? { instruction_sources: approvedSources.sources } : {}),
    // The paths that the owner declares as the products of a build. They
    // are additional to the default list of the framework, and they are a
    // part of the scope: the approval record of the owner is bound to
    // them.
    ...(derivedPaths.paths.length > 0 ? { derived_output_paths: derivedPaths.paths } : {}),
    hold_instruction_file: { path: join(packageRoot, "held-instruction-file", "AGENTS.md") },
    accepted_risks: [...(options.acceptedRisks ?? [])],
    // The dependency exception of the round is a field of the contract and
    // it may not be empty: a spec that names no exception would not obey
    // the contract of the repository, and `prepare` would refuse it with a
    // code that names no field. A round that accepts no dependency
    // exception says so in words ("none"), and that word is what the owner
    // approves and what the digest covers.
    accepted_dependency_exception: options.acceptedDependencyException?.trim() || "none",
  };

  const config = {
    base_url: `http://127.0.0.1:${options.instancePort}`,
    password_env: "OPENCODE_PASSWORD",
    project_dir: spec.project_dir,
    // The write surface of the reviewer is checked at the start of the
    // run: the root and the approved list of its verification commands
    // travel with the configuration, so the check cannot be skipped by a
    // configuration that leaves the field out.
    ...(guardianRoot === "" ? {} : { guardian_verification_root: guardianRoot }),
    ...(guardianVerificationCommands.length === 0
      ? {}
      : { guardian_verification_commands: guardianVerificationCommands }),
    // The workspace of the reviewer and the five classes of the write
    // locations travel with the configuration, so that the check of the
    // write surface can run before a session exists.
    ...(workspace === null ? {} : { reviewer_workspace: workspace }),
    ...(writeLocationClasses.length === 0
      ? {}
      : { write_location_classes: { classes: writeLocationClasses } }),
    state_dir: join(trial, "run").split("\\").join("/"),
    provider_id: options.providerId,
    model_id: options.modelId,
    team_key: `three-role-live-${options.runId}`,
    task_ref: taskRef,
    project_ref: projectRef,
    provider_config_path: join(trial, "instance", "config", "opencode", "opencode.json").split("\\").join("/"),
    run_dir: join(trial, "run").split("\\").join("/"),
    schema_dir: join(installRoot, "schemas").split("\\").join("/"),
    policy_dir: join(installRoot, "policies").split("\\").join("/"),
    task_input: "(由 work-loop prepare 冻结的受管任务正文)",
    scope: {
      budget: spec.limits.budget,
      wall_clock_ms: spec.limits.wall_clock_ms,
      request_timeout_ms: spec.limits.request_timeout_ms,
      directory: spec.project_dir,
      provider_id: options.providerId,
      model_id: options.modelId,
      deny_all: false,
      // The external instruction sources of the round. The profile of
      // the scope is `declared` when the standing grant of the owner
      // approves a source, and `empty` when it approves none: a round
      // that approves nothing approves no external source at all.
      allowed_instruction_sources: approvedSources.sources.length > 0 ? "declared" : "empty",
      instruction_sources: approvedSources.sources.map((entry) => ({ ...entry })),
      hold_instruction_file: true,
      global_config_dir: join(trial, "instance", "config", "opencode").split("\\").join("/"),
      native_binary_path: options.nativeBinaryPath,
      native_binary_sha256: binarySha,
    },
    // The ceiling of the task is the approval boundary; the roles carry the
    // grants inside it.
    policy: { files: [...files], commands: [...commands], network: [...hosts], roles },
  };

  const instanceConfig = {
    $schema: "https://opencode.ai/config.json",
    providers: {
      [options.providerId]: {
        name: route.name,
        canonical: route.canonical,
        env: [route.credentialEnv],
        settings: { apiKey: `{env:${route.credentialEnv}}` },
        models: { [options.modelId]: {} },
      },
    },
  };

  const roleModels = {
    orchestrator: { provider_id: options.providerId, model_id: options.modelId },
    builder: { provider_id: options.providerId, model_id: options.modelId },
    guardian: { provider_id: options.providerId, model_id: options.modelId },
  };

  // The snapshot of the round has to cover the write face of the round:
  // a file that the round may write but that the snapshot does not hold
  // is a file whose change nobody can see later. The roots of the write
  // rules are therefore added to the roots of the profile.
  const baselineRoots = [...new Set([
    ...(options.baselineRoots ?? DEFAULT_BASELINE_ROOTS),
    ...writeRuleRoots(roles),
    // A path that this round declares read-only is still watched: a
    // change there has to be seen, or the narrowing would be a promise
    // that nobody checks.
    ...Object.values(readOnlyByRole).flatMap((rules) => writeRuleRoots({ narrowed: { write: rules } })),
  ])];
  const baseline: Baseline = { roots: [...baselineRoots], files: snapshotOf(projectDir, baselineRoots), shape: "roots" };
  // The difference between the standing grant and this round is computed,
  // never typed: the program reads both and says what differs.
  const differences = compareWithGrant(profile, roles, excluded, readOnlyByRole);

  const facts = {
    run_id: options.runId,
    profile_id: profile.profile_id,
    profile_file: resolve(options.profileFile),
    project_dir: spec.project_dir,
    install_root: spec.install_root,
    runtime_root: spec.runtime_root,
    project_ref: spec.project_ref,
    instance_port: options.instancePort,
    core_port: options.corePort,
    budget: spec.limits.budget,
    wall_clock_ms: spec.limits.wall_clock_ms,
    request_timeout_ms: spec.limits.request_timeout_ms,
    provider_id: options.providerId,
    model_id: options.modelId,
    credential_env: route.credentialEnv,
    native_binary_sha256: binarySha,
    instruction_file_sha256: instructionSha,
    // The instruction file of the round is the file that the round
    // holds away for its duration. A project that holds no such file
    // says so here: the round holds nothing away, and the reader of
    // the facts knows it.
    instruction_file_present: instructionSha !== null,
    // The instruction sources that the owner approved, with the digest
    // that the round runs against. The digest is the approval: a file
    // whose content changed is not the approved file.
    instruction_sources: approvedSources.sources.map((entry) => ({
      kind: entry.kind,
      name: entry.name,
      sha256: entry.sha256,
    })),
    // The paths that the owner declared as the products of a build. They
    // are additional to the default list of the framework, and they are
    // a part of the scope of the round: the approval record of the owner
    // is bound to them.
    derived_output_paths: derivedPaths.paths,
    ...(instructionSha === null
      ? { instruction_file_note: "the project holds no instruction file of the runtime" }
      : {}),
    ceiling_files: profile.ceiling.files.length,
    ceiling_commands: ceilingCommands.length,
    excluded_commands: excluded,
    // The gate of the calls that reach the vendor: the target of the
    // round, the number of calls the standing grant allows, the commands
    // that the target of zero took out of the round, and the way the
    // target is held. A target of zero is held by the round itself: the
    // command is not in the list of the role, so the runtime may not call
    // it. A target above zero is held by the counting wrapper: the role
    // runs the wrapper, the wrapper counts the call and refuses the one
    // that is above the number the grant allows, and the command of the
    // vendor is not in any command list of the round.
    vendor_call_gate: vendorGate,
    // The narrowing of this round: the paths that the task book declares
    // read-only, and the write face that is left after them.
    read_only_write_faces: readOnlyByRole,
    roles: Object.fromEntries(Object.entries(roles).map(([name, face]) => [name, {
      read: face.read.length, write: face.write.length, commands: face.commands.length, network: face.network.length,
    }])),
    // The write surface of the reviewer and the commands it may run. The
    // output paths are the declaration of the owner: they are recorded so
    // that they can be audited, and the program does not claim to have
    // verified the write footprint of a script.
    guardian_verification: {
      root: guardianRoot,
      write_surface: roles.guardian.write,
      approved_commands: guardianVerificationCommands,
    },
    // The workspace of the reviewer: the shape of the path, the project
    // that owns it, the round that owns it and the root that isolates it
    // from every other round of the same project (AC-137).
    ...(workspace === null ? {} : { reviewer_workspace: workspace }),
    // The five classes of the write locations, as the grant of the owner
    // registers them (AC-139).
    write_location_classes: writeLocationClasses,
    // The calls that reach the vendor, and the number of them. They come
    // from the standing grant, so a round that changes them changes them
    // in a place that the owner reads. The command of the vendor is
    // written next to the counted command: the wrapper runs it, and the
    // audit needs to see what it was.
    vendor_bearing_commands: Object.fromEntries(Object.entries(profile.roles).map(([name, role]) => [name,
      (role.vendor_bearing_commands ?? [])
        .filter((entry) => !excluded.includes(entry.command))
        .map((entry) => ({
          command: entry.command,
          key: entry.key ?? "",
          vendor_command: entry.vendor_command ?? "",
          max_calls_per_round: entry.max_calls_per_round,
          note: entry.note ?? "",
        })),
    ])),
    baseline_files: Object.keys(baseline.files).length,
    baseline_roots: baselineRoots,
    // The difference between this round and the standing grant, computed
    // by the program and not typed by the host.
    // The difference between the standing grant and this round is computed
    // never typed: the program reads both and says what differs.
    grant_within: differences.within_grant,    grant_differences: differences.differences,
    grant_outside_ceiling: differences.outside_ceiling,
  };

  try {
    // The round has one place on the disk, and the six directories of it
    // are created before anything is written:
    //
    //   materials/  the frozen package of the round
    //   run/        the ledger of the run and the state of the host
    //   instance/   the data of the isolated instance
    //   evidence/   the evidence of the round
    //   snapshots/  the snapshots of the project
    //   logs/       the logs of the round
    for (const dir of ["materials", "run", "instance", "evidence", "snapshots", "logs"]) {
      mkdirSync(join(trial, dir), { recursive: true });
    }
    for (const dir of ["spec", "config", "instance-config", "held-instruction-file", "tasks", "plan"]) {
      mkdirSync(join(packageRoot, dir), { recursive: true });
    }
    const specFile = join(packageRoot, "spec", "round-spec.json");
    const configFile = join(packageRoot, "config", "work-loop.config.json");
    const roleModelsFile = join(packageRoot, "role-models.json");
    const baselineFile = join(packageRoot, "plan", "baseline-before.json");
    const factsFile = join(packageRoot, "plan", "package-facts.json");
    // The materials of a round are written once. A file that is already
    // there is never overwritten: a second package into the same directory
    // would turn the changes of the round into the "before" of the round
    // and would hide them from the recompute. A redo of the preparation
    // uses a new directory.
    const targets = [
      specFile, configFile, join(packageRoot, "instance-config", "opencode.json"),
      roleModelsFile, baselineFile, factsFile,
    ];
    const existing = targets.filter((file) => existsSync(file));
    if (existing.length > 0) {
      return failed(`the package of the round already holds ${existing.length} of its files; a new directory is needed for a new package`);
    }
    const written: string[] = [];
    try {
      const write = (file: string, content: string): void => {
        writeFileSync(file, content, { encoding: "utf8", flag: "wx" });
        written.push(file);
      };
      write(specFile, `${JSON.stringify(spec, null, 2)}\n`);
      write(configFile, `${JSON.stringify(config, null, 2)}\n`);
      write(join(packageRoot, "instance-config", "opencode.json"), `${JSON.stringify(instanceConfig, null, 2)}\n`);
      write(roleModelsFile, `${JSON.stringify(roleModels, null, 2)}\n`);
      write(baselineFile, `${JSON.stringify(baseline, null, 1)}\n`);
      write(factsFile, `${JSON.stringify(facts, null, 2)}\n`);
    } catch {
      // A half written package is not a package: the files of this call
      // are removed again. Nothing that existed before this call is
      // touched: the conflict above refused the round before any write.
      for (const file of written) {
        try { unlinkSync(file); } catch { /* the file is gone already */ }
      }
      return failed("the package of the round cannot be written");
    }
    return {
      ok: true, problem: null, specFile, configFile, roleModelsFile, baselineFile, factsFile,
      planFile: spec.materials.plan,
      facts,
    };
  } catch {
    return failed("the package of the round cannot be written");
  }
}

/** What one approval record needs. */
export interface ApprovalOptions {
  /** The FROZEN spec of the round (the one `prepare` wrote). */
  readonly specFile: string;
  /** The words of the owner, quoted. */
  readonly ownerWords: string;
  /** Where the answer of the owner comes from. */
  readonly answerSource: string;
  /** The file the record is written into. */
  readonly outFile: string;
  /** The decision of the owner about the round, in one paragraph. */
  readonly ownerDecision?: string;
  /** The risks the owner accepts in this round. */
  readonly acceptedRisks?: readonly string[];
  /** The limited dependency risk the owner accepts in this round. */
  readonly acceptedDependencyException?: string;
  /**
   * The name of the person who approved the round.
   *
   * It is the owner's own name, and it defaults to the owner of the MAEF
   * project. A round that is opened under the approval of a batch names
   * the person who approved the batch.
   */
  readonly approvedBy?: string;
  /**
   * The moment the record stops being good.
   *
   * It defaults to twelve hours after the record is written. A round
   * that is opened under the approval of a batch does not outlive the
   * approval of the batch.
   */
  readonly expiresAt?: string;
}

export interface ApprovalResult {
  readonly ok: boolean;
  readonly problem: string | null;
  readonly packageDigest: string | null;
  readonly outFile: string | null;
  readonly scopeFacts: Record<string, unknown> | null;
}

/**
 * Builds the approval record of a round out of the FROZEN package and the
 * words of the owner.
 *
 * The digest and the scope facts are read from the frozen package: a record
 * that is typed by hand can approve materials that are not the ones on the
 * disk, and the runner refuses such a record anyway.
 *
 * The record is never signed by the assistant: `self_signed` stays false and
 * the name of the transcriber stays in the record.
 */
export function approvalRecord(options: ApprovalOptions): ApprovalResult {
  const failed = (problem: string): ApprovalResult => ({ ok: false, problem, packageDigest: null, outFile: null, scopeFacts: null });
  if (!options.ownerWords.trim()) return failed("the record carries no words of the owner");
  if (!options.answerSource.trim()) return failed("the record names no source of the answer of the owner");
  let spec: Record<string, unknown>;
  try {
    spec = JSON.parse(readFileSync(options.specFile, "utf8")) as Record<string, unknown>;
  } catch {
    return failed("the frozen spec of the round cannot be read");
  }
  let digest: string;
  let facts: Record<string, unknown>;
  let frozen: ReturnType<typeof readRoundSpec>;
  try {
    // The digest and the scope facts are the ones of the runner itself: a
    // record that computes them differently from the runner would approve
    // materials that the runner does not see.
    frozen = readRoundSpec(options.specFile);
    digest = packageDigest(frozen, options.specFile);
    facts = scopeFactsOf(frozen, resolveRoundPaths(frozen));
  } catch {
    return failed("the digest and the scope facts of the frozen package cannot be computed");
  }
  const now = new Date();
  // The dependency exception of the record is the one of the frozen spec:
  // the owner approves the round that was frozen, and the record may not
  // claim another exception than the one the digest covers. A record that
  // names a different one is refused here, and not at the start of the run.
  const frozenException = typeof frozen.accepted_dependency_exception === "string"
    ? frozen.accepted_dependency_exception.trim()
    : "";
  if (frozenException === "") {
    return failed("the frozen spec of the round names no dependency exception");
  }
  const statedException = options.acceptedDependencyException?.trim() ?? "";
  if (statedException !== "" && statedException !== frozenException) {
    return failed(
      `the dependency exception of the record (${statedException}) is not the one of the frozen round (${frozenException})`,
    );
  }
  const record = {
    scope: String(spec.run_id ?? ""),
    status: "approved",
    approved_by: options.approvedBy?.trim() === "" ? "负责人（MAEF 项目所有者）" : (options.approvedBy?.trim() ?? "负责人（MAEF 项目所有者）"),
    approved_at: now.toISOString(),
    expires_at: options.expiresAt?.trim() === "" ? new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString() : (options.expiresAt?.trim() ?? new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString()),
    answer_source: options.answerSource,
    owner_words: options.ownerWords,
    package_digest: digest,
    scope_facts: facts,
    accepted_risks: [...(options.acceptedRisks ?? [])],
    accepted_dependency_exception: frozenException,
    self_signed: false,
    transcribed_by: "助手（如实转录负责人答复，未自签）",
    ...(options.ownerDecision ? { owner_decision: options.ownerDecision } : {}),
  };
  // The approval of the owner is written once. A record that is already
  // there is never rewritten: an approval is not a file that a command may
  // refresh, and a draft must not be able to take its place.
  if (existsSync(options.outFile)) {
    return failed("the approval record already exists; it is never overwritten");
  }
  try {
    mkdirSync(join(options.outFile, ".."), { recursive: true });
    writeFileSync(options.outFile, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  } catch {
    return failed("the approval record cannot be written");
  }
  return { ok: true, problem: null, packageDigest: digest, outFile: options.outFile, scopeFacts: facts };
}

/** What one recompute needs. */
export interface RecomputeOptions {
  /** The frozen spec of the round (its roles carry the write face). */
  readonly specFile: string;
  /** The snapshot that `packageRound` took before the round. */
  readonly baselineFile: string;
  /** The file the result is written into. */
  readonly outFile: string;
  /** The project the round worked in. */
  readonly projectDir: string;
  /**
   * The copy of the delivery that the reviewer verified.
   *
   * The changes of the copy are counted **apart** from the changes of the
   * delivery: a change in the copy is a change of the workspace of the
   * reviewer and never a change of the delivery of the implementer.
   */
  readonly reviewerCopy?: {
    /** The directory of the copy. */
    readonly copyRoot: string;
    /** The file of the provenance of the copy. */
    readonly provenanceFile: string;
  };
  /**
   * The reading of the run itself (the evidence the runner wrote).
   *
   * A round is read twice: once by the runner, at the moment the roles of
   * the round started, and once by the host, at the end. The runner knows
   * which files changed **during** the round. A file that differs from the
   * snapshot of the preparation but that the runner did not see change is a
   * file that was already different when the round began: it is the
   * preparation of the host (the files the host writes before a round
   * starts), not a breach of the round by a role.
   *
   * Without this reading the recompute keeps the older behaviour: every
   * difference against the snapshot of the preparation is counted as a
   * change of the round.
   */
  readonly evidenceFile?: string;
}

/**
 * What the recompute was able to see.
 *
 * A recompute that cannot see everything says so. The coverage is not a
 * formality: without it, a reading that missed a place would be reported
 * as a round that changed nothing there.
 */
export interface RecomputeCoverage {
  /** True when the reading covered the whole write face of the round. */
  readonly complete: boolean;
  /** The roots the snapshot covers. */
  readonly roots: readonly string[];
  /** The shape of the snapshot that was read. */
  readonly shape: "roots" | "flat";
  /** The write rules that the snapshot does not cover. */
  readonly uncovered_write_faces: readonly string[];
  /** The paths of the project that could not be read. */
  readonly unreadable: readonly string[];
  /** Why the reading is limited, when it is. */
  readonly note: string;
}

export interface RecomputeResult {
  readonly ok: boolean;
  readonly problem: string | null;
  readonly outFile: string | null;
  readonly added: readonly string[];
  readonly modified: readonly string[];
  readonly removed: readonly string[];
  readonly outsideWriteFace: readonly string[];
  /**
   * The changes of the copy of the delivery, counted apart.
   *
   * They are never a change of the delivery: the conclusion of the
   * recompute is made out of the delivery alone.
   */
  readonly reviewerCopyChanges: {
    readonly added: readonly string[];
    readonly modified: readonly string[];
    readonly removed: readonly string[];
  } | null;
  /** What the recompute was able to see. */
  readonly coverage: RecomputeCoverage;
  /**
   * The changes the round itself made.
   *
   * They are the changes the reading of the run records. When no reading of
   * the run is given, every difference against the snapshot of the
   * preparation is counted as a change of the round.
   */
  readonly changedByTheRound: readonly string[];
  /**
   * The differences that the round did not make.
   *
   * They were already different when the round began: the preparation of the
   * host, or the products of a build. They are counted and shown, and they
   * are never a breach of the round.
   */
  readonly beforeTheRound: readonly string[];
  /**
   * The conclusion of the recompute.
   *
   * `unknown` is the answer when the reading was not complete: a
   * recompute that did not see everything cannot say that nothing
   * happened outside of the write face.
   */
  readonly conclusion: "clean" | "changes_outside_write_face" | "unknown";
}

const emptyCoverage: RecomputeCoverage = {
  complete: false, roots: [], shape: "roots", uncovered_write_faces: [], unreadable: [],
  note: "the recompute did not run",
};

/** The base of a write rule: the path that the rule speaks about. */
function baseOfRule(rule: string): string {
  if (rule.endsWith("/**")) return rule.slice(0, -3);
  if (rule.endsWith("/*")) return rule.slice(0, -2);
  return rule;
}

/**
 * The directories that hold the write face of the round.
 *
 * The directory of an exact rule is the directory of the file; a rule of
 * a directory is that directory. These are the roots that the snapshot of
 * the round needs, so that every file the round may write is in the
 * "before" of the round.
 */
function writeRuleRoots(
  roles: Readonly<Record<string, { write: readonly string[] }>>,
): string[] {
  const roots = new Set<string>();
  for (const role of Object.values(roles)) {
    for (const rule of role.write) {
      if (parsePathRule(rule) === null) continue;
      const isDirectoryRule = rule.endsWith("/**") || rule.endsWith("/*");
      const base = baseOfRule(rule);
      const slash = base.lastIndexOf("/");
      const root = isDirectoryRule ? base : slash <= 0 ? "" : base.slice(0, slash);
      if (root === "" || root.startsWith("..")) continue;
      roots.add(root);
    }
  }
  return [...roots];
}

/**
 * Whether every path of the inner rule is a path of the outer rule.
 *
 * The two rules are compared as rules and not as paths: a rule of the
 * write face and a rule of the read-only face both name a set of paths,
 * and the question is whether the set of the inner one lies in the set of
 * the outer one.
 */
function ruleCoversRule(outer: string, inner: string): boolean {
  const a = parsePathRule(outer);
  const b = parsePathRule(inner);
  if (a === null || b === null) return false;
  const inside = (base: readonly string[], other: readonly string[]): boolean =>
    base.length <= other.length && base.every((part, index) => other[index] === part);
  if (a.kind === "subtree") {
    // The directory and everything below it.
    return inside(a.base, b.base);
  }
  if (a.kind === "children") {
    if (b.kind === "exact") {
      return b.base.length === a.base.length + 1 && inside(a.base, b.base);
    }
    if (b.kind === "children") {
      return a.base.length === b.base.length && inside(a.base, b.base);
    }
    return false;
  }
  // An exact path covers only itself.
  return b.kind === "exact" && a.base.length === b.base.length && inside(a.base, b.base);
}

/**
 * The write face of one role with the read-only paths of the round taken
 * away.
 *
 * A rule of the write face that lies wholly inside the read-only face is
 * taken away. A rule of the write face that covers a read-only rule only
 * in part cannot be taken away without a rule that is wider than the
 * approval, so the round is refused: the narrowing is never approximated
 * and never silently widened.
 */
export function narrowWriteFace(
  write: readonly string[],
  readOnly: readonly string[],
): { ok: true; write: string[] } | { ok: false; problem: string } {
  const kept: string[] = [];
  for (const rule of write) {
    let whollyReadOnly = false;
    for (const ro of readOnly) {
      // The rule of the write face lies wholly in the read-only face.
      if (ruleCoversRule(ro, rule)) {
        whollyReadOnly = true;
        break;
      }
      // The rule of the write face covers the read-only rule and more:
      // the part that is left cannot be written down without a rule that
      // is wider than the approval.
      if (ruleCoversRule(rule, ro)) {
        return {
          ok: false,
          problem: `the write rule ${rule} covers the read-only rule ${ro}: the narrowing of the round cannot be expressed without a rule that is wider than the approval`,
        };
      }
    }
    if (!whollyReadOnly) kept.push(rule);
  }
  return { ok: true, write: kept };
}

/** Whether one path lies under one root, component by component. */
function underRoot(path: string, root: string): boolean {
  const parts = path.split("/").filter((part) => part !== "");
  const base = root.split("/").filter((part) => part !== "");
  if (base.length > parts.length) return false;
  return base.every((part, index) => part === parts[index]);
}

/**
 * The reading of the run: the files the round itself changed.
 *
 * The runner reads the project at the moment the roles of the round start
 * and at the moment they stop. The evidence it writes carries the changes
 * of that window. The host's own writes before the round began are not in
 * that window, and the recompute must not count them as a breach of the
 * round.
 */
interface RoundReading {
  /** The files the run records as changed during the round. */
  readonly changed: ReadonlySet<string>;
  /** False when the reading cannot be read: the reading fails closed. */
  readonly ok: boolean;
  readonly problem: string | null;
}

function readRoundReading(file: string): RoundReading {
  const empty: RoundReading = { changed: new Set(), ok: false, problem: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { ...empty, problem: "the reading of the run cannot be read" };
  }
  const evidence = parsed as {
    write_face?: { added?: unknown; modified?: unknown; removed?: unknown; outside?: unknown };
    read_only_face?: { changed?: unknown };
    scope_breach?: { breaches?: unknown; deleted_outside?: unknown };
  };
  if (evidence.write_face === undefined && evidence.scope_breach === undefined) {
    return { ...empty, problem: "the reading of the run does not carry the changes of the round" };
  }
  const list = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  const changed = new Set<string>([
    ...list(evidence.write_face?.added),
    ...list(evidence.write_face?.modified),
    ...list(evidence.write_face?.removed),
    ...list(evidence.write_face?.outside),
    ...list(evidence.read_only_face?.changed),
    ...list(evidence.scope_breach?.breaches),
    ...list(evidence.scope_breach?.deleted_outside),
  ]);
  return { changed, ok: true, problem: null };
}

/**
 * Compares the project against the snapshot of the round and says what the
 * round wrote. It does not trust what the roles say about themselves.
 *
 * The write face is checked with the SAME rules that the permission
 * module of the framework uses: a bare path is that path, `a/*` are the
 * direct children of `a`, and `a/**` is the directory and everything below
 * it. The recompute never decides on its own what a rule means.
 */
export function recomputeRound(options: RecomputeOptions): RecomputeResult {
  const failed = (problem: string): RecomputeResult => ({
    ok: false, problem, outFile: null, added: [], modified: [], removed: [], outsideWriteFace: [],
    reviewerCopyChanges: null,
    coverage: emptyCoverage, conclusion: "unknown",
    changedByTheRound: [], beforeTheRound: [],
  });
  let spec: { roles?: Record<string, { write?: unknown } | undefined> };
  let before: Baseline | null = null;
  try {
    spec = JSON.parse(readFileSync(options.specFile, "utf8")) as typeof spec;
    before = readBaseline(options.baselineFile);
  } catch {
    return failed("the snapshot of the round or the frozen spec cannot be read");
  }
  if (!before) return failed("the snapshot of the round cannot be read");
  // The write face of a round is the write face of its three roles. A
  // spec that names fewer cannot say what the round was allowed to write,
  // so nothing can be said about what it wrote.
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    const face = spec.roles?.[role];
    if (!face || !Array.isArray(face.write)) {
      return failed(`the frozen spec does not name the write face of the role ${role}`);
    }
  }
  if (before.roots.length === 0) {
    return failed("the snapshot of the round covers no directory; a reading of nothing cannot be a reading of the project");
  }
  const normalized: Record<string, string> = {};
  for (const [file, digest] of Object.entries(before.files)) normalized[file.split("\\").join("/")] = digest;
  const roots = [...before.roots];
  const after = snapshotWithGaps(options.projectDir, roots);

  const added: string[] = [];
  const modified: string[] = [];
  const removed: string[] = [];
  for (const file of Object.keys(after.files)) {
    if (normalized[file] === undefined) added.push(file);
    else if (normalized[file] !== after.files[file]) modified.push(file);
  }
  for (const file of Object.keys(normalized)) if (after.files[file] === undefined) removed.push(file);

  const face: string[] = [];
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    const write = spec.roles?.[role]?.write;
    if (!Array.isArray(write)) continue;
    for (const rule of write) {
      if (typeof rule === "string") face.push(rule);
    }
  }
  // The rule that the framework uses, not a prefix of our own.
  const inside = (file: string): boolean => face.some((rule) => isInsideScope("files", file, rule));

  // The reading of the run, when it is given, tells which of the
  // differences the round itself made. A difference that the run did not
  // record is a file that was already different when the round began: the
  // preparation of the host, or the products of a build. It is counted and
  // shown, and it is never a breach of the round.
  const differences = [...added, ...modified, ...removed];
  let reading: RoundReading | null = null;
  if (options.evidenceFile !== undefined) {
    reading = readRoundReading(options.evidenceFile);
    if (!reading.ok) return failed(reading.problem ?? "the reading of the run cannot be read");
  }
  const changedByTheRound = (reading === null ? differences : differences.filter((file) => reading!.changed.has(file))).sort();
  const beforeTheRound = (reading === null ? [] : differences.filter((file) => !reading!.changed.has(file))).sort();
  const outside = changedByTheRound.filter((file) => !inside(file)).sort();

  // What the reading could not see.
  const uncovered = face.filter((rule) => {
    const base = baseOfRule(rule);
    if (parsePathRule(rule) === null) return true;
    return !roots.some((root) => underRoot(base, root) || underRoot(root, base));
  });
  const unreadable = [...after.unreadable];
  const limited = uncovered.length > 0 || unreadable.length > 0 || before.shape === "flat";
  const coverage: RecomputeCoverage = {
    complete: !limited,
    roots,
    shape: before.shape,
    uncovered_write_faces: uncovered,
    unreadable,
    note: limited
      ? [
        before.shape === "flat" ? "the snapshot is an old flat map: it cannot see a file that appears in a directory that held no file" : "",
        uncovered.length > 0 ? `the snapshot does not cover the write rules ${uncovered.join(", ")}` : "",
        unreadable.length > 0 ? `${unreadable.length} paths of the project could not be read` : "",
      ].filter((entry) => entry !== "").join("; ")
      : "the snapshot covers every write rule of the round and every path of the project could be read",
  };
  const conclusion: RecomputeResult["conclusion"] = !coverage.complete
    ? "unknown"
    : outside.length > 0 ? "changes_outside_write_face" : "clean";

  // The changes of the copy of the delivery, counted apart from the
  // delivery itself. The copy is read apart, and its changes never enter
  // the conclusion of the round.
  let copyChanges: RecomputeResult["reviewerCopyChanges"] = null;
  if (options.reviewerCopy !== undefined) {
    const provenance = readCopyProvenance(options.reviewerCopy.provenanceFile);
    if (provenance === null) {
      return failed("the provenance of the copy of the delivery cannot be read");
    }
    copyChanges = countCopyChanges(options.reviewerCopy.copyRoot, provenance);
  }

  const report = {
    compared_at: new Date().toISOString(),
    project_dir: options.projectDir,
    files_before: Object.keys(normalized).length,
    files_after: Object.keys(after.files).length,
    // The changes of the delivery: they are the changes of the implementer.
    added: added.sort(),
    modified: modified.sort(),
    removed: removed.sort(),
    // The changes the round itself made, and the differences that were
    // already there when the round began. The two are counted apart: the
    // preparation of the host is not a change of the round.
    changed_by_the_round: changedByTheRound,
    before_the_round: beforeTheRound,
    outside_write_face: outside,
    write_face: face,
    // The changes of the copy of the delivery: they belong to the
    // workspace of the reviewer and are never counted as the delivery of
    // the implementer.
    reviewer_copy_changes: copyChanges,
    reviewer_copy_counted_as_delivery: false,
    coverage,
    conclusion,
    digests_after: after.files,
  };
  // The result of a recompute is evidence: it is written once and never
  // overwritten. A second recompute uses a new file.
  if (existsSync(options.outFile)) {
    return failed("the result of the recompute already exists; it is never overwritten");
  }
  try {
    mkdirSync(join(options.outFile, ".."), { recursive: true });
    writeFileSync(options.outFile, `${JSON.stringify(report, null, 1)}\n`, { encoding: "utf8", flag: "wx" });
  } catch {
    return failed("the result of the recompute cannot be written");
  }
  return {
    ok: true, problem: null, outFile: options.outFile,
    added: added.sort(), modified: modified.sort(), removed: removed.sort(),
    outsideWriteFace: outside, reviewerCopyChanges: copyChanges, coverage, conclusion,
    changedByTheRound, beforeTheRound,
  };
}

/** Whether a file exists (the commands of the CLI check their inputs). */
export function fileExists(file: string): boolean {
  return existsSync(file);
}

/**
 * One difference between the round and the standing grant of the owner.
 *
 * The difference is always computed by the program: the round reads the
 * grant and the materials of the round and says where they disagree, so
 * that nobody has to compare two lists by eye.
 */
export interface GrantDifference {
  readonly role: string;
  readonly kind: "read" | "write" | "commands" | "network";
  /** Entries of the grant that the round does not have. */
  readonly removed: readonly string[];
  /** Entries of the round that the grant does not have. */
  readonly added: readonly string[];
  /** Entries of the grant that the owner took out of this round on purpose. */
  readonly excluded_by_owner: readonly string[];
  /**
   * Entries of the write face that this round declares read-only.
   *
   * The narrowing of the round is written down here and not as a plain
   * difference: the round holds less than the grant, and that is what the
   * owner ordered for this round.
   */
  readonly narrowed_by_owner: readonly string[];
}

/** What the comparison of a round and the standing grant found. */
export interface GrantComparison {
  readonly ok: boolean;
  readonly profile_id: string;
  /** True when the round holds nothing that the grant does not have. */
  readonly within_grant: boolean;
  readonly differences: readonly GrantDifference[];
  /** Entries of a role that the ceiling of the grant does not cover. */
  readonly outside_ceiling: readonly { role: string; kind: string; entry: string }[];
  /** The commands the owner took out of this round. */
  readonly excluded_commands: readonly string[];
  readonly problem: string | null;
}

/** Whether one pattern of a grant covers one entry of a face. */
function covers(pattern: string, entry: string): boolean {
  if (pattern === entry) return true;
  const base = pattern.endsWith("/**") ? pattern.slice(0, -3) : pattern;
  if (pattern.endsWith("/**")) return entry === base || entry.startsWith(`${base}/`);
  return false;
}

/** The difference of two lists of entries, entry by entry. */
function listDifference(left: readonly string[], right: readonly string[]): string[] {
  const set = new Set(right);
  return [...new Set(left.filter((entry) => !set.has(entry)))].sort();
}

/**
 * Compares the faces of a round with the faces of the standing grant.
 *
 * The comparison is exact for the entries of a face and pattern-aware for
 * the ceiling: the ceiling of the grant says "this tree" with a glob, and
 * the face of a role may name a file inside that tree.
 */
export function compareWithGrant(
  profile: StandingGrantProfile,
  roles: Readonly<Record<string, RoleFace>>,
  excluded: readonly string[] = [],
  readOnly: Readonly<Record<string, readonly string[]>> = {},
): GrantComparison {
  const differences: GrantDifference[] = [];
  const outsideCeiling: { role: string; kind: string; entry: string }[] = [];
  const kinds: ("read" | "write" | "commands" | "network")[] = ["read", "write", "commands", "network"];
  // A comparison needs every role on both sides. A round that names two
  // roles is not a round that holds the grant of the third one: it is a
  // comparison that did not happen, and it says so instead of saying
  // "within the grant".
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    if (!profile.roles?.[role]) {
      return {
        ok: false, profile_id: profile.profile_id ?? "", within_grant: false, differences: [],
        outside_ceiling: [], excluded_commands: [...excluded],
        problem: `the standing grant of the owner does not name the role ${role}`,
      };
    }
    if (!roles[role]) {
      return {
        ok: false, profile_id: profile.profile_id ?? "", within_grant: false, differences: [],
        outside_ceiling: [], excluded_commands: [...excluded],
        problem: `the round does not name the role ${role}`,
      };
    }
  }
  for (const [role, face] of Object.entries(roles)) {
    const granted = profile.roles[role as "orchestrator" | "builder" | "guardian"];
    if (!granted) {
      outsideCeiling.push({ role, kind: "role", entry: "the role is not named by the grant" });
      continue;
    }
    for (const kind of kinds) {
      const round = face[kind];
      const grant = granted[kind] ?? [];
      const removed = listDifference(grant, round);
      const added = listDifference(round, grant);
      const takenOut = removed.filter((entry) => excluded.includes(entry));
      // The entries that this round declares read-only are entries that
      // the owner narrowed away: they are not a difference of the round
      // and the grant, they are the narrowing of the round itself.
      const narrowedOut = removed.filter((entry) =>
        (readOnly[role] ?? []).some((rule) => isInsideScope("files", entry, rule)));
      const realRemoved = removed.filter((entry) => !excluded.includes(entry) && !narrowedOut.includes(entry));
      if (realRemoved.length > 0 || added.length > 0 || takenOut.length > 0 || narrowedOut.length > 0) {
        differences.push({
          role, kind, removed: realRemoved, added, excluded_by_owner: takenOut, narrowed_by_owner: narrowedOut,
        });
      }
      // The ceiling is the approval boundary of the round: a face that
      // reaches outside of it is a difference that has to be seen.
      const ceiling = kind === "commands" ? profile.ceiling.commands
        : kind === "network" ? profile.ceiling.network
          : profile.ceiling.files;
      for (const entry of round) {
        if (!ceiling.some((pattern) => covers(pattern, entry))) {
          outsideCeiling.push({ role, kind, entry });
        }
      }
    }
  }
  const withinGrant = differences.every((difference) => difference.added.length === 0)
    && differences.every((difference) => difference.removed.length === 0)
    && outsideCeiling.length === 0;
  return {
    ok: true,
    profile_id: profile.profile_id,
    within_grant: withinGrant,
    differences,
    outside_ceiling: outsideCeiling,
    excluded_commands: [...excluded],
    problem: null,
  };
}

/**
 * Compares a FROZEN spec of a round with the standing grant of the owner.
 *
 * This is the check that catches a hand-edited spec: the faces of the spec
 * are read from the file and compared with the grant, entry by entry.
 */
export function compareSpecWithGrant(specFile: string, profileFile: string, excluded: readonly string[] = []): GrantComparison {
  let profile: StandingGrantProfile;
  let spec: {
    roles?: Record<string, { read?: string[]; write?: string[]; commands?: string[]; network?: string[] }>;
    read_only_write_faces?: Record<string, string[]>;
  };
  try {
    profile = JSON.parse(readFileSync(profileFile, "utf8")) as StandingGrantProfile;
    spec = JSON.parse(readFileSync(specFile, "utf8")) as typeof spec;
  } catch {
    return {
      ok: false, profile_id: "", within_grant: false, differences: [], outside_ceiling: [],
      excluded_commands: [], problem: "the spec of the round or the standing grant cannot be read",
    };
  }
  const readOnly: Record<string, string[]> = {};
  for (const [role, rules] of Object.entries(spec.read_only_write_faces ?? {})) {
    if (!Array.isArray(rules)) continue;
    readOnly[role] = rules.filter((entry): entry is string => typeof entry === "string");
  }
  const roles: Record<string, RoleFace> = {};
  for (const [role, face] of Object.entries(spec.roles ?? {})) {
    roles[role] = {
      read: [...(face.read ?? [])],
      write: [...(face.write ?? [])],
      commands: [...(face.commands ?? [])],
      network: [...(face.network ?? [])],
    };
  }
  if (Object.keys(roles).length === 0) {
    return {
      ok: false, profile_id: profile.profile_id ?? "", within_grant: false, differences: [],
      outside_ceiling: [], excluded_commands: [],
      problem: "the spec of the round names no role",
    };
  }
  return compareWithGrant(profile, roles, excluded, readOnly);
}
