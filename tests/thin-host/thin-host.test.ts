import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { WorkLoopService, FakeWorkLoopPort, roleMapOf, directPassScript, writeFixtureProject, type FakeScript, type FakeTurnContext, type WorkLoopStartInput } from "@maef/orchestrator";
import { parseIntent } from "../../packages/maef-orchestrator/src/contracts.js";
import { SchemaRegistry } from "../../packages/maef-orchestrator/src/schema.js";
import { readRecoveryRun } from "../../packages/maef-runner/src/recovery-state.js";
const dirs:string[]=[];
function temp(){const p=mkdtempSync(join(tmpdir(),"maef-thin-host-"));dirs.push(p);return p;}
afterEach(()=>{for(const p of dirs.splice(0))rmSync(p,{recursive:true,force:true});});
const SRC="packages/maef-orchestrator/src";
const roles=(["orchestrator","builder","guardian"] as const).map(role=>({role,sessionId:`ses_thin_${role}`,synthetic:true}));
function intent(c:FakeTurnContext,role:"builder"|"guardian",instruction="do scoped work",files:string[]=role==="builder"?[SRC]:[],read_files:string[]=[]){return {schema_version:"0.1.0",run_id:c.runId,task_ref:c.taskRef,decision:"dispatch",target_role:role,instruction,files,read_files,commands:["pnpm run test"],network:[],prior_reports:[...c.priorReports]};}
function script(length:number,mixed=false):FakeScript{return {...directPassScript,turns:{...directPassScript.turns,orchestrator:[{respond:c=>({body:intent(c,"builder")})},...(mixed?[{respond:(c:FakeTurnContext)=>({body:intent(c,"guardian","review",[SRC])})}]:[]),{respond:c=>({body:intent(c,"guardian","x".repeat(length),[],[SRC])})},...directPassScript.turns.orchestrator.slice(2)]}};}
function setup(s:FakeScript){const runDir=temp(),projectDir=temp();writeFixtureProject(projectDir,{taskRef:"thin_task"});const port=new FakeWorkLoopPort({roleBySession:roleMapOf(roles),script:s});const service=WorkLoopService.open({runDir,port,epoch:"thin_epoch",ownerId:"thin_executor"});const input:WorkLoopStartInput={taskRef:"thin_task",projectRef:"thin_project",projectDir,coreStoreId:"store_thin",coreEpoch:"core_thin",taskInput:"Implement then independently review the original task.",roles,policy:{files:[`${SRC}/**`],commands:["pnpm run test"],network:[],read:{builder:[`${SRC}/**`],guardian:[`${SRC}/**`]},roleWrites:{builder:[`${SRC}/**`],guardian:[]},roleCommands:{builder:["pnpm run test"],guardian:["pnpm run test"]},budget:12,wallClockMs:900000,requestTimeoutMs:5000}};return{service,port,input,runDir};}

describe("owner-approved thin-host corrections",()=>{
 it.each([4000,4543,5200])("accepts an instruction of %i chars without a repair",async n=>{const f=setup(script(n));try{const s=f.service.start(f.input);const done=await f.service.advance(s.run.runId,{waitForRoles:true});expect(done.run.state).toBe("completed");expect(f.port.sends).toHaveLength(5);expect(done.events.filter(e=>e.kind==="answer.repair_requested")).toHaveLength(0);const msg=JSON.parse(f.port.sends.find(s=>s.sessionId==="ses_thin_guardian")!.text);expect(msg.instruction).toHaveLength(n);expect(msg.files).toEqual([]);expect(msg.read_files).toEqual([SRC]);}finally{f.service.close();}});
 it("keeps a real upper bound at 5201",()=>{const registry=new SchemaRegistry(resolve("schemas"));const raw={schema_version:"0.1.0",run_id:"run_thin",task_ref:"thin_task",decision:"dispatch",target_role:"guardian",instruction:"x".repeat(5201),files:[]};expect(parseIntent(JSON.stringify(raw),registry).ok).toBe(false);});
 it("delivers actual role ceilings once and never invents Guardian write access",async()=>{const f=setup(script(4543));try{const s=f.service.start(f.input);await f.service.advance(s.run.runId,{waitForRoles:true});const messages=f.port.sends.filter(x=>x.sessionId==="ses_thin_orchestrator").map(x=>JSON.parse(x.text));expect(messages[0].dispatch_scope.roles.guardian.write).toEqual([]);expect(messages[0].dispatch_scope.roles.guardian.read).toEqual([`${SRC}/**`]);expect(messages[0].dispatch_scope.instruction_max).toBe(5200);expect(messages.slice(1).every(m=>m.dispatch_scope===undefined)).toBe(true);}finally{f.service.close();}});
 it("repairs a read/write mixup once without repeating Builder or widening permission",async()=>{const f=setup(script(4543,true));try{const s=f.service.start(f.input);const done=await f.service.advance(s.run.runId,{waitForRoles:true});expect(done.run.state).toBe("completed");expect(f.port.sends.filter(x=>x.sessionId==="ses_thin_builder")).toHaveLength(1);expect(f.port.sends.filter(x=>x.sessionId==="ses_thin_guardian")).toHaveLength(1);expect(done.events.filter(e=>e.kind==="answer.repair_requested")).toHaveLength(1);expect(JSON.parse(f.port.sends.find(x=>x.sessionId==="ses_thin_guardian")!.text).files).toEqual([]);}finally{f.service.close();}});
 it("still refuses a write outside the read and write grant, with no Guardian send",async()=>{const s=script(200);const bad={respond:(c:FakeTurnContext)=>({body:intent(c,"guardian","write unapproved file",["outside/private.ts"])})};const turns=[s.turns.orchestrator[0]!,bad,bad,bad];const f=setup({...s,turns:{...s.turns,orchestrator:turns}});try{const r=f.service.start(f.input);const done=await f.service.advance(r.run.runId,{waitForRoles:true});expect(done.run.state).toBe("paused");expect(done.pauses.at(-1)?.reason).toBe("policy_violation");expect(f.port.sends.some(x=>x.sessionId==="ses_thin_guardian")).toBe(false);}finally{f.service.close();}});
 it("does not grant arbitrary read paths through read_files",async()=>{const s=script(200);const f=setup({...s,turns:{...s.turns,orchestrator:Array.from({length:3},()=>({respond:(c:FakeTurnContext)=>({body:intent(c,"builder","read",[],["../outside"])})}))}});try{const r=f.service.start(f.input);const done=await f.service.advance(r.run.runId,{waitForRoles:true});expect(done.run.state).toBe("paused");expect(f.port.sends).toHaveLength(3);expect(f.port.sends.every(x=>x.sessionId==="ses_thin_orchestrator")).toBe(true);}finally{f.service.close();}});
 it("reads an existing recovery ledger without mutations; never creates or guesses",()=>{const dir=temp(),file=join(dir,"run.db");expect(readRecoveryRun(file)).toBeNull();const db=new Database(file);db.exec("CREATE TABLE work_loop_runs(run_id TEXT,state TEXT,deadline_at TEXT,budget_total INTEGER);INSERT INTO work_loop_runs VALUES('run_existing','paused','2050-01-01T00:00:00Z',16);");db.close();const digest=()=>createHash("sha256").update(readFileSync(file)).digest("hex");const before=digest();expect(readRecoveryRun(file)?.["run_id"]).toBe("run_existing");expect(digest()).toBe(before);const second=new Database(file);second.exec("INSERT INTO work_loop_runs VALUES('run_other','paused','2050-01-01T00:00:00Z',16)");second.close();expect(readRecoveryRun(file)).toBeNull();});
 it("fails closed on corrupt recovery data",()=>{const file=join(temp(),"bad.db");writeFileSync(file,"synthetic corrupt database");expect(readRecoveryRun(file)).toBeNull();});
});

import { runRound, type RunDeps } from "../../packages/maef-runner/src/run.js";
import { resumeRound } from "../../packages/maef-runner/src/resume.js";
import { makeRoundFixture, runnerDeps, runnerEnv, FIXED_NOW } from "../../packages/maef-runner/tests/helpers.js";
it("standard runner resume uses the real default lookup with no custom harness",async()=>{
  const f=makeRoundFixture();try{
    const deps=runnerDeps();delete deps["readRunOf"];
    const first=await runRound({specFile:f.specFile,approvalFile:f.approvalFile,env:runnerEnv(),deps});expect({ok:first.ok,reason:first.reason,failures:first.failures,steps:first.steps.filter(s=>!s.ok)}).toMatchObject({ok:true});
    mkdirSync(f.paths.runDir,{recursive:true});const db=new Database(f.paths.dbFile);db.exec("CREATE TABLE work_loop_runs(run_id TEXT,state TEXT,deadline_at TEXT,budget_total INTEGER)");db.prepare("INSERT INTO work_loop_runs VALUES(?,?,?,?)").run("run_original","paused",new Date(FIXED_NOW+60000).toISOString(),16);db.close();
    let called=false;const second=await resumeRound({specFile:f.specFile,approvalFile:f.approvalFile,note:"synthetic owner continues",env:runnerEnv(),deps:{...deps,now:()=>FIXED_NOW+1000,runPhases:async(context)=>{called=true;expect(context.waitingRunId).toBe("run_original");expect(context.mode).toBe("resume");return (runnerDeps()["runPhases"] as ()=>Promise<Awaited<ReturnType<NonNullable<RunDeps["runPhases"]>>>>)();}}});
    expect(second.steps.find(x=>x.name==="read_run")?.ok).toBe(true);expect(called).toBe(true);expect({ok:second.ok,reason:second.reason,failures:second.failures,steps:second.steps.filter(s=>!s.ok)}).toMatchObject({ok:true});
  }finally{f.cleanup();}
});

import { readRoundReport, renderRoundReport } from "../../packages/maef-runner/src/report.js";
it("fixed report gives the scope exception and next step without new scripts or raw report bodies",async()=>{
  const fixture=makeRoundFixture();const s=script(200);const f=setup({...s,turns:{...s.turns,orchestrator:[s.turns.orchestrator[0]!,...Array.from({length:3},()=>({respond:(c:FakeTurnContext)=>({body:intent(c,"guardian","invalid write",["outside/private.ts"])})}))]}});
  try{const start=f.service.start(f.input);await f.service.advance(start.run.runId,{waitForRoles:true});f.service.close();mkdirSync(fixture.paths.runDir,{recursive:true});const source=new Database(join(f.runDir,"work-loop.db"));await source.backup(fixture.paths.dbFile);source.close();const before=createHash("sha256").update(readFileSync(fixture.paths.dbFile)).digest("hex");const report=readRoundReport({specFile:fixture.specFile});expect(report.recovery.kind).toBe("correct_dispatch_scope");expect(report.recovery.pause_code).toBe("policy_violation");expect(renderRoundReport(report)).toContain("read_files");expect(createHash("sha256").update(readFileSync(fixture.paths.dbFile)).digest("hex")).toBe(before);}finally{f.service.close();fixture.cleanup();}
});


describe("same-run scope proposal correction",()=>{
 it.each(["commands","network","files","read_files"] as const)("returns a rejected %s proposal to Morgan without executing it",async field=>{
  const bad=(c:FakeTurnContext)=>{const body=intent(c,"builder");return {...body,[field]:field==="commands"?["forbidden command"]:field==="network"?["http://127.0.0.1:8790/v1"]:["outside/private.ts"]};};
  const f=setup({...directPassScript,turns:{...directPassScript.turns,orchestrator:[{respond:c=>({body:bad(c)})},...script(200).turns.orchestrator]}});
  try{const started=f.service.start(f.input);const done=await f.service.advance(started.run.runId,{waitForRoles:true});
   expect(done.run.runId).toBe(started.run.runId);expect(done.run.state).toBe("completed");expect(done.pauses).toHaveLength(0);
   expect(done.events.filter(e=>e.kind==="answer.repair_requested")).toHaveLength(1);
   expect(f.port.sends.filter(s=>s.sessionId==="ses_thin_builder")).toHaveLength(1);
   const sent=f.port.sends.map(s=>JSON.parse(s.text));expect(sent[1].note).toContain("派工申请未执行");
   const worker=sent.find(s=>s.kind==="assignment");expect(worker.commands).toEqual(["pnpm run test"]);expect(worker.files).toEqual([SRC]);
   expect(done.run.policy).toEqual(started.run.policy);
  }finally{f.service.close();}
 });
 it("bounds repeated proposals, then resumes the SAME run with rejection evidence and unchanged scope",async()=>{
  const bad={respond:(c:FakeTurnContext)=>({body:{...intent(c,"builder"),commands:["forbidden command"]}})};
  const f=setup({...directPassScript,turns:{...directPassScript.turns,orchestrator:[bad,bad,bad,...script(200).turns.orchestrator]}});
  try{const s=f.service.start(f.input);const paused=await f.service.advance(s.run.runId,{waitForRoles:true});
   expect(paused.run.state).toBe("paused");expect(paused.dispatches).toHaveLength(3);expect(paused.reports).toHaveLength(0);expect(paused.pauses.at(-1)?.reason).toBe("policy_violation");
   f.service.resume(s.run.runId,{action:"continue",note:"Owner: correct within original permission; continue same run"});
   const done=await f.service.advance(s.run.runId,{waitForRoles:true});expect(done.run.state).toBe("completed");expect(done.run.runId).toBe(s.run.runId);
   const resumed=JSON.parse(f.port.sends[3]!.text);expect(resumed.note).toContain("forbidden command");expect(resumed.note).toContain("Owner:");expect(resumed.dispatch_scope.roles.builder.commands).toEqual(["pnpm run test"]);
   expect(f.port.sends.filter(x=>x.sessionId==="ses_thin_builder")).toHaveLength(1);
   expect(new Set(f.port.sends.map(x=>x.messageKey)).size).toBe(f.port.sendCount);
  }finally{f.service.close();}
 });
 it("does not spend a repair dispatch when the remaining approved budget is zero",async()=>{
  const f=setup({...directPassScript,turns:{...directPassScript.turns,orchestrator:[{respond:c=>({body:{...intent(c,"builder"),commands:["forbidden command"]}})}]}});
  try{f.input.policy.budget=1;const s=f.service.start(f.input);const done=await f.service.advance(s.run.runId,{waitForRoles:true});expect(done.run.state).toBe("paused");expect(f.port.sendCount).toBe(1);expect(done.run.budgetConsumed).toBe(1);expect(done.events.some(e=>e.kind==="answer.repair_requested")).toBe(false);}finally{f.service.close();}
 });
});
