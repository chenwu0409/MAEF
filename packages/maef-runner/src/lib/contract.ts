/**
 * The fixed contract of a round of the runner.
 *
 * Derived from `scripts/three-role-run-02/lib/contract.mjs` (the original is
 * left archived and unchanged). The round-specific values of the old
 * contract (the identifier of the round, the ports, the paths of the native
 * binary) are **not** constants any more: they come from the round spec, and
 * this module only holds the values that are the same for every round.
 */

/**
 * The fixed codes of the safety problems of a round.
 *
 * A code names the problem; it never carries the text that caused it. The
 * text of an untrusted input (a broken JSON file, the message of an
 * exception of the operating system, the output of a child) may carry a
 * secret, so it is never repeated in a reason, in a step, in the evidence or
 * on the command line. The code is enough to find the place that failed.
 */
export const SAFETY_CODES = {
  spec_missing: "MAEFRUN-CFG-001",
  spec_invalid_json: "MAEFRUN-CFG-002",
  spec_invalid: "MAEFRUN-CFG-003",
  credential_missing: "MAEFRUN-CFG-004",
  task_input_too_long: "MAEFRUN-CFG-005",
  env_not_isolated: "MAEFRUN-ENV-001",
  approval_missing: "MAEFRUN-APR-001",
  approval_invalid_json: "MAEFRUN-APR-002",
  approval_incomplete: "MAEFRUN-APR-003",
  ledger_path: "MAEFRUN-LED-001",
  ledger_damaged: "MAEFRUN-LED-002",
  ledger_reserved: "MAEFRUN-LED-003",
  ledger_write: "MAEFRUN-LED-004",
  spawn_failed: "MAEFRUN-SPN-001",
  spawn_no_process_id: "MAEFRUN-SPN-002",
  spawn_enoent: "MAEFRUN-SPN-003",
  spawn_eacces: "MAEFRUN-SPN-004",
  spawn_async_error: "MAEFRUN-SPN-005",
  work_loop_timeout: "MAEFRUN-TMO-001",
  work_loop_error: "MAEFRUN-WKL-001",
  /**
   * The work loop refused the round.
   *
   * A refusal is not a failure: the round was stopped by a gate that says
   * "this may not go on", and the host has to say so with the code of a
   * refusal (3) and not with the code of a round that did not finish (1).
   */
  work_loop_refused: "MAEFRUN-WKL-002",
  readiness_failed: "MAEFRUN-RDY-001",
  evidence_write: "MAEFRUN-EVD-001",
  evidence_exists: "MAEFRUN-EVD-002",
  path_policy: "MAEFRUN-PATH-001",
  path_unreadable: "MAEFRUN-PATH-002",
  installation_missing: "MAEFRUN-INS-001",
  installation_unreadable: "MAEFRUN-INS-002",
  installation_digest_mismatch: "MAEFRUN-INS-003",
  ownership_violation: "MAEFRUN-OWN-001",
  internal_error: "MAEFRUN-INT-001",
  resume_no_note: "MAEFRUN-RSM-001",
  resume_no_run: "MAEFRUN-RSM-002",
  resume_run_not_paused: "MAEFRUN-RSM-003",
  resume_deadline: "MAEFRUN-RSM-004",
  resume_store_missing: "MAEFRUN-RSM-005",
  resume_ledger_missing: "MAEFRUN-RSM-006",
  resume_ledger_mismatch: "MAEFRUN-RSM-007",
  resume_decision_consumed: "MAEFRUN-RSM-008",
  runtime_write_violation: "MAEFRUN-RUN-001",
} as const;

/** The type of a safety code. */
export type SafetyCode = (typeof SAFETY_CODES)[keyof typeof SAFETY_CODES];

/**
 * The maximum length of the task book of a round.
 *
 * The host sends the task to the roles inside the contract envelope of the
 * runtime, and the envelope accepts a `task_input` of at most 20000
 * characters. The length is therefore checked before anything is started, so
 * that a round is not spent on a task that the protocol would refuse.
 */
export const TASK_INPUT_MAX_CHARS = 20000;

/** The maximum age of an approval record, in milliseconds. */
export const APPROVAL_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * A line that carries no content of its own.
 *
 * The skeletons that the program writes for the owner carry these words.
 * A placeholder is not content: a text that holds nothing but placeholders
 * is a form that nobody filled in.
 */
const PLACEHOLDER_LINE = /^(待填|待补|待定|TODO|待写|\(fill in\))/i;

/**
 * Whether a text carries content of its own, or only placeholders.
 *
 * A heading is not content, and a placeholder is not content. Everything
 * else is. The rule is the same everywhere: the request of a round and the
 * execution plan of a round are both forms that somebody has to fill in,
 * and a form that nobody filled in may not be used as if it were content.
 */
export function carriesContent(text: string): boolean {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const item = line.replace(/^([-*+]|\d+[.)])\s+/, "").trim();
    if (item === "") continue;
    if (PLACEHOLDER_LINE.test(item)) continue;
    return true;
  }
  return false;
}

/** The host of the isolated instance and of the Core. Both are loopback only. */
export const LOOPBACK_HOST = "127.0.0.1";

/**
 * The answer sources that are not a human answer.
 *
 * A record that says that it was answered by the runner itself, by an agent
 * or by a model is not an approval of a human and is refused.
 */
export const MACHINE_ANSWER_SOURCES = [
  "auto",
  "agent",
  "self",
  "runner",
  "machine",
  "model",
  "script",
  "cli",
  "opencode",
  "none",
];

/**
 * The names of the environment entries that a child of the runner inherits.
 *
 * The list is the same idea as in the native lab: the child inherits only
 * plain system entries, so that a credential of the user or the configuration
 * of the daily service can never reach the isolated instance.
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
 * The environment entry that says "the caller is the framework".
 *
 * The request side has exactly one entry (`maef work-loop
 * round-start`). The four entries underneath it refuse a caller that
 * reaches for them from the outside. The framework itself still uses
 * them — the runner starts the work loop of a round with `work-loop
 * start --config`, the verification of a release prepares the
 * materials of a round with `work-loop package` and `work-loop
 * prepare` — and it says so with this entry on the child it starts.
 *
 * The entry says who is speaking, not what is allowed: it is not a
 * secret and it is not a permission.
 */
export const INTERNAL_CALL_ENV = "MAEF_FRAMEWORK_INTERNAL";

/**
 * The scope that the ledger of the one attempt carries.
 *
 * The ledger is read by the resume of the round, and a ledger that
 * describes another round is never used for this one. The scope is the
 * marker of the ledger of the runner of MAEF.
 */
export const ATTEMPT_LEDGER_SCOPE = "maef-runner-attempt";

/** The exit codes of the runner. */
export const RUNNER_EXIT = {
  ok: 0,
  failed: 1,
  refused: 3,
} as const;
