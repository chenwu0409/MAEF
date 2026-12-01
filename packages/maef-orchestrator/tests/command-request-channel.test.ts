import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import type { FakeScript, FakeTurn } from "../src/fakes/scripts";
import {
  checkVersionedReport,
  parseReport,
  reportVersionRules,
  type ReportDocument,
} from "../src/contracts";
import { SchemaRegistry, resolveSchemaDir } from "../src/schema";
import { decodeEnvelope, type AssignmentEnvelope, type ControlEnvelope } from "../src/protocol";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The channel of the requests of the reviewer.
 *
 * The reviewer walks a limited list of commands. A command that is not on
 * that list is neither run nor swallowed: the reviewer writes the request
 * down, the host records it for the owner, and the host grants nothing.
 *
 * The tests below hold the three facts apart: the request is accepted by
 * the contract of the version 0.3.0, it reaches the ledger of the run, and
 * it widens nothing.
 */

const registry = new SchemaRegistry(resolveSchemaDir());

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

const REQUESTED_COMMAND = "cmd /c F:/projects/MAEF/templates/rounds/helpers/verify-extra.cmd";

function harness(script: FakeScript) {
  const runDir = mkdtempSync(join(tmpdir(), "maef-request-channel-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-request-channel-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_request" });
  const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_test",
    ownerId: "owner_test",
  });
  const input: WorkLoopStartInput = {
    taskRef: "task_request",
    projectRef: "project_request",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core_test",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
  };
  return {
    port,
    service,
    input,
    runDir,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

/** The report of the reviewer of the version 0.3.0 that asks for a command. */
function guardianReportOf030(requests: readonly unknown[] = []): Record<string, unknown> {
  return {
    schema_version: "0.3.0",
    run_id: "run_request",
    dispatch_id: "dsp_request",
    role: "guardian",
    outcome: "approved",
    summary: "The delivery is reviewed; one command is missing for the whole route.",
    artifacts: [
      {
        kind: "file",
        path: "packages/maef-orchestrator/src/protocol.ts",
        version: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
      },
    ],
    findings: [
      {
        summary: "The route of the review could not be walked to the end.",
        reviewed_version: "0.3.0",
        ac_refs: ["AC-104"],
        severity: "minor",
        evidence: {
          reproduction: "Ask for the second route of the review.",
          observed: "The command of that route is not on the approved list.",
        },
        recommended_action: "The owner decides on the request.",
        status: "open",
      },
    ],
    ac_refs: ["AC-104"],
    test_evidence: [{ command: "pnpm exec vitest run packages", exit_code: 0 }],
    limitations: ["the second route of the review was not walked to the end"],
    open_items: ["the request of the command is open"],
    verification_plan: {
      assumptions: ["the first route of the review says what the second one says"],
      routes: [
        {
          purpose: "To see the second route of the review.",
          route: "Run the second command of the review.",
          command: REQUESTED_COMMAND,
        },
      ],
    },
    ...(requests.length > 0 ? { command_requests: requests } : {}),
  };
}

/** The request of a command, as the reviewer writes it. */
const REQUEST = {
  command: REQUESTED_COMMAND,
  purpose: "To walk the second route of the review to the end.",
  expected_outputs: ["Java/meetus-api/target/surefire-reports"],
};

describe("the contract of the requests of the reviewer", () => {
  it("accepts a request of the version 0.3.0 that names the command and the purpose", () => {
    const parsed = parseReport(JSON.stringify(guardianReportOf030([REQUEST])), registry);
    expect(parsed.ok).toBe(true);
  });

  it("opens the channel in the version 0.3.0 and in no other version", () => {
    expect(reportVersionRules("0.3.0")?.commandRequests).toBe(true);
    expect(reportVersionRules("0.2.0")?.commandRequests).toBe(false);
    expect(reportVersionRules("0.1.0")?.commandRequests).toBe(false);
  });

  it("refuses a report of a version that does not open the channel", () => {
    const report = {
      ...guardianReportOf030([REQUEST]),
      schema_version: "0.2.0",
      findings: ["The route of the review could not be walked to the end."],
    };
    const violations = checkVersionedReport(report);
    expect(violations.map((violation) => violation.path)).toContain("$.command_requests");
    expect(violations.map((violation) => violation.message)).toContain(
      "the report of the version 0.2.0 does not carry the requests of the reviewer",
    );
  });

  it("refuses a request that names no command", () => {
    const violations = checkVersionedReport(guardianReportOf030([{ purpose: "why" }]));
    expect(violations.map((violation) => violation.path)).toContain(
      "$.command_requests[0].command",
    );
  });

  it("refuses a request that names no purpose", () => {
    const violations = checkVersionedReport(guardianReportOf030([{ command: REQUESTED_COMMAND }]));
    expect(violations.map((violation) => violation.path)).toContain(
      "$.command_requests[0].purpose",
    );
  });

  it("asks the reviewer for a verification plan and never for a request", () => {
    // The plan is asked of the Guardian; the request is not asked of
    // anybody: a reviewer that needs no other command writes no request.
    const broken = guardianReportOf030();
    delete (broken as Record<string, unknown>)["verification_plan"];
    const problems = checkVersionedReport(broken);
    expect(problems).toEqual([]);
    const document = guardianReportOf030() as unknown as ReportDocument;
    delete (document as unknown as Record<string, unknown>)["verification_plan"];
    expect(
      reportVersionRules("0.3.0")?.verificationPlanForGuardian,
    ).toBe(true);
  });
});

/** The turn of the reviewer that asks for a command. */
const GUARDIAN_TURN_030: FakeTurn = {
  respond: (context) => ({
    body: {
      ...guardianReportOf030([REQUEST]),
      run_id: context.runId,
      dispatch_id: context.dispatchId ?? "",
    },
  }),
};

/** The turn of the builder: a report of the version 0.1.0. */
const BUILDER_TURN: FakeTurn = {
  respond: (context) => ({
    body: {
      schema_version: "0.1.0",
      run_id: context.runId,
      dispatch_id: context.dispatchId ?? "",
      role: "builder",
      outcome: "delivered",
      summary: "The change is implemented inside the allowed paths.",
      artifacts: ["packages/maef-orchestrator/src/protocol.ts"],
      findings: [],
    },
  }),
};

/** The decision of the orchestrator that hands the work to one role. */
function dispatchTurnOf(
  target: "builder" | "guardian",
  instruction: string,
  reason: string,
): FakeTurn {
  return {
    respond: (context) => ({
      body: {
        schema_version: "0.1.0",
        run_id: context.runId,
        task_ref: context.taskRef,
        decision: "dispatch",
        target_role: target,
        instruction,
        files: ["packages/maef-orchestrator/src"],
        commands: ["pnpm run test"],
        network: [],
        prior_reports: [...context.priorReports],
        reason,
      },
    }),
  };
}

/** The decision of the orchestrator that closes the run. */
function summarizeTurnOf(reason: string): FakeTurn {
  return {
    respond: (context) => ({
      body: {
        schema_version: "0.1.0",
        run_id: context.runId,
        task_ref: context.taskRef,
        decision: "summarize",
        prior_reports: [...context.priorReports],
        reason,
      },
    }),
  };
}

/** The run whose reviewer asks for a command that is not on the list. */
const requestScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the reviewer asks for a command that is not on the approved list",
  turns: {
    orchestrator: [
      dispatchTurnOf("builder", "Implement the agreed change inside the allowed paths.", "the task lets the Builder start"),
      dispatchTurnOf("guardian", "Review the delivery against the task contract.", "the Builder delivered; the Guardian reviews"),
      summarizeTurnOf("the Guardian approved the delivery; the run is done"),
    ],
    builder: [BUILDER_TURN],
    guardian: [GUARDIAN_TURN_030],
  },
};

/** The contract of one assignment, as the host wrote it. */
function contractOf(runDir: string, role: "builder" | "guardian"): Record<string, unknown> | null {
  const directory = join(runDir, "contracts");
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch {
    return null;
  }
  for (const name of names) {
    const body = JSON.parse(readFileSync(join(directory, name), "utf8")) as Record<string, unknown>;
    if (body["role"] === role) return body;
  }
  return null;
}

describe("the run whose reviewer asks for a command", () => {
  it("records the request in the ledger and grants nothing", async () => {
    const { service, input, close } = harness(requestScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");

      const events = status.events.filter((event) => event.kind === "role.command_requested");
      expect(events).toHaveLength(1);
      const detail = events[0]?.detail as Record<string, unknown>;
      expect(detail["command"]).toBe(REQUESTED_COMMAND);
      expect(detail["purpose"]).toBe("To walk the second route of the review to the end.");
      expect(detail["role"]).toBe("guardian");

      // The host grants nothing because of a request: the commands of the
      // run are the ones that were granted before the request.
      expect(status.run.policy.commands).toEqual(["pnpm run test"]);
      expect(status.run.policy.commands).not.toContain(REQUESTED_COMMAND);
    } finally {
      close();
    }
  });

  it("carries the request to the orchestrator in the content of the report", async () => {
    const { service, input, port, close } = harness(requestScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      let control: ControlEnvelope | null = null;
      for (const send of port.sends) {
        const envelope = decodeEnvelope(send.text);
        if (envelope && envelope.kind === "control") control = envelope;
      }
      expect(control).not.toBeNull();
      const reports = control?.reports ?? [];
      const report = reports.find((entry) => entry.role === "guardian");
      expect(report?.command_requests).toEqual([
        {
          command: REQUESTED_COMMAND,
          purpose: "To walk the second route of the review to the end.",
          expected_outputs: ["Java/meetus-api/target/surefire-reports"],
        },
      ]);
    } finally {
      close();
    }
  });

  it("writes the channel into the contract of the reviewer and of no other role", async () => {
    const { service, input, runDir, close } = harness(requestScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const guardian = contractOf(runDir, "guardian");
      expect(guardian).not.toBeNull();
      const channel = guardian?.["command_request_channel"] as Record<string, unknown>;
      expect(channel["available"]).toBe(true);
      expect(channel["report_field"]).toBe("command_requests");
      expect(String(channel["rule"])).toContain("command_requests");

      // The builder walks the commands of the ceiling, not a limited list:
      // it has no channel of requests, and it asks for a pause instead.
      const builder = contractOf(runDir, "builder");
      expect(builder).not.toBeNull();
      expect(builder?.["command_request_channel"]).toBeUndefined();
    } finally {
      close();
    }
  });

  it("hands the reviewer an assignment that names no command of its own", async () => {
    const { service, input, port, close } = harness(requestScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      let assignment: AssignmentEnvelope | null = null;
      for (const send of port.sends) {
        const envelope = decodeEnvelope(send.text);
        if (envelope && envelope.kind === "assignment" && envelope.target_role === "guardian") {
          assignment = envelope;
        }
      }
      expect(assignment).not.toBeNull();
      expect(assignment?.commands).toEqual(["pnpm run test"]);
      expect(assignment?.commands).not.toContain(REQUESTED_COMMAND);
    } finally {
      close();
    }
  });
});
