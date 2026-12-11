/**
 * The fixed contract of the run-13 execution.
 *
 * This round runs the three roles **with tools** on the real repository,
 * after the run-12 delivered the change of the product but did not close:
 * the Guardian of run-12 did not answer with a legal report, so the run
 * paused (`invalid_report`) and the run of the round was abandoned.
 *
 * The round of run-13 is therefore a **review and closure round**:
 *
 * - the Builder (Leo) delivers a self proof of the files that run-12
 *   changed (the change is on the disk and is **read only**);
 * - the Guardian (Claire) reviews that delivery and answers with a legal
 *   report;
 * - the Orchestrator (Morgan) closes the run with `summarize`.
 *
 * The order is not a choice of the host: the protocol gates it. The
 * Guardian may not be sent to before the Builder delivered something, the
 * closure needs a delivered Builder report and an approved Guardian report
 * that names the report of the Builder, and the id of a report of another
 * run may not be used. The host does not decide the order and does not
 * write the decisions of the Orchestrator.
 *
 * Every value in this file is a decision that was written down before the
 * run. The runner reads the contract, never invents a value, and never
 * widens one. The single source of the scope is the configuration of the
 * run (`build/three-role-live/run-13/config/work-loop.config.json`): the
 * runner compares the contract with that file, word for word, and refuses
 * every deviation.
 *
 * The three modes of the runner:
 *
 * - `plan` reads every file of the run package and prints what a real run
 *   would do. It starts no process, opens no socket, reads no credential
 *   and writes no file.
 * - `run` performs the run once: one attempt, one ledger, one run.
 * - `resume` mounts the **same** session store and the **same** ledger of
 *   the run again, with the **same** run id, does not run anything twice,
 *   does not consume the attempt a second time, and hands the words of the
 *   owner back to the Orchestrator as a `note` before it goes on.
 *
 * The rounds `run-02` … `run-12` are **kept**: their directories, their
 * approvals, their databases, their sessions and their evidence are
 * evidence and are never overwritten and never deleted.
 */

import { homedir } from "node:os";
import { join } from "node:path";
export const RUN_ID = "run-13";

/**
 * The approved temporary root of the run.
 *
 * Everything that the run creates **outside** the repository lives under
 * this root. The repository itself is the working directory of the roles in
 * this round: the write face of the round is the evidence directory of the
 * round, so the repository is not a place that the run may empty, and the
 * runner never deletes anything there.
 */
export const APPROVED_TEMP_ROOT =
  join(homedir(), "AppData", "Local", "Temp", "opencode", `maef-${RUN_ID}`);

/** The name of the ledger of the attempts of this round. */
export const ATTEMPT_LEDGER_NAME = `${RUN_ID}-attempt.json`;

/** The instruction file of the runtime of OpenCode. */
export const INSTRUCTION_FILE_NAME = "AGENTS.md";

/**
 * The scope that the approval record of the owner has to name.
 */
export const APPROVAL_SCOPE = RUN_ID;

/** The schema of the evidence of a run of this round. */
export const EVIDENCE_SCHEMA = `maef.${RUN_ID}.execution.v1`;

/** The host of the isolated instance and of the Core. Both are loopback only. */
export const LOOPBACK_HOST = "127.0.0.1";

/** The port of the isolated native instance of this round. */
export const INSTANCE_PORT = 52280;

/** The port of the Core that this run starts. */
export const CORE_PORT = 52380;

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
 * The round is a review and closure round: twenty dispatches, a wall clock
 * of three hours and a request timeout of ten minutes. The wall clock is
 * three hours because the run-12 stopped with the patience of the host
 * before the round could close. The runner compares the numbers with the
 * package and refuses every deviation.
 */
export const RUN_BUDGET = 20;
export const RUN_WALL_CLOCK_MS = 10800000;
export const RUN_REQUEST_TIMEOUT_MS = 600000;

/**
 * The maximum length of the task book of the round.
 *
 * The host sends the task of the round to the roles inside the contract
 * envelope of the runtime, and the envelope accepts a `task_input` of **at
 * most 20000 characters**. A book that is longer is refused by the runtime
 * at the very first dispatch, so the whole attempt of the round is spent
 * for nothing. The check of the package therefore measures the length of
 * the book as well, and the round never starts with a book that the
 * envelope would refuse.
 */
export const TASK_INPUT_MAX_CHARS = 20000;

/**
 * The maximum age of an approval record.
 *
 * An approval is a decision of a moment, not a permanent permission: a
 * record that is older than a day is refused even when its expiry is still
 * in the future.
 */
export const APPROVAL_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The risks that an approval of run-13 has to name.
 *
 * The list is the whole list of the risks that the owner accepts for this
 * run. An approval that names another risk, or that does not name one of
 * these, is refused: the acceptance is limited, not open.
 *
 * `R-FIX-01` is the residual that the permission of a session is enforced
 * by the runtime and not by the operating system. `R-FIX-08` is the
 * residual of the exercise that the run of this round inherits from the
 * earlier rounds. The dependency risk of the red gate of the dependencies
 * is a clause of the approval in its own right.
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
 * The files that the owner allowed the team of this round to change.
 *
 * The list is the whole list. A file that is not on it is not writable by
 * any role, and the run of this round does not change the list.
 *
 * The round of run-13 changes **no product code**: the change of run-12 is
 * on the disk and is read only. The only write face of the round is the
 * evidence directory of the round, which is inside the ignored `build/`
 * directory of the repository.
 */
export const APPROVED_FILES = ["build/three-role-live/run-13/evidence/**"];

/**
 * The files that the roles of this round may read but never change.
 *
 * The list is the read only half of the scope, and it is the whole
 * `policy.files` of the configuration of the round: the files of the
 * product that run-12 changed, the sources of the protocol, the schemas,
 * the avatars, the directories of the tests, and the evidence of the two
 * rounds before (`build/three-role-live/run-12/**` and
 * `build/three-role-live/run-13/**`).
 */
export const APPROVED_READ_ONLY_FILES = [
  "packages/maef-cli/src/work-loop-commands.ts",
  "packages/maef-gui/src/progress-view.ts",
  "packages/maef-gui/src/index.ts",
  "plugins/maef-desktop-panel/src/contract.ts",
  "plugins/maef-desktop-panel/src/bridge.ts",
  "plugins/maef-desktop-panel/src/progress-read.ts",
  "plugins/maef-desktop-panel/src/panel-controller.ts",
  "plugins/maef-desktop-panel/src/panel-view.ts",
  "plugins/maef-desktop-panel/src/panel.tsx",
  "plugins/maef-desktop-panel/src/gui.tsx",
  "plugins/maef-desktop-panel/src/team-avatars.ts",
  "plugins/maef-desktop-panel/src/vite-env.d.ts",
  "packages/maef-cli/tests/progress-snapshot.test.ts",
  "packages/maef-gui/tests/progress-view.test.ts",
  "plugins/maef-desktop-panel/tests/progress.test.ts",
  "plugins/maef-desktop-panel/tests/panel-view.test.ts",
  "tests/integration/work-loop-progress.test.ts",
  "packages/maef-orchestrator/src/types.ts",
  "packages/maef-orchestrator/src/store.ts",
  "packages/maef-orchestrator/src/service.ts",
  "packages/maef-orchestrator/src/index.ts",
  "packages/maef-gui/src/render-progress.ts",
  "plugins/maef-desktop-panel/src/core-access.ts",
  "plugins/maef-desktop-panel/src/main.ts",
  "plugins/maef-desktop-panel/src/node-fs.ts",
  "schemas/work-loop-intent.schema.json",
  "schemas/work-loop-report.schema.json",
  "assets/team-avatars/cartoon-v1/**",
  "packages/maef-cli",
  "packages/maef-cli/tests/**",
  "plugins/maef-desktop-panel/tests/**",
  "packages/maef-cli/package.json",
  "packages/maef-gui/package.json",
  "plugins/maef-desktop-panel/package.json",
  "packages/maef-gui/tests/**",
  "build/three-role-live/run-12/**",
  "build/three-role-live/run-13/**",
];

/**
 * The commands that the owner allowed the team of this round to run.
 *
 * A command of the runtime is granted as the **whole command**: the
 * runtime matches the whole text of the command and not a prefix of it, so
 * a command that carries an argument is a different command. The list is
 * therefore the exact text of every command that the roles may run, and
 * every other command is refused by the runtime.
 *
 * The list is the list of the round before, word for word: the round of
 * run-13 does not widen the command face. The two commands at the end are
 * the read only git commands of the round: `git status --short` shows the
 * files that run-12 changed and `git diff --stat` shows the size of the
 * change. No other git command is granted: a write of the version control
 * is out of the scope of every round of this project.
 */
export const APPROVED_COMMANDS = [
  "pnpm exec vitest run packages/maef-cli/tests/progress-snapshot.test.ts",
  "pnpm exec vitest run packages/maef-gui/tests/progress-view.test.ts",
  "pnpm exec vitest run plugins/maef-desktop-panel/tests/progress.test.ts",
  "pnpm exec vitest run plugins/maef-desktop-panel/tests/panel-view.test.ts",
  "pnpm exec vitest run tests/integration/work-loop-progress.test.ts",
  "pnpm exec vitest run packages/maef-cli/tests/progress-snapshot.test.ts packages/maef-gui/tests/progress-view.test.ts plugins/maef-desktop-panel/tests/progress.test.ts plugins/maef-desktop-panel/tests/panel-view.test.ts tests/integration/work-loop-progress.test.ts",
  "pnpm exec tsc -b tsconfig.build.json",
  "npm --prefix plugins/maef-desktop-panel run typecheck",
  "npm --prefix plugins/maef-desktop-panel run build",
  "git status --short",
  "git diff --stat",
];

/**
 * The grant of every role of this round.
 *
 * The grant is the split of the approved scope between the roles:
 *
 * - the Orchestrator reads the whole read only face, writes only into the
 *   evidence directory of the round and runs nothing;
 * - the Builder reads the whole read only face, writes only into the
 *   evidence directory of the round and runs the approved commands;
 * - the Guardian reads the whole read only face, writes only into the
 *   evidence directory of the round and runs the approved commands.
 *
 * The network is not granted to any role of this round.
 */
export const APPROVED_CEILING_FILES = Object.freeze([...APPROVED_READ_ONLY_FILES]);

export const ROLE_GRANTS = Object.freeze({
  orchestrator: Object.freeze({
    read: Object.freeze([...APPROVED_CEILING_FILES]),
    write: Object.freeze([...APPROVED_FILES]),
    commands: Object.freeze([]),
    network: Object.freeze([]),
  }),
  builder: Object.freeze({
    read: Object.freeze([...APPROVED_CEILING_FILES]),
    write: Object.freeze([...APPROVED_FILES]),
    commands: Object.freeze([...APPROVED_COMMANDS]),
    network: Object.freeze([]),
  }),
  guardian: Object.freeze({
    read: Object.freeze([...APPROVED_CEILING_FILES]),
    write: Object.freeze([...APPROVED_FILES]),
    commands: Object.freeze([...APPROVED_COMMANDS]),
    network: Object.freeze([]),
  }),
});

/**
 * The fixed codes of the safety problems of the run.
 *
 * A code names the problem; it never carries the text that caused it. The
 * text of an untrusted input (a broken JSON file, the message of an
 * exception of the operating system, the output of a child) may carry a
 * secret, so it is never repeated in a reason, in a step, in the evidence or
 * on the command line.
 */
export const SAFETY_CODES = {
  config_unreadable: "RUN13-CFG-001",
  config_invalid_json: "RUN13-CFG-002",
  task_input_too_long: "RUN13-CFG-004",
  credential_missing: "RUN13-CFG-003",
  env_not_isolated: "RUN13-ENV-001",
  discovery_mismatch: "RUN13-DSC-001",
  approval_missing: "RUN13-APR-001",
  approval_invalid_json: "RUN13-APR-002",
  approval_incomplete: "RUN13-APR-003",
  ledger_path: "RUN13-LED-001",
  ledger_damaged: "RUN13-LED-002",
  ledger_reserved: "RUN13-LED-003",
  ledger_write: "RUN13-LED-004",
  spawn_failed: "RUN13-SPN-001",
  spawn_no_process_id: "RUN13-SPN-002",
  spawn_enoent: "RUN13-SPN-003",
  spawn_eacces: "RUN13-SPN-004",
  spawn_async_error: "RUN13-SPN-005",
  work_loop_timeout: "RUN13-TMO-001",
  work_loop_error: "RUN13-WKL-001",
  readiness_failed: "RUN13-RDY-001",
  evidence_write: "RUN13-EVD-001",
  evidence_exists: "RUN13-EVD-002",
  path_policy: "RUN13-PATH-001",
  path_unreadable: "RUN13-PATH-002",
  installation_missing: "RUN13-INS-001",
  installation_unreadable: "RUN13-INS-002",
  installation_digest_mismatch: "RUN13-INS-003",
  internal_error: "RUN13-INT-001",
  resume_no_note: "RUN13-RSM-001",
  resume_no_run: "RUN13-RSM-002",
  resume_run_not_paused: "RUN13-RSM-003",
  resume_deadline: "RUN13-RSM-004",
  resume_store_missing: "RUN13-RSM-005",
  resume_ledger_missing: "RUN13-RSM-006",
  resume_ledger_mismatch: "RUN13-RSM-007",
  resume_refused: "RUN13-RSM-008",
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
export const RUN13_EXIT = {
  ok: 0,
  failed: 1,
  refused: 3,
};

/**
 * The names of the environment entries that the child of the runner gets.
 *
 * The list is the same idea as in the native lab: the child inherits only
 * plain system entries, so that a credential of the user or the
 * configuration of the daily service can never reach the isolated instance.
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
