import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The host asks the rule of the stage whether it refuses.
 *
 * The lesson of the real round `meetus-004-r8`: whether a decision that
 * breaks the rule of the stage is refused depended on the order the
 * Orchestrator happened to choose. The host asks the rule itself, once,
 * at the start of the run, and writes the verdict into the ledger of the
 * run as the event `stage.refusal_probe`.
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

describe("the probe of the stage refusal", () => {
  it("writes the verdict of the rule into the ledger of the run", async () => {
    const runDir = mkdtempSync(join(tmpdir(), "maef-stage-probe-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-stage-probe-project-"));
    writeFixtureProject(projectDir, { taskRef: "task_probe" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = WorkLoopService.open({
      runDir,
      port,
      epoch: "epoch_test",
      ownerId: "owner_test",
    });
    const input: WorkLoopStartInput = {
      taskRef: "task_probe",
      projectRef: "project_probe",
      projectDir,
      coreStoreId: "store_test",
      coreEpoch: "epoch_core_test",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: ROLES,
      policy: POLICY,
    };
    try {
      const started = service.start(input);
      const status = service.status(started.run.runId);
      const probe = status.events.find((event) => event.kind === "stage.refusal_probe");
      expect(probe).toBeDefined();
      const detail = probe!.detail as Record<string, unknown>;
      // The rule of the stage refuses a dispatch of the Guardian before
      // the Builder delivered anything, and the probe says so.
      expect(detail["refused"]).toBe(true);
      expect(detail["reason"]).toBe("stage_violation");
      expect(detail["target_role"]).toBe("guardian");
    } finally {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
