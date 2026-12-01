import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  decodeEnvelope,
  FakeWorkLoopPort,
  pauseThenContinueScript,
  directPassScript,
  roleMapOf,
  WorkLoopService,
  writeFixtureProject,
  type NativeSessionFacts,
  type NativeSessionGateway,
  type RoleBinding,
  type WorkLoopStartInput,
} from "@maef/orchestrator";
import { resumeWorkLoopCommand, type WorkLoopCheck } from "../src/work-loop-commands.js";

/**
 * The resume of a run that waits for a human.
 *
 * The Orchestrator of the work loop knows how to continue a paused run:
 * it writes a new control message with a new key and turns the run back
 * into an active run in one transaction. What was missing was the way
 * from the command line to that door.
 *
 * These tests watch what the resume does and what it never does:
 *
 * - it continues the run of the ledger and it does not start a second
 *   run;
 * - it writes a **new** message key and it never sends the body of the
 *   dispatch that was in flight again;
 * - it hands the words of the owner to the Orchestrator as a note;
 * - it refuses a resume without the words of a human;
 * - it refuses a run that does not wait for a human;
 * - it never creates a session: the sessions of the run are read back.
 */

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SCHEMA_DIR = join(REPO_ROOT, "schemas");
const POLICY_DIR = join(REPO_ROOT, "policies");

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "ses_test_orchestrator", synthetic: true },
  { role: "builder", sessionId: "ses_test_builder", synthetic: true },
  { role: "guardian", sessionId: "ses_test_guardian", synthetic: true },
];

const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

/** A gateway that answers for the three sessions of the run. */
function makeGateway(known: readonly string[]): NativeSessionGateway {
  return {
    async create(): Promise<NativeSessionFacts> {
      throw new Error("a resume never creates a session");
    },
    async read(sessionId: string): Promise<NativeSessionFacts | null> {
      if (!known.includes(sessionId)) return null;
      const role = ROLES.find((binding) => binding.sessionId === sessionId)?.role ?? "orchestrator";
      return {
        sessionId,
        parentId: null,
        directory: "",
        agent: role,
      };
    },
  };
}

/** The checks of the scope that a test answers without a runtime. */
const scopeOk: WorkLoopCheck[] = [
  { name: "instance_is_local", ok: true, detail: "the instance is on the loopback origin" },
];

describe("the resume of a run that waits for a human", () => {
  // The command reads the credential of the instance from the
  // environment variable that the configuration names. The value of a
  // test is not a credential: it only has to be there.
  beforeEach(() => {
    process.env["MAEF_RESUME_TEST_PASSWORD"] = "test-secret";
  });
  afterEach(() => {
    delete process.env["MAEF_RESUME_TEST_PASSWORD"];
  });

  it.each(["completed", "unknown"] as const)("fixed resume reconciles %s original output without replay or a custom recovery script",async mode=>{
    const workspace=mkdtempSync(join(tmpdir(),"maef-fixed-recovery-")), projectDir=mkdtempSync(join(tmpdir(),"maef-fixed-project-"));
    class AckLostAfterAnswer extends FakeWorkLoopPort {
      private first=true;
      override async send(input:Parameters<FakeWorkLoopPort["send"]>[0]) {
        const ack=await super.send(input);
        if(this.first){this.first=false;throw new Error("synthetic ack loss after answer was stored");}
        return ack;
      }
    }
    const options={roleBySession:roleMapOf(ROLES),script:directPassScript};
    const port=mode==="completed"?new AckLostAfterAnswer(options):new FakeWorkLoopPort({...options,sendMode:"accept_lost_ack"});
    let service:WorkLoopService|undefined;
    try{
      writeFixtureProject(projectDir,{taskRef:"task_resume"});writeFactsOfProject(projectDir);
      service=WorkLoopService.open({runDir:workspace,port,epoch:"lost_ack_epoch",ownerId:"owner_one",schemaDir:SCHEMA_DIR});
      const run=service.start(startInputOf(projectDir));const paused=await service.advance(run.run.runId,{waitForRoles:true});expect(paused.run.state).toBe("active");expect(paused.outstanding[0]?.status).toBe("unknown");const original=paused.dispatches[0]!.messageKey;service.close();service=undefined;
      const args={configPath:writeConfigOf(workspace,projectDir),runId:run.run.runId,note:"synthetic explicit continuation",port,gateway:makeGateway(ROLES.map(x=>x.sessionId)),scopeVerifier:async()=>scopeOk};
      if(mode==="completed"){
        const done=await resumeWorkLoopCommand(args);expect(done.state).toBe("completed");expect(done.run_id).toBe(run.run.runId);expect(port.sendCount).toBe(5);
      }else{
        await expect(resumeWorkLoopCommand(args)).rejects.toMatchObject({code:"CONFLICT",message:expect.stringContaining("RECOVERY_REQUIRES_DECISION")});expect(port.sendCount).toBe(1);
      }
      expect(port.sends.filter(s=>s.messageKey===original)).toHaveLength(1);
      service=WorkLoopService.open({runDir:workspace,port,epoch:"audit_epoch",ownerId:"audit_owner",schemaDir:SCHEMA_DIR});const events=service.status(run.run.runId).events;expect(events.some(e=>e.kind==="run.recovery_requested" && e.detail["note"]===args.note)).toBe(true);expect(events.some(e=>e.kind==="dispatch.released")).toBe(false);
    }finally{service?.close();rmSync(workspace,{recursive:true,force:true});rmSync(projectDir,{recursive:true,force:true});}
  });

  it("continues the run of the ledger with a new message key and hands over the words of the owner", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-resume-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-resume-project-"));
    try {
      writeFixtureProject(projectDir, { taskRef: "task_resume" });
      writeFactsOfProject(projectDir);

      // The port is one stand-in for the whole round: the sessions of the
      // run keep their memory when the round is continued.
      const port = new FakeWorkLoopPort({
        roleBySession: roleMapOf(ROLES),
        script: pauseThenContinueScript,
      });

      // 1. The round starts a run and the run pauses.
      const service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "epoch_one",
        ownerId: "owner_one",
        schemaDir: SCHEMA_DIR,
      });
      let runId: string;
      let keyOfThePause: string;
      try {
        const started = service.start(startInputOf(projectDir));
        runId = started.run.runId;
        const paused = await service.advance(runId, { waitForRoles: true });
        expect(paused.run.state).toBe("paused");
        const last = paused.dispatches[paused.dispatches.length - 1];
        keyOfThePause = last?.messageKey ?? "";
        expect(keyOfThePause).not.toBe("");
      } finally {
        service.close();
      }

      // 2. The round ends and the owner comes back with a decision.
      const configPath = writeConfigOf(workspace, projectDir);
      const result = await resumeWorkLoopCommand({
        configPath,
        note: "负责人决定：这一轮继续做，Leo 接着上一轮的改动。",
        port,
        gateway: makeGateway(ROLES.map((binding) => binding.sessionId)),
        scopeVerifier: async () => scopeOk,
      });

      // The run of the ledger is the run that went on: no second run.
      expect(result.run_id).toBe(runId);
      expect(result.state).toBe("completed");
      expect(result.resumed_from).toBeTruthy();

      // The words of the owner went to the Orchestrator as a note. The
      // stand-in carries the whole round, so the control message of the
      // resume is the one that carries the note and not the first control
      // message of the run.
      const control = port.sends
        .map((send) => decodeEnvelope(send.text))
        .filter((envelope) => envelope?.kind === "control");
      expect(control.length).toBeGreaterThan(0);
      const withNote = control.filter((envelope) => envelope?.note !== undefined);
      expect(withNote).toHaveLength(1);
      expect(withNote[0]?.note).toBe("负责人决定：这一轮继续做，Leo 接着上一轮的改动。");

      // The new dispatch has a new key, and the key of the dispatch that
      // was in flight was never sent again.
      const keys = port.sends.map((send) => send.messageKey);
      expect(keys.filter((key) => key === keyOfThePause)).toHaveLength(1);
      expect(new Set(keys).size).toBe(keys.length);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("refuses a resume without the words of the owner", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-resume-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-resume-project-"));
    try {
      writeFixtureProject(projectDir, { taskRef: "task_resume" });
      writeFactsOfProject(projectDir);
      const configPath = writeConfigOf(workspace, projectDir);
      const port = new FakeWorkLoopPort({
        roleBySession: roleMapOf(ROLES),
        script: pauseThenContinueScript,
      });

      await expect(
        resumeWorkLoopCommand({
          configPath,
          port,
          gateway: makeGateway(ROLES.map((binding) => binding.sessionId)),
          scopeVerifier: async () => scopeOk,
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
      // Nothing was sent: a resume without words is a refusal, not a run.
      expect(port.sendCount).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("does not send an old unsent dispatch while recovering an active run", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-resume-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-resume-project-"));
    try {
      writeFixtureProject(projectDir, { taskRef: "task_resume" });
      writeFactsOfProject(projectDir);
      const port = new FakeWorkLoopPort({
        roleBySession: roleMapOf(ROLES),
        script: pauseThenContinueScript,
      });
      const service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "epoch_one",
        ownerId: "owner_one",
        schemaDir: SCHEMA_DIR,
      });
      let runId: string;
      try {
        const started = service.start(startInputOf(projectDir));
        runId = started.run.runId;
        // The run is active: it waits for nobody.
        expect(started.run.state).toBe("active");
      } finally {
        service.close();
      }

      const configPath = writeConfigOf(workspace, projectDir);
      await expect(
        resumeWorkLoopCommand({
          configPath,
          runId,
          note: "负责人决定：继续。",
          port,
          gateway: makeGateway(ROLES.map((binding) => binding.sessionId)),
          scopeVerifier: async () => scopeOk,
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(port.sendCount).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("refuses a resume whose sessions are not in the runtime any more", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-resume-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-resume-project-"));
    try {
      writeFixtureProject(projectDir, { taskRef: "task_resume" });
      writeFactsOfProject(projectDir);
      const port = new FakeWorkLoopPort({
        roleBySession: roleMapOf(ROLES),
        script: pauseThenContinueScript,
      });
      const service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "epoch_one",
        ownerId: "owner_one",
        schemaDir: SCHEMA_DIR,
      });
      try {
        const started = service.start(startInputOf(projectDir));
        await service.advance(started.run.runId, { waitForRoles: true });
      } finally {
        service.close();
      }

      const configPath = writeConfigOf(workspace, projectDir);
      await expect(
        resumeWorkLoopCommand({
          configPath,
          note: "负责人决定：继续。",
          port,
          // The runtime holds none of the sessions of the run any more.
          gateway: makeGateway([]),
          scopeVerifier: async () => scopeOk,
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});

/** The input of the run that the test starts. */
function startInputOf(projectDir: string): WorkLoopStartInput {
  return {
    taskRef: "task_resume",
    projectRef: "project_resume",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
  };
}

/**
 * The facts of the project.
 *
 * A run needs the manifest of the facts: a project without one is a
 * project whose facts nobody knows, and the host refuses to start.
 */
function writeFactsOfProject(projectDir: string): void {
  const docs = join(projectDir, "docs");
  mkdirSync(docs, { recursive: true });
  writeFileSync(join(docs, "fact-source.md"), "# 样例事实\n\n这条事实只用于测试。\n", "utf8");
  writeFileSync(
    join(docs, "facts.json"),
    `${JSON.stringify(
      {
        facts: [
          {
            id: "F-TEST-001",
            class: "requirement",
            status: "current",
            version: "1.0.0",
            source: "docs/fact-source.md",
            note: "样例事实：测试用的需求事实。",
          },
        ],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

/** The configuration of the run that the test continues. */
function writeConfigOf(workspace: string, projectDir: string): string {
  const configPath = join(workspace, "work-loop.config.json");
  writeFileSync(
    configPath,
    `${JSON.stringify(
      {
        base_url: "http://127.0.0.1:59999",
        password_env: "MAEF_RESUME_TEST_PASSWORD",
        project_dir: projectDir,
        provider_id: "test-provider",
        model_id: "test-model",
        team_key: "team_resume_test",
        task_ref: "task_resume",
        project_ref: "project_resume",
        task_input: "Deliver the agreed change inside the granted scope and review it.",
        run_dir: workspace,
        schema_dir: SCHEMA_DIR,
        policy_dir: POLICY_DIR,
        provider_config_path: join(workspace, "provider.json"),
        policy: {
          files: ["packages/maef-orchestrator/src"],
          commands: ["pnpm run test"],
          network: [],
        },
        scope: {
          budget: 12,
          wall_clock_ms: 900_000,
          request_timeout_ms: 5_000,
          directory: projectDir,
          provider_id: "test-provider",
          model_id: "test-model",
          deny_all: false,
          allowed_instruction_sources: "empty",
          instruction_sources: [],
          global_config_dir: join(workspace, "instance-config"),
          hold_instruction_file: false,
        },
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  return configPath;
}
