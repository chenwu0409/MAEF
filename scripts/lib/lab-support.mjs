/**
 * Pure helpers for the isolated native lab.
 *
 * Everything in this module is side effect free except the budget ledger
 * helpers, which only touch the file they are given. The lab script uses them
 * so that the risky parts (environment inheritance, native session budget,
 * cleanup boundaries) can be verified with stand-ins instead of a real
 * native runtime.
 */

import { lstatSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Environment entries a lab child may inherit.
 *
 * The lab never inherits the whole parent environment: an inherited
 * `OPENCODE_API_KEY`, `OPENCODE_SERVER_PASSWORD`, `OPENCODE_SESSION_ID` or
 * `OPENCODE_CONFIG*` would give the isolated runtime access to the user's
 * daily configuration or credentials. Only plain system entries are allowed
 * through, plus the explicit lab overrides.
 */
export const INHERITED_ENV_ALLOWLIST = [
  "PATH",
  "PATHEXT",
  "COMSPEC",
  "SystemRoot",
  "WINDIR",
  "TEMP",
  "TMP",
  "TMPDIR",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "SYSTEMDRIVE",
  "PROCESSOR_ARCHITECTURE",
  "NUMBER_OF_PROCESSORS",
  "LANG",
  "LC_ALL",
  "TZ",
  "ProgramData",
  "ProgramFiles",
  "ProgramFiles(x86)",
];

/** Credential shaped environment keys are never inherited. */
export const CREDENTIAL_KEY_PATTERN =
  /(^|_)(API_?KEY|APIKEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|AUTH|SESSION_ID|COOKIE)$/i;

/**
 * Native configuration and authentication entry points of the pinned runtime.
 *
 * They must be absent from an isolated child: the lab sets its own config
 * directory, its own database and its own synthetic password instead.
 */
export const FORBIDDEN_NATIVE_ENV_KEYS = [
  "OPENCODE_API_KEY",
  "OPENCODE_SERVER_PASSWORD",
  "OPENCODE_SESSION_ID",
  "OPENCODE_CONFIG",
  "OPENCODE_CONFIG_CONTENT",
  "OPENCODE_CLI_CONFIG_CONTENT",
  "OPENCODE_CONFIG_PROJECT_DISABLE",
  "OPENCODE_DISABLE_PROJECT_CONFIG",
  "OPENCODE_MODELS_PATH",
  "OPENCODE_MODELS_URL",
  "OPENCODE_FLAGS",
  "OPENCODE_TEST_HOME",
  "OPENCODE_CLIENT",
  "OPENCODE_GITLAB_AUTH_CLIENT_ID",
  "OPENCODE_SSH_ASKPASS_TOKEN",
  "OPENCODE_ZED_DB",
  "OPENCODE_DISABLE_CHANNEL_DB",
];

/**
 * Build the environment of a lab child process.
 *
 * Only allowlisted system entries are inherited; everything else is dropped.
 * The explicit overrides are applied last and win. `undefined` or `null`
 * removes an entry.
 */
export function buildChildEnv(baseEnv, overrides = {}) {
  const allowlist = new Set(INHERITED_ENV_ALLOWLIST.map((key) => key.toLowerCase()));
  const result = {};
  for (const [key, value] of Object.entries(baseEnv ?? {})) {
    if (typeof value !== "string" || value === "") continue;
    if (!allowlist.has(key.toLowerCase())) continue;
    if (CREDENTIAL_KEY_PATTERN.test(key)) continue;
    result[key] = value;
  }
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === undefined || value === null) {
      delete result[key];
      continue;
    }
    result[key] = String(value);
  }
  return result;
}

/**
 * List the isolation problems of a child environment.
 *
 * `allowedSecretKeys` are the entries the lab itself sets (the synthetic
 * password for the isolated runtime and for the Core).
 */
export function auditChildEnv(env, allowedSecretKeys = []) {
  const allowed = new Set(allowedSecretKeys.map((key) => key.toLowerCase()));
  const problems = [];
  for (const key of Object.keys(env ?? {})) {
    const lower = key.toLowerCase();
    if (allowed.has(lower)) continue;
    if (CREDENTIAL_KEY_PATTERN.test(key)) {
      problems.push(`credential shaped environment entry present: ${key}`);
    }
  }
  for (const key of FORBIDDEN_NATIVE_ENV_KEYS) {
    if (Object.keys(env ?? {}).some((entry) => entry.toLowerCase() === key.toLowerCase())) {
      problems.push(`native configuration or authentication entry point present: ${key}`);
    }
  }
  return problems;
}

/** Throw when the child environment is not isolated. */
export function assertChildEnv(env, allowedSecretKeys = []) {
  const problems = auditChildEnv(env, allowedSecretKeys);
  if (problems.length > 0) {
    throw new Error(`child environment is not isolated: ${problems.join("; ")}`);
  }
  return env;
}

export class BudgetError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BudgetError";
    this.code = code;
  }
}

/** Exit codes of the lab. */
export const LAB_EXIT = {
  ok: 0,
  checksFailed: 1,
  cleanupUnconfirmed: 2,
  refused: 3,
};

/**
 * The exit code of a lab run.
 *
 * A failed check, an unconfirmed cleanup and a refused run are never
 * reported as a success.
 */
export function labExitCode({
  failedChecks = 0,
  unconfirmedProcesses = 0,
  labRootRemoved = false,
  cleanupRequired = true,
  refused = false,
} = {}) {
  if (refused) return LAB_EXIT.refused;
  if (cleanupRequired && (unconfirmedProcesses > 0 || !labRootRemoved)) {
    return LAB_EXIT.cleanupUnconfirmed;
  }
  if (failedChecks > 0) return LAB_EXIT.checksFailed;
  return LAB_EXIT.ok;
}

/**
 * The authoritative native session budget ceiling of this round.
 *
 * The value is hard coded on purpose: it is the boundary that only a new
 * explicit authorization of the owner may raise. Nothing in the environment,
 * in a ledger file or in a command line argument can raise it.
 */
export const AUTHORITATIVE_BUDGET_CEILING = 4;

/**
 * Cap a requested budget limit to the authoritative ceiling.
 *
 * A limit that is not a usable number falls back to the ceiling; a limit that
 * is lower than the ceiling is kept, so a test can work with a smaller
 * budget. A limit that is higher is capped and reported by the caller.
 */
export function capBudgetLimit({ requested, ceiling = AUTHORITATIVE_BUDGET_CEILING } = {}) {
  const parsed = Number.parseInt(String(requested ?? ""), 10);
  if (!Number.isInteger(parsed)) return { limit: ceiling, capped: false, requested: null };
  if (parsed < 0) return { limit: 0, capped: false, requested: parsed };
  if (parsed > ceiling) return { limit: ceiling, capped: true, requested: parsed };
  return { limit: parsed, capped: false, requested: parsed };
}

/**
 * Resolve the evidence directory, the budget file and the budget limit.
 *
 * The environment may only redirect the evidence directory, the budget file
 * and the limit in the non-native mode (preflight and tests). A normal run
 * always uses the authoritative paths of the project and can never raise the
 * limit above the hard coded ceiling, so a run cannot swap the ledger or buy
 * itself a larger budget through configuration.
 */
export function resolveLabSettings({ env = {}, root, preflight = false, ceiling = AUTHORITATIVE_BUDGET_CEILING } = {}) {
  const authoritativeEvidenceDir = join(root, ".sop", "evidence", "b1-session-binding");
  const ignoredOverrides = [];
  let evidenceDir = authoritativeEvidenceDir;
  let budgetFile = join(authoritativeEvidenceDir, "budget.json");
  if (preflight) {
    if (typeof env.MAEF_LAB_EVIDENCE_DIR === "string" && env.MAEF_LAB_EVIDENCE_DIR !== "") {
      evidenceDir = resolve(env.MAEF_LAB_EVIDENCE_DIR);
      budgetFile = join(evidenceDir, "budget.json");
    }
    if (typeof env.MAEF_LAB_BUDGET_FILE === "string" && env.MAEF_LAB_BUDGET_FILE !== "") {
      budgetFile = resolve(env.MAEF_LAB_BUDGET_FILE);
    }
  } else {
    for (const key of ["MAEF_LAB_EVIDENCE_DIR", "MAEF_LAB_BUDGET_FILE", "MAEF_LAB_BUDGET_LIMIT"]) {
      if (env[key] !== undefined && env[key] !== "") ignoredOverrides.push(key);
    }
  }
  const requestedLimit = preflight ? env.MAEF_LAB_BUDGET_LIMIT : undefined;
  const capped = capBudgetLimit({ requested: requestedLimit, ceiling });
  return {
    evidenceDir,
    budgetFile,
    limit: capped.limit,
    ceiling,
    limitCapped: capped.capped,
    requestedLimit: capped.requested,
    overridesIgnored: ignoredOverrides,
    preflight,
  };
}

export const BUDGET_SCHEMA_VERSION = 1;

/** A fresh, empty budget ledger. */
export function createBudget({ limit, now }) {
  return {
    schemaVersion: BUDGET_SCHEMA_VERSION,
    limit,
    updatedAt: now,
    entries: [],
  };
}

/**
 * Parse a budget ledger.
 *
 * A ledger that cannot be understood is an error, not an empty budget: the
 * lab must fail closed instead of starting a fresh count.
 */
export function parseBudget(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new BudgetError("corrupt", `budget ledger is not valid JSON: ${String(error?.message ?? error)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new BudgetError("corrupt", "budget ledger is not an object");
  }
  if (parsed.schemaVersion !== BUDGET_SCHEMA_VERSION) {
    throw new BudgetError("corrupt", `unsupported budget ledger version: ${String(parsed.schemaVersion)}`);
  }
  if (!Number.isInteger(parsed.limit) || parsed.limit < 0) {
    throw new BudgetError("corrupt", "budget ledger has no valid limit");
  }
  if (!Array.isArray(parsed.entries)) {
    throw new BudgetError("corrupt", "budget ledger has no valid entries");
  }
  for (const entry of parsed.entries) {
    if (!entry || typeof entry !== "object" || typeof entry.runId !== "string") {
      throw new BudgetError("corrupt", "budget ledger has an invalid entry");
    }
    if (entry.kind !== "reserved" && entry.kind !== "created") {
      throw new BudgetError("corrupt", `budget ledger has an invalid entry kind: ${String(entry.kind)}`);
    }
    if (entry.kind === "created" && typeof entry.id !== "string") {
      throw new BudgetError("corrupt", "budget ledger has a created entry without a session id");
    }
  }
  return parsed;
}

/** How much of the budget is used and how much is left. */
export function budgetUsage(ledger) {
  const entries = ledger?.entries ?? [];
  return {
    limit: ledger?.limit ?? 0,
    used: entries.length,
    created: entries.filter((entry) => entry.kind === "created").length,
    reserved: entries.filter((entry) => entry.kind === "reserved").length,
    remaining: Math.max(0, (ledger?.limit ?? 0) - entries.length),
  };
}

/**
 * Reserve `count` native sessions in the ledger.
 *
 * The reservation is written before the native call, so a failed run still
 * consumes the budget: a retry with a new run id cannot reset the count.
 */
export function reserveBudget({ ledger, runId, purpose, count, now }) {
  const usage = budgetUsage(ledger);
  if (usage.used + count > usage.limit) {
    throw new BudgetError(
      "exceeded",
      `native session budget exceeded: ${usage.used} used, ${count} requested, limit ${usage.limit}`,
    );
  }
  for (let index = 0; index < count; index += 1) {
    ledger.entries.push({ kind: "reserved", runId, purpose, at: now });
  }
  ledger.updatedAt = now;
  return ledger;
}

/** Attach the native session ids that were really created to the ledger. */
export function recordCreatedSessions({ ledger, runId, ids, now }) {
  const pending = ledger.entries.filter(
    (entry) => entry.kind === "reserved" && entry.runId === runId,
  );
  for (const id of ids) {
    const slot = pending.shift();
    if (slot) {
      slot.kind = "created";
      slot.id = id;
    } else {
      ledger.entries.push({ kind: "created", id, runId, purpose: "unreserved", at: now });
    }
  }
  ledger.updatedAt = now;
  return ledger;
}

/**
 * Collect the native session ids that the existing evidence files prove.
 *
 * The evidence directory holds the record of every run of this round. A run
 * that failed before its cleanup still created sessions, so its ids count.
 */
export function collectEvidenceSessionIds(evidenceFiles) {
  const ids = new Set();
  for (const file of evidenceFiles) {
    let parsed;
    try {
      parsed = JSON.parse(file.text);
    } catch {
      continue;
    }
    for (const id of parsed?.nativeSessions?.boundIds ?? []) {
      if (typeof id === "string" && id !== "") ids.add(id);
    }
    for (const call of parsed?.nativeCalls ?? []) {
      if (call?.method !== "POST" || call?.path !== "/api/session") continue;
      const id = call?.response?.data?.id;
      if (typeof id === "string" && id !== "") ids.add(id);
    }
    for (const check of parsed?.checks ?? []) {
      const match = /nativeSessionId=(ses_[A-Za-z0-9]+)/.exec(String(check?.observed ?? ""));
      if (match) ids.add(match[1]);
      const idsMatch = /ids=\[([^\]]+)\]/.exec(String(check?.observed ?? ""));
      if (idsMatch) {
        for (const id of idsMatch[1].split(",")) {
          const trimmed = id.trim().replace(/^"|"$/g, "");
          if (trimmed.startsWith("ses_")) ids.add(trimmed);
        }
      }
    }
  }
  return [...ids];
}

/**
 * True when the lab root is the directory this run created.
 *
 * The cleanup may only remove the resolved path of the current run inside
 * the project's ignored lab area.
 */
export function isLabRootInside({ root, labRoot, runId }) {
  if (typeof runId !== "string" || runId === "") return false;
  if (typeof labRoot !== "string" || labRoot === "") return false;
  const resolvedRoot = String(root).replace(/[\\/]+$/, "");
  const resolvedLab = String(labRoot).replace(/[\\/]+$/, "");
  const expected = `${resolvedRoot}\\build\\b1-session-binding-lab\\${runId}`.replace(/\//g, "\\");
  const normalizedLab = resolvedLab.replace(/\//g, "\\");
  if (normalizedLab.toLowerCase() !== expected.toLowerCase()) return false;
  const parent = `${resolvedRoot}\\build\\b1-session-binding-lab`.replace(/\//g, "\\");
  return normalizedLab.toLowerCase().startsWith(`${parent.toLowerCase()}\\`);
}

/** Normalize a path for comparison on Windows and on POSIX. */
function normalizeRealPath(value) {
  return String(value).replace(/\//g, "\\").replace(/[\\]+$/, "").toLowerCase();
}

/**
 * Verify the on-disk path of the lab root before it may be deleted.
 *
 * The string comparison of `isLabRootInside` is not enough: a link or a
 * junction on the path would make the deletion target differ from the
 * verified path. Every element of the chain is inspected with `lstat` (so a
 * link is detected) and the real path of the lab root must stay inside the
 * real path of the project root.
 */
export function verifyLabRootOnDisk({ root, labRoot, runId }) {
  if (!isLabRootInside({ root, labRoot, runId })) {
    return { ok: false, reason: "the lab root is not the resolved directory of this run", realPath: null };
  }
  const chain = [
    root,
    join(root, "build"),
    join(root, "build", "b1-session-binding-lab"),
    join(root, "build", "b1-session-binding-lab", String(runId)),
  ];
  for (const element of chain) {
    let stat;
    try {
      stat = lstatSync(element);
    } catch (error) {
      return {
        ok: false,
        reason: `the path ${element} cannot be inspected: ${String(error?.message ?? error)}`,
        realPath: null,
      };
    }
    if (stat.isSymbolicLink()) {
      return {
        ok: false,
        reason: `the path ${element} is a link; the deletion target would differ from the verified path`,
        realPath: null,
      };
    }
    if (!stat.isDirectory()) {
      return { ok: false, reason: `the path ${element} is not a directory`, realPath: null };
    }
  }
  let realRoot;
  let realLab;
  try {
    realRoot = realpathSync(root);
    realLab = realpathSync(chain[3]);
  } catch (error) {
    return {
      ok: false,
      reason: `the real path of the lab root cannot be resolved: ${String(error?.message ?? error)}`,
      realPath: null,
    };
  }
  if (!normalizeRealPath(realLab).startsWith(`${normalizeRealPath(realRoot)}\\`)) {
    return {
      ok: false,
      reason: `the real path ${realLab} is outside the project root ${realRoot}`,
      realPath: realLab,
    };
  }
  return { ok: true, reason: null, realPath: realLab };
}

/**
 * Decide whether the lab root may be deleted.
 *
 * Both conditions must hold: the on-disk path was verified and every process
 * the lab started confirmed its exit. An unknown process state keeps the data
 * on disk and is reported.
 */
export function mayRemoveLabRoot({ pathVerified = false, unconfirmedProcesses = [] } = {}) {
  if (!pathVerified) {
    return { allowed: false, reason: "the on-disk path of the lab root was not verified" };
  }
  const unconfirmed = Array.isArray(unconfirmedProcesses) ? unconfirmedProcesses : [];
  if (unconfirmed.length > 0) {
    const labels = unconfirmed.map((entry) => String(entry?.label ?? entry)).join(", ");
    return {
      allowed: false,
      reason: `${unconfirmed.length} self-started process(es) did not confirm their exit: ${labels}`,
    };
  }
  return { allowed: true, reason: null };
}
