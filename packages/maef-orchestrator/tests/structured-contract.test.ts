import { describe, expect, it } from "vitest";
import {
  answerSchemaVersion,
  answerSchemaVersions,
  checkReport,
  checkVersionedIntent,
  checkVersionedReport,
  intentVersionRules,
  normalizeIntent,
  parseIntent,
  parseReport,
  planArtifactRelationOf,
  reportVersionRules,
  type ReportDocument,
} from "../src/contracts";
import { roleProfileOf } from "../src/protocol";
import { loadCodingTeamBaseline, roleBaselineView } from "../src/baseline";
import { SchemaRegistry, resolveSchemaDir } from "../src/schema";

/**
 * The structured contracts of the version 0.3.0 of the report and of the
 * version 0.2.0 of the intent.
 *
 * The findings of a review are objects that may be read against the
 * criteria they belong to, and the plan of the round is a structure that
 * may be read against the artifacts of the delivery. Both are decided by
 * the version the answer names, and the host is the one that decides it:
 * the validator of the host knows one set of keywords and not the
 * conditional ones.
 */

const registry = new SchemaRegistry(resolveSchemaDir());

const FINDING = {
  summary: "The check of the parser does not cover the empty file.",
  reviewed_version: "0.3.0",
  ac_refs: ["AC-102"],
  severity: "major",
  evidence: {
    reproduction: "Write an empty file and run the parser on it.",
    observed: "The parser throws instead of returning nothing.",
    command: "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
  },
  recommended_action: "Add the case of the empty file to the parser.",
  status: "open",
};

const REPORT_030 = {
  schema_version: "0.3.0",
  run_id: "run_structured",
  dispatch_id: "dsp_structured",
  role: "guardian",
  outcome: "defect_found",
  summary: "The review found one defect.",
  artifacts: [
    {
      kind: "file",
      path: "packages/maef-orchestrator/src/contracts.ts",
      version: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    },
  ],
  findings: [FINDING],
  ac_refs: ["AC-102"],
  test_evidence: [{ command: "pnpm exec vitest run packages", exit_code: 0 }],
  limitations: [],
  open_items: ["The case of the empty file is missing."],
  verification_plan: {
    assumptions: ["The parser reads every file the same way."],
    routes: [
      {
        purpose: "To see the empty file from the outside of the package.",
        route: "Write the file in a temporary directory and run the parser on it.",
        command: "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
      },
    ],
  },
};

const PLAN = {
  goal: "Make the parser read the empty file.",
  tasks: [{ role: "builder", objective: "Add the case of the empty file." }],
  verification: [{ route: "Run the tests of the package.", command: "pnpm exec vitest run packages" }],
  expected_artifacts: [{ kind: "file", path: "packages/maef-orchestrator/src/parser.ts" }],
};

const INTENT_020 = {
  schema_version: "0.2.0",
  run_id: "run_structured",
  task_ref: "task_structured",
  decision: "dispatch",
  target_role: "builder",
  instruction: "Implement the agreed change.",
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [],
  prior_reports: [],
  reason: "the task lets the Builder start",
  plan: PLAN,
};

describe("the structured findings of the version 0.3.0 of the report", () => {
  it("accepts a finding that names the version, the criteria, the evidence and the action", () => {
    const parsed = parseReport(JSON.stringify(REPORT_030), registry);
    expect(parsed.ok).toBe(true);
  });

  it("refuses a finding that names no criterion", () => {
    const broken = { ...REPORT_030, findings: [{ ...FINDING, ac_refs: undefined }] };
    delete (broken.findings[0] as Record<string, unknown>)["ac_refs"];
    const parsed = parseReport(JSON.stringify(broken), registry);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations.map((violation) => violation.path)).toContain("$.findings[0].ac_refs");
  });

  it("refuses a finding that names no evidence", () => {
    const broken = { ...REPORT_030, findings: [{ ...FINDING }] };
    delete (broken.findings[0] as Record<string, unknown>)["evidence"];
    const parsed = parseReport(JSON.stringify(broken), registry);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations.map((violation) => violation.path)).toContain("$.findings[0].evidence");
  });

  it("refuses a finding of the version 0.3.0 that is a text", () => {
    const parsed = parseReport(
      JSON.stringify({ ...REPORT_030, findings: ["The parser does not read the empty file."] }),
      registry,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations[0]?.message).toBe(
      "a finding of the version 0.3.0 is an object and not a text",
    );
  });

  it("refuses a finding of the version 0.2.0 that is an object", () => {
    const parsed = parseReport(
      JSON.stringify({ ...REPORT_030, schema_version: "0.2.0", findings: [FINDING] }),
      registry,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations[0]?.message).toBe(
      "a finding of the version 0.2.0 is a text and not an object",
    );
  });

  it("asks the Guardian of the version 0.3.0 for the verification plan", () => {
    const broken = { ...REPORT_030 };
    delete (broken as Record<string, unknown>)["verification_plan"];
    const problems = checkReport(broken as unknown as ReportDocument, {
      runId: "run_structured",
      dispatchId: "dsp_structured",
      role: "guardian",
      sessionId: "ses_structured",
    });
    expect(problems).toContain("$.verification_plan the required property is missing");
  });

  it("does not ask the Builder of the version 0.3.0 for the verification plan", () => {
    const broken = { ...REPORT_030, role: "builder" };
    delete (broken as Record<string, unknown>)["verification_plan"];
    const problems = checkReport(broken as unknown as ReportDocument, {
      runId: "run_structured",
      dispatchId: "dsp_structured",
      role: "builder",
      sessionId: "ses_structured",
    });
    expect(problems).toEqual([]);
  });

  it("asks the role for the version 0.4.0 and keeps the older ones readable", () => {
    const schema = registry.load("work-loop-report");
    expect(answerSchemaVersions(schema)).toEqual(["0.1.0", "0.2.0", "0.3.0", "0.4.0"]);
    expect(answerSchemaVersion(schema)).toBe("0.4.0");
    expect(reportVersionRules("0.3.0")?.structuredFindings).toBe(true);
    expect(reportVersionRules("0.2.0")?.structuredFindings).toBe(false);
    expect(reportVersionRules("0.1.0")?.structuredFindings).toBe(false);
  });

  it("keeps the findings of the version 0.1.0 as texts", () => {
    const parsed = parseReport(
      JSON.stringify({
        schema_version: "0.1.0",
        run_id: "run_structured",
        dispatch_id: "dsp_structured",
        role: "builder",
        outcome: "delivered",
        summary: "The change is implemented.",
        findings: ["The parser does not read the empty file."],
      }),
      registry,
    );
    expect(parsed.ok).toBe(true);
  });

  it("says the same thing to the role that writes the version of the report", () => {
    // The note of the host names the shape of the version the contract
    // asks for, and the shape of a finding of the version 0.3.0 is an
    // object: a note that asked for a text would send the role into a
    // repair that never ends.
    const finding = { ...FINDING };
    delete (finding as Record<string, unknown>)["severity"];
    const violations = checkVersionedReport({ ...REPORT_030, findings: [finding] });
    expect(violations.map((violation) => violation.path)).toContain(
      "$.findings[0].severity",
    );
  });
});

describe("the plan of the round in the version 0.2.0 of the intent", () => {
  it("accepts a dispatch that carries the plan", () => {
    const parsed = parseIntent(JSON.stringify(INTENT_020), registry);
    expect(parsed.ok).toBe(true);
  });

  it("refuses a dispatch of the version 0.2.0 that carries no plan", () => {
    const parsed = parseIntent(
      JSON.stringify({ ...INTENT_020, plan: undefined }),
      registry,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations[0]?.path).toBe("$.plan");
    expect(parsed.violations[0]?.message).toBe("the required property is missing");
  });

  it("refuses a plan that names no route of the verification", () => {
    const parsed = parseIntent(
      JSON.stringify({ ...INTENT_020, plan: { ...PLAN, verification: [] } }),
      registry,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations.map((violation) => violation.path)).toContain("$.plan.verification");
  });

  it("refuses a plan that names no task", () => {
    const parsed = parseIntent(
      JSON.stringify({ ...INTENT_020, plan: { ...PLAN, tasks: [] } }),
      registry,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.violations.map((violation) => violation.path)).toContain("$.plan.tasks");
  });

  it("lets a pause of the version 0.2.0 carry no plan", () => {
    const parsed = parseIntent(
      JSON.stringify({
        schema_version: "0.2.0",
        run_id: "run_structured",
        task_ref: "task_structured",
        decision: "pause",
        reason: "the human has to decide",
        known_state: "the change is not written",
        unknown_effects: ["the file may be half written"],
        next_steps: ["the human decides"],
        evidence: ["the read of the file"],
      }),
      registry,
    );
    expect(parsed.ok).toBe(true);
  });

  it("keeps an intent of the version 0.1.0 an intent of the version 0.1.0", () => {
    // The host writes the version of the contract back into the answer, and
    // it does not rewrite a version the contract itself accepts: an intent
    // of the version 0.1.0 is not asked for the plan of the version 0.2.0.
    const normalized = normalizeIntent(
      {
        schema_version: "0.1.0",
        run_id: "run_structured",
        task_ref: "task_structured",
        decision: "dispatch",
        target_role: "builder",
        instruction: "Implement the agreed change.",
      },
      { runId: "run_structured", taskRef: "task_structured" },
      "0.2.0",
      ["0.1.0", "0.2.0"],
    );
    expect(normalized.value.schema_version).toBe("0.1.0");
  });

  it("tells the Orchestrator about the plan of its version", () => {
    const schema = registry.load("work-loop-intent");
    const baseline = loadCodingTeamBaseline();
    const view = roleBaselineView(baseline, "orchestrator");
    const profile = roleProfileOf("orchestrator", view, schema);
    expect(profile.output_contract.schema_version).toBe("0.2.0");
    expect(profile.output_contract.required_fields).toContain("plan");
    expect(intentVersionRules("0.2.0")?.planForDispatch).toBe(true);
  });

  it("asks for the plan of a dispatch and for no plan of a pause", () => {
    const withoutPlan = { ...INTENT_020 };
    delete (withoutPlan as Record<string, unknown>)["plan"];
    expect(checkVersionedIntent(withoutPlan)).toEqual([
      { path: "$.plan", message: "the required property is missing" },
    ]);
    expect(
      checkVersionedIntent({
        schema_version: "0.2.0",
        run_id: "run_structured",
        task_ref: "task_structured",
        decision: "pause",
      }),
    ).toEqual([]);
  });
});

describe("the relation between the plan of the round and the delivery", () => {
  it("names the expected artifact that the delivery did not write", () => {
    const relation = planArtifactRelationOf(PLAN, {
      artifacts: [{ kind: "file", path: "packages/maef-orchestrator/src/other.ts" }],
    });
    expect(relation.expected).toEqual(["packages/maef-orchestrator/src/parser.ts"]);
    expect(relation.delivered).toEqual(["packages/maef-orchestrator/src/other.ts"]);
    expect(relation.missing).toEqual(["packages/maef-orchestrator/src/parser.ts"]);
    expect(relation.unexpected).toEqual(["packages/maef-orchestrator/src/other.ts"]);
  });

  it("reads a directory of the plan as covered by the files inside it", () => {
    const relation = planArtifactRelationOf(
      { ...PLAN, expected_artifacts: [{ kind: "dir", path: "packages/maef-orchestrator/src" }] },
      { artifacts: [{ kind: "file", path: "packages/maef-orchestrator/src/parser.ts" }] },
    );
    expect(relation.missing).toEqual([]);
    expect(relation.unexpected).toEqual([]);
  });

  it("says nothing about a plan that expects nothing", () => {
    const relation = planArtifactRelationOf({ ...PLAN, expected_artifacts: [] }, {
      artifacts: [{ kind: "file", path: "packages/maef-orchestrator/src/parser.ts" }],
    });
    expect(relation.expected).toEqual([]);
    expect(relation.missing).toEqual([]);
    expect(relation.unexpected).toEqual(["packages/maef-orchestrator/src/parser.ts"]);
  });
});
