import { readConsumedDecisions, readRecoveryRun } from "./recovery-state.js";
/**
 * The runner of a round.
 *
 * The runner runs one attempt of a round. Its order is fixed by the gates
 * of the protocol and the gates are the same for every round:
 *
 * 1. read the spec of the round and check it against the contract;
 * 2. compute the digest of the materials of the round;
 * 3. read the approval record of the owner and bind it to that digest and
 *    to the scope of the round;
 * 4. verify the bytes of the installation of the runtime;
 * 5. check the materials and the length of the task book;
 * 6. read the one approved credential out of the environment;
 * 7. check that the one attempt of the round is unused and that the two
 *    ports are free;
 * 8. reserve the one attempt, exclusively;
 * 9. hold the instruction file of the repository;
 * 10. start the isolated instance, wait for the readiness gate, start the
 *     Core and run the work loop;
 * 11. in the `finally`: put the instruction file back, stop the children,
 *     verify the ports, check the write face;
 * 12. write the evidence into a new file, with every secret removed;
 * 13. export the dumps of the ledger of the run **after** the evidence.
 *
 * The credential is read **before** the attempt is reserved: a gate that
 * stops the round before it starts does not spend the one attempt of the
 * round. Every step of the finalization is protected and the original
 * error of a failure is written into the evidence file.
 */

import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { ApprovalRecord, readApproval } from "./approval.js";
import { missingMaterials, packageDigest } from "./digest.js";
import { captureFailure, CapturedFailure, RunRefused } from "./errors.js";
import { attemptLedgerPayload, readAttemptLedger } from "./lib/attempt-ledger.js";
import {
  INTERNAL_CALL_ENV,
  LOOPBACK_HOST,
  RUNNER_EXIT,
  SAFETY_CODES,
  TASK_INPUT_MAX_CHARS,
} from "./lib/contract.js";
import { exportDumps } from "./lib/dumps.js";
import { auditHomeIsolation, auditRunEnv, buildRunEnv, isolatedHomeEnv } from "./lib/env.js";
import {
  isPortFree,
  listListeningPids,
  readCoreDiscovery,
  StartedChild,
  startChild,
  stopChild,
  verifyNativeInstallation,
  waitForPortReleased,
} from "./lib/lifecycle.js";
import { holdInstructionFile, restoreInstructionFile } from "./lib/instruction-file.js";
import { leaks, redactDeep } from "./lib/redact.js";
import { readContinuationOf } from "./continuation.js";
import { decideResume } from "./resume-policy.js";
import { resolveRoundCredential } from "./round-credential.js";
import { ROUND_TERMINAL_UPSTREAM_FAULT_REASON, writeTerminalRow } from "./round-terminal.js";
import { RuntimeReadOnlyGuard } from "./lib/runtime-guard.js";
import { waitForModelReadiness } from "./lib/readiness.js";
import {
  installProviderConfig,
  reserveAttempt,
  verifyWritableTarget,
  writeEvidenceFile,
} from "./lib/workspace.js";
import {
  compareRepository,
  compareWriteFace,
  isDerivedArtifact,
  isUnderAnyRule,
  layersOfWrites,
  snapshotRepository,
  snapshotScope,
  type RoleWriteFace,
} from "./lib/write-face.js";
import { resolveRoundPaths, RoundPaths, RoundSpec, readRoundSpec, scopeFactsOf } from "./round-spec.js";

/** The record of one step of the round. */
export interface StepRecord {
  name: string;
  ok: boolean;
  detail: string;
}

/** The result of the work loop of the round. */
export interface WorkLoopOutcome {
  exit_code: number | null;
  timed_out: boolean;
  exit_confirmed?: boolean | null;
  stdout?: string;
  stderr?: string;
  error?: string | null;
}

/** The children that the round started and owns. */
export interface OwnedChild {
  what: string;
  started: StartedChild;
}

/** The outcome of the phase that runs the roles. */
export interface PhaseOutcome {
  children: OwnedChild[];
  discovery: Record<string, unknown> | null;
  readiness: { attempts: number } | null;
  workLoop: WorkLoopOutcome | null;
  failure: CapturedFailure | null;
}

/** The context that the phase of the round receives. */
export interface PhaseContext {
  mode: "run" | "resume";
  spec: RoundSpec;
  paths: RoundPaths;
  digest: string;
  approval: ApprovalRecord;
  env: Record<string, string | undefined>;
  credential: string;
  secrets: string[];
  note: string;
  /**
   * The run of the work loop that waits for a human, when the round
   * resumes one.
   *
   * It is null in a round that starts a run. The work-loop command of the
   * round is told which run it continues, so that a resume continues the
   * run of the ledger instead of starting a second one.
   */
  waitingRunId: string | null;
  /**
   * The file of the grant of the owner for this round, when there is one.
   *
   * The grant travels with the round and not inside the frozen materials:
   * the digest of the materials is bound to the ledger of the attempt.
   */
  budgetGrantFile: string | null;
  /**
   * The dispatch whose unknown effect the owner accepts, when the owner
   * named one.
   */
  releaseDispatchId: string | null;
  record: (name: string, ok: boolean, detail: string) => boolean;
  deps: ResolvedDeps;
  now: () => number;
  guard: RuntimeReadOnlyGuard;
  state: { currentStep: string };
}

/** The ports of the round that the outside world may replace in a test. */
export interface RunDeps {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
  spawnImpl?: typeof spawn;
  killImpl?: (pid: number) => void;
  aliveImpl?: (pid: number) => void;
  birthTimeImpl?: (pid: number) => string | null;
  portFree?: (port: number, host: string) => Promise<boolean>;
  waitPortReleased?: (options: {
    port: number;
    host: string;
    timeoutMs: number;
  }) => Promise<{ released: boolean }>;
  digestImpl?: (file: string) => string;
  statImpl?: (file: string) => { isFile?: () => boolean };
  listListeningPids?: (port: number) => Promise<number[]>;
  /** The phase that runs the roles of the round. */
  runPhases?: (context: PhaseContext) => Promise<PhaseOutcome>;
  /** The export of the dumps of the ledger of the round. */
  exportDumps?: (options: {
    dbFile: string;
    dir: string;
    secrets: string[];
  }) => Promise<{ ok: boolean; written: string[]; problems: string[]; failure?: unknown }>;
  /** The reading of the run of the round out of its ledger. */
  readRunOf?: (dbFile: string) => Promise<Record<string, unknown> | null>;
}

/** The dependencies with their default values. */
export interface ResolvedDeps {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  fetchImpl: typeof fetch;
  spawnImpl: typeof spawn;
  killImpl?: (pid: number) => void;
  aliveImpl?: (pid: number) => void;
  birthTimeImpl?: (pid: number) => string | null;
  portFree: (port: number, host: string) => Promise<boolean>;
  waitPortReleased: (options: {
    port: number;
    host: string;
    timeoutMs: number;
  }) => Promise<{ released: boolean }>;
  digestImpl: (file: string) => string;
  statImpl: (file: string) => { isFile?: () => boolean };
  listListeningPids: (port: number) => Promise<number[]>;
  runPhases: (context: PhaseContext) => Promise<PhaseOutcome>;
  exportDumps: (options: {
    dbFile: string;
    dir: string;
    secrets: string[];
  }) => Promise<{ ok: boolean; written: string[]; problems: string[]; failure?: unknown }>;
  readRunOf: (dbFile: string) => Promise<Record<string, unknown> | null>;
}

/** The answer of the runner. */
export interface RunOutcome {
  ok: boolean;
  refused: boolean;
  reason: string | null;
  code: string | null;
  mode: "run" | "resume";
  run_id: string | null;
  package_digest: string | null;
  steps: StepRecord[];
  evidence: Record<string, unknown> | null;
  file: string | null;
  dumps: string[];
  failures: CapturedFailure[];
  violations: ReturnType<RuntimeReadOnlyGuard["violations"]>;
  exitCode: number;
  /**
   * Whether the round may go on where it stopped.
   *
   * It is true for a round that stopped on an upstream fault: the work
   * of the round is not wrong and the round is not gone.
   */
  readonly resumable?: boolean;
  /**
   * The action that follows by default.
   *
   * It names the action of the machine: `continue_the_same_round` when
   * the round goes on, `open_a_new_round` when one of the three
   * situations allows a new round.
   */
  readonly default_action?: string | null;
}

function resolveDeps(deps: RunDeps = {}): ResolvedDeps {
  return {
    now: deps.now ?? (() => Date.now()),
    sleep: deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms))),
    fetchImpl: deps.fetchImpl ?? globalThis.fetch,
    spawnImpl: deps.spawnImpl ?? spawn,
    killImpl: deps.killImpl,
    aliveImpl: deps.aliveImpl,
    birthTimeImpl: deps.birthTimeImpl,
    portFree: deps.portFree ?? isPortFree,
    waitPortReleased: deps.waitPortReleased ?? waitForPortReleased,
    digestImpl: deps.digestImpl ?? fileDigestOf,
    statImpl: deps.statImpl ?? ((_file: string) => ({ isFile: () => true })),
    listListeningPids: deps.listListeningPids ?? ((port: number) => listListeningPids(port)),
    runPhases: deps.runPhases ?? runPhasesOfRound,
    exportDumps: deps.exportDumps ?? exportDumps,
    readRunOf: deps.readRunOf ?? (async (file) => readRecoveryRun(file)),
  };
}

/** The digest of the content of a file, read from the disk. */
export function fileDigestOf(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * Check that no earlier round owns the targets of this round.
 *
 * The evidence directory of the round is the one place where a file of an
 * earlier attempt of the **same** round blocks the round: the round is
 * never run twice.
 */
export function checkOwnership({
  paths,
  runId,
}: {
  paths: RoundPaths;
  runId: string;
}): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  for (const target of [paths.runDir, paths.coreDataDir]) {
    const verdict = verifyWritableTarget(target, { label: `the output target ${target}` });
    if (!verdict.ok) problems.push(verdict.reason ?? `the output target ${target} is not writable`);
    if (existsSync(target)) {
      let entries: string[] = [];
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
  const evidenceVerdict = verifyWritableTarget(paths.evidenceDir, {
    label: `the output target ${paths.evidenceDir}`,
  });
  if (!evidenceVerdict.ok) {
    problems.push(
      evidenceVerdict.reason ?? `the output target ${paths.evidenceDir} is not writable`,
    );
  }
  if (existsSync(paths.evidenceDir)) {
    let entries: string[] = [];
    try {
      entries = readdirSync(paths.evidenceDir);
    } catch {
      entries = [];
    }
    const executions = entries.filter((name) => name.startsWith(`${runId}-execution-`));
    if (executions.length > 0) {
      problems.push(
        `the evidence of an earlier attempt of the round ${runId} is in ${paths.evidenceDir}; the round is not run twice`,
      );
    }
  }
  return { ok: problems.length === 0, problems };
}

/**
 * The grant of the owner, read for the wall clock of a round.
 *
 * The grant is a document of a human. This reading is a structural one:
 * the grant is checked against the contract of the orchestrator when it is
 * applied, and here it only answers one question — does the grant give
 * *this* round the time it needs?
 */
export interface OwnerGrantOfRound {
  readonly run_id: string;
  readonly expected_total: number;
  readonly expected_deadline: string;
  readonly expires_at: string;
  readonly extend_ms: number;
}

/** Read the grant of the owner out of its file; null when it is not readable. */
export function readOwnerGrant(file: string): OwnerGrantOfRound | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const grant = parsed as Record<string, unknown>;
  if (typeof grant["run_id"] !== "string" || grant["run_id"] === "") return null;
  if (typeof grant["expected_total"] !== "number" || !Number.isInteger(grant["expected_total"])) return null;
  if (typeof grant["expected_deadline"] !== "string" || grant["expected_deadline"] === "") return null;
  if (typeof grant["expires_at"] !== "string" || grant["expires_at"] === "") return null;
  if (typeof grant["extend_ms"] !== "number" || !Number.isInteger(grant["extend_ms"])) return null;
  return {
    run_id: grant["run_id"],
    expected_total: grant["expected_total"],
    expected_deadline: grant["expected_deadline"],
    expires_at: grant["expires_at"],
    extend_ms: grant["extend_ms"],
  };
}

/**
 * The deadline of a round after the grant of its owner.
 *
 * The grant must name this round, must name the limits that this round
 * really has, must not be expired and must give time that ends after the
 * moment of the check. A grant that names another round, another limit or
 * another deadline gives nothing.
 */
export function extendedDeadlineOf(
  file: string,
  run: Record<string, unknown>,
  deadline: number,
  now: number,
): number | null {
  const grant = readOwnerGrant(file);
  if (grant === null) return null;
  if (grant.run_id !== String(run["run_id"] ?? "")) return null;
  if (grant.expected_total !== Number(run["budget_total"] ?? Number.NaN)) return null;
  if (grant.expected_deadline !== String(run["deadline_at"] ?? "")) return null;
  if (!Number.isFinite(Date.parse(grant.expires_at)) || Date.parse(grant.expires_at) <= now) return null;
  if (!Number.isFinite(grant.extend_ms) || grant.extend_ms <= 0) return null;
  const extended = deadline + grant.extend_ms;
  if (!Number.isFinite(extended) || extended <= now) return null;
  return extended;
}

/**
 * The command of the work loop that the round runs.
 *
 * A round that starts a run calls `work-loop start`. A round that
 * resumes a run calls `work-loop resume-run`: it continues the run of
 * the ledger instead of starting a second one, and it names the run that
 * waits for a human.
 *
 * The words of the owner travel in the environment of the child and not
 * in its arguments, so that they do not stand in the list of the
 * processes of the machine.
 */
export function workLoopCommandOf(
  context: Pick<PhaseContext, "mode" | "note" | "waitingRunId">,
  configFile: string,
  budgetGrant?: string | null,
  releaseDispatchId?: string | null,
): { readonly args: readonly string[]; readonly env: Readonly<Record<string, string>> } {
  if (context.mode === "resume") {
    const args = ["work-loop", "resume-run", "--config", configFile];
    if (context.waitingRunId) {
      args.push("--run-id", context.waitingRunId);
    }
    if (budgetGrant) args.push("--budget-grant", budgetGrant);
    if (releaseDispatchId) args.push("--release", releaseDispatchId);
    return {
      args,
      env: { MAEF_RESUME_NOTE: context.note, [INTERNAL_CALL_ENV]: "1" },
    };
  }
  return {
    args: ["work-loop", "start", "--config", configFile],
    env: { [INTERNAL_CALL_ENV]: "1" },
  };
}

/**
 * Whether the work loop **refused** the round.
 *
 * The exit code 3 is the code of a refusal: a gate said "this may not go
 * on" — the guard of the binding of the run is the one that refuses most
 * often — and the round was stopped on purpose. A round that was refused is
 * not a round that did not finish: the host writes the code of a refusal,
 * the terminal row says that the round was refused and that it may not be
 * continued, and the pause row of the run says the same thing. The two
 * records may not contradict each other.
 */
export function isWorkLoopRefusal(outcome: WorkLoopOutcome): boolean {
  return !outcome.timed_out && outcome.exit_code === RUNNER_EXIT.refused;
}

/**
 * The failure of the round when the work loop of the round stops.
 *
 * The output of a child is text that may carry a secret, so it is never
 * repeated in a reason, in a step or in the evidence (see the contract of
 * the runner). A round that stopped anyway still has to name the problem:
 * a bare exit code leaves the operator with nothing to act on. The name is
 * a **fixed code** and a pointer to the place where the output of the child
 * is written, which is the evidence of the round.
 */
export function workLoopFailureOf(outcome: WorkLoopOutcome): CapturedFailure | null {
  if (outcome.exit_code === 0 && !outcome.timed_out) return null;
  if (isWorkLoopRefusal(outcome)) {
    // A refusal has its own code: the reader has to be able to tell a
    // round that was refused from a round that simply did not finish.
    return {
      type: "WorkLoopRefusal",
      message: `the work loop of the round was refused (${SAFETY_CODES.work_loop_refused}); the reason is in the evidence of the round`,
      step: "run_work_loop",
      stack: null,
      code: SAFETY_CODES.work_loop_refused,
    };
  }
  const code = outcome.timed_out ? SAFETY_CODES.work_loop_timeout : SAFETY_CODES.work_loop_error;
  const exit = outcome.timed_out ? "timed out" : `stopped with the code ${String(outcome.exit_code)}`;
  return {
    type: "WorkLoopFailure",
    message: `the work loop of the round ${exit} (${code}); the output of the child is in the evidence of the round`,
    step: "run_work_loop",
    stack: null,
    code,
  };
}

/**
 * The default phase of the round: it starts the isolated instance, waits
 * for the readiness gate, starts the Core and runs the work loop.
 */
export async function runPhasesOfRound(context: PhaseContext): Promise<PhaseOutcome> {
  const { spec, paths, deps, record, secrets, env, state } = context;
  const children: OwnedChild[] = [];
  let discovery: Record<string, unknown> | null = null;
  let readiness: { attempts: number } | null = null;
  let workLoop: WorkLoopOutcome | null = null;
  let failure: CapturedFailure | null = null;

  const isolatedHome = join(paths.instanceDataDir, "home");
  // The credential of the isolated instance lives in the directory of the
  // round, with the permissions of the owner alone, so that the same
  // round may be resumed after the instance was stopped (the decision of
  // the owner of the 3rd of December 2026). It is a secret: it is added
  // to the secrets of the round and it is redacted from the evidence.
  const credential = resolveRoundCredential(paths.roundRoot, () => randomBytes(24).toString("hex"));
  const password = credential.secret;
  secrets.push(password);

  const homeEnv = isolatedHomeEnv(isolatedHome);
  const credentialNames = [...new Set(spec.role_models ? Object.values(spec.role_models).map(m => m.credential_env) : [spec.provider.credential_env])];
  const credentialEnv = Object.fromEntries(credentialNames.map(name => [name, env[name]!]));
  const instanceEnv = buildRunEnv(env, {
    XDG_DATA_HOME: join(paths.instanceDataDir, "data"),
    XDG_CONFIG_HOME: join(paths.instanceDataDir, "config"),
    XDG_STATE_HOME: join(paths.instanceDataDir, "state"),
    XDG_CACHE_HOME: join(paths.instanceDataDir, "cache"),
    OPENCODE_CONFIG_DIR: join(paths.instanceDataDir, "config", "opencode"),
    OPENCODE_DB: join(paths.instanceDataDir, "opencode.db"),
    OPENCODE_FILEWATCHER_DISABLE: "1",
    OPENCODE_CONFIG_PROJECT_DISABLE: "1",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_FFF: "1",
    OPENCODE_PASSWORD: password,
    // The ledger of the calls that reach the vendor. The counting wrapper
    // writes it, and the file is named here so that the count of one
    // round is the count of this round and not of another one.
    MAEF_VENDOR_CALL_LEDGER: join(paths.tempRoot, "vendor-calls.json"),
    ...credentialEnv,
    ...homeEnv,
  });
  const envProblems = [
    ...auditRunEnv(instanceEnv, [...credentialNames, "OPENCODE_PASSWORD"]),
    ...auditHomeIsolation(instanceEnv, isolatedHome),
  ];
  if (envProblems.length > 0) {
    const reason = `the environment of the instance is not isolated: ${envProblems.join("; ")} (${SAFETY_CODES.env_not_isolated})`;
    record("check_instance_env", false, reason);
    throw new RunRefused(reason, { code: SAFETY_CODES.env_not_isolated, safe: true });
  }
  record("check_instance_env", true, "the environment of the instance carries no entry of the user");

  try {
    // The configuration of the provider has to be in the configuration
    // directory of the isolated instance **before** the instance starts:
    // without it the instance knows no provider and the readiness gate
    // waits for the approved model until the deadline of the round is over.
    try {
      installProviderConfig({
        instanceDataDir: paths.instanceDataDir,
        providerConfigSource: paths.providerConfigSource,
        tempRoot: paths.tempRoot,
      });
      record(
        "install_provider_config",
        true,
        "the configuration of the provider is installed in the configuration of the isolated instance",
      );
    } catch (error) {
      record("install_provider_config", false, captureFailure(error, "install_provider_config").message);
      throw error;
    }

    const instance = startChild({
      command: spec.provider.native_binary.path,
      args: ["serve", "--hostname", LOOPBACK_HOST, "--port", String(spec.instance_port)],
      env: instanceEnv,
      cwd: paths.repoRoot,
      spawnImpl: deps.spawnImpl,
      now: deps.now,
      birthTimeImpl: deps.birthTimeImpl,
    });
    children.push({ what: "instance", started: instance });
    record("start_instance", true, `the isolated instance runs as the process ${instance.pid}`);

    for (const selected of spec.role_models ? Object.values(spec.role_models) : [{ provider_id: spec.provider.id, model_id: spec.provider.model }]) {
    readiness = await waitForModelReadiness({
      baseUrl: `http://${LOOPBACK_HOST}:${spec.instance_port}`,
      password,
      directory: paths.repoRoot,
      providerId: selected.provider_id,
      modelId: selected.model_id,
      timeoutMs: spec.limits.request_timeout_ms,
      pollMs: 2000,
      fetchImpl: deps.fetchImpl,
      now: deps.now,
      sleep: deps.sleep,
    });
    }
    record(
      "readiness_gate",
      true,
      `the instance offered the approved model after ${readiness?.attempts ?? 0} attempt(s)`,
    );

    const coreEnv = buildRunEnv(env, {
      MAEF_OPENCODE_URL: `http://${LOOPBACK_HOST}:${spec.instance_port}`,
      MAEF_OPENCODE_PASSWORD: password,
      OPENCODE_PASSWORD: password,
      ...credentialEnv,
      ...homeEnv,
    });
    const core = startChild({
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
        String(spec.core_port),
      ],
      env: coreEnv,
      cwd: paths.repoRoot,
      spawnImpl: deps.spawnImpl,
      now: deps.now,
      birthTimeImpl: deps.birthTimeImpl,
    });
    children.push({ what: "core", started: core });
    record("start_core", true, `the Core runs as the resident process ${core.pid}`);

    const deadline = deps.now() + spec.limits.request_timeout_ms;
    for (;;) {
      try {
        discovery = readCoreDiscovery(paths.runDir);
        break;
      } catch (error) {
        if (deps.now() >= deadline) {
          record("read_core_discovery", false, captureFailure(error, "read_core_discovery").message);
          throw error;
        }
        await deps.sleep(200);
      }
    }
    record(
      "read_core_discovery",
      true,
      `the Core wrote the identity ${String(discovery["storeId"])}/${String(discovery["executionEpoch"])} for the process ${String(discovery["pid"])}`,
    );

    // A round that resumes a run does not start a second run: the
    // work-loop command of the round continues the run of the ledger and
    // hands the words of the owner to it. The words travel in the
    // environment of the child, so that they do not stand in the list of
    // the processes of the machine.
    const workLoopCommand = workLoopCommandOf(
      context,
      paths.configFile,
      context.budgetGrantFile ?? spec.materials.budget_grant,
      context.releaseDispatchId,
    );

    const workLoopChild = startChild({
      command: process.execPath,
      args: [paths.cliFile, ...workLoopCommand.args],
      env: { ...coreEnv, ...workLoopCommand.env },
      cwd: paths.repoRoot,
      spawnImpl: deps.spawnImpl,
      now: deps.now,
      birthTimeImpl: deps.birthTimeImpl,
    });
    children.push({ what: "work_loop", started: workLoopChild });
    workLoop = await runChildToCompletion({
      started: workLoopChild,
      timeoutMs: spec.limits.wall_clock_ms,
      deps,
    });
    const workLoopOk = workLoop.exit_code === 0 && !workLoop.timed_out;
    const workLoopFailure = workLoopFailureOf(workLoop);
    record(
      "run_work_loop",
      workLoopOk,
      workLoopFailure === null
        ? `the work loop exited with the code ${String(workLoop.exit_code)}`
        : workLoopFailure.message,
    );
    if (workLoopFailure !== null) failure = workLoopFailure;
  } catch (error) {
    failure = captureFailure(error, state.currentStep);
  }
  return { children, discovery, readiness, workLoop, failure };
}

/** Wait for the exit of a child of the round. */
async function runChildToCompletion({
  started,
  timeoutMs,
}: {
  started: StartedChild;
  timeoutMs: number;
  deps: ResolvedDeps;
}): Promise<WorkLoopOutcome> {
  const child = started.child as {
    stdout?: { setEncoding?: (e: string) => void; on: (e: string, h: (c: string) => void) => void };
    stderr?: { setEncoding?: (e: string) => void; on: (e: string, h: (c: string) => void) => void };
    once: (event: string, handler: (code: number | null) => void) => void;
  };
  let stdout = "";
  let stderr = "";
  child.stdout?.setEncoding?.("utf8");
  child.stderr?.setEncoding?.("utf8");
  child.stdout?.on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr?.on("data", (chunk: string) => {
    stderr += chunk;
  });
  const exit = await new Promise<{ code: number | null; timedOut: boolean }>((resolveExit) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolveExit({ code: null, timedOut: true });
    }, timeoutMs);
    if (typeof (timer as { unref?: () => void }).unref === "function") {
      (timer as { unref: () => void }).unref();
    }
    child.once("exit", (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveExit({ code, timedOut: false });
    });
  });
  return {
    exit_code: exit.code,
    timed_out: exit.timedOut,
    stdout,
    stderr,
    error: exit.timedOut ? "the work loop did not exit before the wall clock of the round" : null,
  };
}

/**
 * Run one attempt of a round, or resume one.
 *
 * The order of the gates is the order of the protocol. A gate that stops
 * the round before the attempt is reserved does not spend the attempt.
 */
export async function executeRound({
  mode,
  specFile,
  approvalFile,
  env = {},
  deps: rawDeps = {},
  note = "",
  budgetGrantFile = null,
  releaseDispatchId = null,
}: {
  mode: "run" | "resume";
  specFile: string;
  approvalFile: string;
  env?: Record<string, string | undefined>;
  deps?: RunDeps;
  note?: string;
  /**
   * The file of the grant of the owner for this round.
   *
   * The grant is the only way a round that ran out of its wall clock, of
   * its dispatches or of its room for messages goes on. It travels outside
   * the frozen materials of the round: the digest of the materials is bound
   * to the ledger of the attempt, so a material may not carry the grant.
   */
  budgetGrantFile?: string | null;
  /**
   * The dispatch whose unknown effect the owner accepts.
   *
   * The name of the dispatch is the name of a decision of a human: the
   * host may not settle an unknown dispatch on its own.
   */
  releaseDispatchId?: string | null;
}): Promise<RunOutcome> {
  const deps = resolveDeps(rawDeps);
  const steps: StepRecord[] = [];
  const secrets: string[] = [];
  const failures: CapturedFailure[] = [];
  const state = { currentStep: "read_spec" };
  const record = (name: string, ok: boolean, detail: string): boolean => {
    state.currentStep = name;
    steps.push({ name, ok, detail });
    return ok;
  };

  /**
   * The terminal row of the round.
   *
   * The row is written in the directory of the round, and it is written
   * whatever happened: the lesson of the real round `meetus-004-r8` is
   * that a round that stops without a row leaves a reader with nothing
   * to read. The function is filled in as soon as the paths of the round
   * are known; before that, a refusal has nowhere to write.
   */
  let writeTerminal: (
    state: "completed" | "failed" | "refused" | "lost",
    whoStopped: string,
    resumable: boolean,
    reason: string | null,
    detail: string,
    defaultAction?: string,
  ) => void = () => {};

  const refuse = (
    name: string,
    reason: string,
    extra: { code?: string; resumable?: boolean } = {},
  ): RunOutcome => {
    record(name, false, reason);
    // The attempt was refused. A refused attempt that may be resumed
    // goes on in the same round; a refused attempt that may not be
    // resumed is the third situation of the rule: the next round is a
    // new one.
    const resumable = extra.resumable ?? false;
    const decision = decideResume({
      owner_says_restart: false,
      bound_thing_changed: false,
      terminal_state_cannot_continue: !resumable,
    });
    writeTerminal("refused", "the host", resumable, extra.code ?? null, reason, decision.action);
    return {
      ok: false,
      refused: true,
      reason,
      code: extra.code ?? null,
      mode,
      run_id: null,
      package_digest: null,
      steps: redactDeep(steps, secrets),
      evidence: null,
      file: null,
      dumps: [],
      failures: redactDeep(failures, secrets),
      violations: [],
      exitCode: 3,
      resumable,
      default_action: decision.action,
    };
  };

  // 1. The spec of the round.
  let spec: RoundSpec;
  try {
    spec = readRoundSpec(specFile);
  } catch (error) {
    return refuse("read_spec", captureFailure(error, "read_spec").message);
  }
  record("read_spec", true, `the spec of the round ${spec.run_id} obeys the contract`);

  const paths = resolveRoundPaths(spec);

  // The terminal row of the round, now that the paths of the round are
  // known. The row says the state of the round, who stopped it and
  // whether it may be resumed.
  writeTerminal = (
    terminalState: "completed" | "failed" | "refused" | "lost",
    whoStopped: string,
    resumable: boolean,
    reason: string | null,
    detail: string,
    defaultAction?: string,
  ): void => {
    try {
      writeTerminalRow(paths.roundRoot, {
        run_id: spec.run_id,
        state: terminalState,
        who_stopped: whoStopped,
        resumable,
        reason,
        detail: String(redactDeep(detail, secrets)),
        ended_at: new Date(deps.now()).toISOString(),
        // The attempt that wrote this row. A round that ran twice has two
        // rows, and the reader needs to tell them apart.
        source: mode,
        // What follows by default. The row carries it only when the
        // machine has a claim: a row without it says nothing about the
        // round that comes next.
        ...(defaultAction ? { default_action: defaultAction } : {}),
      });
    } catch {
      // The row is a reading for a human. A round that cannot write it
      // does not fail because of it: the evidence of the round says what
      // happened anyway.
    }
  };

  // 2. The digest of the materials.
  const digest = packageDigest(spec, specFile);
  record(
    "package_digest",
    true,
    `the digest of the materials of the round is ${digest.slice(0, 12)}`,
  );

  // 3. The approval record of the owner.
  const scopeFacts = scopeFactsOf(spec, paths);
  let approval: ApprovalRecord;
  try {
    approval = readApproval(approvalFile, {
      now: deps.now,
      scopeFacts,
      packageDigest: digest,
      requiredRisks: spec.accepted_risks,
      requiredDependencyException: spec.accepted_dependency_exception,
    });
  } catch (error) {
    return refuse("read_approval", captureFailure(error, "read_approval").message);
  }
  record(
    "read_approval",
    true,
    `the round is approved by ${approval.approved_by} for the materials ${digest.slice(0, 12)}`,
  );

  // 4. The bytes of the installation of the runtime.
  const installation = verifyNativeInstallation({
    path: spec.provider.native_binary.path,
    expectedSha256: spec.provider.native_binary.sha256,
    digestImpl: deps.digestImpl,
    statImpl: deps.statImpl,
  });
  if (!installation.ok) {
    return refuse("verify_installation", installation.reason ?? "");
  }
  record(
    "verify_installation",
    true,
    "the installation of the runtime has the digest that the spec fixes",
  );

  // 5. The materials of the round and the length of the task book.
  const missing = missingMaterials(spec, specFile);
  if (missing.length > 0) {
    return refuse("check_materials", `the materials of the round are missing: ${missing.join(", ")}`);
  }
  const taskInput = readFileSync(paths.taskInputFile, "utf8");
  if (taskInput.length > TASK_INPUT_MAX_CHARS) {
    return refuse(
      "check_task_length",
      `the task book is ${taskInput.length} characters long and the contract of the host accepts at most ${TASK_INPUT_MAX_CHARS} (${SAFETY_CODES.task_input_too_long})`,
      { code: SAFETY_CODES.task_input_too_long },
    );
  }
  record(
    "check_task_length",
    true,
    `the task book is ${taskInput.length} characters long and it fits the contract of the host`,
  );

  // 6. The credential of the provider. The gate is **before** the attempt
  // of the round is reserved: a missing credential is not an attempt.
  const credential = env[spec.provider.credential_env];
  if (typeof credential !== "string" || credential.trim() === "") {
    const reason = `the approved credential ${spec.provider.credential_env} is not in the environment; no other route is tried (${SAFETY_CODES.credential_missing})`;
    const outcome = refuse("read_credential", reason, { code: SAFETY_CODES.credential_missing });
    const evidence = {
      schema: "maef.round-evidence/0.1.0",
      mode,
      run_id: spec.run_id,
      started_at: new Date(deps.now()).toISOString(),
      ended_at: new Date(deps.now()).toISOString(),
      ok: false,
      refused: true,
      reason,
      code: SAFETY_CODES.credential_missing,
      credential_env: spec.provider.credential_env,
      package_digest: digest,
      attempt_ledger: paths.ledgerFile,
      attempt_consumed: false,
      steps: outcome.steps,
    };
    const file = writeRefusalRecord({ paths, runId: spec.run_id, evidence });
    return { ...outcome, run_id: spec.run_id, package_digest: digest, evidence, file };
  }
  for (const name of new Set(spec.role_models ? Object.values(spec.role_models).map(m => m.credential_env) : [spec.provider.credential_env])) {
    const value = env[name];
    if (!value?.trim()) return refuse("read_credential", `a selected role credential is missing (${SAFETY_CODES.credential_missing})`, { code: SAFETY_CODES.credential_missing });
    secrets.push(value);
  }
  secrets.push(credential);
  record("read_credential", true, `the approved credential ${spec.provider.credential_env} is present`);

  // 7. The attempt of the round and the ports.
  const ledger = readAttemptLedger({ file: paths.ledgerFile });
  /**
   * The run of the work loop that the round continues.
   *
   * It is null in a round that starts a run and it names the run that
   * waits for a human in a round that resumes one.
   */
  let waitingRunId: string | null = null;
  if (mode === "run") {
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

    for (const port of [spec.instance_port, spec.core_port]) {
      if (!(await deps.portFree(port, LOOPBACK_HOST))) {
        return refuse(
          "check_ports",
          `the port ${port} of the run is already taken; the run does not end a foreign process`,
        );
      }
    }
    record("check_ports", true, `the ports ${spec.instance_port} and ${spec.core_port} are free`);

    const ownership = checkOwnership({ paths, runId: spec.run_id });
    if (!ownership.ok) {
      return refuse("check_ownership", ownership.problems.join("; "));
    }
    record("check_ownership", true, "no earlier round owns the targets of this run");

    // 8. The one attempt of the round, reserved before anything is started.
    try {
      reserveAttempt({
        root: paths.tempRoot,
        dir: paths.ledgerDir,
        name: paths.ledgerName,
        payload: attemptLedgerPayload({
          packageDigest: digest,
          approvedBy: approval.approved_by,
          approvedAt: approval.approved_at,
          reservedAt: new Date(deps.now()).toISOString(),
          acceptedRisks: spec.accepted_risks,
          acceptedDependencyException: spec.accepted_dependency_exception,
        }),
      });
    } catch (error) {
      return refuse("reserve_attempt", captureFailure(error, "reserve_attempt").message);
    }
    record("reserve_attempt", true, "the one attempt of this run is reserved before anything is started");
  } else {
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
    const ledgerDigest = ledger.payload?.["package_digest"];
    if (typeof ledgerDigest === "string" && ledgerDigest.toLowerCase() !== digest.toLowerCase()) {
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
    if (!existsSync(paths.dbFile)) {
      return refuse(
        "check_store",
        `the ledger of the run does not exist (${SAFETY_CODES.resume_store_missing})`,
        { code: SAFETY_CODES.resume_store_missing },
      );
    }
    const run = await deps.readRunOf(paths.dbFile);
    if (run === null) {
      return refuse(
        "read_run",
        `the ledger of the run does not hold a run of this round (${SAFETY_CODES.resume_no_run})`,
        { code: SAFETY_CODES.resume_no_run },
      );
    }
    if (run["state"] !== "paused" && run["state"] !== "active") {
      return refuse(
        "read_run",
        `the run ${String(run["run_id"])} is ${String(run["state"])} and does not wait for a human (${SAFETY_CODES.resume_run_not_paused})`,
        { code: SAFETY_CODES.resume_run_not_paused },
      );
    }
    const deadline = Date.parse(String(run["deadline_at"] ?? ""));
    if (!Number.isFinite(deadline) || deadline <= deps.now()) {
      // The grant of the owner may give the round the time it needs. The
      // grant is read here, before the work loop starts, because the work
      // loop only receives the grant when it starts: a round whose wall
      // clock is over may not be refused for that reason when a human
      // granted it more time.
      const extended = budgetGrantFile === null ? null : extendedDeadlineOf(budgetGrantFile, run, deadline, deps.now());
      if (extended === null) {
        return refuse(
          "read_run",
          `the run ${String(run["run_id"])} ran out of its wall clock at ${String(run["deadline_at"])} (${SAFETY_CODES.resume_deadline})`,
          { code: SAFETY_CODES.resume_deadline },
        );
      }
      record(
        "read_run",
        true,
        `the owner granted this round ${extended - deadline} more milliseconds; its wall clock is over and the grant covers it`,
      );
    } else {
      record("read_run", true, "the existing run can be checked for recovery and its wall clock is not over");
    }
    // The run that waits is the run that the resume continues. The
    // work-loop command of the round is told which run it continues, so
    // that it does not start a second one.
    waitingRunId = String(run["run_id"] ?? "");

    // The decision of the owner about a dispatch is consumed **once**.
    //
    // The real round `meet-us-20261204-5` of the 4th of December 2026
    // showed what happens when it is not: the second submission of the
    // same decision was not refused. The ledger only wrote "this time no
    // decision of a human is needed", the round went on, and the command
    // ended with the code 1 -- a reader could not tell a refusal from a
    // round that simply did not finish.
    //
    // So the host reads the ledger of the run before it starts anything:
    // a decision that was consumed already is refused there and then,
    // the refusal is written into the row of the round, and the counts of
    // the round stay where they were.
    if (releaseDispatchId !== null && releaseDispatchId !== undefined && releaseDispatchId !== "") {
      const consumed = readConsumedDecisions(paths.dbFile, waitingRunId);
      if (consumed.includes(releaseDispatchId)) {
        return refuse(
          "check_release_decision",
          `the decision about the dispatch ${releaseDispatchId} was already consumed; a decision of a human is consumed once (${SAFETY_CODES.resume_decision_consumed})`,
          { code: SAFETY_CODES.resume_decision_consumed, resumable: true },
        );
      }
      record(
        "check_release_decision",
        true,
        `the decision about the dispatch ${releaseDispatchId} was not consumed yet`,
      );
    }

    for (const port of [spec.instance_port, spec.core_port]) {
      if (!(await deps.portFree(port, LOOPBACK_HOST))) {
        return refuse(
          "check_ports",
          `the port ${port} of the run is already taken; the resume does not end a foreign process`,
        );
      }
    }
    record("check_ports", true, `the ports ${spec.instance_port} and ${spec.core_port} are free`);
  }

  // 9. The baseline of the write face, taken before the roles of the round
  // run. The tracked set is the write face of **this** round, not the whole
  // repository: a concurrent write of the host outside of that set is not
  // a breach of the round. The baseline of the whole repository is taken
  // apart: it exists to make a write of the host visible as a **scope
  // breach**, never as a change of the product.
  const writeFacePrefixes = relativePrefixes(paths.repoRoot, writeFacePrefixesOf(spec));
  // The paths that this round declares read-only are watched as well: a
  // change there has to be seen, or the declaration of the round would be
  // a promise that nobody checks.
  const readOnlyPrefixes = relativePrefixes(paths.repoRoot, readOnlyPrefixesOf(spec));
  const trackedPrefixes = [...new Set([...writeFacePrefixes, ...readOnlyPrefixes])];
  // The moment of the baseline is the **window of the round**: every write
  // that happened after it is a write of this round, and every write that
  // happened before it is not. The self-verification of the round is made
  // against this window and not against the state of the repository, so
  // that a file that the host changed before the round began is never
  // counted as a write of the round.
  const windowStartMs = deps.now();
  const before = snapshotScope(paths.repoRoot, { prefixes: trackedPrefixes });
  const repoBefore = snapshotRepository(paths.repoRoot);

  const guard = new RuntimeReadOnlyGuard({
    repoRoot: paths.repoRoot,
    stateFile: join(paths.tempRoot, "runtime-guard", `${spec.run_id}-violations.json`),
    runId: spec.run_id,
    now: deps.now,
  });
  guard.start();

  let held: { held: boolean; digest: string | null } | null = null;
  let phase: PhaseOutcome = {
    children: [],
    discovery: null,
    readiness: null,
    workLoop: null,
    failure: null,
  };
  try {
    try {
      const result = holdInstructionFile({
        source: paths.instructionFile,
        target: paths.holdInstructionFile,
      });
      held = { held: result.held, digest: result.digest };
      record(
        "hold_instruction_file",
        true,
        result.held
          ? `the instruction file of the repository was held for the round (digest=${String(result.digest).slice(0, 12)})`
          : "the repository holds no instruction file",
      );
    } catch (error) {
      const failure = captureFailure(error, "hold_instruction_file");
      failures.push(failure);
      record("hold_instruction_file", false, failure.message);
      throw error;
    }

    phase = await deps.runPhases({
      mode,
      spec,
      paths,
      digest,
      approval,
      env,
      credential,
      secrets,
      note,
      waitingRunId,
      budgetGrantFile,
      releaseDispatchId,
      record,
      deps,
      now: deps.now,
      guard,
      state,
    });
  } catch (error) {
    phase = {
      ...phase,
      failure: phase.failure ?? captureFailure(error, state.currentStep),
    };
  }
  // The failure of the phase is a failure of the round: it is listed with
  // the other failures of the round, so that a reader of the evidence sees
  // why the round stopped and not only that it stopped.
  if (phase.failure !== null && !failures.some((entry) => entry.message === phase.failure?.message)) {
    failures.push(phase.failure);
  }

  // The state of the write face after the roles of the round ran, before
  // the runner writes anything itself.
  const after = snapshotScope(paths.repoRoot, { prefixes: trackedPrefixes });
  // The paths that the project named as the products of a build. A build
  // rewrites them and removes from them whatever it does not produce any
  // more: that is the work of the build, not of the roles, and it is
  // recorded in the evidence instead of being judged as a breach.
  const derivedOutputRules = relativePrefixes(paths.repoRoot, derivedOutputPathsOf(spec));
  const face = compareWriteFace(before, after, {
    writeFacePrefixes,
    derivedOutputRules,
  });
  const repoAfter = snapshotRepository(paths.repoRoot);
  // The instruction file of the repository leaves for the duration of the
  // round and comes back: that move is the work of the round and is never
  // a breach of the scope.
  const ignoredPrefixes = relativePrefixes(paths.repoRoot, [
    spec.instruction_file.path,
    spec.hold_instruction_file.path,
  ]);
  const scope = compareRepository(repoBefore, repoAfter, {
    writeFacePrefixes,
    ignorePrefixes: ignoredPrefixes,
    derivedOutputRules,
  });

  // 10. The finalization. **Every step is protected** and the original
  // error of a failure is kept.
  if (held !== null && held.held) {
    try {
      const restored = restoreInstructionFile({
        source: paths.instructionFile,
        target: paths.holdInstructionFile,
        digest: held.digest,
      });
      record("restore_instruction_file", restored.restored, restored.reason);
    } catch (error) {
      const failure = captureFailure(error, "restore_instruction_file");
      failures.push(failure);
      record("restore_instruction_file", false, failure.message);
    }
  }
  for (const child of [...phase.children].reverse()) {
    try {
      const result = await stopChild({
        started: child.started,
        killImpl: deps.killImpl,
        aliveImpl: deps.aliveImpl,
        birthTimeImpl: deps.birthTimeImpl,
        waitMs: 20000,
        now: deps.now,
      });
      record(`stop_${child.what}`, result.stopped, result.reason ?? "the child was stopped");
    } catch (error) {
      const failure = captureFailure(error, `stop_${child.what}`);
      failures.push(failure);
      record(`stop_${child.what}`, false, failure.message);
    }
  }
  for (const [what, port] of [
    ["core", spec.core_port],
    ["instance", spec.instance_port],
  ] as const) {
    try {
      const released = await deps.waitPortReleased({
        port,
        host: LOOPBACK_HOST,
        timeoutMs: 20000,
      });
      record(`verify_${what}_port`, released.released, `the port ${port} is released`);
    } catch (error) {
      const failure = captureFailure(error, `verify_${what}_port`);
      failures.push(failure);
      record(`verify_${what}_port`, false, failure.message);
    }
  }
  guard.stop();

  // 11. The write face of the round and the scope of the repository.
  //
  // The baseline of the write face is the write face itself: the writes
  // inside it are the work of the round and are **counted**, and a file of
  // the write face that was deleted is a breach. The comparison of the
  // whole repository is a separate fact: a write of the host while the
  // round is alive is a **scope breach** that is recorded and is not
  // attributed to the roles, and a **deletion** outside the write face
  // stops the round.
  // A build product that a build removed is not a deletion of the source:
  // the rule of the round protects the source, not the leftovers of a
  // build. The products are counted and named in the evidence, so that
  // the fact is visible and not hidden.
  const deletedInsideFace = face.removed.filter(
    (file) =>
      isUnderAnyRule(file, writeFacePrefixes) &&
      !isDerivedArtifact(file, derivedOutputRules),
  );
  const deletedOutsideFace = scope.removed.filter(
    (file) =>
      !isUnderAnyRule(file, writeFacePrefixes) &&
      !isUnderAnyRule(file, ignoredPrefixes) &&
      !isDerivedArtifact(file, derivedOutputRules),
  );
  const derivedChanged = face.derived;
  const faceOk = deletedInsideFace.length === 0;
  record(
    "verify_write_face",
    faceOk,
    faceOk
      ? `every file that changed is inside the write face of the round (${face.insideWriteFace.length} file(s) in the write face, ${derivedChanged.length} file(s) are products of a build)`
      : `the files of the write face that were deleted: ${deletedInsideFace.join(", ")}`,
  );
  // The layers of the writes: when every changed file was written, and
  // who may be named as its writer.
  //
  // The claim of a round that it added no functionality is a claim about
  // the **writes of this round**. A comparison against the state of the
  // repository would also count the files that the host changed before the
  // round began, and a reader could not tell the two apart. The layers
  // say which is which, one file per row, with the moment of the write
  // and the writer that a write surface names — and they say in words
  // when no writer may be named.
  const roleWriteFaces: RoleWriteFace[] = (["orchestrator", "builder", "guardian"] as const).map(
    (role) => ({ role, rules: relativePrefixes(paths.repoRoot, spec.roles[role].write) }),
  );
  const writeLayers = layersOfWrites({
    root: paths.repoRoot,
    changed: face.changed,
    windowStartMs,
    roleWriteFaces,
  });
  const inRoundWrites = writeLayers.filter((layer) => layer.writtenInWindow);
  const unattributedWrites = inRoundWrites.filter((layer) => layer.writer === null);
  record(
    "verify_write_layers",
    true,
    inRoundWrites.length === 0
      ? `no file was written inside the window of the round (${writeLayers.length} file(s) changed, all of them before the round began)`
      : `${inRoundWrites.length} file(s) were written inside the window of the round; ${unattributedWrites.length} of them have no writer that may be named: ${unattributedWrites.map((layer) => layer.path).join(", ")}`,
  );
  // The narrowing of the round: a change under a path that this round
  // declared read-only is a breach of that declaration, and the round
  // fails on it. It is not a fact about the machine: the path was in the
  // tracked set of the round on purpose.
  const changedInReadOnly = changedUnderReadOnly(
    [...face.added, ...face.modified, ...face.removed],
    readOnlyPrefixes,
  );
  const readOnlyOk = changedInReadOnly.length === 0;
  record(
    "verify_read_only_face",
    readOnlyOk,
    readOnlyOk
      ? "no path that this round declared read-only changed"
      : `the paths that this round declared read-only changed: ${changedInReadOnly.join(", ")}`,
  );
  const scopeOk = deletedOutsideFace.length === 0;
  record(
    "verify_scope",
    scopeOk,
    scopeOk
      ? `the files that changed outside the write face of the round are recorded as scope breaches (${scope.breaches.length}); they are not attributed to the roles`
      : `the files outside the write face of the round that were deleted: ${deletedOutsideFace.join(", ")}`,
  );

  // 12. The evidence of the round, written before the dumps.
  const endedAt = new Date(deps.now()).toISOString();
  const failure = phase.failure ?? (failures.length > 0 ? (failures[0] ?? null) : null);
  const evidence: Record<string, unknown> = {
    schema: "maef.round-evidence/0.1.0",
    mode,
    run_id: spec.run_id,
    started_at: new Date(deps.now()).toISOString(),
    ended_at: endedAt,
    ok: failure === null && steps.every((step) => step.ok),
    failure,
    failures,
    approval: {
      approved_by: approval.approved_by,
      scope: approval.scope,
      status: approval.status,
      approved_at: approval.approved_at,
      expires_at: approval.expires_at ?? null,
      answer_source: approval.answer_source,
      package_digest: approval.package_digest,
      accepted_risks: [...spec.accepted_risks],
      accepted_dependency_exception: spec.accepted_dependency_exception,
    },
    model: { provider_id: spec.provider.id, model_id: spec.provider.model },
    ...(spec.role_models ? { role_models: spec.role_models } : {}),
    scope: scopeFacts,
    discovery: phase.discovery
      ? {
          store_id: phase.discovery["storeId"] ?? null,
          execution_epoch: phase.discovery["executionEpoch"] ?? null,
          pid: phase.discovery["pid"] ?? null,
          port: phase.discovery["port"] ?? null,
        }
      : null,
    readiness: phase.readiness ? { attempts: phase.readiness.attempts } : null,
    work_loop: phase.workLoop,
    write_face: {
      inside: face.insideWriteFace,
      removed: face.removed,
      added: face.added,
      modified: face.modified,
      outside: face.outside,
      // The products of a build that changed during the round. They are
      // recorded and they are not a breach: a build rewrites them and
      // removes from them whatever it does not produce any more.
      derived: derivedChanged,
      derived_output_paths: derivedOutputPathsOf(spec),
      derived_note:
        "the files under a path of the list are products of a build; their deletion or rewrite is recorded here and it is not a breach of the write face",
      // The layers of the writes of this round: the moment of every write
      // and the writer that may be named. The window of the round is the
      // moment the baseline was taken, so a file that was changed before
      // the round began is never counted as a write of the round.
      time_layers: writeLayers,
      in_round_writes: inRoundWrites,
      window_started_at: new Date(windowStartMs).toISOString(),
      time_layers_note:
        "every changed file of the tracked set, with the moment of its last write and the writer that a write surface names; a file with no named writer says so, and its content was not verified by a role",
    },
    // The narrowing of the round and what happened under it.
    read_only_face: {
      rules: readOnlyPrefixesOf(spec),
      changed: changedInReadOnly,
      note: "a change under a path that this round declared read-only is a breach of the declaration of the round",
    },
    scope_breach: {
      breaches: scope.breaches,
      deleted_outside: deletedOutsideFace,
      note:
        "a file that changed outside the write face of the round is a fact about the machine, not about the roles; the runtime read-only switch refuses the write of the host and records it",
    },
    runtime_violations: guard.violations(),
    steps,
  };

  const redacted = redactDeep(evidence, secrets);
  const text = JSON.stringify(redacted);
  if (leaks(text, secrets)) {
    const reason = "the evidence of the run carries a secret; it is not written";
    record("write_evidence", false, reason);
    return {
      ok: false,
      refused: false,
      reason,
      code: null,
      mode,
      run_id: spec.run_id,
      package_digest: digest,
      steps: redactDeep(steps, secrets),
      evidence: null,
      file: null,
      dumps: [],
      failures: redactDeep(failures, secrets),
      violations: guard.violations(),
      exitCode: 1,
    };
  }

  let file: string | null = null;
  try {
    const stamp = endedAt.replace(/[:.]/g, "-");
    file = writeEvidenceFile({
      dir: paths.evidenceDir,
      name: `${spec.run_id}-execution-${stamp}.json`,
      payload: redacted,
    });
  } catch (error) {
    const captured = captureFailure(error, "write_evidence");
    failures.push(captured);
    record("write_evidence", false, captured.message);
    return {
      ok: false,
      refused: false,
      reason: captured.message,
      code: captured.code,
      mode,
      run_id: spec.run_id,
      package_digest: digest,
      steps: redactDeep(steps, secrets),
      evidence: redacted,
      file: null,
      dumps: [],
      failures: redactDeep(failures, secrets),
      violations: guard.violations(),
      exitCode: 1,
    };
  }
  record("write_evidence", true, `the evidence of the run is written in ${file}`);

  // 13. The dumps of the ledger of the round. They come **after** the
  // evidence: a round that could not write its evidence never exports a
  // dump.
  let dumps: string[] = [];
  try {
    const exported = await deps.exportDumps({
      dbFile: paths.dbFile,
      dir: paths.evidenceDir,
      secrets,
    });
    dumps = exported.written;
    record(
      "export_dumps",
      exported.ok,
      exported.ok
        ? `the dumps of the ledger of the run are written (${exported.written.join(", ")})`
        : exported.problems.join("; "),
    );
    if (exported.failure) {
      failures.push(captureFailure(exported.failure, "export_dumps"));
    }
  } catch (error) {
    const captured = captureFailure(error, "export_dumps");
    failures.push(captured);
    record("export_dumps", false, captured.message);
  }

  const ok = failure === null && steps.every((step) => step.ok);
  // A round that a gate refused is not a round that did not finish. The
  // refusal of the guard of the binding is the one that happens most often:
  // the rules of the run may not change under it, so the round is stopped
  // on purpose and it may not be continued.
  const refused = phase.workLoop !== null && isWorkLoopRefusal(phase.workLoop);
  // The state of the run of the ledger: a round that ends while its run
  // is still active has lost its run, and the terminal row says so
  // instead of leaving the reader with nothing.
  let runState: string | null = null;
  try {
    const run = await deps.readRunOf(paths.dbFile);
    runState = run === null ? null : String(run["state"] ?? "");
  } catch {
    runState = null;
  }
  // What the answer of the work loop says about the run that stopped.
  //
  // A round that stopped on an upstream fault — a network fault of the
  // machine or an exhausted quota of the plan — is not a round that is
  // gone: the work of the round is not wrong and the round may go on
  // where it stopped. The next round continues THIS round: the same
  // round number, the same ledger, the original message is not sent
  // again.
  const continuation = readContinuationOf(phase.workLoop);
  const upstreamFault = continuation?.upstream_fault ?? null;
  // A round that ends while its run is still active has lost its run,
  // and the terminal row says so instead of leaving the reader with
  // nothing.
  //
  // A round that stopped on an upstream fault has **not** lost its run:
  // the world outside the round broke, the run of the ledger is still
  // there and the round may go on where it stopped. Such a round is
  // written down as "failed and resumable" and never as "lost", because
  // a lost round is a round that is gone and this one is not.
  const lost = !ok && !refused && upstreamFault === null && runState === "active";
  // The state of the round, as the terminal row writes it.
  const terminalState: "completed" | "failed" | "refused" | "lost" = refused
    ? "refused"
    : lost
      ? "lost"
      : ok
        ? "completed"
        : "failed";
  // Whether the round may go on where it stopped.
  //
  // A round that a gate refused may not be continued: the resume runs the
  // same guard and is refused as well. A round that ended is a round that
  // is done. Every other round — the one that stopped on an upstream
  // fault above all — may go on where it stopped.
  const resumable = refused ? false : !ok;
  // The three situations in which a new round may be opened, read out of
  // the one copy that the machine and the host share.
  const decision = decideResume({
    // The runner never opens a round on its own, and it never claims
    // that the binding of the round changed: the guard of the binding
    // is the one that says that.
    owner_says_restart: false,
    bound_thing_changed: false,
    // A round that may not go on is the third situation: the next round
    // is a new one.
    terminal_state_cannot_continue: !resumable,
  });
  // The default action of the round that comes next.
  //
  // A round that stopped on an upstream fault goes on: the default is to
  // continue this round. A round that a gate refused may not go on: that
  // is the third situation of the rule, and the default is a new round.
  // Every other round that did not finish may go on too, and the default
  // says the same thing.
  const defaultAction = decision.action;
  writeTerminal(
    terminalState,
    upstreamFault !== null
      ? "the upstream of the model"
      : refused
        ? "the guard of the binding of the run"
        : lost
          ? "the process of the round was lost"
          : ok
            ? "the work loop of the round"
            : "the host",
    resumable,
    upstreamFault !== null
      ? ROUND_TERMINAL_UPSTREAM_FAULT_REASON
      : failure?.code ?? null,
    upstreamFault !== null
      ? `the round stopped on an upstream fault (${upstreamFault}${failure === null || failure.code === null ? "" : `, ${failure.code}`}); this round may go on: the next round continues THIS round (the same round number, the same ledger, the original message is not sent again)`
      : refused
        ? "this run may not be continued: the resume runs the same guard of the binding and is refused as well; a new run and a decision of a human are needed"
        : lost
          ? "the run of the round was still active when the round ended; the round may be resumed with the same credential"
          : failure === null
            ? "the round ended with every step in order"
            : String(failure.message),
    defaultAction,
  );
  // The handover note of the round is written by the entry of the round
  // (the CLI), because the shape of the note belongs to the package of
  // the host and not to the runner.
  return {
    ok,
    refused,
    reason: failure === null ? null : redactDeep(failure.message, secrets),
    code: failure?.code ?? null,
    mode,
    run_id: spec.run_id,
    package_digest: digest,
    steps: redactDeep(steps, secrets),
    evidence: redacted,
    file,
    dumps,
    failures: redactDeep(failures, secrets),
    violations: guard.violations(),
    exitCode: refused ? RUNNER_EXIT.refused : ok ? 0 : 1,
    resumable,
    default_action: defaultAction,
  };
}

/**
 * Write the record of a refusal that happened before the round started.
 *
 * The record is a new file of the evidence directory of the round and it
 * never replaces another file.
 */
export function writeRefusalRecord({
  paths,
  runId,
  evidence,
}: {
  paths: RoundPaths;
  runId: string;
  evidence: unknown;
}): string | null {
  const stamp = String((evidence as { ended_at?: string })?.ended_at ?? new Date().toISOString()).replace(
    /[:.]/g,
    "-",
  );
  for (const name of [`${runId}-refusal-${stamp}.json`]) {
    try {
      return writeEvidenceFile({ dir: paths.evidenceDir, name, payload: evidence });
    } catch {
      // The file may exist already or the directory may not be writable; the
      // refusal is reported on the command line in any case.
    }
  }
  return null;
}

/** The prefixes that the round is watched in. */
export function trackedPrefixesOf(spec: RoundSpec): string[] {
  const prefixes = new Set<string>();
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    for (const entry of spec.roles[role].read) prefixes.add(entry);
    for (const entry of spec.roles[role].write) prefixes.add(entry);
  }
  prefixes.add(evidenceRuleOf(spec));
  return [...prefixes];
}

/**
 * The paths that this round declares read-only.
 *
 * The rules are read out of the spec of the round: they are the paths
 * that the task book of the round declares read-only, and the round is
 * watched in them so that a change there is visible.
 */
export function readOnlyPrefixesOf(spec: RoundSpec): string[] {
  const prefixes = new Set<string>();
  for (const rules of Object.values(spec.read_only_write_faces ?? {})) {
    for (const entry of rules ?? []) prefixes.add(entry);
  }
  return [...prefixes];
}

/**
 * The paths that this round declares as the products of a build.
 *
 * The list is what the project named in its standing grant
 * (`derived_output_paths`). It is **additional** to the default list of
 * the framework, which holds the names that the builds of every language
 * share (`target`, `build`, `dist`, …). The default is not written into
 * the spec: it is part of the framework, and a round of a newer release
 * judges a product of a build the same way as a round of an older one.
 */
export function derivedOutputPathsOf(spec: RoundSpec): string[] {
  return [...(spec.derived_output_paths ?? [])];
}

/**
 * The changed paths that lie under a path this round declared read-only.
 *
 * A change under such a path is a breach of the declaration of the round,
 * and the round fails on it. The rule of a path is the rule of the
 * framework: `a` is that path, `a/*` are the direct children of `a` and
 * `a/**` is the directory and everything below it.
 */
export function changedUnderReadOnly(
  changed: readonly string[],
  readOnlyPrefixes: readonly string[],
): string[] {
  return changed.filter((file) => isUnderAnyRule(file, readOnlyPrefixes)).sort();
}

/** The write face of the round: the places the round may write. */
export function writeFacePrefixesOf(spec: RoundSpec): string[] {
  const prefixes = new Set<string>();
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    for (const entry of spec.roles[role].write) prefixes.add(entry);
  }
  prefixes.add(evidenceRuleOf(spec));
  return [...prefixes];
}

/**
 * The rule of the evidence directory of the round.
 *
 * The evidence of the round is written by the host, not by a role, and it
 * is a directory: the rule is therefore the directory and everything below
 * it. It is not a rule of a role, and it does not widen the write face of
 * any of them.
 */
function evidenceRuleOf(spec: RoundSpec): string {
  const directory = spec.evidence_dir.replace(/\\/g, "/").replace(/\/+$/, "");
  return directory === "" ? "" : `${directory}/**`;
}

/**
 * The prefixes of the round, relative to the root of the repository.
 *
 * A rule keeps its shape: the wildcard of a rule of a directory is part of
 * the rule, and the rule is never resolved as a path of the file system
 * (a file system has no `**`).
 */
export function relativePrefixes(repoRoot: string, prefixes: string[]): string[] {
  const root = resolve(repoRoot);
  const result = new Set<string>();
  for (const prefix of prefixes) {
    const text = prefix.replace(/\\/g, "/").trim();
    if (text === "") continue;
    const wildcard = text.endsWith("/**") ? "/**" : text.endsWith("/*") ? "/*" : "";
    const base = wildcard === "" ? text : text.slice(0, -wildcard.length);
    if (base === "") continue;
    const resolved = resolve(root, base);
    const rel = relative(root, resolved).split("\\").join("/");
    if (rel === "" || rel.startsWith("..")) continue;
    result.add(wildcard === "" ? rel : `${rel}${wildcard}`);
  }
  return [...result];
}

/** Run one attempt of a round. */
export async function runRound({
  specFile,
  approvalFile,
  env = {},
  deps = {},
}: {
  specFile: string;
  approvalFile: string;
  env?: Record<string, string | undefined>;
  deps?: RunDeps;
}): Promise<RunOutcome> {
  return executeRound({ mode: "run", specFile, approvalFile, env, deps });
}
