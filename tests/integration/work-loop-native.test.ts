import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ensureTeam,
  sessionIdOf,
  WorkLoopService,
  SchemaRegistry,
  resolveSchemaDir,
  parseReport,
  checkVersionedReport,
  writeFixtureProject,
  type RoleBinding,
  type RunStatus,
  type WorkLoopRole,
} from "@maef/orchestrator";
import {
  DEFAULT_DENY_POLICY,
  NativeTeamGateway,
  NativeWorkLoopPort,
} from "@maef/adapter-opencode";
import { NativeService, scriptedAnswer, TASK_MARKER } from "../fixtures/native-service.js";

/**
 * The three roles of a run, over the native wire.
 *
 * The runtime is a synthetic service that speaks the wire of OpenCode
 * 2.3.0 and the roles are scripted: this proves how the host drives a
 * real team and how the content of the reports travels, and it proves
 * nothing about what a model can do.
 *
 * What the tests below claim:
 *
 * - one entry point makes the team, starts the run and ends it;
 * - the three roles are three independent top-level sessions;
 * - the content of the report of the Builder reaches the Guardian and
 *   the Orchestrator, and the Guardian really received the original task;
 * - the host writes no report and no judgement of its own;
 * - a run that meets a real gap pauses instead of claiming a success.
 */

const TEAM_KEY = "team-native-loop";
const TASK_REF = "task-native-loop";
const PROJECT_REF = "project-native-loop";
const TASK_INPUT = `write three acceptance scenes for the rule ${TASK_MARKER} and nothing else`;

interface Harness {
  readonly service: NativeService;
  readonly runDir: string;
  readonly directory: string;
}

let harness: Harness;

beforeEach(async () => {
  const directory = mkdtempSync(join(tmpdir(), "maef-native-project-"));
  const runDir = mkdtempSync(join(tmpdir(), "maef-native-run-"));
  const service = await NativeService.start({
    directory,
    providerID: "synthetic-provider",
    modelID: "synthetic-model",
  });
  harness = { service, runDir, directory };
});

afterEach(async () => {
  await harness.service.close();
  rmSync(harness.runDir, { recursive: true, force: true });
  rmSync(harness.directory, { recursive: true, force: true });
});

/** The roles of the team, before they are bound. */
function roleBySession(): Record<string, WorkLoopRole> {
  const map: Record<string, WorkLoopRole> = {};
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    map[sessionIdOf(TEAM_KEY, role)] = role;
  }
  return map;
}

async function runTheLoop(
  options: { readonly budget?: number } = {},
): Promise<{ status: RunStatus; bindings: readonly RoleBinding[] }> {
  const roles = roleBySession();
  const port = new NativeWorkLoopPort({
    baseUrl: harness.service.baseUrl,
    roleBySession: roles,
    timeoutMs: 5000,
  });
  const host = WorkLoopService.open({
    runDir: harness.runDir,
    port,
    epoch: "epoch-native-loop",
    ownerId: "maef-integration",
  });
  try {
    const team = await ensureTeam({
      spec: {
        teamKey: TEAM_KEY,
        directory: harness.directory,
        agents: { orchestrator: "", builder: "", guardian: "" },
        model: { providerId: "synthetic-provider", modelId: "synthetic-model" },
        permissions: DEFAULT_DENY_POLICY,
      },
      bindings: host.database,
      gateway: new NativeTeamGateway({ baseUrl: harness.service.baseUrl, timeoutMs: 5000 }),
    });
    expect(team.ok).toBe(true);
    const started = host.start({
      taskRef: TASK_REF,
      projectRef: PROJECT_REF,
      projectDir: writeFixtureProject(harness.directory, { taskRef: TASK_REF }),
      coreStoreId: "store-native-loop",
      coreEpoch: "epoch-native-loop",
      taskInput: TASK_INPUT,
      roles: team.bindings,
      policy: {
        files: [],
        commands: [],
        network: [],
        budget: options.budget ?? 6,
        wallClockMs: 60_000,
        requestTimeoutMs: 5000,
      },
    });
    const status = await host.advance(started.run.runId, { waitForRoles: true, pollIntervalMs: 20 });
    return { status, bindings: team.bindings };
  } finally {
    host.close();
  }
}

describe("the three roles of a run over the native wire", () => {
  it("the scripted reports obey the received version and keep invalid arrays and artifacts rejected", async () => {
    await runTheLoop();
    const registry = new SchemaRegistry(resolveSchemaDir());
    const seen = new Set<string>();
    for (const prompt of harness.service.prompts) {
      const envelope = JSON.parse(prompt.text) as {
        role_profile: { role: string; output_contract: { schema_version: string } };
      };
      if (!["builder", "guardian"].includes(envelope.role_profile.role)) continue;
      const message = harness.service.messagesOf(prompt.sessionId).find((entry) => entry.type === "assistant")!;
      const body = JSON.parse((message.content ?? []).map((part) => part.text).join("")) as Record<string, unknown>;
      expect(body["schema_version"]).toBe(envelope.role_profile.output_contract.schema_version);
      expect(parseReport(JSON.stringify(body), registry).ok).toBe(true);
      expect(checkVersionedReport(body)).toEqual([]);
      expect(parseReport(JSON.stringify({ ...body, test_evidence: "" }), registry).ok).toBe(false);
      expect(checkVersionedReport({ ...body, artifacts: ["not-a-versioned-artifact"] }).length).toBeGreaterThan(0);
      seen.add(envelope.role_profile.role);
    }
    expect([...seen].sort()).toEqual(["builder", "guardian"]);
  });

  it("runs the loop from the contract to the summary", async () => {
    const { status } = await runTheLoop();
    expect(status.run.state).toBe("completed");
    expect(status.blockedReason).toBeNull();
    // The contract, the assignment of the Builder, the control message,
    // the assignment of the Guardian and the control message: five
    // dispatches of the host.
    expect(status.dispatches).toHaveLength(5);
    expect(status.dispatches.map((dispatch) => dispatch.targetRole)).toEqual([
      "orchestrator",
      "builder",
      "orchestrator",
      "guardian",
      "orchestrator",
    ]);
    expect(status.reports).toHaveLength(2);
    expect(status.reports.map((report) => report.role)).toEqual(["builder", "guardian"]);
  });

  it("binds three independent top-level sessions and creates nothing twice", async () => {
    const { bindings } = await runTheLoop();
    expect(bindings).toHaveLength(3);
    expect(new Set(bindings.map((binding) => binding.sessionId)).size).toBe(3);
    for (const binding of bindings) {
      expect(binding.synthetic).toBe(false);
      expect(binding.nativeProof?.topLevel).toBe(true);
    }
    // Three sessions were created, and the runtime was asked once for
    // each of them.
    expect(harness.service.creates).toBe(3);
    expect(harness.service.sessionIds).toHaveLength(3);
  });

  it("hands the content of the report of the Builder to the Guardian and the Orchestrator", async () => {
    const { status } = await runTheLoop();
    const builder = status.reports.find((report) => report.role === "builder")!;
    const guardian = status.reports.find((report) => report.role === "guardian")!;
    const builderSummary = String(builder.body["summary"]);
    const guardianSummary = String(guardian.body["summary"]);

    // The Builder received the original task of the human.
    expect(builderSummary).toContain(TASK_MARKER);
    // The Guardian received the original task and the product that the
    // Builder really delivered.
    expect(guardianSummary).toContain(TASK_MARKER);
    expect(guardianSummary).toContain(builderSummary);
    expect(guardian.body["outcome"]).toBe("approved");

    // The Orchestrator received the content of the report as well: the
    // instruction that it gave to the Guardian quotes the delivery.
    const guardianDispatch = status.dispatches.find((dispatch) => dispatch.targetRole === "guardian")!;
    const body = harness.service.messagesOf(guardianDispatch.targetSessionId).find((message) =>
      message.id === guardianDispatch.messageKey,
    );
    expect(body).toBeDefined();
    const envelope = JSON.parse(String(body!.text)) as {
      task_input: string;
      reports: { role: string; summary: string }[];
    };
    const indexedTask = readFileSync(join(harness.runDir, "tasks", "task-input.md"), "utf8");
    expect(indexedTask).toBe(TASK_INPUT);
    expect(envelope.task_input).toContain("task-input.md");
    expect(envelope.task_input).toContain(createHash("sha256").update(indexedTask).digest("hex"));
    expect(envelope.reports.length).toBeGreaterThan(0);
    expect(envelope.reports[0]!.summary).toBe(builderSummary);
  });

  it("writes no report and no judgement of its own", async () => {
    const { status } = await runTheLoop();
    // One prompt of the host for every dispatch, and one answer of the
    // runtime for every prompt: the host did not answer a role itself.
    expect(harness.service.prompts).toHaveLength(5);
    for (const report of status.reports) {
      const answers = harness.service
        .messagesOf(report.sessionId)
        .filter((message) => message.type === "assistant")
        .map((message) => (message.content ?? []).map((part) => part.text).join(""));
      expect(answers).toHaveLength(1);
      expect(JSON.parse(answers[0]!)).toEqual(report.body);
    }
  });

  it("hands the rules of the role to every role", async () => {
    // The profile of the role is not a rule of the host alone: it is in
    // the text that the role really received.
    await runTheLoop();
    const profiles = harness.service.prompts.map((prompt) => {
      const envelope = JSON.parse(prompt.text) as {
        kind: string;
        target_role?: string;
        role_profile?: {
          role: string;
          duty: string;
          forbidden: string[];
          output_contract: {
            schema_id: string;
            schema_version: string;
            required_fields: string[];
            document: { required?: string[] };
          };
        };
      };
      return { kind: envelope.kind, target: envelope.target_role, profile: envelope.role_profile };
    });
    expect(profiles).toHaveLength(5);

    for (const entry of profiles) {
      expect(entry.profile).toBeDefined();
      expect(entry.profile!.duty.length).toBeGreaterThan(0);
      expect(entry.profile!.forbidden.length).toBeGreaterThan(0);
      expect(entry.profile!.output_contract.schema_id).toMatch(/work-loop-(intent|report)\.schema\.json/);
      expect(entry.profile!.output_contract.required_fields.length).toBeGreaterThan(0);
      const rootRequired = entry.profile!.output_contract.document.required ?? [];
      // The fields that the version of the contract adds: the intent of
      // the version 0.2.0 carries the plan of the round, and the report of
      // the versions 0.2.0 and 0.3.0 carries the artifacts, the criteria,
      // the evidence of the tests, the limitations and the open items.
      const isIntent = /work-loop-intent/.test(entry.profile!.output_contract.schema_id);
      const versionRequired = isIntent
        ? (entry.profile!.output_contract.schema_version === "0.2.0" ? ["plan"] : [])
        : (entry.profile!.output_contract.schema_version === "0.1.0"
          ? []
          : ["artifacts", "ac_refs", "test_evidence", "limitations", "open_items"]);
      expect(entry.profile!.output_contract.required_fields).toEqual([...new Set([...rootRequired, ...versionRequired])]);
    }

    // The contract of the answer of the Orchestrator is the contract of
    // the intent, and the contract of the two other roles is the
    // contract of the report.
    const orchestrator = profiles.filter((entry) => entry.profile?.role === "orchestrator");
    expect(orchestrator.length).toBe(3);
    for (const entry of orchestrator) {
      expect(entry.profile!.output_contract.schema_id).toMatch(/work-loop-intent/);
      expect(entry.profile!.output_contract.required_fields).toContain("decision");
    }
    const builder = profiles.filter((entry) => entry.profile?.role === "builder");
    expect(builder).toHaveLength(1);
    expect(builder[0]!.kind).toBe("assignment");
    expect(builder[0]!.target).toBe("builder");
    expect(builder[0]!.profile!.output_contract.schema_id).toMatch(/work-loop-report/);
    expect(builder[0]!.profile!.output_contract.required_fields).toContain("outcome");

    const guardian = profiles.filter((entry) => entry.profile?.role === "guardian");
    expect(guardian).toHaveLength(1);
    expect(guardian[0]!.kind).toBe("assignment");
    expect(guardian[0]!.target).toBe("guardian");
    expect(guardian[0]!.profile!.output_contract.schema_id).toMatch(/work-loop-report/);
    expect(guardian[0]!.profile!.output_contract.required_fields).toContain("outcome");
  });

  it("pauses the run when a role does not get its rules", async () => {
    // A host that sends the task but not the rules of the role leaves
    // the role without the contract of its answer. The stand-in answers
    // with what it received and the run pauses instead of pretending
    // that the role answered.
    const service = await NativeService.start({
      directory: harness.directory,
      providerID: "synthetic-provider",
      modelID: "synthetic-model",
      answer: (input) => {
        const envelope = JSON.parse(JSON.stringify(input.envelope)) as Record<string, unknown>;
        delete envelope["role_profile"];
        return scriptedAnswer({ ...input, envelope });
      },
    });
    const previous = harness.service;
    harness = { ...harness, service };
    await previous.close();
    const { status } = await runTheLoop();
    expect(status.run.state).toBe("paused");
    expect(status.reports).toHaveLength(0);
  });

  it("pauses when the Guardian finds a real gap", async () => {
    const service = await NativeService.start({
      directory: harness.directory,
      providerID: "synthetic-provider",
      modelID: "synthetic-model",
      answer: (input) => {
        const answer = scriptedAnswer(input);
        if (input.role !== "guardian") return answer;
        const body = JSON.parse(answer) as Record<string, unknown>;
        body["outcome"] = "defect_found";
        body["summary"] = `${String(body["summary"])} but one scene is missing`;
        return JSON.stringify(body);
      },
    });
    const previous = harness.service;
    harness = { ...harness, service };
    await previous.close();
    const { status } = await runTheLoop();
    expect(status.run.state).toBe("paused");
    expect(status.blockedReason).toBe("closure_incomplete");
  });

  it("pauses when another input reaches the session", async () => {
    harness.service.injectForeignInput = true;
    const { status } = await runTheLoop();
    expect(status.run.state).toBe("paused");
    expect(status.blockedReason).toBe("foreign_input");
  });

  it("does not pause when the runtime writes the notice of a background command", async () => {
    // The runtime writes a notice into the session of a role when a
    // command that the role itself started has ended. The run goes on:
    // the notice is a record of the runtime and not an input of somebody
    // else.
    harness.service.injectShellNotice = true;
    const { status } = await runTheLoop();
    expect(status.run.state).toBe("completed");
    expect(status.blockedReason).toBeNull();
    expect(status.reports).toHaveLength(2);
  });

  it("pauses when the budget does not pay for the whole loop", async () => {
    const { status } = await runTheLoop({ budget: 3 });
    expect(status.run.state).toBe("paused");
    expect(status.blockedReason).toBe("budget_exhausted");
  });
});
