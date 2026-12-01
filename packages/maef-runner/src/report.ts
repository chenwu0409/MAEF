/** A read-only, fixed replacement for per-round recounting scripts. */
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { readRoundSpec, resolveRoundPaths } from "./round-spec.js";
import { verifyRootChain, writeEvidenceFile } from "./lib/workspace.js";
import { packageDigest } from "./digest.js";

export interface RoundReport {
  /** True means that the ledger was read, never that a human accepted the work. */
  ok: boolean;
  problem: "invalid_spec" | "missing_ledger" | "unreadable_ledger" | "run_not_found" | "ambiguous_run" | null;
  round_id: string | null;
  run_id: string | null;
  state: "active" | "paused" | "completed" | "failed" | "unknown";
  budget: { total: number; consumed: number; reserved: number } | null;
  dispatches: { total: number; completed: number; failed: number; rejected: number; unresolved: number };
  reports: { total: number; builder_delivered: number; guardian_approved: number; unknown: number };
  intents: number;
  resume_protocol: { command: "work-loop resume"; required_fields: readonly ["spec", "approval", "note"]; same_run: true; creates_sessions: false; replays_original_message: false } | null;
  recovery: { kind: "check_original_keys" | "correct_dispatch_scope" | "correct_output" | "request_budget_or_time" | "owner_decision" | "ledger_active_not_liveness" | "review_delivery" | "unavailable"; pause_code: string | null; detail: string };
  acceptance: "not_assessed";
}

function emptyReport(): RoundReport {
  return {
    ok: false, problem: null, round_id: null, run_id: null, state: "unknown", budget: null,
    dispatches: { total: 0, completed: 0, failed: 0, rejected: 0, unresolved: 0 },
    reports: { total: 0, builder_delivered: 0, guardian_approved: 0, unknown: 0 },
    intents: 0, resume_protocol: null, recovery: { kind: "unavailable", pause_code: null, detail: "未取得有效账本，不启动或修复任何运行" }, acceptance: "not_assessed",
  };
}

function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("invalid count");
  }
  return value;
}

/** IDs are links into evidence, not arbitrary database text to echo to a terminal. */
function safeId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9._:-]{1,160}$/.test(value)) {
    throw new Error("invalid id");
  }
  return value;
}

/**
 * Reads only the existing round ledger, in a single read transaction. No
 * migrations, owner takeover, credential reads, provider calls or task writes.
 * An optional native run ID disambiguates ledgers with more than one run.
 * Only fixed enums, counts and safe IDs leave the reader: never report bodies,
 * task text, exception messages or configuration values.
 */
export function readRoundReport({ specFile, runId }: { specFile: string; runId?: string }): RoundReport {
  const result = emptyReport();
  let db: DatabaseSync | undefined;
  let file: string;
  try {
    const spec = readRoundSpec(specFile);
    result.round_id = safeId(spec.run_id);
    file = resolveRoundPaths(spec).dbFile;
  } catch {
    return { ...result, problem: "invalid_spec" };
  }
  if (!existsSync(file)) return { ...result, problem: "missing_ledger" };
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.exec("BEGIN");
    const runs = runId === undefined
      ? db.prepare("SELECT run_id, state, budget_total, budget_consumed, budget_reserved FROM work_loop_runs LIMIT 2").all()
      : db.prepare("SELECT run_id, state, budget_total, budget_consumed, budget_reserved FROM work_loop_runs WHERE run_id = ?").all(runId);
    if (runs.length === 0) return { ...result, problem: "run_not_found" };
    if (runs.length !== 1) return { ...result, problem: "ambiguous_run" };
    const run = runs[0]!;
    result.run_id = safeId(run.run_id);
    const states = ["active", "paused", "completed", "failed"] as const;
    result.state = states.find((state) => state === run.state) ?? "unknown";
    result.budget = {
      total: integer(run.budget_total), consumed: integer(run.budget_consumed), reserved: integer(run.budget_reserved),
    };
    const dispatches = db.prepare(
      "SELECT status, COUNT(*) AS n FROM work_loop_dispatches WHERE run_id = ? GROUP BY status",
    ).all(result.run_id);
    for (const row of dispatches) {
      const n = integer(row.n);
      result.dispatches.total += n;
      if (row.status === "completed") result.dispatches.completed += n;
      if (row.status === "failed") result.dispatches.failed += n;
      if (row.status === "rejected") result.dispatches.rejected += n;
      if (!["completed", "failed", "rejected"].includes(String(row.status))) result.dispatches.unresolved += n;
    }
    // Read only the two summary fields; malformed or unfamiliar reports remain unknown.
    const reports = db.prepare(
      "SELECT role, CASE WHEN json_valid(body) THEN json_extract(body, '$.outcome') END AS outcome FROM work_loop_reports WHERE run_id = ?",
    ).all(result.run_id);
    result.reports.total = reports.length;
    for (const report of reports) {
      if (report.role === "builder" && report.outcome === "delivered") result.reports.builder_delivered += 1;
      else if (report.role === "guardian" && report.outcome === "approved") result.reports.guardian_approved += 1;
      else result.reports.unknown += 1;
    }
    result.intents = integer(db.prepare(
      "SELECT COUNT(*) AS n FROM work_loop_intents WHERE run_id = ?",
    ).get(result.run_id)!.n);
    const knownPauses = ["policy_violation", "invalid_intent", "invalid_report", "budget_exhausted", "wall_clock_exhausted", "unknown_effect_released", "baseline_version_mismatch", "knowledge_reference_invalid", "reconciliation_required"];
    let pause: string | null = null;
    const hasPauses = db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='work_loop_pauses'").get();
    if (result.state === "paused" && hasPauses) {
      const row = db.prepare("SELECT reason FROM work_loop_pauses WHERE run_id=? ORDER BY created_at DESC LIMIT 1").get(result.run_id);
      pause = row && knownPauses.includes(String(row.reason)) ? String(row.reason) : "other";
    }
    const unknown = dispatches.some(row => row.status === "unknown" && Number(row.n) > 0);
    const action: RoundReport["recovery"] = unknown
      ? {kind:"check_original_keys",pause_code:pause,detail:"存在未知派发：固定resume先核对原消息；不得自动重发或释放，需明确决定时交负责人"}
      : pause === "policy_violation"
        ? {kind:"correct_dispatch_scope",pause_code:pause,detail:"原轮派工纠错已暂停：files只申请写入，读取用read_files；取得继续决定后固定resume退回Morgan，不新建轮次或放宽权限"}
        : pause === "invalid_intent" || pause === "invalid_report" || pause === "knowledge_reference_invalid"
          ? {kind:"correct_output",pause_code:pause,detail:"需按根契约修正答复；已有业务产物保留，不重复做整轮"}
          : pause === "budget_exhausted" || pause === "wall_clock_exhausted"
            ? {kind:"request_budget_or_time",pause_code:pause,detail:"需要明确追加次数/时限；不重置账本或另起轮次规避"}
            : result.state === "active"
              ? {kind:"ledger_active_not_liveness",pause_code:null,detail:"仅确认账本active，不证明进程存活；使用固定resume核对，禁止临时脚本/API探索"}
              : result.state === "completed"
                ? {kind:"review_delivery",pause_code:null,detail:"展示角色原始报告和限制，completed不是人工验收"}
                : {kind:"owner_decision",pause_code:pause,detail:"固定入口返回异常或待决：呈现给负责人，不代写角色结论或自行扩大排障"};
    result.recovery = action;
    if (result.state === "paused" || result.state === "active") {
      result.resume_protocol = { command: "work-loop resume", required_fields: ["spec", "approval", "note"],
        same_run: true, creates_sessions: false, replays_original_message: false };
    }
    db.exec("COMMIT");
    result.ok = true;
    return result;
  } catch {
    // Never return raw database errors, report bodies or partial counts as a valid report.
    return { ...emptyReport(), round_id: result.round_id, problem: "unreadable_ledger" };
  } finally {
    db?.close();
  }
}

/** A short human report, not a replacement for the role reports or acceptance. */
export function renderRoundReport(report: RoundReport): string {
  if (!report.ok) return `轮末汇总未取得：${report.problem}。没有修改任务状态或签署验收。\n`;
  const state = { completed: "已完成", paused: "已暂停", active: "执行中", failed: "失败", unknown: "未知" }[report.state];
  return [
    `轮次 ${report.round_id}：运行状态${state}。这是账本统计，不是人工验收。`,
    `运行标识：${report.run_id}`,
    `派发 ${report.dispatches.total} 次：完成 ${report.dispatches.completed}，失败 ${report.dispatches.failed}，被拒 ${report.dispatches.rejected}，结果未收敛 ${report.dispatches.unresolved}。`,
    `逻辑派发预算：已消耗 ${report.budget!.consumed} / ${report.budget!.total}，预留 ${report.budget!.reserved}；不等于 token 或套餐扣量。`,
    `角色报告 ${report.reports.total} 份：建设者交付 ${report.reports.builder_delivered}，监督者通过 ${report.reports.guardian_approved}，其他或未知 ${report.reports.unknown}。`,
    `接续提示：${report.recovery.detail}`,
    `编排决定 ${report.intents} 条。成果质量、写入范围、进程退出和安全扫描须结合各自证据核对。`,
    "本命令不修改任务账本、审批记录或业务文件，不重新运行验证命令。",
    "",
  ].join("\n");
}

export interface RoundClosure {
  report: RoundReport;
  file: string | null;
  problem: "closure_write_failed" | null;
}

/** Called by the standard run/resume command AFTER the runner has stopped its children. */
export function writeRoundClosure(specFile: string, expectedDigest: string | null): RoundClosure {
  let report = emptyReport();
  try {
    const spec = readRoundSpec(specFile);
    if (!expectedDigest || packageDigest(spec, specFile) !== expectedDigest) throw new Error("changed materials");
    const dir = resolveRoundPaths(spec).evidenceDir;
    report = readRoundReport({ specFile });
    if (packageDigest(spec, specFile) !== expectedDigest) throw new Error("changed materials");
    if (!verifyRootChain(dir).ok) throw new Error("unusable evidence directory");
    const file = writeEvidenceFile({
      dir, name: `${spec.run_id}-closure-${randomUUID()}.json`,
      payload: { schema: "maef.round-closure/1", report, text: renderRoundReport(report) },
    });
    return { report, file, problem: null };
  } catch { return { report, file: null, problem: "closure_write_failed" }; }
}
