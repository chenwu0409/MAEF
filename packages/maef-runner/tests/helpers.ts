/**
 * The fixture of a round for the tests of this package.
 *
 * The fixture builds a whole round outside of the repository: a project
 * directory, four materials, a fake installation of the runtime, an
 * instruction file, a spec of the round and an approval record of the
 * owner. Nothing of the real repository is touched by a test, and no
 * process is started: the phases of the round are injected.
 */

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { packageDigest } from "../src/digest.js";
import { resolveRoundPaths, RoundPaths, RoundSpec, scopeFactsOf } from "../src/round-spec.js";
import { modelPreferenceRoot } from "../src/model-choice.js";
import type { OwnerModelChoice } from "../src/model-choice.js";

/**
 * The directory of the model preferences of a fixture.
 *
 * The preferences are the state of the machine: they live in the runtime
 * data root, and the fixture writes them where the runner of the round
 * looks for them.
 */
export function fixturePreferenceRoot(fixture: RoundFixture): string {
  return modelPreferenceRoot(fixture.paths.runtimeRoot, fixture.paths.legacyLayout);
}

/** An explicit synthetic reply for preparation tests; never a real user's saved preference. */
export function fixtureModelChoice(): OwnerModelChoice {
  return { providerId: "minimax-cn-coding-plan-go", modelId: "fixture-model", source: "synthetic-owner-reply", reuse: "once" };
}

/** The moment of the fixture. It never moves, so a test is repeatable. */
export const FIXED_NOW = Date.parse("2026-11-19T10:00:00.000Z");

/** The name of the credential of the provider of the fixture. */
export const CREDENTIAL_ENV = "MINIMAX_API_KEY_GO";

/** The card of the ledger that the fixture binds its round to. */
export const FIXTURE_CARD_ID = "FIX-CARD-001";

/** The secret of the fixture. It is a fake one and it never leaves the disk. */
export const FAKE_SECRET = "fixture-secret-value-0000";

/** The whole fixture of one round. */
export interface RoundFixture {
  /** The temporary root of the round. */
  root: string;
  /** The project directory of the round. */
  projectDir: string;
  /**
   * The root of the framework of the round.
   *
   * A round with one root has the project directory as its framework
   * root, and the two are then the same directory.
   */
  frameworkDir: string;
  /** The file of the spec of the round. */
  specFile: string;
  /** The file of the approval record of the owner. */
  approvalFile: string;
  /** The spec of the round. */
  spec: RoundSpec;
  /** The paths of the round. */
  paths: RoundPaths;
  /** The directory the evidence of the round is written in. */
  evidenceDir: string;
  /** The directory the roles of the round may write. */
  writeDir: string;
  /** The directory the roles of the round may read but never write. */
  readDir: string;
  /** The file of the task book of the round. */
  taskInputFile: string;
  /** The file of the plan of the round. */
  planFile: string;
  /** The file of the configuration of the round. */
  configFile: string;
  /** The file of the configuration of the provider. */
  instanceConfigFile: string;
  /** The file of the installation of the runtime. */
  nativeBinary: string;
  /** The instruction file of the repository. */
  instructionFile: string;
  /** The file of the ledger of the one attempt. */
  ledgerFile: string;
  /** The moment of the fixture. */
  now: () => number;
  /** Remove the whole fixture from the disk. */
  cleanup: () => void;
}

/**
 * The dependencies of a runner that never starts a process.
 *
 * The phases of the round are injected: a test decides what the roles of
 * the round do. The ports are free, the ports are released and the dumps
 * of the ledger are not exported, because the ledger of the fixture does
 * not exist.
 */
export function runnerDeps(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    now: () => FIXED_NOW,
    sleep: async () => {},
    portFree: async () => true,
    waitPortReleased: async () => ({ released: true }),
    runPhases: async () => ({
      children: [],
      discovery: { storeId: "store-fixture", executionEpoch: 1, pid: 4242, port: 52390 },
      readiness: { attempts: 1 },
      workLoop: {
        exit_code: 0,
        timed_out: false,
        stdout: "",
        stderr: "",
        error: null,
      },
      failure: null,
    }),
    exportDumps: async () => ({ ok: true, written: [], problems: [], failure: null }),
    readRunOf: async () => null,
    ...overrides,
  };
}

/** The environment of a round that carries the one approved credential. */
export function runnerEnv(): Record<string, string> {
  return { [CREDENTIAL_ENV]: FAKE_SECRET };
}

/** The digest of a text, in the shape of a sha256. */
export function sha256Of(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function writeFile(file: string, text: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, { encoding: "utf8" });
  return file;
}

/**
 * Build a whole round outside of the repository.
 *
 * The options change the round in one place only, so that a test that
 * breaks a contract breaks exactly one gate.
 */
export function makeRoundFixture(
  options: {
    runId?: string;
    taskInput?: string;
    acceptedRisks?: string[];
    /**
     * Build a round with **two roots**.
     *
     * The project directory is then the code of the product and the
     * framework root is another directory: the artifacts of the round,
     * the evidence and the program of the runner live in the framework
     * root, and not one byte of them enters the project directory.
     */
    twoRoots?: boolean;
    /**
     * Build a round with **three roots**.
     *
     * The installation directory (read only), the project directory of
     * the business and the runtime data root are three different places:
     * the whole life of the round lives in the runtime data root, and
     * nothing of it enters the other two.
     */
    threeRoots?: boolean;
    mutateSpec?: (spec: RoundSpec) => void;
    /**
     * The acceptance entries of the card of the fixture, and the ones the
     * round delivers (the column `round_acceptance_ac_ids` of the ledger).
     */
    cardAcIds?: string[];
    roundAcceptanceAcIds?: string[];
  } = {},
): RoundFixture {
  const root = mkdtempSync(join(tmpdir(), "maef-runner-test-"));
  const projectDir = join(root, "project");
  const frameworkDir = options.twoRoots === true ? join(root, "framework") : projectDir;
  mkdirSync(frameworkDir, { recursive: true });
  const runId = options.runId ?? "run-test-01";
  // The three roots of a round of the newer releases: the installation is
  // read only, the project directory is the business, and the runtime
  // data root holds the whole life of the round.
  const threeRoots = options.threeRoots === true;
  const installDir = threeRoots ? join(root, "install") : frameworkDir;
  const runtimeDir = threeRoots ? join(root, "runtime") : frameworkDir;
  const roundRoot = threeRoots ? join(runtimeDir, "projects", "fixture", "runs", runId) : root;
  const materialsRoot = threeRoots ? join(roundRoot, "materials") : join(projectDir, "materials");
  if (threeRoots) mkdirSync(installDir, { recursive: true });

  const configFile = writeFile(
    join(materialsRoot, "config", "work-loop.config.json"),
    `${JSON.stringify({ run_id: runId, task_ref: FIXTURE_CARD_ID }, null, 2)}\n`,
  );
  const instanceConfigFile = writeFile(
    join(materialsRoot, "instance-config", "opencode.json"),
    `${JSON.stringify({ provider: "fixture" }, null, 2)}\n`,
  );
  const taskInputFile = writeFile(
    join(materialsRoot, "tasks", "task-input.md"),
    options.taskInput ?? "# the task of the fixture\n\none small step at a time.\n\n## 本轮要验清单\n\n- the fixture takes one small step at a time\n",
  );
  const planFile = writeFile(
    join(materialsRoot, "plan", "plan.md"),
    "# the plan of the fixture\n\none small step at a time.\n",
  );

  const nativeBinary = writeFile(join(root, "opencode-fixture.exe"), "fixture-binary-bytes");
  const instructionFile = writeFile(
    join(projectDir, "AGENTS.md"),
    "# the instruction file of the fixture\n",
  );
  const evidenceDir = threeRoots ? join(roundRoot, "evidence") : join(frameworkDir, "evidence");
  const writeDir = join(projectDir, "packages", "maef-fixture");
  const readDir = join(projectDir, "docs");
  mkdirSync(writeDir, { recursive: true });
  mkdirSync(readDir, { recursive: true });
  writeFileSync(join(readDir, "design.md"), "# the design of the fixture\n");

  const ledgerFile = threeRoots
    ? join(roundRoot, "run", "attempt-ledger", `${runId}-attempt.json`)
    : join(root, "attempt-ledger", `${runId}-attempt.json`);
  const instanceDataDir = threeRoots ? join(roundRoot, "instance") : join(root, "instance-data");
  // The ledger of the project: the card of the round lives in it, and the
  // preparation refuses a round that names no card of this ledger.
  writeFile(
    join(projectDir, ".sop", "tasks.json"),
    `${JSON.stringify({
      schema_version: "0.1.0",
      release: { id: "fixture", required_task_ids: [], required_ac_ids: [] },
      tasks: [
        {
          id: FIXTURE_CARD_ID,
          title: "the card of the fixture",
          status: "planned",
          verification: "not_run",
          ac_ids: options.cardAcIds ?? ["AC-FIX-001"],
          ...(options.roundAcceptanceAcIds === undefined
            ? {}
            : { round_acceptance_ac_ids: options.roundAcceptanceAcIds }),
          depends_on: [],
          implementation: [],
          tests: [],
          evidence: [],
        },
      ],
    }, null, 2)}\n`,
  );

  const spec: RoundSpec = {
    schema_version: "0.1.0",
    run_id: runId,
    project_dir: projectDir,
    ...(options.twoRoots === true ? { framework_root: frameworkDir } : {}),
    ...(threeRoots
      ? { install_root: installDir, runtime_root: runtimeDir, project_ref: "fixture" }
      : {}),
    instance_port: 52290,
    core_port: 52390,
    provider: {
      id: "fixture-provider",
      model: "fixture-model",
      credential_env: CREDENTIAL_ENV,
      config_path: instanceConfigFile,
      native_binary: { path: nativeBinary, sha256: sha256Of("fixture-binary-bytes") },
    },
    limits: { budget: 3, wall_clock_ms: 600000, request_timeout_ms: 30000 },
    materials: {
      config: configFile,
      instance_config: instanceConfigFile,
      task_input: taskInputFile,
      plan: planFile,
    },
    roles: {
      orchestrator: {
        read: [readDir],
        write: [writeDir],
        commands: ["git status --short"],
        network: [],
      },
      builder: {
        read: [readDir],
        write: [writeDir],
        commands: ["pnpm run typecheck"],
        network: [],
      },
      guardian: {
        read: [readDir],
        write: [writeDir],
        commands: ["pnpm run typecheck"],
        network: [],
      },
    },
    evidence_dir: evidenceDir,
    temp_root: threeRoots ? roundRoot : root,
    instance_data_dir: instanceDataDir,
    attempt_ledger: ledgerFile,
    instruction_file: { path: instructionFile, sha256: sha256Of("# the instruction file of the fixture\n") },
    hold_instruction_file: { path: join(roundRoot, "materials", "held-instruction-file", "AGENTS.md") },
    accepted_risks: options.acceptedRisks ?? ["R-FIX-01", "R-FIX-08"],
    accepted_dependency_exception: "R-FIX-04",
  };
  options.mutateSpec?.(spec);

  const specFile = join(root, "round-spec.json");
  writeFileSync(specFile, `${JSON.stringify(spec, null, 2)}\n`, { encoding: "utf8" });

  const paths = resolveRoundPaths(spec);
  const approvalFile = join(root, "approval.json");
  writeApproval(approvalFile, spec, specFile, paths);

  return {
    root,
    projectDir,
    frameworkDir,
    specFile,
    approvalFile,
    spec,
    paths,
    evidenceDir,
    writeDir,
    readDir,
    taskInputFile,
    planFile,
    configFile,
    instanceConfigFile,
    nativeBinary,
    instructionFile,
    ledgerFile,
    now: () => FIXED_NOW,
    cleanup: () => {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // The temporary directory of a test is left to the operating system.
      }
    },
  };
}

/**
 * Write the approval record of the owner for a round.
 *
 * The record binds the digest of the materials and the scope facts of the
 * round: it is written the way the owner writes it, with the words of a
 * human as the source of the answer.
 */
export function writeApproval(
  file: string,
  spec: RoundSpec,
  specFile: string,
  paths: RoundPaths,
  overrides: Record<string, unknown> = {},
): string {
  const record = {
    scope: "the round of the fixture",
    status: "approved",
    approved_by: "the owner of the fixture",
    approved_at: new Date(FIXED_NOW - 60_000).toISOString(),
    expires_at: new Date(FIXED_NOW + 60 * 60_000).toISOString(),
    answer_source: "owner",
    package_digest: packageDigest(spec, specFile),
    scope_facts: scopeFactsOf(spec, paths),
    accepted_risks: [...spec.accepted_risks],
    accepted_dependency_exception: spec.accepted_dependency_exception,
    ...overrides,
  };
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8" });
  return file;
}
