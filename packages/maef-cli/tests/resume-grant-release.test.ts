import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FakeWorkLoopPort,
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
 * The two doors that a fixed resume needs and that it did not have.
 *
 * A run that ran out of its wall clock may not even be read back by the
 * runner, and a dispatch whose outcome the host does not know may not be
 * settled by the host. Both are the decisions of a human, and both have
 * to travel through the fixed entrance:
 *
 * - the **grant** of the owner gives the run more dispatches, more time
 *   and more room for its messages;
 * - the **release** of the owner accepts the unknown effect of one
 *   dispatch and frees its session for the next message of the run.
 *
 * The tests below watch what the two doors do and what they never do:
 *
 * - the grant reaches the run **before** the reconciliation, because a
 *   run whose clock is spent may not be reconciled at all;
 * - the release settles exactly the dispatch the owner named;
 * - the message key of a released dispatch is never sent again;
 * - a run that nobody granted anything to is still refused.
 */

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SCHEMA_DIR = join(REPO_ROOT, "schemas");
const POLICY_DIR = join(REPO_ROOT, "policies");

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "ses_grant_orchestrator", synthetic: true },
  { role: "builder", sessionId: "ses_grant_builder", synthetic: true },
  { role: "guardian", sessionId: "ses_grant_guardian", synthetic: true },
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

function makeGateway(known: readonly string[]): NativeSessionGateway {
  return {
    async create(): Promise<NativeSessionFacts> {
      throw new Error("a resume never creates a session");
    },
    async read(sessionId: string): Promise<NativeSessionFacts | null> {
      if (!known.includes(sessionId)) return null;
      const role = ROLES.find((binding) => binding.sessionId === sessionId)?.role ?? "orchestrator";
      return { sessionId, parentId: null, directory: "", agent: role };
    },
  };
}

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

function writeFactsOfProject(projectDir: string): void {
  const docs = join(projectDir, "docs");
  mkdirSync(docs, { recursive: true });
  writeFileSync(join(docs, "fact-source.md"), "# 样例事实\n\n这条事实只用于测试。\n", "utf8");
  writeFileSync(
    join(docs, "facts.json"),
    `${JSON.stringify({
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
    })}\n`,
    "utf8",
  );
}

function writeConfigOf(workspace: string, projectDir: string): string {
  const configPath = join(workspace, "work-loop.config.json");
  writeFileSync(
    configPath,
    `${JSON.stringify({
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
    })}\n`,
    "utf8",
  );
  return configPath;
}

/** The grant of the owner for the run of the fixture. */
function grantOf(
  runId: string,
  total: number,
  deadlineAt: string,
  nowMs: number,
): Record<string, unknown> {
  return {
    schema_version: "0.1.0",
    id: "grant_of_the_fixture",
    run_id: runId,
    approved_by: "the owner of the fixture",
    source: "the words of the owner in the fixture",
    note: "the run may go on",
    expires_at: new Date(nowMs + 3_600_000).toISOString(),
    expected_total: total,
    expected_deadline: deadlineAt,
    additional_dispatches: 2,
    extend_ms: 7_200_000,
    additional_characters: 500_000,
  };
}

describe("the grant and the release of the owner at the fixed entrance", () => {
  beforeEach(() => {
    process.env["MAEF_RESUME_TEST_PASSWORD"] = "test-secret";
  });
  afterEach(() => {
    delete process.env["MAEF_RESUME_TEST_PASSWORD"];
  });

  it("continues a run whose wall clock is spent when the owner granted it more time", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-grant-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-grant-project-"));
    let service: WorkLoopService | undefined;
    try {
      writeFixtureProject(projectDir, { taskRef: "task_resume" });
      writeFactsOfProject(projectDir);
      // The port keeps the message but never answers it: the outcome of
      // the dispatch stays unknown.
      const port = new FakeWorkLoopPort({
        roleBySession: roleMapOf(ROLES),
        script: directPassScript,
        sendMode: "accept_lost_ack",
      });

      service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "epoch_one",
        ownerId: "owner_one",
        schemaDir: SCHEMA_DIR,
      });
      const started = service.start(startInputOf(projectDir));
      const runId = started.run.runId;
      const advanced = await service.advance(runId, { waitForRoles: true });
      expect(advanced.run.state).toBe("active");
      const unknownDispatch = advanced.outstanding.find((d) => d.status === "unknown");
      expect(unknownDispatch).toBeDefined();
      const unknownKey = unknownDispatch?.messageKey ?? "";
      const status = service.status(runId);
      service.close();
      service = undefined;

      // The clock of the host is past the deadline of the run: without a
      // grant the run may not even be reconciled.
      const nowMs = Date.parse(status.run.deadlineAt) + 1_000;

      const result = await resumeWorkLoopCommand({
        configPath: writeConfigOf(workspace, projectDir),
        runId,
        note: "负责人决定：这一轮继续做。",
        port,
        gateway: makeGateway(ROLES.map((binding) => binding.sessionId)),
        scopeVerifier: async () => scopeOk,
        clock: () => nowMs,
        budgetGrant: grantOf(runId, status.run.budgetTotal, status.run.deadlineAt, nowMs),
        releaseDispatchId: unknownDispatch?.dispatchId,
      });
      expect(result.run_id).toBe(runId);

      // The ledger of the run holds the grant and the release.
      service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "audit_epoch",
        ownerId: "audit_owner",
        schemaDir: SCHEMA_DIR,
      });
      const after = service.status(runId);
      const events = after.events;
      expect(events.some((event) => event.kind === "budget.granted")).toBe(true);
      expect(events.some((event) => event.kind === "dispatch.released")).toBe(true);
      // The grant gave the run its dispatches and its time back.
      expect(after.run.budgetTotal).toBe(status.run.budgetTotal + 2);
      expect(Date.parse(after.run.deadlineAt)).toBeGreaterThan(Date.parse(status.run.deadlineAt));
      // The released dispatch is over and its message key is never sent
      // again.
      expect(after.outstanding.map((d) => d.dispatchId)).not.toContain(unknownDispatch?.dispatchId);
      expect(port.sends.filter((send) => send.messageKey === unknownKey)).toHaveLength(1);
    } finally {
      service?.close();
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("refuses a decision that was consumed already instead of letting the run go on", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-grant-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-grant-project-"));
    let service: WorkLoopService | undefined;
    try {
      writeFixtureProject(projectDir, { taskRef: "task_resume" });
      writeFactsOfProject(projectDir);
      // The port keeps the message but never answers it: the outcome of
      // the dispatch stays unknown, and a decision of a human is needed.
      const port = new FakeWorkLoopPort({
        roleBySession: roleMapOf(ROLES),
        script: directPassScript,
        sendMode: "accept_lost_ack",
      });

      service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "epoch_one",
        ownerId: "owner_one",
        schemaDir: SCHEMA_DIR,
      });
      const started = service.start(startInputOf(projectDir));
      const runId = started.run.runId;
      await service.advance(runId, { waitForRoles: true });
      const unknownDispatch = service.status(runId).outstanding.find((d) => d.status === "unknown");
      expect(unknownDispatch).toBeDefined();
      const dispatchId = unknownDispatch?.dispatchId ?? "";
      service.close();
      service = undefined;

      const configPath = writeConfigOf(workspace, projectDir);
      const gateway = makeGateway(ROLES.map((binding) => binding.sessionId));
      const submit = async (): Promise<unknown> =>
        resumeWorkLoopCommand({
          configPath,
          runId,
          note: "负责人决定：接受并接续这一轮。",
          port,
          gateway,
          scopeVerifier: async () => scopeOk,
          releaseDispatchId: dispatchId,
        });

      // The first submission consumes the decision.
      await submit();

      service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "audit_epoch",
        ownerId: "audit_owner",
        schemaDir: SCHEMA_DIR,
      });
      const before = service.status(runId);
      const beforeCounts = {
        dispatches: before.dispatches.length,
        reports: before.reports.length,
        consumed: before.run.budgetConsumed,
        reserved: before.run.budgetReserved,
      };
      service.close();
      service = undefined;

      // The second submission of the same decision is refused: it is not
      // a decision that "needs nothing", it is a decision that was spent.
      await expect(submit()).rejects.toMatchObject({
        message: expect.stringContaining("already consumed"),
      });

      service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "audit_epoch",
        ownerId: "audit_owner",
        schemaDir: SCHEMA_DIR,
      });
      const after = service.status(runId);
      // The counts of the run did not move.
      expect({
        dispatches: after.dispatches.length,
        reports: after.reports.length,
        consumed: after.run.budgetConsumed,
        reserved: after.run.budgetReserved,
      }).toEqual(beforeCounts);
      // The ledger holds the one release, and it does not hold the "this
      // time no decision of a human is needed" of the old behaviour.
      const kinds = after.events.map((event) => event.kind);
      expect(kinds.filter((kind) => kind === "dispatch.released")).toHaveLength(1);
      expect(kinds).not.toContain("dispatch.release_not_needed");
    } finally {
      service?.close();
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("refuses a run whose wall clock is spent when nobody granted it anything", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "maef-grant-workspace-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-grant-project-"));
    let service: WorkLoopService | undefined;
    try {
      writeFixtureProject(projectDir, { taskRef: "task_resume" });
      writeFactsOfProject(projectDir);
      const port = new FakeWorkLoopPort({
        roleBySession: roleMapOf(ROLES),
        script: directPassScript,
        sendMode: "accept_lost_ack",
      });

      service = WorkLoopService.open({
        runDir: workspace,
        port,
        epoch: "epoch_one",
        ownerId: "owner_one",
        schemaDir: SCHEMA_DIR,
      });
      const started = service.start(startInputOf(projectDir));
      const runId = started.run.runId;
      await service.advance(runId, { waitForRoles: true });
      const status = service.status(runId);
      service.close();
      service = undefined;

      const nowMs = Date.parse(status.run.deadlineAt) + 1_000;
      await expect(
        resumeWorkLoopCommand({
          configPath: writeConfigOf(workspace, projectDir),
          runId,
          note: "负责人决定：这一轮继续做。",
          port,
          gateway: makeGateway(ROLES.map((binding) => binding.sessionId)),
          scopeVerifier: async () => scopeOk,
          clock: () => nowMs,
        }),
      ).rejects.toMatchObject({ code: expect.stringMatching(/INVALID_INPUT|CONFLICT/) });
    } finally {
      service?.close();
      rmSync(workspace, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
