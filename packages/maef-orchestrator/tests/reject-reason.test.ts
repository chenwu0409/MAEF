/**
 * The reason of a rejected dispatch.
 *
 * A dispatch that the host refused is a dispatch that nobody can read
 * afterwards: the ledger of the round says that the answer was refused,
 * and it says nothing about **why**. The real round of meet-us on
 * 2026-11-28 refused its first dispatch and left no reason at all: the
 * only way to find out what had happened was to read the event stream by
 * hand and to guess.
 *
 * The reason is the **fixed code** of the refusal and never the output of
 * the child process: the output of a child is text that may carry a
 * secret, and it is not copied into a reason, into a step or into the
 * evidence of a round.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import type { FakeScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import { WorkLoopStore } from "../src/store";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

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
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-reject-reason-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-reject-reason-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_reason" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function makeInput(overrides: Partial<WorkLoopStartInput> = {}): WorkLoopStartInput {
  return {
    taskRef: "task_reason",
    projectRef: "project_reason",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
    ...overrides,
  };
}

/** The Orchestrator names a fact that the run may not use, and then one that it may. */
const reasonScript: FakeScript = {
  name: "knowledge_reference_invalid",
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

describe("the reason of a rejected dispatch", () => {
  it("is written on the dispatch itself", async () => {
    const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: reasonScript });
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_one",
      ownerId: "owner_one",
    });
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      const rejected = status.dispatches.find((dispatch) => dispatch.status === "rejected");
      expect(rejected).toBeDefined();
      // The reason is the fixed code of the refusal.
      expect(rejected?.rejectReason).toBe("knowledge_reference_invalid");
      // It is never the output of the child process: a reason holds a
      // code and nothing else.
      expect(String(rejected?.rejectReason)).not.toContain(" ");
    } finally {
      service.close();
    }
  });

  it("is in the ledger of the round and in the dump of it", async () => {
    const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: reasonScript });
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_one",
      ownerId: "owner_one",
    });
    try {
      const started = service.start(makeInput());
      await service.advance(started.run.runId);

      // The file of the ledger is read with the store itself: the column
      // is there, and the row of the refused dispatch carries the reason.
      const file = join(workspace, "work-loop.db");
      const store = WorkLoopStore.openReadOnly(file);
      try {
        const rows = store.listDispatches(started.run.runId);
        const rejected = rows.find((dispatch) => dispatch.status === "rejected");
        expect(rejected?.rejectReason).toBe("knowledge_reference_invalid");
      } finally {
        store.close();
      }
    } finally {
      service.close();
    }
  });

  it("is empty for a dispatch that was never refused", async () => {
    const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: reasonScript });
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_one",
      ownerId: "owner_one",
    });
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      const accepted = status.dispatches.find((dispatch) => dispatch.status !== "rejected");
      expect(accepted?.rejectReason).toBeNull();
    } finally {
      service.close();
    }
  });
});
