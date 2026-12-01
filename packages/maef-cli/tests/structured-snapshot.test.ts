import { describe, expect, it } from "vitest";
import { buildProgressSnapshot, type WorkLoopRunStatus } from "../src/work-loop-commands.js";

/**
 * The structured parts of the snapshot of the progress.
 *
 * The findings of the version 0.3.0 of the report are objects, and the plan
 * of the version 0.2.0 of the intent is a structure. The snapshot keeps
 * both: the panel reads the list of texts and the reader of the snapshot
 * reads the structure and the relation between the plan of the round and
 * the artifacts of the delivery.
 */

const FINDING = {
  summary: "The parser throws on the empty file.",
  reviewed_version: "0.2.0",
  ac_refs: ["AC-102"],
  severity: "major",
  evidence: {
    reproduction: "Write an empty file and run the parser on it.",
    observed: "The parser throws instead of returning nothing.",
  },
  recommended_action: "Add the case of the empty file to the parser.",
  status: "open",
};

function statusOfRun(): WorkLoopRunStatus {
  return {
    run: {
      runId: "run_cli",
      baselineId: "maef.coding-team",
      baselineVersion: "0.1.0",
      baselineSha256: "0123456789abcdef",
      taskRef: "B1-S1-BM",
      taskInput: "the task of the run",
      projectRef: "proj-1",
      projectDir: "F:/projects/MAEF",
      coreStoreId: "store-1",
      coreEpoch: "epoch-1",
      policy: {
        files: [],
        commands: [],
        network: [],
        budget: 8,
        wallClockMs: 3_600_000,
        requestTimeoutMs: 30_000,
      },
      state: "active",
      budgetTotal: 8,
      budgetReserved: 1,
      budgetConsumed: 3,
      startedAt: "2026-11-25T09:00:00.000Z",
      deadlineAt: "2026-11-25T12:00:00.000Z",
      createdAt: "2026-11-25T09:00:00.000Z",
      updatedAt: "2026-11-25T10:00:00.000Z",
    },
    dispatches: [],
    reports: [
      {
        reportId: "rpt_1",
        runId: "run_cli",
        dispatchId: "dsp_2",
        role: "guardian",
        sessionId: "ses_guardian",
        body: {
          schema_version: "0.3.0",
          outcome: "defect_found",
          summary: "the review found one defect",
          artifacts: [
            {
              kind: "file",
              path: "packages/maef-orchestrator/src/contracts.ts",
              version: "sha256:0123",
            },
          ],
          findings: [FINDING],
        },
        createdAt: "2026-11-25T09:40:00.000Z",
      },
    ],
    pauses: [],
    events: [],
  } as unknown as WorkLoopRunStatus;
}

describe("the structured findings in the snapshot of the progress", () => {
  it("keeps the structure of a finding and shows it as a text as well", () => {
    const snapshot = buildProgressSnapshot(statusOfRun());
    const reports = snapshot["reports"] as Record<string, unknown>[];
    const report = reports[0]!;
    const details = report["finding_details"] as Record<string, unknown>[];
    expect(details).toHaveLength(1);
    expect(details[0]!["severity"]).toBe("major");
    expect(details[0]!["ac_refs"]).toEqual(["AC-102"]);
    expect(details[0]!["evidence"]).toEqual({
      reproduction: "Write an empty file and run the parser on it.",
      observed: "The parser throws instead of returning nothing.",
    });
    // The panel reads a list of texts, and the text of a structured finding
    // names the severity, the criteria and the state of the finding.
    const texts = report["findings"] as string[];
    expect(texts[0]).toContain("[major]");
    expect(texts[0]).toContain("[open]");
    expect(texts[0]).toContain("[AC-102]");
    expect(texts[0]).toContain("The parser throws on the empty file.");
  });

  it("keeps the text of a finding of the older versions as it is", () => {
    const status = statusOfRun();
    const reports = status.reports as unknown as { body: Record<string, unknown> }[];
    reports[0]!.body["findings"] = ["one finding of the builder"];
    const snapshot = buildProgressSnapshot(status);
    const projected = (snapshot["reports"] as Record<string, unknown>[])[0]!;
    expect(projected["findings"]).toEqual(["one finding of the builder"]);
    expect(projected["finding_details"]).toEqual([]);
  });
});

describe("the requests of the reviewer in the snapshot of the progress", () => {
  it("shows the requests of the reviewer as they were written", () => {
    const status = statusOfRun();
    const reports = status.reports as unknown as { body: Record<string, unknown> }[];
    reports[0]!.body["command_requests"] = [
      {
        command: "cmd /c F:/projects/MAEF/templates/rounds/helpers/verify-extra.cmd",
        purpose: "To walk the second route of the review to the end.",
        expected_outputs: ["Java/meetus-api/target/surefire-reports"],
      },
    ];
    const snapshot = buildProgressSnapshot(status);
    const report = (snapshot["reports"] as Record<string, unknown>[])[0]!;
    expect(report["command_requests"]).toEqual([
      {
        command: "cmd /c F:/projects/MAEF/templates/rounds/helpers/verify-extra.cmd",
        purpose: "To walk the second route of the review to the end.",
        expected_outputs: ["Java/meetus-api/target/surefire-reports"],
      },
    ]);
  });

  it("writes no key for a report that asks for no command", () => {
    const snapshot = buildProgressSnapshot(statusOfRun());
    const report = (snapshot["reports"] as Record<string, unknown>[])[0]!;
    expect(Object.prototype.hasOwnProperty.call(report, "command_requests")).toBe(false);
  });
});

describe("the plan of the round in the snapshot of the progress", () => {
  it("keeps the plan and names the artifact that the delivery did not write", () => {
    const status = statusOfRun();
    // The plan of the round is read against the delivery of the Builder:
    // the work that came out of the round is what the plan is compared with.
    const reports = status.reports as unknown as {
      role: string;
      body: Record<string, unknown>;
    }[];
    reports[0]!.role = "builder";
    reports[0]!.body["findings"] = [];
    const snapshot = buildProgressSnapshot(status, {
      intents: [
        {
          intentId: "int_1",
          dispatchId: "dsp_1",
          body: {
            schema_version: "0.2.0",
            decision: "dispatch",
            target_role: "builder",
            plan: {
              goal: "Make the parser read the empty file.",
              tasks: [{ role: "builder", objective: "Add the case of the empty file." }],
              verification: [{ route: "Run the tests of the package." }],
              expected_artifacts: [
                { kind: "file", path: "packages/maef-orchestrator/src/parser.ts" },
              ],
            },
          },
        },
      ],
    });
    const intents = snapshot["intents"] as Record<string, unknown>[];
    const intent = intents[0]!;
    const plan = intent["plan"] as Record<string, unknown>;
    expect(plan["goal"]).toBe("Make the parser read the empty file.");
    const relation = intent["plan_relation"] as Record<string, unknown>;
    expect(relation["expected"]).toEqual(["packages/maef-orchestrator/src/parser.ts"]);
    expect(relation["delivered"]).toEqual(["packages/maef-orchestrator/src/contracts.ts"]);
    expect(relation["missing"]).toEqual(["packages/maef-orchestrator/src/parser.ts"]);
    expect(relation["unexpected"]).toEqual(["packages/maef-orchestrator/src/contracts.ts"]);
  });

  it("writes no plan and no relation for a decision that carries no plan", () => {
    const snapshot = buildProgressSnapshot(statusOfRun(), {
      intents: [
        {
          intentId: "int_1",
          dispatchId: "dsp_1",
          body: { schema_version: "0.1.0", decision: "dispatch", target_role: "builder" },
        },
      ],
    });
    const intent = (snapshot["intents"] as Record<string, unknown>[])[0]!;
    expect(Object.prototype.hasOwnProperty.call(intent, "plan")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(intent, "plan_relation")).toBe(false);
  });
});
