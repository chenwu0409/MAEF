/**
 * The redaction of the evidence of the probe.
 *
 * The evidence of a probe run is written into the repository of the
 * project, so it may not carry a credential, a token, the path of the
 * home directory of the user or the content of a configuration file.
 *
 * The redaction is applied to everything that is written: the request
 * bodies, the answers of the runtime, the error messages and the
 * paths. It never prints a credential and never copies one into the
 * ledger.
 *
 * A session id and a message key are not secrets: they are the names
 * that make a run able to be checked against the runtime. The numbers
 * of the usage are not secrets either: they are the observation of the
 * cost and of the tokens. Both stay in the evidence.
 */

/** The names whose value is never written. */
const SENSITIVE_KEY =
  /(password|passwd|secret|api[_-]?key|apikey|authorization|credential|cookie|bearer|private[_-]?key|session[_-]?token|refresh[_-]?token)/i;

/** The names whose value is a number of the usage and stays readable. */
const NUMERIC_STAT_KEY = /^(tokens?|cost|usage)$/i;

/** The shapes of a value that look like a credential. */
const CREDENTIAL_VALUE = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/g,
  /\bBasic\s+[A-Za-z0-9+/=]{16,}\b/g,
];

function homeDirectory() {
  return process.env.USERPROFILE || process.env.HOME || "";
}

/** Replace the credentials and the home directory of the user in a text. */
export function redactText(text) {
  let out = String(text ?? "");
  for (const pattern of CREDENTIAL_VALUE) out = out.replace(pattern, "[redacted]");
  const home = homeDirectory();
  if (home !== "") out = out.split(home).join("[home]");
  return out;
}

/** Whether a value is a number, or an object whose leaves are numbers. */
function isNumericStat(value) {
  if (typeof value === "number") return true;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.values(value).every((entry) => isNumericStat(entry));
  }
  return false;
}

/**
 * Redact a value that may become part of the evidence.
 *
 * The keys whose name looks like a credential lose their value; the
 * strings lose the credentials they carry and the home directory of
 * the user. The identifiers and the numbers of the usage stay, because
 * a run that cannot be checked against the runtime is not evidence.
 */
export function redactValue(value, { key = "" } = {}) {
  if (typeof value === "string") {
    if (SENSITIVE_KEY.test(key)) return "[redacted]";
    return redactText(value);
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.map((entry) => redactValue(entry, { key }));
  if (value && typeof value === "object") {
    const result = {};
    for (const [entryKey, entryValue] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(entryKey)) {
        result[entryKey] = "[redacted]";
        continue;
      }
      if (NUMERIC_STAT_KEY.test(entryKey)) {
        // A number that is not there is not a secret: it stays null,
        // so that the evidence can say that a value is unknown.
        result[entryKey] = entryValue === null ? null : isNumericStat(entryValue) ? entryValue : "[redacted]";
        continue;
      }
      result[entryKey] = redactValue(entryValue, { key: entryKey });
    }
    return result;
  }
  return value;
}

/**
 * The summary of the usage of a session, without the content.
 *
 * The cost and the tokens are observations of the runtime; they are not
 * a promise that the run stays below a limit.
 */
export function usageSummary(sessionInfo) {
  if (!sessionInfo || typeof sessionInfo !== "object") return null;
  return {
    cost: sessionInfo.cost ?? null,
    tokens: sessionInfo.tokens ?? null,
    time: {
      created: sessionInfo.time?.created ?? null,
      updated: sessionInfo.time?.updated ?? null,
      busy: sessionInfo.time?.busy ?? null,
      idle: sessionInfo.time?.idle ?? null,
    },
  };
}
