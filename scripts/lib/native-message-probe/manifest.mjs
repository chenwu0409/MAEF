/**
 * The manifest of one native message probe.
 *
 * The manifest is a local file. It describes what a probe run would do:
 * which isolated instance it would talk to, which synthetic session it
 * would use, which two short messages it would send, which permission
 * policy it would install, which budget it may spend and who approved
 * it.
 *
 * The manifest is the only input of the dry run. Parsing it never
 * starts a process, never opens a socket and never reads a credential.
 *
 * The rules of the parser are strict: an unknown field is refused, a
 * slot that was not filled in is refused, a permission policy that is
 * not the complete default deny policy is refused, and the approval
 * must bind the manifest with a digest.
 *
 * The version 0.2.0 adds the stage, the expiry of the approval, the
 * limits of the approval, the target of the approval and the digest.
 *
 * The version 0.3.0 adds the absolute project root to the target of
 * the approval. The approval binds one real project root, so that the
 * same approval, the same run and the same stage cannot spend the
 * budget of a second ledger in another root.
 */

import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";

import { PERMISSION_POLICY } from "./protocol.mjs";

export const MANIFEST_SCHEMA_VERSION = "0.3.0";

/**
 * The ceiling of this probe.
 *
 * The values are hard coded on purpose: only a new explicit
 * authorization of the owner may raise them, and no manifest, ledger,
 * environment entry or command line argument can raise them.
 */
export const PROBE_BUDGET_CEILING = Object.freeze({
  sessions: 1,
  prompts: 2,
  wallClockMs: 600_000,
});

/** The exit codes of the probe. */
export const PROBE_EXIT = Object.freeze({
  ok: 0,
  failed: 1,
  invalid: 2,
  refused: 3,
});

export class ProbeError extends Error {
  constructor(code, message, problems = []) {
    super(message);
    this.name = "ProbeError";
    this.code = code;
    this.problems = problems;
  }
}

const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const STAGE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MESSAGE_KEY = /^msg_[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const SESSION_ID = /^ses_[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const SLOT = /<[^>]*>/;
const PERMISSION_EFFECTS = ["allow", "deny", "ask"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

/** The area of the probe, relative to the project root. */
export const RUN_ROOT_PREFIX = "build/native-message-probe";

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A JSON text whose keys are sorted, so that a digest is stable. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  const keys = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/** The sha256 of a text, in lower case hex. */
export function sha256Hex(text) {
  return createHash("sha256").update(String(text), "utf8").digest("hex");
}

/**
 * The digest of a manifest.
 *
 * The digest covers the whole manifest except the status of the
 * approval and the digest itself: a pending manifest may become an
 * approved one without any other change, and nothing else may change
 * at all.
 */
export function manifestDigest(raw) {
  const copy = { ...raw };
  const approval = { ...(isRecord(raw?.approval) ? raw.approval : {}) };
  delete approval["status"];
  delete approval["digest"];
  copy["approval"] = approval;
  return sha256Hex(canonicalJson(copy));
}

/** Whether a path stays inside the ignored run area of the project. */
export function isInsideRunArea(path, runId) {
  if (typeof path !== "string" || path === "") return false;
  if (path.includes("\\")) return false;
  if (path.startsWith("/")) return false;
  if (/^[A-Za-z]:/.test(path)) return false;
  if (path.includes("..")) return false;
  const expected = `${RUN_ROOT_PREFIX}/${runId}`;
  const normalized = path.replace(/\/+$/, "");
  return normalized === expected || normalized.startsWith(`${expected}/`);
}

/** Whether a base url points at the loopback interface. */
export function isLoopbackUrl(baseUrl) {
  if (typeof baseUrl !== "string" || baseUrl === "") return false;
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "::1";
}

/**
 * The time of an ISO date, or null when the text is not a date.
 *
 * A date without a time zone is refused: it would mean a different
 * moment in different places.
 */
export function parseIsoDate(value) {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}

/** Refuse every field that the contract does not name. */
function rejectUnknownFields(value, allowed, path, problems) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      problems.push(`${path}: the field ${key} is not part of the manifest`);
    }
  }
}

function requireString(value, path, problems, { pattern, allowEmpty = false } = {}) {
  if (typeof value !== "string") {
    problems.push(`${path}: the value is not a string`);
    return null;
  }
  if (!allowEmpty && value.trim() === "") {
    problems.push(`${path}: the value is empty`);
    return null;
  }
  if (pattern && !pattern.test(value)) {
    problems.push(`${path}: the value does not have the expected shape`);
    return null;
  }
  return value;
}

function requireInteger(value, path, problems, { min = 0 } = {}) {
  if (!Number.isInteger(value) || value < min) {
    problems.push(`${path}: the value is not a whole number of at least ${min}`);
    return null;
  }
  return value;
}

/**
 * Parse a manifest.
 *
 * The result is a plain object with the same fields; the parser never
 * changes a value and never fills a slot in.
 */
export function parseManifest(text) {
  const problems = [];
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ProbeError("invalid_manifest", `the manifest is not valid JSON: ${String(error?.message ?? error)}`, [
      "the manifest is not valid JSON",
    ]);
  }
  if (!isRecord(parsed)) {
    throw new ProbeError("invalid_manifest", "the manifest is not an object", ["the manifest is not an object"]);
  }
  rejectUnknownFields(
    parsed,
    [
      "schema_version",
      "run_id",
      "stage_id",
      "instance",
      "session",
      "provider",
      "prompts",
      "permissions",
      "budget",
      "network",
      "approval",
    ],
    "manifest",
    problems,
  );
  if (parsed["schema_version"] !== MANIFEST_SCHEMA_VERSION) {
    problems.push(`manifest.schema_version: the version must be ${MANIFEST_SCHEMA_VERSION}`);
  }
  const runId = requireString(parsed["run_id"], "manifest.run_id", problems, { pattern: RUN_ID });
  const stageId = requireString(parsed["stage_id"], "manifest.stage_id", problems, { pattern: STAGE_ID });
  const instance = parseInstance(parsed["instance"], runId, problems);
  const session = parseSession(parsed["session"], runId, problems);
  const provider = parseProvider(parsed["provider"], problems);
  const prompts = parsePrompts(parsed["prompts"], problems);
  const permissions = parsePermissions(parsed["permissions"], problems);
  const budget = parseBudget(parsed["budget"], problems);
  const network = parseNetwork(parsed["network"], problems);
  const approval = parseApproval(parsed["approval"], stageId, problems);
  const digest = manifestDigest(parsed);
  if (isRecord(parsed["approval"]) && typeof parsed["approval"]["digest"] === "string") {
    const declared = parsed["approval"]["digest"];
    if (!DIGEST.test(declared)) {
      problems.push("manifest.approval.digest: the digest is not a sha256 value");
    } else if (declared !== digest) {
      problems.push(
        "manifest.approval.digest: the digest does not match the manifest; the manifest was changed after it was frozen",
      );
    }
  } else {
    problems.push("manifest.approval.digest: the approval binds no digest");
  }
  if (problems.length > 0) {
    throw new ProbeError("invalid_manifest", `the manifest is not usable: ${problems.join("; ")}`, problems);
  }
  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    runId,
    stageId,
    instance,
    session,
    provider,
    prompts,
    permissions,
    budget,
    network,
    approval,
    digest,
  };
}

function parseInstance(value, runId, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.instance: the value is not an object");
    return null;
  }
  rejectUnknownFields(value, ["executable", "version", "run_root", "data_home", "config_dir", "port"], "manifest.instance", problems);
  const executable = requireString(value["executable"], "manifest.instance.executable", problems);
  const version = requireString(value["version"], "manifest.instance.version", problems);
  const runRoot = requireString(value["run_root"], "manifest.instance.run_root", problems);
  const dataHome = requireString(value["data_home"], "manifest.instance.data_home", problems);
  const configDir = requireString(value["config_dir"], "manifest.instance.config_dir", problems);
  const port = requireInteger(value["port"], "manifest.instance.port", problems, { min: 0 });
  for (const [path, value2] of [
    ["manifest.instance.run_root", runRoot],
    ["manifest.instance.data_home", dataHome],
    ["manifest.instance.config_dir", configDir],
  ]) {
    if (value2 !== null && !isInsideRunArea(value2, runId)) {
      problems.push(`${path}: the path is not inside ${RUN_ROOT_PREFIX}/${runId}`);
    }
  }
  if (executable === null || version === null || runRoot === null || dataHome === null || configDir === null || port === null) {
    return null;
  }
  return { executable, version, runRoot, dataHome, configDir, port };
}

function parseSession(value, runId, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.session: the value is not an object");
    return null;
  }
  rejectUnknownFields(value, ["directory", "title", "session_id"], "manifest.session", problems);
  const directory = requireString(value["directory"], "manifest.session.directory", problems);
  const title = requireString(value["title"], "manifest.session.title", problems);
  const sessionId = requireString(value["session_id"], "manifest.session.session_id", problems, {
    pattern: SESSION_ID,
  });
  if (directory !== null && !isInsideRunArea(directory, runId)) {
    problems.push(`manifest.session.directory: the path is not inside ${RUN_ROOT_PREFIX}/${runId}`);
  }
  if (directory === null || title === null || sessionId === null) return null;
  return { directory, title, sessionId };
}

function parseProvider(value, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.provider: the value is not an object");
    return null;
  }
  rejectUnknownFields(value, ["provider_id", "model_id"], "manifest.provider", problems);
  const providerId = requireString(value["provider_id"], "manifest.provider.provider_id", problems);
  const modelId = requireString(value["model_id"], "manifest.provider.model_id", problems);
  if (providerId === null || modelId === null) return null;
  return { providerId, modelId };
}

function parsePrompts(value, problems) {
  if (!Array.isArray(value)) {
    problems.push("manifest.prompts: the value is not a list");
    return null;
  }
  if (value.length === 0) {
    problems.push("manifest.prompts: the list is empty");
    return null;
  }
  if (value.length > PROBE_BUDGET_CEILING.prompts) {
    problems.push(
      `manifest.prompts: the list has ${value.length} entries, the ceiling of this probe is ${PROBE_BUDGET_CEILING.prompts}`,
    );
    return null;
  }
  const prompts = [];
  value.forEach((entry, index) => {
    const path = `manifest.prompts[${index}]`;
    if (!isRecord(entry)) {
      problems.push(`${path}: the value is not an object`);
      return;
    }
    rejectUnknownFields(entry, ["message_key", "text"], path, problems);
    const messageKey = requireString(entry["message_key"], `${path}.message_key`, problems, {
      pattern: MESSAGE_KEY,
    });
    const text = requireString(entry["text"], `${path}.text`, problems);
    if (messageKey === null || text === null) return;
    prompts.push({ messageKey, text });
  });
  const keys = new Set(prompts.map((entry) => entry.messageKey));
  if (keys.size !== prompts.length) {
    problems.push("manifest.prompts: two entries carry the same message key");
  }
  return prompts;
}

function parsePermissions(value, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.permissions: the value is not an object");
    return null;
  }
  rejectUnknownFields(value, ["ruleset"], "manifest.permissions", problems);
  const ruleset = value["ruleset"];
  if (!Array.isArray(ruleset) || ruleset.length === 0) {
    problems.push("manifest.permissions.ruleset: the list is empty");
    return null;
  }
  const rules = [];
  ruleset.forEach((rule, index) => {
    const path = `manifest.permissions.ruleset[${index}]`;
    if (!isRecord(rule)) {
      problems.push(`${path}: the value is not an object`);
      return;
    }
    rejectUnknownFields(rule, ["action", "resource", "effect"], path, problems);
    const action = requireString(rule["action"], `${path}.action`, problems);
    const resource = requireString(rule["resource"], `${path}.resource`, problems);
    const effect = requireString(rule["effect"], `${path}.effect`, problems);
    if (effect !== null && !PERMISSION_EFFECTS.includes(effect)) {
      problems.push(`${path}.effect: the effect must be one of ${PERMISSION_EFFECTS.join(", ")}`);
      return;
    }
    if (action === null || resource === null || effect === null) return;
    rules.push({ action, resource, effect });
  });
  if (rules.length === 0) {
    problems.push("manifest.permissions.ruleset: no usable rule");
    return null;
  }
  if (rules.length !== PERMISSION_POLICY.length || !rules.every((rule, index) => {
    const expected = PERMISSION_POLICY[index];
    return rule.action === expected.action && rule.resource === expected.resource && rule.effect === expected.effect;
  })) {
    problems.push(
      "manifest.permissions.ruleset: the policy is not the complete default deny policy; the probe only runs with the rule that denies every action on every resource",
    );
    return null;
  }
  return { ruleset: rules };
}

function parseBudget(value, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.budget: the value is not an object");
    return null;
  }
  rejectUnknownFields(value, ["sessions", "prompts", "wall_clock_ms"], "manifest.budget", problems);
  const sessions = requireInteger(value["sessions"], "manifest.budget.sessions", problems, { min: 1 });
  const prompts = requireInteger(value["prompts"], "manifest.budget.prompts", problems, { min: 1 });
  const wallClockMs = requireInteger(value["wall_clock_ms"], "manifest.budget.wall_clock_ms", problems, { min: 1 });
  if (sessions !== null && sessions > PROBE_BUDGET_CEILING.sessions) {
    problems.push(`manifest.budget.sessions: the ceiling of this probe is ${PROBE_BUDGET_CEILING.sessions}`);
  }
  if (prompts !== null && prompts > PROBE_BUDGET_CEILING.prompts) {
    problems.push(`manifest.budget.prompts: the ceiling of this probe is ${PROBE_BUDGET_CEILING.prompts}`);
  }
  if (wallClockMs !== null && wallClockMs > PROBE_BUDGET_CEILING.wallClockMs) {
    problems.push(`manifest.budget.wall_clock_ms: the ceiling of this probe is ${PROBE_BUDGET_CEILING.wallClockMs} ms`);
  }
  if (sessions === null || prompts === null || wallClockMs === null) return null;
  return { sessions, prompts, wallClockMs };
}

function parseNetwork(value, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.network: the value is not an object");
    return null;
  }
  rejectUnknownFields(value, ["base_url"], "manifest.network", problems);
  const baseUrl = requireString(value["base_url"], "manifest.network.base_url", problems);
  if (baseUrl !== null && !isLoopbackUrl(baseUrl)) {
    problems.push("manifest.network.base_url: the probe only talks to the loopback interface");
  }
  if (baseUrl !== null && carriesUserInfo(baseUrl)) {
    problems.push("manifest.network.base_url: the address carries user information; the probe refuses it and never writes it");
  }
  if (baseUrl === null) return null;
  return { baseUrl };
}

/** Whether an address carries a user name or a password. */
export function carriesUserInfo(baseUrl) {
  try {
    const parsed = new URL(baseUrl);
    return parsed.username !== "" || parsed.password !== "";
  } catch {
    return false;
  }
}

function parseApproval(value, stageId, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.approval: the value is not an object");
    return null;
  }
  rejectUnknownFields(
    value,
    ["status", "approved_by", "scope", "approved_at", "expires_at", "stage_id", "limits", "target", "digest"],
    "manifest.approval",
    problems,
  );
  const status = requireString(value["status"], "manifest.approval.status", problems);
  if (status !== null && status !== "pending" && status !== "approved") {
    problems.push("manifest.approval.status: the status must be pending or approved");
  }
  const approvedBy = requireString(value["approved_by"], "manifest.approval.approved_by", problems, {
    allowEmpty: true,
  });
  const scope = requireString(value["scope"], "manifest.approval.scope", problems, { allowEmpty: true });
  const approvedAt = requireString(value["approved_at"], "manifest.approval.approved_at", problems, {
    allowEmpty: true,
  });
  const expiresAt = requireString(value["expires_at"], "manifest.approval.expires_at", problems, {
    allowEmpty: true,
  });
  const approvalStageId = requireString(value["stage_id"], "manifest.approval.stage_id", problems, {
    pattern: STAGE_ID,
  });
  const limits = parseApprovalLimits(value["limits"], problems);
  const target = parseApprovalTarget(value["target"], problems);
  const digest = requireString(value["digest"], "manifest.approval.digest", problems, { pattern: DIGEST });
  if (approvalStageId !== null && stageId !== null && approvalStageId !== stageId) {
    problems.push("manifest.approval.stage_id: the approval binds another stage than the manifest");
  }
  if (status === "approved") {
    if (!approvedBy) problems.push("manifest.approval.approved_by: the approval names no one");
    if (!scope) problems.push("manifest.approval.scope: the approval names no scope");
    if (!approvedAt) problems.push("manifest.approval.approved_at: the approval has no time");
    if (!expiresAt) problems.push("manifest.approval.expires_at: the approval has no expiry");
  }
  if (
    status === null ||
    approvedBy === null ||
    scope === null ||
    approvedAt === null ||
    expiresAt === null ||
    approvalStageId === null ||
    limits === null ||
    target === null ||
    digest === null
  ) {
    return null;
  }
  return { status, approvedBy, scope, approvedAt, expiresAt, stageId: approvalStageId, limits, target, digest };
}

function parseApprovalLimits(value, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.approval.limits: the value is not an object");
    return null;
  }
  rejectUnknownFields(value, ["sessions", "prompts", "wall_clock_ms"], "manifest.approval.limits", problems);
  const sessions = requireInteger(value["sessions"], "manifest.approval.limits.sessions", problems, { min: 1 });
  const prompts = requireInteger(value["prompts"], "manifest.approval.limits.prompts", problems, { min: 1 });
  const wallClockMs = requireInteger(value["wall_clock_ms"], "manifest.approval.limits.wall_clock_ms", problems, {
    min: 1,
  });
  if (sessions !== null && sessions > PROBE_BUDGET_CEILING.sessions) {
    problems.push(`manifest.approval.limits.sessions: the ceiling of this probe is ${PROBE_BUDGET_CEILING.sessions}`);
  }
  if (prompts !== null && prompts > PROBE_BUDGET_CEILING.prompts) {
    problems.push(`manifest.approval.limits.prompts: the ceiling of this probe is ${PROBE_BUDGET_CEILING.prompts}`);
  }
  if (wallClockMs !== null && wallClockMs > PROBE_BUDGET_CEILING.wallClockMs) {
    problems.push(
      `manifest.approval.limits.wall_clock_ms: the ceiling of this probe is ${PROBE_BUDGET_CEILING.wallClockMs} ms`,
    );
  }
  if (sessions === null || prompts === null || wallClockMs === null) return null;
  return { sessions, prompts, wallClockMs };
}

function parseApprovalTarget(value, problems) {
  if (!isRecord(value)) {
    problems.push("manifest.approval.target: the value is not an object");
    return null;
  }
  rejectUnknownFields(value, ["base_url", "project_root"], "manifest.approval.target", problems);
  const baseUrl = requireString(value["base_url"], "manifest.approval.target.base_url", problems);
  const projectRoot = requireString(value["project_root"], "manifest.approval.target.project_root", problems);
  if (baseUrl !== null && !isLoopbackUrl(baseUrl)) {
    problems.push("manifest.approval.target.base_url: the probe only talks to the loopback interface");
  }
  if (baseUrl !== null && carriesUserInfo(baseUrl)) {
    problems.push("manifest.approval.target.base_url: the address carries user information");
  }
  if (projectRoot !== null && !SLOT.test(projectRoot) && !isAbsolutePath(projectRoot)) {
    problems.push(
      "manifest.approval.target.project_root: the value is not an absolute path; the approval binds the real project root",
    );
  }
  if (baseUrl === null || projectRoot === null) return null;
  return { baseUrl, projectRoot };
}

/**
 * Whether a path is absolute.
 *
 * The path of a project root is absolute on the machine that runs the
 * probe. A Windows path with a drive letter is absolute there; the
 * check keeps working on a machine that only knows POSIX paths.
 */
export function isAbsolutePath(value) {
  const text = String(value ?? "");
  if (text === "") return false;
  if (isAbsolute(text)) return true;
  if (/^[A-Za-z]:[\\/]/.test(text)) return true;
  if (text.startsWith("\\\\")) return true;
  return false;
}

/**
 * The values of the manifest that a real run still needs.
 *
 * A slot that was not filled in is listed here; the tool refuses the
 * real run instead of choosing a value.
 */
export function unresolvedSlots(manifest) {
  const missing = [];
  if (SLOT.test(manifest.provider.providerId)) missing.push("provider.provider_id");
  if (SLOT.test(manifest.provider.modelId)) missing.push("provider.model_id");
  if (manifest.approval.status !== "approved") missing.push("approval.status");
  if (SLOT.test(String(manifest.approval.target?.projectRoot ?? ""))) {
    missing.push("approval.target.project_root");
  }
  return missing;
}

/**
 * Whether the approval of the manifest is complete and still valid.
 *
 * The approval needs a human, a scope, a time, an expiry and a stage.
 * The digest was already checked when the manifest was parsed.
 */
export function approvalComplete(manifest, { now = Date.now() } = {}) {
  const approval = manifest?.approval;
  if (!approval) return false;
  if (approval.status !== "approved") return false;
  if (!approval.approvedBy || !approval.scope) return false;
  const approvedAt = parseIsoDate(approval.approvedAt);
  const expiresAt = parseIsoDate(approval.expiresAt);
  if (approvedAt === null || expiresAt === null) return false;
  if (expiresAt <= approvedAt) return false;
  if (approvedAt > now) return false;
  if (expiresAt <= now) return false;
  if (approval.stageId !== manifest.stageId) return false;
  if (approval.target.baseUrl !== manifest.network.baseUrl) return false;
  const projectRoot = String(approval.target.projectRoot ?? "");
  if (projectRoot === "" || SLOT.test(projectRoot)) return false;
  if (!isAbsolutePath(projectRoot)) return false;
  return true;
}

/**
 * Whether the approval of the manifest covers this run.
 *
 * The caller has to name the approver, and the name has to be the one
 * that the approval carries.
 */
export function approvalCovers(manifest, { approvedBy, now = Date.now() } = {}) {
  if (!approvalComplete(manifest, { now })) return false;
  if (typeof approvedBy !== "string" || approvedBy === "") return false;
  return approvedBy === manifest.approval.approvedBy;
}
