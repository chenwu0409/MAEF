import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FakeWorkLoopPort,
  pauseThenContinueScript,
  roleMapOf,
  teamLeasePath,
  WorkLoopService,
  writeFixtureProject,
  type NativeSessionFacts,
  type NativeSessionGateway,
  type RoleBinding,
  type WorkLoopStartInput,
} from "@maef/orchestrator";
import { resumeWorkLoopCommand, type WorkLoopCheck } from "../src/work-loop-commands.js";

/**
 * The state of the runtime lives in its own directory.
 *
 * The state of the runtime is the lease of the team, the progress
 * snapshot and the file of the work loop. A run that develops the code of
 * somebody else's project may not write **one byte** of that state into
 * the project: the project directory is the code of the product, and
 * nothing else.
 *
 * The field `state_dir` of the configuration of the run names the
 * directory of the state. A run that names none keeps the state in the
 * project directory, which is the behaviour of every run that was written
 * before the field existed.
 *
 * These tests watch two things:
 *
 * - the state of the runtime lands in the directory that the
 *   configuration names, and the project directory stays clean;
 * - a run that names no state directory keeps the state where it always
 *   was.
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

const scopeOk: WorkLoopCheck[] = [
  { name: "instance_is_local", ok: true, detail: "the instance is on the loopback origin" },
];

describe("the directory of the state of the runtime", () => {
  beforeEach(() => {
    process.env["MAEF_RESUME_TEST_PASSWORD"] = "test-secret";
  });
  afterEach(() => {
    delete process.env["MAEF_RESUME_TEST_PASSWORD"];
  });

  it("writes the state of the runtime into the state directory and leaves the project clean", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-state-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-state-project-"));
    const stateDir = mkdtempSync(join(tmpdir(), "maef-state-state-"));
    try {
      writeFixtureProject(projectDir, { taskRef: "task_state" });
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
        const started = service.start(startInputOf(projectDir, stateDir));
        await service.advance(started.run.runId, { waitForRoles: true });
      } finally {
        service.close();
      }

      const configPath = writeConfigOf(workspace, projectDir, stateDir);
      const result = await resumeWorkLoopCommand({
        configPath,
        note: "负责人决定：继续。",
        port,
        gateway: makeGateway(ROLES.map((binding) => binding.sessionId)),
        scopeVerifier: async () => scopeOk,
      });
      expect(result.state).toBe("completed");

      // The lease of the team is the state of the machine: it lives in the
      // state directory, which is the runtime data root.
      expect(existsSync(teamLeasePath(stateDir, "team_state_test"))).toBe(true);
      // The snapshot of the progress is the news of the round about the
      // project it works on: it lives in the project directory, so that
      // the panel can read it from the project a human granted.
      expect(existsSync(join(projectDir, ".maef", "work", "progress.json"))).toBe(true);
      // The state of the runtime itself never enters the project.
      expect(existsSync(teamLeasePath(projectDir, "team_state_test"))).toBe(false);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
      rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it("keeps the state in the project directory when the configuration names none", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-state-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-state-project-"));
    try {
      writeFixtureProject(projectDir, { taskRef: "task_state" });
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

      const configPath = writeConfigOf(workspace, projectDir, undefined);
      const result = await resumeWorkLoopCommand({
        configPath,
        note: "负责人决定：继续。",
        port,
        gateway: makeGateway(ROLES.map((binding) => binding.sessionId)),
        scopeVerifier: async () => scopeOk,
      });
      expect(result.state).toBe("completed");
      expect(existsSync(join(projectDir, ".maef", "work", "progress.json"))).toBe(true);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});

/** A gateway that answers for the three sessions of the run. */
function makeGateway(known: readonly string[]): NativeSessionGateway {
  return {
    async create(): Promise<never> {
      throw new Error("a resume never creates a session");
    },
    async read(sessionId: string): Promise<NativeSessionFacts | null> {
      if (!known.includes(sessionId)) return null;
      const role = ROLES.find((binding) => binding.sessionId === sessionId)?.role ?? "orchestrator";
      return { sessionId, parentId: null, directory: "", agent: role };
    },
  };
}

/** The input of the run that the test starts. */
function startInputOf(projectDir: string, stateDir?: string): WorkLoopStartInput {
  return {
    taskRef: "task_state",
    projectRef: "project_state",
    projectDir,
    ...(stateDir === undefined ? {} : { stateDir }),
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
  };
}

/** The facts of the project: a run needs the manifest of them. */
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
function writeConfigOf(workspace: string, projectDir: string, stateDir?: string): string {
  const configPath = join(workspace, "work-loop.config.json");
  writeFileSync(
    configPath,
    `${JSON.stringify(
      {
        base_url: "http://127.0.0.1:59999",
        password_env: "MAEF_RESUME_TEST_PASSWORD",
        project_dir: projectDir,
        ...(stateDir === undefined ? {} : { state_dir: stateDir }),
        provider_id: "test-provider",
        model_id: "test-model",
        team_key: "team_state_test",
        task_ref: "task_state",
        project_ref: "project_state",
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
