/**
 * The start of a round: one command, and only the words that are the
 * owner's own words.
 *
 * A round used to need a dozen things typed in before it could even be
 * prepared: the name of the round, two ports, the installation of the
 * runtime, the data root of the machine, the model route, the card, the
 * grant, the request and the execution plan. Nine of those ten are
 * mechanical, and the program knows every one of them. The two that are
 * not — the request of the round and the execution plan — need the words
 * of the owner, and the program writes the **skeleton** of them and
 * refuses to go on until they are filled in.
 *
 * What this module does **not** do: it does not write the acceptance of
 * the owner, it does not accept a risk on the owner's behalf, and it does
 * not approve the frozen digest. The round stops before the approval,
 * and it says what the owner has to do next.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  carriesContent as carriesContentOf,
  packageDigest,
  prepareRound,
  readRoundSpec,
  readVerificationChecklist,
} from "../../maef-runner/dist/index.js";
import { readTaskBinding } from "../../maef-runner/dist/task-binding.js";
import { packageRound } from "./round-materials.js";
import { readKnowledgePreFlight } from "./knowledge-preflight.js";
import {
  deriveRoundIdentity,
  findStandingGrant,
  installRootOf,
  projectRefOf,
  runIdOfRequestContent,
  runIdOfRequestFile,
  runtimeRootOf,
  type RoundIdentity,
} from "./round-identity.js";

/** What the start of a round found. */
export interface RoundStartResult {
  readonly ok: boolean;
  /** The name of the refusal, when the round is refused. */
  readonly problem: string | null;
  /** The words that say what the owner has to do next. */
  readonly reason: string | null;
  readonly run_id: string | null;
  readonly spec_file: string | null;
  readonly plan_file: string | null;
  readonly request_file: string | null;
  readonly package_digest: string | null;
  readonly identity: RoundIdentity | null;
  /** The files that the owner still has to fill in. */
  readonly to_fill: readonly string[];
  /** The next command, in the words of the owner. */
  readonly next_step: string | null;
}

/** The options of the start of a round. */
export interface RoundStartOptions {
  readonly projectDir: string;
  readonly card: string;
  readonly requestFile?: string | undefined;
  readonly planFile?: string | undefined;
  readonly profileFile?: string | undefined;
  readonly runtimeRoot?: string | undefined;
  readonly installRoot?: string | undefined;
  readonly projectRef?: string | undefined;
  readonly providerId?: string | undefined;
  readonly modelId?: string | undefined;
  readonly budget?: number | undefined;
  readonly acceptedRisks?: readonly string[] | undefined;
  readonly acceptedDependencyException?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

function refused(problem: string, reason: string): RoundStartResult {
  return {
    ok: false,
    problem,
    reason,
    run_id: null,
    spec_file: null,
    plan_file: null,
    request_file: null,
    package_digest: null,
    identity: null,
    to_fill: [],
    next_step: null,
  };
}

/**
 * The skeleton of the request of a round.
 *
 * The request of a round is the **requirement of the owner** and the
 * boundary of the round. It is not the understanding of the round: what the
 * round has to prove is written down by the team, inside the round, in the
 * plan of its first decision.
 *
 * The skeleton carries placeholders, and a placeholder is not content: a
 * request that carries only this skeleton is refused by the preparation,
 * exactly like a request that carries nothing at all. The skeleton is a form
 * to fill in, never a way around the refusal.
 */
export function requestSkeleton(options: {
  readonly cardId: string;
  readonly cardTitle: string;
  readonly acceptance: readonly string[];
}): string {
  const lines: string[] = [];
  lines.push(`# ${options.cardId} ${options.cardTitle}`);
  lines.push("");
  lines.push("## 原始需求");
  lines.push("");
  lines.push("- 待填：负责人这一轮要什么（业务口径：一句话说清「这一轮做成什么样才算成了」）");
  lines.push("");
  lines.push("## 已知事实与索引");
  lines.push("");
  lines.push("- 待填：这一轮用得上的已核实事实与文件索引（按需读取，不粘贴整份历史）");
  lines.push("");
  lines.push("## 本轮不做什么");
  lines.push("");
  lines.push("- 待填：这一轮明确不碰的东西");
  lines.push("");
  lines.push("## 要验清单");
  lines.push("");
  lines.push("- 待填：这一轮要证明什么，一条一行，每一条写明取到读数之后落到哪里");
  lines.push("");
  if (options.acceptance.length > 0) {
    lines.push(`## 这张卡的验收条目（${options.acceptance.join("、")}）`);
    lines.push("");
    lines.push("- 待填：这一轮交付的是哪几条，其余的留给哪一轮");
    lines.push("");
  }
  return `${lines.join("\n")}`;
}

/**
 * The skeleton of the execution plan of a round.
 *
 * The same rule as the request: the placeholders are not content, and a
 * plan that carries only them is refused by the check of the plan. The
 * skeleton is a form to fill in, never a way around the refusal.
 */
export function planSkeleton(options: { readonly runId: string }): string {
  const lines: string[] = [];
  lines.push(`# 执行计划（${options.runId}）`);
  lines.push("");
  lines.push("## 这一轮做什么");
  lines.push("");
  lines.push("- 待填：编排者要做的事，按顺序写，一步一条");
  lines.push("");
  lines.push("## 怎么验");
  lines.push("");
  lines.push("- 待填：哪一条用哪条命令验，命令要落在本轮的命令面之内");
  lines.push("");
  lines.push("## 交出什么");
  lines.push("");
  lines.push("- 待填：产物是什么，写在哪里，谁来复核");
  lines.push("");
  return `${lines.join("\n")}`;
}

/** Whether a file carries content of its own, or only placeholders. */
export function carriesContent(text: string): boolean {
  return carriesContentOf(text);
}

/** Write a file once: a file that is there is never overwritten. */
function writeOnce(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) return;
  writeFileSync(file, content, { encoding: "utf8", flag: "wx" });
}

/**
 * What is already there of a round.
 *
 * A round is prepared in two steps, and the second step finds the first
 * one: the request is written, then the plan is written, then the plan is
 * frozen. The second step must find the **same** round — the same name,
 * the same two ports, the same plan file — and not a new one. A program
 * that counts the rounds of the data root again gives the round a new
 * name, and the plan the owner filled in belongs to a round that nobody
 * reads.
 */
interface ExistingRound {
  /** The draft spec of the round, when the materials were written. */
  readonly draftSpecFile: string | null;
  /** The frozen spec of the round, when the round was prepared. */
  readonly frozenSpecFile: string | null;
  /** The execution plan of the round. */
  readonly planFile: string | null;
  readonly instancePort: number | null;
  readonly corePort: number | null;
}

/** What is already there of the round of that name. */
function existingRoundOf(options: {
  readonly runtimeRoot: string;
  readonly projectRef: string;
  readonly runId: string;
}): ExistingRound {
  const trial = join(options.runtimeRoot, "projects", options.projectRef, "runs", options.runId);
  const draftSpecFile = join(trial, "materials", "spec", "round-spec.json");
  const frozenSpecFile = join(trial, "materials", "managed", "round-spec.json");
  const planFile = join(trial, "materials", "plan", `${options.runId}-execution-plan.md`);
  let instancePort: number | null = null;
  let corePort: number | null = null;
  try {
    const spec = JSON.parse(readFileSync(draftSpecFile, "utf8")) as Record<string, unknown>;
    const instance = spec["instance_port"];
    const core = spec["core_port"];
    if (typeof instance === "number") instancePort = instance;
    if (typeof core === "number") corePort = core;
  } catch {
    // The round is not there yet: the materials are written by this call.
  }
  return {
    draftSpecFile: existsSync(draftSpecFile) ? draftSpecFile : null,
    frozenSpecFile: existsSync(frozenSpecFile) ? frozenSpecFile : null,
    planFile: existsSync(planFile) ? planFile : null,
    instancePort,
    corePort,
  };
}

/**
 * Start a round: derive what is mechanical, prepare what is not, and stop
 * where the owner has to take over.
 */
export async function startRound(options: RoundStartOptions): Promise<RoundStartResult> {
  const projectDir = options.projectDir;
  if (!existsSync(projectDir)) {
    return refused("project_dir_missing", `the directory of the business is not there: ${projectDir}`);
  }
  const card = options.card.trim();
  if (card === "") {
    return refused("task_ref_missing", "name the card of the ledger that this round is bound to");
  }

  // The card of the round is read before anything is written: a round
  // that names a card that is not in the ledger of this project may not
  // be prepared.
  const installRoot = options.installRoot ?? installRootOf();
  const binding = readTaskBinding(projectDir, installRoot, card);
  if (!binding.ok) {
    return refused(binding.problem, binding.detail);
  }

  // The model route: the choice of the owner for this project, if there
  // is one. A project that holds no such choice is refused here, and the
  // refusal says what the owner has to give.
  //
  // The name of the round and its two ports are known **before** the
  // identity is derived: a request file that is handed back to the
  // program names the round it belongs to, and the round that is already
  // there keeps its two ports.
  const projectRef = options.projectRef ?? projectRefOf(projectDir);
  const runtimeRoot = options.runtimeRoot ?? runtimeRootOf();
  const requestFile = options.requestFile ?? null;

  // The request of the round is read before the identity is derived: a
  // request that comes back unchanged is the request of the round whose
  // copy it is, and that is what keeps the name, the two ports and the
  // plan of one round together across the steps of that round.
  let requestText: string | null = null;
  if (requestFile !== null) {
    try {
      requestText = readFileSync(requestFile, "utf8");
    } catch {
      return refused("request_unreadable", `the request of the round cannot be read: ${requestFile}`);
    }
  }
  const namedRunId =
    requestFile === null
      ? null
      : runIdOfRequestFile({ requestFile, projectRef, runtimeRoot }) ??
        runIdOfRequestContent({ runtimeRoot, projectRef, requestText: requestText ?? "" });
  const existingRound =
    namedRunId === null
      ? null
      : existingRoundOf({ runtimeRoot, projectRef, runId: namedRunId });
  const portsOfTheRound =
    existingRound !== null && existingRound.instancePort !== null && existingRound.corePort !== null
      ? { instancePort: existingRound.instancePort, corePort: existingRound.corePort }
      : undefined;
  let identity: RoundIdentity;
  try {
    identity = await deriveRoundIdentity({
      projectDir,
      ...(options.projectRef === undefined ? {} : { projectRef: options.projectRef }),
      ...(options.runtimeRoot === undefined ? {} : { runtimeRoot: options.runtimeRoot }),
      installRoot,
      ...(options.providerId === undefined ? {} : { providerId: options.providerId }),
      ...(options.modelId === undefined ? {} : { modelId: options.modelId }),
      ...(options.env === undefined ? {} : { env: options.env }),
      ...(namedRunId === null ? {} : { runId: namedRunId }),
      ...(portsOfTheRound === undefined ? {} : { ports: portsOfTheRound }),
    });
  } catch (error) {
    return refused("native_binary_missing", error instanceof Error ? error.message : String(error));
  }
  if (identity.providerId === "" || identity.modelId === "") {
    return refused(
      "model_selection_required",
      "the project holds no model choice that the owner allowed to be used again: give the model of the three roles, or let the owner allow the choice of the project to be used again",
    );
  }

  const profileFile = options.profileFile ?? findStandingGrant(projectDir);
  if (profileFile === null || !existsSync(profileFile)) {
    return refused(
      "standing_grant_missing",
      `the standing grant of the owner cannot be found: name it with --profile (the places that are looked at: ${projectDir}\\maef\\standing-grants.json)`,
    );
  }

  // The knowledge of the project is checked before the round begins.
  //
  // A fact whose source file changed under the same version is not the
  // fact that was approved. The host checks that too, and it checks it
  // in the middle of the round — where the round has already spent its
  // budget and its sessions. The question is asked here instead, so that
  // the answer is a refusal of the start and not a dead round.
  //
  // A project that holds no manifest of facts is **not** refused: the
  // manifest is the declaration of the facts, and a project that
  // declares none is a project that runs without them. Only a manifest
  // that is there and that does not hold what it declares stops the
  // round.
  const knowledge = readKnowledgePreFlight(projectDir);
  if (knowledge.manifest_present && !knowledge.ok) {
    return refused(
      "knowledge_source_mismatch",
      `the knowledge of the project does not hold what the manifest of the facts declares: ${knowledge.problems.map((entry) => entry.detail).join("; ")}`,
    );
  }

  // The place of the round, derived before anything is written.
  const projectRoot = join(identity.runtimeRoot, "projects", identity.projectRef);
  const requestSkeletonFile = join(projectRoot, "requests", `${identity.runId}-request.md`);

  // The request of the round: the words of the owner. When it is not
  // given, the skeleton is written and the round stops there — before any
  // material of the round is written, so that a missing request does not
  // use up the name of a round.
  if (requestFile === null) {
    writeOnce(
      requestSkeletonFile,
      requestSkeleton({
        cardId: binding.binding.id,
        cardTitle: binding.binding.title,
        acceptance: binding.binding.acceptance,
      }),
    );
    return {
      ok: false,
      problem: "request_missing",
      reason: "the request of the round has to be written: the skeleton is at the path below, and the round goes on when the list of what it has to prove is filled in",
      run_id: identity.runId,
      spec_file: null,
      plan_file: null,
      request_file: requestSkeletonFile,
      package_digest: null,
      identity,
      to_fill: [requestSkeletonFile],
      next_step: `maef work-loop round-start --project "${projectDir}" --card "${card}" --request "${requestSkeletonFile}"`,
    };
  }
  const requestTextRead = requestText ?? "";
  // A round without a list of what it has to prove is a round whose success
  // nobody can judge. The list lives in the request of the round, and it is
  // the scope of the owner: a placeholder that was not filled in is not an
  // item of it, so the skeleton of the request cannot open a round either.
  if (readVerificationChecklist(requestTextRead).length === 0) {
    writeOnce(
      requestSkeletonFile,
      requestSkeleton({
        cardId: binding.binding.id,
        cardTitle: binding.binding.title,
        acceptance: binding.binding.acceptance,
      }),
    );
    return {
      ok: false,
      problem: "verification_checklist_missing",
      reason:
        "the request of the round names no verification checklist: write what this round has to prove under a heading that carries 要验清单, one bullet per line or one row of a table; a placeholder that was not filled in does not count",
      run_id: identity.runId,
      spec_file: null,
      plan_file: null,
      request_file: requestSkeletonFile,
      package_digest: null,
      identity,
      to_fill: [requestSkeletonFile],
      next_step: `maef work-loop round-start --project "${projectDir}" --card "${card}" --request "${requestSkeletonFile}"`,
    };
  }

  // The materials of the round. A round that is already there keeps its
  // materials: the second step of a round in two steps finds the first
  // one and does not write a second package of the same round.
  let draftSpec: string;
  let planFile: string;
  if (existingRound !== null && existingRound.draftSpecFile !== null) {
    draftSpec = existingRound.draftSpecFile;
    planFile =
      existingRound.planFile ??
      join(identity.runtimeRoot, "projects", identity.projectRef, "runs", identity.runId, "materials", "plan", `${identity.runId}-execution-plan.md`);
  } else {
    const packaged = packageRound({
      profileFile,
      runId: identity.runId,
      projectDir,
      installRoot: identity.installRoot,
      runtimeRoot: identity.runtimeRoot,
      projectRef: identity.projectRef,
      instancePort: identity.instancePort,
      corePort: identity.corePort,
      providerId: identity.providerId,
      modelId: identity.modelId,
      nativeBinaryPath: identity.nativeBinaryPath,
      instructionFilePath: join(projectDir, "AGENTS.md"),
      budget: options.budget ?? 16,
      taskRef: card,
      ...(options.acceptedRisks === undefined ? {} : { acceptedRisks: options.acceptedRisks }),
      ...(options.acceptedDependencyException === undefined
        ? {}
        : { acceptedDependencyException: options.acceptedDependencyException }),
    });
    if (!packaged.ok || packaged.specFile === null || packaged.planFile === null) {
      return refused(
        "package_refused",
        packaged.problem ?? "the materials of the round cannot be written",
      );
    }
    draftSpec = packaged.specFile;
    planFile = packaged.planFile;
  }

  // The copy of the request in the requests directory of the data root.
  //
  // A request that the owner wrote somewhere else does not carry the name
  // of its round in its file name. The copy does: the file is named after
  // the round, and a request that comes back unchanged is matched to that
  // round by its content. Without the copy, the second step of a round
  // would take a new name, and the plan that the owner filled in would
  // belong to a round that nobody reads.
  writeOnce(
    join(projectRoot, "requests", `${identity.runId}-request.md`),
    requestTextRead,
  );

  // The execution plan of the round: the words of the owner as well.
  if (options.planFile !== undefined) {
    let planText: string;
    try {
      planText = readFileSync(options.planFile, "utf8");
    } catch {
      return refused("plan_unreadable", `the execution plan cannot be read: ${options.planFile}`);
    }
    const existing = existingPlanText(planFile);
    if (existing === null || !carriesContent(existing)) {
      writeFileSync(planFile, planText, { encoding: "utf8" });
    }
  }
  let planText = existingPlanText(planFile);
  if (planText === null) {
    // Nobody wrote an execution plan yet: the **skeleton** of one is
    // written here, and the round stops at it. The plan of a round is one
    // of the materials that the digest covers, and a plan that carries no
    // content of its own is refused — a form that nobody filled in is not
    // a plan, and the skeleton is never a way around the refusal.
    writeFileSync(planFile, planSkeleton({ runId: identity.runId }), { encoding: "utf8" });
    planText = existingPlanText(planFile) ?? "";
  }
  if (!carriesContent(planText)) {
    return {
      ok: false,
      problem: "execution_plan_missing",
      reason: "the execution plan of the round carries no content of its own: write what the round does, how it is checked and what it hands over; a plan that carries only placeholders is not content",
      run_id: identity.runId,
      spec_file: draftSpec,
      plan_file: planFile,
      request_file: requestFile,
      package_digest: null,
      identity,
      to_fill: [planFile],
      next_step: `write the execution plan at "${planFile}" (or pass --plan <file>), then: maef work-loop round-start --project "${projectDir}" --card "${card}" --request "${requestFile}"`,
    };
  }

  // The preparation: the materials are frozen and the digest is the one
  // that the owner approves.
  //
  // A round that is already frozen is **not** frozen again: the freezing
  // is a one-way step, and a second freezing would either overwrite the
  // materials of the round or refuse. The frozen spec that is already
  // there is read back, and the digest is the one that covers it.
  if (existingRound !== null && existingRound.frozenSpecFile !== null) {
    const frozen = existingRound.frozenSpecFile;
    let digest: string | null = null;
    try {
      digest = packageDigest(readRoundSpec(frozen), frozen);
    } catch {
      digest = null;
    }
    return {
      ok: true,
      problem: null,
      reason: null,
      run_id: identity.runId,
      spec_file: frozen,
      plan_file: planFile,
      request_file: requestFile,
      package_digest: digest,
      identity,
      to_fill: [],
      next_step: `maef work-loop approval --spec "${frozen}" --owner-words <file> --answer-source <text> --out <file>`,
    };
  }
  // The model route of the round is given to the freezing step: a route
  // that the owner gave on the command line is used **for this round
  // only** and nothing is written to the preferences of the machine; a
  // route that the project already holds is read by the freezing step
  // itself, and it is written down as a reused choice.
  const ownerChoice = identity.modelReused
    ? undefined
    : {
        providerId: identity.providerId,
        modelId: identity.modelId,
        source: "the model route that the owner gave on the command line (--provider / --model)",
        reuse: "once" as const,
      };
  const prepared = prepareRound({
    specFile: draftSpec,
    requestFile,
    ...(ownerChoice === undefined ? {} : { ownerChoice }),
  });
  if (!prepared.ok || prepared.spec_file === null) {
    return {
      ok: false,
      problem: prepared.problem ?? "prepare_refused",
      reason: prepared.reason ?? prepared.question ?? "the round cannot be prepared",
      run_id: identity.runId,
      spec_file: draftSpec,
      plan_file: planFile,
      request_file: requestFile,
      package_digest: null,
      identity,
      to_fill: [],
      next_step: null,
    };
  }
  return {
    ok: true,
    problem: null,
    reason: null,
    run_id: identity.runId,
    spec_file: prepared.spec_file,
    plan_file: planFile,
    request_file: requestFile,
    package_digest: prepared.package_digest,
    identity,
    to_fill: [],
    next_step: `maef work-loop approval --spec "${prepared.spec_file}" --owner-words <file> --answer-source <text> --out <file>`,
  };
}

/** The text of the execution plan of the round, when it is there. */
function existingPlanText(planFile: string): string | null {
  try {
    return readFileSync(planFile, "utf8");
  } catch {
    return null;
  }
}
