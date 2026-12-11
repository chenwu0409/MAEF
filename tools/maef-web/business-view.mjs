/** Read-only Web projection. Never a second task ledger or an approval authority. */
import { statSync } from "node:fs";
import { createHash } from "node:crypto";
import { escapeHtml } from "./web-format.mjs";

const ROLES = ["orchestrator", "builder", "guardian"];
const LABELS = { orchestrator: "Morgan", builder: "Leo", guardian: "Claire" };
const IN_FLIGHT = new Set(["prepared", "sending", "sent", "unknown"]);
function body(value) {
  try { const v = typeof value === "string" ? JSON.parse(value) : value; return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
  catch { return {}; }
}
function summary(value, max = 260) {
  return String(value ?? "").replace(/(?:bearer\s+)[A-Za-z0-9._~+\/-]+/gi, "Bearer [已隐藏]")
    .replace(/((?:api[_-]?key|password|token|secret|密码|口令)\s*[=:：]\s*)[^\s,;，；]+/gi, "$1[已隐藏]")
    .replace(/\s+/g, " ").trim().slice(0, max);
}
const hash = value => createHash("sha256").update(value).digest("hex").slice(0, 16);
const stamp = file => { try { const s = statSync(file); return `${s.size}:${s.mtimeMs}`; } catch { return "missing"; } };
const cache = new Map();
/** Work is observed assistant-message time, attributed by exact input key and session. */
export function readDispatchWorkTimes(file, dispatches, Database) {
  if (!file) return {};
  let db;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    return db.transaction(() => {
      const result = {}, sessions = new Map();
      for (const d of dispatches) {
        if (!sessions.has(d.target_session_id)) sessions.set(d.target_session_id,
          db.prepare("SELECT id, type, seq, time_created, time_updated FROM session_message WHERE session_id = ? ORDER BY seq").all(d.target_session_id));
        const rows = sessions.get(d.target_session_id), start = rows.findIndex(r => r.id === d.message_key && r.type === "user");
        if (start < 0) { result[d.dispatch_id] = null; continue; }
        const intervals = [];
        for (const row of rows.slice(start + 1)) {
          if (row.type === "user") break;
          if (row.type !== "assistant") continue;
          const from = Number(row.time_created), to = Number(row.time_updated);
          if (typeof row.time_created !== "number" || typeof row.time_updated !== "number" || !Number.isFinite(from) || !Number.isFinite(to) || to < from) { result[d.dispatch_id] = null; break; }
          intervals.push([from, to]);
        }
        if (result[d.dispatch_id] === null) continue;
        intervals.sort((a, b) => a[0] - b[0]);
        let total = 0, end = -Infinity;
        for (const [from, to] of intervals) { total += Math.max(0, to - Math.max(from, end)); end = Math.max(end, to); }
        result[d.dispatch_id] = total;
      }
      return result;
    })();
  } catch { return {}; }
  finally { db?.close(); }
}
function workFor(dispatches, role, workTimes) {
  const own = dispatches.filter(d => d.target_role === role);
  if (!own.length) return 0;
  if (!own.every(d => typeof workTimes[d.dispatch_id] === "number")) return null;
  return own.reduce((n, d) => n + workTimes[d.dispatch_id], 0);
}
/** Snapshot each database in a read transaction, including WAL changes in the cache key. */
export function readBusinessLedgers(rounds, Database) {
  const alive = new Set(rounds.map(r => r.ledger));
  for (const key of cache.keys()) if (!alive.has(key)) cache.delete(key);
  return rounds.map(round => {
    const version = `${stamp(round.ledger)}:${stamp(`${round.ledger}-wal`)}:${stamp(round.instance)}:${stamp(`${round.instance}-wal`)}`;
    const hit = cache.get(round.ledger);
    if (hit?.version === version) return { ...hit.record, round: round.name };
    let db;
    try {
      db = new Database(round.ledger, { readonly: true, fileMustExist: true });
      const ledger = db.transaction(() => {
        const rows = table => db.prepare(`SELECT * FROM ${table}`).all();
        const runs = rows("work_loop_runs");
        if (runs.length !== 1) throw new Error("ambiguous run ledger");
        return { run: runs[0], dispatches: rows("work_loop_dispatches"),
          intents: rows("work_loop_intents"), reports: rows("work_loop_reports"), events: db.prepare("SELECT run_id, kind, detail FROM work_loop_events WHERE kind IN ('intent.accepted','report.accepted')").all() };
      })();
      const record = { ledger, workTimes: readDispatchWorkTimes(round.instance, ledger.dispatches, Database), error: null };
      cache.set(round.ledger, { version, record });
      return { ...record, round: round.name };
    } catch { return { round: round.name, ledger: null, error: "账本暂不可读" }; }
    finally { db?.close(); }
  });
}

function projectKey(run) { return run.project_dir || (run.project_ref ? `ref:${run.project_ref}` : `unknown:${run.run_id}`); }
function projectIdentity(run) { return String(projectKey(run)).replace(/\\/g, "/").replace(/\/$/, "").toLowerCase(); }
function inputText(run) {
  const raw = String(run.task_input ?? "");
  const marker = "## 原始需求（任务资料，不扩展已有授权）";
  return raw.includes(marker) ? raw.slice(raw.indexOf(marker) + marker.length).trim() : raw;
}
function runView(record, current) {
  const { ledger, round, workTimes = {} } = record;
  const run = ledger.run;
  const dispatches = ledger.dispatches.filter(d => d.run_id === run.run_id).sort((a, b) => a.seq - b.seq);
  const accepted = new Set(ledger.events.filter(e => e.run_id === run.run_id && e.kind === "intent.accepted").map(e => body(e.detail).intent_id));
  const acceptedReports = new Set(ledger.events.filter(e => e.run_id === run.run_id && e.kind === "report.accepted").map(e => body(e.detail).report_id));
  const intents = new Map(ledger.intents.filter(i => i.run_id === run.run_id && accepted.has(i.intent_id)).map(i => [i.intent_id, body(i.body)]));
  const reports = ledger.reports.filter(r => r.run_id === run.run_id && acceptedReports.has(r.report_id));
  const requirementId = `req-${hash(`${projectIdentity(run)}:${run.run_id}`)}`;
  const tasks = [], reportToTask = new Map(), taskByDispatch = new Map();
  let unlinkedReviews = 0;
  const reportFor = d => reports.find(r => r.dispatch_id === d.dispatch_id && r.role === d.target_role);
  for (const d of dispatches) {
    if (d.source !== "orchestrator" || !["builder", "guardian"].includes(d.target_role)) continue;
    const env = body(d.body);
    if (env.kind !== "assignment" || env.dispatch_id !== d.dispatch_id || env.run_id !== run.run_id || env.task_ref !== run.task_ref || env.target_role !== d.target_role) continue;
    const control = dispatches.filter(c => c.seq < d.seq && c.target_role === "orchestrator" && c.intent_ref).at(-1);
    const intent = intents.get(control?.intent_ref);
    if (!intent || intent.instruction !== env.instruction || intent.decision !== "dispatch" || intent.target_role !== d.target_role || intent.run_id !== run.run_id || intent.task_ref !== run.task_ref) continue;
    const refs = Array.isArray(env.prior_reports) ? env.prior_reports : [];
    const linked = [...new Set(refs.map(ref => reportToTask.get(ref)).filter(Boolean))];
    let task;
    if (d.target_role === "builder") {
      // A rework is the same task only when the protocol explicitly cites its prior report.
      task = linked.length === 1 ? linked[0] : null;
      if (!task) {
        task = { id: `task-${d.dispatch_id}`, requirementId, ref: run.task_ref, name: summary(intent.instruction, 48), summary: summary(intent.instruction),
          approval: "宿主契约校验放行（非人工审批）", approvalEvidence: control.intent_ref, assignments: [], controlDispatches: [],
          builder: null, guardian: null, status: "编码中", roles: {}, round, runId: run.run_id };
        tasks.push(task);
      }
      task.builder = { dispatch: d, report: reportFor(d) };
      // A fresh revision invalidates an earlier review for the display as well.
      task.guardian = null;
    } else {
      if (linked.length !== 1) { unlinkedReviews++; continue; }
      task = linked[0];
      task.guardian = { dispatch: d, report: reportFor(d) };
    }
    task.assignments.push(d.dispatch_id); task.controlDispatches.push(control.dispatch_id); taskByDispatch.set(d.dispatch_id, task);
    const report = reportFor(d); if (report) reportToTask.set(report.report_id, task);
  }
  const active = dispatches.filter(d => IN_FLIGHT.has(d.status)).at(-1);
  const summarized = [...intents.values()].some(i => i.decision === "summarize");
  for (const task of tasks) {
    for (const control of dispatches.filter(d => d.target_role === "orchestrator")) {
      const refs = body(control.body).prior_reports;
      if (!Array.isArray(refs)) continue;
      const linked = [...new Set(refs.map(ref => reportToTask.get(ref)).filter(Boolean))];
      if (linked.length === 1 && linked[0] === task) task.controlDispatches.push(control.dispatch_id);
    }
    const related = dispatches.filter(d => task.assignments.includes(d.dispatch_id) || task.controlDispatches.includes(d.dispatch_id));
    const b = task.builder, g = task.guardian;
    const bo = body(b?.report?.body).outcome, go = body(g?.report?.body).outcome;
    if (go === "approved" && run.state === "completed" && summarized) task.status = "已完成（团队流程）";
    else if (go === "approved") task.status = "待 Morgan 收口";
    else if (g?.report) task.status = ["blocked", "failed"].includes(go) ? "验证受阻" : "待返工";
    else if (g) task.status = "验证中";
    else if (bo === "delivered") task.status = "待验证";
    else if (b?.report) task.status = "交付受阻";
    else task.status = b?.dispatch.status === "prepared" ? "待编码（已放行）" : b?.dispatch.status === "unknown" ? "执行结果待核对" : b?.dispatch.status === "completed" ? "交付证据待核实" : "编码中";
    if (run.state === "paused" && !task.status.startsWith("已完成")) task.status = `已暂停（${task.status}）`;
    if (run.state === "failed") task.status = "失败";
    const activeRefs = active ? body(active.body).prior_reports : [];
    const relevant = active && (taskByDispatch.get(active.dispatch_id) === task || (active.target_role === "orchestrator" && Array.isArray(activeRefs) && activeRefs.some(ref => reportToTask.get(ref) === task)));
    for (const role of ROLES) {
      const assigned = role === "builder" ? b : role === "guardian" ? g : null;
      let phase = role === "orchestrator" ? (run.state === "completed" ? "已收口" : "协调中")
        : assigned?.report ? (role === "guardian" ? (go === "approved" ? "验证通过" : "验证未通过") : "已交付")
          : assigned ? (role === "builder" ? "等待执行" : "等待验证") : "未参与该任务";
      if (relevant && active.target_role === role) phase = active.status === "prepared" ? "等待执行" : active.status === "unknown" ? "执行结果待核对" : (role === "orchestrator" ? "分析／决策中" : role === "builder" ? "编码中" : "验证中");
      if (run.state === "paused" && phase !== "未参与该任务") phase = `已暂停 · ${phase}`;
      task.roles[role] = { name: LABELS[role], phase, active: Boolean(relevant && active.target_role === role && active.status === "sent" && run.state === "active" && (run.run_id === current?.runId && current?.alive === true)), workMs: workFor(related, role, workTimes), session: sessionState(role, run, current) };
    }
    // Do not leak complete instruction or report bodies through this new endpoint.
    delete task.builder; delete task.guardian;
  }
  const raw = inputText(run);
  let status = run.state === "paused" ? "已暂停" : run.state === "failed" ? "失败" : "设计中";
  if (tasks.length && tasks.every(t => t.status === "已完成（团队流程）")) status = "已完成（团队流程，人工验收未核实）";
  else if (run.state === "active") status = tasks.some(t => t.status.includes("验证")) ? "验证中" : tasks.length ? "编码中" : "设计中";
  else if (run.state === "completed") status = "流程已结束，任务完成证据不全";
  const roles = Object.fromEntries(ROLES.map(role => [role, { name: LABELS[role],
    phase: run.state === "paused" ? "已暂停" : tasks.at(-1)?.roles[role]?.phase ?? (run.state === "completed" ? "已结束（无可核实任务）" : role === "orchestrator" ? "分析／设计" : "待分工"),
    active: Boolean(active?.target_role === role && active.status === "sent" && run.state === "active" && (run.run_id === current?.runId && current?.alive === true)),
    workMs: workFor(dispatches, role, workTimes), session: sessionState(role, run, current) }]));
  return { id: requirementId, ref: run.task_ref, round, runId: run.run_id, name: summary(raw, 48), summary: summary(raw),
    inputKnown: raw.trim().length > 0, status, roles, tasks, unlinkedReviews,
    planSummary: summary([...intents.values()][0]?.reason, 700),
    approval: "任务放行由宿主校验证据确认；人工审批状态未登记", source: "work_loop_runs.task_input" };
}
function sessionState(role, run, current) {
  if (run.run_id !== current?.runId) return "历史记录（非实时会话）";
  const s = current.sessions?.find(s => s.role === role);
  if (!s) return "会话状态未知";
  // A round that is over has no live session, whatever the session
  // record says about being busy.
  if (["completed", "paused", "failed", "aborted", "cancelled"].includes(run.state)) return "本轮已结束";
  if (current.alive === false) return "实例已停止";
  if (s.busy && (!s.idle || s.idle < s.busy)) return "会话工作中";
  return "会话空闲（不等于任务完成）";
}
/**
 * The two tables of the round that is selected.
 *
 * The owner ruled on 2026-12-04: the requirement and task tables show
 * the round that is selected in the picker, and only that round. The
 * rounds before it each have their own tables when they are selected.
 * Before that, one table mixed fourteen rounds, so a row could not be
 * traced back to the round it came from, and the headline counted the
 * rounds as if they were requirements.
 */
export function buildBusinessOverview(records, selectedRun, current = null) {
  const selected = records.find(r => r.ledger?.run?.run_id === selectedRun);
  if (!selected) {
    return {
      available: false,
      requirements: [],
      inputCount: 0,
      taskCount: 0,
      unknownInputs: 0,
      unavailableRounds: records.filter(r => !r.ledger).length,
    };
  }
  const requirements = [runView(selected, current)];
  const known = requirements.filter(r => r.inputKnown);
  // The headline counts requirement packages, not rounds: the same
  // package entered twice is one package.
  const packages = new Set(known.map(r => r.ref));
  return {
    available: true,
    selectedRun,
    round: selected.round,
    project: summary(selected.ledger?.run?.project_dir || selected.ledger?.run?.project_ref),
    requirements,
    inputCount: packages.size,
    unknownInputs: requirements.length - known.length,
    taskCount: requirements.reduce((n, r) => n + r.tasks.length, 0),
    unavailableRounds: records.filter(r => !r.ledger).length,
    note:
      "只显示当前选中的这一轮：需求按这一轮实际传入的需求包计数，不自动拆句，同一需求包重复输入只算一个。任务仅统计 Morgan 派给 Leo 且宿主契约校验放行的工单，Claire 的复核不另算一条开发任务。人工审批／验收未登记就不认定通过。",
  };
}
/** Self-contained two-table renderer. Relation IDs are stable, never inferred from row order. */
export function renderBusinessOverview(view) {
  const esc = escapeHtml;
  const names = ["orchestrator", "builder", "guardian"];
  const duration = ms => {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "时长未知";
    const n = Math.floor(ms / 1000), pad = v => String(v).padStart(2, "0");
    return `${pad(Math.floor(n / 3600))}:${pad(Math.floor(n / 60) % 60)}:${pad(n % 60)}`;
  };
  const agents = roles => names.map(r => {
    const role = roles?.[r];
    return `<td class="${role?.active ? "business-working" : "business-idle"}">${esc(role?.phase ?? "未知")}（${duration(role?.workMs)}）<div class="tiny muted">${esc(role?.session ?? "会话状态未知")}</div></td>`;
  }).join("");
  const status = item => `<td class="${names.some(r => item.roles?.[r]?.active) ? "business-working" : "business-idle"}">${esc(item.status)}</td>`;
  const head = task => `<thead><tr><th>序号</th><th>编号</th>${task ? "<th>关联需求编号</th>" : ""}<th>轮次</th><th>${task ? "任务" : "需求"}名</th><th>${task ? "任务" : "需求"}详情</th><th>目前状态</th><th>Morgan 状态（工作时长）</th><th>Leo 状态（工作时长）</th><th>Claire 状态（工作时长）</th></tr></thead>`;
  let html = '<section class="card business-overview"><style>.business-overview .business-working{color:#ff6464;font-weight:600}.business-overview .business-idle{color:#939ba5}.business-table-scroll{overflow-x:auto}.business-overview table{width:100%;min-width:1150px;border-collapse:collapse}.business-overview td,.business-overview th{vertical-align:top;white-space:normal;overflow-wrap:anywhere;min-width:85px}.business-overview td:nth-child(2){font-size:12px}.business-overview .business-details{min-width:240px;max-width:420px}</style>';
  if (!view?.available) return html + '<h2>业务需求与任务</h2>当前项目关联数据暂不可读。</section>';
  html += `<h2>需求清单（${esc(view.inputCount)} 条已确认输入 · ${esc(view.round ?? "当前轮次")}）</h2><p class="tiny muted">${esc(view.note)} 时长为对应派发的助手消息活动区间之和，不含消息间空闲；缺记录显示未知。红色＝正在进行，灰色＝空闲／未进行。</p>`;
  if (view.unknownInputs || view.unavailableRounds) html += `<p class="warn">${esc(view.unknownInputs)} 份需求正文缺失，${esc(view.unavailableRounds)} 轮账本不可读，未知项不计入已确认数量。</p>`;
  html += '<div class="business-table-scroll"><table aria-label="需求清单">' + head(false) + '<tbody>';
  for (const [i, req] of view.requirements.entries()) {
    html += `<tr id="business-${esc(req.id)}"><td>${i + 1}</td><td>${esc(req.id)}<div class="tiny muted">${esc(req.ref)}</div></td><td class="tiny muted">${esc(req.round)}</td><td>${esc(req.name || req.ref)}</td><td class="business-details">${esc(req.summary || "需求正文未留存")}${req.planSummary ? `<details><summary>Morgan 方案说明</summary>${esc(req.planSummary)}</details>` : ""}<div class="tiny muted">${esc(req.approval)}</div></td>${status(req)}${agents(req.roles)}</tr>`;
  }
  if (!view.requirements.length) html += '<tr><td colspan="9">尚无可核实需求记录</td></tr>';
  html += '</tbody></table></div>';
  html += `<h2>任务清单（${esc(view.taskCount)} 条已放行开发任务 · ${esc(view.round ?? "当前轮次")}）</h2><div class="business-table-scroll"><table aria-label="任务清单">${head(true)}<tbody>`;
  let n = 0;
  for (const req of view.requirements) {
    for (const task of req.tasks) {
      html += `<tr><td>${++n}</td><td>${esc(task.id)}</td><td><a href="#business-${esc(task.requirementId)}">${esc(task.requirementId)}</a></td><td class="tiny muted">${esc(task.round ?? req.round)}</td><td>${esc(task.name || task.ref)}</td><td class="business-details">${esc(task.summary)}<div class="tiny muted">${esc(task.approval)} · ${esc(task.approvalEvidence)}</div></td>${status(task)}${agents(task.roles)}</tr>`;
    }
  }
  if (!n) html += '<tr><td colspan="10">尚无可核实的开发工单；计划文字不自动算已批准任务。</td></tr>';
  html += '</tbody></table></div>';
  const unlinked = view.requirements.reduce((n, r) => n + r.unlinkedReviews, 0);
  if (unlinked) html += `<p class="warn">${esc(unlinked)} 条复核派发缺少唯一任务关联，未猜测归属。</p>`;
  return html + '</section>';
}
