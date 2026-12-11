/**
 * 批次批准之后自动起下一轮：把「下一张任务」变成一轮已经开跑的真实轮。
 *
 * 缺口 GAP-11-1 的另一半在这里。`batch advance` 已经能把下一张任务推
 * 出来，也能按可数停止条件停，但那一张任务**不会自己开跑**：它没有卡片
 * 绑定、没有轮次身份、没有批准绑定，因此它不是一轮，只是一行读数。
 *
 * 这一层把那一段接上，做的是五件事：
 *
 * 1. **批次批准先说话。** 批准记录必须覆盖这个计划的摘要，批准里的决定
 *    必须是人的决定，而且要有负责人的原话。批准不覆盖、决定不是人的、
 *    没有原话，都在这一层被拒（退出码 3），轮次一个都不起。
 * 2. **停止条件先说话。** 批次停在可数停止条件上时，不起轮次，读数说清
 *    停在哪一条。
 * 3. **任务绑到卡上。** 派生出来的任务带着 `task_ref`，卡要在本项目账本
 *    里、没关闭、载着验收条目。卡不在，这一轮不起。
 * 4. **这一轮要证明什么，从已经写下来的东西里来。** 要验清单先看批次
 *    计划里这张任务写的 `verification_checklist`，没有就看卡上
 *    `verification_plan.expected`；两处都没有，就拒绝，并说清缺什么。
 *    程序不替负责人写要验清单。
 * 5. **批准绑定来自批次批准。** 一次批准批次，代替每张任务各自的批准：
 *    这一轮的批准记录由批次批准转录而来（负责人的原话逐字带过去，
 *    `self_signed` 恒为 false），风险接受来自批次计划里写下的那一份，
 *    程序不代填任何一条风险。
 *
 * 这一层**不**做的事：不代负责人接受风险、不代负责人签字验收、不改授权
 * 档、不替人裁方向。风险接受与要验清单都是负责人的东西：计划里没有，
 * 就停在那里，并把缺什么说清。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  acceptedDependencyExceptionOf,
  acceptedRisksOf,
  advanceBatch,
  checkScopeSubset,
  isInsideScope,
  parsePathRule,
  verificationChecklistOf,
  type BatchPlan,
  type BatchState,
  type BatchTask,
  type BatchTaskState,
} from "@maef/orchestrator";
import {
  CONTINUE_THIS_ROUND,
  readRoundReport,
  readRoundSpec,
  readTaskBinding,
  resolveRoundPaths,
  taskLedgerPath,
} from "../../maef-runner/dist/index.js";
import { readLatestTerminalRow } from "../../maef-runner/dist/round-terminal.js";
import { approvalCoversPlan, readBatchApproval, readBatchPlan, readBatchState } from "./batch-commands.js";
import { approvalRecord } from "./round-materials.js";
import { continuationOfTerminalRow, type RoundContinuation } from "./round-continuation.js";
import { runRoundCommand } from "./round-commands.js";
import { findStandingGrant, installRootOf, projectRefOf, runtimeRootOf } from "./round-identity.js";
import { startRound } from "./round-start.js";

/** What one start of a batch round found. */
export interface BatchStartResult {
  readonly ok: boolean;
  /** The name of the refusal, when the round is refused. */
  readonly problem: string | null;
  /** The words that say what is missing or what happened. */
  readonly reason: string | null;
  readonly batch_id: string | null;
  /** The task of the batch that this round runs. */
  readonly task_ref: string | null;
  readonly run_id: string | null;
  readonly spec_file: string | null;
  readonly approval_file: string | null;
  readonly request_file: string | null;
  readonly plan_file: string | null;
  readonly package_digest: string | null;
  /** The risks the owner accepted in this round. */
  readonly accepted_risks: readonly string[];
  /** The limited dependency risk the owner accepted in this round. */
  readonly accepted_dependency_exception: string | null;
  /** The list of what this round has to prove. */
  readonly verification_checklist: readonly string[];
  /** The reading of the run, when the round was run. */
  readonly run: BatchRunReading | null;
  /** The state of the batch after this round. */
  readonly batch_state: BatchState | null;
  /** The next command, in the words of the owner. */
  readonly next_step: string | null;
}

/** The reading of the run of a round that a batch opened. */
export interface BatchRunReading {
  /** The exit code of the runner: 0 finished, 1 not finished, 3 refused. */
  readonly exit_code: number;
  readonly ok: boolean;
  readonly refused: boolean;
  /** The state of the round: completed / failed / refused / lost. */
  readonly state: string | null;
  /** Whether this round may be continued. */
  readonly resumable: boolean | null;
  readonly reason: string | null;
  readonly code: string | null;
  readonly evidence_file: string | null;
  /** The dispatches this round spent, as the ledger of the round counts them. */
  readonly dispatches_used: number;
  /**
   * What follows this round, read out of the terminal row.
   *
   * The default is to continue the SAME round: the same round number, the
   * same ledger, and the original message is not sent again. A new round
   * is opened only when one of the three situations of the rule holds.
   */
  readonly continuation: RoundContinuation;
}

/** The options of one start of a batch round. */
export interface BatchStartOptions {
  /** The plan of the batch. */
  readonly planFile: string;
  /** The approval of the batch. */
  readonly approvalFile: string;
  /** The project whose ledger the card of the task is in. */
  readonly projectDir: string;
  /** The state of the batch, when there is one. */
  readonly stateFile?: string | undefined;
  /** The data root of the machine. */
  readonly runtimeRoot?: string | undefined;
  /** The name of the project inside the data root. */
  readonly projectRef?: string | undefined;
  /** The installation of MAEF. */
  readonly installRoot?: string | undefined;
  /** The standing grant of the owner. */
  readonly profileFile?: string | undefined;
  /** The directory the contracts live in. */
  readonly schemaDir?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  /** Stop at the approval and do not run the round. */
  readonly prepareOnly?: boolean | undefined;
}

function refused(
  problem: string,
  reason: string,
  extra: Partial<BatchStartResult> = {},
): BatchStartResult {
  return {
    ok: false,
    problem,
    reason,
    batch_id: null,
    task_ref: null,
    run_id: null,
    spec_file: null,
    approval_file: null,
    request_file: null,
    plan_file: null,
    package_digest: null,
    accepted_risks: [],
    accepted_dependency_exception: null,
    verification_checklist: [],
    run: null,
    batch_state: null,
    next_step: null,
    ...extra,
  };
}

/** The decision of the owner inside a batch approval. */
interface BatchDecision {
  readonly actor_type?: string;
  readonly actor_id?: string;
  readonly decided_at?: string;
  readonly reason?: string;
}

/**
 * Start the next round of a batch under the approval of the batch.
 *
 * The function returns a reading in every case: a round that started, a
 * round that was refused, and a batch that is stopped all come back as
 * words that say what happened.
 */
export async function startNextBatchRound(options: BatchStartOptions): Promise<BatchStartResult> {
  // 1. The plan of the batch and the approval of the owner.
  const plan = readBatchPlan(options.planFile, options.schemaDir);
  if (!plan.ok || plan.plan === null) {
    return refused(
      "invalid_plan",
      `批次计划读不出来或读不通：${[...plan.violations, ...plan.problems].join("；") || "原因未知"}`,
    );
  }
  const batch: BatchPlan = plan.plan;
  const approvalReading = readBatchApproval(options.approvalFile, options.schemaDir);
  if (approvalReading.approval === null) {
    return refused("batch_approval_missing", approvalReading.reason ?? "没有批次批准记录");
  }
  const approval = approvalReading.approval;
  const cover = approvalCoversPlan(approval, plan.digest, batch.batch_id);
  if (!cover.covers) {
    return refused("batch_approval_does_not_cover", cover.reason ?? "批次批准不覆盖这个计划");
  }
  const decision = (approval.decision ?? null) as BatchDecision | null;
  if (decision === null || decision === undefined || decision.actor_type !== "human") {
    return refused(
      "batch_approval_not_human",
      "批次批准记录里没有负责人的决定：这一轮不由程序代批",
      { batch_id: batch.batch_id },
    );
  }
  const ownerWords = (decision.reason ?? "").trim();
  if (ownerWords === "") {
    return refused(
      "batch_approval_without_words",
      "批次批准记录里没有负责人的原话：没有原话的批准不能带起一轮",
      { batch_id: batch.batch_id },
    );
  }

  // 2. The state of the batch and the countable stop conditions.
  const stateFile = options.stateFile;
  const state = stateFile === undefined ? null : readBatchState(stateFile);
  const current: BatchState = state ?? {
    batch_id: batch.batch_id,
    updated_at: new Date(0).toISOString(),
    tasks: {},
  };
  const advance = advanceBatch(batch, current);
  if (!advance.ok || advance.next_task === null) {
    return refused(
      advance.stopped ? "batch_stopped" : "batch_finished",
      advance.reason ?? "批次里没有下一张任务了",
      { batch_id: batch.batch_id, batch_state: current },
    );
  }
  const task: BatchTask = advance.next_task;

  // 3. The scope of the task has to stay inside the scope of the approval.
  //    A batch approval covers its tasks as long as they stay inside it.
  for (const field of ["files", "commands", "network"] as const) {
    const outside = checkScopeSubset(field, task.scope[field], approval.scope[field]);
    if (outside.length > 0) {
      return refused(
        "task_scope_outside_approval",
        `任务 ${task.task_ref} 的${field}超出了批次批准的范围：${outside.map((entry) => entry.value).join("、")}`,
        { batch_id: batch.batch_id, task_ref: task.task_ref },
      );
    }
  }

  // 4. The risks the owner accepts, and the dependency exception.
  //    Both are the owner's own words; the program fills in neither.
  const acceptedRisks = acceptedRisksOf(batch, task);
  if (acceptedRisks.length === 0) {
    return refused(
      "accepted_risks_missing",
      "批次计划没有写这一轮接受哪些风险：风险接受是负责人的事，程序不代填。在批次计划里给这张任务写 accepted_risks（或在批次层面写一个默认值），负责人重新批准这个计划，MAEF 就能自己起下一轮。",
      { batch_id: batch.batch_id, task_ref: task.task_ref },
    );
  }
  const acceptedDependencyException = acceptedDependencyExceptionOf(batch, task);

  // 5. The card of the ledger that this round is bound to.
  const installRoot = options.installRoot ?? installRootOf();
  const binding = readTaskBinding(options.projectDir, installRoot, task.task_ref);
  if (!binding.ok) {
    return refused(binding.problem, binding.detail, {
      batch_id: batch.batch_id,
      task_ref: task.task_ref,
    });
  }

  // 6. The list of what this round has to prove.
  const own = verificationChecklistOf(batch, task);
  const checklist = own.length > 0 ? own : cardProofs(options.projectDir, installRoot, task.task_ref);
  if (checklist.length === 0) {
    return refused(
      "verification_checklist_missing",
      "这一轮要证明什么还没有写：批次计划的这张任务没有 verification_checklist，卡上的 verification_plan.expected 也是空的。要自动起跑，得先有一份要验清单。",
      { batch_id: batch.batch_id, task_ref: task.task_ref },
    );
  }

  const requestText = composeRequest({ batch, task, binding: binding.binding, checklist });
  const planText = composePlan({ batch, task, binding: binding.binding, checklist });

  // 7. The grant of the owner, narrowed to the scope of this task.
  //
  //    The batch approval says which files this task may change; the
  //    standing grant says which files the project may change at all. The
  //    round runs under the narrower of the two: the write face of the
  //    roles that do the work is the scope of the task, and a task whose
  //    scope is not inside the standing grant is refused here instead of
  //    running wider than the owner allowed.
  //
  //    The two faces that are **not** narrowed: the write face of the
  //    reviewer (its verification root is where the reviewer hands in its
  //    own report, not a file the task changes) and the commands of the
  //    reviewer (its verification commands are the ones the standing
  //    grant lists). Both are the machinery of the round, and the round
  //    needs them to deliver anything at all.
  const standingGrant = options.profileFile ?? findStandingGrant(options.projectDir);
  if (standingGrant === null || !existsSync(standingGrant)) {
    return refused(
      "standing_grant_missing",
      `常设授权档找不到：${options.projectDir}\\maef\\standing-grants.json`,
      { batch_id: batch.batch_id, task_ref: task.task_ref },
    );
  }
  const runtimeRoot = options.runtimeRoot ?? runtimeRootOf();
  const projectRef = options.projectRef ?? projectRefOf(options.projectDir);
  const narrowedFile = join(
    runtimeRoot,
    "projects",
    projectRef,
    "batches",
    batch.batch_id,
    `${task.task_ref}-grant.json`,
  );
  const narrowed = narrowedGrantForTask({
    profileFile: standingGrant,
    task,
    batchId: batch.batch_id,
    outFile: narrowedFile,
  });
  if (!narrowed.ok) {
    return refused(narrowed.problem, narrowed.detail, {
      batch_id: batch.batch_id,
      task_ref: task.task_ref,
    });
  }

  // 8. The round itself: the request side is asked three times, and the
  //    round that comes out of it is one round (the same name, the same
  //    two ports, the same plan file).
  const common = {
    projectDir: options.projectDir,
    card: task.task_ref,
    budget: task.budget.dispatches,
    acceptedRisks,
    acceptedDependencyException,
    profileFile: narrowedFile,
    ...(options.runtimeRoot === undefined ? {} : { runtimeRoot: options.runtimeRoot }),
    ...(options.installRoot === undefined ? {} : { installRoot: options.installRoot }),
    ...(options.projectRef === undefined ? {} : { projectRef: options.projectRef }),
    ...(options.env === undefined ? {} : { env: options.env }),
  };
  const first = await startRound(common);
  if (first.problem !== "request_missing" || first.request_file === null) {
    return refused(
      first.problem ?? "round_start_refused",
      first.reason ?? "这一轮起不来：请求侧没有写得出请求稿的骨架",
      {
        batch_id: batch.batch_id,
        task_ref: task.task_ref,
        run_id: first.run_id,
        request_file: first.request_file,
      },
    );
  }
  const requestFile = first.request_file;
  writeFileSync(requestFile, requestText, { encoding: "utf8" });

  const second = await startRound({ ...common, requestFile });
  if (second.problem !== "execution_plan_missing" || second.plan_file === null) {
    return refused(
      second.problem ?? "round_start_refused",
      second.reason ?? "这一轮起不来：执行计划没有写得出骨架",
      {
        batch_id: batch.batch_id,
        task_ref: task.task_ref,
        run_id: second.run_id,
        request_file: requestFile,
        plan_file: second.plan_file,
      },
    );
  }
  const planFile = second.plan_file;
  writeFileSync(planFile, planText, { encoding: "utf8" });

  const third = await startRound({ ...common, requestFile, planFile });
  if (!third.ok || third.spec_file === null) {
    return refused(
      third.problem ?? "prepare_refused",
      third.reason ?? "这一轮备料没有成功",
      {
        batch_id: batch.batch_id,
        task_ref: task.task_ref,
        run_id: third.run_id,
        request_file: requestFile,
        plan_file: planFile,
      },
    );
  }
  const specFile = third.spec_file;

  // 8. The approval of this round: the approval of the batch, transcribed.
  //    The words of the owner are the words of the owner; the program adds
  //    nothing and signs nothing.
  const spec = readRoundSpec(specFile);
  const paths = resolveRoundPaths(spec);
  const approvalOut = join(paths.roundRoot, "approval", `${spec.run_id}-approval.json`);
  const record = approvalRecord({
    specFile,
    ownerWords,
    answerSource: "human",
    outFile: approvalOut,
    ownerDecision: `批次 ${batch.batch_id} 的批准（${approval.approval_id}${decision.decided_at ? `，${decision.decided_at}` : ""}）覆盖这一轮：${task.task_ref}`,
    acceptedRisks,
    acceptedDependencyException,
    ...(decision.actor_id === undefined ? {} : { approvedBy: decision.actor_id }),
    ...(approval.expires_at === "" ? {} : { expiresAt: approval.expires_at }),
  });
  if (!record.ok) {
    return refused("approval_refused", record.problem ?? "这一轮的批准记录写不下来", {
      batch_id: batch.batch_id,
      task_ref: task.task_ref,
      run_id: spec.run_id,
      spec_file: specFile,
      request_file: requestFile,
      plan_file: planFile,
    });
  }

  const prepared: BatchStartResult = {
    ok: true,
    problem: null,
    reason: null,
    batch_id: batch.batch_id,
    task_ref: task.task_ref,
    run_id: spec.run_id,
    spec_file: specFile,
    approval_file: approvalOut,
    request_file: requestFile,
    plan_file: planFile,
    package_digest: third.package_digest,
    accepted_risks: acceptedRisks,
    accepted_dependency_exception: acceptedDependencyException,
    verification_checklist: checklist,
    run: null,
    batch_state: current,
    next_step: `maef work-loop run --spec "${specFile}" --approval "${approvalOut}"`,
  };

  // 9. The run of the round, when the host asked for it.
  if (options.prepareOnly === true) {
    return prepared;
  }
  const outcome = await runRoundCommand({
    specFile,
    approvalFile: approvalOut,
    env: options.env ?? {},
  });
  const terminal = readLatestTerminalRow(paths.roundRoot);
  const dispatchesUsed = dispatchesOfRound(specFile);
  // What follows this round, read out of the terminal row of the round.
  // The default is to continue THIS round: the same round number, the same
  // ledger, and the original message is not sent again.
  const continuation = continuationOfTerminalRow(terminal);
  const run: BatchRunReading = {
    exit_code: outcome.exitCode,
    ok: outcome.answer.ok,
    refused: outcome.answer.refused,
    state: terminal?.state ?? null,
    resumable: terminal?.resumable ?? null,
    reason: outcome.answer.reason,
    code: outcome.answer.code,
    evidence_file: outcome.answer.evidence_file,
    dispatches_used: dispatchesUsed,
    continuation,
  };

  // 10. The state of the batch after this round.
  const after = stateAfterRound(current, task, run, dispatchesUsed);
  if (stateFile !== undefined) {
    writeFileSync(stateFile, `${JSON.stringify(after, null, 2)}\n`, { encoding: "utf8" });
  }
  return {
    ...prepared,
    ok: run.ok,
    reason: run.ok ? null : (run.reason ?? "这一轮没有跑完"),
    run,
    batch_state: after,
    // The next step follows the rule of the round that comes next: the
    // default is to continue THIS round — the same round number, the same
    // ledger, the original message is not sent again. A round whose
    // terminal state really cannot be continued is the one case in which
    // the next round is a new one, and it needs a decision of a human.
    next_step: run.ok
      ? null
      : continuation.action === CONTINUE_THIS_ROUND
        ? `maef work-loop resume --spec "${specFile}" --approval "${approvalOut}" --note "<负责人的原话>"`
        : null,
  };
}

/**
 * The state of the batch after one round.
 *
 * A round that finished and that needs no acceptance of a human closes
 * its task. A round that finished but whose task needs an acceptance of a
 * human pauses the batch there: the next task waits for that acceptance.
 * A round that did not finish pauses the batch as well, and the reading
 * says what it was.
 */
function stateAfterRound(
  current: BatchState,
  task: BatchTask,
  run: BatchRunReading,
  dispatchesUsed: number,
): BatchState {
  const before = current.tasks[task.task_ref];
  const status: BatchTaskState["status"] = run.ok
    ? task.needs_human_acceptance
      ? "paused"
      : "done"
    : run.refused
      ? "blocked"
      : "paused";
  const taskState: BatchTaskState = {
    status,
    rework_count: before?.rework_count ?? 0,
    dispatches_used: (before?.dispatches_used ?? 0) + dispatchesUsed,
    unknown_effects: [...(before?.unknown_effects ?? [])],
    out_of_scope_actions: before?.out_of_scope_actions ?? 0,
    human_accepted: before?.human_accepted ?? false,
  };
  return {
    batch_id: current.batch_id,
    updated_at: new Date().toISOString(),
    tasks: { ...current.tasks, [task.task_ref]: taskState },
  };
}

/** The dispatches a round spent, as the ledger of the round counts them. */
function dispatchesOfRound(specFile: string): number {
  try {
    // The report is read out of the ledger of the round; a round whose
    // ledger cannot be read spent nothing that this layer can prove.
    return readRoundReport({ specFile }).dispatches.total;
  } catch {
    return 0;
  }
}

/**
 * The grant of the owner, narrowed to the scope of one task of a batch.
 *
 * The result is a profile of its own, written next to the batch, so that
 * the round that runs under it has a frozen grant that says what it may
 * touch. The narrowing only takes away: a task whose scope is not inside
 * the standing grant is refused, never widened.
 */
export function narrowedGrantForTask(options: {
  readonly profileFile: string;
  readonly task: BatchTask;
  readonly batchId: string;
  readonly outFile: string;
}):
  | { readonly ok: true; readonly file: string; readonly narrowed: readonly string[] }
  | { readonly ok: false; readonly problem: string; readonly detail: string } {
  let profile: Record<string, unknown>;
  try {
    profile = JSON.parse(readFileSync(options.profileFile, "utf8")) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      problem: "standing_grant_unreadable",
      detail: `常设授权档读不出来：${options.profileFile}`,
    };
  }
  const roles = profile["roles"];
  if (roles === null || typeof roles !== "object" || Array.isArray(roles)) {
    return { ok: false, problem: "standing_grant_unreadable", detail: "常设授权档里没有角色" };
  }
  const granted = roles as Record<string, unknown>;
  const scope = options.task.scope;
  const narrowedRoles: Record<string, unknown> = {};
  const coveredFiles = new Set<string>();
  const coveredCommands = new Set<string>();
  const coveredHosts = new Set<string>();
  const narrowed: string[] = [];
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    const grant = granted[role];
    if (grant === null || typeof grant !== "object" || Array.isArray(grant)) {
      return {
        ok: false,
        problem: "standing_grant_unreadable",
        detail: `常设授权档里没有角色 ${role}`,
      };
    }
    const face = grant as Record<string, unknown>;
    const write = stringListOf(face["write"]);
    const commands = stringListOf(face["commands"]);
    const network = stringListOf(face["network"]);
    // The reviewer keeps its own face: its verification root is where it
    // hands in its report, and its verification commands are the ones the
    // standing grant lists for it.
    const isReviewer = role === "guardian";
    const newWrite = isReviewer
      ? write
      : scope.files.filter((entry) => write.some((rule) => ruleCovers(rule, entry)));
    const newCommands = isReviewer
      ? commands
      : scope.commands.filter((entry) => commands.some((rule) => isInsideScope("commands", entry, rule)));
    const newNetwork = scope.network.filter((entry) =>
      network.some((rule) => isInsideScope("network", entry, rule)),
    );
    for (const entry of newWrite) coveredFiles.add(entry);
    for (const entry of newCommands) coveredCommands.add(entry);
    for (const entry of newNetwork) coveredHosts.add(entry);
    narrowed.push(
      `${role}：写面 ${newWrite.join("、") || "无"}；命令 ${newCommands.join("、") || "无"}；网络 ${newNetwork.join("、") || "无"}`,
    );
    narrowedRoles[role] = { ...face, write: newWrite, commands: newCommands, network: newNetwork };
  }
  const missingFiles = scope.files.filter((entry) => !coveredFiles.has(entry));
  if (missingFiles.length > 0) {
    return {
      ok: false,
      problem: "task_scope_outside_grant",
      detail: `批次任务的写面 ${missingFiles.join("、")} 不在常设授权档任何角色的写面里：这一轮不能改常设授权档之外的地方`,
    };
  }
  const missingCommands = scope.commands.filter((entry) => !coveredCommands.has(entry));
  if (missingCommands.length > 0) {
    return {
      ok: false,
      problem: "task_scope_outside_grant",
      detail: `批次任务的命令面 ${missingCommands.join("、")} 不在常设授权档的命令面里`,
    };
  }
  const missingHosts = scope.network.filter((entry) => !coveredHosts.has(entry));
  if (missingHosts.length > 0) {
    return {
      ok: false,
      problem: "task_scope_outside_grant",
      detail: `批次任务的网络面 ${missingHosts.join("、")} 不在常设授权档的网络面里`,
    };
  }
  const narrowedProfile = {
    ...profile,
    profile_id: `${String(profile["profile_id"] ?? "grant")}+batch:${options.batchId}`,
    roles: narrowedRoles,
  };
  try {
    mkdirSync(dirname(options.outFile), { recursive: true });
    writeFileSync(options.outFile, `${JSON.stringify(narrowedProfile, null, 2)}\n`, { encoding: "utf8" });
  } catch {
    return {
      ok: false,
      problem: "narrowed_grant_unwritable",
      detail: `收窄后的常设授权档写不下来：${options.outFile}`,
    };
  }
  return { ok: true, file: options.outFile, narrowed };
}

/** The list of strings one field of a grant holds. */
function stringListOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
}

/**
 * Whether one granted path rule covers one path rule entirely.
 *
 * A rule that is broader than the grant is not covered by it, and a rule
 * that is narrower is. The comparison is on the trees the rules name: the
 * subtree of a rule inside the subtree of another rule is inside it, and
 * the children of a directory are inside the subtree of that directory.
 */
export function ruleCovers(granted: string, wanted: string): boolean {
  const outer = parsePathRule(granted);
  const inner = parsePathRule(wanted);
  if (outer === null || inner === null) return false;
  if (outer.kind === "subtree") return startsWith(inner.base, outer.base);
  if (outer.kind === "children") {
    if (inner.kind === "exact") {
      return inner.base.length === outer.base.length + 1 && startsWith(inner.base, outer.base);
    }
    if (inner.kind === "children") {
      return inner.base.length === outer.base.length && startsWith(inner.base, outer.base);
    }
    return false;
  }
  return inner.kind === "exact" && inner.base.length === outer.base.length && startsWith(inner.base, outer.base);
}

/** Whether one list of path components starts with another. */
function startsWith(components: readonly string[], prefix: readonly string[]): boolean {
  if (components.length < prefix.length) return false;
  return prefix.every((entry, index) => components[index] === entry);
}

/**
 * The list of what a card says the round has to prove.
 *
 * The card of the ledger carries the expected readings of the round under
 * `verification_plan.expected`. The list is read out of the ledger of the
 * project of the round; a card that holds none has no list.
 */
export function cardProofs(projectDir: string, installRoot: string, taskRef: string): string[] {
  const ledgerFile = taskLedgerPath(projectDir, installRoot);
  if (!existsSync(ledgerFile)) return [];
  let ledger: Record<string, unknown>;
  try {
    ledger = JSON.parse(readFileSync(ledgerFile, "utf8")) as Record<string, unknown>;
  } catch {
    return [];
  }
  const tasks = Array.isArray(ledger["tasks"]) ? (ledger["tasks"] as unknown[]) : [];
  for (const entry of tasks) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
    const card = entry as Record<string, unknown>;
    if (String(card["id"] ?? "") !== taskRef) continue;
    const plan = card["verification_plan"];
    if (plan === null || typeof plan !== "object" || Array.isArray(plan)) return [];
    const expected = (plan as Record<string, unknown>)["expected"];
    if (!Array.isArray(expected)) return [];
    return expected
      .filter((item): item is string => typeof item === "string" && item.trim() !== "")
      .map((item) => item.trim());
  }
  return [];
}

/** The request of the round of a task of a batch. */
function composeRequest(options: {
  readonly batch: BatchPlan;
  readonly task: BatchTask;
  readonly binding: { readonly id: string; readonly title: string; readonly acceptance: readonly string[] };
  readonly checklist: readonly string[];
}): string {
  const { batch, task, binding, checklist } = options;
  const others = batch.tasks
    .filter((entry) => entry.task_ref !== task.task_ref)
    .map((entry) => entry.task_ref);
  const lines: string[] = [];
  lines.push(`# ${task.task_ref} ${task.title}`);
  lines.push("");
  lines.push("## 原始需求");
  lines.push("");
  lines.push(task.objective);
  lines.push("");
  lines.push("## 本轮边界");
  lines.push("");
  lines.push(`- 写面：${task.scope.files.join("、") || "无"}`);
  lines.push(`- 命令：${task.scope.commands.join("、") || "无"}`);
  lines.push(`- 网络：${task.scope.network.join("、") || "无"}`);
  lines.push(`- 预算：${task.budget.dispatches} 次派发／${task.budget.wall_clock_ms} 毫秒`);
  lines.push(`- 本轮任务卡：${binding.id}（${binding.title}）；本轮验收条目：${binding.acceptance.join("、")}`);
  lines.push(`- 批次：${batch.batch_id}（${batch.goal}）`);
  lines.push("");
  lines.push("## 要验清单");
  lines.push("");
  for (const item of checklist) lines.push(`- ${item}`);
  lines.push("");
  lines.push("## 本轮不做什么");
  lines.push("");
  lines.push(`- 批次里别的任务不在本轮范围：${others.join("、") || "没有"}`);
  lines.push(`- 本轮不碰批次写面（${batch.scope.files.join("、") || "无"}）以外的文件`);
  lines.push("- 本轮不替负责人接受风险，也不替负责人签字验收");
  return `${lines.join("\n")}\n`;
}

/** The execution plan of the round of a task of a batch. */
function composePlan(options: {
  readonly batch: BatchPlan;
  readonly task: BatchTask;
  readonly binding: { readonly id: string; readonly title: string; readonly acceptance: readonly string[] };
  readonly checklist: readonly string[];
}): string {
  const { batch, task, binding, checklist } = options;
  const lines: string[] = [];
  lines.push(`# 执行计划（批次 ${batch.batch_id} 的任务 ${task.task_ref}）`);
  lines.push("");
  lines.push("## 这一轮做什么");
  lines.push("");
  lines.push(`- 按批次任务 ${task.task_ref} 的目标推进：${task.objective}`);
  lines.push(`- 落在写面之内：${task.scope.files.join("、") || "无"}`);
  lines.push(`- 落在命令面之内：${task.scope.commands.join("、") || "无"}`);
  lines.push(`- 落在预算之内：${task.budget.dispatches} 次派发／${task.budget.wall_clock_ms} 毫秒`);
  lines.push("");
  lines.push("## 怎么验");
  lines.push("");
  for (const item of checklist) lines.push(`- ${item}`);
  lines.push("");
  lines.push("## 交出什么");
  lines.push("");
  lines.push(`- 交付物与读数写在本轮写面之内；验收条目 ${binding.acceptance.join("、")} 逐条给判词`);
  lines.push("- 取不到的读数写明卡在哪一步，不把未取证写成通过");
  lines.push("- 人工验收由负责人给，程序不代签");
  return `${lines.join("\n")}\n`;
}

/** The reading of a start of a batch round, as text, for the owner. */
export function renderBatchStart(reading: BatchStartResult): string {
  const lines: string[] = [];
  if (!reading.ok && reading.problem !== null && reading.run === null) {
    lines.push(`这一轮没有起起来：${reading.reason ?? "原因未知"}`);
    lines.push(`（拒因：${reading.problem}）`);
    return `${lines.join("\n")}\n`;
  }
  lines.push(`批次 ${reading.batch_id ?? "未知"} 的任务 ${reading.task_ref ?? "未知"} 已经开跑`);
  lines.push(`轮次：${reading.run_id ?? "未知"}`);
  lines.push(`冻结件：${reading.spec_file ?? "未知"}`);
  lines.push(`批准记录：${reading.approval_file ?? "未知"}`);
  lines.push(`备料摘要：${reading.package_digest ?? "未知"}`);
  lines.push(`本轮接受的风险：${reading.accepted_risks.join("、") || "无"}`);
  lines.push(`本轮接受的依赖例外：${reading.accepted_dependency_exception ?? "无"}`);
  if (reading.run !== null) {
    lines.push(
      `这一轮：${reading.run.ok ? "跑完了" : "没有跑完"}（终态 ${reading.run.state ?? "未知"}，还能不能续：${reading.run.resumable === null ? "未知" : reading.run.resumable ? "能" : "不能"}）`,
    );
    lines.push(`派发 ${reading.run.dispatches_used} 次；退出码 ${reading.run.exit_code}`);
    if (reading.run.reason !== null) lines.push(`读数：${reading.run.reason}`);
    // What follows this round: the default is to continue THIS round.
    lines.push(`接下来：${reading.run.continuation.wording}`);
  } else if (reading.next_step !== null) {
    lines.push(`下一步：${reading.next_step}`);
  }
  return `${lines.join("\n")}\n`;
}
