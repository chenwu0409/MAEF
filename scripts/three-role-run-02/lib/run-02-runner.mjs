/**
 * The runner of the run-02 exercise.
 *
 * The runner has two modes.
 *
 * - `plan` reads the run package and reports what a real run would do. It
 *   starts no process, opens no socket, reads no credential and writes no
 *   file. This mode is the one that may run without an approval.
 * - `execute` performs the run. It refuses to start anything without an
 *   approval record of the owner, it uses the one attempt of the run only
 *   once, and it stops everything it started, also when a step fails.
 *
 * The order of the steps is fixed and is the contract of the run:
 *
 *   1. verify the run package against the fixed contract;
 *   2. read the approval record of the owner and bind it to the digest of
 *      the materials of this run and to the fixed scope;
 *   3. check that the one attempt of this run was not used yet, that the
 *      two ports of the run are free and that no earlier run of this
 *      exercise is present;
 *   4. reserve the one attempt of the run, exclusively, before anything is
 *      written and before any process starts;
 *   5. prepare the workspace outside the repository, without deleting
 *      anything;
 *   6. read the one approved credential out of the environment;
 *   7. start the isolated instance, hidden, with a random password that
 *      stays in memory;
 *   8. wait for the readiness gate of the approved model, with an absolute
 *      deadline that covers the head and the body of the answer;
 *   9. start the Core as a resident child and read back its real discovery
 *      record;
 *  10. run the work loop;
 *  11. in the `finally`: stop the work loop, the Core and the instance,
 *      verify that both ports are released, and show that the daily service
 *      of the user was not touched;
 *  12. write the evidence into a new file, with every secret removed.
 */

import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  APPROVED_CREDENTIAL_ENV,
  APPROVAL_MAX_AGE_MS,
  APPROVAL_SCOPE,
  APPROVED_TEMP_ROOT,
  ATTEMPT_LEDGER_NAME,
  CHILD_ALLOWED_SECRET_KEYS,
  CORE_PORT,
  EVIDENCE_SCHEMA,
  INSTANCE_PORT,
  LOOPBACK_HOST,
  MACHINE_ANSWER_SOURCES,
  MODEL_ID,
  NATIVE_BINARY,
  NATIVE_BINARY_SHA256,
  PROVIDER_ID,
  READINESS_POLL_MS,
  READINESS_TIMEOUT_MS,
  REQUIRED_ACCEPTED_RISKS,
  REQUIRED_DEPENDENCY_EXCEPTION,
  RUN02_EXIT,
  RUN_BUDGET,
  RUN_ID,
  RUN_REQUEST_TIMEOUT_MS,
  RUN_WALL_CLOCK_MS,
  SAFETY_CODES,
  STOP_TIMEOUT_MS,
} from "./contract.mjs";
import { auditHomeIsolation, auditRunEnv, buildRunEnv, isolatedHomeEnv } from "./env.mjs";
import {
  awaitSpawnFailure,
  isPortFree,
  listListeningPids,
  readCoreDiscovery,
  spawnErrorCode,
  startChild,
  stopChild,
  terminateChild,
  verifyNativeInstallation,
  waitForPortReleased,
} from "./lifecycle.mjs";
import { waitForModelReadiness } from "./readiness.mjs";
import { leaks, redactDeep } from "./redact.mjs";
import {
  PathPolicyError,
  attemptReserved,
  normalizePath,
  prepareWorkspace,
  reserveAttempt,
  verifyLedgerTarget,
  verifyWritableTarget,
  writeEvidenceFile,
} from "./workspace.mjs";

/** The refusal of the runner: the run may not start. */
export class RunRefused extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "RunRefused";
    this.details = details;
  }
}

/**
 * The reason of a failure that never repeats the text that caused it.
 *
 * A broken file, the message of an exception of the operating system and
 * the output of a child are untrusted: they may carry a secret. The reason
 * of a failure is therefore the fixed code of the problem, the step that
 * failed and a fixed explanation. The place can be found with the code;
 * the input is never repeated.
 */
export function safeReason(error, step = "the run") {
  const code =
    (error && typeof error.details?.code === "string" && error.details.code) ||
    (error && typeof error.code === "string" && error.code.startsWith("RUN02-") ? error.code : null) ||
    SAFETY_CODES.internal_error;
  const message = error && typeof error.message === "string" ? error.message : "";
  const safe = Boolean(error && error.details?.safe === true);
  const text = safe && message !== "" ? message : `the run stopped in the step ${step}`;
  return message.includes(code) ? text : `${code}: ${text}`;
}

/**
 * The paths of the run package.
 *
 * Everything is derived from the root of the repository, so that the runner
 * never guesses a directory of its own.
 */
export function resolveRunPaths(repoRoot) {
  const root = resolve(repoRoot);
  const packageRoot = join(root, "build", "three-role-live", RUN_ID);
  return {
    repoRoot: root,
    packageRoot,
    configFile: join(packageRoot, "config", "work-loop.config.json"),
    fixtureDir: join(packageRoot, "fixture"),
    providerConfigSource: join(packageRoot, "instance-config", "opencode.json"),
    taskInputFile: join(packageRoot, "tasks", "task-input.md"),
    planFile: join(packageRoot, "plan", `${RUN_ID}-execution-plan.md`),
    evidenceDir: join(packageRoot, "evidence"),
    runDir: join(packageRoot, "run"),
    coreDataDir: join(packageRoot, "core-data"),
    cliFile: join(root, "packages", "maef-cli", "dist", "cli.js"),
  };
}

/**
 * True when two paths name the same place.
 *
 * The comparison ignores the separator and the case, so that a configuration
 * that writes `C:/a/b` and a contract that writes `C:\a\b` are the same
 * path.
 */
function sameLocation(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const normalize = (value) => value.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return normalize(left) === normalize(right);
}

/**
 * True when a path lies inside the approved temporary root.
 */
function insideTempRoot(value) {
  if (typeof value !== "string" || value === "") return false;
  const normalize = (text) => text.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  const root = normalize(APPROVED_TEMP_ROOT);
  const target = normalize(value);
  return target === root || target.startsWith(`${root}\\`);
}

/**
 * True when two values of any shape are equal.
 *
 * The comparison is a deep one: the objects are equal when they carry the
 * same keys with the same values, whatever the order of the keys.
 */
export function deepEqual(left, right) {
  if (left === right) return true;
  if (typeof left !== typeof right) return false;
  if (left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    return left.every((entry, index) => deepEqual(entry, right[index]));
  }
  if (typeof left !== "object") return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  if (!leftKeys.every((key, index) => key === rightKeys[index])) return false;
  return leftKeys.every((key) => deepEqual(left[key], right[key]));
}

/**
 * The digest of one file.
 */
function fileDigest(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * The digest of the materials of the run.
 *
 * The digest covers the configuration, the fixture, the minimal provider
 * configuration, the task text and the plan of the run. An approval is
 * bound to this digest: a change of any of these materials makes an older
 * approval useless, because the owner approved a different set of
 * materials.
 */
export function packageDigest(paths) {
  const entries = [];
  const addFile = (label, file) => {
    if (!existsSync(file)) return;
    entries.push(`${label} ${fileDigest(file)}`);
  };
  const addTree = (label, dir) => {
    if (!existsSync(dir)) return;
    const walk = (current) => {
      for (const item of readdirSync(current, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const full = join(current, item.name);
        if (item.isDirectory()) {
          walk(full);
          continue;
        }
        entries.push(`${label}/${relative(dir, full).replace(/\\/g, "/")} ${fileDigest(full)}`);
      }
    };
    walk(dir);
  };
  addFile("config/work-loop.config.json", paths.configFile);
  addTree("fixture", paths.fixtureDir);
  addFile("instance-config/opencode.json", paths.providerConfigSource);
  addFile("tasks/task-input.md", paths.taskInputFile);
  addFile(`plan/${RUN_ID}-execution-plan.md`, paths.planFile);
  return createHash("sha256").update(entries.join("\n"), "utf8").digest("hex");
}

/**
 * The fixed scope of the run.
 *
 * Every value is a decision that was written down before the run. The
 * approval of the owner has to name exactly these facts: an approval of a
 * wider scope is not an approval of this run.
 */
export function fixedScopeFacts(paths, config) {
  void paths;
  return {
    provider_id: PROVIDER_ID,
    model_id: MODEL_ID,
    budget: RUN_BUDGET,
    wall_clock_ms: RUN_WALL_CLOCK_MS,
    request_timeout_ms: RUN_REQUEST_TIMEOUT_MS,
    deny_all: true,
    allowed_instruction_sources: "empty",
    instruction_sources: [],
    host: LOOPBACK_HOST,
    instance_port: INSTANCE_PORT,
    core_port: CORE_PORT,
    approved_temp_root: normalizePath(APPROVED_TEMP_ROOT),
    project_dir: normalizePath(config?.project_dir ?? join(APPROVED_TEMP_ROOT, "project")),
    instance_data_dir: normalizePath(join(APPROVED_TEMP_ROOT, "instance-data")),
    provider_config_path: normalizePath(
      config?.provider_config_path ?? join(APPROVED_TEMP_ROOT, "instance-data", "config", "opencode", "opencode.json"),
    ),
    native_binary: normalizePath(NATIVE_BINARY),
    native_binary_sha256: NATIVE_BINARY_SHA256,
    accepted_dependency_exception: REQUIRED_DEPENDENCY_EXCEPTION,
  };
}

/**
 * Verify the run package.
 *
 * The check is static: it reads the configuration and the files of the
 * package and reports every deviation from the contract. It starts nothing.
 */
export function validatePackage(paths) {
  const problems = [];
  let config = null;
  if (!existsSync(paths.configFile)) {
    problems.push(`the configuration of the run is missing (${SAFETY_CODES.config_unreadable})`);
  } else {
    try {
      config = JSON.parse(readFileSync(paths.configFile, "utf8"));
    } catch {
      // The message of the parser is not repeated: it carries a fragment of
      // the file that was read.
      problems.push(
        `the configuration of the run is not valid JSON (${SAFETY_CODES.config_invalid_json})`,
      );
    }
  }
  if (config !== null) {
    if (typeof config !== "object" || Array.isArray(config)) {
      problems.push("the configuration of the run is not an object");
      config = null;
    }
  }
  if (config !== null) {
    if (config.provider_id !== PROVIDER_ID) {
      problems.push("the configuration does not name the approved provider");
    }
    if (config.model_id !== MODEL_ID) {
      problems.push("the configuration does not name the approved model");
    }
    const scope = config.scope ?? {};
    if (scope.provider_id !== undefined && scope.provider_id !== config.provider_id) {
      problems.push("the derived provider of the scope conflicts with the chosen provider");
    }
    if (scope.model_id !== undefined && scope.model_id !== config.model_id) {
      problems.push("the derived model of the scope conflicts with the chosen model");
    }
    if (scope.budget !== RUN_BUDGET) {
      problems.push(`the configuration does not fix the budget of the run at ${RUN_BUDGET}`);
    }
    if (scope.wall_clock_ms !== RUN_WALL_CLOCK_MS) {
      problems.push(`the configuration does not fix the wall clock of the run at ${RUN_WALL_CLOCK_MS}`);
    }
    if (scope.request_timeout_ms !== RUN_REQUEST_TIMEOUT_MS) {
      problems.push(
        `the configuration does not fix the request timeout of the run at ${RUN_REQUEST_TIMEOUT_MS}`,
      );
    }
    if (scope.deny_all !== true) {
      problems.push("the configuration does not deny every action of the roles");
    }
    if (scope.allowed_instruction_sources !== "empty") {
      problems.push("the run does not refuse every external instruction source");
    }
    if (!Array.isArray(scope.instruction_sources) || scope.instruction_sources.length !== 0) {
      problems.push("the run declares an external instruction source");
    }
    if (config.core_store_id !== undefined || config.core_epoch !== undefined) {
      problems.push("the configuration carries an identity of the Core that was written by hand");
    }
    if (config.password_env !== "OPENCODE_PASSWORD") {
      problems.push("the configuration does not read the password of the instance from the environment");
    }
    if (config.base_url !== `http://${LOOPBACK_HOST}:${INSTANCE_PORT}`) {
      problems.push("the configuration does not address the isolated instance of the contract");
    }
    if (!sameLocation(scope.native_binary_path, NATIVE_BINARY)) {
      problems.push("the configuration does not name the installation of the runtime of the contract");
    }
    if (scope.native_binary_sha256 !== NATIVE_BINARY_SHA256) {
      problems.push("the configuration does not carry the digest of the installation of the contract");
    }
    for (const name of ["project_dir", "provider_config_path"]) {
      const value = config[name];
      if (!insideTempRoot(value)) {
        problems.push(`the ${name} of the configuration is not inside the approved temporary root`);
      }
    }
    if (scope.global_config_dir !== undefined && !insideTempRoot(scope.global_config_dir)) {
      problems.push("the configuration directory of the scope is not inside the approved temporary root");
    }
  }
  for (const name of ["fixtureDir", "providerConfigSource", "taskInputFile", "planFile"]) {
    if (!existsSync(paths[name])) problems.push(`the package is missing its ${name}`);
  }
  return { ok: problems.length === 0, problems, config };
}

/**
 * The plan of the run.
 *
 * The plan lists every step of the real run with the command that performs
 * it. It is the same list that the execution follows, so the plan cannot
 * drift away from the runner. It also prints the digest of the materials
 * and the fixed scope, so that the owner of the run can write an approval
 * that is bound to them.
 */
export function planRun(paths) {
  const verdict = validatePackage(paths);
  const digest = packageDigest(paths);
  const scopeFacts = fixedScopeFacts(paths, verdict.config);
  const steps = [
    {
      name: "verify_package",
      detail:
        "read the configuration and the files of the package; refuse every deviation from the fixed budget, the fixed timeout, the deny-all policy, the model, the ports and the paths",
    },
    {
      name: "read_approval",
      detail:
        "read the approval record of the owner; it has to be an approval of a human, it has to name the digest of these materials and it has to carry the whole fixed scope",
    },
    {
      name: "verify_installation",
      detail:
        "read the bytes of the installation of the runtime and compare their digest with the digest that the contract fixes, before the first write and before the first process; a missing, an unreadable or a different installation starts nothing and writes nothing",
    },
    {
      name: "check_attempt",
      detail:
        "verify the chain of the paths of the ledger before the first write: the approved temporary root and its ancestors, the directory of the ledger and the file of the ledger have to be free of links and the ledger must not be a damaged record; refuse to start when the one attempt of this run was already reserved, and never delete or reset the ledger",
    },
    {
      name: "check_ports",
      detail: `refuse to start when the port ${INSTANCE_PORT} or the port ${CORE_PORT} is taken; never end a foreign process`,
    },
    {
      name: "check_ownership",
      detail:
        "refuse to start when an earlier run of this exercise is present; an earlier directory is kept, never deleted",
    },
    {
      name: "reserve_attempt",
      detail: "create the ledger of the one attempt of this run, exclusively, before anything is written",
    },
    {
      name: "prepare_workspace",
      detail:
        "copy the synthetic fixture and the minimal provider configuration into the approved temporary root; nothing is deleted",
    },
    {
      name: "read_credential",
      detail: `read ${APPROVED_CREDENTIAL_ENV} from the process environment; no other route is tried and no value is printed`,
    },
    {
      name: "start_instance",
      detail: `start ${NATIVE_BINARY} hidden, with its own data, configuration, state and cache directories and a random password that stays in memory; the receiver of the failure of the spawn is installed before the process id is read, a start that fails is a recorded failure and never an unhandled error`,
    },
    {
      name: "readiness_gate",
      detail: `ask the instance for its catalogue with the Basic credential until the approved model ${PROVIDER_ID}/${MODEL_ID} is active and enabled; an absolute deadline covers the head and the body of the answer and a redirect is refused`,
    },
    {
      name: "start_core",
      detail: "start the Core as a resident child of the runner and read back its real discovery record",
    },
    {
      name: "run_work_loop",
      detail:
        "run the work loop of the configuration; the host refuses the run before the first prompt when a check fails; a timeout stays a timeout, whatever the child does afterwards",
    },
    {
      name: "stop_and_verify",
      detail: `stop the work loop, the Core and the instance separately and verify that the ports ${CORE_PORT} and ${INSTANCE_PORT} are released; the daily service of the user is never touched`,
    },
    {
      name: "write_evidence",
      detail: "write the evidence of the run into a new file; an existing evidence file is never overwritten",
    },
  ];
  return {
    ok: verdict.ok,
    problems: verdict.problems,
    steps,
    config: verdict.config,
    package_digest: digest,
    scope_facts: scopeFacts,
    required_accepted_risks: [...REQUIRED_ACCEPTED_RISKS],
    required_dependency_exception: REQUIRED_DEPENDENCY_EXCEPTION,
  };
}

/**
 * Read the approval record of the owner.
 *
 * The record is refused when it is missing, when it does not approve the
 * scope of run-02, when it is not the approval of a human, when it is
 * incomplete, when it is older than a day, when it expired, when it was
 * written for other materials or when it carries another scope than the
 * fixed one. The record also has to name the limited dependency risk of
 * this run: the runner only checks that the record of the owner names it,
 * it does not change the gate of the dependencies and it does not sign the
 * exception itself. The runner never writes such a record itself.
 */
export function readApproval(
  file,
  { now = () => Date.now(), scopeFacts = null, packageDigest: expectedDigest = null } = {},
) {
  /** A refusal of the approval: a fixed text and the fixed code of the problem. */
  const refuse = (message, code = SAFETY_CODES.approval_incomplete) =>
    new RunRefused(`${message} (${code})`, { code, safe: true });
  if (typeof file !== "string" || file === "") {
    throw new RunRefused(
      `the run has no approval record; the owner has to approve it in writing first (${SAFETY_CODES.approval_missing})`,
      { code: SAFETY_CODES.approval_missing, safe: true },
    );
  }
  if (!existsSync(file)) {
    throw new RunRefused(
      `the approval record of the run does not exist (${SAFETY_CODES.approval_missing})`,
      { code: SAFETY_CODES.approval_missing, safe: true },
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // The message of the parser is not repeated: it carries a fragment of
    // the file that was read, and the file is untrusted.
    throw new RunRefused(
      `the approval record of the run is not valid JSON (${SAFETY_CODES.approval_invalid_json})`,
      { code: SAFETY_CODES.approval_invalid_json, safe: true },
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw refuse("the approval record of the run is not an object");
  }
  if (parsed.scope !== APPROVAL_SCOPE) {
    throw refuse(`the approval record does not approve the scope of ${APPROVAL_SCOPE}`);
  }
  if (parsed.status !== "approved") {
    // The value of the status is not echoed: the record is untrusted text
    // and a refusal never repeats what it read.
    throw refuse("the approval record of the run is not an approval");
  }
  if (typeof parsed.approved_by !== "string" || parsed.approved_by.trim() === "") {
    throw refuse("the approval record does not name the person who approved the run");
  }
  if (typeof parsed.approved_at !== "string" || parsed.approved_at.trim() === "") {
    throw refuse("the approval record does not carry the time of the approval");
  }
  const approvedAt = Date.parse(parsed.approved_at);
  if (!Number.isFinite(approvedAt)) {
    throw refuse("the time of the approval is not a date");
  }
  const current = now();
  if (approvedAt > current + 60_000) {
    throw refuse("the time of the approval lies in the future");
  }
  if (current - approvedAt > APPROVAL_MAX_AGE_MS) {
    throw refuse("the approval record of the run is older than a day");
  }
  if (typeof parsed.expires_at !== "string" || parsed.expires_at.trim() === "") {
    throw refuse("the approval record does not carry an expiry");
  }
  const expiry = Date.parse(parsed.expires_at);
  if (!Number.isFinite(expiry)) {
    throw refuse("the expiry of the approval record is not a date");
  }
  if (expiry <= current) {
    throw refuse("the approval record of the run has expired");
  }
  if (typeof parsed.answer_source !== "string" || parsed.answer_source.trim() === "") {
    throw refuse("the approval record does not name the source of the answer of the owner");
  }
  if (MACHINE_ANSWER_SOURCES.includes(parsed.answer_source.trim().toLowerCase())) {
    throw refuse(
      "the approval record does not carry an answer of a human; the source of the answer is a machine",
    );
  }
  if (typeof parsed.package_digest !== "string" || parsed.package_digest.trim() === "") {
    throw refuse("the approval record does not carry the digest of the materials of the run");
  }
  if (typeof expectedDigest === "string" && expectedDigest !== "") {
    if (parsed.package_digest.trim().toLowerCase() !== expectedDigest.trim().toLowerCase()) {
      throw refuse(
        "the approval record was written for other materials of the run; it does not approve these materials",
      );
    }
  }
  if (scopeFacts !== null) {
    if (parsed.scope_facts === undefined || parsed.scope_facts === null) {
      throw refuse("the approval record does not carry the scope of the run");
    }
    if (!deepEqual(parsed.scope_facts, scopeFacts)) {
      throw refuse("the scope of the approval record is not the fixed scope of this run");
    }
  }
  if (!Array.isArray(parsed.accepted_risks) || parsed.accepted_risks.length === 0) {
    throw refuse("the approval record does not carry the risks that the owner accepts");
  }
  const accepted = parsed.accepted_risks.filter((entry) => typeof entry === "string");
  if (accepted.length !== parsed.accepted_risks.length) {
    throw refuse("the approval record carries a risk that is not named by a name");
  }
  const unknown = accepted.filter((entry) => !REQUIRED_ACCEPTED_RISKS.includes(entry));
  if (unknown.length > 0) {
    // The names that the record carries are not echoed: the record is
    // untrusted text and a refusal never repeats what it read.
    throw refuse("the approval record accepts a risk that this run does not name");
  }
  const missing = REQUIRED_ACCEPTED_RISKS.filter((entry) => !accepted.includes(entry));
  if (missing.length > 0) {
    throw refuse(
      `the approval record does not accept the risk ${missing.join(", ")} of this run`,
    );
  }
  // The limited dependency risk of this run is a clause of the approval in
  // its own right: the gate of the dependencies is red, and the owner has
  // to accept that risk in writing. The runner only checks that the record
  // of the owner names it; it does not change the gate and it does not sign
  // the exception itself.
  if (parsed.accepted_dependency_exception !== REQUIRED_DEPENDENCY_EXCEPTION) {
    throw refuse(
      `the approval record does not accept the limited dependency risk ${REQUIRED_DEPENDENCY_EXCEPTION} of this run`,
    );
  }
  return parsed;
}

/**
 * Run a child until it exits.
 *
 * The output is collected, the deadline is hard and a child that outlives
 * the deadline is stopped and reported as a timeout. The child settles
 * **once**: when it exits, the timer is cleared and the listeners are
 * removed, so that a process that already exited is never ended by a timer
 * of the past. After a timeout the runner waits for the real exit of the
 * child and says so when the exit did not arrive.
 */
export function runChildToCompletion({
  started,
  timeoutMs,
  now = () => Date.now(),
  killImpl,
  aliveImpl,
  birthTimeImpl,
  exitWaitMs = STOP_TIMEOUT_MS,
}) {
  const stdout = { text: "" };
  const stderr = { text: "" };
  const child = started?.child;
  const onStdout = (chunk) => {
    stdout.text += String(chunk);
  };
  const onStderr = (chunk) => {
    stderr.text += String(chunk);
  };
  child?.stdout?.on?.("data", onStdout);
  child?.stderr?.on?.("data", onStderr);
  const deadline = now() + timeoutMs;
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let exitTimer = null;
    // The fact of the timeout is **irreversible**. Once the deadline has
    // passed, the run has failed on the wall clock, whatever the child does
    // afterwards: an exit with the code 0 after the deadline is the exit of
    // the cleanup, not a success of the work loop.
    let timedOut = false;
    const cleanup = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      if (exitTimer !== null) {
        clearTimeout(exitTimer);
        exitTimer = null;
      }
      child?.removeListener?.("exit", onExit);
      child?.removeListener?.("error", onError);
      child?.stdout?.removeListener?.("data", onStdout);
      child?.stderr?.removeListener?.("data", onStderr);
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ ...result, stdout: stdout.text, stderr: stderr.text });
    };
    const onExit = (code, signal) => {
      // The exit only says whether the child is gone. It never clears the
      // timeout and it never turns a timed out run into a successful one.
      // An exit that arrives **after** the deadline is a timeout as well:
      // the run failed on the wall clock, whatever the code of the exit is.
      if (now() >= deadline) timedOut = true;
      finish({ code, signal, timedOut, exitConfirmed: true, stopped: null });
    };
    const onError = () => {
      // The message of the failure is not repeated: the fixed code of the
      // spawn failure is enough to find the place.
      finish({
        code: null,
        signal: null,
        error: started?.spawnErrorCode ?? SAFETY_CODES.work_loop_error,
        timedOut,
        exitConfirmed: false,
        stopped: null,
      });
    };
    child?.once?.("exit", onExit);
    child?.once?.("error", onError);
    timer = setInterval(() => {
      if (now() < deadline) return;
      clearInterval(timer);
      timer = null;
      timedOut = true;
      const stopped = terminateChild({ started, killImpl, aliveImpl, birthTimeImpl });
      exitTimer = setTimeout(() => {
        finish({
          code: null,
          signal: null,
          timedOut: true,
          exitConfirmed: false,
          stopped,
        });
      }, exitWaitMs);
      if (typeof exitTimer.unref === "function") exitTimer.unref();
    }, 200);
    if (typeof timer.unref === "function") timer.unref();
  });
}

/**
 * Check that this exercise is not already owned by an earlier round.
 *
 * The check is a reading: nothing is removed. A directory of an earlier
 * round that is not empty is a refusal, because the native library, the
 * ledger and the evidence of that round are evidence and not rubbish.
 */
export function checkOwnership({ paths, projectDir, instanceDataDir }) {
  const problems = [];
  for (const target of [paths.runDir, paths.evidenceDir, paths.coreDataDir]) {
    const verdict = verifyWritableTarget(target, { label: `the output target ${target}` });
    if (!verdict.ok) problems.push(verdict.reason);
  }
  for (const target of [paths.runDir, paths.coreDataDir, projectDir, instanceDataDir]) {
    if (!existsSync(target)) continue;
    let entries = [];
    try {
      entries = readdirSync(target);
    } catch {
      entries = [];
    }
    if (entries.length > 0) {
      problems.push(
        `the directory ${target} of an earlier round is not empty; the run does not delete it and does not run on top of it`,
      );
    }
  }
  return { ok: problems.length === 0, problems };
}

/**
 * Execute the run.
 *
 * The function returns the evidence of the run. Every expected failure is a
 * returned result with `ok: false` and a reason; only a programming error is
 * thrown.
 */
export async function executeRun({
  paths,
  env = {},
  approvalFile,
  deps = {},
}) {
  const {
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    fetchImpl = globalThis.fetch,
    spawnImpl = spawn,
    killImpl,
    aliveImpl,
    birthTimeImpl,
    execFileImpl,
    portFree = isPortFree,
    waitPortReleased = waitForPortReleased,
    readinessTimeoutMs = READINESS_TIMEOUT_MS,
    readinessPollMs = READINESS_POLL_MS,
    wallClockMs = null,
    exitWaitMs = STOP_TIMEOUT_MS,
    spawnFailureWaitMs = 2000,
  } = deps;

  const startedAtMs = now();
  const startedAt = new Date(startedAtMs).toISOString();
  const steps = [];
  const secrets = [];
  // The step that is running. It is the part of a failure that is safe to
  // report: it names where the run stopped, never what it read.
  let currentStep = "verify_package";
  const record = (name, ok, detail) => {
    currentStep = name;
    steps.push({ name, ok, detail });
    return ok;
  };
  const refusal = (name, reason) => {
    record(name, false, reason);
    return {
      ok: false,
      refused: true,
      reason,
      steps: redactDeep(steps, secrets),
      evidence: null,
      file: null,
    };
  };
  /**
   * Start one process of the run.
   *
   * A start that fails is a **recorded** failure, not an exception of the
   * runner: the step is marked as failed with the fixed code of the
   * failure, the run enters its `finally` and the processes that it did
   * start are stopped. The failure of a spawn arrives asynchronously in
   * Node, so the runner waits a bounded moment for it before it reports.
   */
  const startPhase = async (name, options) => {
    let started = null;
    try {
      started = startChild(options);
    } catch (error) {
      const reason = `the process could not be started (${spawnErrorCode(error)})`;
      record(name, false, reason);
      throw new RunRefused(reason, { code: spawnErrorCode(error), safe: true });
    }
    if (started.startFailed) {
      const outcome = await awaitSpawnFailure(started, { waitMs: spawnFailureWaitMs });
      const reason = `the process did not start (${outcome.code})`;
      record(name, false, reason);
      throw new RunRefused(reason, { code: outcome.code, safe: true });
    }
    return started;
  };

  const verdict = validatePackage(paths);
  if (!verdict.ok) {
    return refusal("verify_package", verdict.problems.join("; "));
  }
  record("verify_package", true, "the package matches the fixed contract of the run");

  const digest = packageDigest(paths);
  const scopeFacts = fixedScopeFacts(paths, verdict.config);
  let approval = null;
  try {
    approval = readApproval(approvalFile, { now, scopeFacts, packageDigest: digest });
  } catch (error) {
    return refusal("read_approval", safeReason(error, "read_approval"));
  }
  record(
    "read_approval",
    true,
    `the run is approved by ${approval.approved_by} for the materials ${digest.slice(0, 12)}`,
  );

  const config = verdict.config;
  const workspaceRoot = deps.workspaceRoot ?? APPROVED_TEMP_ROOT;

  // The installation of the runtime is verified **before** the first write
  // and before the first process. The configuration of the run carries a
  // digest, but a configuration is a text that a hand wrote: only the bytes
  // of the installation say which binary would really run. A missing, an
  // unreadable or a different installation starts nothing and writes
  // nothing.
  const installation = verifyNativeInstallation({
    path: NATIVE_BINARY,
    expectedSha256: NATIVE_BINARY_SHA256,
    digestImpl: deps.digestImpl,
    statImpl: deps.statImpl,
  });
  if (!installation.ok) {
    return refusal("verify_installation", installation.reason);
  }
  record(
    "verify_installation",
    true,
    "the installation of the runtime has the digest that the contract fixes",
  );

  const projectDir = deps.projectDir ? resolve(deps.projectDir) : resolve(config.project_dir);
  const instanceDataDir = deps.instanceDataDir ?? join(workspaceRoot, "instance-data");
  const ledgerDir = deps.ledgerDir ?? join(workspaceRoot, "attempt-ledger");

  // The chain of the ledger is checked **before** the first write of the
  // run: the approved root, its ancestors, the directory of the ledger and
  // the file of the ledger. A root or a ledger that is a link would send
  // the write outside of the place that the owner approved.
  const ledgerVerdict = verifyLedgerTarget({
    root: workspaceRoot,
    dir: ledgerDir,
    name: ATTEMPT_LEDGER_NAME,
  });
  if (!ledgerVerdict.ok) {
    return refusal("check_attempt", `${ledgerVerdict.reason} (${ledgerVerdict.code})`);
  }
  if (attemptReserved({ dir: ledgerDir, name: ATTEMPT_LEDGER_NAME })) {
    return refusal(
      "check_attempt",
      `the one attempt of this run was already reserved; the run is not repeated (${SAFETY_CODES.ledger_reserved})`,
    );
  }
  record("check_attempt", true, "the one attempt of this run was not used yet");

  for (const port of [INSTANCE_PORT, CORE_PORT]) {
    if (!(await portFree(port, LOOPBACK_HOST))) {
      return refusal(
        "check_ports",
        `the port ${port} of the run is already taken; the run does not end a foreign process`,
      );
    }
  }
  record("check_ports", true, `the ports ${INSTANCE_PORT} and ${CORE_PORT} are free`);

  const ownership = checkOwnership({ paths, projectDir, instanceDataDir });
  if (!ownership.ok) {
    return refusal("check_ownership", ownership.problems.join("; "));
  }
  record("check_ownership", true, "no earlier run of this exercise owns the targets of this run");

  try {
    reserveAttempt({
      root: workspaceRoot,
      dir: ledgerDir,
      name: ATTEMPT_LEDGER_NAME,
      payload: {
        scope: APPROVAL_SCOPE,
        package_digest: digest,
        approved_by: approval.approved_by,
        approved_at: approval.approved_at,
        reserved_at: startedAt,
        accepted_risks: [...REQUIRED_ACCEPTED_RISKS],
        accepted_dependency_exception: REQUIRED_DEPENDENCY_EXCEPTION,
      },
    });
  } catch (error) {
    return refusal("reserve_attempt", safeReason(error, "reserve_attempt"));
  }
  record("reserve_attempt", true, "the one attempt of this run is reserved before anything is started");

  let instance = null;
  let core = null;
  let workLoopChild = null;
  let userServiceBefore = [];
  let userServiceAfter = [];
  let discovery = null;
  let readiness = null;
  let workLoop = null;
  let failure = null;

  try {
    try {
      prepareWorkspace({
        root: workspaceRoot,
        projectDir,
        instanceDataDir,
        fixtureDir: paths.fixtureDir,
        providerConfigSource: paths.providerConfigSource,
      });
      record("prepare_workspace", true, "the workspace of the run is ready outside the repository");
    } catch (error) {
      // The message of the exception is not repeated: the fixed code of
      // the problem and the step are enough to find the place.
      record("prepare_workspace", false, safeReason(error, "prepare_workspace"));
      throw error;
    }

    userServiceBefore = await listListeningPids(28894, execFileImpl);

    const credential = env[APPROVED_CREDENTIAL_ENV];
    if (typeof credential !== "string" || credential.trim() === "") {
      const reason = `the approved credential is not in the environment; no other route is tried (${SAFETY_CODES.credential_missing})`;
      record("read_credential", false, reason);
      throw new RunRefused(reason, { code: SAFETY_CODES.credential_missing, safe: true });
    }
    secrets.push(credential);
    record("read_credential", true, `the approved credential ${APPROVED_CREDENTIAL_ENV} is present`);

    const password = randomBytes(24).toString("hex");
    secrets.push(password);

    // The home of the isolated instance is a directory of the run: the
    // runtime of OpenCode 2.3.0 looks for the configuration, the plugins
    // and the skills of the user in places that are relative to the home
    // directory of the user, and the run approves none of them.
    const isolatedHome = join(instanceDataDir, "home");
    const homeEnv = isolatedHomeEnv(isolatedHome);

    const instanceEnv = buildRunEnv(env, {
      XDG_DATA_HOME: join(instanceDataDir, "data"),
      XDG_CONFIG_HOME: join(instanceDataDir, "config"),
      XDG_STATE_HOME: join(instanceDataDir, "state"),
      XDG_CACHE_HOME: join(instanceDataDir, "cache"),
      OPENCODE_CONFIG_DIR: join(instanceDataDir, "config", "opencode"),
      OPENCODE_DB: join(instanceDataDir, "opencode.db"),
      OPENCODE_FILEWATCHER_DISABLE: "1",
      OPENCODE_CONFIG_PROJECT_DISABLE: "1",
      OPENCODE_DISABLE_AUTOUPDATE: "1",
      OPENCODE_DISABLE_FFF: "1",
      OPENCODE_PASSWORD: password,
      [APPROVED_CREDENTIAL_ENV]: credential,
      ...homeEnv,
    });
    const envProblems = [
      ...auditRunEnv(instanceEnv, CHILD_ALLOWED_SECRET_KEYS),
      ...auditHomeIsolation(instanceEnv, isolatedHome),
    ];
    if (envProblems.length > 0) {
      const reason = `the environment of the instance is not isolated: ${envProblems.join("; ")} (${SAFETY_CODES.env_not_isolated})`;
      record("check_instance_env", false, reason);
      throw new RunRefused(reason, { code: SAFETY_CODES.env_not_isolated, safe: true });
    }
    record("check_instance_env", true, "the environment of the instance carries no entry of the user");

    instance = await startPhase("start_instance", {
      command: NATIVE_BINARY,
      args: ["serve", "--hostname", LOOPBACK_HOST, "--port", String(INSTANCE_PORT)],
      env: instanceEnv,
      cwd: projectDir,
      spawnImpl,
      now,
      birthTimeImpl,
    });
    record("start_instance", true, `the isolated instance runs as the process ${instance.pid}`);

    try {
      readiness = await waitForModelReadiness({
        baseUrl: `http://${LOOPBACK_HOST}:${INSTANCE_PORT}`,
        password,
        directory: projectDir,
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
        timeoutMs: readinessTimeoutMs,
        pollMs: readinessPollMs,
        fetchImpl,
        now,
        sleep,
      });
    } catch (error) {
      // The message of the failure is not repeated: the fixed code of the
      // problem and the step are enough to find the place.
      record("readiness_gate", false, safeReason(error, "readiness_gate"));
      throw error;
    }
    record(
      "readiness_gate",
      true,
      `the instance offered the approved model after ${readiness.attempts} attempt(s)`,
    );

    const coreEnv = buildRunEnv(env, {
      MAEF_OPENCODE_URL: `http://${LOOPBACK_HOST}:${INSTANCE_PORT}`,
      MAEF_OPENCODE_PASSWORD: password,
      OPENCODE_PASSWORD: password,
      [APPROVED_CREDENTIAL_ENV]: credential,
      ...homeEnv,
    });
    const coreEnvProblems = [
      ...auditRunEnv(coreEnv, CHILD_ALLOWED_SECRET_KEYS),
      ...auditHomeIsolation(coreEnv, isolatedHome),
    ];
    if (coreEnvProblems.length > 0) {
      const reason = `the environment of the Core is not isolated: ${coreEnvProblems.join("; ")} (${SAFETY_CODES.env_not_isolated})`;
      record("check_core_env", false, reason);
      throw new RunRefused(reason, { code: SAFETY_CODES.env_not_isolated, safe: true });
    }
    core = await startPhase("start_core", {
      command: process.execPath,
      args: [
        paths.cliFile,
        "core",
        "start",
        "--data-dir",
        paths.coreDataDir,
        "--run-dir",
        paths.runDir,
        "--allowed-root",
        projectDir,
        "--port",
        String(CORE_PORT),
      ],
      env: coreEnv,
      cwd: paths.repoRoot,
      spawnImpl,
      now,
      birthTimeImpl,
    });
    record("start_core", true, `the Core runs as the resident process ${core.pid}`);

    const discoveryDeadline = now() + readinessTimeoutMs;
    for (;;) {
      try {
        discovery = readCoreDiscovery(paths.runDir);
        break;
      } catch (error) {
        if (now() >= discoveryDeadline) {
          // The message of the failure is not repeated: the fixed code of
          // the problem and the step are enough to find the place.
          record("read_core_discovery", false, safeReason(error, "read_core_discovery"));
          throw error;
        }
        await sleep(200);
      }
    }
    if (Number(discovery.pid) !== core.pid || Number(discovery.port) !== CORE_PORT) {
      const reason = `the discovery record of the Core does not belong to the process of this run (${SAFETY_CODES.discovery_mismatch})`;
      record("read_core_discovery", false, reason);
      throw new RunRefused(reason, { code: SAFETY_CODES.discovery_mismatch, safe: true });
    }
    record(
      "read_core_discovery",
      true,
      `the Core wrote the identity ${discovery.storeId}/${discovery.executionEpoch} for the process ${discovery.pid}`,
    );

    const wallClock = Number(wallClockMs ?? config?.scope?.wall_clock_ms ?? RUN_WALL_CLOCK_MS);
    workLoopChild = await startPhase("run_work_loop", {
      command: process.execPath,
      args: [paths.cliFile, "work-loop", "start", "--config", paths.configFile],
      env: {
        ...coreEnv,
        MAEF_FRAMEWORK_INTERNAL: "1",
      },
      cwd: paths.repoRoot,
      spawnImpl,
      now,
      birthTimeImpl,
    });
    workLoop = await runChildToCompletion({
      started: workLoopChild,
      timeoutMs: wallClock,
      now,
      killImpl,
      aliveImpl,
      birthTimeImpl,
      exitWaitMs,
    });
    const workLoopOk = workLoop.code === 0 && !workLoop.timedOut;
    record(
      "run_work_loop",
      workLoopOk,
      `the work loop exited with the code ${
        workLoop.timedOut ? "timeout" : String(workLoop.code)
      }${workLoop.timedOut && workLoop.exitConfirmed === false ? " without a confirmed exit" : ""}`,
    );
  } catch (error) {
    // The message of an exception of the operating system is not repeated:
    // the fixed code of the problem and the step that failed are enough.
    failure = safeReason(error, currentStep);
  } finally {
    // Every child of the run is stopped on its own. A failure of one
    // cleanup never skips the cleanup of another one and never skips the
    // evidence of the run.
    for (const child of [
      { what: "work_loop", started: workLoopChild },
      { what: "core", started: core },
      { what: "instance", started: instance },
    ]) {
      if (child.started === null) continue;
      try {
        const result = await stopChild({
          started: child.started,
          killImpl,
          aliveImpl,
          birthTimeImpl,
          waitMs: STOP_TIMEOUT_MS,
          now,
        });
        record(`stop_${child.what}`, result.stopped, result.reason);
      } catch (error) {
        // The message of the exception is not repeated: the fixed code of
        // the problem and the step are enough to find the place.
        record(`stop_${child.what}`, false, safeReason(error, `stop_${child.what}`));
      }
    }
    const corePort = await waitPortReleased({
      port: CORE_PORT,
      host: LOOPBACK_HOST,
      timeoutMs: STOP_TIMEOUT_MS,
      now,
      sleep,
    });
    record("verify_core_port", corePort.released, `the port ${CORE_PORT} is released`);
    const instancePort = await waitPortReleased({
      port: INSTANCE_PORT,
      host: LOOPBACK_HOST,
      timeoutMs: STOP_TIMEOUT_MS,
      now,
      sleep,
    });
    record("verify_instance_port", instancePort.released, `the port ${INSTANCE_PORT} is released`);
    try {
      userServiceAfter = await listListeningPids(28894, execFileImpl);
    } catch {
      userServiceAfter = [];
    }
    const same =
      userServiceBefore.length > 0 &&
      userServiceBefore.length === userServiceAfter.length &&
      userServiceBefore.every((pid) => userServiceAfter.includes(pid));
    record(
      "verify_user_service",
      userServiceBefore.length === 0 ? true : same,
      userServiceBefore.length === 0
        ? "the daily service of the user was not observed before the run"
        : `the daily service of the user still listens with the same process ids (${userServiceAfter.join(", ") || "none"})`,
    );
  }

  const endedAt = new Date(now()).toISOString();
  const evidence = {
    schema: EVIDENCE_SCHEMA,
    started_at: startedAt,
    ended_at: endedAt,
    ok: failure === null && steps.every((step) => step.ok),
    failure,
    approval: approval
      ? {
          approved_by: approval.approved_by,
          scope: approval.scope,
          status: approval.status,
          approved_at: approval.approved_at,
          expires_at: approval.expires_at,
          answer_source: approval.answer_source,
          package_digest: approval.package_digest,
          accepted_risks: [...REQUIRED_ACCEPTED_RISKS],
          accepted_dependency_exception: REQUIRED_DEPENDENCY_EXCEPTION,
        }
      : null,
    model: { provider_id: PROVIDER_ID, model_id: MODEL_ID },
    discovery: discovery
      ? { store_id: discovery.storeId, execution_epoch: discovery.executionEpoch, pid: discovery.pid, port: discovery.port }
      : null,
    readiness: readiness ? { attempts: readiness.attempts } : null,
    work_loop: workLoop
      ? {
          exit_code: workLoop.code,
          timed_out: workLoop.timedOut,
          exit_confirmed: workLoop.exitConfirmed ?? null,
          error: workLoop.error ?? null,
          stdout: workLoop.stdout,
          stderr: workLoop.stderr,
        }
      : null,
    user_service: { before: userServiceBefore, after: userServiceAfter },
    steps,
  };

  // Every exit of the runner is redacted: the steps, the reason, the
  // messages of the children and the payload itself.
  const redacted = redactDeep(evidence, secrets);
  const text = JSON.stringify(redacted);
  if (leaks(text, secrets)) {
    const reason = "the evidence of the run carries a secret; it is not written";
    const safeSteps = redactDeep(steps, secrets);
    const safeText = JSON.stringify(safeSteps);
    return {
      ok: false,
      refused: true,
      reason,
      steps: leaks(safeText, secrets) ? [] : safeSteps,
      evidence: null,
      file: null,
    };
  }

  let file = null;
  try {
    const stamp = endedAt.replace(/[:.]/g, "-");
    file = writeEvidenceFile({
      dir: paths.evidenceDir,
      name: `${RUN_ID}-execution-${stamp}.json`,
      payload: redacted,
    });
  } catch (error) {
    // The message of the operating system is not repeated: the fixed code
    // of the problem and the step are enough to find the place.
    const reason = safeReason(error, "write_evidence");
    record("write_evidence", false, reason);
    return {
      ok: false,
      refused: false,
      reason,
      steps: redactDeep(steps, secrets),
      evidence: redacted,
      file: null,
    };
  }
  record("write_evidence", true, `the evidence of the run is written in ${file}`);
  return {
    ok: redacted.ok,
    refused: false,
    reason: redacted.failure,
    steps: redactDeep(steps, secrets),
    evidence: redacted,
    file,
  };
}

/** The exit code of a result of the runner. */
export function exitCodeOf(result) {
  if (!result) return RUN02_EXIT.failed;
  if (result.refused) return RUN02_EXIT.refused;
  return result.ok ? RUN02_EXIT.ok : RUN02_EXIT.failed;
}

export { PathPolicyError };
