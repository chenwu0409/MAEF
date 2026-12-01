/**
 * The project rules that the roles really receive.
 *
 * The asset of the baseline names the material that applies to a project:
 * the constitution of the project and the ledger of its tasks. A
 * reference alone is not a delivery: a role that has no tool may not
 * read the file, so the host reads the material itself, inside the
 * project scope that a human authorized, and hands the roles the
 * content with its source and its digest.
 *
 * The rules that this module holds:
 *
 * - **The material stays where it is.** The host reads it and delivers
 *   a view of it; the file in the project stays the one place where it
 *   is written down.
 * - **Only what applies.** A document is delivered as it is written. The
 *   ledger of the tasks is delivered as the card of the task of the
 *   run: the rest of the ledger belongs to other tasks and is not
 *   handed to a role.
 * - **The scope is the boundary.** A reference that leaves the project
 *   directory, a material that is not there and a task that the ledger
 *   of the project does not know are refusals. A path that is only
 *   forwarded is not a delivery.
 * - **The real target is the boundary, not the string.** The name of a
 *   file says nothing about where the file really is. A link of a file,
 *   a link of a directory, a link of an ancestor and a junction all end
 *   up at a target that is not the one the name suggests. The host
 *   therefore compares the **real** target of the material with the
 *   **real** root of the authorized project, and a material whose real
 *   target leaves that root is refused. The check is made before the
 *   file is read, and the bytes that are delivered come from the real
 *   target that was checked.
 *
 *   The policy in one sentence: **the real target of the material has to
 *   be inside the real root of the authorized project.** A link that
 *   stays inside the root is allowed (it is the same content of the same
 *   project); a link that leaves the root is refused, whatever kind of
 *   link it is. A target on another volume cannot be inside the root and
 *   is refused with the same reason.
 *
 *   A project that is reached through an alias is judged by its real
 *   root: the material of that project is inside the root and is
 *   delivered, and the material of another project is outside the root
 *   and is refused. An alias never widens the scope and never makes the
 *   host mistake one project for another.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { WorkLoopError } from "./errors.js";
import type { BaselineProjectRule } from "./baseline.js";

/** The largest text that is delivered as one document. */
export const MAX_PROJECT_RULE_CONTENT = 20_000;

/**
 * The material of one project rule, as the roles receive it.
 *
 * The view carries the source of the material and the digest of what was
 * delivered, so that a role may say where a rule came from and a reader
 * may check that the delivery did not change.
 */
export interface ProjectRuleView {
  /** The id of the rule of the asset. */
  readonly id: string;
  /** The reference of the asset. */
  readonly reference: string;
  /** The note of the asset. */
  readonly note: string;
  /** The kind of the material. */
  readonly kind: BaselineProjectRule["kind"];
  /** The path of the material, relative to the root of the project. */
  readonly source: string;
  /** The digest of the delivered content. */
  readonly sha256: string;
  /** What part of the material was delivered. */
  readonly scope: "document" | "task_card";
  /** The delivered content. */
  readonly content: string;
}

/** What the host needs to read the material of a project. */
export interface ProjectRuleOptions {
  /** The directory of the project that a human authorized. */
  readonly projectDir: string;
  /** The reference of the task of the run. */
  readonly taskRef: string;
}

/**
 * Read the material of the project rules of the asset.
 *
 * Every rule of the asset is read; a rule whose material is not
 * available refuses the whole read: a role that received the rules of
 * the team but not the rules of the project received half of what it
 * needs.
 */
export function readProjectRuleViews(
  rules: readonly BaselineProjectRule[],
  options: ProjectRuleOptions,
): ProjectRuleView[] {
  const projectDir = resolve(options.projectDir);
  if (!existsSync(projectDir) || !statSync(projectDir).isDirectory()) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the project directory ${projectDir} does not exist and the project rules may not be read`,
      { projectDir },
    );
  }
  // The real root of the authorized project: the directory that the path
  // of the project really points at. A project that is reached through an
  // alias is judged by that root, so that an alias of a project is not
  // mistaken for another project and another project is not mistaken for
  // an alias of this one.
  let realRoot: string;
  try {
    realRoot = realpathSync(projectDir);
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the real root of the project directory ${projectDir} cannot be resolved: ${String((error as Error | undefined)?.message ?? error)}`,
      { projectDir },
    );
  }
  return rules.map((rule) => readOne(rule, projectDir, realRoot, options.taskRef));
}

/** Read one rule of the asset. */
function readOne(
  rule: BaselineProjectRule,
  projectDir: string,
  realRoot: string,
  taskRef: string,
): ProjectRuleView {
  const reference = rule.reference.trim();
  if (reference === "") {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the project rule ${rule.id} names no material`,
      { id: rule.id },
    );
  }
  if (isAbsolute(reference)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the project rule ${rule.id} names the absolute path ${reference}; the material has to be inside the project`,
      { id: rule.id, reference },
    );
  }
  const path = resolve(projectDir, reference);
  const inside = relative(projectDir, path);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the project rule ${rule.id} names ${reference}, which is outside the authorized project ${projectDir}`,
      { id: rule.id, reference, projectDir },
    );
  }
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the material ${reference} of the project rule ${rule.id} is not there in the authorized project ${projectDir}`,
      { id: rule.id, reference, projectDir },
    );
  }
  // The name of the material is not the place of the material. The real
  // target is resolved before the file is read: a link of the file, a
  // link of a directory, a link of an ancestor and a junction all end up
  // here, and a target that leaves the real root of the project is
  // refused before a single byte is read.
  let realTarget: string;
  try {
    realTarget = realpathSync(path);
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the real target of the material ${reference} of the project rule ${rule.id} cannot be resolved: ${String((error as Error | undefined)?.message ?? error)}`,
      { id: rule.id, reference },
    );
  }
  const insideReal = relative(realRoot, realTarget);
  if (insideReal === "" || insideReal.startsWith("..") || isAbsolute(insideReal)) {
    // A target on another volume cannot be inside the root: the same
    // refusal covers it.
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the real target ${realTarget} of the material ${reference} of the project rule ${rule.id} is outside the authorized project ${realRoot}`,
      { id: rule.id, reference, realRoot, realTarget },
    );
  }
  if (!statSync(realTarget).isFile()) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the real target ${realTarget} of the material ${reference} of the project rule ${rule.id} is not a file`,
      { id: rule.id, reference, realTarget },
    );
  }
  let bytes: Buffer;
  try {
    // The bytes come from the target that was checked, not from the name
    // that was written down.
    bytes = readFileSync(realTarget);
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the material ${reference} of the project rule ${rule.id} cannot be read: ${String((error as Error | undefined)?.message ?? error)}`,
      { id: rule.id, reference },
    );
  }
  if (rule.kind === "task_ledger") {
    return taskCardView(rule, reference, bytes, taskRef);
  }
  const content = bytes.toString("utf8");
  if (content.length > MAX_PROJECT_RULE_CONTENT) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the material ${reference} of the project rule ${rule.id} holds ${content.length} characters and may not be delivered whole`,
      { id: rule.id, reference, length: content.length },
    );
  }
  return {
    id: rule.id,
    reference: rule.reference,
    note: rule.note,
    kind: rule.kind,
    source: reference.split(sep).join("/"),
    sha256: digest(content),
    scope: "document",
    content,
  };
}

/**
 * The card of the task of the run, out of the ledger of the project.
 *
 * The ledger holds the tasks of the whole project. A role of this run
 * gets the card of this task and not the other cards: the ledger of the
 * project is not a part of the task of the run.
 */
function taskCardView(
  rule: BaselineProjectRule,
  reference: string,
  bytes: Buffer,
  taskRef: string,
): ProjectRuleView {
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the ledger ${reference} of the project rule ${rule.id} is not JSON: ${String((error as Error | undefined)?.message ?? error)}`,
      { id: rule.id, reference },
    );
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the ledger ${reference} of the project rule ${rule.id} is not an object`,
      { id: rule.id, reference },
    );
  }
  const tasks = (raw as Record<string, unknown>)["tasks"];
  if (!Array.isArray(tasks)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the ledger ${reference} of the project rule ${rule.id} holds no tasks`,
      { id: rule.id, reference },
    );
  }
  const card = tasks.find(
    (entry) =>
      entry !== null &&
      typeof entry === "object" &&
      String((entry as Record<string, unknown>)["id"]) === taskRef,
  );
  if (card === undefined) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the ledger ${reference} of the project holds no task ${taskRef}; the run may not be started with the rules of another project`,
      { id: rule.id, reference, taskRef },
    );
  }
  const cardRecord = card as Record<string, unknown>;
  // The ledger may say which acceptance entries of the card this run
  // delivers (the column `round_acceptance_ac_ids`). The runtime contract
  // is built from the card that the roles receive, so the entries of the
  // run are the narrowed ones here: a role may not be asked to satisfy an
  // entry that this run does not deliver, and it may not report one either.
  const cardAcIds = textsOf(cardRecord["ac_ids"]);
  const subset = Array.isArray(cardRecord["round_acceptance_ac_ids"])
    ? textsOf(cardRecord["round_acceptance_ac_ids"])
    : [];
  const unknown = subset.filter((entry) => !cardAcIds.includes(entry));
  if (unknown.length > 0) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the card ${taskRef} of the ledger ${reference} names the acceptance entries ${unknown.join("、")} of this run, and the card does not hold them`,
      { id: rule.id, reference, taskRef },
    );
  }
  const runAcIds = subset.length > 0 ? [...new Set(subset)] : cardAcIds;
  const content = JSON.stringify(projectionOf(cardRecord, runAcIds), null, 2);
  if (content.length > MAX_PROJECT_RULE_CONTENT) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the card of the task ${taskRef} holds ${content.length} characters and may not be delivered whole`,
      { id: rule.id, reference, taskRef },
    );
  }
  return {
    id: rule.id,
    reference: rule.reference,
    note: rule.note,
    kind: rule.kind,
    source: reference.split(sep).join("/"),
    sha256: digest(content),
    scope: "task_card",
    content,
  };
}

/**
 * The part of a card that the run of that task needs.
 *
 * The card of a task of this project carries notes, checklists and plans
 * that belong to the work of the project and not to this run. What the
 * roles need is the identity of the task, its state and the
 * acceptance criteria it has to meet. When the ledger narrows the
 * acceptance entries of the card to the ones of this run, the narrowed
 * entries are the ones that are delivered.
 */
function projectionOf(card: Record<string, unknown>, acIds?: readonly string[]): Record<string, unknown> {
  const fields = [
    "id",
    "title",
    "phase",
    "status",
    "verification",
    "ac_ids",
    "depends_on",
    "owner",
    "implementation",
    "tests",
    "evidence",
  ];
  const projection: Record<string, unknown> = {};
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(card, field)) continue;
    // The acceptance entries of the run replace the ones of the card when
    // the ledger narrows them; every other field of the card is delivered
    // as it is written.
    if (field === "ac_ids" && acIds !== undefined) {
      projection[field] = [...acIds];
      continue;
    }
    projection[field] = card[field];
  }
  return projection;
}

/** The digest of the delivered content. */
function digest(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/** The texts of a field of a card. */
function textsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
}
