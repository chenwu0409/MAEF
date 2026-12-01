import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { WorkLoopService } from "../../maef-orchestrator/src/service.js";
import { FakeWorkLoopPort, roleMapOf } from "../../maef-orchestrator/src/fakes/fake-port.js";
import { directPassScript } from "../../maef-orchestrator/src/fakes/scripts.js";
import { writeFixtureProject } from "../../maef-orchestrator/src/fakes/project-fixture.js";
import { decodeEnvelope } from "../../maef-orchestrator/src/protocol.js";
import type { RoleBinding } from "../../maef-orchestrator/src/types.js";
import { prepareRound } from "../src/prepare.js";
import { readRoundSpec } from "../src/round-spec.js";
import { makeRoundFixture, fixtureModelChoice } from "./helpers.js";

it("delivers the frozen task through the real service message path, with the original request intact", async () => {
  const f = makeRoundFixture();
  const roles: RoleBinding[] = ["orchestrator", "builder", "guardian"].map((role) => ({
    role: role as RoleBinding["role"], sessionId: `synthetic-${role}`, synthetic: true,
  }));
  let service: WorkLoopService | undefined;
  try {
    writeFixtureProject(f.projectDir, { taskRef: "task_managed" });
    // The fixture project writes a ledger of its own, so the card of the
    // round is the card of that ledger: the configuration names it.
    writeFileSync(f.configFile, JSON.stringify({ run_id: f.spec.run_id, task_ref: "task_managed" }, null, 2) + "\n", "utf8");
    const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: fixtureModelChoice() });
    expect(prepared.ok).toBe(true);
    const spec = readRoundSpec(prepared.spec_file!);
    const config = JSON.parse(readFileSync(spec.materials.config, "utf8"));
    const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(roles), script: directPassScript });
    const runDir = join(f.root, "delivery");
    mkdirSync(runDir);
    service = WorkLoopService.open({ runDir, port, epoch: "epoch_managed", ownerId: "owner_managed" });
    const started = service.start({
      taskRef: "task_managed", projectRef: "project_managed", projectDir: f.projectDir,
      coreStoreId: "store_managed", coreEpoch: "epoch_core", taskInput: config.task_input, roles,
      policy: { files: ["src"], commands: [], network: [], budget: 10, wallClockMs: 900_000, requestTimeoutMs: 5000 },
    });
    await service.advance(started.run.runId);
    expect(port.sends[0]!.sessionId).toBe("synthetic-orchestrator");
    const envelope = decodeEnvelope(port.sends[0]!.text)!;
    expect(envelope.role_profile.role).toBe("orchestrator");
    // F-21 can transport the full task by index instead of duplicating it in the message.
    const task = envelope.task_input.startsWith("# MAEF managed")
      ? envelope.task_input : readFileSync(join(runDir, "tasks", "task-input.md"), "utf8");
    expect(task).toBe(config.task_input);
    // The plan of the round is the structured landing place of the scheme
    // of the Orchestrator since the switch of the contract: the reason
    // carries the reason of the decision and the plan carries the scheme.
    expect(task).toContain("首条编排决定的 plan");
    expect(envelope.task_input).toContain("plan 字段");
    // The original request is carried intact, and the binding of the card
    // is written after it by the host.
    expect(task).toContain(readFileSync(f.taskInputFile, "utf8"));
    expect(task).toContain("本轮任务卡：`task_managed`");
    expect(task).toContain("本轮不处理该卡遗留项");
    if (!envelope.task_input.startsWith("# MAEF managed")) expect(envelope.task_input).toContain("task-input.md");
  } finally { service?.close(); f.cleanup(); }
});
