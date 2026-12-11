/**
 * The continuation package of a Build session.
 *
 * A long Build session is compacted more than once, and after every
 * compaction the facts that matter are the ones that are hardest to
 * recover: what the task is, which authorization was actually in force,
 * what is already done, what is verified, what blocks the work, and what
 * must not be sent again.
 *
 * This module writes that package from the records that already exist. It
 * is derived material: it points at the authority of every fact and it
 * never becomes a second ledger. A fact that is missing from the records
 * is missing from the package too, and the package says so instead of
 * inventing it.
 *
 * The package names the facts that a continuation has to verify again:
 * the source may have changed, the permissions and the state of a run are
 * not facts of a file, and an effect whose outcome is unknown is not
 * replayed because the package mentions it.
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readBuildContext, type AcEntry, type RiskEntry, type SourceRef, type TaskEntry } from "./build-context.js";
import { readBuildGate } from "./build-gate.js";
import type { ContextPayloadSummary } from "./context-payload.js";
import { readRoundSpec, resolveRoundPaths } from "../../maef-runner/dist/round-spec.js";

/** One file of the work, with the digest that says which version it was. */
export interface ChangedFile {
  readonly path: string;
  readonly exists: boolean;
  readonly bytes: number | null;
  readonly sha256: string | null;
  /**
   * How much of the file changed, in lines.
   *
   * A continuation that needs the change does not need the file: the
   * number says how big the change is, so that the reader can ask for the
   * lines and not for the whole file.
   */
  readonly changed_lines: number | null;
}

export interface AuthorizationRef {
  /** The profile of the standing grant, when the work runs under one. */
  readonly profile_id: string | null;
  readonly decided_on: string | null;
  readonly approved_at: string | null;
  readonly approval_record: string | null;
  readonly approval_source: string | null;
  readonly amendments: number;
  /** The commands and the write faces that were in force, when a round was frozen. */
  readonly role_commands: Readonly<Record<string, number>>;
  readonly role_write: Readonly<Record<string, readonly string[]>>;
  readonly source: SourceRef | null;
}

export interface VerificationRef {
  readonly conclusion: "pass" | "fail" | "unknown";
  readonly gates: Readonly<Record<string, string>>;
  readonly failures: readonly { gate: string; exit_code: number | null; log_path: string | null }[];
  readonly evidence_dir: string | null;
  readonly source_unchanged: boolean | null;
}

/** The dispatches of a round that did not converge. */
export interface MessageKeyRef {
  readonly message_key: string;
  readonly role: string;
  readonly status: string;
  /** True when the outcome of the dispatch is not known. */
  readonly outcome_unknown: boolean;
}

/**
 * What the continuation does to the constraints.
 *
 * A continuation has to know whether it may continue at all: the
 * acceptance entries of the card still bind it, the risks of the card are
 * still open, a decision of the owner is still a decision of the owner, and
 * an effect whose outcome is unknown is not a fact that may be replayed.
 */
export interface ConstraintImpact {
  readonly ac_ids: readonly string[];
  readonly risk_ids: readonly string[];
  /** The risks that wait for a decision of the owner. */
  readonly owner_decision_risk_ids: readonly string[];
  /** The dispatches whose outcome is not known. */
  readonly unknown_effects: number;
  /** True when the continuation needs something that only the owner can give. */
  readonly needs_owner_decision: boolean;
  readonly note: string;
}

export interface BuildHandoff {
  readonly schema: "maef.build-handoff/1";
  readonly ok: boolean;
  readonly problem: "missing_context" | "invalid_spec" | "unreadable_ledger" | null;
  readonly generated_at: string;
  readonly project_dir: string;
  readonly goal: string;
  readonly task: TaskEntry | null;
  readonly acs: readonly AcEntry[];
  readonly risks: readonly RiskEntry[];
  readonly authorization: AuthorizationRef;
  readonly completed: readonly string[];
  readonly changed_files: readonly ChangedFile[];
  readonly verification: VerificationRef | null;
  readonly blockers: readonly string[];
  readonly next_steps: readonly string[];
  readonly message_keys: readonly MessageKeyRef[];
  /** What the continuation does to the constraints. */
  readonly constraint_impact: ConstraintImpact;
  /** The payload of the window, when the caller named a session. */
  readonly payload: ContextPayloadSummary | null;
  /** The facts a continuation has to verify again, and not take from here. */
  readonly must_reverify: readonly string[];
  readonly sources: readonly SourceRef[];
  readonly note: string;
}

const STANDING_GRANT = "templates/rounds/standing-grants.json";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
}

function sourceOf(projectDir: string, relative: string): SourceRef | null {
  const file = join(projectDir, relative);
  try {
    const bytes = statSync(file).size;
    const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
    return { path: relative, bytes, sha256 };
  } catch {
    return null;
  }
}

/** The standing grant that the work runs under, and the scope of a frozen round. */
function readAuthorization(projectDir: string, specFile?: string): AuthorizationRef {
  const roleCommands: Record<string, number> = {};
  const roleWrite: Record<string, readonly string[]> = {};
  let profileId: string | null = null;
  let decidedOn: string | null = null;
  let approvedAt: string | null = null;
  let approvalRecord: string | null = null;
  let approvalSource: string | null = null;
  let amendments = 0;
  let source: SourceRef | null = null;

  const grantSource = sourceOf(projectDir, STANDING_GRANT);
  if (grantSource !== null) {
    source = grantSource;
    try {
      const grant = asRecord(JSON.parse(readFileSync(join(projectDir, STANDING_GRANT), "utf8")));
      profileId = asString(grant["profile_id"]);
      decidedOn = asString(grant["decided_on"]);
      approvedAt = asString(grant["approved_at"]);
      approvalRecord = asString(grant["approval_record"]);
      approvalSource = asString(grant["approval_source"]);
      amendments = asStringArray((grant["amendments"] as unknown[] | undefined)).length;
    } catch {
      // A grant that cannot be read is reported as an unknown reference, not
      // as a grant that does not exist.
    }
  }

  if (specFile !== undefined) {
    try {
      const spec = readRoundSpec(specFile);
      for (const [role, face] of Object.entries(spec.roles)) {
        roleCommands[role] = face.commands.length;
        roleWrite[role] = [...face.write];
      }
    } catch {
      // The caller reports the invalid spec separately.
    }
  }

  return {
    profile_id: profileId,
    decided_on: decidedOn,
    approved_at: approvedAt,
    approval_record: approvalRecord,
    approval_source: approvalSource,
    amendments,
    role_commands: roleCommands,
    role_write: roleWrite,
    source,
  };
}

/** The dispatches of a round, and the ones whose outcome is not known. */
function readMessageKeys(specFile: string): { keys: MessageKeyRef[]; problem: "invalid_spec" | "unreadable_ledger" | null } {
  let dbFile: string;
  try {
    const spec = readRoundSpec(specFile);
    dbFile = resolveRoundPaths(spec).dbFile;
  } catch {
    return { keys: [], problem: "invalid_spec" };
  }
  if (!existsSync(dbFile)) return { keys: [], problem: "unreadable_ledger" };
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbFile, { readOnly: true });
    const rows = db.prepare(
      "SELECT message_key, target_role, status FROM work_loop_dispatches ORDER BY seq",
    ).all() as { message_key: string; target_role: string; status: string }[];
    const keys = rows.map((row) => ({
      message_key: String(row.message_key),
      role: String(row.target_role),
      status: String(row.status),
      outcome_unknown: !["completed", "failed", "rejected"].includes(String(row.status)),
    }));
    return { keys, problem: null };
  } catch {
    return { keys: [], problem: "unreadable_ledger" };
  } finally {
    db?.close();
  }
}

/**
 * How many lines changed in each of the files, against the repository.
 *
 * The reading is of the change, not of the file: a continuation that needs
 * the change asks for the lines and not for the whole file. The command is
 * read-only, and a repository that cannot answer leaves the number empty.
 */
function changedLineCounts(projectDir: string, paths: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  if (paths.length === 0) return counts;
  const runs: readonly (readonly string[])[] = [
    ["diff", "--numstat", "--", ...paths],
    ["diff", "--numstat", "--cached", "--", ...paths],
  ];
  for (const args of runs) {
    let output = "";
    try {
      output = execFileSync("git", [...args], {
        cwd: projectDir,
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
      });
    } catch {
      continue;
    }
    for (const line of output.split(/\r?\n/)) {
      const cells = line.split("\t");
      if (cells.length < 3) continue;
      const added = cells[0] === "-" ? 0 : Number(cells[0]);
      const removed = cells[1] === "-" ? 0 : Number(cells[1]);
      if (!Number.isFinite(added) || !Number.isFinite(removed)) continue;
      const path = cells.slice(2).join("\t");
      if (counts.has(path)) continue;
      counts.set(path, added + removed);
    }
    if (counts.size > 0) break;
  }
  return counts;
}

/** The files that the card names, with the digest of the version on disk. */
function readChangedFiles(projectDir: string, task: TaskEntry | null): ChangedFile[] {
  if (task === null) return [];
  const paths = [...new Set([...task.implementation, ...task.tests, ...task.evidence])];
  const counts = changedLineCounts(projectDir, paths);
  const files: ChangedFile[] = [];
  for (const path of paths) {
    const file = join(projectDir, path);
    try {
      const bytes = statSync(file).size;
      const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
      files.push({
        path,
        exists: true,
        bytes,
        sha256,
        changed_lines: counts.get(path) ?? null,
      });
    } catch {
      files.push({
        path,
        exists: false,
        bytes: null,
        sha256: null,
        changed_lines: counts.get(path) ?? null,
      });
    }
  }
  return files;
}

/**
 * The items that the card records as done.
 *
 * The narrative of the card is bounded, and the bound says so: a
 * continuation that reads this line must not read it as the whole history
 * of the card.
 */
function readCompleted(task: TaskEntry | null): string[] {
  if (task === null) return [];
  const done: string[] = [];
  if (task.status_note !== null) {
    done.push(
      task.status_note_truncated
        ? `${task.status_note}\n（叙述字段已截断：原文 ${task.status_note_full_chars} 字，完整原文见账本该卡）`
        : task.status_note,
    );
  }
  if (task.status === "done") done.push(`任务状态：${task.status}（验证 ${task.verification}）`);
  for (const path of task.evidence) done.push(`证据登记：${path}`);
  return done;
}

/** The blockers that the records name, without a decision of their own. */
function readBlockers(task: TaskEntry | null, risks: readonly RiskEntry[]): string[] {
  const blockers: string[] = [];
  for (const risk of risks) {
    if (risk.triage !== "owner_decision") continue;
    blockers.push(`${risk.risk_id}：待负责人裁定（${risk.triage_decision ?? "台账未写决议"}）`);
  }
  if (task !== null && task.status === "blocked") {
    blockers.push(`任务 ${task.id} 处于 blocked：${task.next_action ?? "未写下一步"}`);
  }
  return blockers;
}

/**
 * What the continuation does to the constraints.
 *
 * The acceptance entries of the card still bind the continuation, the risks
 * of the card are still open, a decision of the owner is still a decision
 * of the owner, and an effect whose outcome is unknown is not a fact that
 * may be replayed. The package says so before the work continues, because
 * a continuation that cannot see this reopens a decision that was already
 * closed.
 */
function readConstraintImpact(
  task: TaskEntry | null,
  risks: readonly RiskEntry[],
  messages: readonly MessageKeyRef[],
): ConstraintImpact {
  const ownerDecisions = risks
    .filter((risk) => risk.triage === "owner_decision")
    .map((risk) => risk.risk_id);
  const unknownEffects = messages.filter((key) => key.outcome_unknown).length;
  return {
    ac_ids: task?.ac_ids ?? [],
    risk_ids: risks.map((risk) => risk.risk_id),
    owner_decision_risk_ids: ownerDecisions,
    unknown_effects: unknownEffects,
    needs_owner_decision: ownerDecisions.length > 0 || unknownEffects > 0,
    note: "硬约束（共同底线、验收门槛、禁止动作）逐字保留；本包不改变它们。",
  };
}

/**
 * Writes the continuation package of the work.
 *
 * The package is derived from the records of the project and of the round.
 * It does not decide anything, it does not grant anything, and it does not
 * replay a dispatch whose outcome is unknown.
 */
export function buildHandoff({
  projectDir,
  taskId,
  specFile,
  goal,
  payload,
  now,
}: {
  projectDir: string;
  taskId?: string;
  specFile?: string;
  goal?: string;
  payload?: ContextPayloadSummary | null;
  now?: () => number;
}): BuildHandoff {
  const stamp = (now ?? (() => Date.now()))();
  const context = readBuildContext({ projectDir, ...(taskId === undefined ? {} : { taskId }) });
  if (!context.ok) {
    return {
      schema: "maef.build-handoff/1",
      ok: false,
      problem: "missing_context",
      generated_at: new Date(stamp).toISOString(),
      project_dir: projectDir,
      goal: goal ?? "",
      task: null,
      acs: [],
      risks: [],
      authorization: readAuthorization(projectDir, specFile),
      completed: [],
      changed_files: [],
      verification: null,
      blockers: [],
      next_steps: [],
      message_keys: [],
      constraint_impact: {
        ac_ids: [],
        risk_ids: [],
        owner_decision_risk_ids: [],
        unknown_effects: 0,
        needs_owner_decision: false,
        note: "没有取得上下文；对约束的影响未知，本包不替任何决定作答。",
      },
      payload: payload ?? null,
      must_reverify: [],
      sources: context.sources,
      note: "没有取得上下文，接续包未成形；没有修改账本、授权档或任何文档。",
    };
  }

  const gate = readBuildGate({ projectDir });
  const verification: VerificationRef | null = gate.ok
    ? {
      conclusion: gate.conclusion,
      gates: Object.fromEntries(gate.gates.map((entry) => [entry.gate, entry.status])),
      failures: gate.failures.map((entry) => ({
        gate: entry.gate,
        exit_code: entry.exit_code,
        log_path: entry.log_path,
      })),
      evidence_dir: gate.evidence_dir,
      source_unchanged: gate.integrity.source_unchanged,
    }
    : null;

  const messages = specFile === undefined
    ? { keys: [] as MessageKeyRef[], problem: null as "invalid_spec" | "unreadable_ledger" | null }
    : readMessageKeys(specFile);

  const task = context.task;
  const nextSteps: string[] = [];
  if (task?.next_action) {
    nextSteps.push(
      task.next_action_truncated
        ? `${task.next_action}\n（下一步字段已截断：原文 ${task.next_action_full_chars} 字，完整原文见账本该卡）`
        : task.next_action,
    );
  }
  for (const risk of context.risks) {
    if (risk.triage === "owner_decision") nextSteps.push(`请负责人裁定 ${risk.risk_id}`);
  }

  const mustRevalidate = [
    "源码是否变化：本包只记 digest，接续前按 digest 比对",
    "权限是否仍然有效：授权档与本轮 spec 的范围可能已被修改",
    "运行状态：账本 active 不证明进程存活，未知副作用不得自动重发",
  ];

  return {
    schema: "maef.build-handoff/1",
    ok: true,
    problem: messages.problem,
    generated_at: new Date(stamp).toISOString(),
    project_dir: projectDir,
    goal: goal ?? task?.title ?? "",
    task,
    acs: context.acs,
    risks: context.risks,
    authorization: readAuthorization(projectDir, specFile),
    completed: readCompleted(task),
    changed_files: readChangedFiles(projectDir, task),
    verification,
    blockers: readBlockers(task, context.risks),
    next_steps: nextSteps,
    message_keys: messages.keys,
    constraint_impact: readConstraintImpact(task, context.risks, messages.keys),
    payload: payload ?? null,
    must_reverify: mustRevalidate,
    sources: context.sources,
    note: "接续包是派生材料，不是新的权威账本；先读本包，只对变化或缺失的事实补查。",
  };
}

/** The package as a short text, for a session that reads one file. */
export function renderBuildHandoff(handoff: BuildHandoff): string {
  const lines: string[] = [];
  lines.push(`# Build 接续包（${handoff.generated_at}）`);
  if (!handoff.ok) {
    lines.push("");
    lines.push(`未成形：${handoff.problem}。${handoff.note}`);
    return `${lines.join("\n")}\n`;
  }
  lines.push("");
  lines.push(`目标：${handoff.goal}`);
  if (handoff.task !== null) {
    lines.push(`任务：${handoff.task.id} ${handoff.task.title}（${handoff.task.status}／验证 ${handoff.task.verification}）`);
    lines.push(`验收条目：${handoff.task.ac_ids.join("、")}`);
  }
  lines.push(`授权：${handoff.authorization.profile_id ?? "未登记"}（${handoff.authorization.decided_on ?? "无日期"}），来源 ${handoff.authorization.source?.path ?? "无"}`);
  lines.push(`验证：${handoff.verification === null ? "未取得" : handoff.verification.conclusion}`);
  if (handoff.verification !== null && handoff.verification.failures.length > 0) {
    for (const failure of handoff.verification.failures) {
      lines.push(`  失败：${failure.gate}（exit ${failure.exit_code ?? "null"}）日志 ${failure.log_path ?? "无"}`);
    }
  }
  lines.push("");
  lines.push("已完成：");
  for (const item of handoff.completed) lines.push(`  - ${item}`);
  if (handoff.changed_files.length > 0) {
    lines.push("改动过的文件（要改动就问这若干行，不要整读文件）：");
    for (const file of handoff.changed_files) {
      lines.push(
        `  - ${file.path}：${file.exists === true ? `在，${file.bytes} 字` : "不在"}`
        + `，改动 ${file.changed_lines === null ? "未知" : `${file.changed_lines} 行`}`,
      );
    }
  }
  lines.push("");
  lines.push("对约束的影响：");
  lines.push(`  - ${handoff.constraint_impact.note}`);
  lines.push(
    `  - 本卡验收条目：${handoff.constraint_impact.ac_ids.length > 0 ? handoff.constraint_impact.ac_ids.join("、") : "无"}`,
  );
  if (handoff.constraint_impact.owner_decision_risk_ids.length > 0) {
    lines.push(`  - 仍待负责人裁定：${handoff.constraint_impact.owner_decision_risk_ids.join("、")}`);
  }
  lines.push(
    `  - 结果未收敛的派发：${handoff.constraint_impact.unknown_effects} 个`
    + `；需要负责人决定：${handoff.constraint_impact.needs_owner_decision ? "是" : "否"}`,
  );
  if (handoff.payload !== null) {
    lines.push("");
    lines.push(
      `载荷：占用 ${handoff.payload.occupancy_pct === null ? "unknown" : `${handoff.payload.occupancy_pct.toFixed(1)}%`}`
      + `（${handoff.payload.peak_request_tokens ?? 0} token）；水位 ${handoff.payload.band} → ${handoff.payload.action}`,
    );
  }
  lines.push("");
  lines.push("阻塞：");
  if (handoff.blockers.length === 0) lines.push("  - 无记录在案的阻塞");
  for (const item of handoff.blockers) lines.push(`  - ${item}`);
  lines.push("");
  lines.push("下一步：");
  if (handoff.next_steps.length === 0) lines.push("  - 记录里没有下一步");
  for (const item of handoff.next_steps) lines.push(`  - ${item}`);
  if (handoff.message_keys.length > 0) {
    lines.push("");
    lines.push("原消息键（outcome_unknown 为真者不得自动重发）：");
    for (const key of handoff.message_keys) {
      lines.push(`  - ${key.message_key} ${key.role} ${key.status}${key.outcome_unknown ? "（结果未收敛）" : ""}`);
    }
  }
  lines.push("");
  lines.push("接续前须重新核验：");
  for (const item of handoff.must_reverify) lines.push(`  - ${item}`);
  lines.push(handoff.note);
  return `${lines.join("\n")}\n`;
}
