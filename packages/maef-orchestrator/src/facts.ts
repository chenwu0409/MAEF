/**
 * The facts of a project and the way they are delivered to the roles.
 *
 * A project keeps its decisions, its background and its guides in files,
 * and it writes down in one manifest which file is the authority of which
 * fact. The manifest is `docs/facts.json`: it is read by the host, it is
 * checked, and what it declares is handed to every role of a run with the
 * content of the source itself.
 *
 * The rules of this module:
 *
 * - **The check fails closed.** A manifest that is missing, that cannot be
 *   parsed, that names a source that is not there or that breaks one of
 *   the rules below is a refusal, never a silent skip. A role that got
 *   half of the facts of a project got half of what it needs.
 * - **One fact, one authority.** Two facts may not name the same source,
 *   and two facts of the same class may not both be `current`: the class
 *   that has two current facts has no current fact.
 * - **The status and the version are visible.** A fact that is a draft or
 *   that was superseded is delivered as well, and its note says so in
 *   words. A fact that is not current does not become current by being
 *   delivered, and the host keeps the two apart.
 * - **The manifest does not register what is already a rule.** The ledger
 *   of the tasks and the constitution of the project are delivered by the
 *   project rules of the run; a manifest that registers them again would
 *   make two authorities out of one file.
 * - **The material stays inside the project.** The real target of a source
 *   has to be inside the real root of the authorized project, exactly as
 *   the material of a project rule has to be.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { WorkLoopError } from "./errors.js";
import type { ProjectRuleView } from "./project-rules.js";

/** The path of the manifest of the facts, relative to the root of the project. */
export const FACT_MANIFEST_PATH = "docs/facts.json";

/** The classes a fact may have. */
export const FACT_CLASSES = ["decision", "requirement", "background", "change_note", "guide"] as const;
export type FactClass = (typeof FACT_CLASSES)[number];

/** The states a fact may have. */
export const FACT_STATUSES = ["current", "draft", "superseded"] as const;
export type FactStatus = (typeof FACT_STATUSES)[number];

/** The largest text that is delivered as one fact. */
export const MAX_FACT_SOURCE_CONTENT = 20_000;

/**
 * The files that a manifest may not register again.
 *
 * The ledger of the tasks and the constitution of the project are already
 * delivered to every role as the project rules of the run. A manifest that
 * registers them would give the project two authorities for one file.
 */
export const RESERVED_FACT_SOURCES: readonly string[] = [
  ".sop/tasks.json",
  ".sop/docs/constitution.md",
];

/** One fact of the manifest. */
export interface FactEntry {
  /** The id of the fact; it is unique in the manifest. */
  readonly id: string;
  /** The class of the fact. */
  readonly class: FactClass;
  /** The state of the fact. */
  readonly status: FactStatus;
  /** The version of the source of the fact; it is never empty. */
  readonly version: string;
  readonly sha256?: string;
  /** The path of the source of the fact, relative to the root of the project. */
  readonly source: string;
  /** The note of the fact. */
  readonly note: string;
}

/**
 * The facts of a project, read and checked.
 *
 * The assembly carries the digest of the manifest, the views of every fact
 * and the subset of the facts that are current. The two are kept apart on
 * purpose: a fact that is a draft is delivered and is not current.
 */
export interface FactAssembly {
  /** The path of the manifest, relative to the root of the project. */
  readonly manifestPath: string;
  readonly catalogue: ProjectRuleView;
  /** The digest of the bytes of the manifest. */
  readonly manifestSha256: string;
  /** The view of every fact of the manifest, in the order of the manifest. */
  readonly views: readonly ProjectRuleView[];
  /** The views of the facts whose status is `current`. */
  readonly current: readonly ProjectRuleView[];
  /** The entries of the manifest, in the order of the manifest. */
  readonly entries: readonly FactEntry[];
}

/**
 * Read the facts of a project and check them.
 *
 * The read fails closed: every rule that is broken is a refusal with the
 * reason, and the refusal happens before a single fact is delivered.
 */
export function readFactViews(projectDir: string): FactAssembly {
  const root = resolve(projectDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the project directory ${root} does not exist and the facts of the project may not be read`,
      { projectDir: root },
    );
  }
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the real root of the project directory ${root} cannot be resolved: ${String(
        (error as Error | undefined)?.message ?? error,
      )}`,
      { projectDir: root },
    );
  }
  const manifestPath = joinInside(root, FACT_MANIFEST_PATH);
  if (!existsSync(manifestPath) || !statSync(manifestPath).isFile()) {
    // A project without a manifest is a project whose facts nobody knows:
    // the host refuses to start rather than to guess that there are none.
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the manifest of the facts ${FACT_MANIFEST_PATH} is not there in the authorized project ${root}; the run may not be started without it`,
      { projectDir: root, manifest: FACT_MANIFEST_PATH },
    );
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(manifestPath);
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the manifest of the facts ${FACT_MANIFEST_PATH} cannot be read: ${String(
        (error as Error | undefined)?.message ?? error,
      )}`,
      { projectDir: root, manifest: FACT_MANIFEST_PATH },
    );
  }
  const manifestSha256 = digestOf(bytes.toString("utf8"));
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the manifest of the facts ${FACT_MANIFEST_PATH} is not JSON: ${String(
        (error as Error | undefined)?.message ?? error,
      )}`,
      { projectDir: root, manifest: FACT_MANIFEST_PATH },
    );
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the manifest of the facts ${FACT_MANIFEST_PATH} is not an object`,
      { projectDir: root, manifest: FACT_MANIFEST_PATH },
    );
  }
  const record = raw as Record<string, unknown>;
  const facts = record["facts"];
  if (!Array.isArray(facts)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the manifest of the facts ${FACT_MANIFEST_PATH} holds no list of facts`,
      { projectDir: root, manifest: FACT_MANIFEST_PATH },
    );
  }
  const entries = facts.map((entry, index) => readEntry(entry, index));
  checkEntries(entries);
  const views = entries.map((entry) => viewOf(entry, root, realRoot));
  return {
    manifestPath: FACT_MANIFEST_PATH,
    catalogue: { id: "_maef_knowledge_catalogue", reference: FACT_MANIFEST_PATH, source: FACT_MANIFEST_PATH,
      kind: "document", scope: "document", sha256: manifestSha256, content: bytes.toString("utf8"),
      note: "知识状态目录；draft/superseded条目不是当前依据。版本或状态变化以本目录为准。" },
    manifestSha256,
    views,
    current: views.filter((view, index) => entries[index]?.status === "current"),
    entries,
  };
}

/** Read one entry of the manifest and refuse the ones that are not facts. */
function readEntry(entry: unknown, index: number): FactEntry {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the fact ${index} of the manifest ${FACT_MANIFEST_PATH} is not an object`,
      { index },
    );
  }
  const record = entry as Record<string, unknown>;
  const sha256 = record["sha256"];
  if (sha256 !== undefined && (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256))) throw new WorkLoopError("POLICY_VIOLATION", "invalid knowledge digest");
  const id = textOf(record["id"]);
  if (id === "" || id === "_maef_knowledge_catalogue") {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the fact ${index} of the manifest ${FACT_MANIFEST_PATH} names no usable id`,
      { index },
    );
  }
  const factClass = textOf(record["class"]);
  if (!FACT_CLASSES.includes(factClass as FactClass)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the fact ${id} of the manifest ${FACT_MANIFEST_PATH} has the class ${factClass}, which is not one of the classes of the manifest`,
      { id, class: factClass },
    );
  }
  const status = textOf(record["status"]);
  if (!FACT_STATUSES.includes(status as FactStatus)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the fact ${id} of the manifest ${FACT_MANIFEST_PATH} has the status ${status}, which is not one of the states of the manifest`,
      { id, status },
    );
  }
  const version = textOf(record["version"]);
  if (version === "") {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the fact ${id} of the manifest ${FACT_MANIFEST_PATH} names no version`,
      { id },
    );
  }
  const source = textOf(record["source"]);
  if (source === "") {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the fact ${id} of the manifest ${FACT_MANIFEST_PATH} names no source`,
      { id },
    );
  }
  const note = typeof record["note"] === "string" ? (record["note"] as string) : "";
  return {
    id,
    class: factClass as FactClass,
    status: status as FactStatus,
    version,
    ...(typeof sha256 === "string" ? { sha256 } : {}),
    source,
    note,
  };
}

/**
 * The rules that hold for the whole manifest.
 *
 * They are checked before a single source is read: a manifest that breaks
 * one of them is refused as a whole.
 */
function checkEntries(entries: readonly FactEntry[]): void {
  const ids = new Set<string>();
  const sources = new Set<string>();
  const currentOfClass = new Map<string, string>();
  for (const entry of entries) {
    if (ids.has(entry.id)) {
      throw new WorkLoopError(
        "POLICY_VIOLATION",
        `the fact ${entry.id} is registered twice in the manifest ${FACT_MANIFEST_PATH}; every fact has one id`,
        { id: entry.id },
      );
    }
    ids.add(entry.id);
    if (sources.has(entry.source)) {
      throw new WorkLoopError(
        "POLICY_VIOLATION",
        `the source ${entry.source} is registered by two facts of the manifest ${FACT_MANIFEST_PATH}; every fact has one authority`,
        { id: entry.id, source: entry.source },
      );
    }
    sources.add(entry.source);
    if (entry.status === "current") {
      const other = currentOfClass.get(entry.class);
      if (other !== undefined) {
        throw new WorkLoopError(
          "POLICY_VIOLATION",
          `the facts ${other} and ${entry.id} are both current in the class ${entry.class} of the manifest ${FACT_MANIFEST_PATH}; a class has one current fact`,
          { class: entry.class, first: other, second: entry.id },
        );
      }
      currentOfClass.set(entry.class, entry.id);
    }
    const normalized = entry.source.split(sep).join("/");
    if (RESERVED_FACT_SOURCES.includes(normalized)) {
      throw new WorkLoopError(
        "POLICY_VIOLATION",
        `the fact ${entry.id} registers the source ${normalized}, which the project rules of the run already deliver; a fact may not register it again`,
        { id: entry.id, source: normalized },
      );
    }
  }
}

/**
 * The view of one fact, as the roles receive it.
 *
 * The view carries the content of the source itself: a role that has no
 * tool may not read the file, so a reference alone is not a delivery. The
 * note of the view says the class, the status and the version of the fact
 * in words, so that a draft and a superseded decision are visible and do
 * not become silently current.
 */
function viewOf(entry: FactEntry, root: string, realRoot: string): ProjectRuleView {
  const reference = `${FACT_MANIFEST_PATH}#${entry.id}`;
  const content = readSource(entry, root, realRoot);
  if (entry.sha256 !== undefined && digestOf(content) !== entry.sha256) throw new WorkLoopError("POLICY_VIOLATION", "knowledge source digest does not match its declared version", { id: entry.id });
  return {
    id: entry.id,
    reference,
    note: `class=${entry.class}; status=${entry.status}; version=${entry.version}; ${entry.note}`,
    kind: "document",
    source: entry.source.split(sep).join("/"),
    sha256: digestOf(content),
    scope: "document",
    content,
  };
}

/** Read the source of one fact, inside the authorized project. */
function readSource(entry: FactEntry, root: string, realRoot: string): string {
  if (isAbsolute(entry.source)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the fact ${entry.id} names the absolute path ${entry.source}; the source of a fact has to be inside the project`,
      { id: entry.id, source: entry.source },
    );
  }
  const path = joinInside(root, entry.source);
  const inside = relative(root, path);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the fact ${entry.id} names ${entry.source}, which is outside the authorized project ${root}`,
      { id: entry.id, source: entry.source, projectDir: root },
    );
  }
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the source ${entry.source} of the fact ${entry.id} is not a file in the authorized project ${root}`,
      { id: entry.id, source: entry.source, projectDir: root },
    );
  }
  let realTarget: string;
  try {
    realTarget = realpathSync(path);
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the real target of the source ${entry.source} of the fact ${entry.id} cannot be resolved: ${String(
        (error as Error | undefined)?.message ?? error,
      )}`,
      { id: entry.id, source: entry.source },
    );
  }
  const insideReal = relative(realRoot, realTarget);
  if (insideReal === "" || insideReal.startsWith("..") || isAbsolute(insideReal)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the real target ${realTarget} of the source ${entry.source} of the fact ${entry.id} is outside the authorized project ${realRoot}`,
      { id: entry.id, source: entry.source, realRoot, realTarget },
    );
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(realTarget);
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the source ${entry.source} of the fact ${entry.id} cannot be read: ${String(
        (error as Error | undefined)?.message ?? error,
      )}`,
      { id: entry.id, source: entry.source },
    );
  }
  const content = bytes.toString("utf8");
  if (content.length > MAX_FACT_SOURCE_CONTENT) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the source ${entry.source} of the fact ${entry.id} holds ${content.length} characters and may not be delivered whole`,
      { id: entry.id, source: entry.source, length: content.length },
    );
  }
  return content;
}

/** Join a path inside the root of the project. */
function joinInside(root: string, reference: string): string {
  return resolve(root, ...reference.split(/[\\/]+/));
}

/** A text of a field of the manifest. */
function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The digest of a text. */
function digestOf(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function selectCurrentFactViews(facts: FactAssembly, refs?: readonly string[]): readonly ProjectRuleView[] {
  if (refs === undefined) return facts.current;
  const ids = new Set(refs);
  if (ids.size !== refs.length || refs.length > 64) throw new WorkLoopError("POLICY_VIOLATION", "duplicate or excessive knowledge references");
  for (const id of ids) {
    const entry = facts.entries.find(e => e.id === id);
    if (!entry || entry.status !== "current") throw new WorkLoopError("POLICY_VIOLATION", "selected knowledge is unknown, draft or superseded", { id });
  }
  return facts.current.filter(view => ids.has(view.id));
}
