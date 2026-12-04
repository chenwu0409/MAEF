import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
// JS module is also imported by the standalone Web panel, without a runtime build step.
import { buildBusinessOverview, readBusinessLedgers, readDispatchWorkTimes, renderBusinessOverview } from "../../tools/maef-web/business-view.mjs";
const Database = createRequire(import.meta.url)("better-sqlite3");

function fixture({ state = "active", stage = "design", review = "approved" } = {}) {
  const run = { run_id: "run-web-1", task_ref: "BUS-01", project_dir: "F:/business", state, task_input: "做一个订单查询页面" };
  const dispatches: Record<string, unknown>[] = [], intents: Record<string, unknown>[] = [], reports: Record<string, unknown>[] = [], events: Record<string, unknown>[] = [];
  let seq = 0;
  function assignment(role: string, refs: string[] = [], outcome?: string) {
    const n = ++seq; const intentId = `intent-${n}`; const controlId = `control-${n}`; const id = `dispatch-${n}`;
    const instruction = role === "builder" ? "实现订单查询并自测" : "独立验证订单查询与权限边界";
    const intent = { decision: "dispatch", target_role: role, instruction, run_id: run.run_id, task_ref: run.task_ref, reason: "先实现，再独立验证" };
    intents.push({ run_id: run.run_id, intent_id: intentId, dispatch_id: controlId, body: JSON.stringify(intent) });
    dispatches.push({ run_id: run.run_id, seq: n * 2 - 1, dispatch_id: controlId, target_role: "orchestrator", intent_ref: intentId, status: "completed" });
    dispatches.push({ run_id: run.run_id, seq: n * 2, source: "orchestrator", target_role: role, dispatch_id: id, status: outcome ? "completed" : "sent",
      body: JSON.stringify({ kind: "assignment", dispatch_id: id, run_id: run.run_id, task_ref: run.task_ref, target_role: role, instruction, prior_reports: refs }) });
    events.push({ run_id: run.run_id, kind: "intent.accepted", detail: JSON.stringify({ intent_id: intentId, dispatch_id: controlId }) });
    if (outcome) {
      const reportId = `report-${n}`;
      reports.push({ run_id: run.run_id, report_id: reportId, dispatch_id: id, role, body: JSON.stringify({ outcome }) });
      events.push({ run_id: run.run_id, kind: "report.accepted", detail: JSON.stringify({ report_id: reportId }) });
      return reportId;
    }
    return "";
  }
  if (stage !== "design") {
    const b = assignment("builder", [], ["validation", "done", "delivered"].includes(stage) ? "delivered" : undefined);
    if (["validation", "done"].includes(stage)) assignment("guardian", [b], stage === "done" ? review : undefined);
  }
  if (state === "completed") {
    intents.push({ run_id: run.run_id, intent_id: "summary", body: JSON.stringify({ decision: "summarize" }) });
    events.push({ run_id: run.run_id, kind: "intent.accepted", detail: JSON.stringify({ intent_id: "summary" }) });
  }
  const record = { round: "round-web", workTimes: {} as Record<string, number | null>, ledger: { run, dispatches, intents, reports, events } };
  return { record, assignment, view: () => buildBusinessOverview([record], run.run_id, { runId: run.run_id, alive: false, sessions: [{ role: "builder" }] }) };
}

describe("Web business requirement/task hierarchy (read only)", () => {
  it.each([['design', '设计中', 0], ['coding', '编码中', 1], ['validation', '验证中', 1]])("projects %s without treating review as another development task", (stage, status, count) => {
    const f = fixture({ stage }); const v = f.view();
    expect(v.inputCount).toBe(1); expect(v.taskCount).toBe(count); expect(v.requirements[0].status).toBe(status);
    if (count) expect(v.requirements[0].tasks[0].requirementId).toBe(v.requirements[0].id);
  });
  it("requires independent approval and run completion for done, never inventing human acceptance", () => {
    const v = fixture({ state: "completed", stage: "done" }).view();
    expect(v.taskCount).toBe(1); expect(v.requirements[0].tasks[0].status).toContain("已完成");
    expect(v.requirements[0].status).toContain("人工验收未核实");
    expect(fixture({ state: "completed", stage: "delivered" }).view().requirements[0].status).toContain("证据不全");
    expect(fixture({ state: "completed", stage: "done", review: "blocked" }).view().requirements[0].tasks[0].status).toBe("验证受阻");
  });
  it("shows each role's item status separately from session availability", () => {
    const task = fixture({ stage: "validation" }).view().requirements[0].tasks[0];
    expect(task.roles.builder.phase).toBe("已交付"); expect(task.roles.guardian.phase).toBe("验证中");
    expect(task.roles.builder.session).toBe("实例已停止");
    expect(Object.keys(task.roles)).toHaveLength(3);
  });
  it("shows paused work and unknown input rather than claiming zero business requirements", () => {
    const f = fixture({ state: "paused", stage: "coding" }); f.record.ledger.run.task_input = "";
    const v = f.view(); expect(v.inputCount).toBe(0); expect(v.unknownInputs).toBe(1);
    expect(v.requirements[0].status).toBe("已暂停"); expect(v.requirements[0].tasks[0].status).toContain("已暂停");
  });
  it("shows only the round that is selected, and keeps the other rounds out of it", () => {
    const a = fixture(); const b = fixture(); b.record.ledger.run = { ...b.record.ledger.run, run_id: "other-run" };
    const other = fixture(); other.record.ledger.run = { ...other.record.ledger.run, run_id: "foreign", project_dir: "F:/other" };
    const v = buildBusinessOverview([a.record, b.record, other.record], a.record.ledger.run.run_id);
    // The owner ruled on 2026-12-04: the two tables are the round that
    // is selected. The other rounds of the project are not mixed into
    // it, and a row can be traced back to the round it came from.
    expect(v.requirements).toHaveLength(1);
    expect(v.requirements[0].round).toBe("round-web");
    expect(v.inputCount).toBe(1);
  });
  it("counts requirement packages, not rounds, in the headline", () => {
    const a = fixture(); const b = fixture(); b.record.ledger.run = { ...b.record.ledger.run, run_id: "other-run" };
    const v = buildBusinessOverview([a.record, b.record], a.record.ledger.run.run_id);
    // The same package entered twice is one package: the headline never
    // reports a round as if it were a requirement.
    expect(v.inputCount).toBe(1);
    expect(v.requirements).toHaveLength(1);
    expect(renderBusinessOverview(v)).toContain("只显示当前选中的这一轮");
  });
  it("puts the round on every row of the two tables", () => {
    const html = renderBusinessOverview(fixture({ stage: "coding" }).view());
    expect(html).toContain("轮次");
    expect(html).toContain("round-web");
  });
  it("does not call a finished round a live session", () => {
    const v = fixture({ state: "completed", stage: "done" }).view();
    expect(v.requirements[0].roles.builder.session).toBe("本轮已结束");
  });
  it("does not turn an unaccepted or mismatched decision into an approved task", () => {
    const f = fixture({ stage: "coding" }); f.record.ledger.events.length = 0; expect(f.view().taskCount).toBe(0);
    const g = fixture({ stage: "coding" }); const env = JSON.parse(g.record.ledger.dispatches[1]!.body as string); env.task_ref = "another-task";
    g.record.ledger.dispatches[1].body = JSON.stringify(env); expect(g.view().taskCount).toBe(0);
  });
  it("merges an explicitly linked rework and refuses ambiguous/unlinked reviews", () => {
    const f = fixture({ stage: "done", review: "blocked" }); f.assignment("builder", ["report-2"]);
    expect(f.view().taskCount).toBe(1); expect(f.view().requirements[0].tasks[0].status).toBe("编码中");
    const g = fixture({ stage: "coding" }); g.assignment("guardian", ["missing-report"]);
    expect(g.view().requirements[0].unlinkedReviews).toBe(1);
  });
  it("escapes data in the Web renderer and bounds summaries", () => {
    const f = fixture(); f.record.ledger.run.task_input = '<img src=x onerror="alert(1)"> api_key=secret-value';
    const html = renderBusinessOverview(f.view()); expect(html).not.toContain("<img"); expect(html).toContain("&lt;img");
    expect(html).not.toContain("secret-value"); expect(html).toContain("[已隐藏]");
  });
  it("reads a real SQLite snapshot without modifying its bytes, and sees updates after refresh", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-web-business-")); const file = join(dir, "work-loop.db");
    try {
      mkdirSync(dir, { recursive: true }); const db = new Database(file);
      db.exec("CREATE TABLE work_loop_runs(run_id TEXT, task_ref TEXT, task_input TEXT, project_dir TEXT, state TEXT); INSERT INTO work_loop_runs VALUES('run-ro','REQ-1','查询订单','F:/biz','active');");
      for (const t of ["dispatches", "intents", "reports"]) db.exec(`CREATE TABLE work_loop_${t}(run_id TEXT);`);
      db.exec("CREATE TABLE work_loop_events(run_id TEXT, kind TEXT, detail TEXT);");
      db.close(); const digest = () => createHash("sha256").update(readFileSync(file)).digest("hex"); const before = digest();
      const rounds = [{ name: "ro", ledger: file }]; expect(readBusinessLedgers(rounds, Database)[0].ledger.run.task_input).toBe("查询订单");
      expect(digest()).toBe(before);
      const update = new Database(file); update.exec("UPDATE work_loop_runs SET task_input='新的订单查询说明';"); update.close();
      expect(readBusinessLedgers(rounds, Database)[0].ledger.run.task_input).toBe("新的订单查询说明");
      expect(buildBusinessOverview([{ round: "bad", ledger: null }], "missing").available).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("renders exactly two related tables with working red, idle gray and observed durations", () => {
    const f = fixture({ stage: "coding" });
    f.record.workTimes = { "control-1": 2100, "dispatch-1": 6300 };
    const v = buildBusinessOverview([f.record], f.record.ledger.run.run_id, { runId: f.record.ledger.run.run_id, alive: true, sessions: [] });
    const html = renderBusinessOverview(v);
    expect((html.match(/<table /g) ?? [])).toHaveLength(2);
    for (const column of ["序号", "编号", "需求名", "任务名", "关联需求编号", "目前状态", "Morgan 状态（工作时长）", "Leo 状态（工作时长）", "Claire 状态（工作时长）"]) expect(html).toContain(column);
    expect(html).toContain(`href="#business-${v.requirements[0].id}"`);
    expect(html).toContain('class="business-working">编码中（00:00:06）');
    expect(html).toContain('class="business-idle">未参与该任务（00:00:00）');
    expect(v.requirements[0].roles.builder.workMs).toBe(6300);
    expect(v.requirements[0].tasks[0].roles.orchestrator.workMs).toBe(2100);
  });
  it("does not substitute session totals when per-dispatch timing is missing", () => {
    const f = fixture({ stage: "coding" });
    const v = buildBusinessOverview([f.record], f.record.ledger.run.run_id, { runId: f.record.ledger.run.run_id, alive: true, sessions: [{role:"builder", worked:999999}] });
    expect(v.requirements[0].roles.builder.workMs).toBeNull();
    expect(renderBusinessOverview(v)).toContain("时长未知");
  });
  it("attributes assistant activity to exact input keys, excludes idle gaps and merges overlaps without writing", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-web-timing-")); const file = join(dir, "native.db");
    try {
      const db = new Database(file); db.exec("CREATE TABLE session_message(id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER);");
      const insert = db.prepare("INSERT INTO session_message VALUES(?,?,?,?,?,?)");
      for (const row of [["K1","s","user",1,0,0],["a1","s","assistant",2,1000,3000],["a2","s","assistant",3,2000,4000],["idle","s","idle",4,4000,5000],["a3","s","assistant",5,5000,6000],["K2","s","user",6,10000,10000],["a4","s","assistant",7,11000,12500]]) insert.run(...row);
      db.close(); const before = createHash("sha256").update(readFileSync(file)).digest("hex");
      const result = readDispatchWorkTimes(file, [
        {dispatch_id:"d1",message_key:"K1",target_session_id:"s"}, {dispatch_id:"d2",message_key:"K2",target_session_id:"s"}, {dispatch_id:"missing",message_key:"not-there",target_session_id:"s"},
      ], Database);
      expect(result).toEqual({d1:4000,d2:1500,missing:null});
      expect(createHash("sha256").update(readFileSync(file)).digest("hex")).toBe(before);
    } finally { rmSync(dir,{recursive:true,force:true}); }
  });

});
