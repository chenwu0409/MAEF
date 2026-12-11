/**
 * 一轮 MAEF 的三个命令：plan、run、resume。
 *
 * 这一层只做接线：它把命令行的参数交给运行器，把运行器的答案变成
 * 负责人能读的东西，并且把运行器的退出码原样带走。
 *
 * 退出码不是这里发明的：0 是成功，1 是没有完成，3 是拒绝，2 是命令行
 * 本身用错了。拒绝的语义属于运行器，这一层不改写它——`resume` 没有
 * 原话就是被拒绝（退出码 3），这一层不把它变成用法错误。
 *
 * 运行器是用**相对路径**引的构建产物：
 *
 * ```ts
 * import { planRound, runRound, resumeRound } from "../../maef-runner/dist/index.js";
 * ```
 *
 * 同一个说明符，编译时解析到 `packages/maef-runner/dist/index.d.ts`，
 * 运行时解析到 `packages/maef-runner/dist/index.js`：`src/` 与 `dist/`
 * 在 `packages/` 下面是同一层，相对路径在两处都指到同一个包。
 * 这里**不用** `@maef/runner` 这种裸包名：它不是工作区的依赖，
 * 运行期解析不到，而且改它要动依赖与锁文件。
 */

import {
  planRound,
  resumeRound,
  runRound,
  RUNNER_EXIT,
  checkManagedRound,
  readRoundSpec,
  resolveRoundPaths,
  writeRoundClosure,
  type RoundClosure,
  type CapturedFailure,
  type PlanResult,
  type RunOutcome,
  type RuntimeViolation,
  type StepRecord,
} from "../../maef-runner/dist/index.js";
import { renderHandoverNote } from "@maef/orchestrator";
import { readLatestTerminalRow } from "../../maef-runner/dist/round-terminal.js";
import { continuationOfTerminalRow, type RoundContinuation } from "./round-continuation.js";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { guardianConfigProblemsOf } from "./guardian-config-problems.js";
import { instructionConfigProblemsOf } from "./instruction-config-problems.js";
import {
  PRE_RUN_GATE_QUOTA_CODE,
  runPreRunGate,
  type PreRunGateResult,
} from "./pre-run-gate.js";

/** 命令行用错了的退出码：它不是拒绝，也不是没有完成。 */
export const ROUND_USAGE_EXIT = 2;

/** 这三个命令的用法。 */
export const ROUND_COMMAND_USAGE = `maef work-loop prepare --spec <draft-file> --request <raw-request-file>
maef work-loop plan   --spec <prepared-file> --approval <file>
maef work-loop run    --spec <file> --approval <file>
maef work-loop resume --spec <file> --approval <file> --note "<the words of the owner>" [--budget-grant <file>] [--release <dispatch-id>]

prepare freezes the original request plus the managed workflow before approval.
plan   checks the round without any side effect: it starts no process,
       opens no port, reads no credential and writes no file.
run    runs one attempt of the round.
resume is the entrance of the decision of the owner: it hands the words
       back to the same run, with the same ledger, without spending the
       one attempt of the round a second time.
       --budget-grant names the grant of the owner for this round: it may
       give the round more dispatches, more time or more room for its
       messages. The grant travels outside the frozen materials, because
       the digest of the materials is bound to the ledger of the attempt.
       --release names the dispatch whose unknown effect the owner
       accepts. The host never settles an unknown dispatch on its own.`;

export { RUNNER_EXIT };

/** 一个命令的结果：退出码与要写出去的答案。 */
export interface RoundCommandResult<TAnswer> {
  /** 退出码：0 成功，1 没有完成，3 拒绝，2 命令行用错了。 */
  readonly exitCode: number;
  /** 答案：它被写成 JSON 写到标准输出上。 */
  readonly answer: TAnswer;
}

/** plan 的答案。 */
export interface PlanCommandAnswer {
  readonly command: "plan";
  readonly ok: boolean;
  readonly run_id: string | null;
  readonly package_digest: string | null;
  readonly problems: readonly string[];
  readonly missing_materials: readonly string[];
  readonly task_input_chars: number | null;
  readonly attempt_ledger: string | null;
  readonly attempt_reserved: boolean | null;
  readonly evidence_dir: string | null;
  readonly instance_port: number | null;
  readonly core_port: number | null;
  readonly temp_root: string | null;
  readonly approval: Record<string, unknown> | null;
  readonly steps: readonly string[];
}

/** run 与 resume 的答案。 */
export interface RunCommandAnswer {
  readonly command: "run" | "resume";
  readonly ok: boolean;
  readonly refused: boolean;
  readonly reason: string | null;
  readonly code: string | null;
  readonly mode: "run" | "resume";
  readonly run_id: string | null;
  readonly package_digest: string | null;
  readonly steps: readonly StepRecord[];
  readonly evidence_file: string | null;
  readonly dumps: readonly string[];
  readonly failures: readonly CapturedFailure[];
  readonly violations: readonly RuntimeViolation[];
  readonly closure?: RoundClosure;
  /**
   * 开跑前闸门的读数。
   *
   * 闸门在运行器之前跑：七项全绿才开跑，缺一项当场拒。这个字段把闸门
   * 的读数带进答案，负责人看得见是哪一项缺了。
   */
  readonly pre_run_gate?: PreRunGateResult;
  /**
   * 这一轮停了之后，下一轮是什么。
   *
   * 默认是**续同一轮次**（同一个轮次号、同一本账、不重发原消息）：一轮
   * 因为上游网络故障或上游额度触顶停下来时，它不是「这一轮没了」。
   * 只有三种情况允许新开一轮：负责人明说重开、这一轮绑着的东西真变了、
   * 终态确实不可续。判断读的是终态行，规则只有一份。
   */
  readonly continuation?: RoundContinuation;
}

/** 命令行用错了时候的答案。 */
export interface UsageCommandAnswer {
  readonly command: string;
  readonly ok: false;
  readonly error: string;
}

/** 三个命令的命令行。 */
export interface RoundCommandLine {
  /** 说明书文件的路径。 */
  readonly specFile: string | null;
  /** 批准记录文件的路径。 */
  readonly approvalFile: string | null;
  /** 负责人的原话；没有原话是 null。 */
  readonly note: string | null;
  /**
   * 负责人授权文件的路径；没有授权是 null。
   *
   * 授权在冻结材料之外：材料的摘要绑定着尝试账本，授权放进材料里
   * 就会让 resume 的账本对不上。
   */
  readonly budgetGrantFile: string | null;
  /**
   * 负责人决定要释放的派工 id；没有这个决定是 null。
   *
   * 未知副作用只能由人决定：宿主不得自己替人接受一次派工的后果。
   */
  readonly releaseDispatchId: string | null;
}

/**
 * 读一个选项的值。
 *
 * CLI 的通用解析分不清「选项后面跟着值」和「选项自己站着」：两种
 * 情况都是字符串 `true`。这三个命令必须分得清，因为没有值的选项是
 * 用法错误，不是路径。
 *
 * 值以 `--` 开头时不算值：一个值不是一个选项。
 */
export function optionValueOf(argv: readonly string[], name: string): string | null {
  const flag = `--${name}`;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (token === flag) {
      const next = argv[index + 1];
      if (next === undefined || next.startsWith("--")) return null;
      return next;
    }
    if (token.startsWith(`${flag}=`)) {
      const value = token.slice(flag.length + 1);
      return value === "" ? null : value;
    }
  }
  return null;
}

/** 读三个命令的命令行。 */
export function readRoundCommandLine(argv: readonly string[]): RoundCommandLine {
  return {
    specFile: optionValueOf(argv, "spec"),
    approvalFile: optionValueOf(argv, "approval"),
    note: optionValueOf(argv, "note"),
    budgetGrantFile: optionValueOf(argv, "budget-grant"),
    releaseDispatchId: optionValueOf(argv, "release"),
  };
}

/**
 * 检查三个命令的命令行。
 *
 * 缺 `--spec` 或缺 `--approval` 是用法错误（退出码 2）：命令还没有
 * 资格去问运行器一个问题。
 *
 * 缺 `--note` **不是**用法错误：`resume` 没有原话就是被拒绝（退出码
 * 3），那是运行器的语义，不是命令行的语义，这一层不改写它。
 */
export function checkRoundCommandLine(
  command: "plan" | "run" | "resume",
  line: RoundCommandLine,
): RoundCommandResult<UsageCommandAnswer> | null {
  const missing: string[] = [];
  if (line.specFile === null) missing.push("--spec");
  if (line.approvalFile === null) missing.push("--approval");
  if (missing.length === 0) return null;
  return {
    exitCode: ROUND_USAGE_EXIT,
    answer: {
      command,
      ok: false,
      error: `maef work-loop ${command}: ${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} required`,
    },
  };
}

/**
 * 配置文件的位置：规格书里的那份，不是手写的。
 *
 * 读不到规格书时给一个空串：那一刻plan 已经有自己的问题了，配置这一层
 * 不再重复。
 */
function roundConfigFileOf(specFile: string): string {
  try {
    return resolveRoundPaths(readRoundSpec(specFile)).configFile;
  } catch {
    return "";
  }
}

/**
 * plan 命令：无副作用的核对。
 *
 * 它不启动进程、不开端口、不读凭据、不写文件。它只把运行器的答案
 * 变成负责人能读的东西，并把退出码带走：没有问题是 0，有问题是 3。
 */
export function planRoundCommand({
  specFile,
  approvalFile,
}: {
  specFile: string;
  approvalFile: string;
}): RoundCommandResult<PlanCommandAnswer> {
  const plan: PlanResult = planRound({ specFile, approvalFile });
  if (!checkManagedRound(specFile)) {
    plan.ok = false;
    plan.problems.push("managed task missing or inconsistent; use work-loop prepare before approval (MAEFRUN-WORKFLOW-001)");
  }
  // The write surface of the reviewer is judged in the plan as well: the
  // plan answers "can this round start", and a configuration that the start
  // refuses has to be refused here, before an attempt of the round is spent.
  // The check reads files only.
  plan.steps.push(
    "check the write surface of the reviewer and the approved verification commands of the configuration",
  );
  const configProblems = guardianConfigProblemsOf(roundConfigFileOf(specFile));
  if (configProblems.length > 0) {
    plan.ok = false;
    plan.problems.push(...configProblems);
  }
  // The instruction sources of the round are judged in the plan as
  // well: a run that the start refuses because of the instruction file
  // of the runtime has to be refused here, before an attempt of the
  // round is spent. The check reads files only.
  plan.steps.push(
    "check the instruction sources of the round and the instruction file of the project",
  );
  const instructionProblems = instructionConfigProblemsOf(specFile);
  if (instructionProblems.length > 0) {
    plan.ok = false;
    plan.problems.push(...instructionProblems);
  }
  return {
    exitCode: plan.ok ? RUNNER_EXIT.ok : RUNNER_EXIT.refused,
    answer: {
      command: "plan",
      ok: plan.ok,
      run_id: plan.run_id,
      package_digest: plan.package_digest,
      problems: [...plan.problems],
      missing_materials: [...plan.missing_materials],
      task_input_chars: plan.task_input_chars,
      attempt_ledger: plan.attempt_ledger,
      attempt_reserved: plan.attempt_reserved,
      evidence_dir: plan.evidence_dir,
      instance_port: plan.instance_port,
      core_port: plan.core_port,
      temp_root: plan.temp_root,
      approval: plan.approval,
      steps: [...plan.steps],
    },
  };
}

/**
 * run 命令：一次尝试。
 *
 * 退出码是运行器的退出码，一个字都不改：成功是 0，没有完成是 1，
 * 拒绝是 3。唯一由这一层发明的是闸门的那一条：额度触顶是 4，因为
 * 「上游额度触顶」与「这一轮被拒」是两件事，负责人要能一眼分出来。
 */
export async function runRoundCommand({
  specFile,
  approvalFile,
  env = {},
  fetchImpl,
}: {
  specFile: string;
  approvalFile: string;
  env?: Record<string, string | undefined>;
  /**
   * 闸门问上游额度时用的通道。
   *
   * 它是一个参数，好让测试不真的去问厂商；不给它的时候闸门用机器上
   * 自己的通道。
   */
  fetchImpl?: typeof fetch;
}): Promise<RoundCommandResult<RunCommandAnswer>> {
  if (!checkManagedRound(specFile)) {
    return {
      exitCode: RUNNER_EXIT.refused,
      answer: {
        command: "run", ok: false, refused: true,
        reason: "managed task missing or inconsistent; use work-loop prepare before approval",
        code: "MAEFRUN-WORKFLOW-001", mode: "run", run_id: null, package_digest: null,
        steps: [], evidence_file: null, dumps: [], failures: [], violations: [],
      },
    };
  }
  // 开跑前闸门：七项全绿才开跑。闸门在运行器之前，所以被闸门挡下的
  // 轮次一次尝试都没有消费。
  const gate = await runPreRunGate({
    specFile,
    env,
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });
  const refused = gateRefusalOf(gate, "run");
  if (refused !== null) return refused;
  const outcome = await runRound({ specFile, approvalFile, env });
  return roundAnswerWithClosure(outcome, specFile, gate);
}

/**
 * resume 命令：负责人的决定入口。
 *
 * 没有原话时，运行器自己拒绝（`MAEFRUN-RSM-001`，退出码 3）。这一层
 * 不把它变成别的行为。
 */
export async function resumeRoundCommand({
  specFile,
  approvalFile,
  note = "",
  env = {},
  budgetGrantFile = null,
  releaseDispatchId = null,
  fetchImpl,
}: {
  specFile: string;
  approvalFile: string;
  note?: string;
  env?: Record<string, string | undefined>;
  /**
   * 负责人授权文件的路径。
   *
   * 授权在冻结材料之外：它给这一轮加分派、加时间或加消息额度，而
   * 材料的摘要绑定着尝试账本，放进材料会让 resume 的账本对不上。
   */
  budgetGrantFile?: string | null;
  /**
   * 负责人决定要释放的派工 id。
   *
   * 未知副作用只能由人决定，宿主不替人接受。
   */
  releaseDispatchId?: string | null;
  /**
   * 闸门问上游额度时用的通道。
   *
   * 它是一个参数，好让测试不真的去问厂商；不给它的时候闸门用机器上
   * 自己的通道。
   */
  fetchImpl?: typeof fetch;
}): Promise<RoundCommandResult<RunCommandAnswer>> {
  // 续跑同样先过闸门：续跑花的是同一轮的一次尝试，闸门挡住它的时候
  // 这一次尝试也没有被消费。
  const gate = await runPreRunGate({
    specFile,
    env,
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });
  const refused = gateRefusalOf(gate, "resume");
  if (refused !== null) return refused;
  const outcome = await resumeRound({
    specFile,
    approvalFile,
    note,
    env,
    budgetGrantFile,
    releaseDispatchId,
  });
  return roundAnswerWithClosure(outcome, specFile, gate);
}

/**
 * 闸门挡住一轮时的答案；闸门放行时是 null。
 *
 * 退出码：额度触顶是 4，其余的缺件是 3（拒绝）。理由是中文的，而且
 * 写清楚缺的是哪一样——一个不说缺什么的拒绝，负责人接不住。
 */
function gateRefusalOf(
  gate: PreRunGateResult,
  mode: "run" | "resume",
): RoundCommandResult<RunCommandAnswer> | null {
  if (gate.ok) return null;
  const exitCode = gate.code === PRE_RUN_GATE_QUOTA_CODE ? 4 : RUNNER_EXIT.refused;
  return {
    exitCode,
    answer: {
      command: mode,
      ok: false,
      refused: true,
      reason: `开跑前闸门挡住了这一轮：${gate.problems.join("；")}`,
      code: gate.code,
      mode,
      run_id: null,
      package_digest: null,
      steps: gateStepsOf(gate),
      evidence_file: null,
      dumps: [],
      failures: [],
      violations: [],
      pre_run_gate: gate,
    },
  };
}

/** 闸门读数在答案里留下的步子：七项，一项一条。 */
function gateStepsOf(gate: PreRunGateResult): StepRecord[] {
  return gate.items.map((item) => ({
    name: `开跑前闸门·${item.id}`,
    ok: item.ok,
    detail: item.detail,
  }));
}

/**
 * The handover note of the round.
 *
 * A round that ends without a note loses its state: the next session
 * reads everything again, repeats the work and fills the window that the
 * compaction had just emptied. The note has six parts (the goal, the
 * files that were changed and their versions, the result of the
 * verification, the blockers, the next step and the questions that wait
 * for the owner), and the shape belongs to the package of the host
 * (`@maef/orchestrator`); this layer only writes it into the directory
 * of the round.
 */
function writeHandoverNoteOfRound(outcome: RunOutcome, specFile: string): void {
  try {
    const spec = readRoundSpec(specFile);
    const paths = resolveRoundPaths(spec);
    const writeFace = (outcome.evidence?.["write_face"] ?? {}) as Record<string, unknown>;
    const modified = Array.isArray(writeFace["modified"]) ? (writeFace["modified"] as string[]) : [];
    const added = Array.isArray(writeFace["added"]) ? (writeFace["added"] as string[]) : [];
    let goal = "";
    try {
      goal =
        readFileSync(paths.taskInputFile, "utf8")
          .split(/\r?\n/)
          .find((line) => line.trim() !== "") ?? "";
    } catch {
      goal = "";
    }
    const note = renderHandoverNote({
      goal: goal.slice(0, 160),
      changed: [...added, ...modified].map((path) => ({ path })),
      verification: outcome.steps
        .filter((step) => step.ok)
        .map((step) => `${step.name}: ${step.detail}`.slice(0, 160)),
      blockers: outcome.failures.map((failure) => failure.message.slice(0, 200)),
      next_step: outcome.ok
        ? "the orchestrator or the owner decides the next step"
        : outcome.refused
          ? "this round was refused and may not be continued: the resume runs the same gate and is refused as well; a new run and a decision of a human are needed"
          : outcome.default_action === "continue_the_same_round"
            ? "this round did not run through, but it may go on where it stopped: the next round continues THIS round (the same round number, the same ledger, the original message is not sent again)"
            : "this round did not run through: fix the blockers above and start the same round again (the credential stays in the directory of the round)",
      pending_decisions: [],
    });
    writeFileSync(join(paths.roundRoot, "handover.md"), `${note.text}\n`, "utf8");
  } catch {
    // The note is a reading for a human; the evidence of the round says
    // what happened anyway.
  }
}

/**
 * The directory of the round of a spec.
 *
 * The terminal row of the round lives in it, and the reading of "what
 * follows this round" comes out of that row.
 */
function roundRootOf(specFile: string): string {
  try {
    return resolveRoundPaths(readRoundSpec(specFile)).roundRoot;
  } catch {
    return "";
  }
}

function roundAnswerWithClosure(
  outcome: RunOutcome,
  specFile: string,
  gate: PreRunGateResult,
): RoundCommandResult<RunCommandAnswer> {
  const answer = answerOfOutcome(outcome, gate);
  // The handover note of the round: a round that ends without a note
  // loses its state, and the next session reads everything again. The
  // note is written next to the terminal row of the round, in the
  // directory of the round.
  writeHandoverNoteOfRound(outcome, specFile);
  // What follows this round, read out of the terminal row the machine
  // wrote. The default is to continue THIS round: the same round number,
  // the same ledger, the original message is not sent again.
  const continuation = continuationOfTerminalRow(readLatestTerminalRow(roundRootOf(specFile)));
  const answerWithContinuation: RunCommandAnswer = { ...answer, continuation };
  // A pre-start refusal must not create a closure file or hide the refusal reason.
  if (outcome.refused || outcome.file === null) {
    return { exitCode: outcome.exitCode, answer: answerWithContinuation };
  }
  const closure = writeRoundClosure(specFile, outcome.package_digest);
  return {
    exitCode: outcome.exitCode === 0 && (!closure.report.ok || closure.problem !== null) ? 1 : outcome.exitCode,
    answer: {
      ...answerWithContinuation,
      ok: answer.ok && closure.report.ok && closure.problem === null,
      closure,
    },
  };
}

/**
 * 把运行器的答案变成可以写出去的答案。
 *
 * 证据的正文不写在这里：它已经在证据文件里，写出来只会把一份文件
 * 复制到终端上。凭据从来不在答案里：运行器已经把它洗掉了。
 */
function answerOfOutcome(outcome: RunOutcome, gate: PreRunGateResult): RunCommandAnswer {
  return {
    command: outcome.mode,
    ok: outcome.ok,
    refused: outcome.refused,
    reason: outcome.reason,
    code: outcome.code,
    mode: outcome.mode,
    run_id: outcome.run_id,
    package_digest: outcome.package_digest,
    steps: [...outcome.steps],
    evidence_file: outcome.file,
    dumps: [...outcome.dumps],
    failures: [...outcome.failures],
    violations: [...outcome.violations],
    pre_run_gate: gate,
  };
}
