/**
 * The contract of the entry of the harness: what a host calls, in what
 * order, and what only the owner may give.
 *
 * The harness grew two request-side entries in one day (`maef work-loop
 * round-start`, `maef work-loop closeout`, `maef doctor`), and the old
 * ones — `maef work-loop package`, `maef work-loop prepare`,
 * `maef work-loop start --config` — stayed where they were, each asking
 * for ten values that the host has to derive by hand. A host that reads
 * the older documentation picks one of them and fills half of the values
 * wrong; so those entries refuse a caller that reaches for them from the
 * outside, and the refusal names the entry of the request side.
 *
 * This module is the **narrowing**: the request side has exactly one
 * entry, and this file says what it is, what it produces, what it
 * refuses, and what the owner alone has to give. The rules live here, in
 * the code — not in a prompt, and not in a paragraph of documentation that
 * goes stale the day after it is written. The documentation and the
 * prompts **name** this contract; they do not restate it.
 *
 * The contract is served by the program itself (`maef harness contract`),
 * so a host that starts the harness reads the contract from the machine
 * it is about to use, and not from a file it may have read last month.
 */

/** The version of the contract: it moves when the entries move. */
export const HARNESS_CONTRACT_VERSION = "2026-12-04";

/** One step of the life of a round, from the request side. */
export interface HarnessStep {
  /** The place of the step in the order. */
  readonly order: number;
  /** The command of the step. */
  readonly command: string;
  /** Who acts: the program, or the owner. */
  readonly actor: "program" | "owner";
  /** What the step needs to be given. */
  readonly required: readonly string[];
  /** What the step produces. */
  readonly produces: string;
  /** The names of the refusals of the step, with their exit code. */
  readonly refusals: readonly string[];
  /** What the step does when it is called twice. */
  readonly idempotency: string;
}

/** An entry that exists, but is not the request-side entry. */
export interface HarnessLowLevelEntry {
  readonly command: string;
  /** Why it is not the entry, and what it costs to use it. */
  readonly why: string;
}

/**
 * The entry that opens a round under the approval of a batch.
 *
 * It is not the request-side entry: the request side of a round is still
 * `maef work-loop round-start`. This entry is what a batch does when the
 * owner approved the batch once: the next task of the batch is derived,
 * turned into a real round, and run under the approval of the batch —
 * without an approval of its own. The four things that only the owner can
 * give are still the owner's: they come out of the plan of the batch and
 * out of the approval of the batch, both of which are the owner's own
 * words.
 */
export interface HarnessBatchEntry {
  readonly command: string;
  /** What it does, in one sentence. */
  readonly what: string;
  /** Where the four things that only the owner can give come from. */
  readonly owner_gives: readonly string[];
  /** The refusals of this entry. */
  readonly refusals: readonly string[];
}

/** The contract of the entry of the harness. */
export interface HarnessContract {
  readonly version: string;
  /** The one entry of the request side. */
  readonly entry: string;
  /** The self-check that comes before the entry. */
  readonly preflight: string;
  readonly steps: readonly HarnessStep[];
  /** The things that only the owner can give. */
  readonly owner_only: readonly string[];
  /** The entry that opens a round under the approval of a batch. */
  readonly batch_entry: HarnessBatchEntry;
  /** The entries that are not the entry. */
  readonly low_level: readonly HarnessLowLevelEntry[];
}

/**
 * The contract of the entry of the harness.
 *
 * It is written **once**, here. Everything else — the documentation, the
 * prompts, the task book template — names it and points at the command
 * that serves it.
 */
export function harnessContract(): HarnessContract {
  return {
    version: HARNESS_CONTRACT_VERSION,
    entry: "maef work-loop round-start",
    preflight: "maef doctor --project <项目目录>",
    steps: [
      {
        order: 0,
        command: "maef doctor --project <项目目录>",
        actor: "program",
        required: ["项目目录（可选，缺省为当前目录）"],
        produces: "机器缺什么（安装件、运行时安装、数据根、项目目录、卡片账本、常设授权档、知识源）",
        refusals: ["退出码 3＝有缺项，读数说清缺什么"],
        idempotency: "纯读：不启动任何东西、不改任何文件，跑多少次都是同一份结论",
      },
      {
        order: 1,
        command:
          "maef work-loop round-start --project <项目目录> --card <卡片> [--request <请求稿>] [--plan <执行计划>] [--profile <常设授权档>] [--provider <id> --model <id>] [--runtime-root <路径>]",
        actor: "owner",
        required: [
          "项目目录",
          "卡片（这张卡要在本项目的账本里）",
          "这一轮要证明什么（写成请求稿里的「要验清单」）",
          "这一轮怎么做（写成执行计划）",
        ],
        produces:
          "冻结的 spec、备料摘要 package_digest、推导出的轮次身份（轮次名、两个端口、运行时安装、机器数据根、三角色模型）、下一步该由人做的那个动作",
        refusals: [
          "request_missing（退出码 3）：请求稿还没写",
          "verification_checklist_missing（退出码 3）：请求稿没有「要验清单」条目",
          "execution_plan_missing（退出码 3）：执行计划只有占位行",
          "knowledge_source_mismatch（退出码 3）：知识源与事实清单声明的不符",
          "model_selection_required / standing_grant_missing / package_refused / prepare_refused（退出码 3）",
        ],
        idempotency:
          "两段式：第一次只写请求骨架并停（不进 runs/、不消耗轮次序号）；第二次带 --request 备料并写计划骨架；第三次带填好的计划冻结。同一轮的名字、两个端口与计划文件在这三步里**不变**；已经冻结的轮次再跑一次，读回同一份 spec 与同一个摘要",
      },
      {
        order: 2,
        command:
          "maef work-loop approval --spec <冻结件> --owner-words <负责人的话> --answer-source <答复出处> --out <批准记录>",
        actor: "owner",
        required: ["冻结件", "负责人对摘要的原话", "答复的出处"],
        produces: "批准记录（逐字转录，程序不代写）",
        refusals: ["退出码 3＝冻结摘要与批准记录对不上"],
        idempotency: "同一次冻结只有一份批准；换摘要就要重新批准",
      },
      {
        order: 3,
        command: "maef work-loop run --spec <冻结件> --approval <批准记录>",
        actor: "program",
        required: ["冻结件", "批准记录"],
        produces: "一轮的执行与证据",
        refusals: ["退出码 1＝这一轮没做完；退出码 3＝被拒"],
        idempotency: "续跑走同一个 run_id 与同一把键，不改已冻结的东西",
      },
      {
        order: 4,
        command: "maef work-loop closeout --spec <冻结件> [--format text|json]",
        actor: "program",
        required: ["冻结件"],
        produces:
          "十条收口读数；「要验清单」逐条给判词；取不到的写 not_verified 并说清卡在哪一步",
        refusals: ["invalid_spec（退出码 3）"],
        idempotency: "纯读：一个字都不写；人工验收恒为 not_verified（程序不代签）",
      },
    ],
    owner_only: [
      "这一轮要证明什么（业务判据）",
      "三角色用什么模型",
      "本轮接受哪些风险、哪个依赖例外",
      "冻结摘要的批准",
    ],
    batch_entry: {
      command: "maef work-loop batch start-next --plan <批次计划> --approval <批次批准> --project <项目目录>",
      what:
        "一次批准批次之后自动起下一轮：推出下一张任务，把它变成一轮已经开跑的真实轮，" +
        "用批次批准代替这张任务自己的批准，按可数的停止条件停",
      owner_gives: [
        "这一轮要证明什么（业务判据）：批次计划里这张任务的 verification_checklist，没有就取卡上的 verification_plan.expected",
        "三角色用什么模型：项目常设的模型选择（负责人允许复用的那一份）",
        "本轮接受哪些风险、哪个依赖例外：批次计划里写下的 accepted_risks 与 accepted_dependency_exception",
        "冻结摘要的批准：批次批准（负责人对计划摘要的那一次批准，逐字转录进这一轮的批准记录，self_signed 恒为 false）",
      ],
      refusals: [
        "batch_approval_does_not_cover（退出码 3）：批次批准不覆盖这个计划的摘要",
        "batch_stopped（退出码 3）：批次停在可数停止条件上",
        "accepted_risks_missing（退出码 3）：计划里没有写这一轮接受哪些风险",
        "verification_checklist_missing（退出码 3）：这一轮要证明什么还没有写",
        "task_card_missing / task_card_closed（退出码 3）：卡不在本项目账本里，或卡已经关闭",
        "task_scope_outside_approval / task_scope_outside_grant（退出码 3）：这一轮的写面超出批次批准，或超出常设授权档",
      ],
    },
    low_level: [
      {
        command: "maef work-loop package",
        why: "备料的低层一步：两个端口、两个根、运行时二进制、模型路线都要自己给；从外面调用会被拒绝（退出码 3）；请用 maef work-loop round-start",
      },
      {
        command: "maef work-loop prepare",
        why: "冻结的低层一步：草稿 spec 与请求稿要自己拼；从外面调用会被拒绝（退出码 3）；请用 maef work-loop round-start",
      },
      {
        command: "maef work-loop start --config",
        why: "三角色运行的旧入口，走配置文件而不是请求稿；从外面调用会被拒绝（退出码 3）；请用 maef work-loop round-start",
      },
      {
        command: "maef work-loop resume-run",
        why: "旧入口的续跑，与请求侧的轮次身份不是同一套；从外面调用会被拒绝（退出码 3）；请用 maef work-loop round-start 开一轮，再用 maef work-loop run --spec/--approval 续跑",
      },
    ],
  };
}

/** The contract, as text an agent can read on the command line. */
export function renderHarnessContract(contract: HarnessContract = harnessContract()): string {
  const lines: string[] = [];
  lines.push(`请求侧入口契约（版本 ${contract.version}）`);
  lines.push("");
  lines.push(`入口只有一条：${contract.entry}`);
  lines.push(`开跑前自检：${contract.preflight}`);
  lines.push("");
  lines.push("顺序：");
  for (const step of contract.steps) {
    lines.push(`  ${step.order}. ${step.command}`);
    lines.push(`     谁做：${step.actor === "owner" ? "负责人（程序只写骨架与转录）" : "程序"}`);
    lines.push(`     要给：${step.required.join("；")}`);
    lines.push(`     产出：${step.produces}`);
    if (step.refusals.length > 0) lines.push(`     拒绝：${step.refusals.join("；")}`);
    lines.push(`     重复调用：${step.idempotency}`);
  }
  lines.push("");
  lines.push("只有负责人能给的四样（程序一律不代给）：");
  for (const item of contract.owner_only) lines.push(`  - ${item}`);
  lines.push("");
  lines.push("批次批准之后自动起下一轮（不是请求侧的入口；四样仍然是负责人的）：");
  lines.push(`  命令：${contract.batch_entry.command}`);
  lines.push(`  做什么：${contract.batch_entry.what}`);
  lines.push("  四样从哪来：");
  for (const item of contract.batch_entry.owner_gives) lines.push(`    - ${item}`);
  if (contract.batch_entry.refusals.length > 0) {
    lines.push(`  拒绝：${contract.batch_entry.refusals.join("；")}`);
  }
  lines.push("");
  lines.push("底层入口（不是请求侧的入口；从外面调用会被拒绝，退出码 3）：");
  for (const entry of contract.low_level) lines.push(`  - ${entry.command}：${entry.why}`);
  lines.push("");
  lines.push("这份契约由程序给出（maef harness contract），文档与提示词只引用它，不复述它。");
  return `${lines.join("\n")}\n`;
}
