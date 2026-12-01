/**
 * The one editable authority of the coding team baseline.
 *
 * The normative text of the three product roles lives in **one** file:
 * `policies/coding-team.json`. This module is the only way to read it.
 *
 * The rules that the module holds:
 *
 * - **One source.** The code does not keep a second copy of the rules of
 *   a role. A role view is built from the asset, never from a constant
 *   in the code.
 * - **A run binds one version and one digest.** The digest is the
 *   SHA-256 of the bytes of the asset file: one method, one meaning.
 *   The version of the normative content is separate from the version
 *   of the structure of the asset.
 * - **An approved content has an anchor.** The asset carries the version
 *   and the digest of the content that was approved, and the approval
 *   record of that content is a file of its own
 *   (`policies/coding-team.approval.json`). The loader checks the asset
 *   against that anchor before it uses it: an unknown version, a content
 *   that changed under the same version and a metadata that does not
 *   match the approval are all refusals. The loader never computes the
 *   digest of what it read and calls that digest an approval.
 * - **The metadata of the approval is not a second approval.** The date
 *   of the approval and the words of the approval are written twice: in
 *   the asset and in the anchor. The loader compares them field by field
 *   and refuses an asset whose copy differs from the anchor. The anchor
 *   is the record; the copy in the asset may not tell another story. The
 *   loader never writes an approval and never repairs a copy.
 * - **A contract has to fit the role that has to obey it.** The
 *   Orchestrator answers with an intent and the Builder and the Guardian
 *   answer with a report; the host parses them with the contracts of the
 *   root and with no other one. A reference that names a contract of the
 *   wrong kind is refused, and not only a reference that names nothing.
 * - **No fallback.** An asset that is missing, that is not JSON, that
 *   does not hold the structure, that does not hold the eight common
 *   rules, that does not hold the three roles, that names a contract
 *   that does not exist or that does not fit its role, and an asset that
 *   is not the approved content, are refusals. There is no built-in copy
 *   of the rules to fall back to: there never was one in this module.
 * - **The rules of a project are delivered, not only referred to.** The
 *   host reads the applicable project rules inside the authorized
 *   project scope and hands the roles the content with its source; the
 *   reference of the asset says which material applies.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WorkLoopError } from "./errors.js";
import { resolveSchemaDir, SchemaRegistry, validateAgainstSchema, type JsonSchema } from "./schema.js";
import { INTENT_SCHEMA_NAME, REPORT_SCHEMA_NAME } from "./contracts.js";
import { WORK_LOOP_ROLES, type WorkLoopRole } from "./types.js";

/** The file of the normative asset, below the `policies` directory. */
export const BASELINE_ASSET_FILE = "coding-team.json";

/** The directory of the normative asset, below the root of the repository. */
export const BASELINE_ASSET_DIR = "policies";

/**
 * The file of the approval anchor, below the `policies` directory.
 *
 * The anchor is the record of the approval: it names the content version
 * and the content digest that a human approved. It carries no normative
 * text, so the asset stays the one place where the rules are written
 * down.
 */
export const BASELINE_APPROVAL_FILE = "coding-team.approval.json";

/** The version of the structure of the asset that this package reads. */
export const BASELINE_SCHEMA_VERSION = "0.2.0";

/** The ids of the common rules that the asset has to carry. */
export const BASELINE_RULE_IDS: readonly string[] = Object.freeze([
  "BASE-01",
  "BASE-02",
  "BASE-03",
  "BASE-04",
  "BASE-05",
  "BASE-06",
  "BASE-07",
  "BASE-08",
]);

/**
 * The kinds of project rule that the asset may declare.
 *
 * "document" is a text of the project that is delivered as it is written.
 * "task_ledger" is the ledger of the tasks of the project; only the card
 * of the task of the run is delivered, never the whole ledger.
 */
export const BASELINE_PROJECT_RULE_KINDS = ["document", "task_ledger"] as const;
export type BaselineProjectRuleKind = (typeof BASELINE_PROJECT_RULE_KINDS)[number];

/** One common rule of the team. */
export interface BaselineRule {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

/** The fixed text of one role. */
export interface BaselineRole {
  readonly title: string;
  readonly duty: string;
  readonly mustDo: readonly string[];
  readonly forbidden: readonly string[];
  readonly minimumDelivery: string;
}

/** A project rule that the baseline refers to. */
export interface BaselineProjectRule {
  readonly id: string;
  readonly reference: string;
  readonly note: string;
  /** The kind of material that the reference names. */
  readonly kind: BaselineProjectRuleKind;
}

/** Where the approved text came from. */
export interface BaselineSource {
  readonly document: string;
  readonly sha256: string;
  readonly approvedOn: string;
  readonly approval: string;
}

/**
 * The version and the digest of the content that is in force.
 *
 * The block is metadata, not text: it says which approved content the
 * asset claims to carry. The loader compares it with the anchor of the
 * approval and with the content that was really read.
 */
export interface BaselineEffective {
  /** The version of the content that was approved. */
  readonly approvedVersion: string;
  /** The digest of the normative content that was approved. */
  readonly contentSha256: string;
  /** The file of the anchor of the approval. */
  readonly anchor: string;
}

/**
 * The anchor of the approval.
 *
 * The anchor is a file of its own: it is written when a human approves a
 * version of the content and it is not written by the loader. A change of
 * the normative content therefore needs a change of the anchor, and the
 * change of the anchor is a visible change of a file of the repository.
 */
export interface BaselineApproval {
  /** The file that the anchor was read from. */
  readonly path: string;
  /** The digest of the bytes of the anchor. */
  readonly sha256: string;
  readonly baselineId: string;
  /** The version of the content that was approved. */
  readonly approvedVersion: string;
  /** The digest of the normative content that was approved. */
  readonly approvedContentSha256: string;
  /** The document that carried the approved text. */
  readonly approvalDocument: string;
  /** The digest of that document. */
  readonly approvalDocumentSha256: string;
  readonly approvedOn: string;
  readonly approval: string;
}

/** The normative asset, read and checked. */
export interface CodingTeamBaseline {
  /** The file that the asset was read from. */
  readonly path: string;
  /** The digest of the bytes of the file: the digest of this version. */
  readonly sha256: string;
  /** The digest of the normative content, without the metadata. */
  readonly contentSha256: string;
  /** The id of the normative asset. */
  readonly baselineId: string;
  /** The version of the normative content. */
  readonly version: string;
  /** The version of the structure of the asset. */
  readonly schemaVersion: string;
  readonly title: string;
  readonly description: string;
  readonly source: BaselineSource;
  /** The version and the digest of the content that is in force. */
  readonly effective: BaselineEffective;
  /** The anchor of the approval that the asset was checked against. */
  readonly approval: BaselineApproval;
  /** The common bottom line of the team. */
  readonly commonRules: readonly BaselineRule[];
  /** The fixed text of the three roles. */
  readonly roles: Readonly<Record<WorkLoopRole, BaselineRole>>;
  /** The project rules that are referred to. */
  readonly projectRules: readonly BaselineProjectRule[];
  /** The authoritative contract of the answer of every role. */
  readonly outputSchemas: Readonly<Record<WorkLoopRole, string>>;
}

/** The instance of one role: the common rules and the text of that role. */
export interface RoleBaselineView {
  readonly role: WorkLoopRole;
  readonly baselineId: string;
  readonly baselineVersion: string;
  readonly baselineSha256: string;
  readonly commonRules: readonly BaselineRule[];
  readonly title: string;
  readonly duty: string;
  readonly mustDo: readonly string[];
  readonly forbidden: readonly string[];
  readonly minimumDelivery: string;
  readonly projectRules: readonly BaselineProjectRule[];
  /** The name of the schema of the root that is authoritative. */
  readonly outputSchema: string;
}

/**
 * The file of the normative asset.
 *
 * The asset is found the same way the schemas of the root are found: an
 * explicit directory, then the environment, then the directories above
 * the module. The working directory of the host is never the reason
 * that the asset is found or not found.
 */
export function resolveBaselinePath(policyDir?: string): string {
  if (policyDir && policyDir.trim() !== "") {
    return join(policyDir.trim(), BASELINE_ASSET_FILE);
  }
  const fromEnvironment = process.env["MAEF_POLICY_DIR"];
  if (fromEnvironment && fromEnvironment.trim() !== "") {
    return join(fromEnvironment.trim(), BASELINE_ASSET_FILE);
  }
  let current = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = join(current, BASELINE_ASSET_DIR, BASELINE_ASSET_FILE);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new WorkLoopError(
    "SCHEMA_ERROR",
    "the coding team baseline asset could not be found; set MAEF_POLICY_DIR",
    {},
  );
}

/**
 * Read the anchor of the approval.
 *
 * The anchor is a file of its own. A missing anchor, an anchor that is
 * not JSON and an anchor that does not carry the fields of an approval
 * are refusals: there is no anchor that the host may make up.
 */
export function loadBaselineApproval(path: string): BaselineApproval {
  if (!existsSync(path)) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the approval anchor of the coding team baseline ${path} does not exist`,
      { path },
    );
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the approval anchor of the coding team baseline ${path} cannot be read: ${String((error as Error | undefined)?.message ?? error)}`,
      { path },
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the approval anchor of the coding team baseline ${path} is not JSON: ${String((error as Error | undefined)?.message ?? error)}`,
      { path },
    );
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the approval anchor of the coding team baseline ${path} is not an object`,
      { path },
    );
  }
  const record = raw as Record<string, unknown>;
  const problems: string[] = [];
  const text = (name: string): string => {
    const value = record[name];
    if (typeof value !== "string" || value.trim() === "") {
      problems.push(`the anchor names no ${name}`);
      return "";
    }
    return value;
  };
  const baselineId = text("baseline_id");
  const approvedVersion = text("approved_version");
  const approvedContentSha256 = text("approved_content_sha256");
  const approvalDocument = text("approval_document");
  const approvalDocumentSha256 = text("approval_document_sha256");
  const approvedOn = text("approved_on");
  const approval = text("approval");
  if (!/^[0-9a-f]{64}$/.test(approvedContentSha256)) {
    problems.push("the anchor carries no digest of the approved content");
  }
  if (!/^[0-9a-f]{64}$/.test(approvalDocumentSha256)) {
    problems.push("the anchor carries no digest of the approved document");
  }
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(approvedVersion)) {
    problems.push(`the approved version ${approvedVersion} is not a version`);
  }
  if (problems.length > 0) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the approval anchor of the coding team baseline ${path} is not usable: ${problems.join("; ")}`,
      { path, problems },
    );
  }
  return {
    path,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    baselineId,
    approvedVersion,
    approvedContentSha256,
    approvalDocument,
    approvalDocumentSha256,
    approvedOn,
    approval,
  };
}

/**
 * Read and check the normative asset.
 *
 * The asset is checked before it is used: a missing file, a file that is
 * not JSON, a structure that does not hold, an unknown version, a role
 * that is missing, a contract reference that names a schema that does not
 * exist, a contract reference that does not fit its role and a content
 * that is not the content that was approved are all refusals with a
 * message that says what is wrong.
 */
export function loadCodingTeamBaseline(
  options: { readonly policyDir?: string; readonly schemaDir?: string } = {},
): CodingTeamBaseline {
  const path = resolveBaselinePath(options.policyDir);
  if (!existsSync(path)) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the coding team baseline asset ${path} does not exist`,
      { path },
    );
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the coding team baseline asset ${path} cannot be read: ${String((error as Error | undefined)?.message ?? error)}`,
      { path },
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the coding team baseline asset ${path} is not JSON: ${String((error as Error | undefined)?.message ?? error)}`,
      { path },
    );
  }
  // The anchor is read before the asset is judged: an asset without an
  // anchor is an asset without an approval.
  const approval = loadBaselineApproval(join(dirname(path), BASELINE_APPROVAL_FILE));
  const problems = baselineProblems(raw, options.schemaDir, { approval });
  if (problems.length > 0) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the coding team baseline asset ${path} is not usable: ${problems.join("; ")}`,
      { path, problems },
    );
  }
  const record = raw as Record<string, unknown>;
  const source = record["source"] as Record<string, unknown>;
  const effective = record["effective"] as Record<string, unknown>;
  const roles = record["roles"] as Record<string, Record<string, unknown>>;
  const contracts = record["output_contracts"] as Record<string, string>;
  const rules = record["common_rules"] as Record<string, unknown>[];
  const projectRules = record["project_rules"] as Record<string, unknown>[];
  return {
    path,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    contentSha256: normativeContentDigest(raw),
    baselineId: String(record["baseline_id"]),
    version: String(record["baseline_version"]),
    schemaVersion: String(record["schema_version"]),
    title: String(record["title"]),
    description: String(record["description"]),
    source: {
      document: String(source["document"]),
      sha256: String(source["sha256"]),
      approvedOn: String(source["approved_on"]),
      approval: String(source["approval"]),
    },
    effective: {
      approvedVersion: String(effective["approved_version"]),
      contentSha256: String(effective["content_sha256"]),
      anchor: String(effective["anchor"]),
    },
    approval,
    commonRules: rules.map((rule) => ({
      id: String(rule["id"]),
      title: String(rule["title"]),
      text: String(rule["text"]),
    })),
    roles: {
      orchestrator: roleOf(roles["orchestrator"]!),
      builder: roleOf(roles["builder"]!),
      guardian: roleOf(roles["guardian"]!),
    },
    projectRules: projectRules.map((rule) => ({
      id: String(rule["id"]),
      reference: String(rule["reference"]),
      note: String(rule["note"]),
      kind: String(rule["kind"]) as BaselineProjectRuleKind,
    })),
    outputSchemas: {
      orchestrator: contracts["orchestrator"]!,
      builder: contracts["builder"]!,
      guardian: contracts["guardian"]!,
    },
  };
}

/** The options of the check of the asset. */
export interface BaselineCheckOptions {
  /**
   * The anchor of the approval.
   *
   * Without an anchor the check judges the structure only; the loader
   * always hands the anchor in.
   */
  readonly approval?: BaselineApproval;
}

/**
 * Check the asset without loading it.
 *
 * The problems are the reasons why the asset may not be used. The list
 * is empty when the asset holds what a run needs: the structure of the
 * contract, the eight common rules, the three roles, a contract
 * reference that names a schema of the root that exists and that fits
 * the role, and the content that the anchor of the approval records.
 */
export function baselineProblems(
  raw: unknown,
  schemaDir?: string,
  options: BaselineCheckOptions = {},
): string[] {
  const problems: string[] = [];
  const registry = new SchemaRegistry(resolveSchemaDir(schemaDir));
  let schema: ReturnType<SchemaRegistry["load"]>;
  try {
    schema = registry.load("coding-team-baseline");
  } catch (error) {
    return [
      `the contract of the baseline asset cannot be read: ${String((error as Error | undefined)?.message ?? error)}`,
    ];
  }
  for (const violation of validateAgainstSchema(raw, schema, { registry, root: schema })) {
    problems.push(`${violation.path}: ${violation.message}`);
  }
  if (problems.length > 0) return problems;

  const record = raw as Record<string, unknown>;
  const rules = record["common_rules"] as Record<string, unknown>[];
  const ids = rules.map((rule) => String(rule["id"]));
  for (const id of BASELINE_RULE_IDS) {
    if (!ids.includes(id)) problems.push(`the asset carries no common rule ${id}`);
  }
  for (const id of ids) {
    if (!BASELINE_RULE_IDS.includes(id)) {
      problems.push(`the asset carries the common rule ${id}, which is not one of the eight`);
    }
  }
  if (new Set(ids).size !== ids.length) {
    problems.push("the asset carries a common rule twice");
  }

  const roles = record["roles"] as Record<string, unknown>;
  for (const role of WORK_LOOP_ROLES) {
    const entry = roles[role];
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push(`the asset carries no text of the role ${role}`);
    }
  }

  const projectRules = record["project_rules"] as Record<string, unknown>[];
  for (const rule of projectRules) {
    const kind = String(rule["kind"]);
    if (!BASELINE_PROJECT_RULE_KINDS.includes(kind as BaselineProjectRuleKind)) {
      problems.push(
        `the project rule ${String(rule["id"])} names the kind ${kind}, which is not one of ${BASELINE_PROJECT_RULE_KINDS.join(", ")}`,
      );
    }
  }

  const contracts = record["output_contracts"] as Record<string, unknown>;
  for (const role of WORK_LOOP_ROLES) {
    const name = contracts[role];
    if (typeof name !== "string" || name === "") {
      problems.push(`the asset names no contract of the answer of the ${role}`);
      continue;
    }
    let document: JsonSchema;
    try {
      document = registry.load(name);
    } catch (error) {
      problems.push(
        `the contract of the answer of the ${role} names the schema ${name}, which does not exist: ${String((error as Error | undefined)?.message ?? error)}`,
      );
      continue;
    }
    // The contract has to fit the role and the way the host parses it.
    const expected = role === "orchestrator" ? INTENT_SCHEMA_NAME : REPORT_SCHEMA_NAME;
    if (name !== expected) {
      problems.push(
        `the contract of the answer of the ${role} names the schema ${name} and not the ${expected} that the host parses for it`,
      );
      continue;
    }
    problems.push(...contractShapeProblems(document, role));
  }

  problems.push(...approvalProblems(record, options.approval));
  return problems;
}

/**
 * The problems of the content of the asset against the anchor.
 *
 * The check is the whole point of the anchor: the content that is read
 * has to be the content that a human approved. The loader never writes
 * the anchor and never computes an approval from what it read.
 */
function approvalProblems(record: Record<string, unknown>, approval?: BaselineApproval): string[] {
  const problems: string[] = [];
  const effective = record["effective"] as Record<string, unknown> | undefined;
  if (!effective) {
    return ["the asset names no effective version of its content"];
  }
  const declaredVersion = String(effective["approved_version"] ?? "");
  const declaredDigest = String(effective["content_sha256"] ?? "");
  const anchorName = String(effective["anchor"] ?? "");
  const contentVersion = String(record["baseline_version"] ?? "");
  const contentId = String(record["baseline_id"] ?? "");
  const source = record["source"] as Record<string, unknown> | undefined;
  const sourceDocument = String(source?.["document"] ?? "");
  const sourceDigest = String(source?.["sha256"] ?? "");
  const sourceApprovedOn = String(source?.["approved_on"] ?? "");
  const sourceApproval = String(source?.["approval"] ?? "");

  if (anchorName !== BASELINE_APPROVAL_FILE) {
    problems.push(
      `the asset names the anchor ${anchorName} and not the ${BASELINE_APPROVAL_FILE} of the repository`,
    );
  }
  if (declaredVersion !== contentVersion) {
    problems.push(
      `the asset approves the version ${declaredVersion} and carries the version ${contentVersion}`,
    );
  }
  if (!approval) return problems;

  if (contentId !== approval.baselineId) {
    problems.push(
      `the asset is the baseline ${contentId} and the approval approves the baseline ${approval.baselineId}`,
    );
  }
  if (contentVersion !== approval.approvedVersion) {
    problems.push(
      `the version ${contentVersion} of the asset is not the approved version ${approval.approvedVersion}`,
    );
  }
  if (declaredDigest !== approval.approvedContentSha256) {
    problems.push(
      `the asset claims the content ${declaredDigest} and the approval approves the content ${approval.approvedContentSha256}`,
    );
  }
  const read = normativeContentDigest(record);
  if (read !== approval.approvedContentSha256) {
    problems.push(
      `the content of the asset is ${read} and the approved content is ${approval.approvedContentSha256}`,
    );
  }
  if (sourceDocument !== approval.approvalDocument) {
    problems.push(
      `the asset names the source ${sourceDocument} and the approval names ${approval.approvalDocument}`,
    );
  }
  if (sourceDigest !== approval.approvalDocumentSha256) {
    problems.push(
      `the asset names the source digest ${sourceDigest} and the approval names ${approval.approvalDocumentSha256}`,
    );
  }
  // The date and the words of the approval are written twice. The anchor
  // is the record of the approval; the copy in the asset may not tell
  // another story.
  if (sourceApprovedOn !== approval.approvedOn) {
    problems.push(
      `the asset names the date of the approval ${sourceApprovedOn} and the anchor names ${approval.approvedOn}`,
    );
  }
  if (sourceApproval !== approval.approval) {
    problems.push(
      `the asset names the words of the approval ${JSON.stringify(sourceApproval)} and the anchor names ${JSON.stringify(approval.approval)}`,
    );
  }
  return problems;
}

/**
 * The problems of the shape of a contract of the root.
 *
 * The name of the contract is not enough: the host parses the answer of
 * a role with a certain shape, and a contract that does not have that
 * shape would not be the contract that the host checks.
 */
function contractShapeProblems(document: JsonSchema, role: WorkLoopRole): string[] {
  const problems: string[] = [];
  const required = Array.isArray(document["required"])
    ? (document["required"] as unknown[]).map((entry) => String(entry))
    : [];
  const properties =
    document["properties"] !== null && typeof document["properties"] === "object"
      ? (document["properties"] as Record<string, unknown>)
      : {};
  if (role === "orchestrator") {
    if (!required.includes("decision")) {
      problems.push(`the contract of the Orchestrator requires no decision`);
    }
    const decision = properties["decision"] as Record<string, unknown> | undefined;
    const choices = Array.isArray(decision?.["enum"]) ? (decision["enum"] as unknown[]).map(String) : [];
    for (const choice of ["dispatch", "pause", "summarize"]) {
      if (!choices.includes(choice)) {
        problems.push(`the contract of the Orchestrator knows no decision ${choice}`);
      }
    }
    return problems;
  }
  for (const field of ["role", "outcome", "summary"]) {
    if (!required.includes(field)) {
      problems.push(`the contract of the ${role} requires no ${field}`);
    }
  }
  // The lists of the artifacts and of the findings are part of the
  // contract that the host parses for a report: a contract without them
  // is a contract of another kind.
  for (const field of ["artifacts", "findings"]) {
    if (!Object.prototype.hasOwnProperty.call(properties, field)) {
      problems.push(`the contract of the ${role} knows no ${field}`);
    }
  }
  const roleProperty = properties["role"] as Record<string, unknown> | undefined;
  const roles = Array.isArray(roleProperty?.["enum"])
    ? (roleProperty["enum"] as unknown[]).map(String)
    : [];
  for (const choice of ["builder", "guardian"]) {
    if (!roles.includes(choice)) {
      problems.push(`the contract of the ${role} knows no role ${choice}`);
    }
  }
  return problems;
}

/**
 * The digest of the normative content of the asset.
 *
 * The digest is taken over the fields that carry the rules and over
 * nothing else: the metadata of the approval and the description of the
 * asset are not part of the content that a human approved. The order of
 * the keys does not matter and the formatting of the file does not
 * matter: only the content does.
 */
export function normativeContentDigest(raw: unknown): string {
  const record = (raw ?? {}) as Record<string, unknown>;
  const content = {
    baseline_id: record["baseline_id"],
    baseline_version: record["baseline_version"],
    common_rules: record["common_rules"],
    output_contracts: record["output_contracts"],
    project_rules: record["project_rules"],
    roles: record["roles"],
  };
  return createHash("sha256").update(canonicalJson(content)).digest("hex");
}

/**
 * The JSON of a value with its keys in one order.
 *
 * The same content always gives the same text, so that the digest of
 * the content is a digest of the content and not of the way it was
 * written down.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  if (typeof value === "number" && !Number.isFinite(value)) return "null";
  return JSON.stringify(value) ?? "null";
}

/**
 * The instance of one role.
 *
 * The view is built from the asset: the common rules of the team, the
 * text of that role and the reference of the contract of its answer. The
 * host sends the view; it never writes a rule of its own.
 */
export function roleBaselineView(
  baseline: CodingTeamBaseline,
  role: WorkLoopRole,
): RoleBaselineView {
  const text = baseline.roles[role];
  if (!text) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the baseline asset carries no text of the role ${role}`,
      { role, path: baseline.path },
    );
  }
  return {
    role,
    baselineId: baseline.baselineId,
    baselineVersion: baseline.version,
    baselineSha256: baseline.sha256,
    commonRules: baseline.commonRules,
    title: text.title,
    duty: text.duty,
    mustDo: text.mustDo,
    forbidden: text.forbidden,
    minimumDelivery: text.minimumDelivery,
    projectRules: baseline.projectRules,
    outputSchema: baseline.outputSchemas[role],
  };
}

/**
 * The binding of a run: the id, the version and the digest of the asset.
 *
 * The binding is what a run remembers. A run that is continued with an
 * asset of another version or another digest is not continued silently:
 * the host says so.
 */
export interface BaselineBinding {
  readonly baselineId: string;
  readonly baselineVersion: string;
  readonly baselineSha256: string;
}

/** The binding of the asset that was loaded. */
export function baselineBinding(baseline: CodingTeamBaseline): BaselineBinding {
  return {
    baselineId: baseline.baselineId,
    baselineVersion: baseline.version,
    baselineSha256: baseline.sha256,
  };
}

/**
 * Whether two bindings are the same.
 *
 * The version and the digest have to be the same: an asset whose content
 * changed under the same version is a different asset.
 */
export function sameBaseline(
  left: BaselineBinding,
  right: BaselineBinding,
): boolean {
  return (
    left.baselineId === right.baselineId &&
    left.baselineVersion === right.baselineVersion &&
    left.baselineSha256 === right.baselineSha256
  );
}

/** Read the text of one role of the asset. */
function roleOf(entry: Record<string, unknown>): BaselineRole {
  return {
    title: String(entry["title"]),
    duty: String(entry["duty"]),
    mustDo: (entry["must_do"] as string[]).map((item) => String(item)),
    forbidden: (entry["forbidden"] as string[]).map((item) => String(item)),
    minimumDelivery: String(entry["minimum_delivery"]),
  };
}
