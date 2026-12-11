import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseReport, reportVersionRules } from "../src/contracts";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import type { FakeScript } from "../src/fakes/scripts";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { renderStageReading } from "../src/stage-reading";
import { SchemaRegistry, resolveSchemaDir } from "../src/schema";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The round that needs no delivery.
 *
 * The form is the one the owner ruled: the Builder is still sent to, and
 * what it hands back is a declaration that the round needs no delivery.
 * The Guardian reviews that declaration and the state it points at, so
 * the stage rule stays the same — there is a delivery in front of the
 * review — and only the form of the delivery changes.
 *
 * These tests prove how the host reacts to the answers of the roles. They
 * prove nothing about the work of a model: every answer comes from a
 * script.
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

/** The declaration of a round that needs no delivery. */
const DECLARATION = {
  reason: "The task asks whether the state of the repository already answers the request.",
  review_target: "The state of the repository as it is, named by the task of the round.",
  acceptance_basis: "Each acceptance entry is judged against the state that is read, not against a change.",
};

/** The report of the Builder that declares that the round needs no delivery. */
const DECLARATION_REPORT = {
  schema_version: "0.4.0",
  run_id: "run_no_delivery",
  dispatch_id: "dsp_no_delivery",
  role: "builder",
  outcome: "no_delivery_required",
  summary: "This round needs no delivery; the state already answers the request.",
  artifacts: [],
  findings: [],
  ac_refs: ["AC-156"],
  test_evidence: [],
  limitations: [],
  open_items: [],
  no_delivery: DECLARATION,
};

describe("the contract of the declaration of a round that needs no delivery", () => {
  it("accepts the declaration of the version 0.4.0", () => {
    const parsed = parseReport(JSON.stringify(DECLARATION_REPORT), registry);
    expect(parsed.ok).toBe(true);
  });

  it("opens the form in the version 0.4.0 alone", () => {
    expect(reportVersionRules("0.4.0")?.noDeliveryDeclaration).toBe(true);
    expect(reportVersionRules("0.3.0")?.noDeliveryDeclaration).toBe(false);
    expect(reportVersionRules("0.2.0")?.noDeliveryDeclaration).toBe(false);
    expect(reportVersionRules("0.1.0")?.noDeliveryDeclaration).toBe(false);
  });

  it("refuses a declaration that names no reason", () => {
    const broken = { ...DECLARATION_REPORT, no_delivery: { ...DECLARATION, reason: undefined } };
    delete (broken.no_delivery as Record<string, unknown>)["reason"];
    const parsed = parseReport(JSON.stringify(broken), registry);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations.map((violation) => violation.path)).toContain("$.no_delivery.reason");
  });

  it("refuses a declaration that names no object of the review", () => {
    const broken = { ...DECLARATION_REPORT, no_delivery: { ...DECLARATION, review_target: undefined } };
    delete (broken.no_delivery as Record<string, unknown>)["review_target"];
    const parsed = parseReport(JSON.stringify(broken), registry);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations.map((violation) => violation.path)).toContain("$.no_delivery.review_target");
  });

  it("refuses a report that declares nothing", () => {
    const broken = { ...DECLARATION_REPORT };
    delete (broken as Record<string, unknown>)["no_delivery"];
    const parsed = parseReport(JSON.stringify(broken), registry);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations.map((violation) => violation.path)).toContain("$.no_delivery");
  });

  it("refuses a declaration that names an artifact", () => {
    // A declaration that carries an artifact hides what the round is: it
    // claims a delivery and a no-delivery in the same report.
    const broken = {
      ...DECLARATION_REPORT,
      artifacts: [
        {
          kind: "file",
          path: "packages/maef-orchestrator/src/contracts.ts",
          version: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        },
      ],
    };
    const parsed = parseReport(JSON.stringify(broken), registry);
    expect(parsed.ok).toBe(false);
  });

  it("refuses a report of another outcome that carries a declaration", () => {
    const broken = { ...DECLARATION_REPORT, outcome: "delivered" };
    const parsed = parseReport(JSON.stringify(broken), registry);
    expect(parsed.ok).toBe(false);
  });

  it("refuses the form in a version that does not know it", () => {
    const broken = { ...DECLARATION_REPORT, schema_version: "0.3.0" };
    const parsed = parseReport(JSON.stringify(broken), registry);
    expect(parsed.ok).toBe(false);
  });

  it("tells the Orchestrator that the form exists", () => {
    // The reading of the host is what the Orchestrator knows the stage
    // rule from: it has to name the form, or the Orchestrator cannot use
    // it without breaking the rule it does not know.
    const reading = renderStageReading({
      ids: [],
      next: "builder",
      deliveries: 0,
      reviews: 0,
      reworkSpent: 0,
    });
    expect(reading).toContain("no_delivery_required");
    expect(reading).toContain("本轮无需交付");
  });
});

/**
 * The run whose Builder declares that the round needs no delivery.
 *
 * The Orchestrator sends the Builder to, the Builder hands back the
 * declaration, the Orchestrator sends the Guardian to, the Guardian
 * approves the declaration, and the Orchestrator summarizes. The run
 * closes: a round that needs no delivery is a round.
 */
const noDeliveryScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description:
    "the Orchestrator, the Builder with a declaration, the Orchestrator, the Guardian, the Orchestrator",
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
            instruction: "Say whether this round needs a delivery, and deliver it if it does.",
            files: ["packages/maef-orchestrator/src"],
            commands: ["pnpm run test"],
            network: [],
            prior_reports: [...context.priorReports],
            reason: "the task lets the Builder start",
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
            target_role: "guardian",
            instruction: "Review the declaration of the Builder against the task contract.",
            files: ["packages/maef-orchestrator/src"],
            commands: ["pnpm run test"],
            network: [],
            prior_reports: [...context.priorReports],
            reason: "the Builder declared that this round needs no delivery; the Guardian reviews",
          },
        }),
      },
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            task_ref: context.taskRef,
            decision: "summarize",
            prior_reports: [...context.priorReports],
            reason: "the Guardian approved the declaration; the run is done",
          },
        }),
      },
    ],
    builder: [
      {
        respond: (context) => ({
          body: {
            ...DECLARATION_REPORT,
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
          },
        }),
      },
    ],
    guardian: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.4.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "guardian",
            outcome: "approved",
            summary: "The declaration names the state that is to be reviewed; no defect was found.",
            artifacts: [
              {
                kind: "file",
                path: "docs/state-of-the-request.md",
                version: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
              },
            ],
            findings: [],
            ac_refs: ["AC-156"],
            test_evidence: [],
            limitations: [],
            open_items: [],
            verification_plan: {
              assumptions: ["The state of the repository answers the request."],
              routes: [
                {
                  purpose: "To read the state that the declaration names.",
                  route: "Read the files of the round inside the granted scope.",
                },
              ],
            },
          },
        }),
      },
    ],
  },
};

function harness(script: FakeScript) {
  const runDir = mkdtempSync(join(tmpdir(), "maef-no-delivery-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-no-delivery-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_workflow" });
  const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_test",
    ownerId: "owner_test",
  });
  const input: WorkLoopStartInput = {
    taskRef: "task_workflow",
    projectRef: "project_workflow",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core_test",
    taskInput: "Say whether this round needs a delivery.",
    roles: ROLES,
    policy: POLICY,
  };
  return {
    port,
    service,
    input,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

describe("the run whose round needs no delivery", () => {
  it("closes the run on the declaration of the Builder and the review of the Guardian", async () => {
    const { service, input, close } = harness(noDeliveryScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");
    } finally {
      close();
    }
  });

  it("refuses the Guardian before the Builder declared anything", async () => {
    // The stage rule does not change: the review of a round that needs no
    // delivery still comes after a declaration, and never before it.
    const { service, input, close } = harness({
      ...noDeliveryScript,
      turns: {
        ...noDeliveryScript.turns,
        orchestrator: [
          {
            respond: (context) => ({
              body: {
                schema_version: "0.1.0",
                run_id: context.runId,
                task_ref: context.taskRef,
                decision: "dispatch",
                target_role: "guardian",
                instruction: "Review without a delivery.",
                files: ["packages/maef-orchestrator/src"],
                commands: ["pnpm run test"],
                network: [],
                prior_reports: [...context.priorReports],
                reason: "the Guardian starts without a delivery",
              },
            }),
          },
        ],
      },
    });
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("stage_violation");
    } finally {
      close();
    }
  });
});
