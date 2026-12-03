/**
 * The runner of the run-13 execution.
 *
 * The runner of this round runs the three roles with **tools** on the real
 * repository for the second time, but it does not change any product code:
 * the round is a review and closure round over the change that run-12
 * delivered. The safety properties of the earlier rounds are kept:
 *
 * - the run refuses to start anything without an approval record of the
 *   owner, and the record is bound to the digest of the materials and to
 *   the fixed scope of this round;
 * - the one attempt of the round is reserved **before** the first write and
 *   before the first process, and the ledger is never removed;
 * - a refusal that happens **before** the attempt is reserved does not
 *   consume the attempt: a missing credential is not an attempt of the
 *   round, it is a gate that stops the round before it starts;
 * - the bytes of the installation of the runtime are verified against the
 *   digest that the contract fixes;
 * - the credential of the provider is read from the environment of the
 *   runner and handed to the children through their environment only;
 * - the environment of every child is built from scratch;
 * - the three children are stopped in the `finally`, and the ports of the
 *   run have to be released afterwards;
 * - the evidence is written into a new file, and it is not written when it
 *   carries a secret.
 *
 * The runner never writes an approval record and never signs one. It never
 * decides the order of the roles either: the order of the round is forced
 * by the gates of the protocol, and the runner only executes the decisions
 * of the Orchestrator.
 *
 * The third mode of the runner is the **resume**: it mounts the same
 * session store and the same ledger of the run again, with the same run
 * id, hands the words of the owner back to the Orchestrator as a `note`,
 * and goes on. It never runs a finished step a second time and it never
 * consumes the attempt of the round a second time.
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  APPROVED_CEILING_FILES,
  APPROVED_COMMANDS,
  APPROVED_CREDENTIAL_ENV,
  APPROVED_FILES,
  APPROVED_TEMP_ROOT,
  APPROVAL_MAX_AGE_MS,
  APPROVAL_SCOPE,
  ATTEMPT_LEDGER_NAME,
  CHILD_ALLOWED_SECRET_KEYS,
  CORE_PORT,
  EVIDENCE_SCHEMA,
  INSTANCE_PORT,
  INSTRUCTION_FILE_NAME,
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
  ROLE_GRANTS,
  RUN13_EXIT,
  RUN_BUDGET,
  RUN_ID,
  RUN_REQUEST_TIMEOUT_MS,
  RUN_WALL_CLOCK_MS,
  SAFETY_CODES,
  STOP_TIMEOUT_MS,
  TASK_INPUT_MAX_CHARS,
  USER_SERVICE_PORT,
} from "./contract-13.mjs";
import {
  auditHomeIsolation,
  auditRunEnv,
  buildRunEnv,
  isolatedHomeEnv,
} from "../../three-role-run-02/lib/env.mjs";
import {
  awaitSpawnFailure,
  isPortFree,
  listListeningPids,
  readCoreDiscovery,
  spawnErrorCode,
  startChild,
  stopChild,
  verifyNativeInstallation,
  waitForPortReleased,
} from "../../three-role-run-02/lib/lifecycle.mjs";
import { waitForModelReadiness } from "../../three-role-run-02/lib/readiness.mjs";
import { leaks, redactDeep } from "../../three-role-run-02/lib/redact.mjs";
import {
  PathPolicyError,
  normalizePath,
  reserveAttempt,
  verifyWritableTarget,
  writeEvidenceFile,
} from "../../three-role-run-02/lib/workspace.mjs";
import {
  deepEqual,
  runChildToCompletion,
  safeReason,
} from "../../three-role-run-02/lib/run-02-runner.mjs";

/** The refusal of the runner: the run may not start. */
export class RunRefused extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "RunRefused";
    this.details = details;
  }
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
    providerConfigSource: join(packageRoot, "instance-config", "opencode.json"),
    taskInputFile: join(packageRoot, "tasks", "task-input.md"),
    planFile: join(packageRoot, "plan", `${RUN_ID}-execution-plan.md`),
    evidenceDir: join(packageRoot, "evidence"),
    runDir: join(packageRoot, "run"),
    coreDataDir: join(packageRoot, "core-data"),
    cliFile: join(root, "packages", "maef-cli", "dist", "cli.js"),
  };
}

/** The digest of one file. */
function fileDigest(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * The digest of the materials of the run.
 *
 * The digest covers the configuration, the minimal provider configuration,
 * the task text and the plan of the run. An approval is bound to this
 * digest: a change of any of these materials makes an older approval
 * useless, because the owner approved a different set of materials.
 *
 * The algorithm is the algorithm of the run-12, word for word; only the
 * path of the plan changes.
 */
export function packageDigest(paths) {
  const entries = [];
  const addFile = (label, file) => {
    if (!existsSync(file)) return;
    entries.push(`${label} ${fileDigest(file)}`);
  };
  addFile("config/work-loop.config.json", paths.configFile);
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
  void config;
  return {
    provider_id: PROVIDER_ID,
    model_id: MODEL_ID,
    budget: RUN_BUDGET,
    wall_clock_ms: RUN_WALL_CLOCK_MS,
    request_timeout_ms: RUN_REQUEST_TIMEOUT_MS,
    deny_all: false,
    allowed_instruction_sources: "empty",
    instruction_sources: [],
    hold_instruction_file: true,
    host: LOOPBACK_HOST,
    instance_port: INSTANCE_PORT,
    core_port: CORE_PORT,
    approved_temp_root: normalizePath(APPROVED_TEMP_ROOT),
    project_dir: normalizePath(paths.repoRoot),
    instance_data_dir: normalizePath(join(APPROVED_TEMP_ROOT, "instance-data")),
    provider_config_path: normalizePath(
      join(APPROVED_TEMP_ROOT, "instance-data", "config", "opencode", "opencode.json"),
    ),
    native_binary: normalizePath(NATIVE_BINARY),
    native_binary_sha256: NATIVE_BINARY_SHA256,
    files: [...APPROVED_CEILING_FILES],
    write_files: [...APPROVED_FILES],
    commands: [...APPROVED_COMMANDS],
    roles: {
      orchestrator: { ...ROLE_GRANTS.orchestrator },
      builder: { ...ROLE_GRANTS.builder },
      guardian: { ...ROLE_GRANTS.guardian },
    },
    accepted_dependency_exception: REQUIRED_DEPENDENCY_EXCEPTION,
  };
}

/**
 * The instruction file of the runtime that the run holds for its duration.
 *
 * The check of the instruction sources of MAEF refuses every run whose
 * project directory holds the instruction file of the runtime: the file is
 * never approved by a run, not even at the root of the repository of the
 * product. The repository of this round holds that file, so the run would
 * be refused before its first dispatch. The owner of this run approved the
 * **hold** of that file: the file is moved out of the repository for the
 * duration of the run and is put back, byte for byte, in the `finally` of
 * the run. The roles therefore work in the real repository and receive no
 * instruction source that nobody approved.
 */
export function instructionFileOf(paths) {
  return join(paths.repoRoot, INSTRUCTION_FILE_NAME);
}

/** The place where the held instruction file waits for the end of the run. */
export function holdPathOf(workspaceRoot) {
  return join(workspaceRoot, "held-instruction-file", INSTRUCTION_FILE_NAME);
}

/**
 * Move the instruction file of the repository out of the way.
 *
 * The repository and the temporary root of the run are often on two
 * volumes, and the system refuses a rename across volumes. The file is
 * therefore **copied**, the copy is compared with the original, and only a
 * copy that has the content of the original is allowed to replace it: the
 * original is removed only after the copy was verified.
 *
 * The function is idempotent in the direction that matters: a file that is
 * not there is not an error, and a file that is already held is not taken
 * twice. The digest of the file is returned, so that the run can prove
 * that the file it puts back is the file it took.
 */
export function holdInstructionFile({ paths, workspaceRoot }) {
  const source = instructionFileOf(paths);
  const target = holdPathOf(workspaceRoot);
  if (!existsSync(source)) {
    return {
      held: false,
      source,
      target,
      digest: null,
      reason: "the repository holds no instruction file",
    };
  }
  const digest = fileDigest(source);
  mkdirSync(join(workspaceRoot, "held-instruction-file"), { recursive: true });
  if (existsSync(target)) {
    return {
      held: true,
      source,
      target,
      digest,
      reason: "the instruction file was already held by this run",
    };
  }
  copyFileSync(source, target);
  const copied = fileDigest(target);
  if (copied !== digest) {
    // The copy is not the file: the original stays where it is and the copy
    // is removed. Nothing is lost and the run refuses to continue.
    try {
      unlinkSync(target);
    } catch {
      // The copy is left where it is; it is a file of the temporary root
      // and it does not change the repository.
    }
    return {
      held: false,
      source,
      target,
      digest,
      reason:
        "the copy of the instruction file does not have its content; the original was not touched",
    };
  }
  unlinkSync(source);
  return { held: true, source, target, digest, reason: "the instruction file was held for the run" };
}

/**
 * Put the instruction file of the repository back.
 *
 * The file is put back only when it was taken by this run and only when it
 * is not there any more. The digest is compared before and after, so that a
 * file that was changed while it was held is reported instead of being
 * overwritten.
 */
export function restoreInstructionFile({ paths, workspaceRoot, digest }) {
  const source = instructionFileOf(paths);
  const target = holdPathOf(workspaceRoot);
  if (!existsSync(target)) {
    return { restored: false, source, reason: "no instruction file was held" };
  }
  if (existsSync(source)) {
    return {
      restored: false,
      source,
      reason: "the repository holds an instruction file again; the held one was not put back",
    };
  }
  if (digest !== null && digest !== undefined) {
    const current = fileDigest(target);
    if (current !== digest) {
      return {
        restored: false,
        source,
        reason: "the held instruction file does not have the content it had; it was not put back",
      };
    }
  }
  copyFileSync(target, source);
  const restored = fileDigest(source);
  if (restored !== fileDigest(target)) {
    return {
      restored: false,
      source,
      reason: "the restored instruction file does not have the content of the held one",
    };
  }
  try {
    unlinkSync(target);
  } catch {
    // The copy stays in the temporary root; the repository holds the file
    // again and the run says so.
  }
  return { restored: true, source, reason: "the instruction file is back" };
}

/**
 * Verify the run package.
 *
 * The check is static: it reads the configuration and the files of the
 * package and reports every deviation from the contract. It starts nothing.
 *
 * The configuration of the round is the **single source** of the scope: the
 * contract is compared with it, word for word, for the files, for the
 * commands, for the grants of the three roles, for the budget, for the wall
 * clock and for the request timeout. A configuration that widened the scope
 * is refused, and a contract that does not match the configuration is
 * refused as well: neither of them may drift away from the other.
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
  if (config !== null && (typeof config !== "object" || Array.isArray(config))) {
    problems.push("the configuration of the run is not an object");
    config = null;
  }

  if (config !== null) {
    if (config.provider_id !== PROVIDER_ID) {
      problems.push("the configuration does not name the approved provider");
    }
    if (config.model_id !== MODEL_ID) {
      problems.push("the configuration does not name the approved model");
    }
    const scope = config.scope ?? {};
    if (scope.budget !== RUN_BUDGET) {
      problems.push(`the configuration does not fix the budget of the run at ${RUN_BUDGET}`);
    }
    if (scope.wall_clock_ms !== RUN_WALL_CLOCK_MS) {
      problems.push(
        `the configuration does not fix the wall clock of the run at ${RUN_WALL_CLOCK_MS}`,
      );
    }
    if (scope.request_timeout_ms !== RUN_REQUEST_TIMEOUT_MS) {
      problems.push(
        `the configuration does not fix the request timeout of the run at ${RUN_REQUEST_TIMEOUT_MS}`,
      );
    }
    // The run of this round runs the roles with tools: the scope may not
    // deny everything and the roles may not get the complete deny.
    if (scope.deny_all !== false) {
      problems.push("the configuration does not open the tools of the roles");
    }
    if (scope.allowed_instruction_sources !== "empty") {
      problems.push("the run does not approve any instruction source");
    }
    if (!Array.isArray(scope.instruction_sources) || scope.instruction_sources.length !== 0) {
      problems.push("the run approves an instruction source that it may not approve");
    }
    if (scope.hold_instruction_file !== true) {
      problems.push("the run does not hold the instruction file of the repository");
    }
    if (scope.provider_id !== undefined && scope.provider_id !== config.provider_id) {
      problems.push("the derived provider of the scope conflicts with the chosen provider");
    }
    if (scope.model_id !== undefined && scope.model_id !== config.model_id) {
      problems.push("the derived model of the scope conflicts with the chosen model");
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
    // The working directory of the roles is the repository itself.
    if (normalizePath(config.project_dir ?? "") !== normalizePath(paths.repoRoot)) {
      problems.push("the configuration does not work in the repository of the run");
    }
    if (normalizePath(scope.directory ?? "") !== normalizePath(paths.repoRoot)) {
      problems.push("the scope does not name the repository of the run as its directory");
    }
    if (normalizePath(config.run_dir ?? "") !== normalizePath(paths.runDir)) {
      problems.push("the configuration does not use the run directory of this round");
    }
    if (normalizePath(config.schema_dir ?? "") !== normalizePath(join(paths.repoRoot, "schemas"))) {
      problems.push("the configuration does not use the schemas of the repository");
    }
    if (normalizePath(config.policy_dir ?? "") !== normalizePath(join(paths.repoRoot, "policies"))) {
      problems.push("the configuration does not use the normative asset of the repository");
    }
    if (!sameLocation(scope.native_binary_path, NATIVE_BINARY)) {
      problems.push("the configuration does not name the installation of the runtime of the contract");
    }
    if (scope.native_binary_sha256 !== NATIVE_BINARY_SHA256) {
      problems.push("the configuration does not carry the digest of the installation of the contract");
    }
    if (!insideTempRoot(scope.global_config_dir)) {
      problems.push("the configuration directory of the scope is not inside the approved temporary root");
    }
    if (!insideTempRoot(config.provider_config_path)) {
      problems.push("the provider configuration of the run is not inside the approved temporary root");
    }
    // The grant of every role is the split of the approved scope that the
    // owner approved: a run that grants more is refused before it starts.
    const policy = config.policy ?? {};
    if (!deepEqual([...(policy.files ?? [])], [...APPROVED_CEILING_FILES])) {
      problems.push("the files of the policy of the run are not the files that were approved");
    }
    if (!deepEqual([...(policy.commands ?? [])], [...APPROVED_COMMANDS])) {
      problems.push("the commands of the policy of the run are not the commands that were approved");
    }
    if (!Array.isArray(policy.network) || policy.network.length !== 0) {
      problems.push("the policy of the run grants a host");
    }
    if (!deepEqual(policy.roles ?? {}, {
      orchestrator: { ...ROLE_GRANTS.orchestrator },
      builder: { ...ROLE_GRANTS.builder },
      guardian: { ...ROLE_GRANTS.guardian },
    })) {
      problems.push("the grants of the roles are not the grants that were approved");
    }
    const declared = scope.instruction_sources;
    if (!Array.isArray(declared) || declared.length !== 0) {
      problems.push("the instruction sources of the scope are not the ones that were read");
    }
    if (typeof config.task_input !== "string" || config.task_input.trim() === "") {
      problems.push("the configuration carries no task text");
    } else if (existsSync(paths.taskInputFile)) {
      // The task text of the configuration and the task text of the file
      // are the same text. The check makes the file the one source: a
      // configuration that carries another text is refused.
      const taskFile = readFileSync(paths.taskInputFile, "utf8");
      if (config.task_input !== taskFile) {
        problems.push("the task text of the configuration is not the task text of the file");
      }
      // The host sends the task to the roles inside the contract envelope
      // of the runtime, and the envelope accepts a `task_input` of at most
      // 20000 characters. The length is therefore checked here, before
      // anything is started.
      if (taskFile.length > TASK_INPUT_MAX_CHARS) {
        problems.push(
          `the task book is ${taskFile.length} characters long and the contract of the host accepts at most ${TASK_INPUT_MAX_CHARS} (${SAFETY_CODES.task_input_too_long})`,
        );
      }
    }
  }

  return { ok: problems.length === 0, problems, config };
}

/**
 * Read the approval record of the owner.
 *
 * The record is refused when it is missing, when it is not an approval,
 * when it does not name a human answer source, when it is older than a day
 * or already expired, when it was written for other materials of the run,
 * when its scope is not the fixed scope of this run, when it does not
 * accept exactly the risks that this run names, or when it does not name
 * the limited dependency risk of this run.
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
    throw refuse("the approval record accepts a risk that this run does not name");
  }
  const missing = REQUIRED_ACCEPTED_RISKS.filter((entry) => !accepted.includes(entry));
  if (missing.length > 0) {
    throw refuse(`the approval record does not accept the risk ${missing.join(", ")} of this run`);
  }
  if (parsed.accepted_dependency_exception !== REQUIRED_DEPENDENCY_EXCEPTION) {
    throw refuse(
      `the approval record does not accept the limited dependency risk ${REQUIRED_DEPENDENCY_EXCEPTION} of this run`,
    );
  }
  return parsed;
}

/**
 * The plan of the run.
 *
 * The plan reads the package and prints what a real run would do. It starts
 * no process, opens no socket, reads no credential and writes no file.
 */
export function planRun(paths) {
  const verdict = validatePackage(paths);
  const digest = packageDigest(paths);
  return {
    ok: verdict.ok,
    run_id: RUN_ID,
    problems: verdict.problems,
    package_digest: digest,
    scope_facts: fixedScopeFacts(paths, verdict.config),
    approval_scope: APPROVAL_SCOPE,
    attempt_ledger: join(APPROVED_TEMP_ROOT, "attempt-ledger", ATTEMPT_LEDGER_NAME),
    evidence_dir: paths.evidenceDir,
    steps: [
      "verify the package against the fixed contract of this round",
      "read the approval record of the owner and bind it to the digest and to the scope",
      "verify the bytes of the installation of the runtime",
      "read the one approved credential out of the environment and refuse the round without it",
      "check that the one attempt of this round is unused and that the two ports are free",
      "reserve the one attempt, exclusively",
      "prepare the isolated instance data of the run outside the repository",
      "hold the instruction file of the repository for the duration of the run",
      "start the isolated instance, hidden, with a random password that stays in memory",
      "wait for the readiness gate of the approved model",
      "start the Core as a resident child and read back its discovery record",
      "run the work loop with the per role permissions of this round",
      "in the finally: put the instruction file back, stop the work loop, the Core and the instance and verify the ports",
      "write the evidence into a new file, with every secret removed",
      "export the dumps of the ledger of the run into the evidence directory",
    ],
    resume_steps: [
      "verify the package against the fixed contract of this round",
      "read the approval record of the owner and bind it to the digest and to the scope",
      "verify the bytes of the installation of the runtime",
      "read the one approved credential out of the environment and refuse the resume without it",
      "read the ledger of the attempt: the attempt of this round has to be reserved already, and it is never reserved twice",
      "mount the same session store and the same ledger of the run, with the same run id",
      "check that the run waits for a human and that its wall clock is not over",
      "hold the instruction file of the repository for the duration of the resume",
      "start the isolated instance again on the same data and wait for the readiness gate",
      "start the Core again on the same data",
      "hand the words of the owner to the Orchestrator as a note of a controlled resume",
      "go on with the run: the finished steps are not run again",
      "in the finally: put the instruction file back, stop the Core and the instance and verify the ports",
      "write the evidence into a new file, with every secret removed",
      "export the dumps of the ledger of the run into the evidence directory",
    ],
  };
}

/** True when two paths name the same place. */
function sameLocation(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const normalize = (value) => value.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return normalize(left) === normalize(right);
}

/** True when a path lies inside the approved temporary root. */
function insideTempRoot(value) {
  if (typeof value !== "string" || value === "") return false;
  const normalize = (text) => text.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  const root = normalize(APPROVED_TEMP_ROOT);
  const target = normalize(value);
  return target === root || target.startsWith(`${root}\\`);
}

/**
 * Check that no earlier round owns the targets of this run.
 *
 * The directories of this round have to be free: an earlier directory is
 * **kept**, never deleted, and this run does not run on top of it. The
 * repository itself is never a target of the run and is not checked here:
 * the roles work in it.
 *
 * The evidence directory is the one exception, and it is a narrow one: a
 * **refusal record** of an earlier attempt of this round (a file that is
 * not an execution evidence) does not block the round, because a gate that
 * stopped the round before it started is not an attempt of the round. An
 * execution evidence of an earlier attempt of this round does block it:
 * the round is never run twice.
 */
export function checkOwnership({ paths, instanceDataDir }) {
  const problems = [];
  for (const target of [paths.runDir, paths.coreDataDir]) {
    const verdict = verifyWritableTarget(target, { label: `the output target ${target}` });
    if (!verdict.ok) problems.push(verdict.reason);
    if (existsSync(target)) {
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
  }
  const verdict = verifyWritableTarget(paths.evidenceDir, {
    label: `the output target ${paths.evidenceDir}`,
  });
  if (!verdict.ok) problems.push(verdict.reason);
  if (existsSync(paths.evidenceDir)) {
    let entries = [];
    try {
      entries = readdirSync(paths.evidenceDir);
    } catch {
      entries = [];
    }
    const executions = entries.filter((name) => name.startsWith(`${RUN_ID}-execution-`));
    if (executions.length > 0) {
      problems.push(
        `the evidence of an earlier attempt of this round is in ${paths.evidenceDir}; the round is not run twice`,
      );
    }
  }
  if (existsSync(instanceDataDir)) {
    problems.push(
      `the directory ${instanceDataDir} of an earlier round exists; the run does not delete it and does not run on top of it`,
    );
  }
  return { ok: problems.length === 0, problems };
}

/**
 * Prepare the isolated data of the run.
 *
 * The working directory of the roles is the repository and is **not**
 * touched here: the run only creates the data of the isolated instance,
 * outside the repository, and it never deletes anything.
 */
export function prepareInstanceData({ root, instanceDataDir, providerConfigSource }) {
  const resolvedRoot = resolve(root);
  const instanceConfigDir = join(instanceDataDir, "config", "opencode");
  const homeDir = join(instanceDataDir, "home");
  for (const target of [instanceDataDir, instanceConfigDir, homeDir]) {
    if (!isInside(resolvedRoot, resolve(target))) {
      throw new PathPolicyError(
        "the data of the run is not inside the approved temporary root",
        { target, code: SAFETY_CODES.path_policy },
      );
    }
    const verdict = verifyWritableTarget(target, { label: "the directory of the run" });
    if (!verdict.ok) {
      throw new PathPolicyError(verdict.reason, { target, code: verdict.code });
    }
  }
  mkdirSync(instanceConfigDir, { recursive: true });
  mkdirSync(homeDir, { recursive: true });
  copyFileSync(providerConfigSource, join(instanceConfigDir, "opencode.json"));
  return { instanceDataDir: resolve(instanceDataDir), instanceConfigDir };
}

/** True when a target lies inside a root. */
function isInside(root, target) {
  const normalizedRoot = resolve(root).replace(/[\\/]+$/, "").toLowerCase();
  const normalizedTarget = resolve(target).replace(/[\\/]+$/, "").toLowerCase();
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(`${normalizedRoot}\\`);
}

/**
 * Read the ledger of the one attempt of this round.
 *
 * The ledger of a round is read, never written and never reset here. A
 * ledger that is missing, that is damaged or that describes another round
 * is a refusal: the runner never guesses what happened.
 */
export function readAttemptLedger({ dir, name }) {
  const file = join(dir, name);
  if (!existsSync(file)) {
    return { ok: false, present: false, payload: null, file, reason: null, code: null };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {
      ok: false,
      present: true,
      payload: null,
      file,
      reason:
        "the ledger of the attempt is damaged; the run does not delete it and does not reset it",
      code: SAFETY_CODES.ledger_damaged,
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      present: true,
      payload: null,
      file,
      reason:
        "the ledger of the attempt is damaged; the run does not delete it and does not reset it",
      code: SAFETY_CODES.ledger_damaged,
    };
  }
  if (parsed.scope !== APPROVAL_SCOPE) {
    return {
      ok: false,
      present: true,
      payload: parsed,
      file,
      reason: "the ledger of the attempt describes another round; it is never used for this round",
      code: SAFETY_CODES.ledger_damaged,
    };
  }
  return { ok: true, present: true, payload: parsed, file, reason: null, code: null };
}

/**
 * Open the ledger of a run for reading.
 *
 * The driver of SQLite is loaded only when it is really needed: the plan
 * of the run reads no ledger and starts no driver.
 */
async function openLedger(dbFile) {
  const { DatabaseSync } = await import("node:sqlite");
  try {
    return new DatabaseSync(dbFile, { readOnly: true });
  } catch {
    return new DatabaseSync(dbFile);
  }
}

/**
 * The dumps of the ledger of the run.
 *
 * The dumps are the plain rows of the tables of the ledger of the run: they
 * are a view of what the run wrote and nothing else. They are written with
 * the redaction of the runner, and a dump that would carry a secret is not
 * written at all.
 */
const DUMP_TABLES = Object.freeze([
  ["dump-runs.json", "work_loop_runs"],
  ["dump-sessions.json", "work_loop_sessions"],
  ["dump-dispatches.json", "work_loop_dispatches"],
  ["dump-reports.json", "work_loop_reports"],
  ["dump-intents.json", "work_loop_intents"],
  ["dump-pauses.json", "work_loop_pauses"],
  ["dump-events.json", "work_loop_events"],
]);

export async function exportDumps({ dbFile, dir, secrets = [] }) {
  const written = [];
  const problems = [];
  if (!existsSync(dbFile)) {
    return { written, problems: ["the ledger of the run does not exist"], ok: false };
  }
  mkdirSync(dir, { recursive: true });
  let db = null;
  try {
    db = await openLedger(dbFile);
  } catch {
    return { written, problems: ["the ledger of the run could not be opened"], ok: false };
  }
  try {
    for (const [name, table] of DUMP_TABLES) {
      let rows = [];
      try {
        rows = db.prepare(`SELECT * FROM ${table}`).all();
      } catch {
        rows = [];
      }
      const payload = redactDeep(rows, secrets);
      const text = `${JSON.stringify(payload, null, 2)}\n`;
      if (leaks(text, secrets)) {
        problems.push(`the dump ${name} carries a secret; it is not written`);
        continue;
      }
      writeFileSync(join(dir, name), text, { encoding: "utf8" });
      written.push(name);
    }
  } finally {
    try {
      db.close();
    } catch {
      // The file of the ledger is closed by the operating system when the
      // process ends; a failure of the close changes nothing.
    }
  }
  return { written, problems, ok: problems.length === 0 };
}

/**
 * The baseline of the files of the repository, for the check of the write
 * face of the round.
 *
 * The scan is a scan of the **moments** of the files: the runner compares
 * the moments before and after the run and names the files that changed
 * outside the write face of the round. The directories of the tools
 * (`node_modules`, `dist`, `.git`) are not scanned: they are the output of
 * the build and not a part of the scope.
 */
const SCAN_SKIP_DIRS = new Set([".git", "node_modules", "dist", ".maef", ".venv", ".cache"]);

export function snapshotFiles(root, skipPrefixes = []) {
  const map = new Map();
  const walk = (dir) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      const rel = relative(root, full).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        if (SCAN_SKIP_DIRS.has(entry.name)) continue;
        if (skipPrefixes.some((prefix) => rel === prefix || rel.startsWith(`${prefix}/`))) {
          continue;
        }
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        map.set(rel, statSync(full).mtimeMs);
      } catch {
        // A file that cannot be inspected is not a file of the scope.
      }
    }
  };
  walk(resolve(root));
  return map;
}

/**
 * Compare the moments before and after the run.
 *
 * The write face of the round is the evidence directory of the round. A
 * file that changed outside of it is a breach of the scope and is named
 * here. The artifacts of the build (`*.tsbuildinfo`) are named apart: they
 * are the output of the commands that the owner approved and not a change
 * of the product.
 */
export function compareFiles(before, after, { writeFacePrefixes = [], buildArtifacts = [] } = {}) {
  const changed = [];
  for (const [file, moment] of after) {
    const previous = before.get(file);
    if (previous !== undefined && previous === moment) continue;
    changed.push(file);
  }
  const insideWriteFace = [];
  const artifacts = [];
  const outside = [];
  for (const file of changed) {
    if (writeFacePrefixes.some((prefix) => file === prefix || file.startsWith(`${prefix}/`))) {
      insideWriteFace.push(file);
      continue;
    }
    if (buildArtifacts.some((suffix) => file.endsWith(suffix))) {
      artifacts.push(file);
      continue;
    }
    outside.push(file);
  }
  return { changed, insideWriteFace, artifacts, outside };
}

/**
 * The shared body of the two modes that start processes.
 *
 * The function returns the evidence of the run. Every expected failure is a
 * returned result with `ok: false` and a reason; only a programming error is
 * thrown.
 */
async function runWithInstances({ paths, env, approvalFile, deps, mode, note, onBeforeRun }) {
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
    exitWaitMs = STOP_TIMEOUT_MS,
    spawnFailureWaitMs = 2000,
  } = deps;

  const startedAtMs = now();
  const startedAt = new Date(startedAtMs).toISOString();
  const steps = [];
  const secrets = [];
  let currentStep = "verify_package";
  const record = (name, ok, detail) => {
    currentStep = name;
    steps.push({ name, ok, detail });
    return ok;
  };
  const refuse = (name, reason, extra = {}) => {
    record(name, false, reason);
    return {
      ok: false,
      refused: true,
      reason,
      code: extra.code ?? null,
      steps: redactDeep(steps, secrets),
      evidence: null,
      file: null,
      dumps: [],
    };
  };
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
    return refuse("verify_package", verdict.problems.join("; "));
  }
  record("verify_package", true, "the package matches the fixed contract of this round");

  const digest = packageDigest(paths);
  const scopeFacts = fixedScopeFacts(paths, verdict.config);
  let approval = null;
  try {
    approval = readApproval(approvalFile, { now, scopeFacts, packageDigest: digest });
  } catch (error) {
    return refuse("read_approval", safeReason(error, "read_approval"));
  }
  record(
    "read_approval",
    true,
    `the run is approved by ${approval.approved_by} for the materials ${digest.slice(0, 12)}`,
  );

  const config = verdict.config;
  const workspaceRoot = deps.workspaceRoot ?? APPROVED_TEMP_ROOT;
  const instanceDataDir = deps.instanceDataDir ?? join(workspaceRoot, "instance-data");
  const ledgerDir = deps.ledgerDir ?? join(workspaceRoot, "attempt-ledger");

  const installation = verifyNativeInstallation({
    path: NATIVE_BINARY,
    expectedSha256: NATIVE_BINARY_SHA256,
    digestImpl: deps.digestImpl,
    statImpl: deps.statImpl,
  });
  if (!installation.ok) {
    return refuse("verify_installation", installation.reason);
  }
  record(
    "verify_installation",
    true,
    "the installation of the runtime has the digest that the contract fixes",
  );

  // The credential is read **before** the attempt of the round is
  // reserved: a gate that stops the round before it starts does not spend
  // the one attempt of the round, and the owner may run the round again
  // once the environment carries the credential.
  const credential = env[APPROVED_CREDENTIAL_ENV];
  if (typeof credential !== "string" || credential.trim() === "") {
    const reason = `the approved credential is not in the environment; no other route is tried (${SAFETY_CODES.credential_missing})`;
    const refusal = refuse("read_credential", reason, { code: SAFETY_CODES.credential_missing });
    const evidence = {
      schema: EVIDENCE_SCHEMA,
      mode,
      started_at: startedAt,
      ended_at: new Date(now()).toISOString(),
      ok: false,
      refused: true,
      reason,
      code: SAFETY_CODES.credential_missing,
      credential_env: APPROVED_CREDENTIAL_ENV,
      package_digest: digest,
      approval: approval
        ? {
            approved_by: approval.approved_by,
            scope: approval.scope,
            status: approval.status,
            approved_at: approval.approved_at,
            expires_at: approval.expires_at,
            package_digest: approval.package_digest,
          }
        : null,
      attempt_ledger: join(ledgerDir, ATTEMPT_LEDGER_NAME),
      attempt_consumed: false,
      steps: refusal.steps,
    };
    return {
      ...refusal,
      evidence,
      file: writeRefusalRecord({ paths, evidence }),
    };
  }
  secrets.push(credential);
  record("read_credential", true, `the approved credential ${APPROVED_CREDENTIAL_ENV} is present`);

  const before = snapshotFiles(paths.repoRoot, [
    "build/three-role-live/run-13/run",
    "build/three-role-live/run-13/core-data",
    "build/three-role-live/run-13/evidence",
  ]);

  /**
   * The check of the write face of the round.
   *
   * The function compares the moments of the files before and after the
   * work of the roles and names the files that changed outside the write
   * face of the round. It is called by the mode itself, right before the
   * evidence is written, so that the evidence carries the verdict.
   */
  const verifyWriteFace = () => {
    const after = snapshotFiles(paths.repoRoot, [
      "build/three-role-live/run-13/run",
      "build/three-role-live/run-13/core-data",
      "build/three-role-live/run-13/evidence",
    ]);
    const face = compareFiles(before, after, {
      writeFacePrefixes: ["build/three-role-live/run-13/evidence"],
      buildArtifacts: [".tsbuildinfo"],
    });
    record(
      "verify_write_face",
      face.outside.length === 0,
      face.outside.length === 0
        ? `every file that changed is inside the write face of the round (${face.insideWriteFace.length} file(s) in the evidence directory)`
        : `the files that changed outside the write face of the round: ${face.outside.join(", ")}`,
    );
    return face;
  };

  const outcome = await onBeforeRun({
    paths,
    config,
    approval,
    digest,
    scopeFacts,
    workspaceRoot,
    instanceDataDir,
    ledgerDir,
    env,
    credential,
    secrets,
    record,
    refuse,
    startPhase,
    verifyWriteFace,
    now,
    sleep,
    fetchImpl,
    spawnImpl,
    killImpl,
    aliveImpl,
    birthTimeImpl,
    execFileImpl,
    portFree,
    waitPortReleased,
    readinessTimeoutMs,
    readinessPollMs,
    exitWaitMs,
  });

  return outcome;
}

/**
 * Write the record of a refusal that happened before the run started.
 *
 * The record is a new file of the evidence directory of the round and it
 * never replaces another file. It carries no secret: the runner removes
 * every secret from every value before it writes.
 */
export function writeRefusalRecord({ paths, evidence }) {
  const stamp = String(evidence.ended_at ?? new Date().toISOString()).replace(/[:.]/g, "-");
  const names = [`${RUN_ID}-credential-refusal.json`, `${RUN_ID}-refusal-${stamp}.json`];
  for (const name of names) {
    try {
      return writeEvidenceFile({ dir: paths.evidenceDir, name, payload: evidence });
    } catch {
      // The file may exist already or the directory may not be writable; the
      // next name is tried and the refusal is reported on the command line
      // in any case.
    }
  }
  return null;
}

/**
 * Execute the run.
 *
 * The run is one attempt: it reserves the ledger of the attempt, it starts
 * the isolated instance and the Core, it runs the work loop with the
 * permissions of the round, and it writes the evidence of what happened.
 */
export async function executeRun({ paths, env = {}, approvalFile, deps = {} }) {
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
    exitWaitMs = STOP_TIMEOUT_MS,
  } = deps;

  return runWithInstances({
    paths,
    env,
    approvalFile,
    deps,
    mode: "run",
    note: "",
    onBeforeRun: async (ctx) => {
      const {
        config,
        approval,
        digest,
        workspaceRoot,
        instanceDataDir,
        ledgerDir,
        env: baseEnv,
        credential,
        secrets,
        record,
        refuse,
        startPhase,
      } = ctx;

      // The one attempt of the round: it has to be free, and it is
      // reserved before the first write and before the first process.
      const ledger = readAttemptLedger({ dir: ledgerDir, name: ATTEMPT_LEDGER_NAME });
      if (!ledger.ok && ledger.present) {
        return refuse("check_attempt", `${ledger.reason} (${ledger.code})`);
      }
      if (ledger.present) {
        return refuse(
          "check_attempt",
          `the one attempt of this run was already reserved; the run is not repeated (${SAFETY_CODES.ledger_reserved})`,
          { code: SAFETY_CODES.ledger_reserved },
        );
      }
      record("check_attempt", true, "the one attempt of this run was not used yet");

      for (const port of [INSTANCE_PORT, CORE_PORT]) {
        if (!(await portFree(port, LOOPBACK_HOST))) {
          return refuse(
            "check_ports",
            `the port ${port} of the run is already taken; the run does not end a foreign process`,
          );
        }
      }
      record("check_ports", true, `the ports ${INSTANCE_PORT} and ${CORE_PORT} are free`);

      const ownership = checkOwnership({ paths, instanceDataDir });
      if (!ownership.ok) {
        return refuse("check_ownership", ownership.problems.join("; "));
      }
      record("check_ownership", true, "no earlier round owns the targets of this run");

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
            reserved_at: new Date(now()).toISOString(),
            accepted_risks: [...REQUIRED_ACCEPTED_RISKS],
            accepted_dependency_exception: REQUIRED_DEPENDENCY_EXCEPTION,
          },
        });
      } catch (error) {
        return refuse("reserve_attempt", safeReason(error, "reserve_attempt"));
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
      let heldInstruction = null;

      try {
        try {
          prepareInstanceData({
            root: workspaceRoot,
            instanceDataDir,
            providerConfigSource: paths.providerConfigSource,
          });
          record(
            "prepare_workspace",
            true,
            "the data of the isolated instance is ready outside the repository",
          );
        } catch (error) {
          record("prepare_workspace", false, safeReason(error, "prepare_workspace"));
          throw error;
        }

        // The instruction file of the runtime is held before the instance
        // is started. The check of the instruction sources of MAEF refuses
        // every run whose project directory holds that file, and the owner
        // of this run approved the hold of it: the file leaves the
        // repository for the duration of the run and comes back byte for
        // byte in the `finally`.
        try {
          heldInstruction = holdInstructionFile({ paths, workspaceRoot });
          record(
            "hold_instruction_file",
            true,
            heldInstruction.held
              ? `the instruction file of the repository was held for the run (digest=${String(heldInstruction.digest).slice(0, 12)})`
              : "the repository holds no instruction file",
          );
        } catch (error) {
          record("hold_instruction_file", false, safeReason(error, "hold_instruction_file"));
          throw error;
        }

        userServiceBefore = await listListeningPids(USER_SERVICE_PORT, execFileImpl);

        const password = randomBytes(24).toString("hex");
        secrets.push(password);

        const isolatedHome = join(instanceDataDir, "home");
        const homeEnv = isolatedHomeEnv(isolatedHome);

        const instanceEnv = buildRunEnv(baseEnv, {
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
          cwd: paths.repoRoot,
          spawnImpl,
          now,
          birthTimeImpl,
        });
        record("start_instance", true, `the isolated instance runs as the process ${instance.pid}`);

        try {
          readiness = await waitForModelReadiness({
            baseUrl: `http://${LOOPBACK_HOST}:${INSTANCE_PORT}`,
            password,
            directory: paths.repoRoot,
            providerId: PROVIDER_ID,
            modelId: MODEL_ID,
            timeoutMs: readinessTimeoutMs,
            pollMs: readinessPollMs,
            fetchImpl,
            now,
            sleep,
          });
        } catch (error) {
          record("readiness_gate", false, safeReason(error, "readiness_gate"));
          throw error;
        }
        record(
          "readiness_gate",
          true,
          `the instance offered the approved model after ${readiness.attempts} attempt(s)`,
        );

        const coreEnv = buildRunEnv(baseEnv, {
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
            paths.repoRoot,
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

        const wallClock = Number(config?.scope?.wall_clock_ms ?? RUN_WALL_CLOCK_MS);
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
        failure = safeReason(error, currentStep);
      } finally {
        // The instruction file of the repository comes back first: the run
        // leaves the repository as it found it, whatever happened to the roles.
        if (heldInstruction !== null && heldInstruction.held) {
          try {
            const restored = restoreInstructionFile({
              paths,
              workspaceRoot,
              digest: heldInstruction.digest,
            });
            record("restore_instruction_file", restored.restored, restored.reason);
          } catch (error) {
            record("restore_instruction_file", false, safeReason(error, "restore_instruction_file"));
          }
        }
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
          userServiceAfter = await listListeningPids(USER_SERVICE_PORT, execFileImpl);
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
      const face = ctx.verifyWriteFace();
      const evidence = {
        schema: EVIDENCE_SCHEMA,
        mode: "run",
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
        scope: {
          files: [...APPROVED_CEILING_FILES],
          write_files: [...APPROVED_FILES],
          commands: [...APPROVED_COMMANDS],
          roles: {
            orchestrator: { ...ROLE_GRANTS.orchestrator },
            builder: { ...ROLE_GRANTS.builder },
            guardian: { ...ROLE_GRANTS.guardian },
          },
        },
        discovery: discovery
          ? {
              store_id: discovery.storeId,
              execution_epoch: discovery.executionEpoch,
              pid: discovery.pid,
              port: discovery.port,
            }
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
        write_face: {
          inside: face.insideWriteFace,
          build_artifacts: face.artifacts,
          outside: face.outside,
        },
        steps,
      };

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
          dumps: [],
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
        const reason = safeReason(error, "write_evidence");
        record("write_evidence", false, reason);
        return {
          ok: false,
          refused: false,
          reason,
          steps: redactDeep(steps, secrets),
          evidence: redacted,
          file: null,
          dumps: [],
        };
      }
      record("write_evidence", true, `the evidence of the run is written in ${file}`);

      const dumps = await exportDumps({
        dbFile: join(paths.runDir, "work-loop.db"),
        dir: paths.evidenceDir,
        secrets,
      });
      record(
        "export_dumps",
        dumps.ok,
        dumps.ok
          ? `the dumps of the ledger of the run are written (${dumps.written.join(", ")})`
          : dumps.problems.join("; "),
      );

      return {
        ok: redacted.ok,
        refused: false,
        reason: redacted.failure,
        steps: redactDeep(steps, secrets),
        evidence: redacted,
        file,
        dumps: dumps.written,
      };
    },
  });
}

/**
 * Resume the run.
 *
 * The resume mounts the **same** session store and the **same** ledger of
 * the run again, with the **same** run id. It does not run a finished step
 * a second time and it does not consume the one attempt of the round a
 * second time: the ledger of the attempt has to be reserved already, and
 * the resume only reads it.
 *
 * The words of the owner are handed to the Orchestrator as the `note` of a
 * controlled resume; the protocol writes them into the envelope of the
 * control message and sends that message to the session of the
 * Orchestrator. The runner does not decide what the Orchestrator does with
 * them and it does not write the answer of the Orchestrator.
 */
export async function resumeRun({ paths, env = {}, approvalFile, note = "", deps = {} }) {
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
    exitWaitMs = STOP_TIMEOUT_MS,
  } = deps;

  const words = typeof note === "string" ? note.trim() : "";
  if (words === "") {
    return {
      ok: false,
      refused: true,
      reason: `a resume needs the words of the owner (${SAFETY_CODES.resume_no_note})`,
      code: SAFETY_CODES.resume_no_note,
      steps: [],
      evidence: null,
      file: null,
      dumps: [],
    };
  }

  return runWithInstances({
    paths,
    env,
    approvalFile,
    deps,
    mode: "resume",
    note: words,
    onBeforeRun: async (ctx) => {
      const {
        config,
        approval,
        digest,
        workspaceRoot,
        instanceDataDir,
        ledgerDir,
        env: baseEnv,
        credential,
        secrets,
        record,
        refuse,
        startPhase,
      } = ctx;

      // The attempt of the round was consumed by the first attempt: the
      // resume reads the ledger and never reserves it again.
      const ledger = readAttemptLedger({ dir: ledgerDir, name: ATTEMPT_LEDGER_NAME });
      if (!ledger.present) {
        return refuse(
          "check_attempt",
          `the attempt of this round was never reserved; a resume follows a run and does not start one (${SAFETY_CODES.resume_ledger_missing})`,
          { code: SAFETY_CODES.resume_ledger_missing },
        );
      }
      if (!ledger.ok) {
        return refuse("check_attempt", `${ledger.reason} (${ledger.code})`);
      }
      if (
        typeof ledger.payload.package_digest === "string" &&
        ledger.payload.package_digest.toLowerCase() !== digest.toLowerCase()
      ) {
        return refuse(
          "check_attempt",
          `the ledger of the attempt was written for other materials of the round (${SAFETY_CODES.resume_ledger_mismatch})`,
          { code: SAFETY_CODES.resume_ledger_mismatch },
        );
      }
      record(
        "check_attempt",
        true,
        "the attempt of this round was reserved already and is not reserved a second time",
      );

      // The store of the run and the data of the instance have to be there:
      // the resume mounts them again, it does not create them.
      const dbFile = join(paths.runDir, "work-loop.db");
      if (!existsSync(dbFile)) {
        return refuse(
          "check_store",
          `the ledger of the run does not exist (${SAFETY_CODES.resume_store_missing})`,
          { code: SAFETY_CODES.resume_store_missing },
        );
      }
      if (!existsSync(instanceDataDir)) {
        return refuse(
          "check_store",
          `the data of the isolated instance of the run does not exist (${SAFETY_CODES.resume_store_missing})`,
          { code: SAFETY_CODES.resume_store_missing },
        );
      }
      record("check_store", true, "the session store of the run and the data of the instance are there");

      const run = await readRunOf(dbFile, config?.project_ref ?? "maef");
      if (run === null) {
        return refuse(
          "read_run",
          `the ledger of the run does not hold a run of this round (${SAFETY_CODES.resume_no_run})`,
          { code: SAFETY_CODES.resume_no_run },
        );
      }
      record(
        "read_run",
        true,
        `the run ${run.run_id} is ${run.state} and its wall clock ends at ${run.deadline_at}`,
      );
      if (run.state !== "paused") {
        return refuse(
          "read_run",
          `the run ${run.run_id} is ${run.state} and does not wait for a human (${SAFETY_CODES.resume_run_not_paused})`,
          { code: SAFETY_CODES.resume_run_not_paused },
        );
      }
      const deadline = Date.parse(run.deadline_at);
      if (!Number.isFinite(deadline) || deadline <= now()) {
        return refuse(
          "read_run",
          `the run ${run.run_id} ran out of its wall clock at ${run.deadline_at} (${SAFETY_CODES.resume_deadline})`,
          { code: SAFETY_CODES.resume_deadline },
        );
      }
      record("read_run", true, "the run waits for a human and its wall clock is not over");

      for (const port of [INSTANCE_PORT, CORE_PORT]) {
        if (!(await portFree(port, LOOPBACK_HOST))) {
          return refuse(
            "check_ports",
            `the port ${port} of the run is already taken; the resume does not end a foreign process`,
          );
        }
      }
      record("check_ports", true, `the ports ${INSTANCE_PORT} and ${CORE_PORT} are free`);

      let instance = null;
      let core = null;
      let userServiceBefore = [];
      let userServiceAfter = [];
      let discovery = null;
      let readiness = null;
      let resumeResult = null;
      let failure = null;
      let heldInstruction = null;

      try {
        try {
          heldInstruction = holdInstructionFile({ paths, workspaceRoot });
          record(
            "hold_instruction_file",
            true,
            heldInstruction.held
              ? `the instruction file of the repository was held for the resume (digest=${String(heldInstruction.digest).slice(0, 12)})`
              : "the repository holds no instruction file",
          );
        } catch (error) {
          record("hold_instruction_file", false, safeReason(error, "hold_instruction_file"));
          throw error;
        }

        userServiceBefore = await listListeningPids(USER_SERVICE_PORT, execFileImpl);

        const password = randomBytes(24).toString("hex");
        secrets.push(password);

        const isolatedHome = join(instanceDataDir, "home");
        const homeEnv = isolatedHomeEnv(isolatedHome);

        const instanceEnv = buildRunEnv(baseEnv, {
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
          cwd: paths.repoRoot,
          spawnImpl,
          now,
          birthTimeImpl,
        });
        record("start_instance", true, `the isolated instance runs as the process ${instance.pid}`);

        try {
          readiness = await waitForModelReadiness({
            baseUrl: `http://${LOOPBACK_HOST}:${INSTANCE_PORT}`,
            password,
            directory: paths.repoRoot,
            providerId: PROVIDER_ID,
            modelId: MODEL_ID,
            timeoutMs: readinessTimeoutMs,
            pollMs: readinessPollMs,
            fetchImpl,
            now,
            sleep,
          });
        } catch (error) {
          record("readiness_gate", false, safeReason(error, "readiness_gate"));
          throw error;
        }
        record(
          "readiness_gate",
          true,
          `the instance offered the approved model after ${readiness.attempts} attempt(s)`,
        );

        const coreEnv = buildRunEnv(baseEnv, {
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
            paths.repoRoot,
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
              record("read_core_discovery", false, safeReason(error, "read_core_discovery"));
              throw error;
            }
            await sleep(200);
          }
        }
        if (Number(discovery.pid) !== core.pid || Number(discovery.port) !== CORE_PORT) {
          const reason = `the discovery record of the Core does not belong to the process of this resume (${SAFETY_CODES.discovery_mismatch})`;
          record("read_core_discovery", false, reason);
          throw new RunRefused(reason, { code: SAFETY_CODES.discovery_mismatch, safe: true });
        }
        record(
          "read_core_discovery",
          true,
          `the Core wrote the identity ${discovery.storeId}/${discovery.executionEpoch} for the process ${discovery.pid}`,
        );

        // The run itself: the same store, the same run id, the same
        // sessions, the words of the owner as the note of a controlled
        // resume, and the run goes on.
        const orchestrator = await import("../../packages/maef-orchestrator/dist/index.js");
        const adapter = await import("../../packages/maef-adapter-opencode/dist/index.js");
        const cli = await import("../../packages/maef-cli/dist/work-loop-commands.js");

        const baseline = orchestrator.loadCodingTeamBaseline({
          policyDir: config.policy_dir,
          schemaDir: config.schema_dir,
        });
        const sessions = await readSessionsOf(dbFile, run.run_id);
        const roleBySession = {};
        for (const session of sessions) roleBySession[session.session_id] = session.role;
        record(
          "read_sessions",
          sessions.length > 0,
          `the run owns ${sessions.length} session(s): ${sessions
            .map((session) => `${session.role}=${session.session_id}`)
            .join(", ")}`,
        );

        const port = new adapter.NativeWorkLoopPort({
          baseUrl: `http://${LOOPBACK_HOST}:${INSTANCE_PORT}`,
          password,
          roleBySession,
          timeoutMs: config.scope.request_timeout_ms,
        });
        const service = orchestrator.WorkLoopService.open({
          runDir: paths.runDir,
          port,
          epoch: randomUUID(),
          ownerId: "maef-work-loop-resume",
          baseline,
          schemaDir: config.schema_dir,
        });
        try {
          const progressFailures = [];
          const bindings = sessions.map((session) => ({
            role: session.role,
            sessionId: session.session_id,
          }));
          const writeProgress = (progress) => {
            const written = cli.writeProgressSnapshot(
              paths.repoRoot,
              cli.buildProgressSnapshot(progress, {
                intents: cli.readIntentsOfRun(service, progress.run.runId, progressFailures),
                sessions: cli.sessionsOfTeam(bindings, config.model_id),
              }),
            );
            if (!written.ok && !progressFailures.includes(written.detail)) {
              progressFailures.push(written.detail);
            }
          };

          const resumed = service.resume(run.run_id, { action: "continue", note: words });
          const lastPause = resumed.pauses.length > 0 ? resumed.pauses[resumed.pauses.length - 1] : null;
          record(
            "resume_run",
            resumed.run.state === "active",
            resumed.run.state === "active"
              ? `the run ${resumed.run.runId} waits for a human no more; the words of the owner are on their way to the Orchestrator`
              : `the run ${resumed.run.runId} is still ${resumed.run.state}${
                  lastPause ? ` and waits for ${lastPause.reason}` : ""
                }`,
          );

          const finished = await service.advance(run.run_id, {
            waitForRoles: true,
            pollIntervalMs: 500,
            onProgress: writeProgress,
          });
          writeProgress(finished);
          resumeResult = {
            state: finished.run.state,
            blocked_reason: finished.blockedReason ?? null,
            budget_consumed: finished.run.budgetConsumed,
            dispatches: finished.dispatches.length,
            reports: finished.reports.map((report) => ({
              role: report.role,
              report_id: report.reportId,
            })),
            pauses: finished.pauses.map((pause) => ({
              reason: pause.reason,
              created_at: pause.createdAt,
            })),
            progress_failures: [...progressFailures],
          };
          record(
            "advance_run",
            true,
            `the run ${finished.run.runId} is ${finished.run.state}${
              finished.blockedReason ? ` and waits for ${finished.blockedReason}` : ""
            }`,
          );
        } finally {
          service.close();
        }
      } catch (error) {
        failure = safeReason(error, currentStep);
      } finally {
        if (heldInstruction !== null && heldInstruction.held) {
          try {
            const restored = restoreInstructionFile({
              paths,
              workspaceRoot,
              digest: heldInstruction.digest,
            });
            record("restore_instruction_file", restored.restored, restored.reason);
          } catch (error) {
            record("restore_instruction_file", false, safeReason(error, "restore_instruction_file"));
          }
        }
        for (const child of [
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
          userServiceAfter = await listListeningPids(USER_SERVICE_PORT, execFileImpl);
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
      const face = ctx.verifyWriteFace();
      const evidence = {
        schema: EVIDENCE_SCHEMA,
        mode: "resume",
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
              package_digest: approval.package_digest,
            }
          : null,
        model: { provider_id: PROVIDER_ID, model_id: MODEL_ID },
        run: resumeResult,
        discovery: discovery
          ? {
              store_id: discovery.storeId,
              execution_epoch: discovery.executionEpoch,
              pid: discovery.pid,
              port: discovery.port,
            }
          : null,
        readiness: readiness ? { attempts: readiness.attempts } : null,
        user_service: { before: userServiceBefore, after: userServiceAfter },
        write_face: {
          inside: face.insideWriteFace,
          build_artifacts: face.artifacts,
          outside: face.outside,
        },
        steps,
      };

      const redacted = redactDeep(evidence, secrets);
      const text = JSON.stringify(redacted);
      if (leaks(text, secrets)) {
        const reason = "the evidence of the resume carries a secret; it is not written";
        return {
          ok: false,
          refused: true,
          reason,
          steps: [],
          evidence: null,
          file: null,
          dumps: [],
        };
      }

      let file = null;
      try {
        const stamp = endedAt.replace(/[:.]/g, "-");
        file = writeEvidenceFile({
          dir: paths.evidenceDir,
          name: `${RUN_ID}-resume-${stamp}.json`,
          payload: redacted,
        });
      } catch (error) {
        const reason = safeReason(error, "write_evidence");
        record("write_evidence", false, reason);
        return {
          ok: false,
          refused: false,
          reason,
          steps: redactDeep(steps, secrets),
          evidence: redacted,
          file: null,
          dumps: [],
        };
      }
      record("write_evidence", true, `the evidence of the resume is written in ${file}`);

      const dumps = await exportDumps({
        dbFile: join(paths.runDir, "work-loop.db"),
        dir: paths.evidenceDir,
        secrets,
      });
      record(
        "export_dumps",
        dumps.ok,
        dumps.ok
          ? `the dumps of the ledger of the run are written (${dumps.written.join(", ")})`
          : dumps.problems.join("; "),
      );

      return {
        ok: redacted.ok,
        refused: false,
        reason: redacted.failure,
        steps: redactDeep(steps, secrets),
        evidence: redacted,
        file,
        dumps: dumps.written,
      };
    },
  });
}

/**
 * Read the run of this round out of the ledger of the run.
 *
 * The read is a plain read: the ledger is never written here.
 */
export async function readRunOf(dbFile, projectRef) {
  let db = null;
  try {
    db = await openLedger(dbFile);
  } catch {
    return null;
  }
  try {
    const rows = db
      .prepare("SELECT * FROM work_loop_runs ORDER BY created_at DESC")
      .all()
      .filter((row) => projectRef === undefined || String(row["project_ref"] ?? "") === projectRef);
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const row = rows[0];
    return {
      run_id: String(row["run_id"]),
      state: String(row["state"]),
      started_at: String(row["started_at"] ?? ""),
      deadline_at: String(row["deadline_at"] ?? ""),
      budget_total: Number(row["budget_total"] ?? 0),
      budget_consumed: Number(row["budget_consumed"] ?? 0),
      project_ref: String(row["project_ref"] ?? ""),
    };
  } catch {
    return null;
  } finally {
    try {
      db.close();
    } catch {
      // The file is closed by the operating system when the process ends.
    }
  }
}

/**
 * Read the sessions of one run out of the ledger of the run.
 */
export async function readSessionsOf(dbFile, runId) {
  let db = null;
  try {
    db = await openLedger(dbFile);
  } catch {
    return [];
  }
  try {
    const rows = db
      .prepare("SELECT session_id, run_id, role, acquired_at FROM work_loop_sessions WHERE run_id = ?")
      .all(runId);
    return Array.isArray(rows)
      ? rows.map((row) => ({
          session_id: String(row["session_id"]),
          run_id: String(row["run_id"]),
          role: String(row["role"]),
          acquired_at: String(row["acquired_at"] ?? ""),
        }))
      : [];
  } catch {
    return [];
  } finally {
    try {
      db.close();
    } catch {
      // The file is closed by the operating system when the process ends.
    }
  }
}

/** The exit code of a result of the runner. */
export function exitCodeOf(result) {
  if (!result) return RUN13_EXIT.failed;
  if (result.refused) return RUN13_EXIT.refused;
  return result.ok ? RUN13_EXIT.ok : RUN13_EXIT.failed;
}
