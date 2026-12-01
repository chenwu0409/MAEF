import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import type { FakeScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The knowledge that a decision names.
 *
 * A decision that names a fact the run may not use is a mistake of the
 * shape of the answer: the host knows the facts that may be named and asks
 * the Orchestrator for its answer again. The run does not stop for it, and
 * the fault is recorded as the one of the output format.
 *
 * A pause closes the dispatch that it answers, so that the session of the
 * role may take the next message when the run goes on.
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
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-knowledge-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-knowledge-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_knowledge" });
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
    taskRef: "task_knowledge",
    projectRef: "project_knowledge",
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

/** The Orchestrator that names a fact that the run may not use, and then one that it may. */
const knowledgeScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the Orchestrator names knowledge that the run may not use",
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
            knowledge_refs: ["AC-005"],
            reason: "the work is based on the acceptance criteria",
          },
        }),
      },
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
            knowledge_refs: ["fixture-decision-core"],
            reason: "the work is based on the current decision of the project",
          },
        }),
      },
    ],
    builder: [],
    guardian: [],
  },
};

describe("the knowledge that a decision names", () => {
  it("asks the Orchestrator for its answer again instead of stopping the run", async () => {
    const port = makePort(knowledgeScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The run is not stopped for the illegal fact: a fact that the run
      // may not use is a mistake of the shape of the answer, not a
      // decision that leaves the scope.
      expect(status.pauses.map((pause) => pause.reason)).not.toContain("knowledge_reference_invalid");

      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs).toHaveLength(1);
      expect(repairs[0]?.detail["reason"]).toBe("knowledge_reference_invalid");
      expect(repairs[0]?.detail["role"]).toBe("orchestrator");

      // The refusal of the answer is recorded as the model fault of the
      // output format.
      const failures = status.events.filter((event) => event.kind === "model.failure");
      expect(failures).toHaveLength(1);
      expect(failures[0]?.detail["category"]).toBe("output_format");
      expect(String(failures[0]?.detail["description"])).toContain("fixture-decision-core");
    } finally {
      service.close();
    }
  });

  it("tells the Orchestrator which facts it may name", async () => {
    const port = makePort(knowledgeScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The note of the repair names the facts that are current: the host
      // knows the answer and does not ask a human for it.
      const repair = status.events.find((event) => event.kind === "answer.repair_requested");
      const detail = String(repair?.detail["detail"] ?? "");
      expect(detail).toContain("fixture-decision-core");
      expect(detail).toContain("fixture-background-scope");
      expect(detail).toContain("fixture-guide-safety");
      expect(detail).toContain("left out entirely");
    } finally {
      service.close();
    }
  });

  it("goes on after the answer that names no illegal fact", async () => {
    const port = makePort(knowledgeScript);
    const service = openService(port);
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The second answer was accepted: the run reached the Builder.
      const dispatched = status.events.filter((event) => event.kind === "dispatch.prepared");
      expect(dispatched.some((event) => event.detail["target_role"] === "builder")).toBe(true);
    } finally {
      service.close();
    }
  });
});

describe("the dispatch that a pause answers", () => {
  it("is closed by the pause, so that the session may take the next message", async () => {
    const script: FakeScript = {
      name: "out_of_scope",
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
      // The dispatch that the pause answers is over: the run paused
      // instead of taking its answer.
      expect(status.outstanding).toHaveLength(0);
      const open = status.dispatches.filter((dispatch) =>
        ["prepared", "claimed", "sent", "acknowledged"].includes(dispatch.status),
      );
      expect(open).toHaveLength(0);
    } finally {
      service.close();
    }
  });
});
