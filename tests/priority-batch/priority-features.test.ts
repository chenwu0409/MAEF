import { spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  WorkLoopService, classifyModelFailure, FakeWorkLoopPort, roleMapOf, directPassScript,
  writeFixtureProject, checkRoleOutput, type WorkLoopStartInput, type FakeScript, type PortPage, type PortReadOptions,
} from "@maef/orchestrator";
import { readFactViews, selectCurrentFactViews } from "../../packages/maef-orchestrator/src/facts.js";
import { checkGuardianWorkspace, buildRolePermissions, emptyRoleGrants } from "@maef/adapter-opencode";
import { materialEntries, packageDigest } from "../../packages/maef-runner/src/digest.js";
import { makeRoundFixture } from "../../packages/maef-runner/tests/helpers.js";
const dirs: string[] = [];
const root = () => { const x = mkdtempSync(join(tmpdir(), "maef-priority-")); dirs.push(x); return x; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const roles = (["orchestrator", "builder", "guardian"] as const).map(role => ({role, sessionId:`ses_priority_${role}`, synthetic:true}));
function setup(budget = 12, script: FakeScript = directPassScript, portOverride?: FakeWorkLoopPort) {
  const runDir = root(), projectDir = root(); writeFixtureProject(projectDir, {taskRef:"priority_task"});
  const port = portOverride ?? new FakeWorkLoopPort({roleBySession:roleMapOf(roles),script});
  const service = WorkLoopService.open({runDir,port,epoch:"epoch_priority",ownerId:"priority_executor"});
  const input: WorkLoopStartInput = {taskRef:"priority_task",projectRef:"priority_project",projectDir,coreStoreId:"store_priority",coreEpoch:"core_priority",taskInput:"Implement then independently verify the scoped change.",roles,
    policy:{files:["packages/maef-orchestrator/src"],commands:["pnpm run test"],network:[],budget,wallClockMs:900000,requestTimeoutMs:5000}};
  return {service,port,input,projectDir,runDir};
}

describe("F-04 safe model fault pause",()=>{
  it.each([
    ["token plan 5-hour window exhausted","quota_exhausted"], ["rate_limit_reached","rate_limited"], ["context length exceeded","context_overflow"], ["ECONNRESET","network_error"], ["invalid API key","authentication"], ["invalid json","output_format"], ["unclassified","unknown"],
  ])("classifies %s without keeping raw private details",(message,category)=>{
    const f=classifyModelFailure({message:message+" password=private-value"});expect(f.category).toBe(category);expect(f.retryAt).toBeNull();expect(JSON.stringify(f)).not.toContain("private-value");
  });
  it("only uses an explicit retry-after signal, never inventing a quota reset time",()=>{
    expect(classifyModelFailure({status:429},{now:0,retryAfterSeconds:5}).retryAt).toBe("1970-01-01T00:00:05.000Z");
    expect(classifyModelFailure("quota exhausted",{now:0,retryAfterSeconds:5}).retryAt).toBeNull();
  });
  it("settles only an observed terminal model failure and resumes with a new control key, never replaying",async()=>{
    class FaultPort extends FakeWorkLoopPort {
      override async readMessages(s:string,o:PortReadOptions):Promise<PortPage>{const p=await super.readMessages(s,o);return {...p,messages:p.messages.map(m=>m.kind==="assistant"?{...m,finish:"error",complete:false,failure:classifyModelFailure("quota exhausted")}:m)};}
    }
    const port=new FaultPort({roleBySession:roleMapOf(roles),script:directPassScript});const f=setup(12,directPassScript,port);
    try {
      const started=f.service.start(f.input);const stopped=await f.service.advance(started.run.runId,{waitForRoles:true});
      expect(stopped.run.state).toBe("paused");expect(stopped.blockedReason).toBe("model_quota_exhausted");expect(stopped.dispatches[0]!.status).toBe("failed");expect(port.sendCount).toBe(1);
      const next=f.service.resume(started.run.runId,{action:"continue",note:"Owner confirmed recovery; inspect existing work before any next assignment."});
      expect(next.run.runId).toBe(started.run.runId);expect(next.dispatches.at(-1)!.messageKey).not.toBe(stopped.dispatches[0]!.messageKey);expect(port.sendCount).toBe(1);
    } finally {f.service.close();}
  });
});

describe("F-03 approved budget extension",()=>{
  const script:FakeScript={...directPassScript,turns:{...directPassScript.turns,orchestrator:[directPassScript.turns.orchestrator[0]!,...directPassScript.turns.orchestrator]}};
  it("warns without an LLM, atomically grants once, and finishes the same run without resending",async()=>{
    const f=setup(1,script);try{
      const first=f.service.start(f.input);const paused=await f.service.advance(first.run.runId,{waitForRoles:true});expect(paused.run.state).toBe("paused");expect(paused.blockedReason).toBe("budget_exhausted");
      expect(f.service.database.listEvents(first.run.runId).some(e=>e.kind==="budget.warning")).toBe(true);
      const grant={schema_version:"0.1.0",id:"grant_one",run_id:first.run.runId,approved_by:"synthetic owner",source:"synthetic explicit reply",note:"add 6 dispatches",expires_at:new Date(Date.now()+60000).toISOString(),expected_total:1,expected_deadline:paused.run.deadlineAt,additional_dispatches:6,extend_ms:0};
      expect(f.service.grantBudget(first.run.runId,grant)).toEqual({reused:false});expect(f.service.grantBudget(first.run.runId,grant)).toEqual({reused:true});
      expect(f.service.status(first.run.runId).run.budgetTotal).toBe(7);expect(f.port.sendCount).toBe(1);
      expect(()=>f.service.grantBudget(first.run.runId,{...grant,additional_dispatches:8})).toThrow();
      f.service.resume(first.run.runId,{action:"continue",note:"Owner authorized continuing with retained results."});
      const done=await f.service.advance(first.run.runId,{waitForRoles:true});expect(done.run.state).toBe("completed");expect(done.run.runId).toBe(first.run.runId);
      expect(new Set(f.port.sends.map(s=>s.messageKey)).size).toBe(f.port.sendCount);expect(f.service.database.listEvents(first.run.runId).filter(e=>e.kind==="budget.granted")).toHaveLength(1);
    }finally{f.service.close();}
  });
  it("rejects expired or stale grants with no limit/event changes",async()=>{
    const f=setup(1);try{
      const first=f.service.start(f.input);const paused=await f.service.advance(first.run.runId,{waitForRoles:true});const before=f.service.database.listEvents(first.run.runId).length;
      const grant={schema_version:"0.1.0",id:"bad",run_id:first.run.runId,approved_by:"synthetic",source:"reply",note:"more",expires_at:new Date(Date.now()-1000).toISOString(),expected_total:1,expected_deadline:paused.run.deadlineAt,additional_dispatches:4,extend_ms:0};
      expect(()=>f.service.grantBudget(first.run.runId,grant)).toThrow();expect(()=>f.service.grantBudget(first.run.runId,{...grant,expires_at:new Date(Date.now()+60000).toISOString(),expected_total:99})).toThrow();
      expect(f.service.status(first.run.runId).run.budgetTotal).toBe(1);expect(f.service.database.listEvents(first.run.runId)).toHaveLength(before);
    }finally{f.service.close();}
  });
  it("binds the grant bytes into runner approval materials",()=>{
    const f=makeRoundFixture();try{const path=join(f.root,"grant.json");writeFileSync(path,"first");const spec={...f.spec,materials:{...f.spec.materials,budget_grant:path}};expect(materialEntries(spec,f.specFile).some(e=>e.label==="materials/budget_grant")).toBe(true);const a=packageDigest(spec,f.specFile);writeFileSync(path,"changed");expect(packageDigest(spec,f.specFile)).not.toBe(a);}finally{f.cleanup();}
  });
});

describe("F-32 same-contract output self-check",()=>{
  const text=(summary:string)=>JSON.stringify({schema_version:"0.1.0",run_id:"run_x",dispatch_id:"dsp_x",role:"builder",outcome:"delivered",summary});
  it("measures exact host limits without sending, truncating or echoing source content",()=>{
    const a=checkRoleOutput(text("x".repeat(4000)),"builder",resolve("schemas"));expect(a.valid).toBe(true);
    const b=checkRoleOutput(text("x".repeat(4001)),"builder",resolve("schemas"));expect(b.valid).toBe(false);expect(b.fields.find(f=>f.path==="$.summary")?.over).toBe(true);
    expect(JSON.stringify(b)).not.toContain("x".repeat(100));expect(checkRoleOutput(text("ok"),"guardian",resolve("schemas")).valid).toBe(false);
  });
  it("counts unicode using the same UTF16 units as the host and also reports code points",()=>{
    const result=checkRoleOutput(text("😀".repeat(2001)),"builder",resolve("schemas"));expect(result.valid).toBe(false);const f=result.fields.find(f=>f.path==="$.summary");expect(f?.characters).toBe(4002);expect(f?.code_points).toBe(2001);
  });
});

describe("F-19 dedicated Guardian write ceiling",()=>{
  it("allows separate file-tool verification scripts and rejects implementation overlap or unisolated shell",()=>{
    const project=root();const grants={...emptyRoleGrants(),builder:{read:["src/**"],write:["src/**"],commands:[],network:[]},guardian:{read:["src/**","verification/**"],write:["verification/**"],commands:[],network:[]}};
    expect(checkGuardianWorkspace(project,"verification",grants)).toEqual([]);
    expect(checkGuardianWorkspace(project,"src",{...grants,guardian:{...grants.guardian,write:["src/**"]}})).not.toHaveLength(0);
    expect(checkGuardianWorkspace(project,"verification",{...grants,guardian:{...grants.guardian,commands:["node arbitrary.js"]}})).not.toHaveLength(0);
    const permissions=buildRolePermissions(grants,{files:["src/**","verification/**"],commands:[],network:[]});expect(permissions.problems).toEqual([]);expect(permissions.rules.guardian.some(r=>r.action==="edit"&&r.effect==="allow"&&r.resource.startsWith("src"))).toBe(false);
  });
  it("enforces the narrower per-role write surface even when the global task allows it",async()=>{
    const f=setup(12,{...directPassScript,turns:{...directPassScript.turns,orchestrator:Array.from({length:3},()=>directPassScript.turns.orchestrator[0]!)}});try{
      const started=f.service.start({...f.input,policy:{...f.input.policy,roleWrites:{builder:[]}}});const status=await f.service.advance(started.run.runId,{waitForRoles:true});expect(status.run.state).toBe("paused");expect(status.blockedReason).toBe("policy_violation");expect(f.port.sendCount).toBe(3);expect(status.dispatches.every(d=>d.targetRole==="orchestrator")).toBe(true);
    }finally{f.service.close();}
  });
});

describe("F-10 current and pinned knowledge",()=>{
  it("excludes drafts/superseded material and refuses explicitly selecting it",()=>{
    const project=root();writeFixtureProject(project,{taskRef:"knowledge"});const facts=readFactViews(project);
    expect(selectCurrentFactViews(facts).every(v=>v.note.includes("status=current"))).toBe(true);const old=facts.entries.find(e=>e.status==="superseded")!;
    expect(()=>selectCurrentFactViews(facts,[old.id])).toThrow();expect(()=>selectCurrentFactViews(facts,["missing"])).toThrow();expect(selectCurrentFactViews(facts,[facts.entries.find(e=>e.status==="current")!.id])).toHaveLength(1);
  });
  it("fails closed if pinned source bytes change without changing their declared version",()=>{
    const project=root();writeFixtureProject(project,{taskRef:"knowledge"});const file=join(project,"docs/facts.json");const manifest=JSON.parse(readFileSync(file,"utf8"));const fact=manifest.facts.find((f:{status:string})=>f.status==="current");
    fact.sha256=createHash("sha256").update(readFileSync(join(project,fact.source))).digest("hex");writeFileSync(file,JSON.stringify(manifest));expect(()=>readFactViews(project)).not.toThrow();writeFileSync(join(project,fact.source),"changed");expect(()=>readFactViews(project)).toThrow("digest");
  });
  it("delivers Morgan-selected current sources to Builder, and corrects a retired selection before dispatch", async()=>{
    for (const retired of [false,true]) {
      const answer=(ids:string[])=>({respond:(ctx:Parameters<FakeScript["turns"]["orchestrator"][0]["respond"]>[0])=>{ const response=directPassScript.turns.orchestrator[0]!.respond(ctx);return {...response,body:{...(response.body as Record<string,unknown>),knowledge_refs:ids}}; }});
      const script:FakeScript={...directPassScript,turns:{...directPassScript.turns,orchestrator:[
        answer([retired?"fixture-decision-superseded":"fixture-guide-safety"]),
        ...(retired?[answer(["fixture-guide-safety"])]:[]),
        ...directPassScript.turns.orchestrator.slice(1)]}};
      const f=setup(12,script);try{
        const started=f.service.start(f.input);const status=await f.service.advance(started.run.runId,{waitForRoles:true});
        if(retired){
          // The retired fact does not stop the run: the host asks the
          // Orchestrator for its answer again, with the facts that it may
          // name. The selection that may not be used never reaches the
          // Builder.
          const repairs=f.service.database.listEvents(started.run.runId).filter(e=>e.kind==="answer.repair_requested");
          expect(repairs.some(e=>e.detail["reason"]==="knowledge_reference_invalid")).toBe(true);
          expect(status.pauses.map(p=>p.reason)).not.toContain("knowledge_reference_invalid");
          const send=f.port.sends.find(x=>x.sessionId==="ses_priority_builder")!;const env=JSON.parse(send.text);
          const ids=env.role_profile.project_rule_views.map((v:{id:string})=>v.id);
          expect(ids).not.toContain("fixture-decision-superseded");expect(ids).toContain("fixture-guide-safety");
        }
        else{expect(status.run.state).toBe("completed");const send=f.port.sends.find(x=>x.sessionId==="ses_priority_builder")!;const env=JSON.parse(send.text);const ids=env.role_profile.project_rule_views.map((v:{id:string})=>v.id);expect(ids).toContain("fixture-guide-safety");expect(ids).toContain("_maef_knowledge_catalogue");expect(ids).not.toContain("fixture-background-scope");}
      }finally{f.service.close();}
    }
  });

});


describe("priority batch public command and transaction evidence",()=>{
  it("rolls back both limits and audit on a grant insert failure",async()=>{
    const f=setup(1);let db: Database.Database | undefined;
    try{
      const started=f.service.start(f.input);const paused=await f.service.advance(started.run.runId,{waitForRoles:true});
      db=new Database(join(f.runDir,"work-loop.db"));db.exec("CREATE TRIGGER injected_grant_failure BEFORE INSERT ON work_loop_budget_grants BEGIN SELECT RAISE(ABORT,'injected'); END;");
      const grant={schema_version:"0.1.0",id:"atomic",run_id:started.run.runId,approved_by:"synthetic",source:"reply",note:"extend",expires_at:new Date(Date.now()+60000).toISOString(),expected_total:1,expected_deadline:paused.run.deadlineAt,additional_dispatches:4,extend_ms:1000};
      expect(()=>f.service.grantBudget(started.run.runId,grant)).toThrow();const after=f.service.status(started.run.runId);expect(after.run.budgetTotal).toBe(1);expect(after.run.deadlineAt).toBe(paused.run.deadlineAt);expect(after.events.filter(e=>e.kind==="budget.granted")).toHaveLength(0);
    }finally{db?.close();f.service.close();}
  });
  it("the compiled self-check and budget-status CLI do not prompt a model or mutate a paused run",async()=>{
    const dir=root(), output=join(dir,"draft.json");writeFileSync(output,JSON.stringify({schema_version:"0.1.0",run_id:"run_x",dispatch_id:"dsp_x",role:"builder",outcome:"delivered",summary:"draft"}));
    const cli=resolve("packages/maef-cli/dist/cli.js");const checked=spawnSync(process.execPath,[cli,"work-loop","check-output","--role","builder","--file",output],{encoding:"utf8",timeout:10000});expect(checked.status).toBe(0);expect(JSON.parse(checked.stdout).valid).toBe(true);
    const f=setup(1);let runId="";try{const start=f.service.start(f.input);runId=start.run.runId;await f.service.advance(runId,{waitForRoles:true});}finally{f.service.close();}
    const file=join(f.runDir,"work-loop.db"),before=createHash("sha256").update(readFileSync(file)).digest("hex");
    const status=spawnSync(process.execPath,[cli,"work-loop","budget-status","--run-id",runId,"--run-dir",f.runDir],{encoding:"utf8",timeout:10000});expect(status.status).toBe(0);expect(JSON.parse(status.stdout).remaining).toBe(0);expect(JSON.parse(status.stdout).money).toBeNull();expect(createHash("sha256").update(readFileSync(file)).digest("hex")).toBe(before);
  });
});
