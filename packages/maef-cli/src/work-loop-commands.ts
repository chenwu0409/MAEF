import { checkGuardianWorkspace } from "@maef/adapter-opencode";
import { MODEL_ROLES, parseRoleModels, sameRoleModels, type RoleModels } from "../../maef-adapter-opencode/dist/role-models.js";
/**
 * The entry point of a run of the work loop.
 *
 * The owner of a task approves it and starts one command. The command
 * checks what the owner approved, makes the team of three roles, starts
 * the run and drives it until it ends or until it waits for a human.
 *
 * The owner does not create a session, does not copy a session id and
 * does not carry a message between two roles. Every one of those is a
 * step of the host.
 *
 * The configuration of the run is a file that the owner wrote. It names
 * the instance of the runtime, the way the credential of that instance
 * is found, the directory of the project, the model, the task and the
 * scope that was approved. The credential itself is never written down:
 * the file names the environment variable that holds it.
 */

import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { discoveryPaths, MaefError, readDiscovery } from "@maef/core";
import {
  buildProgressBoard,
  parseProgressSnapshotText,
  progressProblemReason,
  progressSnapshotReason,
  PROGRESS_ROUND_INDEX_SCHEMA_VERSION,
  PROGRESS_SNAPSHOT_SCHEMA_VERSION,
  renderProgressBoard,
  renderProgressUnavailable,
} from "@maef/gui";
import { loadCodingTeamBaseline, upstreamFaultOf, WORK_LOOP_ROLES, type CodingTeamBaseline } from "@maef/orchestrator";
import {
  checkEnvelopeContract,
  checkStartFacts,
  comparePathRelation,
  ensureTeam,
  planArtifactRelationOf,
  readProjectRuleViews,
  TeamLease,
  validateTaskPolicy,
  WorkLoopService,
  WorkLoopStore,
  type NativeSessionGateway,
  type PermissionRule,
  type ProjectRuleView,
  type RoleBinding,
  type TaskPolicy,
  type WorkLoopPort,
  type WorkLoopRole,
} from "@maef/orchestrator";
import {
  buildRolePermissions,
  checkInstructionSources,
  checkNativeBaseUrl,
  checkProviderRoute,
  checkRoleWriteSeparation,
  DEFAULT_DENY_POLICY,
  detectPathConflicts,
  EMPTY_ROLE_GRANT,
  INSTRUCTION_FILE_NAME,
  NativeTeamGateway,
  NativeWorkLoopPort,
  NATIVE_COMMAND_CANDIDATES,
  nodeInstructionSourceReader,
  nodeNativeInstallationReader,
  providersOf,
  RUN02_INSTRUCTION_POLICY,
  runtimeSkillAddress,
  safeId,
  writeLocationRegistryOf,
  type AllowedInstructionSource,
  type ApprovedConfigurationDocument,
  type ApprovedProviderDeclaration,
  type InstructionSourceKind,
  type InstructionSourceFacts,
  type InstructionSourceCheck,
  type InstructionSourceReader,
  type GuardianVerificationCommand,
  type InstructionSourceSession,
  type NativeInstructionConfig,
  type NativeInstructionEntry,
  type NativeInstallationFacts,
  type ReviewerWorkspace,
  type RoleGrant,
  type RoleGrants,
  type WriteLocationRegistry,
} from "@maef/adapter-opencode";
import { mayOpenNewRound, NEW_ROUND_CASES } from "../../maef-runner/dist/index.js";

/**
 * What the host is to do with a run that stopped.
 *
 * A run that stopped on an upstream fault — a network fault of the
 * machine or an exhausted quota of the plan — is not lost: it may go
 * on where it stopped, and the next round continues **this** run (the
 * same run id, the same ledger, the original message is not sent
 * again). The exit code of the command stays 1 — the run did not
 * finish — and the answer says what the run is waiting for.
 *
 * The three cases in which a new round may be opened are read out of
 * the copy that the machine uses, so that the host and the machine
 * never read two different rules.
 */
export interface WorkLoopContinuation {
  /** Whether the run may go on where it stopped. */
  readonly resumable: boolean;
  /**
   * The action that follows by default.
   *
   * It is `continue_this_round` when the run may go on, and null when
   * the machine has no claim about the run that comes next.
   */
  readonly default_action: string | null;
  /** The fault of the upstream that stopped the run, when there was one. */
  readonly upstream_fault: string | null;
  /** The three cases in which a new round may be opened. */
  readonly new_round_cases: readonly { readonly id: string; readonly wording: string }[];
}

/**
 * The continuation of a run, read out of the ledger of the run.
 *
 * The ledger holds the events of the run, and the last fault of the
 * run is one of them. A run that stopped on an upstream fault says so
 * here; every other run says nothing about the round that comes next
 * and keeps the behaviour of today.
 *
 * The answer and the terminal row of the round say the **same** thing:
 * a run that is over is not resumable, a run that the guard of the
 * binding refused is not resumable, and every other run may go on
 * where it stopped.
 */
function continuationOf(status: WorkLoopRunStatus): WorkLoopContinuation {
  const upstreamFault = upstreamFaultOf(status.events);
  // The refusal of the guard of the binding is the third case: such a
  // run may not be continued, and a new round is the action that
  // follows.
  const refused = status.blockedReason === "baseline_version_mismatch";
  const decision = mayOpenNewRound({
    // The work loop does not know the words of the owner and it does not
    // compare the binding of the round: the three cases are the ones of
    // the machine, and the runner is the one that reads them.
    owner_says_reopen: false,
    binding_really_changed: false,
    terminal_never_continues: refused,
  });
  return {
    resumable: status.run.state !== "completed" && !refused,
    default_action:
      upstreamFault === null && !refused ? null : decision.default_action,
    upstream_fault: upstreamFault,
    new_round_cases: NEW_ROUND_CASES.map((entry) => ({
      id: entry.id,
      wording: entry.wording,
    })),
  };
}

/** The scope that a human approved for one run. */
export interface WorkLoopScope {
  /** The number of dispatches the run may spend. */
  readonly budget: number;
  /** The wall-clock budget of the run, in milliseconds. */
  readonly wall_clock_ms: number;
  /** The deadline of one request to a role, in milliseconds. */
  readonly request_timeout_ms: number;
  /** The directory the roles work in. */
  readonly directory: string;
  /** The provider that was approved. */
  readonly role_models?: RoleModels;
  readonly provider_id: string;
  /** The model that was approved. */
  readonly model_id: string;
  /**
   * Whether the sessions of the team get the complete deny.
   *
   * The no-tool run is the run that gives every role the complete deny
   * and grants the task no file, no command and no host at all.
   */
  readonly deny_all: boolean;
  /**
   * The instruction sources that a human approved for this run.
   *
   * The default is the empty set: a run approves nothing outside the
   * prompt that the host itself writes. An entry of this list is an
   * approval of one source and of nothing else: a plugin that was
   * approved as a command is not an approved plugin.
   */
  readonly instruction_sources: readonly AllowedInstructionSource[];
  /**
   * The profile of the external instruction sources of the run.
   *
   * The profile `empty` is the profile of a run that approves **no**
   * external source at all: the prompt that the host writes is the only
   * instruction that the roles may receive. A run that declares a source
   * under that profile is refused, and the refusal cannot be bypassed by
   * another kind of source: the ban of the instruction file of the
   * runtime holds for every kind, and the empty profile holds for every
   * kind too.
   *
   * The profile `declared` is the profile of a run that approves the
   * sources that its file names. It is the default, so that a run that
   * says nothing keeps the behaviour that it had.
   */
  readonly allowed_instruction_sources: "empty" | "declared";
  /**
   * The directory of the configuration of the isolated instance.
   *
   * The field is required. The instance has to name the same directory
   * itself, and a runtime that names none is a missing fact: the run is
   * refused instead of trusting the declaration of the caller alone.
   */
  readonly global_config_dir: string;
  /**
   * The installation of the runtime that the run was checked against.
   *
   * The field is optional and it is not a permission: it names the file
   * that proves that a command of the instance is one of the fixed native
   * candidates. A run that names no installation accepts no command at
   * all, because a command that cannot be traced cannot be accepted.
   */
  readonly native_binary_path?: string;
  /**
   * The digest of the installation, when the owner pinned one.
   *
   * The digest is compared with the file that the path names. A file that
   * does not have the pinned digest is a file that may hold anything, and
   * the run is refused.
   */
  readonly native_binary_sha256?: string;
}

/** The configuration of one run. */
export interface WorkLoopConfig {
  /**
   * The root of the verification of the guardian.
   *
   * The field is required as soon as the guardian has a write surface:
   * a run that gives the reviewer a write surface and does not name the
   * root of that surface is refused, because the check of the surface
   * cannot run without it. Before this rule the check was optional and
   * it never ran: no round of run-14…run-63 named the field.
   */
  readonly guardian_verification_root?: string;
  /**
   * The commands the owner approved the guardian to run.
   *
   * Every entry names the paths the command writes. The declaration is
   * the owner's; the program does not claim to have verified the write
   * footprint of a script, and it refuses a command that writes into the
   * verification root of the guardian.
   */
  readonly guardian_verification_commands?: readonly GuardianVerificationCommand[];
  /**
   * The workspace of the reviewer, as the host derived it.
   *
   * The field carries the four facts of the workspace (AC-137): the shape
   * of the path, the project that owns it, the round that owns it and the
   * root that isolates it from every other round of the same project. A
   * round of an old card does not carry the field, and it keeps the
   * behaviour it had: an old configuration is never migrated.
   */
  readonly reviewer_workspace?: ReviewerWorkspace;
  /**
   * The checklist that this round has to verify.
   *
   * The field is the path of the file that the preparation wrote next to
   * the other materials of the round. The host writes it into the channel
   * of the read face of the roles: a role that may open the file opens it
   * itself, and a role that may not finds its text in the message.
   *
   * The field is optional: a configuration of an older round carries none
   * of it, and the channel of such a round keeps saying that there is no
   * checklist file. An old configuration is never migrated.
   */
  readonly acceptance_checklist_path?: string;
  /**
   * The five classes of the write locations of the round.
   *
   * Every class is a configured boundary for one toolchain. A write
   * location that no class covers is reported as a gap that names the
   * class, the toolchain and the missing declaration; it is not opened
   * up, and no new round is opened up to get around it.
   */
  readonly write_location_classes?: WriteLocationRegistry;
  /** The address of the isolated instance of the runtime. */
  readonly base_url: string;
  /** The name of the environment variable that holds the credential. */
  readonly password_env: string;
  /** The directory the roles work in. */
  readonly project_dir: string;
  /**
   * The directory in which the state of the runtime lives.
   *
   * The state of the runtime is the lease of the team, the progress
   * snapshot and the file of the work loop: it is written under
   * `<state dir>/.maef/`.
   *
   * The field is optional and the project directory is the state
   * directory when it is absent, which is the behaviour of every run
   * that was written before the field existed.
   *
   * A run that separates the two names the state directory explicitly:
   * the project directory is then the code of the product, and **not
   * one byte** of the state of the runtime enters it.
   */
  readonly state_dir?: string;
  /** The provider of the sessions of the team. */
  readonly role_models?: RoleModels;
  readonly provider_id: string;
  /** The model of the sessions of the team. */
  readonly model_id: string;
  /** The key of the team; the same key names the same team. */
  readonly team_key: string;
  /** The reference of the task. */
  readonly task_ref: string;
  /** The reference of the project. */
  readonly project_ref: string;
  /** The text of the task that the Orchestrator receives. */
  readonly task_input: string;
  /** The directory of the work-loop file; one below the project by default. */
  readonly run_dir?: string;
  /**
   * The file of the list of the decisions the owner lets the machine take.
   *
   * The list is the one file of the owner:
   * `docs/next-generation/self-decision-list.json`. The runtime reads that
   * file and keeps no copy of it.
   *
   * The field is optional. A run that does not name it, and a host that
   * has no environment variable `MAEF_SELF_DECISION_LIST`, consult no list
   * at all: the runtime then behaves exactly as it behaved before.
   */
  readonly self_decision_list_path?: string;
  /** The directory of the contracts of the repository. */
  readonly schema_dir?: string;
  /**
   * The directory of the normative asset of the coding team baseline.
   *
   * The asset is found without it as well; the field is for a host that
   * keeps the asset of another place.
   */
  readonly policy_dir?: string;
  /** The store of the Core; the discovery of a running Core is used without it. */
  readonly core_store_id?: string;
  /** The epoch of the Core. */
  readonly core_epoch?: string;
  /** The agent of every role, as the runtime names them. */
  readonly agents?: Partial<Record<WorkLoopRole, string>>;
  /** The scope of the task itself. */
  readonly policy: {
    readonly files: readonly string[];
    readonly commands: readonly string[];
    readonly network: readonly string[];
    /**
     * The grant of every role, when the human split the scope between the
     * roles.
     *
     * The field is what makes the sessions of a team differ from each
     * other: the role that may read the project and the role that may
     * write the files of the task get their own rules of the runtime. The
     * field is absent when the run grants nothing to any role, and then
     * every session gets the complete deny.
     */
    readonly roles?: Partial<Record<WorkLoopRole, RoleGrant>>;
  };
  /** The scope that a human approved. */
  readonly scope: WorkLoopScope;
  /**
   * The extra bodies that the index of the task input names.
   *
   * Every entry is a path relative to the project directory. The host
   * writes every body into the run directory and puts a row for it into
   * the index of the task input of every message of the run, so that the
   * roles read the material that the task named and that the rules of the
   * project do not carry.
   *
   * A body that is outside the read surface of a role of the run is
   * refused: the host writes no body that it may not hand out.
   */
  readonly extra_index_bodies?: readonly string[];
  /** The file of the isolated provider configuration, when it is known. */
  readonly provider_config_path?: string;
}

/** One check of the host before the run starts. */
export interface WorkLoopCheck {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface WorkLoopStartOptions {
  /** The file of the configuration of the run. */
  readonly configPath: string;
  /** The directory of the work-loop file; the configuration may name it. */
  readonly runDir?: string;
  /** The directory of the contracts; the configuration may name it. */
  readonly schemaDir?: string;
  /** The directory of the normative asset; the configuration may name it. */
  readonly policyDir?: string;
  /** The clock of the host. */
  readonly clock?: () => number;
  /**
   * The reader of the file system that the check of the instruction
   * sources uses.
   *
   * The reader is an argument so that a fault of the file system can be
   * injected in a test: the check has to refuse a run when the state of
   * a path cannot be read, and that refusal cannot be proved with a
   * reader that always answers.
   */
  readonly instructionReader?: InstructionSourceReader;
}

export interface WorkLoopStartResult {
  readonly run_id: string;
  readonly state: string;
  readonly blocked_reason: string | null;
  /** What the host is to do with a run that stopped. */
  readonly continuation: WorkLoopContinuation;
  /**
   * The normative asset that the roles of the run were given.
   *
   * The rules of the run are the rules of that version; the digest is
   * what proves which text it was.
   */
  readonly baseline: {
    readonly id: string;
    readonly version: string;
    readonly sha256: string;
  };
  readonly team: {
    readonly outcome: string;
    readonly sessions: Readonly<Record<string, string>>;
  };
  readonly checks: readonly WorkLoopCheck[];
  readonly dispatches: readonly {
    readonly seq: number;
    readonly source: string;
    readonly target_role: string;
    readonly status: string;
    readonly message_key: string;
  }[];
  readonly reports: readonly { readonly role: string; readonly report_id: string }[];
  readonly evidence: readonly string[];
}

/**
 * The exit code of a command of the work loop.
 *
 * The three codes mean three different things, and the host has to be able
 * to tell them apart:
 *
 * - **0**: the run is over and it ended the way it was supposed to;
 * - **3**: the run was **refused** by a gate — the guard of the binding of
 *   the run refused it, because the rules of the run may not change under
 *   it. Such a run may not be continued: the resume runs the same guard
 *   and is refused as well;
 * - **1**: the run did not finish — it waits for a human, it ran out of its
 *   budget or its wall clock, or a step of it failed.
 *
 * A refusal that is reported as "did not finish" leaves the reader with a
 * round that looks recoverable when it is not: that is the defect this
 * code closes.
 */
export function workLoopExitCodeOf(result: {
  readonly state: string;
  readonly blocked_reason: string | null;
}): number {
  if (result.state === "completed") return 0;
  if (result.blocked_reason === "baseline_version_mismatch") return 3;
  return 1;
}

export interface WorkLoopStatusOptions {
  readonly runId: string;
  readonly runDir?: string;
}

/**
 * Read the configuration of a run.
 *
 * Every field that the host needs is checked here, so that a wrong file
 * is refused before anything is created.
 */
export function readWorkLoopConfig(path: string): WorkLoopConfig {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new MaefError(
      "INVALID_INPUT",
      `the configuration of the run cannot be read: ${String((error as Error | undefined)?.message ?? error)}`,
      { path },
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new MaefError(
      "INVALID_INPUT",
      `the configuration of the run is not JSON: ${String((error as Error | undefined)?.message ?? error)}`,
      { path },
    );
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new MaefError("INVALID_INPUT", "the configuration of the run is not an object", { path });
  }
  const record = raw as Record<string, unknown>;
  const problems: string[] = [];
  const need = (name: string): string => {
    const value = record[name];
    if (typeof value !== "string" || value.trim() === "") {
      problems.push(`the configuration does not name the ${name}`);
      return "";
    }
    return value;
  };
  const baseUrl = need("base_url");
  const passwordEnv = need("password_env");
  const projectDir = need("project_dir");
  const providerId = need("provider_id");
  const modelId = need("model_id");
  if (providerId !== "" && !PROVIDER_ID_PATTERN.test(providerId)) {
    problems.push("the provider of the run is not a provider id that this host can use");
  }
  if (modelId !== "" && !MODEL_ID_PATTERN.test(modelId)) {
    problems.push("the model of the run is not a model id that this host can use");
  }
  const roleModels = record["role_models"] === undefined ? undefined : parseRoleModels(record["role_models"]);
  if (roleModels === null) problems.push("invalid role_models: all three roles must be explicit");
  if (roleModels && (roleModels.orchestrator.provider_id !== providerId || roleModels.orchestrator.model_id !== modelId)) problems.push("primary model differs from orchestrator");
  const teamKey = need("team_key");
  const taskRef = need("task_ref");
  const projectRef = need("project_ref");
  const taskInput = need("task_input");
  const providerConfigPath = need("provider_config_path");
  // The path of the checklist of the round: when the configuration names
  // one, it names a path. A field of another type is refused instead of
  // being dropped, because a silently dropped field leaves the cell of
  // the read channel empty without saying why.
  if (record["acceptance_checklist_path"] !== undefined
    && typeof record["acceptance_checklist_path"] !== "string") {
    problems.push("the path of the checklist of the round is not a path");
  }

  const scopeRaw = record["scope"];
  if (scopeRaw === null || typeof scopeRaw !== "object" || Array.isArray(scopeRaw)) {
    problems.push("the configuration does not carry the approved scope");
  }
  const scopeRecord = (scopeRaw ?? {}) as Record<string, unknown>;
  const numberOf = (name: string): number => {
    const value = scopeRecord[name];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      problems.push(`the approved scope does not carry a positive ${name}`);
      return 0;
    }
    return value;
  };
  const scopeDirectory = typeof scopeRecord["directory"] === "string" ? scopeRecord["directory"] : "";
  if (scopeDirectory.trim() === "") problems.push("the approved scope does not name a directory");
  const scopeProvider = derivedSelection(scopeRecord, "provider_id", providerId, problems);
  const scopeModel = derivedSelection(scopeRecord, "model_id", modelId, problems);
  const scopeModels = scopeRecord["role_models"] === undefined ? undefined : parseRoleModels(scopeRecord["role_models"]);
  if (scopeModels === null || Boolean(roleModels) !== Boolean(scopeModels)
    || (roleModels && scopeModels && !sameRoleModels(roleModels, scopeModels))) problems.push("role models differ from approved scope");
  const profile = allowedInstructionSourcesProfile(scopeRecord, problems);
  const denyAll = scopeRecord["deny_all"];
  if (typeof denyAll !== "boolean") {
    problems.push("the approved scope does not say whether the sessions are denied everything");
  }
  const globalConfigDir =
    typeof scopeRecord["global_config_dir"] === "string" ? scopeRecord["global_config_dir"].trim() : "";
  if (globalConfigDir === "") {
    problems.push(
      "the approved scope does not name the directory of the configuration of the isolated instance",
    );
  }
  const instructionSources = instructionSourcesOf(scopeRecord, problems, projectDir);
  if (profile === "empty" && instructionSources.length > 0) {
    problems.push(
      `the approved scope allows no external instruction source, but the run declares ${instructionSources.length}`,
    );
  }
  const nativeBinaryPath =
    typeof scopeRecord["native_binary_path"] === "string"
      ? scopeRecord["native_binary_path"].trim()
      : "";
  if (nativeBinaryPath !== "" && !isAbsolute(nativeBinaryPath)) {
    problems.push("the approved scope does not name the installation of the runtime by an absolute path");
  }
  const nativeBinarySha256 =
    typeof scopeRecord["native_binary_sha256"] === "string"
      ? scopeRecord["native_binary_sha256"].trim()
      : "";
  if (nativeBinarySha256 !== "") {
    if (!SHA256_PATTERN.test(nativeBinarySha256)) {
      problems.push("the approved scope does not carry a digest of 64 hexadecimal digits of the installation");
    }
    if (nativeBinaryPath === "") {
      problems.push("the approved scope carries a digest of an installation but names no installation");
    }
  }
  const scope: WorkLoopScope = {
    budget: numberOf("budget"),
    wall_clock_ms: numberOf("wall_clock_ms"),
    request_timeout_ms: numberOf("request_timeout_ms"),
    directory: scopeDirectory,
    ...(scopeModels ? { role_models: scopeModels } : {}),
    provider_id: scopeProvider,
    model_id: scopeModel,
    deny_all: denyAll === true,
    instruction_sources: instructionSources,
    allowed_instruction_sources: profile,
    global_config_dir: globalConfigDir,
    ...(nativeBinaryPath === "" ? {} : { native_binary_path: nativeBinaryPath }),
    ...(nativeBinarySha256 === "" ? {} : { native_binary_sha256: nativeBinarySha256 }),
  };

  const policyRaw = record["policy"];
  const policyRecord =
    policyRaw !== null && typeof policyRaw === "object" && !Array.isArray(policyRaw)
      ? (policyRaw as Record<string, unknown>)
      : {};
  const listOf = (name: string): readonly string[] => {
    const value = policyRecord[name];
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      problems.push(`the scope of the task does not carry a list of ${name}`);
      return [];
    }
    return value as readonly string[];
  };
  // The lists of the task are read before the file is judged: a problem
  // that is found after the refusal is a problem that is never reported.
  const policyFiles = listOf("files");
  const policyCommands = listOf("commands");
  const policyNetwork = listOf("network");
  const roleGrants = roleGrantsOf(policyRecord, problems);
  // The limited shell of the guardian (the decision of the owner on
  // 2026-11-25): the approved list of the verification commands, and the
  // paths every one of them declares to write.
  const guardianCommands = guardianVerificationCommandsOf(record, problems);
  const guardianRoot = record["guardian_verification_root"];
  const guardianWrite = roleGrants?.guardian?.write ?? [];
  // The workspace of the reviewer (AC-137) and the five classes of the
  // write locations (AC-139) are read here and not later: a conflict of
  // the write surfaces has to be reported before a session exists and
  // before anything is dispatched.
  const workspace = reviewerWorkspaceOf(record, problems);
  const writeLocations = writeLocationClassesOf(record, problems);
  if (guardianRoot === undefined) {
    // The check of the write surface of the guardian cannot run without
    // the root, so a run that gives the guardian a write surface and does
    // not name the root is refused instead of silently skipping it.
    if (guardianWrite.length > 0) {
      problems.push(
        "the configuration of the run gives the guardian a write surface but does not name its verification root",
      );
    }
  } else if (typeof guardianRoot !== "string") {
    problems.push("invalid guardian verification root");
  } else {
    problems.push(...checkGuardianWorkspace(projectDir, guardianRoot, roleGrants ?? {}, guardianCommands, {
      ...(workspace === null ? {} : { workspace }),
      ...(writeLocations === null ? {} : { writeLocations }),
    }));
  }
  if (workspace !== null) {
    // The conflicts between the write surface of the modifier and the
    // workspace of the reviewer. Every conflict names both paths and the
    // class of the conflict.
    for (const conflict of detectPathConflicts(projectDir, roleGrants?.builder?.write ?? [], workspace.path)) {
      problems.push(
        `the write surface of the modifier conflicts with the verification workspace of the reviewer ` +
          `[${conflict.class}]: ${conflict.reason}`,
      );
    }
    // The separation of the two write surfaces: the reviewer writes in
    // its own workspace and nowhere else, and the modifier never reaches
    // it. The authorization of the whole project comes from the grant of
    // the task alone and is never widened by the host.
    for (const problem of checkRoleWriteSeparation(roleGrants ?? {}, {
      projectDir,
      reviewerWorkspaceRoot: workspace.path,
    })) {
      problems.push(`${problem.role}.${problem.field}: ${problem.reason}`);
    }
    if (workspace.shape === "external_absolute" && guardianWrite.length > 0) {
      problems.push(
        "the verification workspace of the reviewer is outside of the project, so the write surface of the reviewer may not be inside the project",
      );
    }
  }

  // The extra bodies of the index are read here and not later: a file
  // that names one of them in a shape that the host does not understand
  // is refused before a session exists.
  let extraIndexBodies: readonly string[] = [];
  const extraIndexRaw = record["extra_index_bodies"];
  if (extraIndexRaw !== undefined) {
    if (!Array.isArray(extraIndexRaw) || extraIndexRaw.some((item) => typeof item !== "string")) {
      problems.push("the configuration of the run does not carry a list of extra_index_bodies");
    } else {
      extraIndexBodies = extraIndexRaw as readonly string[];
    }
  }

  if (problems.length > 0) {
    throw new MaefError("INVALID_INPUT", `the configuration of the run is not usable: ${problems.join("; ")}`, {
      path,
      problems,
    });
  }

  const optionalString = (name: string): string | undefined => {
    const value = record[name];
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
  };
  const agentsRaw = record["agents"];
  const agents: Partial<Record<WorkLoopRole, string>> = {};
  if (agentsRaw !== null && typeof agentsRaw === "object" && !Array.isArray(agentsRaw)) {
    for (const [name, value] of Object.entries(agentsRaw as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim() !== "") {
        agents[name as WorkLoopRole] = value;
      }
    }
  }

  return {
    base_url: baseUrl,
    password_env: passwordEnv,
    project_dir: projectDir,
    ...(typeof guardianRoot === "string" ? { guardian_verification_root: guardianRoot } : {}),
    ...(guardianCommands.length > 0 ? { guardian_verification_commands: guardianCommands } : {}),
    ...(workspace === null ? {} : { reviewer_workspace: workspace }),
    ...(optionalString("acceptance_checklist_path")
      ? { acceptance_checklist_path: optionalString("acceptance_checklist_path") }
      : {}),
    ...(writeLocations === null ? {} : { write_location_classes: writeLocations }),
    ...(optionalString("state_dir") ? { state_dir: optionalString("state_dir") } : {}),
    ...(roleModels ? { role_models: roleModels } : {}),
    provider_id: providerId,
    model_id: modelId,
    team_key: teamKey,
    task_ref: taskRef,
    project_ref: projectRef,
    task_input: taskInput,
    ...(optionalString("run_dir") ? { run_dir: optionalString("run_dir") } : {}),
    ...(optionalString("self_decision_list_path")
      ? { self_decision_list_path: optionalString("self_decision_list_path") }
      : {}),
    ...(optionalString("schema_dir") ? { schema_dir: optionalString("schema_dir") } : {}),
    ...(optionalString("policy_dir") ? { policy_dir: optionalString("policy_dir") } : {}),
    ...(optionalString("core_store_id") ? { core_store_id: optionalString("core_store_id") } : {}),
    ...(optionalString("core_epoch") ? { core_epoch: optionalString("core_epoch") } : {}),
    ...(Object.keys(agents).length > 0 ? { agents } : {}),
    policy: {
      files: policyFiles,
      commands: policyCommands,
      network: policyNetwork,
      ...(roleGrants ? { roles: roleGrants } : {}),
    },
    scope,
    extra_index_bodies: extraIndexBodies,
    provider_config_path: providerConfigPath,
  };
}

/**
 * The grant of every role of the team, as the human wrote it down.
 *
 * The grant is read here and not later, so that a configuration that
 * names a role that does not exist or a field that nobody read is refused
 * before a session exists. The rules are:
 *
 * - the field is absent when the run grants nothing to any role: the run
 *   then gives every session the complete deny, as it always did;
 * - the three roles are `orchestrator`, `builder` and `guardian`, and no
 *   other name is accepted;
 * - a grant carries the four lists `read`, `write`, `commands` and
 *   `network`; a list that is absent is an empty list and a field that is
 *   not one of the four is refused, because an unknown field may hide a
 *   grant that nobody read.
 */
export function roleGrantsOf(
  policyRecord: Record<string, unknown>,
  problems: string[],
): RoleGrants | null {
  const raw = policyRecord["roles"];
  if (raw === undefined) return null;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    problems.push("the scope of the task does not carry the grants of the roles");
    return null;
  }
  const grants: Record<WorkLoopRole, RoleGrant> = {
    orchestrator: EMPTY_ROLE_GRANT,
    builder: EMPTY_ROLE_GRANT,
    guardian: EMPTY_ROLE_GRANT,
  };
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!WORK_LOOP_ROLES.includes(name as WorkLoopRole)) {
      problems.push(`the scope of the task names a role that is not one of the three roles`);
      continue;
    }
    const role = name as WorkLoopRole;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      problems.push(`the grant of the ${role} is not an object`);
      continue;
    }
    const record = value as Record<string, unknown>;
    for (const field of Object.keys(record)) {
      if (field !== "read" && field !== "write" && field !== "commands" && field !== "network") {
        problems.push(`the grant of the ${role} carries an unknown field (id=${safeId(field)})`);
      }
    }
    const list = (field: string): readonly string[] => {
      const entry = record[field];
      if (entry === undefined) return [];
      if (!Array.isArray(entry) || entry.some((item) => typeof item !== "string")) {
        problems.push(`the grant of the ${role} does not carry a list of ${field}`);
        return [];
      }
      return entry as readonly string[];
    };
    grants[role] = {
      read: list("read"),
      write: list("write"),
      commands: list("commands"),
      network: list("network"),
    };
  }
  return grants;
}

/**
 * The policy of the task, as the orchestrator needs it.
 *
 * The policy is built from the configuration of the run and from the
 * grants of the roles: the grants of the roles carry the paths that each
 * role may read, and the host checks the extra index bodies against
 * them. A role that got no read grant gets no read grant here either:
 * the absence of a grant is a refusal and not an empty permission.
 */
export function taskPolicyOf(config: WorkLoopConfig): TaskPolicy {
  const grants = config.policy.roles;
  const read: Partial<Record<WorkLoopRole, readonly string[]>> = {};
  for (const role of WORK_LOOP_ROLES) {
    const rules = grants?.[role]?.read;
    if (rules === undefined || rules.length === 0) continue;
    read[role] = [...rules];
  }
  return {
    files: config.policy.files,
    commands: config.policy.commands,
    network: config.policy.network,
    ...(grants ? { roleWrites: Object.fromEntries(WORK_LOOP_ROLES.map(r => [r, grants[r]?.write ?? []])),
      roleCommands: Object.fromEntries(WORK_LOOP_ROLES.map(r => [r, grants[r]?.commands ?? []])) } : {}),
    ...(Object.keys(read).length > 0 ? { read } : {}),
    budget: config.scope.budget,
    wallClockMs: config.scope.wall_clock_ms,
    requestTimeoutMs: config.scope.request_timeout_ms,
  };
}

/**
 * The rules of the runtime that every role of the team gets.
 *
 * The run that grants nothing to any role keeps the complete deny of every
 * session, as it always did. The run that splits the scope between the
 * roles gets the rules of the runtime that express the grant of each role.
 *
 * Two refusals happen here and not later:
 *
 * - a run whose approved scope denies everything may not grant anything
 *   to a role: the two statements cannot both be true;
 * - a grant that lies outside the scope, or that the runtime cannot
 *   express exactly, stops the run.
 */
export function buildRolePermissionsOf(
  config: WorkLoopConfig,
): Partial<Record<WorkLoopRole, readonly PermissionRule[]>> | undefined {
  const grants = config.policy.roles;
  if (!grants) return undefined;
  if (config.scope.deny_all) {
    throw new MaefError(
      "INVALID_INPUT",
      "the approved scope denies every session everything and the task grants the roles something",
      { problems: ["the scope denies everything and the task grants the roles something"] },
    );
  }
  const built = buildRolePermissions(grants, {
    files: config.policy.files,
    commands: config.policy.commands,
    network: config.policy.network,
  });
  if (built.problems.length > 0) {
    const problems = built.problems.map(
      (problem) => `${problem.role}.${problem.field}: ${problem.reason}`,
    );
    throw new MaefError(
      "INVALID_INPUT",
      `the grants of the roles are not usable: ${problems.join("; ")}`,
      { problems: built.problems as unknown as Record<string, unknown>[] },
    );
  }
  return built.rules;
}

/**
 * The instruction sources that a human approved.
 *
 * The list is read here and not later, so that a file that names a source
 * in a shape that the host does not understand is refused before any
 * session exists. The rules are:
 *
 * - the default is the empty set: a run approves nothing that was not
 *   written down;
 * - a source has one of the six fixed kinds and a name;
 * - **only the kind `file` is supported**. The other five kinds name
 *   things whose content the host cannot read and compare: a plugin, a
 *   command, a skill, an entry of a session and an entry of the
 *   configuration. A run that wrote one of them down did not approve
 *   anything that the host could verify, and a shape that cannot be
 *   verified is refused and not ignored;
 * - a file carries the digest of its content, because an approved file
 *   whose content changed is not the approved file. The digest is
 *   **consumed**: the check reads the file and compares the two;
 * - a file is named by an absolute path. A relative path, an address of
 *   another scheme and a name that hides the instruction file of the
 *   runtime are refused;
 * - a file that is named `AGENTS.md` is refused at every level and for
 *   every kind: the instruction file of the runtime is never approved by
 *   a run, not even at the root of the repository of the product, and
 *   not even when it is written down as an entry of the configuration;
 * - a source that carries a field that the host does not know is
 *   refused: an unknown field may hide an approval that nobody read.
 */
export function instructionSourcesOf(
  scopeRecord: Record<string, unknown>,
  problems: string[],
  projectDir: string = "",
): readonly AllowedInstructionSource[] {
  const value = scopeRecord["instruction_sources"];
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push("the approved scope does not carry a list of instruction sources");
    return [];
  }
  const sources: AllowedInstructionSource[] = [];
  value.forEach((entry, index) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push(`the instruction source ${index} is not an object`);
      return;
    }
    const record = entry as Record<string, unknown>;
    let unknownField = false;
    for (const field of Object.keys(record)) {
      if (field !== "kind" && field !== "name" && field !== "sha256") {
        // The name of an unknown field comes from a file that nobody
        // read: it may be anything, and it is written down as a safe
        // identifier and never as a name.
        problems.push(
          `the instruction source ${index} carries an unknown field (id=${safeId(field)})`,
        );
        unknownField = true;
      }
    }
    if (unknownField) return;
    const kind = record["kind"];
    if (typeof kind !== "string" || !INSTRUCTION_SOURCE_KINDS.includes(kind as InstructionSourceKind)) {
      problems.push(`the instruction source ${index} does not carry one of the six fixed kinds`);
      return;
    }
    const name = record["name"];
    if (typeof name !== "string" || name.trim() === "") {
      problems.push(`the instruction source ${index} names nothing`);
      return;
    }
    // The ban of the instruction file of the runtime does not depend on
    // the kind of the source: a path that is written down as an entry of
    // the configuration is the same file as a path that is written down
    // as a file.
    //
    // A **file** that is named `AGENTS.md` is one case apart. The
    // runtime reads the instruction file that sits in the directory of
    // the project and in the directories above it, and a human may
    // approve one that lies **outside** the project: the owner of the
    // project approves the file of the directory above it, with its
    // digest, and the run may then go on. A file of that name that
    // lies **inside** the project may not be approved: the round holds
    // that file away for its duration, and approving it would say the
    // opposite of what the round does.
    if (basename(name).toLowerCase() === INSTRUCTION_FILE_NAME.toLowerCase()) {
      if (kind !== "file" || !isOutsideProject(name, projectDir)) {
        problems.push(
          `the instruction source ${index} names the instruction file ${INSTRUCTION_FILE_NAME}, which no run may approve`,
        );
        return;
      }
    }
    if (kind !== "file") {
      problems.push(
        `the instruction source ${index} is of the kind ${kind}, which is not supported: the content of a source of that kind cannot be verified`,
      );
      return;
    }
    const sha256 = record["sha256"];
    if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) {
      problems.push(`the instruction source ${index} does not carry a digest of 64 hexadecimal digits`);
      return;
    }
    if (name.includes("://")) {
      problems.push(`the file source ${index} is named by an address and not by a path`);
      return;
    }
    if (!isAbsolute(name)) {
      problems.push(`the file source ${index} is not named by an absolute path`);
      return;
    }
    sources.push({
      kind: "file",
      name,
      sha256,
    });
  });
  return sources;
}

/**
 * Whether a path lies outside the project directory of the round.
 *
 * The question is asked about the **real** place of the file and not
 * about the way it is written: a link of a file, a link of a directory
 * and a link of an ancestor all end up at a place that is not the one
 * that the name suggests. A project directory that is not known makes
 * the answer "no": a file that no one placed outside the project is
 * not outside it.
 */
function isOutsideProject(path: string, projectDir: string): boolean {
  if (projectDir.trim() === "") return false;
  const root = resolve(projectDir).replace(/[\\/]+$/, "");
  const target = resolve(path).replace(/[\\/]+$/, "");
  const same = process.platform === "win32" ? target.toLowerCase() === root.toLowerCase() : target === root;
  if (same) return false;
  return !target.startsWith(`${root}${sep}`);
}

/**
 * The list of the verification commands the owner approved for the
 * guardian, and the paths every one of them declares to write.
 *
 * The shape is read strictly: an entry that is not an object, a command
 * that is not a string, or a list of output paths that is not a list of
 * strings is a problem, and the run is refused. A command that is on the
 * list but does not declare its output paths is refused as well: a
 * command whose write footprint is not written down cannot be audited.
 */
export function guardianVerificationCommandsOf(
  record: Record<string, unknown>,
  problems: string[],
): readonly GuardianVerificationCommand[] {
  const value = record["guardian_verification_commands"];
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push("the configuration of the run does not carry a list of guardian verification commands");
    return [];
  }
  const commands: GuardianVerificationCommand[] = [];
  value.forEach((entry, index) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push(`the guardian verification command ${index} is not an object`);
      return;
    }
    const item = entry as Record<string, unknown>;
    const command = item["command"];
    if (typeof command !== "string" || command.trim() === "") {
      problems.push(`the guardian verification command ${index} does not name a command`);
      return;
    }
    const outputs = item["output_paths"];
    if (!Array.isArray(outputs) || outputs.some((output) => typeof output !== "string")) {
      problems.push(`the guardian verification command ${index} does not carry a list of output paths`);
      return;
    }
    commands.push({ command, output_paths: outputs as readonly string[] });
  });
  return commands;
}

/**
 * The workspace of the reviewer, as the configuration of the run carries it.
 *
 * The four facts of the workspace are read strictly: the path and the
 * isolation root are absolute paths, the isolation root holds the
 * workspace, and the project and the round that own the workspace are
 * named. A configuration that carries a workspace that does not hold
 * together is refused before a session exists.
 */
function reviewerWorkspaceOf(
  record: Record<string, unknown>,
  problems: string[],
): ReviewerWorkspace | null {
  const value = record["reviewer_workspace"];
  if (value === undefined) return null;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    problems.push("the configuration of the run does not carry the workspace of the reviewer");
    return null;
  }
  const item = value as Record<string, unknown>;
  const path = item["path"];
  const shape = item["shape"];
  const owningProject = item["owning_project"];
  const owningRun = item["owning_run"];
  const isolationRoot = item["isolation_root"];
  const relativePath = item["relative_path"];
  const externalBase = item["external_base"];
  if (typeof path !== "string" || path.trim() === "" || !isAbsolute(path)) {
    problems.push("the workspace of the reviewer is not named by an absolute path");
    return null;
  }
  if (shape !== "external_absolute" && shape !== "in_project_relative") {
    problems.push("the workspace of the reviewer does not carry one of the two known shapes");
    return null;
  }
  if (typeof owningProject !== "string" || owningProject.trim() === "") {
    problems.push("the workspace of the reviewer names no project that owns it");
    return null;
  }
  if (typeof owningRun !== "string" || owningRun.trim() === "") {
    problems.push("the workspace of the reviewer names no round that owns it");
    return null;
  }
  if (typeof isolationRoot !== "string" || isolationRoot.trim() === "" || !isAbsolute(isolationRoot)) {
    problems.push("the workspace of the reviewer names no isolation root that holds it");
    return null;
  }
  if (comparePathRelation(path, isolationRoot) === "none") {
    problems.push(
      `the workspace of the reviewer (${path}) does not lie inside its isolation root (${isolationRoot})`,
    );
    return null;
  }
  if (relativePath !== null && typeof relativePath !== "string") {
    problems.push("the workspace of the reviewer carries a relative path that is not a string");
    return null;
  }
  if (externalBase !== null && typeof externalBase !== "string") {
    problems.push("the workspace of the reviewer carries a base that is not a string");
    return null;
  }
  return {
    path,
    shape,
    owning_project: owningProject,
    owning_run: owningRun,
    isolation_root: isolationRoot,
    relative_path: relativePath as string | null,
    external_base: externalBase as string | null,
  };
}

/**
 * The five classes of the write locations, as the configuration of the
 * run carries them.
 *
 * The registry is read strictly: a class that is not one of the five, a
 * toolchain that is not a name or a path that is not a string is refused.
 */
function writeLocationClassesOf(
  record: Record<string, unknown>,
  problems: string[],
): WriteLocationRegistry | null {
  const value = record["write_location_classes"];
  if (value === undefined) return null;
  const registry = writeLocationRegistryOf(value);
  if (registry === null) {
    problems.push(
      "the configuration of the run does not carry the five classes of the write locations in a shape the host understands",
    );
    return null;
  }
  return registry;
}

/** The six fixed kinds of an instruction source. */
const INSTRUCTION_SOURCE_KINDS: readonly InstructionSourceKind[] = Object.freeze([
  "file",
  "plugin",
  "command",
  "skill",
  "session_entry",
  "config_entry",
]);

/** The shape of a digest of a file. */
const SHA256_PATTERN = /^[0-9a-fA-F]{64}$/;

/**
 * The shape of the id of a provider.
 *
 * The id of a provider is a name of a registry and not a free text: it
 * has to be short, it has to start with a letter or a digit and it may
 * not hold a space, a quote or a backslash. An id that is not a name of
 * that shape is refused before the run starts: a name that cannot be a
 * provider id cannot be the provider of a run.
 */
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * The shape of the id of a model.
 *
 * The id of a model is the name of an entry of the catalogue of the
 * runtime. It may hold a dot and a colon, because the catalogue of the
 * runtime does, and it holds nothing else.
 */
const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * The copy of the selection of the run in the scope.
 *
 * The owner names the provider and the model **once**: the primary input
 * of the configuration of the run. The scope may carry a copy of them,
 * and a copy that names another provider or another model is a
 * **conflict**: the run is refused with the reason, and the copy never
 * silently replaces the approval of the owner.
 *
 * A scope that carries no copy at all is not a conflict: the copy is
 * derived from the primary input.
 */
function derivedSelection(
  scopeRecord: Record<string, unknown>,
  name: string,
  primary: string,
  problems: string[],
): string {
  const value = scopeRecord[name];
  if (value === undefined) return primary;
  if (typeof value !== "string" || value.trim() === "") {
    problems.push(`the approved scope carries a ${name} that names nothing`);
    return primary;
  }
  const trimmed = value.trim();
  if (trimmed !== primary) {
    problems.push(
      `the approved scope names a ${name} that is not the one of the run: the run names ${primary} and the scope names ${trimmed}`,
    );
    return primary;
  }
  return trimmed;
}

/**
 * The profile of the external instruction sources of the run.
 *
 * The profile is read from the scope and it is the profile that the run
 * obeys. A scope that names a profile that this host does not know is
 * refused: an unknown profile is not the empty profile and not the
 * declared one.
 */
export function allowedInstructionSourcesProfile(
  scopeRecord: Record<string, unknown>,
  problems: string[],
): "empty" | "declared" {
  const value = scopeRecord["allowed_instruction_sources"];
  if (value === undefined) return "declared";
  if (value === "empty" || value === "declared") return value;
  problems.push(
    "the approved scope does not carry a known profile of external instruction sources",
  );
  return "declared";
}

/**
 * Check the run against the scope that a human approved.
 *
 * The checks are made before anything is created. A check that cannot be
 * made is not a passed check: it says that it was not checked.
 *
 * The check of the instance is a check of the whole **origin**: the
 * scheme, the host, the user information, the path, the query and the
 * fragment. An address that carries a path or a query would send the
 * requests of the host somewhere that nobody approved.
 *
 * The check of the provider is a check of the file that the isolated
 * instance really uses, and a check of the catalogue of that instance:
 * a file that names a model says nothing about what the instance may
 * reach.
 */
export async function verifyWorkLoopScope(config: WorkLoopConfig): Promise<WorkLoopCheck[]> {
  const checks: WorkLoopCheck[] = [];

  const url = checkNativeBaseUrl(config.base_url);
  checks.push({
    name: "instance_is_local",
    ok: url.ok,
    // The refusal names what is wrong with the address and never the
    // address itself: an address may carry a password, and a check is
    // read by the owner and may be written down.
    detail: url.ok
      ? `the instance of the runtime is on the approved loopback origin (${url.origin})`
      : `the address of the instance may not be used: ${url.problems.join("; ")}`,
  });

  const credential = process.env[config.password_env];
  checks.push({
    name: "credential_source",
    ok: typeof credential === "string" && credential !== "",
    detail:
      typeof credential === "string" && credential !== ""
        ? `the environment variable ${config.password_env} holds the credential of the instance`
        : `the environment variable ${config.password_env} holds no credential`,
  });

  const directory = resolve(config.project_dir);
  const isDirectory = existsSync(directory) && statSync(directory).isDirectory();
  checks.push({
    name: "project_directory",
    ok: isDirectory,
    detail: isDirectory
      ? `the directory ${directory} exists`
      : `the directory ${directory} does not exist`,
  });

  const scopeDirectory = resolve(config.scope.directory);
  const sameDirectory = normalizePath(directory) === normalizePath(scopeDirectory);
  checks.push({
    name: "directory_is_the_approved_one",
    ok: sameDirectory,
    detail: sameDirectory
      ? `the run works in the approved directory ${scopeDirectory}`
      : `the run works in ${directory} and the approved directory is ${scopeDirectory}`,
  });

  const sameProvider = config.provider_id === config.scope.provider_id;
  checks.push({
    name: "provider_is_the_approved_one",
    ok: sameProvider,
    detail: sameProvider
      ? `the run uses the approved provider ${config.provider_id}`
      : `the run uses the provider ${config.provider_id} and the approved one is ${config.scope.provider_id}`,
  });

  const sameModel = config.model_id === config.scope.model_id;
  checks.push({
    name: "model_is_the_approved_one",
    ok: sameModel,
    detail: sameModel
      ? `the run uses the approved model ${config.model_id}`
      : `the run uses the model ${config.model_id} and the approved one is ${config.scope.model_id}`,
  });

  const budget = config.scope.budget;
  checks.push({
    name: "budget_is_within_the_approved_one",
    ok: budget > 0 && budget <= config.scope.budget,
    detail: `the run may spend ${budget} dispatches and the approved budget is ${config.scope.budget}`,
  });

  const wallClock = config.scope.wall_clock_ms;
  checks.push({
    name: "wall_clock_is_within_the_approved_one",
    ok: wallClock > 0 && wallClock <= config.scope.wall_clock_ms,
    detail: `the run may take ${wallClock} ms and the approved wall clock is ${config.scope.wall_clock_ms} ms`,
  });

  const requestTimeout = config.scope.request_timeout_ms;
  checks.push({
    name: "request_timeout_is_within_the_approved_one",
    ok: requestTimeout > 0 && requestTimeout <= config.scope.request_timeout_ms,
    detail: `one request may take ${requestTimeout} ms and the approved deadline of a request is ${config.scope.request_timeout_ms} ms`,
  });

  const nothingGranted =
    config.policy.files.length === 0 &&
    config.policy.commands.length === 0 &&
    config.policy.network.length === 0;
  checks.push({
    name: "task_grants_nothing_outside_the_scope",
    ok: !config.scope.deny_all || nothingGranted,
    detail: config.scope.deny_all
      ? nothingGranted
        ? "the task grants no file, no command and no host, as the approved scope demands"
        : "the task grants something although the approved scope denies everything"
      : "the approved scope grants something and the task is checked against it",
  });

  checks.push(providerConfigCheck(config));
  checks.push(await runtimeModelCheck(config, directory));

  return checks;
}

/**
 * The check of the isolated provider configuration.
 *
 * The shape of the file is the one of OpenCode 2.3.0 and the one that the
 * run of this repository proved: the providers live under `providers`, the
 * entry of the provider names the **canonical** provider of the built-in
 * catalogue, the credential is a reference to an environment variable and
 * never a value, and the provider carries the model of the run.
 *
 * The route of the entry is checked against the routes that this
 * repository has **verified**: a canonical that the registry of the
 * runtime does not hold resolves to no package, an entry that carries a
 * package or an endpoint of its own sends the run to a route that nobody
 * approved, and a credential that comes from another variable bills
 * another package than the one that was approved. The catalogue of the
 * running instance says nothing about those three things and does not
 * replace the check.
 */
function modelSelections(config: Pick<WorkLoopConfig, "role_models" | "provider_id" | "model_id">): RoleModels {
  return config.role_models ?? Object.fromEntries(MODEL_ROLES.map(r => [r, { provider_id: config.provider_id, model_id: config.model_id }])) as unknown as RoleModels;
}
function providerConfigCheck(config: WorkLoopConfig): WorkLoopCheck {
  const checks = Object.values(modelSelections(config)).map(m => singleProviderConfigCheck({ ...config, ...m }));
  return { name: "provider_configuration", ok: checks.every(c => c.ok), detail: checks.map(c => c.detail).join("; ") };
}
function singleProviderConfigCheck(config: WorkLoopConfig): WorkLoopCheck {
  const path = config.provider_config_path;
  if (path === undefined) {
    return {
      name: "provider_configuration",
      ok: false,
      detail:
        "the configuration of the run does not name the file of the isolated provider, so the provider was not checked",
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // The reason of the failure is not written down: a parser of JSON
    // quotes the text that it did not understand, and the text of the
    // file of the provider may hold a secret.
    return {
      name: "provider_configuration",
      ok: false,
      detail:
        "the file of the isolated provider cannot be read as JSON; the reason is not written down",
    };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      name: "provider_configuration",
      ok: false,
      detail: "the file of the isolated provider is not an object",
    };
  }
  const record = raw as Record<string, unknown>;
  const providers = record["providers"];
  if (providers === null || typeof providers !== "object" || Array.isArray(providers)) {
    const legacy = record["provider"];
    return {
      name: "provider_configuration",
      ok: false,
      detail:
        legacy === undefined
          ? "the file of the isolated provider carries no `providers`; the configuration of OpenCode 2.3.0 holds them under `providers`"
          : "the file of the isolated provider holds its providers under `provider`; the configuration of OpenCode 2.3.0 holds them under `providers`",
    };
  }
  const entry = (providers as Record<string, unknown>)[config.provider_id];
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
    return {
      name: "provider_configuration",
      ok: false,
      detail: `the file of the isolated provider does not carry the provider ${config.provider_id}`,
    };
  }
  const providerRecord = entry as Record<string, unknown>;

  // The route of the entry: the canonical, the fields of the entry and
  // the credential of the route. The model that the run selected is part
  // of the comparison: an entry that does not carry that model is not
  // the route of this run.
  const route = checkProviderRoute({
    providerId: config.provider_id,
    provider: providerRecord,
    selectedModelId: config.model_id,
  });
  const problems: string[] = [...route.problems];
  const details: string[] = [...route.details];

  const models = providerRecord["models"];
  const modelOk =
    models !== null &&
    typeof models === "object" &&
    !Array.isArray(models) &&
    Object.prototype.hasOwnProperty.call(models, config.model_id);
  if (modelOk) details.push(`the provider carries the model ${config.model_id}`);
  else problems.push(`the provider does not carry the model ${config.model_id}`);

  // Every variable of the provider has to hold a value: the runtime
  // finds the credential under that name.
  const env = providerRecord["env"];
  const envNames = new Set<string>();
  if (Array.isArray(env)) {
    for (const name of env) {
      if (typeof name === "string" && name !== "") envNames.add(name);
    }
  }
  const missing = [...envNames].filter((name) => {
    const value = process.env[name];
    return typeof value !== "string" || value === "";
  });
  if (envNames.size === 0) {
    problems.push("the provider names no environment variable of its credential");
  } else if (missing.length > 0) {
    // The names of the variables come from the file of the provider: they
    // are written down as safe identifiers and never as names.
    problems.push(
      `the environment variables of the provider hold no value (count=${missing.length}, ids=${missing.map(safeId).join(",")})`,
    );
  } else {
    details.push(
      `every environment variable of the provider holds its value (count=${envNames.size})`,
    );
  }

  return {
    name: "provider_configuration",
    ok: problems.length === 0,
    detail: problems.length === 0 ? details.join("; ") : problems.join("; "),
  };
}

/**
 * The check of the catalogue of the running instance.
 *
 * The file of the provider says what the owner wrote down; the catalogue
 * of the instance says what the instance may reach. Only the second one
 * proves that the model of the run is usable, and it is read from the
 * instance itself, before any session is created.
 */
async function runtimeModelCheck(config: WorkLoopConfig, directory: string): Promise<WorkLoopCheck> {
  const checks: WorkLoopCheck[] = [];
  for (const m of Object.values(modelSelections(config))) checks.push(await singleRuntimeModelCheck({ ...config, ...m }, directory));
  return { name: "runtime_model_catalogue", ok: checks.every(c => c.ok), detail: checks.map(c => c.detail).join("; ") };
}
async function singleRuntimeModelCheck(
  config: WorkLoopConfig,
  directory: string,
): Promise<WorkLoopCheck> {
  const name = "runtime_model_catalogue";
  const credential = process.env[config.password_env];
  if (typeof credential !== "string" || credential === "") {
    return {
      name,
      ok: false,
      detail: "the instance was not asked for its catalogue: it has no credential",
    };
  }
  try {
    const gateway = new NativeTeamGateway({
      baseUrl: config.base_url,
      password: credential,
      timeoutMs: config.scope.request_timeout_ms,
    });
    const models = await gateway.models(directory);
    const entry = models.find(
      (model) => model.providerId === config.provider_id && model.modelId === config.model_id,
    );
    if (!entry) {
      const known = models.filter((model) => model.providerId === config.provider_id);
      return {
        name,
        ok: false,
        detail: `the instance does not offer the model ${config.provider_id}/${config.model_id}${
          known.length === 0
            ? ""
            : `; it offers ${known.length} models of that provider (ids=${known
                .map((model) => safeId(model.modelId))
                .join(",")})`
        }`,
      };
    }
    if (entry.status === "deprecated") {
      return {
        name,
        ok: false,
        detail: `the instance marks the model ${config.provider_id}/${config.model_id} as deprecated and filters it out`,
      };
    }
    if (entry.enabled !== true) {
      return {
        name,
        ok: false,
        detail: `the instance does not enable the model ${config.provider_id}/${config.model_id}; a model that the runtime does not enable is not usable`,
      };
    }
    return {
      name,
      ok: true,
      detail: `the instance offers the model ${config.provider_id}/${config.model_id} and enables it${
        entry.status === "" ? "" : ` with the status ${entry.status}`
      }`,
    };
  } catch {
    // The reason of the runtime is not written down: an answer of the
    // runtime may carry an address, a query or a secret.
    return {
      name,
      ok: false,
      detail: "the catalogue of the instance could not be read",
    };
  }
}

/**
 * Start one run of the work loop and drive it.
 *
 * The order of the steps is the order of the authority, and every check
 * comes before every side effect:
 *
 * 1. the configuration of the run is read and judged;
 * 2. the scope that a human approved is checked, including the file of
 *    the isolated provider and the catalogue of the running instance;
 * 3. the identity of the Core is resolved and the policy of the task is
 *    checked, and the contract of the messages of the host is read;
 * 4. the team of the run is leased, so that no second host may drive the
 *    same sessions;
 * 5. the work-loop file is opened, the team of three roles is made and
 *    checked against the runtime, and the run is started with the
 *    bindings that were checked;
 * 6. the run is driven until it ends or until it waits for a human.
 *
 * A check that fails leaves nothing behind: no session, no dispatch and
 * no run.
 */
export async function startWorkLoopCommand(
  options: WorkLoopStartOptions,
): Promise<WorkLoopStartResult> {
  const config = readWorkLoopConfig(options.configPath);
  // The normative asset is read once, before any check and before
  // anything is created. A missing or unusable asset is refused; the
  // host never falls back to rules that are written in the code.
  const baseline = loadBaseline(config, options.policyDir);
  const checks = await verifyWorkLoopScope(config);
  const failed = checks.filter((check) => !check.ok);
  if (failed.length > 0) {
    throw new MaefError(
      "FORBIDDEN",
      `the run does not stay inside the scope that was approved: ${failed.map((check) => check.detail).join("; ")}`,
      { checks },
    );
  }

  const credential = process.env[config.password_env];
  if (typeof credential !== "string" || credential === "") {
    throw new MaefError(
      "UNAUTHENTICATED",
      `the environment variable ${config.password_env} holds no credential`,
      { password_env: config.password_env },
    );
  }

  const directory = resolve(config.project_dir);
  // The state of the runtime lives in its own directory: the lease of the
  // team, the progress snapshot and the file of the work loop are written
  // under `<state dir>/.maef/`. A run that names no state directory keeps
  // the state in the project directory, which is the behaviour of every run
  // that was written before the field existed.
  const stateDir = resolve(config.state_dir ?? config.project_dir);
  const runDir = resolve(options.runDir ?? config.run_dir ?? join(stateDir, ".maef", "work-loop"));
  const schemaDir = options.schemaDir ?? config.schema_dir;

  // The identity of the Core, the policy of the task and the contract of
  // the messages are checked before the work-loop file is written and
  // before a session is created.
  const identity = coreIdentity(config, runDir);
  const policy: TaskPolicy = taskPolicyOf(config);
  const policyProblems = validateTaskPolicy(policy);
  if (policyProblems.length > 0) {
    throw new MaefError(
      "INVALID_INPUT",
      `the scope of the task is not usable: ${policyProblems
        .map((violation) => `${violation.field}: ${violation.reason}`)
        .join("; ")}`,
      { problems: policyProblems as unknown as Record<string, unknown>[] },
    );
  }

  // The grants of the roles are turned into the rules of the runtime
  // before anything is created. A grant that the runtime cannot express
  // exactly, and a grant that lies outside the scope the human approved,
  // stop the run here: no session, no dispatch, no run.
  const rolePermissions = buildRolePermissionsOf(config);

  // The facts of the start itself: the references of the task and of the
  // project, the identity of the Core, the text of the task and the
  // scope. The rule is the rule of the start and not a second copy of
  // it, so that the verdict here is the verdict of the start.
  const startProblems = checkStartFacts({
    taskRef: config.task_ref,
    projectRef: config.project_ref,
    coreStoreId: identity.storeId,
    coreEpoch: identity.epoch,
    taskInput: config.task_input,
    policy,
  });
  if (startProblems.length > 0) {
    throw new MaefError(
      "INVALID_INPUT",
      `the run may not be started: ${startProblems.join("; ")}`,
      { problems: startProblems },
    );
  }

  // The rules of the project are read inside the directory that a human
  // authorized, before the lease of the team and before any session
  // exists. A reference that leaves the project, a material that is not
  // there and a task that the ledger of the project does not know stop
  // the run here: no session, no dispatch, no run.
  let ruleViews: readonly ProjectRuleView[];
  try {
    ruleViews = readProjectRuleViews(baseline.projectRules, {
      projectDir: directory,
      taskRef: config.task_ref,
    });
  } catch (error) {
    throw new MaefError(
      "INVALID_INPUT",
      `the rules of the project may not be delivered to the roles: ${String((error as Error | undefined)?.message ?? error)}`,
      { project_dir: directory, task_ref: config.task_ref },
    );
  }

  const contractProblems = checkEnvelopeContract(
    schemaDir,
    {
      taskRef: config.task_ref,
      taskInput: config.task_input,
    },
    baseline,
    ruleViews,
  );
  if (contractProblems.length > 0) {
    throw new MaefError(
      "INVALID_INPUT",
      `the contract of the messages of the host does not hold: ${contractProblems.join("; ")}`,
      { problems: contractProblems },
    );
  }

  // The lease of the team: one host drives the sessions of a team at a
  // time, whichever directory of the run it uses and whichever process
  // it is.
  const lease = TeamLease.acquire(stateDir, config.team_key);
  if (lease === null) {
    throw new MaefError(
      "CONFLICT",
      `another host drives the sessions of the team ${config.team_key} in the directory ${stateDir}`,
      { team_key: config.team_key, directory: stateDir, project_dir: directory },
    );
  }

  // Everything that follows the lease is under the protection of the
  // lease: the construction of the port, the opening of the file of the
  // run, the team and the run itself. A host that fails on the way
  // gives the lease back, so that the team of the owner is not locked
  // by a host that is not running any more.
  try {
    // The port reads the role of a session from the binding that was
    // checked. The map is filled once the team is ready; the port holds
    // the map and not a copy of it.
    const roleBySession: Record<string, WorkLoopRole> = {};
    const port = new NativeWorkLoopPort({
      baseUrl: config.base_url,
      password: credential,
      roleBySession: roleBySession as Readonly<Record<string, WorkLoopRole>>,
      timeoutMs: config.scope.request_timeout_ms,
    });

    const epoch = randomUUID();
    const service = WorkLoopService.open({
      runDir,
      port,
      epoch,
      ownerId: "maef-work-loop",
      baseline,
      ...(schemaDir ? { schemaDir } : {}),
      ...(config.self_decision_list_path
        ? { selfDecisionListPath: config.self_decision_list_path }
        : {}),
      ...(options.clock ? { clock: options.clock } : {}),
    });

    try {
      // The sessions of the team get the complete deny, unless the human
      // split the scope of the task between the roles: then every role
      // gets the rules of the runtime that express its own grant. What a
      // role may do is written in the scope of the task, and the host
      // checks every decision of the Orchestrator against it.
      const permissions: readonly PermissionRule[] = DEFAULT_DENY_POLICY;
      const gateway = new NativeTeamGateway({
        baseUrl: config.base_url,
        password: credential,
        timeoutMs: config.scope.request_timeout_ms,
      });
      const team = await ensureTeam({
        spec: {
          teamKey: config.team_key,
          directory,
          agents: {
            orchestrator: config.agents?.orchestrator ?? "",
            builder: config.agents?.builder ?? "",
            guardian: config.agents?.guardian ?? "",
          },
          model: { providerId: config.provider_id, modelId: config.model_id },
          ...(config.role_models ? { roleModels: Object.fromEntries(MODEL_ROLES.map(r => [r, {
            providerId: config.role_models![r].provider_id, modelId: config.role_models![r].model_id,
          }])) as NonNullable<import("../../maef-orchestrator/dist/team.js").TeamSpec["roleModels"]> } : {}),
          permissions,
          ...(rolePermissions ? { rolePermissions } : {}),
        },
        bindings: service.database,
        gateway,
      });

      if (!team.ok) {
        throw new MaefError(
          team.outcome === "conflict" ? "CONFLICT" : "CAPABILITY_UNAVAILABLE",
          `the team of the run could not be made: ${team.problems.join("; ")}`,
          { outcome: team.outcome, problems: team.problems, evidence: team.evidence },
        );
      }

      for (const binding of team.bindings) {
        roleBySession[binding.sessionId] = binding.role;
      }

      // The model of every session is read back and compared with the
      // selection of the run. The write of the model into the create of a
      // session is not a proof: the proof is what the runtime says when
      // the host reads the session back. The check runs before the run
      // exists, so a mismatch leaves no run row, no dispatch and no
      // prompt behind.
      const modelProblems = await verifyTeamModels(gateway, team.bindings, {
        providerId: config.provider_id,
        modelId: config.model_id,
      }, config.role_models);
      if (modelProblems.length > 0) {
        throw new MaefError(
          "CONFLICT",
          `the sessions of the team do not run the model that the run selected: ${modelProblems.join("; ")}`,
          { problems: modelProblems },
        );
      }
      checks.push({
        name: "the_models_of_the_roles_are_the_selected_ones",
        ok: true,
        detail: `every session was read back and matches its selected role model`,
      });

      // The sources of the instructions of the roles are checked after the
      // team exists and before the run exists. The order is the order of
      // the damage: the sessions of the team are already created when
      // this check runs, and that is the one side effect that the check
      // cannot undo. What the check protects is everything that comes
      // after it: no run row, no dispatch, no prompt, no budget and no
      // request to a model.
      const instructionCheck = await checkInstructionSourcesOfRun(
        gateway,
        team.bindings,
        config.scope,
        options.instructionReader,
      );
      if (!instructionCheck.ok) {
        throw new MaefError(
          "FORBIDDEN",
          `the run may not start: the instruction sources of the roles are not approved: ${instructionCheck.problems.join("; ")}`,
          { problems: instructionCheck.problems as unknown as string[] },
        );
      }
      checks.push({
        name: "instruction_sources_are_allowed",
        ok: true,
        detail: `the instruction sources of the roles were read and none of them is outside the approved set`,
      });

      const status = service.start({
        taskRef: config.task_ref,
        projectRef: config.project_ref,
        projectDir: directory,
        stateDir,
        coreStoreId: identity.storeId,
        coreEpoch: identity.epoch,
        taskInput: config.task_input,
        roles: team.bindings as readonly RoleBinding[],
        policy,
        // The channel of the read face of the roles: the workspace of the
        // reviewer and the checklist of the round are the material of the
        // contract of the round that the configuration of the run names.
        // The ledger of the tasks and the ledger of the rounds are the
        // ledgers of the project, and the host names them itself.
        //
        // The checklist is named here because the host wrote a file for it
        // at the preparation: a cell of the channel that is empty because
        // nobody wrote the file is a cell that says nothing to the role
        // that reads it.
        ...(config.reviewer_workspace === undefined && config.acceptance_checklist_path === undefined
          ? {}
          : {
              contractReadPaths: {
                ...(config.reviewer_workspace === undefined
                  ? {}
                  : { reviewer_workspace: config.reviewer_workspace.path }),
                ...(config.acceptance_checklist_path === undefined
                  ? {}
                  : { acceptance_checklist: config.acceptance_checklist_path }),
              },
            }),
        ...(config.extra_index_bodies !== undefined
          ? { extraIndexBodies: config.extra_index_bodies }
          : {}),
      });

      // The progress of the run is written while the run runs: the host
      // hands the state of the run to a callback that writes the snapshot
      // of the project atomically. A write that fails never stops the run;
      // the reason is written down below.
      const progressFailures: string[] = [];
      const writeProgress = (progress: WorkLoopRunStatus): void => {
        // The snapshot of 0.2.0 carries the facts the panel of the desktop
        // shows: the events of the run, the work orders the roles handed
        // back and the sessions of the three roles. A read that fails does
        // not stop the run: the snapshot is written without that part and
        // the reason of it goes into the evidence of the run.
        //
        // The snapshot is built **once** and written twice: the snapshot of
        // the current round and the copy of that round are the same bytes,
        // so that a reader of another round reads the same facts and not a
        // second reading of them. A copy that cannot be written does not
        // stop the run either; its reason goes into the evidence as well.
        const snapshot = buildProgressSnapshot(progress, {
          intents: readIntentsOfRun(service, progress.run.runId, progressFailures),
          sessions: sessionsOfTeam(
            team.bindings as readonly RoleBinding[],
            config.model_id,
          ),
        });
        writeProgressSnapshotAndRound(directory, snapshot, progressFailures);
      };

      // The round exists on the disk before the first step of the run: the
      // picker of the panel shows the round that runs now and not only the
      // rounds that already went on.
      writeProgress(status);

      const finished = await service.advance(status.run.runId, {
        waitForRoles: true,
        pollIntervalMs: 500,
        onProgress: writeProgress,
      });
      // The last picture of the run is written as well: the run may have
      // ended in the last step of the advance.
      writeProgress(finished);

      const sessions: Record<string, string> = {};
      for (const binding of team.bindings) sessions[binding.role] = binding.sessionId;

      return {
        run_id: finished.run.runId,
        state: finished.run.state,
        blocked_reason: finished.blockedReason,
        // What the host is to do with this run: a run that stopped on
        // an upstream fault goes on, and the answer says so.
        continuation: continuationOf(finished),
        // The version and the digest of the normative asset that the
        // roles of this run were given. The rules of the run are the
        // rules of that version.
        baseline: {
          id: finished.run.baselineId,
          version: finished.run.baselineVersion,
          sha256: finished.run.baselineSha256,
        },
        team: { outcome: team.outcome, sessions },
        checks,
        dispatches: finished.dispatches.map((dispatch) => ({
          seq: dispatch.seq,
          source: dispatch.source,
          target_role: dispatch.targetRole,
          status: dispatch.status,
          message_key: dispatch.messageKey,
        })),
        reports: finished.reports.map((report) => ({
          role: report.role,
          report_id: report.reportId,
        })),
        // The failures of the progress snapshot are written down: the run
        // went on, but the board of the project may be behind.
        evidence: [...team.evidence, ...instructionCheck.evidence, ...progressFailures],
      };
    } finally {
      service.close();
    }
  } finally {
    lease.release();
  }
}

/**
 * The options of the resume of one run.
 *
 * The resume of a run is the entrance of a decision of a human: it names
 * the run that waits and the words of the owner that decided that the run
 * goes on.
 */
export interface WorkLoopResumeOptions {
  readonly budgetGrant?: unknown;
  /**
   * The dispatch whose unknown effect the owner accepts.
   *
   * The release is the decision of a human about a dispatch whose outcome
   * the host does not know. The host never decides it on its own: the
   * message key of the dispatch is never sent again either way.
   */
  readonly releaseDispatchId?: string;
  /** The file of the configuration of the run. */
  readonly configPath: string;
  /**
   * The run that is continued.
   *
   * The only run of the ledger that waits for a human is continued when
   * the run is not named.
   */
  readonly runId?: string;
  /**
   * The words of the owner that decided the resume.
   *
   * The words may also come from the environment variable
   * `MAEF_RESUME_NOTE`: the host that starts this command hands them over
   * that way, so that they do not stand in the list of the processes of
   * the machine.
   */
  readonly note?: string;
  /** The directory of the work-loop file; the configuration may name it. */
  readonly runDir?: string;
  /** The directory of the contracts; the configuration may name it. */
  readonly schemaDir?: string;
  /** The directory of the normative asset; the configuration may name it. */
  readonly policyDir?: string;
  /** The clock of the host. */
  readonly clock?: () => number;
  /**
   * The port that reaches the roles.
   *
   * The native port talks to the instance of the runtime. It is an
   * argument so that a test can prove the resume with a stand-in and not
   * with a model.
   */
  readonly port?: WorkLoopPort;
  /**
   * The gateway that reads the sessions of the team back.
   *
   * A resume never creates a session: the sessions of the run are the
   * ones that the run was started with, and the host reads them back
   * before it sends anything.
   */
  readonly gateway?: NativeSessionGateway;
  /**
   * The check of the approved scope.
   *
   * The check of the scope asks the instance of the runtime for its
   * catalogue, and the instance of a test is not a runtime. The check is
   * an argument so that a test can prove the resume without a model and
   * without a network.
   */
  readonly scopeVerifier?: (config: WorkLoopConfig) => Promise<WorkLoopCheck[]>;
}

/** The answer of the resume of one run. */
export interface WorkLoopResumeResult {
  readonly run_id: string;
  readonly state: string;
  readonly blocked_reason: string | null;
  /** What the host is to do with a run that stopped. */
  readonly continuation: WorkLoopContinuation;
  /**
   * The reason of the pause that this resume answered.
   *
   * It is null when the ledger of the run holds no pause: a run that was
   * never paused is not continued by a resume.
   */
  readonly resumed_from: string | null;
  /** The version and the digest of the normative asset of the run. */
  readonly baseline: {
    readonly id: string;
    readonly version: string;
    readonly sha256: string;
  };
  /** The sessions of the team of the run; they are the ones of the run. */
  readonly team: {
    readonly outcome: string;
    readonly sessions: Readonly<Record<string, string>>;
  };
  readonly checks: readonly WorkLoopCheck[];
  readonly dispatches: readonly {
    readonly seq: number;
    readonly source: string;
    readonly target_role: string;
    readonly status: string;
    readonly message_key: string;
  }[];
  readonly reports: readonly { readonly role: string; readonly report_id: string }[];
  readonly evidence: readonly string[];
}

/** The code of a resume without the words of the owner. */
const RESUME_NO_NOTE = "MAEFRUN-RSM-001";

/**
 * Continue one run that waits for a human.
 *
 * The resume is not a second run: it opens the ledger that the run
 * already has, hands the words of the owner back to the Orchestrator as a
 * `note` and goes on with the same run id, the same budget and the same
 * sessions.
 *
 * What the resume never does:
 *
 * - it never creates a session. The sessions of the run are the ones the
 *   run was started with, and the host reads them back before it sends
 *   anything;
 * - it never reuses a message key. The Orchestrator writes a new control
 *   message with a new key in the same transaction that turns the run
 *   back into an active run;
 * - it never sends the body of an unknown dispatch again;
 * - it never goes on without the words of a human. A resume without a
 *   note is a refusal.
 */
export async function resumeWorkLoopCommand(
  options: WorkLoopResumeOptions,
): Promise<WorkLoopResumeResult> {
  const config = readWorkLoopConfig(options.configPath);
  const baseline = loadBaseline(config, options.policyDir);
  // The scope of the resume is the scope that a human approved: a resume
  // that would go outside of it is not a resume.
  const checks = await (options.scopeVerifier ?? verifyWorkLoopScope)(config);
  const failed = checks.filter((check) => !check.ok);
  if (failed.length > 0) {
    throw new MaefError(
      "FORBIDDEN",
      `the resume does not stay inside the scope that was approved: ${failed.map((check) => check.detail).join("; ")}`,
      { checks },
    );
  }

  const credential = process.env[config.password_env];
  if (typeof credential !== "string" || credential === "") {
    throw new MaefError(
      "UNAUTHENTICATED",
      `the environment variable ${config.password_env} holds no credential`,
      { password_env: config.password_env },
    );
  }

  const note = (options.note ?? process.env["MAEF_RESUME_NOTE"] ?? "").trim();
  if (note === "") {
    throw new MaefError(
      "INVALID_INPUT",
      `a resume needs the words of the owner that decided it (${RESUME_NO_NOTE})`,
      { code: RESUME_NO_NOTE },
    );
  }

  const directory = resolve(config.project_dir);
  // The state of the runtime lives in its own directory: the lease of the
  // team, the progress snapshot and the file of the work loop are written
  // under `<state dir>/.maef/`. A run that names no state directory keeps
  // the state in the project directory, which is the behaviour of every run
  // that was written before the field existed.
  const stateDir = resolve(config.state_dir ?? config.project_dir);
  const runDir = resolve(options.runDir ?? config.run_dir ?? join(stateDir, ".maef", "work-loop"));
  const schemaDir = options.schemaDir ?? config.schema_dir;

  // The lease of the team: the sessions of a team are driven by one host
  // at a time, and a resume drives the same sessions.
  const lease = TeamLease.acquire(stateDir, config.team_key);
  if (lease === null) {
    throw new MaefError(
      "CONFLICT",
      `another host drives the sessions of the team ${config.team_key} in the directory ${stateDir}`,
      { team_key: config.team_key, directory: stateDir, project_dir: directory },
    );
  }

  try {
    const roleBySession: Record<string, WorkLoopRole> = {};
    const port =
      options.port ??
      new NativeWorkLoopPort({
        baseUrl: config.base_url,
        password: credential,
        roleBySession: roleBySession as Readonly<Record<string, WorkLoopRole>>,
        timeoutMs: config.scope.request_timeout_ms,
      });

    const service = WorkLoopService.open({
      runDir,
      port,
      epoch: randomUUID(),
      ownerId: "maef-work-loop",
      baseline,
      ...(schemaDir ? { schemaDir } : {}),
      ...(config.self_decision_list_path
        ? { selfDecisionListPath: config.self_decision_list_path }
        : {}),
      ...(options.clock ? { clock: options.clock } : {}),
    });

    try {
      const runId = runToResumeOf(service, options.runId, config.project_ref);
      const run = service.database.getRun(runId);
      if (!run) {
        throw new MaefError("NOT_FOUND", `the ledger of the round holds no run ${runId}`, { runId });
      }
      if (run.state !== "paused" && run.state !== "active") {
        throw new MaefError(
          "INVALID_INPUT",
          `the run ${runId} is ${run.state} and does not wait for a human`,
          { runId, state: run.state },
        );
      }

      // The sessions of the run: the ones the run was started with. A
      // resume never creates a session and never takes another one.
      const owners = service.database.listSessionOwners(runId);
      if (owners.length === 0) {
        throw new MaefError("INVALID_INPUT", `the run ${runId} holds no session`, { runId });
      }
      for (const owner of owners) {
        roleBySession[owner.sessionId] = owner.role;
      }

      // The sessions are read back: a session that is not in the runtime
      // any more may not receive a message, and a resume that sends into
      // the void is worse than a refusal.
      const gateway =
        options.gateway ??
        new NativeTeamGateway({
          baseUrl: config.base_url,
          password: credential,
          timeoutMs: config.scope.request_timeout_ms,
        });
      const missing: string[] = [];
      const selections = modelSelections(config);
      const verifiedBindings: RoleBinding[] = [];
      for (const owner of owners) {
        const facts = await gateway.read(owner.sessionId);
        if (!facts) { missing.push(`${owner.role} (${owner.sessionId})`); continue; }
        const selected = selections[owner.role];
        const stored = service.database.getBinding(config.team_key, owner.role);
        const expected = `${selected.provider_id}/${selected.model_id}`;
        if ((config.role_models || facts.model) && (!facts.model || facts.model.providerId !== selected.provider_id || facts.model.modelId !== selected.model_id
          || (config.role_models && stored?.model !== expected))) {
          throw new MaefError("CONFLICT", "a resumed role model differs from its original binding");
        }
        verifiedBindings.push({ role: owner.role, sessionId: owner.sessionId, synthetic: false,
          nativeProof: { verifiedAt: new Date().toISOString(), directory: facts.directory, agent: facts.agent,
            topLevel: true, model: facts.model, evidence: ["model read back during resume"] } });
      }
      if (missing.length > 0) {
        throw new MaefError(
          "CONFLICT",
          `the sessions of the run are not in the runtime any more: ${missing.join(", ")}`,
          { runId, missing },
        );
      }
      checks.push({
        name: "the_sessions_of_the_run_are_there",
        ok: true,
        detail: `every session of the run was read back: ${owners.map((owner) => owner.role).join(", ")}`,
      });

      const pauses = service.database.listPauses(runId);
      const lastPause = pauses.length > 0 ? pauses[pauses.length - 1]! : null;

      // The grant of the owner comes first: it is the only thing that may
      // give the run more time, more dispatches or more room for its
      // messages. A run whose wall clock is spent may not even be
      // reconciled before the grant reaches it, and a grant that arrives
      // after the reconciliation of the run would be a grant of a run that
      // has already stopped.
      if (options.budgetGrant !== undefined) service.grantBudget(runId, options.budgetGrant);

      // The decision of the human goes to the Orchestrator as a note.
      // The Orchestrator writes the new control message and turns the run
      // back into an active run in one transaction.
      // Reconcile original keys before creating any new control message.
      // Unknown effects remain a human decision, never an automatic release.
      if (service.status(runId).outstanding.length > 0) {
        service.database.appendEvent(runId, "run.recovery_requested", { note, original_message_keys: service.status(runId).outstanding.map(d => d.messageKey) });
        await service.reconcile(runId);
      }
      // The decision of the owner about a dispatch whose outcome the host
      // does not know. The host never takes this decision on its own: the
      // owner names the dispatch, and the message key of that dispatch is
      // never sent again.
      if (options.releaseDispatchId !== undefined) {
        releaseDispatchOf(service, runId, options.releaseDispatchId, note);
      }
      const recovered = service.status(runId);
      const unresolved = recovered.outstanding.filter(d => d.status !== "prepared" || d.ownerEpoch !== service.database.epoch);
      if (unresolved.length > 0) throw new MaefError("CONFLICT", "RECOVERY_REQUIRES_DECISION: original dispatch outcome remains unknown; no replay or automatic release", {
        runId, dispatches: unresolved.map(d => ({id:d.dispatchId, message_key:d.messageKey, status:d.status})),
      });
      const resumed = recovered.run.state === "paused" ? resumeRunOf(service, runId, note) : recovered;

      const bindings: readonly RoleBinding[] = verifiedBindings;

      const progressFailures: string[] = [];
      // The snapshot of the progress of a project belongs to the project:
      // the panel of the desktop reads it below the root of the project,
      // and a resume that wrote it somewhere else would hide the run from
      // the panel.
      const writeProgress = (progress: WorkLoopRunStatus): void => {
        const snapshot = buildProgressSnapshot(progress, {
          intents: readIntentsOfRun(service, progress.run.runId, progressFailures),
          sessions: sessionsOfTeam(bindings, config.model_id),
        });
        writeProgressSnapshotAndRound(directory, snapshot, progressFailures);
      };
      writeProgress(resumed);

      const finished = await service.advance(runId, {
        waitForRoles: true,
        pollIntervalMs: 500,
        onProgress: writeProgress,
      });
      writeProgress(finished);

      const sessions: Record<string, string> = {};
      for (const owner of owners) sessions[owner.role] = owner.sessionId;

      return {
        run_id: finished.run.runId,
        state: finished.run.state,
        blocked_reason: finished.blockedReason,
        // What the host is to do with this run: a run that stopped on
        // an upstream fault goes on, and the answer says so.
        continuation: continuationOf(finished),
        resumed_from: lastPause?.reason ?? null,
        baseline: {
          id: finished.run.baselineId,
          version: finished.run.baselineVersion,
          sha256: finished.run.baselineSha256,
        },
        // The team of a resume is not made again: it is the team of the
        // run, read back.
        team: { outcome: "reused", sessions },
        checks,
        dispatches: finished.dispatches.map((dispatch) => ({
          seq: dispatch.seq,
          source: dispatch.source,
          target_role: dispatch.targetRole,
          status: dispatch.status,
          message_key: dispatch.messageKey,
        })),
        reports: finished.reports.map((report) => ({
          role: report.role,
          report_id: report.reportId,
        })),
        evidence: [...progressFailures],
      };
    } finally {
      service.close();
    }
  } finally {
    lease.release();
  }
}

/**
 * The decision of the owner about a dispatch whose outcome is unknown.
 *
 * The host never takes this decision on its own: the owner names the
 * dispatch and the words of the owner are the reason that is written into
 * the ledger. A dispatch that has already converged needs no release: the
 * decision of the owner simply has nothing left to do, and that is written
 * down instead of being turned into an error.
 */
function releaseDispatchOf(
  service: WorkLoopService,
  runId: string,
  dispatchId: string,
  note: string,
): void {
  const dispatch = service.database.getDispatch(dispatchId);
  if (!dispatch || dispatch.runId !== runId) {
    throw new MaefError(
      "NOT_FOUND",
      `the ledger of the run ${runId} holds no dispatch ${dispatchId}`,
      { runId, dispatch_id: dispatchId },
    );
  }
  // A decision of a human is consumed once. A decision that was consumed
  // already is not a decision that "needs nothing": it is a decision that
  // was spent, and the host refuses it instead of letting the run go on.
  const consumed = service.database.consumedDecisionOf(dispatchId);
  if (consumed !== null) {
    throw new MaefError(
      "CONFLICT",
      `the decision about the dispatch ${dispatchId} was already consumed at ${consumed.createdAt}; a decision of a human is consumed once`,
      { runId, dispatch_id: dispatchId, consumed_at: consumed.createdAt },
    );
  }
  if (dispatch.status !== "unknown") {
    // The outcome of the dispatch is known (or the dispatch is not open
    // any more): the decision of the owner is recorded, and nothing is
    // settled behind its back.
    service.database.appendEvent(runId, "dispatch.release_not_needed", {
      dispatch_id: dispatchId,
      status: dispatch.status,
      note,
      effect: "the dispatch does not wait for a decision of a human",
    });
    return;
  }
  try {
    service.resume(runId, { action: "release", dispatchId, note });
  } catch (error) {
    const code = String((error as { code?: string }).code ?? "INTERNAL");
    const message = String((error as Error | undefined)?.message ?? error);
    throw new MaefError("CONFLICT", message, { runId, dispatch_id: dispatchId, work_loop_code: code });
  }
}

/**
 * The run that a resume continues.
 *
 * The run that is named is the run that is continued. A run that is not
 * named is the only run of the project that waits for a human.
 */
function runToResumeOf(
  service: WorkLoopService,
  runId: string | undefined,
  projectRef: string,
): string {
  if (runId !== undefined && runId.trim() !== "") return runId.trim();
  const waiting = service.database.getActiveRunByProject(projectRef);
  if (!waiting) {
    throw new MaefError(
      "NOT_FOUND",
      `the ledger of the project ${projectRef} holds no run that waits for a human`,
      { project_ref: projectRef },
    );
  }
  if (waiting.state !== "paused" && waiting.state !== "active") {
    throw new MaefError(
      "INVALID_INPUT",
      `the run ${waiting.runId} is ${waiting.state} and does not wait for a human`,
      { runId: waiting.runId, state: waiting.state },
    );
  }
  return waiting.runId;
}

/**
 * The decision of the human, as the Orchestrator takes it.
 *
 * A refusal of the Orchestrator is a refusal of the host: the reason and
 * the code of the refusal are kept, and nothing of the run is written.
 */
function resumeRunOf(service: WorkLoopService, runId: string, note: string): WorkLoopRunStatus {
  try {
    return service.resume(runId, { action: "continue", note });
  } catch (error) {
    const code = String((error as { code?: string }).code ?? "INTERNAL");
    const message = String((error as Error | undefined)?.message ?? error);
    if (code === "NOT_FOUND") {
      throw new MaefError("NOT_FOUND", message, { runId, work_loop_code: code });
    }
    if (code === "INVALID_INPUT" || code === "DEADLINE_EXCEEDED" || code === "BUDGET_EXCEEDED") {
      throw new MaefError("INVALID_INPUT", message, { runId, work_loop_code: code });
    }
    throw new MaefError("CONFLICT", message, { runId, work_loop_code: code });
  }
}

/**
 * Read the model of every session of the team back and check it.
 *
 * The owner names the provider and the model once, and the host writes
 * that selection into the create of every session of the three roles.
 * The write is not the proof: the proof is what the runtime answers when
 * the host reads the session back. Every session is therefore read back
 * and compared, one by one, and a session that runs another model, or a
 * session whose model the runtime does not name at all, is a refusal.
 *
 * The function never writes anything and never sends a prompt: it reads.
 */
export async function verifyTeamModels(
  gateway: NativeTeamGateway,
  bindings: readonly RoleBinding[],
  selection: { readonly providerId: string; readonly modelId: string },
  roleModels?: RoleModels,
): Promise<readonly string[]> {
  const problems: string[] = [];
  for (const binding of bindings) {
    const chosen = roleModels?.[binding.role];
    const expected = chosen ? { providerId: chosen.provider_id, modelId: chosen.model_id } : selection;
    let facts: Awaited<ReturnType<NativeTeamGateway["read"]>> = null;
    try {
      facts = await gateway.read(binding.sessionId);
    } catch {
      problems.push(`the model of the session of the ${binding.role} could not be read`);
      continue;
    }
    if (facts === null || facts.model === undefined) {
      problems.push(`the runtime does not say which model the session of the ${binding.role} runs`);
      continue;
    }
    if (
      facts.model.providerId !== expected.providerId ||
      facts.model.modelId !== expected.modelId
    ) {
      problems.push(
        `the session of the ${binding.role} runs the model ${facts.model.providerId}/${facts.model.modelId} and not ${expected.providerId}/${expected.modelId}`,
      );
    }
  }
  return problems;
}

/**
 * Read the sources of the instructions of the roles and judge them.
 *
 * Every read is a read of the instance itself: the directory of a
 * session is read back from the runtime, the catalogues of the runtime
 * are read from the runtime, and the configuration of the instance is
 * read from the instance. A read that fails is written into the list of
 * the reads that could not be made, and that list is a failure of the
 * check: an unknown list is never an empty list.
 *
 * The list of the reads that failed names **what** could not be read and
 * never **why** in the words of the runtime: an answer of the runtime
 * may carry an address, a query or a secret, and the list is written
 * down.
 */
export async function checkInstructionSourcesOfRun(
  gateway: NativeTeamGateway,
  bindings: readonly RoleBinding[],
  scope: WorkLoopScope,
  reader: InstructionSourceReader = nodeInstructionSourceReader,
): Promise<InstructionSourceCheck> {
  const unreadable: string[] = [];
  const sessions: InstructionSourceSession[] = [];
  const sessionEntries: { sessionId: string; entries: readonly string[] }[] = [];

  for (const binding of bindings) {
    let directory = "";
    try {
      const facts = await gateway.read(binding.sessionId);
      if (facts === null) {
        unreadable.push("the record of a session");
      } else {
        directory = facts.directory;
      }
    } catch {
      unreadable.push("the record of a session");
    }
    sessions.push({ sessionId: binding.sessionId, role: binding.role, directory });
    try {
      const entries = await gateway.sessionInstructionEntries(binding.sessionId);
      sessionEntries.push({ sessionId: binding.sessionId, entries });
    } catch {
      unreadable.push("the instruction entries of a session");
      sessionEntries.push({ sessionId: binding.sessionId, entries: [] });
    }
  }

  // The catalogues and the configuration are read for the directory of
  // the team: the fixed contract of 2.3.0 asks for them with
  // `location[directory]` and the answers carry the directory they are
  // about.
  const plugins = await readCatalogue(gateway, "plugins", scope.directory, unreadable);
  const commands = await readCatalogue(gateway, "commands", scope.directory, unreadable);
  const skills = await readCatalogue(gateway, "skills", scope.directory, unreadable);

  let config: NativeInstructionConfig;
  try {
    config = await gateway.config(scope.directory);
  } catch {
    unreadable.push("the configuration of the instance");
    config = { configDirs: [], instructionEntries: [], kinds: [], documents: [] };
  }

  // The installation of the runtime is read once: it is the only proof
  // that a command of the instance is one of the fixed native candidates.
  // A run that names no installation has no proof, and that is not a
  // fact that could not be read: it is a run that accepts no command.
  //
  // The installation is also the only proof that an entry of a
  // catalogue is one of the runtime itself: the bytes of the installation
  // have to hold the very registration of that entry. The registration
  // of a skill of the runtime is the address that the runtime gives to a
  // skill of that name, and the address of an entry is looked up in the
  // markers that were read out of the installation.
  const named =
    scope.native_binary_path !== undefined && scope.native_binary_path.trim() !== "";
  const installation = named
    ? readInstallation(scope, registrationMarkersOf([...plugins, ...skills]))
    : null;
  if (named && installation === null) {
    unreadable.push("the installation of the runtime");
  }
  const installationRoot = installationRootOf(scope);

  // The declaration of the providers is read from the configuration
  // directory that the run itself filled: it is the source of truth for
  // the credential of the run, because the runtime expands a reference to
  // an environment variable when it loads a document.
  const declarations = readApprovedProviderDeclarations(scope, unreadable);
  // The profile of the run is obeyed here as well as in the reader of the
  // configuration: a scope that allows no external source and that
  // declares one is refused, and the refusal cannot be bypassed by
  // another kind of source.
  const allowed =
    scope.allowed_instruction_sources === "empty" && scope.instruction_sources.length > 0
      ? []
      : scope.instruction_sources;
  if (scope.allowed_instruction_sources === "empty" && scope.instruction_sources.length > 0) {
    unreadable.push("the external instruction sources of the scope");
  }
  const facts: InstructionSourceFacts = {
    sessions,
    declaredGlobalConfigDir: scope.global_config_dir,
    plugins,
    commands,
    skills,
    sessionEntries,
    config,
    unreadable,
  };
  const selections = Object.values(modelSelections(scope));
  const results = selections.map(selected => checkInstructionSources(facts, allowed, reader, {
    carrierPolicy: RUN02_INSTRUCTION_POLICY,
    carrierContext: {
      approvedProviderIds: [...new Set(selections.map(m => m.provider_id))],
      selectedProviderId: selected.provider_id,
      selectedModelId: selected.model_id,
    },
    approvedDirectory: scope.directory,
    nativeCommands: { installation: installation ?? null },
    sourceAnchors: {
      ...(installationRoot === undefined ? {} : { installationRoot }),
      approvedRoots: approvedRootsOf(scope),
    },
    approvedProviders: declarations.providers,
    approvedDocuments: declarations.documents,
  }));
  return { ...results[0]!, ok: results.every(r => r.ok),
    problems: [...new Set(results.flatMap(r => r.problems))], evidence: [...new Set(results.flatMap(r => r.evidence))] };
}

/**
 * The declaration of the providers that the run approved.
 *
 * The declaration is the file of the configuration that the run itself
 * wrote into the configuration directory that it declared. It is read
 * because the runtime **expands** a reference to an environment variable
 * when it loads a document: the answer of the runtime then carries a
 * value where the declaration carries the reference, and a check that
 * judged the answer would refuse a run whose declaration is legal.
 *
 * The declaration is read for its **shape** only. The value of a
 * credential never leaves this function: the facts hold the name of the
 * variable that the credential comes from, and a name of a variable is
 * not a secret.
 *
 * A declaration that cannot be read is a read that failed, and the list
 * of the reads that failed is a failure of the check: the credential of
 * the run cannot be verified without it.
 */
function readApprovedProviderDeclarations(
  scope: WorkLoopScope,
  unreadable: string[],
): {
  readonly providers: readonly ApprovedProviderDeclaration[];
  readonly documents: readonly ApprovedConfigurationDocument[];
} {
  const directory = scope.global_config_dir.trim();
  if (directory === "") {
    unreadable.push("the approved declaration of the configuration of the run");
    return { providers: [], documents: [] };
  }
  const documents: ApprovedConfigurationDocument[] = [];
  for (const name of ["opencode.json", "opencode.jsonc"]) {
    const candidate = join(resolve(directory), name);
    if (!existsSync(candidate)) continue;
    let text: string;
    try {
      text = readFileSync(candidate, "utf8");
    } catch {
      unreadable.push("the approved declaration of the configuration of the run");
      return { providers: [], documents: [] };
    }
    const parsed = parseConfigDocument(text);
    if (parsed === null) {
      unreadable.push("the approved declaration of the configuration of the run");
      return { providers: [], documents: [] };
    }
    const projection = providersOf(parsed);
    documents.push({
      path: resolve(candidate),
      ...(projection === undefined ? {} : { providers: projection }),
    });
  }
  if (documents.length === 0) {
    unreadable.push("the approved declaration of the configuration of the run");
    return { providers: [], documents: [] };
  }
  // The declaration of the run is the file that the run itself wrote:
  // the one whose name is the fixed name of the configuration.
  const declaration =
    documents.find((document) => basename(document.path) === "opencode.json") ?? documents[0];
  const providers = declaration?.providers?.routes.map((route) => ({
    providerId: route.providerId,
    facts: route.facts,
  }));
  return { providers: providers ?? [], documents };
}

/**
 * Parse a document of the configuration of the runtime.
 *
 * The runtime reads JSON and JSONC, and the declaration of the run may be
 * written in either of them. The parser accepts the two shapes of JSONC
 * that the runtime accepts — comments and a comma before a closing
 * bracket — and returns null for a document that it cannot read: a
 * document that cannot be parsed is a missing declaration and not an
 * empty one.
 */
export function parseConfigDocument(text: string): Record<string, unknown> | null {
  const withoutComments = stripJsonComments(text);
  const withoutTrailingCommas = withoutComments.replace(/,(\s*[}\]])/g, "$1");
  try {
    const parsed: unknown = JSON.parse(withoutTrailingCommas);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Remove the comments of a JSONC document. */
function stripJsonComments(text: string): string {
  let out = "";
  let inString = false;
  let inLine = false;
  let inBlock = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? "";
    const next = text[index + 1] ?? "";
    if (inLine) {
      if (character === "\n") {
        inLine = false;
        out += character;
      }
      continue;
    }
    if (inBlock) {
      if (character === "*" && next === "/") {
        inBlock = false;
        index += 1;
      }
      continue;
    }
    if (inString) {
      out += character;
      if (character === "\\") {
        out += next;
        index += 1;
        continue;
      }
      if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      out += character;
      continue;
    }
    if (character === "/" && next === "/") {
      inLine = true;
      index += 1;
      continue;
    }
    if (character === "/" && next === "*") {
      inBlock = true;
      index += 1;
      continue;
    }
    out += character;
  }
  return out;
}

/**
 * The directories that the run approved.
 *
 * The list is the place of the run itself: the directory that the roles
 * work in, the directory of the configuration of the instance, and the
 * directories above it that belong to the same run. A place inside one of
 * them is a place of this run, and a place outside them is not.
 */
export function approvedRootsOf(scope: WorkLoopScope): readonly string[] {
  const roots: string[] = [];
  const add = (candidate: string): void => {
    const trimmed = candidate.trim();
    if (trimmed === "") return;
    const resolved = resolve(trimmed);
    if (!roots.includes(resolved)) roots.push(resolved);
  };
  add(scope.directory);
  add(scope.global_config_dir);
  // The configuration directory of the instance is
  // `<run root>/instance-data/config/opencode`: the run root is three
  // levels above it, and the levels between are the data of the instance.
  let current = resolve(scope.global_config_dir.trim());
  for (let level = 0; level < 3; level += 1) {
    current = dirname(current);
    add(current);
  }
  return roots;
}

/**
 * The directory of the installation of the runtime that the run pinned.
 *
 * The installation is the one file that the scope names, and its
 * directory is the place where the runtime itself lives. The directory
 * is the **anchor of the classification** of the place of an entry: it
 * says where the runtime lives, and it never says that an entry is one of
 * the runtime itself. The proof of that is the registration that the
 * bytes of the installation really hold.
 */
function installationRootOf(scope: WorkLoopScope): string | undefined {
  const path = scope.native_binary_path?.trim();
  if (path === undefined || path === "") return undefined;
  return dirname(resolve(path));
}

/**
 * The registrations that the installation of the runtime is asked for.
 *
 * The list holds the address that the runtime gives to a skill of itself
 * for every entry of the catalogues that the instance really holds. The
 * address is a **question**, not a proof: the installation answers with
 * a proof only when its bytes really hold that address, and a skill of
 * the same name that lives somewhere else is asked about with the very
 * same address and is therefore refused.
 *
 * The address is built out of the **id** of the entry and never out of
 * its name: the runtime of 2.3.0 registers its own skills under a slug
 * in lower case, and the address of the name is an address that the
 * installation never holds. An entry that names no id falls back to its
 * name, which is the only string that is left; such an entry carries no
 * address of the runtime in the check itself and is therefore refused
 * whatever the installation answers.
 */
function registrationMarkersOf(
  entries: readonly NativeInstructionEntry[],
): readonly string[] {
  const markers = new Set<string>();
  for (const entry of entries) {
    const key = (entry.id ?? entry.name).trim();
    if (key === "") continue;
    markers.add(runtimeSkillAddress(key));
  }
  return [...markers];
}

/**
 * Read the installation of the runtime that the run was checked against.
 *
 * The file is read once, in pieces, and only the digest and the markers
 * of the fixed native candidates are kept. A run that names no
 * installation has no proof, and no command of the instance is accepted.
 * A file that does not have the pinned digest is not the installation
 * that the owner approved, and it is refused like a file that could not
 * be read at all.
 *
 * The markers are the ones of the fixed native candidates and the
 * registrations of the entries that the instance really holds: the
 * installation has to hold the registration of an entry for the entry to
 * be accepted as one of the runtime itself.
 */
function readInstallation(
  scope: WorkLoopScope,
  extraMarkers: readonly string[] = [],
): NativeInstallationFacts | null {
  const path = scope.native_binary_path;
  if (path === undefined || path.trim() === "") return null;
  const markers = [...NATIVE_COMMAND_CANDIDATES.map((candidate) => candidate.marker)];
  for (const marker of extraMarkers) {
    if (!markers.includes(marker)) markers.push(marker);
  }
  const facts = nodeNativeInstallationReader.read(path, markers);
  if (facts === null) return null;
  const pinned = scope.native_binary_sha256;
  if (pinned !== undefined && pinned !== "" && facts.sha256 !== pinned.toLowerCase()) {
    return null;
  }
  return facts;
}

/**
 * Read one catalogue of the instance.
 *
 * A catalogue that cannot be read is a failure of the check and not an
 * empty catalogue: the run is refused instead of continuing with the
 * belief that the instance holds nothing.
 */
async function readCatalogue(
  gateway: NativeTeamGateway,
  which: "plugins" | "commands" | "skills",
  directory: string,
  unreadable: string[],
): Promise<readonly NativeInstructionEntry[]> {
  try {
    if (which === "plugins") return await gateway.plugins(directory);
    if (which === "commands") return await gateway.commands(directory);
    return await gateway.skills(directory);
  } catch {
    unreadable.push(`the catalogue of the ${which} of the instance`);
    return [];
  }
}

/**
 * The state of a run, as the progress callback of the advance hands it over.
 *
 * The type is taken from the service itself, so that the host does not
 * carry a second copy of it.
 */
export type WorkLoopRunStatus = Parameters<
  NonNullable<NonNullable<Parameters<WorkLoopService["advance"]>[1]>["onProgress"]>
>[0];

/**
 * The path of the progress snapshot of one project.
 *
 * The path is fixed: it lives below the root of the project, and the panel
 * derives it from the project a human granted. A window never names it.
 */
export function progressSnapshotPath(projectRoot: string): string {
  return join(projectRoot, ".maef", "work", "progress.json");
}

/** The verdict of a write of the progress snapshot. */
export interface ProgressSnapshotWrite {
  readonly ok: boolean;
  readonly path: string;
  /** Why the write did not happen; empty when it did. */
  readonly detail: string;
}

/**
 * Write the progress snapshot of one project.
 *
 * The write is **atomic**: the snapshot goes into a temporary file first and
 * the temporary file is renamed onto the real one. A reader therefore never
 * sees half a snapshot: it sees the old one or the new one.
 *
 * A write that fails does not throw: the run of the host goes on and the
 * caller records the reason. A host that cannot write its progress still
 * runs the work.
 */
export function writeProgressSnapshot(
  projectRoot: string,
  snapshot: unknown,
): ProgressSnapshotWrite {
  const path = progressSnapshotPath(projectRoot);
  const directory = join(projectRoot, ".maef", "work");
  try {
    mkdirSync(directory, { recursive: true });
  } catch (error) {
    return {
      ok: false,
      path,
      detail: `the progress snapshot could not be written: the directory could not be created: ${String(
        (error as Error | undefined)?.message ?? error,
      )}`,
    };
  }
  const written = writeJsonAtomic(path, snapshotBytes(snapshot));
  if (written.ok) return { ok: true, path, detail: "" };
  return {
    ok: false,
    path,
    detail: `the progress snapshot could not be written: ${written.detail}`,
  };
}

/**
 * The text of a snapshot, as it goes onto the disk.
 *
 * Every copy of a snapshot is written with this one function, so that the
 * snapshot of the current round and the copy of that round are the same
 * bytes and not two readings of the same facts.
 */
function snapshotBytes(snapshot: unknown): string {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

/**
 * Write a text into a file **atomically**.
 *
 * The text goes into a temporary file next to the real one and the
 * temporary file is renamed onto it. A reader therefore never sees half a
 * file: it sees the old one or the new one.
 *
 * A write that fails does not throw: the reason of the failure is the
 * return of the call, and the caller decides what the failure means.
 */
function writeJsonAtomic(
  path: string,
  content: string,
): { readonly ok: boolean; readonly path: string; readonly detail: string } {
  const directory = dirname(path);
  const temporary = join(
    directory,
    `${basename(path)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );
  try {
    writeFileSync(temporary, content, "utf8");
    renameSync(temporary, path);
    return { ok: true, path, detail: "" };
  } catch (error) {
    try {
      rmSync(temporary, { force: true });
    } catch {
      // The temporary file may not be removable; the file itself is still
      // the one of the last successful write.
    }
    return {
      ok: false,
      path,
      detail: String((error as Error | undefined)?.message ?? error),
    };
  }
}

/**
 * The directory of the snapshots of the rounds of one project.
 *
 * Every round of the work loop leaves one snapshot there, so that a reader
 * may look at a round that is not the current one. The directory lives
 * below the root of the project, like the snapshot of the current round.
 */
export function progressRoundsDirectory(projectRoot: string): string {
  return join(projectRoot, ".maef", "work", "rounds");
}

/**
 * The path of the index of the rounds of one project.
 *
 * The index names every round and where its snapshot is, so that a reader
 * does not have to open every snapshot to know the rounds of a project.
 */
export function progressRoundIndexPath(projectRoot: string): string {
  return join(progressRoundsDirectory(projectRoot), "index.json");
}

/**
 * The path of the pointer to the round that runs now.
 *
 * The pointer lives outside of the directory of the rounds: a reader that
 * lists that directory finds only snapshots of rounds there.
 */
export function progressLatestRoundPath(projectRoot: string): string {
  return join(projectRoot, ".maef", "work", "latest-round.json");
}

/**
 * The path of the snapshot of one round.
 *
 * The name of the file is the id of the round, and the id of the round is
 * the `run_id` of the snapshot itself. An id that may not be a name of a
 * file is refused here: the host never turns a text into a path.
 */
export function progressRoundSnapshotPath(projectRoot: string, runId: string): string {
  return join(progressRoundsDirectory(projectRoot), `${runId}.json`);
}

/**
 * The shape of the id of a run that may be a name of a file.
 *
 * The rule is the one of the whole project: the name of a file starts with
 * a letter or a digit and holds letters, digits, dashes and underscores.
 */
const SAFE_RUN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/**
 * Whether an id of a run may be a name of a file.
 */
export function isSafeRunId(runId: string): boolean {
  return SAFE_RUN_ID.test(runId);
}

/**
 * One round in the index of the rounds, as the host writes it.
 */
interface RoundIndexEntry {
  readonly run_id: string;
  readonly state: string;
  readonly written_at: string;
  readonly updated_at: string;
  readonly started_at: string;
  readonly deadline_at: string;
  readonly file: string;
}

/**
 * The text of a fact of the run, or an empty text when it is not there.
 *
 * The host does not make a fact up: a moment that the snapshot does not
 * carry is an empty text in the index and not a moment of the host.
 */
function textOfFact(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * The moment of a text, as a number of milliseconds.
 *
 * A text that is not a moment counts as nothing: the order of the rounds
 * is then the order the host wrote them and not a guess.
 */
function momentOf(text: string): number {
  const moment = Date.parse(text);
  return Number.isFinite(moment) ? moment : 0;
}

/**
 * The rounds the index on the disk already names.
 *
 * An index that cannot be read is an index that names no round: the host
 * writes the round it knows and the files of the other rounds stay on the
 * disk, where a reader that lists the directory finds them.
 */
function readRoundIndexEntries(projectRoot: string): RoundIndexEntry[] {
  const path = progressRoundIndexPath(projectRoot);
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return [];
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [];
  const rounds = (raw as Record<string, unknown>)["rounds"];
  if (!Array.isArray(rounds)) return [];
  const entries: RoundIndexEntry[] = [];
  for (const entry of rounds) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const runId = record["run_id"];
    if (typeof runId !== "string" || runId === "") continue;
    entries.push({
      run_id: runId,
      state: textOfFact(record["state"]),
      written_at: textOfFact(record["written_at"]),
      updated_at: textOfFact(record["updated_at"]),
      started_at: textOfFact(record["started_at"]),
      deadline_at: textOfFact(record["deadline_at"]),
      file: textOfFact(record["file"]),
    });
  }
  return entries;
}

/**
 * Write the snapshot of one round, the index of the rounds and the pointer
 * to the round that runs now.
 *
 * The three files are the data channel of the picker of the panel:
 *
 * - `.maef/work/rounds/<run_id>.json` holds the **same bytes** as the
 *   snapshot of the current round, so that a reader of another round reads
 *   the same facts and not a second reading of them;
 * - `.maef/work/rounds/index.json` names every round of the project, the
 *   newest one first;
 * - `.maef/work/latest-round.json` points at the round that runs now.
 *
 * A write that fails does not throw and does not undo the writes that did
 * succeed: the reason of the failure is the return of the call, and the
 * caller writes it into the evidence of the run.
 */
export function writeProgressRoundSnapshot(
  projectRoot: string,
  snapshot: unknown,
): ProgressSnapshotWrite {
  const raw = typeof snapshot === "object" && snapshot !== null && !Array.isArray(snapshot)
    ? (snapshot as Record<string, unknown>)
    : null;
  const runId = typeof raw?.["run_id"] === "string" ? (raw["run_id"] as string) : "";
  const writtenAt = typeof raw?.["written_at"] === "string" ? (raw["written_at"] as string) : "";
  if (!isSafeRunId(runId)) {
    return {
      ok: false,
      path: progressRoundsDirectory(projectRoot),
      detail: `the snapshot of the round could not be written: the snapshot names no run that may be a name of a file: ${runId}`,
    };
  }
  if (writtenAt === "") {
    return {
      ok: false,
      path: progressRoundsDirectory(projectRoot),
      detail: "the snapshot of the round could not be written: the snapshot names no write time",
    };
  }
  const run = typeof raw?.["run"] === "object" && raw["run"] !== null && !Array.isArray(raw["run"])
    ? (raw["run"] as Record<string, unknown>)
    : null;

  const roundsDirectory = progressRoundsDirectory(projectRoot);
  try {
    mkdirSync(roundsDirectory, { recursive: true });
  } catch (error) {
    return {
      ok: false,
      path: roundsDirectory,
      detail: `the snapshot of the round could not be written: the directory could not be created: ${String(
        (error as Error | undefined)?.message ?? error,
      )}`,
    };
  }

  // 1. The copy of the round: the same bytes as the snapshot of the
  //    current round.
  const roundPath = progressRoundSnapshotPath(projectRoot, runId);
  const round = writeJsonAtomic(roundPath, snapshotBytes(snapshot));
  if (!round.ok) {
    return {
      ok: false,
      path: roundPath,
      detail: `the snapshot of the round could not be written: ${round.detail}`,
    };
  }

  // 2. The index of the rounds: this round replaces the entry of the same
  //    run, and the rounds are written the newest one first.
  const entry: RoundIndexEntry = {
    run_id: runId,
    state: textOfFact(run?.["state"]),
    written_at: writtenAt,
    updated_at: textOfFact(run?.["updated_at"]),
    started_at: textOfFact(run?.["started_at"]),
    deadline_at: textOfFact(run?.["deadline_at"]),
    file: `${runId}.json`,
  };
  const rounds = [entry, ...readRoundIndexEntries(projectRoot).filter((other) => other.run_id !== runId)]
    .sort((one, other) => momentOf(other.written_at) - momentOf(one.written_at));
  const indexPath = progressRoundIndexPath(projectRoot);
  const index = writeJsonAtomic(
    indexPath,
    `${JSON.stringify(
      {
        schema_version: PROGRESS_ROUND_INDEX_SCHEMA_VERSION,
        current_run_id: runId,
        rounds,
      },
      null,
      2,
    )}\n`,
  );
  if (!index.ok) {
    return {
      ok: false,
      path: indexPath,
      detail: `the index of the rounds could not be written: ${index.detail}`,
    };
  }

  // 3. The pointer to the round that runs now.
  const pointer = writeLatestRoundPointer(projectRoot, runId, writtenAt);
  if (!pointer.ok) return pointer;

  return { ok: true, path: roundPath, detail: "" };
}

/**
 * Write the pointer to the round that runs now.
 *
 * The pointer is written by the host and read by the panel; the panel
 * never writes it. The version of the pointer is the version of the index:
 * the two files are one contract.
 */
export function writeLatestRoundPointer(
  projectRoot: string,
  runId: string,
  writtenAt: string,
): ProgressSnapshotWrite {
  const path = progressLatestRoundPath(projectRoot);
  if (!isSafeRunId(runId)) {
    return {
      ok: false,
      path,
      detail: `the pointer to the round could not be written: the run id may not be a name of a file: ${runId}`,
    };
  }
  const directory = join(projectRoot, ".maef", "work");
  try {
    mkdirSync(directory, { recursive: true });
  } catch (error) {
    return {
      ok: false,
      path,
      detail: `the pointer to the round could not be written: the directory could not be created: ${String(
        (error as Error | undefined)?.message ?? error,
      )}`,
    };
  }
  const written = writeJsonAtomic(
    path,
    `${JSON.stringify(
      {
        schema_version: PROGRESS_ROUND_INDEX_SCHEMA_VERSION,
        run_id: runId,
        written_at: writtenAt,
      },
      null,
      2,
    )}\n`,
  );
  if (written.ok) return { ok: true, path, detail: "" };
  return {
    ok: false,
    path,
    detail: `the pointer to the round could not be written: ${written.detail}`,
  };
}

/**
 * Write the progress snapshot of a project and the copy of that round.
 *
 * The snapshot of the current round and the copy of the round are the same
 * bytes: the snapshot is built once and written twice. A failure of the
 * copy never stops the run and never undoes the snapshot; the reason of
 * the failure goes into the evidence of the run.
 */
export function writeProgressSnapshotAndRound(
  projectRoot: string,
  snapshot: unknown,
  failures: string[],
): void {
  const written = writeProgressSnapshot(projectRoot, snapshot);
  if (!written.ok && !failures.includes(written.detail)) {
    failures.push(written.detail);
  }
  const round = writeProgressRoundSnapshot(projectRoot, snapshot);
  if (!round.ok && !failures.includes(round.detail)) {
    failures.push(round.detail);
  }
}

/**
 * The extra facts of a snapshot that the status of the run does not carry.
 *
 * The work orders and the sessions of the team are read out of the ledger
 * of the work loop and out of the bindings of the team; they are not part
 * of the status of the run itself.
 */
export interface ProgressSnapshotExtras {
  /** The work orders the roles of the run handed back. */
  readonly intents?: readonly {
    readonly intentId: string;
    readonly dispatchId: string;
    readonly body: Record<string, unknown>;
  }[];
  /** The sessions of the three roles. */
  readonly sessions?: readonly {
    readonly role: string;
    readonly sessionId: string;
    readonly model: string;
    readonly modelVerifiedAt?: string;
  }[];
}

/**
 * Read the work orders of one run out of the ledger of the work loop.
 *
 * The read never stops the run: a ledger that cannot be read gives the
 * snapshot no work order, and the reason of it goes into the evidence of
 * the run, so that the reader of the snapshot knows that the section is
 * empty because nobody could read it and not because there was none.
 */
export function readIntentsOfRun(
  service: WorkLoopService,
  runId: string,
  failures: string[] = [],
): { intentId: string; dispatchId: string; body: Record<string, unknown> }[] {
  try {
    return service.database.listIntents(runId);
  } catch (error) {
    const detail = `the work orders of the run ${runId} could not be read: ${String(
      (error as Error | undefined)?.message ?? error,
    )}`;
    if (!failures.includes(detail)) failures.push(detail);
    return [];
  }
}

/**
 * The sessions of the three roles of a team.
 *
 * The session id and provider/model come from each role's native readback proof.
 * Configured defaults never become verified display values.
 */
export function sessionsOfTeam(
  bindings: readonly RoleBinding[],
  _legacyModel: string,
): { role: string; sessionId: string; model: string; modelVerifiedAt?: string }[] {
  return bindings.map((binding) => ({
    role: binding.role,
    sessionId: binding.sessionId,
    model: binding.nativeProof?.model ? `${binding.nativeProof.model.providerId}/${binding.nativeProof.model.modelId}` : "",
    ...(binding.nativeProof?.model ? { modelVerifiedAt: binding.nativeProof.verifiedAt } : {}),
  }));
}

/**
 * Build the progress snapshot of one run.
 *
 * The snapshot holds the facts of the run and nothing that the host has to
 * guess: the identity of the run, the moment of the write, the state, the
 * budget, the dispatches, the reports, the pauses, the events, the work
 * orders, the sessions and the reason the run may not go on.
 *
 * Every moment of the snapshot is a moment the run wrote: the moment of an
 * event is the moment of that event and the moment of a dispatch is the
 * moment of that dispatch. The host never writes a moment of its own into
 * a fact of the run.
 */
export function buildProgressSnapshot(
  status: WorkLoopRunStatus,
  extras: ProgressSnapshotExtras = {},
): Record<string, unknown> {
  const run = status.run;
  const intents = extras.intents ?? [];
  const sessions = extras.sessions ?? [];
  return {
    schema_version: PROGRESS_SNAPSHOT_SCHEMA_VERSION,
    run_id: run.runId,
    written_at: new Date().toISOString(),
    run: {
      state: run.state,
      task_ref: run.taskRef,
      project_ref: run.projectRef,
      started_at: run.startedAt,
      deadline_at: run.deadlineAt,
      updated_at: run.updatedAt,
      budget: {
        total: run.budgetTotal,
        reserved: run.budgetReserved,
        consumed: run.budgetConsumed,
      },
    },
    dispatches: status.dispatches.map((dispatch) => ({
      seq: dispatch.seq,
      source: dispatch.source,
      target_role: dispatch.targetRole,
      status: dispatch.status,
      message_key: dispatch.messageKey,
      dispatch_id: dispatch.dispatchId,
      created_at: dispatch.createdAt,
      budget_cost: dispatch.budgetCost,
      intent_ref: dispatch.intentRef,
      report_ref: dispatch.reportRef,
    })),
    reports: status.reports.map((report) => {
      const body = report.body as unknown as Record<string, unknown>;
      const outcome = typeof body["outcome"] === "string" ? body["outcome"] : "";
      return {
        role: report.role,
        outcome,
        report_id: report.reportId,
        summary: typeof body["summary"] === "string" ? body["summary"] : "",
        // The panel reads this list: it stays the list of the paths that
        // the role changed, and it stays a list of texts. The path of an
        // artifact of the version 0.2.0 is projected into it, so that the
        // panel shows the files of a delivery without any change of the
        // panel itself.
        artifacts: artifactPathsOf(body["artifacts"]),
        findings: findingTextsOf(body["findings"]),
        // The verifiable part of the delivery is written in new keys: the
        // panel does not read them, and the host does not press a
        // structured artifact into a text to make it fit the old shape.
        artifact_details: artifactDetailsOf(body["artifacts"]),
        finding_details: findingDetailsOf(body["findings"]),
        ac_refs: textsOf(body["ac_refs"]),
        test_evidence: testEvidenceOf(body["test_evidence"]),
        limitations: textsOf(body["limitations"]),
        open_items: textsOf(body["open_items"]),
        ...(verificationPlanOf(body["verification_plan"]) !== null
          ? { verification_plan: verificationPlanOf(body["verification_plan"]) }
          : {}),
        // The requests of the reviewer for the commands that are not on the
        // approved list: the owner reads them here, and the host runs
        // nothing because of them.
        ...(commandRequestsOf(body["command_requests"]) !== null
          ? { command_requests: commandRequestsOf(body["command_requests"]) }
          : {}),
      };
    }),
    pauses: status.pauses.map((pause) => ({
      reason: pause.reason,
      known_state: pause.knownState,
      next_steps: [...pause.nextSteps],
      unknown_effects: [...pause.unknownEffects],
      evidence: [...pause.evidence],
      created_at: pause.createdAt,
    })),
    events: status.events.map((event) => ({
      seq: event.seq,
      kind: event.kind,
      // The detail of the event is written as it is: the reader of the
      // snapshot parses it and never guesses a field of it.
      detail: JSON.stringify(event.detail),
      created_at: event.createdAt,
    })),
    // The progress notifications of the run are a kind of their own: the
    // three kinds of message of a role (progress, pause, report) are apart
    // in the snapshot, and the key is new — no other key of the snapshot
    // changes.
    progress: progressEntriesOf(status.events),
    // The checkpoints of the run are a kind of their own: the key is new
    // and no other key of the snapshot changes. The host reads them out of
    // the ledger of the run and writes what it holds there.
    checkpoints: checkpointEntriesOf(status.events),
    intents: intents.map((intent) => {
      const body = intent.body as unknown as Record<string, unknown>;
      const targetRole = textOf(body["target_role"]);
      const plan = planOf(body["plan"]);
      return {
        decision: textOf(body["decision"]),
        // The target role of a work order that closes the run is nobody:
        // the key is written as `null` and never as an empty text. An
        // empty text is a role that does not exist, and the reader of the
        // snapshot would have to guess whether it is a role or the
        // absence of one. A role is never made up either.
        target_role: targetRole === "" ? null : targetRole,
        reason: textOf(body["reason"]),
        instruction: textOf(body["instruction"]),
        known_state: textOf(body["known_state"]),
        next_steps: textsOf(body["next_steps"]),
        unknown_effects: textsOf(body["unknown_effects"]),
        // The plan of the round is written in a new key: the panel does not
        // read it, and the snapshot keeps the route, the split, the routes
        // of the verification and the artifacts that are expected as they
        // were written.
        ...(plan !== null ? { plan } : {}),
        // The relation between the artifacts the plan expects and the
        // artifacts the delivery produced: it says which expected artifact
        // is missing and which produced artifact the plan did not name. It
        // is a fact of the round and not a verdict: the panel does not read
        // it and the run is not refused because of it.
        ...(plan !== null
          ? { plan_relation: planArtifactRelationOf(body["plan"], newestBuilderBodyOf(status)) }
          : {}),
      };
    }),
    sessions: sessions.map((session) => ({
      role: session.role,
      session_id: session.sessionId,
      model: session.model,
      ...(session.modelVerifiedAt ? { model_verified_at: session.modelVerifiedAt } : {}),
    })),
    blocked_reason: status.blockedReason,
  };
}

/**
 * The progress notifications of a run, as the snapshot shows them.
 *
 * A progress notification is an event of the run whose kind is
 * `progress.notified`. The host reads them out of the ledger of the run
 * and writes them into their own key, so that a reader of the snapshot
 * sees the three kinds of message of a role apart: a progress notification
 * is neither a pause nor a delivery.
 *
 * The host writes what the ledger holds and guesses nothing: a field that
 * is not a text is an empty text.
 */
function progressEntriesOf(
  events: readonly {
    readonly kind: string;
    readonly detail: Record<string, unknown>;
    readonly createdAt: string;
  }[],
): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = [];
  for (const event of events) {
    if (event.kind !== "progress.notified") continue;
    const detail = event.detail;
    entries.push({
      role: textOf(detail["role"]),
      dispatch_id: textOf(detail["dispatch_id"]),
      summary: textOf(detail["summary"]),
      created_at: event.createdAt,
    });
  }
  return entries;
}

/**
 * The checkpoints of a run, as the snapshot shows them.
 *
 * A checkpoint is an event of the run whose kind is `checkpoint.written`.
 * The host reads them out of the ledger of the run and writes them into
 * their own key, so that a reader of the snapshot sees the checkpoints of
 * the run apart from the events that say how they were written.
 *
 * The host writes what the ledger holds and guesses nothing: a field that
 * is not a text is an empty text.
 */
function checkpointEntriesOf(
  events: readonly {
    readonly kind: string;
    readonly detail: Record<string, unknown>;
    readonly createdAt: string;
  }[],
): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = [];
  for (const event of events) {
    if (event.kind !== "checkpoint.written") continue;
    const detail = event.detail;
    entries.push({
      checkpoint_id: textOf(detail["checkpoint_id"]),
      role: textOf(detail["role"]),
      trigger: textOf(detail["trigger"]),
      digest: textOf(detail["digest"]),
      created_at: event.createdAt,
    });
  }
  return entries;
}

/**
 * A text of a body of the run.
 *
 * A body that carries something else than a text gives an empty text: the
 * host does not write a word that the role did not write.
 */
function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * The texts of a list of a body of the run.
 *
 * A list that carries something else than texts gives an empty list: the
 * host does not drop or invent an entry of it.
 */
function textsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/**
 * The findings of a report, as texts for the panel.
 *
 * The findings of the version 0.1.0 and of the version 0.2.0 of the report
 * are texts and they stay texts. The findings of the version 0.3.0 are
 * objects: the panel reads a list of texts, and the text of a structured
 * finding names the severity, the criteria it belongs to and its state.
 * The structure itself is kept in the key `finding_details`, and the host
 * never presses a structured finding into a text that hides its shape.
 */
function findingTextsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const texts: string[] = [];
  for (const entry of value) {
    if (typeof entry === "string") {
      texts.push(entry);
      continue;
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const finding = entry as Record<string, unknown>;
    const summary = typeof finding["summary"] === "string" ? finding["summary"] : "";
    const severity = typeof finding["severity"] === "string" ? finding["severity"] : "";
    const status = typeof finding["status"] === "string" ? finding["status"] : "";
    const acRefs = Array.isArray(finding["ac_refs"])
      ? finding["ac_refs"].map((item) => String(item)).join(", ")
      : "";
    const parts = [
      severity === "" ? "" : `[${severity}]`,
      status === "" ? "" : `[${status}]`,
      acRefs === "" ? "" : `[${acRefs}]`,
      summary,
    ].filter((part) => part !== "");
    if (parts.length > 0) texts.push(parts.join(" "));
  }
  return texts;
}

/**
 * The structured findings of a report, as the role wrote them.
 *
 * The finding of the version 0.3.0 names the version it reviewed, the
 * criteria it belongs to, how severe it is, how it may be reproduced, what
 * is asked of the next role and where it stands: the snapshot keeps all of
 * it, because the point of the finding is that it may be read against the
 * criteria it belongs to.
 */
function findingDetailsOf(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  const details: Record<string, unknown>[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const finding = entry as Record<string, unknown>;
    const detail: Record<string, unknown> = {};
    for (const field of ["summary", "reviewed_version", "severity", "recommended_action", "status"]) {
      const text = finding[field];
      if (typeof text === "string") detail[field] = text;
    }
    if (Array.isArray(finding["ac_refs"])) {
      detail["ac_refs"] = finding["ac_refs"].map((item) => String(item));
    }
    const evidence = finding["evidence"];
    if (typeof evidence === "object" && evidence !== null && !Array.isArray(evidence)) {
      const record: Record<string, unknown> = {};
      for (const field of ["reproduction", "observed", "command"]) {
        const text = (evidence as Record<string, unknown>)[field];
        if (typeof text === "string") record[field] = text;
      }
      detail["evidence"] = record;
    }
    details.push(detail);
  }
  return details;
}

/**
 * The requests of the reviewer for the commands that are not on the
 * approved list, as the role wrote them.
 *
 * The key is written when the report carries the requests: a report that
 * asks for no command carries no key at all. The snapshot shows the
 * requests so that the owner reads them without opening the ledger.
 */
function commandRequestsOf(value: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(value)) return null;
  const requests: Record<string, unknown>[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const request = entry as Record<string, unknown>;
    const record: Record<string, unknown> = {};
    for (const field of ["command", "purpose"]) {
      const text = request[field];
      if (typeof text === "string") record[field] = text;
    }
    if (Array.isArray(request["expected_outputs"])) {
      record["expected_outputs"] = request["expected_outputs"].map((item) => String(item));
    }
    requests.push(record);
  }
  return requests;
}

/**
 * The verification plan of a report, as the role wrote it.
 *
 * The key is written when the report carries the field: a report of the
 * version 0.1.0 carries no plan and the key is then not written at all.
 */
function verificationPlanOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const plan = value as Record<string, unknown>;
  const routes: Record<string, unknown>[] = [];
  if (Array.isArray(plan["routes"])) {
    for (const entry of plan["routes"]) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const route = entry as Record<string, unknown>;
      const record: Record<string, unknown> = {};
      for (const field of ["purpose", "route", "command"]) {
        const text = route[field];
        if (typeof text === "string") record[field] = text;
      }
      if (Array.isArray(route["covers"])) {
        record["covers"] = route["covers"].map((item) => String(item));
      }
      routes.push(record);
    }
  }
  return {
    assumptions: textsOf(plan["assumptions"]),
    routes,
  };
}

/**
 * The plan of the round, as the Orchestrator wrote it.
 *
 * The plan names the goal as it was understood, the tasks the decision is
 * split into, the routes that verify them and the artifacts that are
 * expected. The key is written when the decision carries a plan.
 */
function planOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const plan = value as Record<string, unknown>;
  const tasks: Record<string, unknown>[] = [];
  if (Array.isArray(plan["tasks"])) {
    for (const entry of plan["tasks"]) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const task = entry as Record<string, unknown>;
      const record: Record<string, unknown> = {};
      for (const field of ["role", "objective"]) {
        const text = task[field];
        if (typeof text === "string") record[field] = text;
      }
      if (Array.isArray(task["depends_on"])) {
        record["depends_on"] = task["depends_on"].map((item) => String(item));
      }
      tasks.push(record);
    }
  }
  const verification: Record<string, unknown>[] = [];
  if (Array.isArray(plan["verification"])) {
    for (const entry of plan["verification"]) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const route = entry as Record<string, unknown>;
      const record: Record<string, unknown> = {};
      for (const field of ["route", "command"]) {
        const text = route[field];
        if (typeof text === "string") record[field] = text;
      }
      if (Array.isArray(route["covers"])) {
        record["covers"] = route["covers"].map((item) => String(item));
      }
      verification.push(record);
    }
  }
  const expected: Record<string, unknown>[] = [];
  if (Array.isArray(plan["expected_artifacts"])) {
    for (const entry of plan["expected_artifacts"]) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const artifact = entry as Record<string, unknown>;
      const record: Record<string, unknown> = {};
      for (const field of ["kind", "path", "purpose"]) {
        const text = artifact[field];
        if (typeof text === "string") record[field] = text;
      }
      expected.push(record);
    }
  }
  return {
    goal: typeof plan["goal"] === "string" ? plan["goal"] : "",
    tasks,
    verification,
    expected_artifacts: expected,
  };
}

/**
 * The body of the newest report of the Builder, as the snapshot reads it.
 *
 * The relation between the plan of the round and the artifacts of the
 * delivery is read against the newest delivery of the Builder: the plan of
 * the round is compared with the work that came out of it.
 */
function newestBuilderBodyOf(status: WorkLoopRunStatus): Record<string, unknown> | null {
  const deliveries = status.reports.filter((report) => report.role === "builder");
  const newest = deliveries[deliveries.length - 1];
  if (!newest) return null;
  return newest.body as unknown as Record<string, unknown>;
}

/**
 * The paths of the artifacts of a report.
 *
 * The artifacts of the version 0.1.0 of the report are paths and they stay
 * paths. The artifacts of the version 0.2.0 are objects, and their path is
 * projected into the same list of texts: the panel reads that list and
 * nothing else, so a delivery of the version 0.2.0 would show no file at
 * all without this projection.
 *
 * The list stays a list of texts. The structure of an artifact is kept in
 * the key `artifact_details`, and the host never presses an artifact into
 * a text that hides its shape.
 */
function artifactPathsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const paths: string[] = [];
  for (const entry of value) {
    if (typeof entry === "string") {
      paths.push(entry);
      continue;
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const path = (entry as Record<string, unknown>)["path"];
    if (typeof path === "string") paths.push(path);
  }
  return paths;
}

/**
 * The structured artifacts of a report, as the role wrote them.
 *
 * The artifacts of the version 0.2.0 of the report are objects: the path,
 * the kind and the version of an artifact are facts of the delivery, and
 * the snapshot keeps them. The artifacts of the version 0.1.0 are paths,
 * and they stay paths in the list the panel reads.
 */
function artifactDetailsOf(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  const details: Record<string, unknown>[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const artifact = entry as Record<string, unknown>;
    const detail: Record<string, unknown> = {};
    for (const field of ["kind", "path", "version", "digest"]) {
      const text = artifact[field];
      if (typeof text === "string") detail[field] = text;
    }
    details.push(detail);
  }
  return details;
}

/**
 * The test evidence of a report, as the role wrote it.
 *
 * The command, the exit code and the changes it covers are facts of the
 * delivery: the snapshot keeps them as they are, and it never guesses a
 * number that the role did not write.
 */
function testEvidenceOf(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  const evidence: Record<string, unknown>[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const record: Record<string, unknown> = {};
    if (typeof item["command"] === "string") record["command"] = item["command"];
    if (typeof item["exit_code"] === "number" && Number.isInteger(item["exit_code"])) {
      record["exit_code"] = item["exit_code"];
    }
    record["covers"] = textsOf(item["covers"]);
    evidence.push(record);
  }
  return evidence;
}

/**
 * Render the progress of one project as the board shows it.
 *
 * The CLI and the desktop panel read the same snapshot and render it with
 * the same renderer, so the two texts are the same word for word. A
 * snapshot that is missing, that cannot be read or that is not a snapshot
 * gives the board its "没有可用的进度" and the reason of it.
 */
export function renderProgressSnapshotOf(projectRoot: string): string {
  const path = progressSnapshotPath(projectRoot);
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
    return renderProgressUnavailable(progressProblemReason(missing ? "missing" : "unreadable"));
  }
  const parsed = parseProgressSnapshotText(content);
  if (!parsed.ok) {
    // The reason names the version of a snapshot this reader does not know:
    // the panel and the CLI say the same thing about the same failure.
    return renderProgressUnavailable(progressSnapshotReason(parsed.version));
  }
  return renderProgressBoard(buildProgressBoard(parsed.value));
}

/**
 * The state of one run, read from the work-loop file.
 *
 * The status does not need the runtime: it reads what is on disk.
 *
 * The file is opened **for reading only**: a query does not create a
 * table, does not migrate a column, does not write an index again and
 * does not take the ownership of the file. A status that runs while
 * another host drives the run does not disturb that host.
 */
export function statusWorkLoopCommand(options: WorkLoopStatusOptions): Record<string, unknown> {
  const runDir = resolve(options.runDir ?? join(process.cwd(), ".maef", "work-loop"));
  const file = join(runDir, "work-loop.db");
  if (!existsSync(file)) {
    throw new MaefError("NOT_FOUND", `there is no work-loop file in ${runDir}`, { runDir });
  }
  const store = WorkLoopStore.openReadOnly(file);
  try {
    const run = store.getRun(options.runId);
    if (!run) {
      throw new MaefError("NOT_FOUND", `the run ${options.runId} does not exist`, { runId: options.runId });
    }
    const dispatches = store.listDispatches(options.runId);
    const reports = store.listReports(options.runId);
    const pauses = store.listPauses(options.runId);
    return {
      run_id: run.runId,
      state: run.state,
      // The binding of the run: the rules that its roles were given.
      baseline: {
        id: run.baselineId,
        version: run.baselineVersion,
        sha256: run.baselineSha256,
      },
      task_ref: run.taskRef,
      project_ref: run.projectRef,
      started_at: run.startedAt,
      deadline_at: run.deadlineAt,
      budget: {
        total: run.budgetTotal,
        reserved: run.budgetReserved,
        consumed: run.budgetConsumed,
      },
      dispatches: dispatches.map((dispatch) => ({
        seq: dispatch.seq,
        source: dispatch.source,
        target_role: dispatch.targetRole,
        status: dispatch.status,
        message_key: dispatch.messageKey,
      })),
      reports: reports.map((report) => ({
        role: report.role,
        report_id: report.reportId,
        dispatch_id: report.dispatchId,
      })),
      pauses: pauses.map((pause) => ({
        reason: pause.reason,
        known_state: pause.knownState,
        next_steps: pause.nextSteps,
      })),
    };
  } finally {
    store.close();
  }
}

/**
 * The state of one run as the board of the panel shows it.
 *
 * The command finds the root of the project of the run in the ledger of the
 * work loop and reads the progress snapshot of that root. The rendering is
 * the one of `@maef/gui`, so the text of the terminal and the text of the
 * desktop panel are the same word for word.
 *
 * A run whose ledger cannot be read gives the board its "没有可用的进度" and
 * the reason of it; the command never guesses a number.
 */
export function statusWorkLoopText(options: WorkLoopStatusOptions): string {
  const runDir = resolve(options.runDir ?? join(process.cwd(), ".maef", "work-loop"));
  const file = join(runDir, "work-loop.db");
  if (!existsSync(file)) {
    return renderProgressUnavailable(
      `工作循环账本读不出来：${runDir} 里没有 work-loop.db。`,
    );
  }
  const store = WorkLoopStore.openReadOnly(file);
  try {
    const run = store.getRun(options.runId);
    if (!run) {
      return renderProgressUnavailable(
        `工作循环账本里没有这个运行：${options.runId}。`,
      );
    }
    // The snapshot of the progress lives in the directory of the state of
    // the runtime. A run that names none keeps it in the project root,
    // which is where it always was.
    const stateRoot = run.stateDir.trim() === "" ? run.projectDir : run.stateDir;
    if (typeof stateRoot !== "string" || stateRoot.trim() === "") {
      return renderProgressUnavailable("这个运行没有项目根目录，它的进度快照无从读起。");
    }
    return renderProgressSnapshotOf(stateRoot);
  } finally {
    store.close();
  }
}

/**
 * The normative asset of the coding team baseline.
 *
 * The asset is the one place where the rules of the three roles are
 * written down. A run that cannot read it may not start: there is no
 * other copy of the rules to fall back to.
 */
function loadBaseline(
  config: WorkLoopConfig,
  policyDir: string | undefined,
): CodingTeamBaseline {
  const dir = policyDir ?? config.policy_dir;
  try {
    return loadCodingTeamBaseline({
      ...(dir ? { policyDir: dir } : {}),
      ...(config.schema_dir ? { schemaDir: config.schema_dir } : {}),
    });
  } catch (error) {
    throw new MaefError(
      "INVALID_INPUT",
      `the normative asset of the coding team baseline is not usable: ${String((error as Error | undefined)?.message ?? error)}`,
      { ...(dir ? { policy_dir: dir } : {}) },
    );
  }
}

/**
 * The identity of the Core that the run belongs to.
 *
 * The configuration may name it. Otherwise the discovery of a running
 * Core of this directory is used, and the run is refused when there is
 * neither.
 */
function coreIdentity(config: WorkLoopConfig, runDir: string): { storeId: string; epoch: string } {
  if (config.core_store_id !== undefined && config.core_epoch !== undefined) {
    return { storeId: config.core_store_id, epoch: config.core_epoch };
  }
  const discovery = readDiscovery(discoveryPaths(runDir));
  if (discovery) {
    return { storeId: discovery.storeId, epoch: discovery.executionEpoch };
  }
  throw new MaefError(
    "CAPABILITY_UNAVAILABLE",
    "the run names no Core and no running Core was found; the configuration has to carry the store and the epoch of the Core",
    { runDir },
  );
}

/** Whether two paths name the same directory. */
function normalizePath(value: string): string {
  const trimmed = value.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? trimmed.toLowerCase() : trimmed;
}
