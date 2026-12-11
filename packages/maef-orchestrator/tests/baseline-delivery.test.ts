import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCodingTeamBaseline } from "../src/baseline";
import { decodeEnvelope } from "../src/protocol";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput, WorkLoopRole } from "../src/types";

/**
 * What the three roles really receive.
 *
 * The other tests of the baseline prove that the asset holds the approved
 * text. This one proves that the host sends that text: it reads the
 * messages that the host wrote into the sessions of the three roles and
 * checks the rules, the identity of the role and the contract of the
 * answer of every one of them.
 *
 * The stand-in answers from the script; it proves nothing about the work
 * of a model. It does prove what was written into the session.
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
  workspace = mkdtempSync(join(tmpdir(), "maef-baseline-delivery-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-baseline-delivery-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_delivery" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function input(taskInput: string): WorkLoopStartInput {
  return {
    taskRef: "task_delivery",
    projectRef: "project_delivery",
    projectDir,
    coreStoreId: "store_delivery",
    coreEpoch: "epoch_core_delivery",
    taskInput,
    roles: ROLES,
    policy: POLICY,
  };
}

describe("what every role really receives", () => {
  it("sends the rules, the identity and the contract of the answer to each role", async () => {
    const baseline = loadCodingTeamBaseline();
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = WorkLoopService.open({
      runDir: join(workspace, "run"),
      port,
      epoch: "epoch_delivery",
      ownerId: "owner_delivery",
    });
    try {
      const started = service.start(input("Deliver the agreed change inside the granted scope."));
      await service.advance(started.run.runId);
    } finally {
      service.close();
    }

    // Every role of the team really got a message.
    const byRole = new Map<WorkLoopRole, ReturnType<typeof decodeEnvelope>[]>();
    for (const send of port.sends) {
      const envelope = decodeEnvelope(send.text);
      expect(envelope, `the message of ${send.sessionId} is not an envelope`).not.toBeNull();
      const list = byRole.get(envelope!.kind === "assignment" ? envelope!.target_role : "orchestrator") ?? [];
      list.push(envelope!);
      byRole.set(envelope!.kind === "assignment" ? envelope!.target_role : "orchestrator", list);
    }
    for (const role of ["orchestrator", "builder", "guardian"] as const) {
      expect(byRole.get(role)?.length ?? 0).toBeGreaterThan(0);
    }

    for (const [role, envelopes] of byRole) {
      const text = baseline.roles[role];
      for (const envelope of envelopes) {
        const profile = envelope!.role_profile;
        // The identity of the asset that the rules come from.
        expect(profile.baseline_id).toBe(baseline.baselineId);
        expect(profile.baseline_version).toBe(baseline.version);
        expect(profile.baseline_sha256).toBe(baseline.sha256);
        // The eight common rules, word for word.
        expect(profile.common_rules.map((rule) => rule.id)).toEqual(
          baseline.commonRules.map((rule) => rule.id),
        );
        expect(profile.common_rules.map((rule) => rule.text)).toEqual(
          baseline.commonRules.map((rule) => rule.text),
        );
        // The identity of the role and its own text.
        expect(profile.role).toBe(role);
        expect(profile.title).toBe(text.title);
        expect(profile.duty).toBe(text.duty);
        expect(profile.must_do).toEqual([...text.mustDo]);
        expect(profile.forbidden).toEqual([...text.forbidden]);
        expect(profile.minimum_delivery).toBe(text.minimumDelivery);
        // The contract of the answer, as the root writes it.
        expect(profile.output_contract.schema_id).toContain(baseline.outputSchemas[role]);
        expect(profile.output_contract.required_fields.length).toBeGreaterThan(0);
        expect(profile.output_contract.document["$id"]).toBe(profile.output_contract.schema_id);
      }
    }
  });

  it("keeps the rules of the roles when the task changes", async () => {
    const baseline = loadCodingTeamBaseline();
    const profiles: string[] = [];
    for (const taskInput of [
      "Deliver the agreed change inside the granted scope.",
      "A completely different task: repair the parser and keep the behaviour.",
    ]) {
      const port = new FakeWorkLoopPort({
        roleBySession: roleMapOf(ROLES),
        script: directPassScript,
      });
      const service = WorkLoopService.open({
        runDir: join(workspace, `run-${profiles.length}`),
        port,
        epoch: "epoch_delivery",
        ownerId: "owner_delivery",
      });
      try {
        const started = service.start(input(taskInput));
        await service.advance(started.run.runId);
      } finally {
        service.close();
      }
      const envelope = decodeEnvelope(port.sends[0]!.text);
      profiles.push(JSON.stringify(envelope!.role_profile));
      // The task travels with the message; the rules do not change.
      expect(envelope!.task_input).toBe(taskInput);
    }
    expect(profiles[0]).toBe(profiles[1]);
    expect(profiles[0]).toContain(baseline.commonRules[0]!.id);
  });

  it("does not put the task, the reports, the permissions or the budget into the rules", () => {
    const baseline = loadCodingTeamBaseline();
    const text = JSON.stringify(baseline);
    // The fixed baseline holds the rules of the roles and the references
    // of the project rules. The task of the run, the reports, the
    // permission policy and the budget are part of the run.
    expect(text).not.toContain("Deliver the agreed change");
    expect(text).not.toContain("budget_total");
    expect(text).not.toContain("deny");
  });
});
