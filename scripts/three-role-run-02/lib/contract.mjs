/**
 * The fixed contract of the run-02 execution.
 *
 * Every value in this file is a decision that was written down before the
 * run, not something the runner may choose. The runner reads the contract,
 * never invents a value, and never widens one.
 *
 * The runner has two modes:
 *
 * - `plan` reads every file of the run package and prints what a real run
 *   would do. It starts no process, opens no socket, reads no credential
 *   and writes no file.
 * - `execute` performs the run. It refuses to start anything without an
 *   approval record of the owner, and it stops everything it started.
 */

import { homedir } from "node:os";
import { join } from "node:path";

/**
 * The identifier of this round of the exercise.
 *
 * The identifier is the only thing that is written down here: every other
 * place of the run is **derived** from it. The temporary root, the ledger
 * of the attempts, the scope of the approval, the directory of the
 * materials and the name of the evidence all follow from this one string,
 * so that a round of the exercise can never point at the places of an
 * earlier round.
 *
 * The round of run-02 itself (`run-02`) is **kept**: its directory, its
 * approval, its database, its sessions and its evidence are evidence and
 * are never overwritten and never deleted.
 */
export const RUN_ID = "run-02r2";

/**
 * The approved temporary root of the run.
 *
 * Everything that the run creates outside the repository lives under this
 * root, and nothing may be deleted that is not verified to be inside it.
 */
export const APPROVED_TEMP_ROOT =
  join(homedir(), "AppData", "Local", "Temp", "opencode", `maef-${RUN_ID}`);

/**
 * The name of the ledger of the attempts of this round.
 *
 * The ledger lives under the approved temporary root and is **never**
 * removed: the file is created once, exclusively, before the first process
 * of the run starts. Its presence is the proof that the one attempt of
 * this run was already used.
 */
export const ATTEMPT_LEDGER_NAME = `${RUN_ID}-attempt.json`;

/**
 * The scope that the approval record of the owner has to name.
 *
 * The scope is the identifier of the round: an approval of another round
 * is not an approval of this one, and the ledger of the attempts carries
 * the same scope.
 */
export const APPROVAL_SCOPE = RUN_ID;

/** The schema of the evidence of a run of this round. */
export const EVIDENCE_SCHEMA = `maef.${RUN_ID}.execution.v1`;

/** The host of the isolated instance and of the Core. Both are loopback only. */
export const LOOPBACK_HOST = "127.0.0.1";

/** The port of the isolated native instance. */
export const INSTANCE_PORT = 52021;

/** The port of the Core that this run starts. */
export const CORE_PORT = 52111;

/**
 * The port of the daily service of the user.
 *
 * The runner never starts, stops or writes to it. It only reads the port
 * before and after the run to show that the run did not touch it.
 */
export const USER_SERVICE_PORT = 28894;

/**
 * The one approved credential of the run.
 *
 * The credential is read from the process environment of the runner and is
 * handed to the child process through its environment only. It is never
 * written to a file, never printed and never put into evidence.
 */
export const APPROVED_CREDENTIAL_ENV = "MINIMAX_API_KEY_GO";

/** The approved provider of the run. */
export const PROVIDER_ID = "minimax-cn-coding-plan-go";

/** The approved model of the run. */
export const MODEL_ID = "MiniMax-M2.7-highspeed";

/** The installation of the runtime that the run may start. */
export const NATIVE_BINARY =
  join(homedir(), "AppData", "Roaming", "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe");

/** The digest of that installation, as written down in the run configuration. */
export const NATIVE_BINARY_SHA256 =
  "38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917";

/** The hard deadline of the readiness gate of the instance, in milliseconds. */
export const READINESS_TIMEOUT_MS = 120000;

/** The pause between two attempts of the readiness gate, in milliseconds. */
export const READINESS_POLL_MS = 2000;

/** The hard deadline of the shutdown of a self started process, in milliseconds. */
export const STOP_TIMEOUT_MS = 20000;

/**
 * The fixed budget of the run.
 *
 * The numbers are the ones of the plan of the run: nine dispatches, a wall
 * clock of fifteen minutes and a request timeout of one minute. The runner
 * compares them with the package and refuses every deviation, so a package
 * that widens the budget cannot start.
 */
export const RUN_BUDGET = 9;
export const RUN_WALL_CLOCK_MS = 900000;
export const RUN_REQUEST_TIMEOUT_MS = 60000;

/**
 * The maximum age of an approval record.
 *
 * An approval is a decision of a moment, not a permanent permission: a
 * record that is older than a day is refused even when its expiry is still
 * in the future.
 */
export const APPROVAL_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The risks that an approval of run-02 has to name.
 *
 * The list is the whole list of the risks that the owner accepts for this
 * run. An approval that names another risk, or that does not name one of
 * these, is refused: the acceptance is limited, not open.
 */
export const REQUIRED_ACCEPTED_RISKS = ["R-FIX-01", "R-FIX-08"];

/**
 * The limited dependency risk of this run.
 *
 * The gate of the dependencies is red at this commit: the audit of the
 * dependencies of the repository reports two advisories that are already
 * there in the baseline. The owner has to accept that limited risk in
 * writing before the run starts; the runner only checks that the approval
 * of the owner names it. The runner does not change the gate, does not
 * upgrade a dependency and does not sign the exception itself.
 */
export const REQUIRED_DEPENDENCY_EXCEPTION = "R-FIX-04";

/**
 * The fixed codes of the safety problems of the run.
 *
 * A code names the problem; it never carries the text that caused it. The
 * text of an untrusted input (a broken JSON file, the message of an
 * exception of the operating system, the output of a child) may carry a
 * secret, so it is never repeated in a reason, in a step, in the evidence or
 * on the command line. The code is enough to find the place that failed.
 */
export const SAFETY_CODES = {
  config_unreadable: "RUN02-CFG-001",
  config_invalid_json: "RUN02-CFG-002",
  credential_missing: "RUN02-CFG-003",
  env_not_isolated: "RUN02-ENV-001",
  discovery_mismatch: "RUN02-DSC-001",
  approval_missing: "RUN02-APR-001",
  approval_invalid_json: "RUN02-APR-002",
  approval_incomplete: "RUN02-APR-003",
  ledger_path: "RUN02-LED-001",
  ledger_damaged: "RUN02-LED-002",
  ledger_reserved: "RUN02-LED-003",
  ledger_write: "RUN02-LED-004",
  spawn_failed: "RUN02-SPN-001",
  spawn_no_process_id: "RUN02-SPN-002",
  spawn_enoent: "RUN02-SPN-003",
  spawn_eacces: "RUN02-SPN-004",
  spawn_async_error: "RUN02-SPN-005",
  work_loop_timeout: "RUN02-TMO-001",
  work_loop_error: "RUN02-WKL-001",
  readiness_failed: "RUN02-RDY-001",
  evidence_write: "RUN02-EVD-001",
  evidence_exists: "RUN02-EVD-002",
  path_policy: "RUN02-PATH-001",
  path_unreadable: "RUN02-PATH-002",
  installation_missing: "RUN02-INS-001",
  installation_unreadable: "RUN02-INS-002",
  installation_digest_mismatch: "RUN02-INS-003",
  internal_error: "RUN02-INT-001",
};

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

/** The exit codes of the runner. */
export const RUN02_EXIT = {
  ok: 0,
  failed: 1,
  refused: 3,
};

/**
 * The names of the environment entries that the child of the runner gets.
 *
 * The list is the same idea as in the native lab: the child inherits only
 * plain system entries, so that a credential of the user or the configuration
 * of the daily service can never reach the isolated instance.
 */
export const CHILD_ENV_OVERRIDE_KEYS = [
  "XDG_DATA_HOME",
  "XDG_CONFIG_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
  "OPENCODE_CONFIG_DIR",
  "OPENCODE_DB",
  "OPENCODE_FILEWATCHER_DISABLE",
  "OPENCODE_CONFIG_PROJECT_DISABLE",
  "OPENCODE_DISABLE_AUTOUPDATE",
  "OPENCODE_DISABLE_FFF",
  "OPENCODE_PASSWORD",
  "MAEF_OPENCODE_URL",
  "MAEF_OPENCODE_PASSWORD",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  APPROVED_CREDENTIAL_ENV,
];

/**
 * The secrets that the child of the runner is allowed to receive.
 *
 * They are the only credential shaped entries of the child environment. Every
 * other one is a leak and is refused before the child starts.
 */
export const CHILD_ALLOWED_SECRET_KEYS = [
  "OPENCODE_PASSWORD",
  "MAEF_OPENCODE_PASSWORD",
  APPROVED_CREDENTIAL_ENV,
];
