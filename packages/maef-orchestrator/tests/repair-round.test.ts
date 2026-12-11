import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { repairableScript, type FakeScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The repair of an answer that does not satisfy the form of its contract.
 *
 * A role that answers with a body the contract does not accept is asked
 * for its answer again, in the same session, and the run goes on. The
 * host asks for the answer and not for the work again, and it asks at most
 * two times before the run pauses.
 *
 * The refusals that are about the meaning of an answer are not repairs:
 * they pause the run, as they did before.
 */

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

let workspace: string;
let projectDir: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-repair-round-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-repair-round-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_repair" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function makePort(script: FakeScript): FakeWorkLoopPort {
  return new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script });
}

function makeInput(overrides: Partial<WorkLoopStartInput> = {}): WorkLoopStartInput {
  return {
    taskRef: "task_repair",
    projectRef: "project_repair",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
    ...overrides,
  };
}

function openService(port: FakeWorkLoopPort): WorkLoopService {
  return WorkLoopService.open({
    runDir: workspace,
    port,
    epoch: "epoch_one",
    ownerId: "owner_one",
  });
}

describe("the repair of an answer", () => {
  it("asks the role for its answer again and goes on when the second answer is right", async () => {
    const port = makePort(repairableScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The run closes: an answer that has to be asked for again is not the
      // end of a run.
      expect(status.run.state).toBe("completed");
      expect(status.pauses).toHaveLength(0);
      expect(status.reports.map((report) => `${report.role}:${String(report.body["outcome"])}`)).toEqual([
        "builder:delivered",
        "guardian:approved",
      ]);

      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs).toHaveLength(1);
      expect(repairs[0]?.detail["role"]).toBe("builder");
      expect(repairs[0]?.detail["reason"]).toBe("invalid_report");
      expect(repairs[0]?.detail["attempt"]).toBe(1);

      // The attempt that was refused is closed before the repair is sent,
      // so that one session never has two open dispatches.
      const refused = status.dispatches.filter((dispatch) => dispatch.status === "rejected");
      expect(refused).toHaveLength(1);
      expect(refused[0]?.targetRole).toBe("builder");
      expect(status.outstanding).toHaveLength(0);
    } finally {
      service.close();
    }
  });

  it("writes the reports it asked for into a decision that names none", async () => {
    const port = makePort(repairableScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The Orchestrator named no report in its decision. The host wrote
      // the reports it had asked for into the decision and said so.
      const normalized = status.events.filter((event) => event.kind === "answer.normalized");
      const decision = normalized.find(
        (event) => event.detail["role"] === "orchestrator",
      );
      expect(decision).toBeDefined();
      const changed = decision?.detail["changed"] as Record<string, { was: unknown; now: unknown }>;
      expect(Object.keys(changed)).toContain("prior_reports");
      expect(changed["prior_reports"]?.was).toEqual([]);
      const builderReport = status.reports.find((report) => report.role === "builder");
      expect(changed["prior_reports"]?.now).toEqual([builderReport?.reportId]);
    } finally {
      service.close();
    }
  });

  it("drops the fields a report carries beyond its contract and records them", async () => {
    const script: FakeScript = {
      name: "direct_pass",
      faultInjection: false,
      description: "the Builder copies a field of the envelope into its report",
      turns: {
        orchestrator: [
          {
            respond: (context) => ({
              body: {
                schema_version: "0.1.0",
                run_id: context.runId,
                task_ref: context.taskRef,
                decision: "dispatch",
                target_role: "builder",
                instruction: "Implement the agreed change inside the allowed paths.",
                files: ["packages/maef-orchestrator/src"],
                commands: ["pnpm run test"],
                network: [],
                prior_reports: [],
                reason: "the task contract lets the Builder start",
              },
            }),
          },
        ],
        builder: [
          {
            respond: (context) => ({
              body: {
                schema_version: "0.1.0",
                run_id: context.runId,
                dispatch_id: context.dispatchId ?? "",
                role: "builder",
                outcome: "delivered",
                summary: "The change is implemented inside the allowed paths.",
                // A field of the envelope that is not a field of the report.
                task_ref: context.taskRef,
              },
            }),
          },
        ],
        guardian: [],
      },
    };
    const port = makePort(script);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The report is accepted: the field that is not part of the contract
      // is dropped, and the run says which one it was.
      expect(status.reports).toHaveLength(1);
      expect(status.reports[0]?.body["task_ref"]).toBeUndefined();
      const normalized = status.events.filter((event) => event.kind === "answer.normalized");
      const report = normalized.find((event) => event.detail["role"] === "builder");
      expect(report?.detail["dropped"]).toEqual(["task_ref"]);
    } finally {
      service.close();
    }
  });

  it("never executes a forbidden proposal and pauses after two correction requests", async () => {
    // Repeated proposals remain denied; correction is bounded and grants nothing.
    const script: FakeScript = {
      name: "direct_pass",
      faultInjection: false,
      description: "the Orchestrator asks for a path that the human did not grant",
      turns: {
        orchestrator: [
          {
            respond: (context) => ({
              body: {
                schema_version: "0.1.0",
                run_id: context.runId,
                task_ref: context.taskRef,
                decision: "dispatch",
                target_role: "builder",
                instruction: "Implement the agreed change inside the allowed paths.",
                files: ["secrets/private"],
                commands: ["pnpm run test"],
                network: [],
                prior_reports: [],
                reason: "the work needs the private folder",
              },
            }),
          },
        ],
        builder: [],
        guardian: [],
      },
    };
    const repeated = { ...script, turns: { ...script.turns, orchestrator: Array.from({length: 3}, () => script.turns.orchestrator[0]!) } };
    const port = makePort(repeated);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("policy_violation");
      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs).toHaveLength(2);
      expect(status.dispatches.every(d => d.targetRole === "orchestrator")).toBe(true);
    } finally {
      service.close();
    }
  });
});
