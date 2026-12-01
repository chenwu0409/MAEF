import { VERIFIED_PROVIDER_ROUTES } from "../../maef-adapter-opencode/dist/provider-route.js";
/**
 * The round spec: the single source of the scope facts of a round.
 *
 * The spec is a JSON file that the owner reads and that the runner obeys.
 * It is validated against the contract of the repository
 * (`schemas/round-spec.schema.json`) and against the rules that a JSON
 * Schema cannot express: the two ports of the round have to be different,
 * the ledger of the attempt has to live inside the approved temporary root
 * and the evidence of the round has to live inside the runtime data root.
 *
 * The spec carries three roots. `project_dir` is the code of the product.
 * `install_root` is the installation of MAEF, which is read only.
 * `runtime_root` is the place of the machine where the run lives. A spec
 * of the older releases names a `framework_root` instead and keeps the
 * layout of the past.
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { SAFETY_CODES } from "./lib/contract.js";
import { describeSchemaError, validateAgainstSchema } from "./json-schema.js";
import { RunRefused } from "./errors.js";

/** The face of one role of the round. */
export interface RoleFace {
  read: string[];
  write: string[];
  commands: string[];
  network: string[];
}

/** The provider of the round. */
export interface ProviderSpec {
  id: string;
  model: string;
  credential_env: string;
  config_path: string;
  native_binary: { path: string; sha256: string };
}

/** The limits of the round. */
export interface LimitsSpec {
  budget: number;
  wall_clock_ms: number;
  request_timeout_ms: number;
}

/** The four frozen materials of the round. */
export interface MaterialsSpec {
  budget_grant?: string;
  config: string;
  instance_config: string;
  task_input: string;
  plan: string;
}

/**
 * One instruction source that a human approved.
 *
 * The shape is the one that the scope of the round carries: the kind
 * of the source, the name of the file and the digest of its content.
 */
export interface ApprovedInstructionSource {
  readonly kind: string;
  readonly name: string;
  readonly sha256?: string;
}

/** The spec of one round. */
export interface RoundSpec {
  schema_version: string;
  run_id: string;
  project_dir: string;
  /**
   * The installation directory of MAEF: the program, the contract, the
   * role assets and the templates.
   *
   * The directory is **read only**: a round writes nothing into it, and
   * the whole directory may be replaced by a newer release at any time.
   * A spec that names none takes the place of the running program, which
   * is the installation of the package the round runs from.
   */
  install_root?: string;
  /**
   * The runtime data root of MAEF: the place of the machine where the
   * runs live.
   *
   * Every artifact of a round is inside it: the frozen materials, the
   * ledger of the run, the data of the isolated instance, the evidence,
   * the snapshots and the logs. The runs are grouped by project and by
   * round:
   *
   * ```text
   * <runtime root>/projects/<project ref>/runs/<run id>/
   *   materials/ run/ instance/ evidence/ snapshots/ logs/
   * ```
   *
   * A spec that names none keeps the layout of the older releases: the
   * artifacts of the round live under the framework root of the spec.
   */
  runtime_root?: string;
  /**
   * The identifier of the project inside the runtime data root.
   *
   * It is the name of the project in the ledger of the round
   * (`project_ref`); the runtime data root groups the runs by it.
   */
  project_ref?: string;
  /**
   * The root of the framework of MAEF.
   *
   * @deprecated The field belongs to the layout of the older releases.
   * A new round names `install_root` and `runtime_root` instead. A spec
   * that names this field and no runtime root keeps the old layout, so
   * that the rounds of the past stay readable.
   */
  framework_root?: string;
  instance_port: number;
  core_port: number;
  provider: ProviderSpec;
  role_models?: Record<"orchestrator" | "builder" | "guardian", { provider_id: string; model_id: string; credential_env: string }>;
  limits: LimitsSpec;
  materials: MaterialsSpec;
  roles: { orchestrator: RoleFace; builder: RoleFace; guardian: RoleFace };
  /**
   * The paths that this round declares read-only.
   *
   * The field is how the narrowing of the task book becomes a fact that
   * the round can judge: the paths are taken away from the write face of
   * the role, the runtime refuses a write there, and a change there is a
   * breach of the declaration of the round and not a fact of the machine.
   */
  read_only_write_faces?: Partial<Record<"orchestrator" | "builder" | "guardian", string[]>>;
  evidence_dir: string;
  temp_root: string;
  instance_data_dir: string;
  attempt_ledger: string;
  instruction_file: { path: string; sha256: string | null };
  hold_instruction_file: { path: string };
  /**
   * The instruction sources that a human approved for this round.
   *
   * A source is a file that the runtime may read as an instruction
   * besides the prompt that the host writes. Every entry names the
   * file by an absolute path and carries the digest of its content: a
   * file whose content changed is not the approved file.
   *
   * The list is a fact of the round and not a reading: the approval
   * record of the owner is bound to it, and a round whose list changed
   * needs a new approval.
   */
  instruction_sources?: readonly ApprovedInstructionSource[];
  /**
   * The paths that this round declares as the products of a build.
   *
   * A build writes them and removes from them whatever it does not
   * produce any more. The rule of the round protects the **source**: a
   * product of a build that is deleted or rewritten is recorded in the
   * evidence and is not a breach.
   *
   * The list is **additional** to the default list of the framework
   * (`target`, `build`, `dist`, `out`, `coverage`, `obj`,
   * `node_modules`, `.dart_tool`, `.next`, `.nuxt`, `.svelte-kit`,
   * `.gradle`, `.venv`, `__pycache__`, `.pytest_cache`, `.mypy_cache`),
   * which holds the names that the builds of every language share. The
   * default is not written into the spec: it is part of the framework.
   *
   * The list is a fact of the scope of the round and the approval record
   * of the owner is bound to it.
   */
  derived_output_paths?: readonly string[];
  accepted_risks: string[];
  accepted_dependency_exception: string;
}

/** The paths of the round, derived from the spec. */
export interface RoundPaths {
  /**
   * The root of the project of the round: the code that the roles read
   * and write. It is the repository of the round, and it is **not** the
   * place where MAEF keeps its own files.
   */
  repoRoot: string;
  /**
   * The installation directory of MAEF: the program, the contract, the
   * role assets and the templates. Nothing is written into it.
   */
  installRoot: string;
  /**
   * The runtime data root of MAEF: the place of the machine where the
   * run of this round lives.
   */
  runtimeRoot: string;
  /**
   * The identifier of the project inside the runtime data root.
   */
  projectRef: string;
  /**
   * The directory of this round inside the runtime data root.
   *
   * It is `<runtime root>/projects/<project ref>/runs/<run id>`, and the
   * id of the round is written into it exactly once.
   */
  roundRoot: string;
  /**
   * True when the round keeps the layout of the older releases.
   *
   * A spec of the older releases names a framework root and no runtime
   * root; its artifacts live under the framework root, and it stays that
   * way so that the rounds of the past stay readable.
   */
  legacyLayout: boolean;
  packageRoot: string;
  runDir: string;
  coreDataDir: string;
  evidenceDir: string;
  tempRoot: string;
  instanceDataDir: string;
  ledgerFile: string;
  ledgerDir: string;
  ledgerName: string;
  configFile: string;
  providerConfigSource: string;
  taskInputFile: string;
  planFile: string;
  instructionFile: string;
  holdInstructionFile: string;
  cliFile: string;
  dbFile: string;
}

/** The verdict of the validation of a spec. */
export interface SpecVerdict {
  ok: boolean;
  problems: string[];
  spec: RoundSpec | null;
}

/** The root of the repository of MAEF. */
export function repositoryRoot(): string {
  const override = process.env["MAEF_REPO_ROOT"];
  if (typeof override === "string" && override.trim() !== "") return resolve(override);
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "..", "..");
}

/**
 * The runtime data root of the machine when the round names none.
 *
 * The data root of MAEF is the place where the machine keeps what it
 * produced: `MAEF_HOME` when the owner named one, and the local data
 * directory of the machine otherwise.
 */
export function defaultRuntimeRoot(): string {
  const home = process.env["MAEF_HOME"];
  if (typeof home === "string" && home.trim() !== "") return resolve(home);
  if (process.platform === "win32") {
    const local = process.env["LOCALAPPDATA"];
    const base = typeof local === "string" && local.trim() !== "" ? local : join(homedir(), "AppData", "Local");
    return join(base, "MAEF");
  }
  return join(homedir(), ".local", "share", "MAEF");
}

/**
 * The installation directory of the round.
 *
 * The installation is the place of the program: it is read only, and a
 * new release may replace it as a whole.
 */
export function installRootOf(spec: RoundSpec): string {
  const named = spec.install_root;
  if (typeof named === "string" && named.trim() !== "") return resolve(named);
  return repositoryRoot();
}

/**
 * The runtime data root of the round.
 *
 * A spec that names one has it. A spec of the older releases has the
 * framework root, which is where the artifacts of those rounds live; a
 * spec of the older releases that names no framework root has the
 * project directory, which is the behaviour of every round that was
 * written before the field existed.
 */
export function runtimeRootOf(spec: RoundSpec): string {
  const named = spec.runtime_root;
  if (typeof named === "string" && named.trim() !== "") return resolve(named);
  const legacy = spec.framework_root;
  if (typeof legacy === "string" && legacy.trim() !== "") return resolve(legacy);
  return resolve(spec.project_dir);
}

/**
 * True when the round keeps the layout of the older releases.
 *
 * A spec that names no runtime root keeps the layout of the past, so
 * that the rounds that are done stay readable.
 */
export function usesLegacyLayout(spec: RoundSpec): boolean {
  const named = spec.runtime_root;
  return typeof named !== "string" || named.trim() === "";
}

/**
 * The identifier of the project inside the runtime data root.
 *
 * The name comes from the round itself (`project_ref`), and a round that
 * names none takes the name of the directory of the project. The name is
 * a name of a directory and nothing else: it may not carry a path.
 */
export function projectRefOf(spec: RoundSpec): string {
  const named = spec.project_ref;
  if (typeof named === "string" && named.trim() !== "") return named.trim();
  const base = resolve(spec.project_dir).split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return clean === "" ? "project" : clean;
}

/** The contract of the round spec. */
export function roundSpecSchemaPath(): string {
  return join(repositoryRoot(), "schemas", "round-spec.schema.json");
}

/** Read the contract of the round spec. */
export function readRoundSpecSchema(): Record<string, unknown> {
  const file = roundSpecSchemaPath();
  if (!existsSync(file)) {
    throw new RunRefused(
      `the contract of the round spec does not exist (${SAFETY_CODES.spec_missing})`,
      { code: SAFETY_CODES.spec_missing, safe: true, file },
    );
  }
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    throw new RunRefused(
      `the contract of the round spec is not valid JSON (${SAFETY_CODES.spec_invalid_json})`,
      { code: SAFETY_CODES.spec_invalid_json, safe: true, file },
    );
  }
}

/** True when a path lies strictly inside a root. */
function isInside(root: string, target: string): boolean {
  const normalizedRoot = resolve(root).replace(/[\\/]+$/, "").toLowerCase();
  const normalizedTarget = resolve(target).replace(/[\\/]+$/, "").toLowerCase();
  if (normalizedRoot === normalizedTarget) return false;
  return normalizedTarget.startsWith(`${normalizedRoot}${sep}`);
}

/**
 * The rules that a JSON Schema cannot express.
 *
 * They are the rules of the round itself: the two ports have to be
 * different, the ledger of the attempt has to live inside the approved
 * temporary root and the evidence of the round has to live inside the
 * runtime data root.
 *
 * A round of the newer releases keeps its whole life in the runtime data
 * root: the evidence, the temporary root, the data of the isolated
 * instance and the ledger of the attempt all live inside it, and none of
 * them lives inside the project of the business or inside the
 * installation, which is read only.
 *
 * A spec of the older releases names a framework root and no runtime
 * root: it keeps the rule of the past, that the evidence lives inside
 * the framework root.
 */
export function checkScopeFacts(spec: RoundSpec): string[] {
  const problems: string[] = [];
  if (spec.instance_port === spec.core_port) {
    problems.push(
      `the instance port and the Core port of the round are both ${spec.instance_port}; the two ports have to be different`,
    );
  }
  if (!isInside(spec.temp_root, spec.instance_data_dir)) {
    problems.push("the data of the isolated instance is not inside the approved temporary root");
  }
  if (!isInside(spec.temp_root, spec.attempt_ledger)) {
    problems.push("the ledger of the attempt is not inside the approved temporary root");
  }
  if (usesLegacyLayout(spec)) {
    const frameworkRoot = spec.framework_root ?? spec.project_dir;
    if (!isInside(frameworkRoot, spec.evidence_dir)) {
      problems.push("the evidence directory of the round is not inside the framework directory");
    }
  } else {
    const runtimeRoot = runtimeRootOf(spec);
    if (!isInside(runtimeRoot, spec.evidence_dir)) {
      problems.push("the evidence directory of the round is not inside the runtime data root");
    }
    if (!isInside(runtimeRoot, spec.temp_root)) {
      problems.push("the temporary root of the round is not inside the runtime data root");
    }
    // The installation is read only, and the project of the business holds
    // the knowledge of the business: neither of the two holds a byte of
    // the run.
    for (const [label, path] of [
      ["the evidence directory of the round", spec.evidence_dir],
      ["the temporary root of the round", spec.temp_root],
      ["the data of the isolated instance", spec.instance_data_dir],
      ["the ledger of the attempt", spec.attempt_ledger],
    ] as const) {
      if (isInside(installRootOf(spec), path)) {
        problems.push(`${label} is inside the installation directory, which is read only`);
      }
      if (isInside(resolve(spec.project_dir), path)) {
        problems.push(`${label} is inside the project directory of the business`);
      }
    }
  }
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    if (spec.roles[role].network.length > 0) {
      problems.push(`the role ${role} of the round was granted a host`);
    }
  }
  if (spec.role_models) {
    for (const selection of Object.values(spec.role_models)) {
      const route = VERIFIED_PROVIDER_ROUTES.find(r => r.providerId === selection.provider_id);
      if (!route || route.credentialEnv !== selection.credential_env) problems.push("unverified role credential route");
    }
    const first = spec.role_models.orchestrator;
    if (first.provider_id !== spec.provider.id || first.model_id !== spec.provider.model || first.credential_env !== spec.provider.credential_env) problems.push("primary selection differs from orchestrator");
  }
  if (spec.provider.credential_env.trim() === "") {
    problems.push("the provider of the round names no credential");
  }
  return problems;
}

/**
 * Validate a value as the spec of a round.
 *
 * The answer is the list of the problems: an empty list means that the
 * value obeys the contract of the repository and the rules of the round.
 */
export function validateRoundSpec(value: unknown): SpecVerdict {
  const schema = readRoundSpecSchema();
  const errors = validateAgainstSchema(schema, value);
  if (errors.length > 0) {
    return {
      ok: false,
      problems: errors.map((error) => describeSchemaError(error)),
      spec: null,
    };
  }
  const spec = value as RoundSpec;
  const problems = checkScopeFacts(spec);
  return { ok: problems.length === 0, problems, spec: problems.length === 0 ? spec : spec };
}

/**
 * Read the spec of a round.
 *
 * The file has to exist, it has to be valid JSON and it has to obey the
 * contract. A refusal carries the fixed code of the problem.
 */
export function readRoundSpec(file: string): RoundSpec {
  if (typeof file !== "string" || file.trim() === "") {
    throw new RunRefused(
      `the round has no spec (${SAFETY_CODES.spec_missing})`,
      { code: SAFETY_CODES.spec_missing, safe: true },
    );
  }
  if (!existsSync(file)) {
    throw new RunRefused(
      `the spec of the round does not exist (${SAFETY_CODES.spec_missing})`,
      { code: SAFETY_CODES.spec_missing, safe: true, file },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new RunRefused(
      `the spec of the round is not valid JSON (${SAFETY_CODES.spec_invalid_json})`,
      { code: SAFETY_CODES.spec_invalid_json, safe: true, file },
    );
  }
  const verdict = validateRoundSpec(parsed);
  if (!verdict.ok || verdict.spec === null) {
    throw new RunRefused(
      `the spec of the round does not obey the contract (${SAFETY_CODES.spec_invalid}): ${verdict.problems.join("; ")}`,
      { code: SAFETY_CODES.spec_invalid, safe: true, file, problems: verdict.problems },
    );
  }
  return verdict.spec;
}

/**
 * The paths of the round, derived from the spec.
 *
 * Every path of the round comes from the spec or from one of its roots;
 * the runner never guesses a directory of its own.
 *
 * The roots are separate on purpose:
 *
 * - the **project directory** holds the code of the product and the
 *   knowledge of the business;
 * - the **installation directory** holds the program of MAEF: the
 *   contract, the role assets and the templates. It is read only;
 * - the **runtime data root** holds the life of the machine: the
 *   materials of the round, the ledger of the run, the data of the
 *   isolated instance, the evidence, the snapshots and the logs. The
 *   rounds are grouped by project and by round:
 *
 * ```text
 * <runtime root>/projects/<project ref>/runs/<run id>/
 *   materials/ run/ instance/ evidence/ snapshots/ logs/
 * ```
 *
 * A spec of the older releases names a framework root and no runtime
 * root: it keeps the layout of the past, so that the rounds that are
 * done stay readable.
 */
export function resolveRoundPaths(spec: RoundSpec): RoundPaths {
  const repoRoot = resolve(spec.project_dir);
  const installRoot = installRootOf(spec);
  const runtimeRoot = runtimeRootOf(spec);
  const projectRef = projectRefOf(spec);
  const legacy = usesLegacyLayout(spec);
  const legacyRoot = resolve(spec.framework_root ?? spec.project_dir);
  const roundRoot = legacy
    ? join(legacyRoot, "build", "three-role-live", spec.run_id)
    : join(runtimeRoot, "projects", projectRef, "runs", spec.run_id);
  const packageRoot = legacy ? roundRoot : join(roundRoot, "materials");
  const runDir = legacy ? join(packageRoot, "run") : join(roundRoot, "run");
  const ledgerFile = resolve(spec.attempt_ledger);
  return {
    repoRoot,
    installRoot,
    runtimeRoot,
    projectRef,
    roundRoot,
    legacyLayout: legacy,
    packageRoot,
    runDir,
    coreDataDir: legacy ? join(packageRoot, "core-data") : join(roundRoot, "run", "core-data"),
    evidenceDir: resolve(spec.evidence_dir),
    tempRoot: resolve(spec.temp_root),
    instanceDataDir: resolve(spec.instance_data_dir),
    ledgerFile,
    ledgerDir: dirname(ledgerFile),
    ledgerName: ledgerFile.split(/[\\/]/).pop() ?? "attempt.json",
    configFile: resolve(spec.materials.config),
    providerConfigSource: resolve(spec.materials.instance_config),
    taskInputFile: resolve(spec.materials.task_input),
    planFile: resolve(spec.materials.plan),
    instructionFile: resolve(spec.instruction_file.path),
    holdInstructionFile: resolve(spec.hold_instruction_file.path),
    cliFile: join(installRoot, "packages", "maef-cli", "dist", "cli.js"),
    dbFile: join(runDir, "work-loop.db"),
  };
}

/**
 * The scope facts of the round.
 *
 * The facts are derived from the spec alone: the approval record of the
 * owner is bound to them, and a round that changed its spec changed its
 * scope and needs a new approval.
 */
export function scopeFactsOf(spec: RoundSpec, paths: RoundPaths): Record<string, unknown> {
  const files = new Set<string>();
  const writeFiles = new Set<string>();
  const commands = new Set<string>();
  // The instruction sources that a human approved: they are a part of
  // the scope of the round, and the approval record is bound to them.
  const approvedInstructionSources = spec.instruction_sources ?? [];
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    for (const entry of spec.roles[role].read) files.add(entry);
    for (const entry of spec.roles[role].write) {
      files.add(entry);
      writeFiles.add(entry);
    }
    for (const entry of spec.roles[role].commands) commands.add(entry);
  }
  return {
    provider_id: spec.provider.id,
    model_id: spec.provider.model,
    ...(spec.role_models ? { role_models: spec.role_models } : {}),
    budget: spec.limits.budget,
    wall_clock_ms: spec.limits.wall_clock_ms,
    request_timeout_ms: spec.limits.request_timeout_ms,
    deny_all: false,
    allowed_instruction_sources: approvedInstructionSources.length > 0 ? "declared" : "empty",
    instruction_sources: approvedInstructionSources.map((entry) => ({
      kind: entry.kind,
      name: entry.name,
      ...(entry.sha256 === undefined ? {} : { sha256: entry.sha256 }),
    })),
    hold_instruction_file: true,
    // The paths that this round declares as the products of a build.
    // They are a part of the scope: the approval record of the owner is
    // bound to them, like to every other fact of the scope.
    ...(spec.derived_output_paths && spec.derived_output_paths.length > 0
      ? { derived_output_paths: [...spec.derived_output_paths] }
      : {}),
    host: "127.0.0.1",
    instance_port: spec.instance_port,
    core_port: spec.core_port,
    approved_temp_root: normalizeForFacts(spec.temp_root),
    project_dir: normalizeForFacts(spec.project_dir),
    // The framework root is a fact of the scope only when the spec names
    // one: a spec with one root has nothing more to say than the project
    // directory that it already carries.
    ...(spec.framework_root === undefined
      ? {}
      : { framework_root: normalizeForFacts(spec.framework_root) }),
    // The installation directory and the runtime data root are facts of
    // the scope of a round of the newer releases: they say where the
    // program was read from and where the run was written to.
    ...(spec.runtime_root === undefined
      ? {}
      : {
        install_root: normalizeForFacts(paths.installRoot),
        runtime_root: normalizeForFacts(paths.runtimeRoot),
        project_ref: paths.projectRef,
      }),
    instance_data_dir: normalizeForFacts(spec.instance_data_dir),
    provider_config_path: normalizeForFacts(spec.provider.config_path),
    native_binary: normalizeForFacts(spec.provider.native_binary.path),
    native_binary_sha256: spec.provider.native_binary.sha256,
    files: [...files],
    write_files: [...writeFiles],
    commands: [...commands],
    roles: {
      orchestrator: { ...spec.roles.orchestrator },
      builder: { ...spec.roles.builder },
      guardian: { ...spec.roles.guardian },
    },
    accepted_dependency_exception: spec.accepted_dependency_exception,
    evidence_dir: normalizeForFacts(paths.evidenceDir),
    attempt_ledger: normalizeForFacts(paths.ledgerFile),
    instruction_file: normalizeForFacts(paths.instructionFile),
    instruction_file_sha256: spec.instruction_file.sha256,
  };
}

/** Normalize a path for the comparison of two paths on Windows. */
export function normalizeForFacts(value: string): string {
  return String(value)
    .replace(/\//g, "\\")
    .replace(/\\+$/, "")
    .toLowerCase();
}

/** True when a path is inside the project directory of the round. */
export function isInsideProject(spec: RoundSpec, target: string): boolean {
  const root = resolve(spec.project_dir);
  const resolved = isAbsolute(target) ? resolve(target) : resolve(root, target);
  const rel = relative(root, resolved);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith(`..${sep}`);
}
