/**
 * The gate that a round has to pass before it starts.
 *
 * The lesson of this installation is written in the risk register: a
 * round that started into something that was not there spent its whole
 * budget on the first dispatch and came back with **nothing at all** —
 * no report, no evidence of what happened. The facts were all known
 * before the round started: the machine was missing a part of its
 * installation, the plan of the provider had no room left, the facts of
 * the project had changed under the manifest, the read face of a role
 * was too narrow for the commands of the round, the instruction file
 * of the runtime was not approved, the write surface of the reviewer
 * was not a legal one, or the list of the self decisions of stage five
 * was named but not there.
 *
 * Every one of those facts is now asked **before** the round starts,
 * in one place, and the answer is one word: the round goes on, or it
 * does not. A refusal names the item that is missing and says what is
 * missing about it, because a refusal that does not say what to fix is
 * a refusal the owner cannot act on.
 *
 * The gate reads files and asks one small question of the provider of
 * the round (the quota). It starts no process of the round, it opens no
 * port and it spends no attempt of the round: a round that the gate
 * refuses has spent nothing at all.
 *
 * The gate never throws: a failure of the gate itself is a blocking
 * item with the words of the failure in it, and the round is refused.
 */

import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { parseSelfDecisionList } from "@maef/orchestrator";
import {
  readRoundSpec,
  resolveRoundPaths,
  type RoundPaths,
  type RoundSpec,
} from "../../maef-runner/dist/index.js";
import { readDoctor } from "./doctor.js";
import { guardianConfigProblemsOf } from "./guardian-config-problems.js";
import { instructionConfigProblemsOf } from "./instruction-config-problems.js";
import { readKnowledgePreFlight } from "./knowledge-preflight.js";
import { probeQuotaBeforeRound } from "./pre-run-quota.js";
import { checkReadFaces, type CheckableFace } from "./read-face-check.js";
import { findStandingGrant } from "./round-identity.js";

/** The items of the gate. */
export type PreRunGateItemId =
  | "doctor"
  | "quota"
  | "knowledge"
  | "read_face"
  | "instruction"
  | "reviewer_write_face"
  | "stage_five";

/** The code of a refusal of the gate that names no special reason. */
export const PRE_RUN_GATE_CODE = "MAEFGATE-001";

/** The code of the refusal of the gate that is the quota of the plan. */
export const PRE_RUN_GATE_QUOTA_CODE = "MAEFGATE-QUOTA-001";

/** One item of the gate. */
export interface PreRunGateItem {
  /** Which item it is. */
  readonly id: PreRunGateItemId;
  /** Whether the item is in order. */
  readonly ok: boolean;
  /** Whether a failure of this item stops the round. */
  readonly blocking: boolean;
  /** The problems of the item, in the words of the owner. */
  readonly problems: readonly string[];
  /** The reading of the item, in one line. */
  readonly detail: string;
}

/** The whole gate. */
export interface PreRunGateResult {
  /** Whether the round may start. */
  readonly ok: boolean;
  /** The seven items, in the order they are read. */
  readonly items: readonly PreRunGateItem[];
  /** The problems of the items that stop the round. */
  readonly problems: readonly string[];
  /** The code of the refusal, or null when the gate is green. */
  readonly code: string | null;
}

/** The options of the gate. */
export interface PreRunGateOptions {
  /** The file of the spec of the round. */
  readonly specFile: string;
  /** The environment the round runs in. It is a parameter so that a test may give a value of its own. */
  readonly env?: NodeJS.ProcessEnv;
  /** The transport of the quota probe. It is a parameter so that the tests do not talk to a provider. */
  readonly fetchImpl?: typeof fetch;
}

/** The name of every item, in the words of the owner. */
const ITEM_NAMES: Readonly<Record<PreRunGateItemId, string>> = Object.freeze({
  doctor: "机器自检",
  quota: "上游额度",
  knowledge: "项目知识",
  read_face: "角色读面",
  instruction: "指令来源",
  reviewer_write_face: "复核者写面",
  stage_five: "阶段五自决清单",
});

/**
 * The checks of the machine that stop a round.
 *
 * The installation of the program, the runtime of the machine and the
 * data root of the machine are the three things a round cannot start
 * without. The other readings of the doctor — the credentials, the
 * ledger of the cards, the grant of the owner — are recorded and are
 * not the business of this gate: the runner judges them on its own
 * terms, and a gate that refused on them would refuse a round that the
 * runner can run.
 */
function isBlockingDoctorCheck(id: string): boolean {
  return id.startsWith("install:") || id === "runtime_root";
}

/**
 * Run the gate of a round.
 *
 * The function never throws: a failure of the gate itself is a blocking
 * item that carries the words of the failure. The gate reads the
 * installation, the materials of the round and the project of the
 * round, and it asks the provider of the round one question about the
 * quota of the plan.
 */
export async function runPreRunGate(options: PreRunGateOptions): Promise<PreRunGateResult> {
  const env = options.env ?? process.env;
  let spec: RoundSpec;
  let paths: RoundPaths;
  try {
    spec = readRoundSpec(options.specFile);
    paths = resolveRoundPaths(spec);
  } catch (error) {
    return {
      ok: false,
      items: [],
      problems: [`规格书读不出来，这一轮没法核对：${messageOf(error)}`],
      code: PRE_RUN_GATE_CODE,
    };
  }

  const items: PreRunGateItem[] = [
    doctorItem(spec, paths, env),
    await quotaItem(options, env),
    knowledgeItem(spec),
    readFaceItem(spec),
    instructionItem(options.specFile),
    reviewerWriteFaceItem(paths),
    stageFiveItem(spec, paths),
  ];

  const problems = items.flatMap((item) => [...item.problems]);
  if (problems.length === 0) {
    return { ok: true, items, problems: [], code: null };
  }
  const quotaBlocked = items.some((item) => item.id === "quota" && item.blocking);
  return {
    ok: false,
    items,
    problems,
    code: quotaBlocked ? PRE_RUN_GATE_QUOTA_CODE : PRE_RUN_GATE_CODE,
  };
}

/**
 * The item of the machine itself.
 *
 * The reading of the doctor is the reading of the framework itself: it
 * is not re-read here, it is only judged for the three things a round
 * cannot start without.
 */
function doctorItem(spec: RoundSpec, paths: RoundPaths, env: NodeJS.ProcessEnv): PreRunGateItem {
  const reading = readDoctor({
    projectDir: spec.project_dir,
    installRoot: paths.installRoot,
    runtimeRoot: paths.runtimeRoot,
    env,
  });
  const blocking = reading.checks.filter((check) => !check.ok && isBlockingDoctorCheck(check.id));
  const missing = reading.checks.filter((check) => !check.ok && !isBlockingDoctorCheck(check.id));
  const problems = blocking.map((check) => `机器缺件：${check.title}（${check.detail}）`);
  const notes = missing.length === 0 ? "" : `；另有 ${missing.length} 项不挡路：${missing.map((check) => check.title).join("、")}`;
  return {
    id: "doctor",
    ok: problems.length === 0,
    blocking: problems.length > 0,
    problems,
    detail:
      problems.length === 0
        ? `机器自检：安装、运行时与数据根都在（缺 ${missing.length} 项不挡路的记录）${notes}`
        : `机器自检：缺 ${blocking.length} 项挡路的（${blocking.map((check) => check.title).join("、")}）${notes}`,
  };
}

/**
 * The item of the quota of the plan.
 *
 * The reading of the quota is taken once, here: the plan that has no
 * room left stops the round **before** it starts. A reading that could
 * not be taken is a missing reading and not a refusal: the round goes
 * on, and the round carries the reason in its answer.
 */
async function quotaItem(options: PreRunGateOptions, env: NodeJS.ProcessEnv): Promise<PreRunGateItem> {
  let reading;
  try {
    reading = await probeQuotaBeforeRound({
      specFile: options.specFile,
      env,
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    });
  } catch (error) {
    return {
      id: "quota",
      ok: false,
      blocking: true,
      problems: [`上游额度读不出来，这一轮没法确认额度：${messageOf(error)}`],
      detail: "上游额度：读数本身失败，按闸门挡住处理",
    };
  }
  if (!reading.taken || reading.reading === null) {
    const reason = reading.reason ?? "未知";
    return {
      id: "quota",
      ok: true,
      blocking: false,
      problems: [],
      detail: `上游额度：读数未取得（${reason}）；读数缺失不挡这一轮，只有额度触顶才挡路`,
    };
  }
  const state = reading.reading.state;
  if (state === "exhausted") {
    const category = reading.reading.failure_category ?? "quota_exhausted";
    return {
      id: "quota",
      ok: false,
      blocking: true,
      problems: [
        `上游额度触顶：厂商说额度不足（分类 ${category}），这一轮在开跑前就被闸门挡住`,
      ],
      detail: `上游额度：额度触顶（分类 ${category}）——触顶的轮次不开跑`,
    };
  }
  return {
    id: "quota",
    ok: true,
    blocking: false,
    problems: [],
    detail: `上游额度：读数是 ${state}（分类 ${reading.reading.failure_category ?? "无"}）；只有额度触顶才挡路`,
  };
}

/**
 * The item of the knowledge of the project.
 *
 * A fact whose source changed under the same version is not the fact
 * that was approved: the round may not run on it. A fact whose source
 * is not there is recorded and is not the business of this gate: the
 * manifest itself decides what a missing source means.
 */
function knowledgeItem(spec: RoundSpec): PreRunGateItem {
  const reading = readKnowledgePreFlight(spec.project_dir);
  if (!reading.manifest_present) {
    return {
      id: "knowledge",
      ok: true,
      blocking: false,
      problems: [],
      detail: "项目知识：项目没有声明事实清单（docs/facts.json），这一轮不按事实清单核对",
    };
  }
  const mismatches = reading.problems.filter((problem) => problem.kind === "digest_mismatch");
  const others = reading.problems.filter((problem) => problem.kind !== "digest_mismatch");
  const problems = mismatches.map(
    (problem) => `项目知识：${problem.id ?? "事实"}的来源变了而清单没有改（${problem.detail}）`,
  );
  const notes = others.length === 0 ? "" : `；另有 ${others.length} 条不挡路的记录`;
  return {
    id: "knowledge",
    ok: problems.length === 0,
    blocking: problems.length > 0,
    problems,
    detail:
      problems.length === 0
        ? `项目知识：清单声明的 ${reading.facts} 条事实都对得上${notes}`
        : `项目知识：${problems.length} 条事实的来源变了${notes}`,
  };
}

/**
 * The item of the read face of the roles.
 *
 * Every script and every list that the command whitelist of a role
 * names has to be inside the read face of that role. A path that the
 * ceiling of the owner covers is added to the read face; a path that
 * the ceiling does not cover is a refusal of the materials, and the
 * refusal names the role, the command and the path.
 */
function readFaceItem(spec: RoundSpec): PreRunGateItem {
  const roles: Record<string, CheckableFace> = {};
  for (const [name, face] of Object.entries(spec.roles)) {
    roles[name] = { read: [...face.read], commands: [...face.commands] };
  }
  const ceiling = ceilingFilesOf(spec.project_dir);
  const check = checkReadFaces({ roles, ceilingFiles: ceiling, projectDir: spec.project_dir });
  const problems = check.gaps.map(
    (gap) =>
      `角色读面太窄：${gap.role} 读不到 ${gap.path}（命令 ${gap.command}，来源 ${gap.found_in === "command" ? "命令本身" : "命令所指的脚本"}）`,
  );
  const added = check.roles.reduce((sum, verdict) => sum + verdict.added.length, 0);
  return {
    id: "read_face",
    ok: problems.length === 0,
    blocking: problems.length > 0,
    problems,
    detail:
      problems.length === 0
        ? `角色读面：命令白名单要读的东西都在读面里（天花板上有的 ${added} 处已自动补进读面）`
        : `角色读面：${problems.length} 处读不到`,
  };
}

/**
 * The files that the ceiling of the owner covers.
 *
 * The grant of the owner is found in the project of the round: the
 * project holds the grant that its rounds run under. A project that
 * holds none has no ceiling, and the paths that are not covered by a
 * read face are then refused.
 */
function ceilingFilesOf(projectDir: string): readonly string[] {
  const grant = findStandingGrant(projectDir);
  if (grant === null) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(grant, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const ceiling = (parsed as Record<string, unknown>)["ceiling"];
    if (ceiling === null || typeof ceiling !== "object" || Array.isArray(ceiling)) return [];
    const files = (ceiling as Record<string, unknown>)["files"];
    if (!Array.isArray(files)) return [];
    return files.filter((file): file is string => typeof file === "string");
  } catch {
    return [];
  }
}

/**
 * The item of the instruction sources of the round.
 *
 * A run whose project directory, or one of its ancestors, holds the
 * instruction file of the runtime without a human approval is refused
 * by the start itself: the gate says the same thing before the round
 * spends an attempt on it.
 */
function instructionItem(specFile: string): PreRunGateItem {
  const problems = instructionConfigProblemsOf(specFile);
  return {
    id: "instruction",
    ok: problems.length === 0,
    blocking: problems.length > 0,
    problems: problems.map((problem) => `指令来源：${problem}`),
    detail:
      problems.length === 0
        ? "指令来源：批准过的来源与项目目录里没有被批准的指令文件"
        : `指令来源：${problems.length} 项问题`,
  };
}

/**
 * The item of the write surface of the reviewer.
 *
 * The configuration that the start refuses is refused here, before an
 * attempt of the round is spent on it.
 */
function reviewerWriteFaceItem(paths: RoundPaths): PreRunGateItem {
  const problems = guardianConfigProblemsOf(paths.configFile);
  return {
    id: "reviewer_write_face",
    ok: problems.length === 0,
    blocking: problems.length > 0,
    problems: problems.map((problem) => `复核者写面：${problem}`),
    detail:
      problems.length === 0
        ? "复核者写面：验证根与验证命令的写面声明是合法的"
        : `复核者写面：${problems.length} 项问题`,
  };
}

/**
 * The item of the list of the self decisions of stage five.
 *
 * A round that names the list has to have it: a named list that is not
 * there is a round that would run without the decisions the owner wrote
 * down. A round that names no list is a round that has no stage five
 * to run, and that is said plainly instead of being refused.
 */
function stageFiveItem(spec: RoundSpec, paths: RoundPaths): PreRunGateItem {
  const config = readRecordOf(paths.configFile);
  const named =
    config !== null && typeof config["self_decision_list_path"] === "string"
      ? config["self_decision_list_path"].trim()
      : "";
  if (named === "") {
    return {
      id: "stage_five",
      ok: true,
      blocking: false,
      problems: [],
      detail: "阶段五自决清单：本轮没有配置阶段五自决清单",
    };
  }
  const candidates = isAbsolute(named)
    ? [named]
    : [resolve(spec.project_dir, named), resolve(process.cwd(), named)];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (found === undefined) {
    return {
      id: "stage_five",
      ok: false,
      blocking: true,
      problems: [
        `阶段五自决清单找不到：${named}（找过 ${candidates.join("、")}）；这一轮配了清单却没有清单`,
      ],
      detail: `阶段五自决清单：找不到 ${named}`,
    };
  }
  let text: string;
  try {
    text = readFileSync(found, "utf8");
  } catch (error) {
    return {
      id: "stage_five",
      ok: false,
      blocking: true,
      problems: [`阶段五自决清单读不出来：${found}（${messageOf(error)}）`],
      detail: `阶段五自决清单：${found} 读不出来`,
    };
  }
  if (parseSelfDecisionList(text) === null) {
    return {
      id: "stage_five",
      ok: false,
      blocking: true,
      problems: [
        `阶段五自决清单不是一份可用的清单：${found}；读不出清单版本的清单等于没有清单`,
      ],
      detail: `阶段五自决清单：${found} 不是一份可用的清单`,
    };
  }
  return {
    id: "stage_five",
    ok: true,
    blocking: false,
    problems: [],
    detail: `阶段五自决清单：${found} 读得到`,
  };
}

/** The configuration of the round as a record, or null when it cannot be read. */
function readRecordOf(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** The words of a failure, without the stack. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The reading of the gate, for the owner.
 *
 * The text says what is missing and nothing else: the seven items, one
 * line each, and the problems of the items that stop the round.
 */
export function renderPreRunGate(result: PreRunGateResult): string {
  const lines: string[] = [];
  lines.push(
    result.ok
      ? "开跑前闸门：七项全绿，这一轮可以开跑。"
      : `开跑前闸门：缺 ${result.problems.length} 项，这一轮不开跑（${result.code ?? PRE_RUN_GATE_CODE}）。`,
  );
  for (const item of result.items) {
    lines.push(`  [${item.ok ? "齐" : "缺"}] ${ITEM_NAMES[item.id]}：${item.detail}`);
  }
  for (const problem of result.problems) {
    lines.push(`  - ${problem}`);
  }
  return `${lines.join("\n")}\n`;
}
