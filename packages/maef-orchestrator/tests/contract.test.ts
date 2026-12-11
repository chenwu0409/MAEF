import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  answerSchemaVersion,
  answerSchemaVersions,
  checkIntent,
  checkReport,
  extractJsonObject,
  parseIntent,
  parseReport,
} from "../src/contracts";
import { WorkLoopError } from "../src/errors";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject, type FixtureFact } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import { SchemaRegistry, resolveSchemaDir, validateAgainstSchema, type JsonSchema } from "../src/schema";
import { loadCodingTeamBaseline, roleBaselineView } from "../src/baseline";
import { readFactViews } from "../src/facts";
import { readProjectRuleViews, type ProjectRuleView } from "../src/project-rules";
import {
  checkEnvelopeLength,
  decodeEnvelope,
  ENVELOPE_SCHEMA_VERSION,
  envelopeLength,
  MAX_ENVELOPE_LENGTH,
  MAX_RUN_ENVELOPE_LENGTH,
  roleProfileOf,
  type HostEnvelope,
  type ReportContent,
} from "../src/protocol";
import { contentOfReport, WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopRole, WorkLoopStartInput } from "../src/types";

/**
 * The contracts of the roles.
 *
 * The contracts live in the repository root, in `schemas/`. These tests
 * check that the package reads those contracts and that it refuses what
 * they do not allow.
 */

const registry = new SchemaRegistry(resolveSchemaDir());

const VALID_INTENT = {
  schema_version: "0.1.0",
  run_id: "run_contract",
  task_ref: "task_contract",
  decision: "dispatch",
  target_role: "builder",
  instruction: "Implement the agreed change.",
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [],
  prior_reports: [],
  reason: "the task contract lets the Builder start",
};

const VALID_REPORT = {
  schema_version: "0.1.0",
  run_id: "run_contract",
  dispatch_id: "dsp_contract",
  role: "builder",
  outcome: "delivered",
  summary: "The change is implemented.",
};

/**
 * The contract of the report of the version 0.1.0, kept in memory.
 *
 * The repository carries the contract of the version 0.2.0: the contract
 * of the version 0.1.0 is the one of the runs that were closed before
 * the switch, and it is held here to prove that the fields that a role is
 * told about are decided by the version of the contract and by nothing
 * else. No file of the repository is written and no contract of it is
 * changed.
 */
const REPORT_SCHEMA_010: JsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://maef.invalid/schemas/0.1.0/work-loop-report.schema.json",
  type: "object",
  additionalProperties: false,
  required: ["schema_version", "run_id", "dispatch_id", "role", "outcome", "summary"],
  properties: {
    schema_version: { const: "0.1.0" },
    run_id: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9._-]{0,127}$" },
    dispatch_id: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9._-]{0,127}$" },
    role: { type: "string", enum: ["orchestrator", "builder", "guardian"] },
    outcome: {
      type: "string",
      enum: ["delivered", "approved", "defect_found", "needs_rework", "blocked"],
    },
    summary: { type: "string", minLength: 1, maxLength: 4000 },
    artifacts: {
      type: "array",
      maxItems: 64,
      items: { type: "string", minLength: 1, maxLength: 512 },
    },
    findings: {
      type: "array",
      maxItems: 64,
      items: { type: "string", minLength: 1, maxLength: 1000 },
    },
  },
};

describe("the intent contract", () => {
  it("accepts a decision that follows the contract", () => {
    const parsed = parseIntent(JSON.stringify(VALID_INTENT), registry);
    expect(parsed.ok).toBe(true);
  });

  it("reads the object out of a body with a fence around it", () => {
    const body = `Here is my decision:\n\`\`\`json\n${JSON.stringify(VALID_INTENT)}\n\`\`\`\n`;
    const parsed = parseIntent(body, registry);
    expect(parsed.ok).toBe(true);
  });

  it("refuses a body that is not an object", () => {
    const parsed = parseIntent("I think the work is done.", registry);
    expect(parsed.ok).toBe(false);
    expect(extractJsonObject("nothing here")).toBeNull();
  });

  it("refuses a decision that carries a field the contract does not have", () => {
    const forged = { ...VALID_INTENT, human_approval: { approved_by: "human" } };
    const parsed = parseIntent(JSON.stringify(forged), registry);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.violations.map((violation) => violation.path)).toContain("$.human_approval");
    }
  });

  it("refuses a decision that names the Orchestrator as its target", () => {
    const parsed = parseIntent(JSON.stringify({ ...VALID_INTENT, target_role: "orchestrator" }), registry);
    expect(parsed.ok).toBe(false);
  });

  it("refuses a decision without an instruction", () => {
    const withoutInstruction = { ...VALID_INTENT } as Record<string, unknown>;
    delete withoutInstruction["instruction"];
    const parsed = parseIntent(JSON.stringify(withoutInstruction), registry);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const problems = checkIntent(parsed.value, {
        runId: "run_contract",
        taskRef: "task_contract",
        requirePriorReports: false,
      });
      expect(problems.join(" ")).toContain("instruction");
    }
  });

  it("refuses a decision of another run or task", () => {
    const parsed = parseIntent(JSON.stringify(VALID_INTENT), registry);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const problems = checkIntent(parsed.value, {
        runId: "run_other",
        taskRef: "task_other",
        requirePriorReports: false,
      });
      expect(problems.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("refuses a decision that names no report of the work before it", () => {
    const parsed = parseIntent(JSON.stringify(VALID_INTENT), registry);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const problems = checkIntent(parsed.value, {
        runId: "run_contract",
        taskRef: "task_contract",
        requirePriorReports: true,
      });
      expect(problems.join(" ")).toContain("report");
    }
  });

  it("refuses a pause without what a human needs to decide", () => {
    const pause = {
      schema_version: "0.1.0",
      run_id: "run_contract",
      task_ref: "task_contract",
      decision: "pause",
      reason: "waiting",
    };
    const parsed = parseIntent(JSON.stringify(pause), registry);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const problems = checkIntent(parsed.value, {
        runId: "run_contract",
        taskRef: "task_contract",
        requirePriorReports: false,
      });
      expect(problems.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("the report contract", () => {
  it("accepts a report that follows the contract", () => {
    const parsed = parseReport(JSON.stringify(VALID_REPORT), registry);
    expect(parsed.ok).toBe(true);
  });

  it("refuses a report with an outcome the contract does not have", () => {
    const parsed = parseReport(JSON.stringify({ ...VALID_REPORT, outcome: "signed_off" }), registry);
    expect(parsed.ok).toBe(false);
  });

  it("refuses a report that speaks for another role", () => {
    const parsed = parseReport(JSON.stringify({ ...VALID_REPORT, role: "guardian" }), registry);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const problems = checkReport(parsed.value, {
        runId: "run_contract",
        dispatchId: "dsp_contract",
        role: "builder",
        sessionId: "synthetic-session-builder",
      });
      expect(problems.join(" ")).toContain("bound to the builder");
    }
  });

  it("refuses a report of another dispatch", () => {
    const parsed = parseReport(JSON.stringify(VALID_REPORT), registry);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const problems = checkReport(parsed.value, {
        runId: "run_contract",
        dispatchId: "dsp_other",
        role: "builder",
        sessionId: "synthetic-session-builder",
      });
      expect(problems.length).toBe(1);
      expect(problems.join(" ")).toContain("dsp_other");
    }
  });

  it("refuses a report that names another session", () => {
    const parsed = parseReport(
      JSON.stringify({ ...VALID_REPORT, session_id: "synthetic-session-other" }),
      registry,
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const problems = checkReport(parsed.value, {
        runId: "run_contract",
        dispatchId: "dsp_contract",
        role: "builder",
        sessionId: "synthetic-session-builder",
      });
      expect(problems.length).toBe(1);
      expect(problems.join(" ")).toContain("synthetic-session-other");
    }
  });
});

/**
 * The report of the version 0.2.0 of the contract.
 *
 * The report of the version 0.2.0 carries the six fields every version
 * carries and the five fields that make a delivery verifiable. The host
 * decides which fields a report has to carry by the version the report
 * itself names, and it says what is missing in the same words every
 * time.
 */
const REPORT_020 = {
  schema_version: "0.2.0",
  run_id: "run_contract",
  dispatch_id: "dsp_contract",
  role: "builder",
  outcome: "delivered",
  summary: "The change is implemented.",
  artifacts: [
    {
      kind: "file",
      path: "packages/maef-orchestrator/src/contracts.ts",
      version: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    },
  ],
  ac_refs: ["AC-013", "F-02"],
  test_evidence: [
    {
      command: "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
      exit_code: 0,
      covers: ["AC-013"],
    },
  ],
  limitations: [],
  open_items: [],
};

/** The words the host writes when it refuses a report. */
function refusalOf(body: unknown): string {
  const parsed = parseReport(JSON.stringify(body), registry);
  if (parsed.ok) return "";
  return parsed.violations.map((violation) => `${violation.path} ${violation.message}`).join("; ");
}

/**
 * The report of the version 0.1.0, kept here as an object in memory.
 *
 * The example of the repository is the one of the version 0.2.0 since the
 * contract was switched, and the report of the version 0.1.0 is kept here:
 * the runs that were closed before the switch have to stay readable.
 */
const REPORT_010 = {
  schema_version: "0.1.0",
  run_id: "run_contract",
  dispatch_id: "dsp_contract",
  role: "builder",
  outcome: "delivered",
  summary: "The change is implemented.",
  artifacts: ["packages/maef-orchestrator/src/contracts.ts"],
  findings: ["one finding of the builder"],
};

/** The report of the version 0.2.0 without one of its five fields. */
function withoutField(field: string): Record<string, unknown> {
  const body = { ...REPORT_020 } as Record<string, unknown>;
  delete body[field];
  return body;
}

describe("the versioned report contract", () => {
  it("accepts a complete report of the version 0.2.0", () => {
    // The contract of the repository declares the version 0.2.0 since the
    // switch: a report of that version is read by the schema layer and by
    // the versioned check, and it is accepted as a whole.
    const parsed = parseReport(JSON.stringify(REPORT_020), registry);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const problems = checkReport(parsed.value, {
      runId: "run_contract",
      dispatchId: "dsp_contract",
      role: "builder",
      sessionId: "synthetic-session-builder",
    });
    expect(problems).toEqual([]);
  });

  it("keeps the verifiable fields of the report of the version 0.2.0", () => {
    // The host drops the fields that the contract does not declare. The
    // five fields of the version 0.2.0 have to survive the reading of the
    // report, and the artifacts of that version have to keep their
    // structure: they are not pressed into texts.
    const parsed = parseReport(JSON.stringify(REPORT_020), registry);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const body = parsed.value as unknown as Record<string, unknown>;
    expect(body["ac_refs"]).toEqual(["AC-013", "F-02"]);
    expect(body["test_evidence"]).toEqual([
      {
        command: "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
        exit_code: 0,
        covers: ["AC-013"],
      },
    ]);
    expect(body["limitations"]).toEqual([]);
    expect(body["open_items"]).toEqual([]);
    const artifacts = body["artifacts"] as Record<string, unknown>[];
    expect(artifacts[0]?.["kind"]).toBe("file");
    expect(artifacts[0]?.["path"]).toBe("packages/maef-orchestrator/src/contracts.ts");
  });

  it("accepts the report of the version 0.1.0 that the examples no longer carry", () => {
    // The runs that were closed before the switch carry reports of the
    // version 0.1.0: they are still read, and the artifacts of that
    // version are still paths.
    const parsed = parseReport(JSON.stringify(REPORT_010), registry);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const body = parsed.value as unknown as Record<string, unknown>;
    expect(body["artifacts"]).toEqual(["packages/maef-orchestrator/src/contracts.ts"]);
    expect(body["findings"]).toEqual(["one finding of the builder"]);
    const problems = checkReport(parsed.value, {
      runId: "run_contract",
      dispatchId: "dsp_contract",
      role: "builder",
      sessionId: "synthetic-session-builder",
    });
    expect(problems).toEqual([]);
  });

  it("refuses the acceptance criteria of the version 0.2.0 when the list is empty", () => {
    // The rule of the task sheet "at least one acceptance criterion" is
    // carried by the contract itself: the list of the criteria of a
    // report of the version 0.2.0 holds at least one entry. The wording of
    // this refusal is the one of the schema layer and not the fixed text of
    // the missing field, which is about a field that is not there.
    expect(refusalOf({ ...REPORT_020, ac_refs: [] })).toBe(
      "$.ac_refs expected at least 1 entries",
    );
  });

  it("refuses a report of the version 0.2.0 that carries no artifacts", () => {
    expect(refusalOf(withoutField("artifacts"))).toBe(
      "$.artifacts the required property is missing",
    );
  });

  it("refuses the report of the version 0.2.0 whose list of artifacts is empty", () => {
    // The rule of the task sheet "at least one artifact" of the version
    // 0.2.0: a delivery that names no artifact is not a delivery. The
    // wording of the refusal is the one of the host, word for word.
    expect(refusalOf({ ...REPORT_020, artifacts: [] })).toBe(
      "$.artifacts at least one artifact is required",
    );
  });

  it("keeps the artifacts of the report of the version 0.1.0 free of an unconditional minItems", () => {
    // The rule of the version lives in the host and not in the schema: a
    // minItems on the artifacts of the contract would refuse the reports
    // of the version 0.1.0, whose list of artifacts may be empty, and
    // the contract of the repository may not carry it.
    const schema = registry.load("work-loop-report");
    const properties = schema["properties"] as Record<string, unknown>;
    const artifacts = properties["artifacts"] as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(artifacts, "minItems")).toBe(false);

    // The contract of the envelopes carries the same list of artifacts:
    // a handover of a report of the version 0.1.0 with an empty list of
    // artifacts has to stay legal.
    const envelope = registry.load("work-loop-envelope");
    const defs = envelope["$defs"] as Record<string, Record<string, unknown>>;
    const report = defs["report"]!;
    const reportProperties = report["properties"] as Record<string, unknown>;
    const reportArtifacts = reportProperties["artifacts"] as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(reportArtifacts, "minItems")).toBe(false);

    // The report of the version 0.1.0 with an empty list of artifacts is
    // still read: the runs that were closed before the switch stay
    // readable.
    const parsed = parseReport(JSON.stringify({ ...REPORT_010, artifacts: [] }), registry);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const problems = checkReport(parsed.value, {
      runId: "run_contract",
      dispatchId: "dsp_contract",
      role: "builder",
      sessionId: "synthetic-session-builder",
    });
    expect(problems).toEqual([]);
  });

  it("refuses a report of the version 0.2.0 that carries no acceptance criteria", () => {
    expect(refusalOf(withoutField("ac_refs"))).toBe(
      "$.ac_refs the required property is missing",
    );
  });

  it("refuses a report of the version 0.2.0 that carries no test evidence", () => {
    expect(refusalOf(withoutField("test_evidence"))).toBe(
      "$.test_evidence the required property is missing",
    );
  });

  it("refuses a report of the version 0.2.0 that names no limitation", () => {
    expect(refusalOf(withoutField("limitations"))).toBe(
      "$.limitations the required property is missing",
    );
  });

  it("refuses a report of the version 0.2.0 that names no open item", () => {
    expect(refusalOf(withoutField("open_items"))).toBe(
      "$.open_items the required property is missing",
    );
  });

  it("names every missing field in the order of the contract", () => {
    const bare = {
      schema_version: "0.2.0",
      run_id: "run_contract",
      dispatch_id: "dsp_contract",
      role: "builder",
      outcome: "delivered",
      summary: "The change is implemented.",
    };
    expect(refusalOf(bare)).toBe(
      [
        "$.artifacts the required property is missing",
        "$.ac_refs the required property is missing",
        "$.test_evidence the required property is missing",
        "$.limitations the required property is missing",
        "$.open_items the required property is missing",
      ].join("; "),
    );
  });

  it("says which path of an artifact is missing", () => {
    const broken = { ...REPORT_020, artifacts: [{ kind: "file" }] };
    expect(refusalOf(broken)).toBe("$.artifacts[0].path the required property is missing");
  });

  it("accepts a report of the version 0.1.0 as it always did", () => {
    const parsed = parseReport(JSON.stringify(VALID_REPORT), registry);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // The report of the version 0.1.0 asks for nothing beside the six:
    // the version that decides the fields is the version of the report.
    const problems = checkReport(parsed.value, {
      runId: "run_contract",
      dispatchId: "dsp_contract",
      role: "builder",
      sessionId: "synthetic-session-builder",
    });
    expect(problems).toEqual([]);
  });

  it("accepts a report of the version 0.1.0 whose artifacts are paths", () => {
    const parsed = parseReport(
      JSON.stringify({ ...VALID_REPORT, artifacts: ["packages/maef-orchestrator/src/contracts.ts"] }),
      registry,
    );
    expect(parsed.ok).toBe(true);
  });

  it("gives a determinate version when the contract declares an enum", () => {
    // The contract of the report names two versions: the host has to tell
    // the role which one it has to write, and it may never tell it an
    // empty version.
    const schema = {
      type: "object",
      properties: { schema_version: { enum: ["0.1.0", "0.2.0"] } },
    };
    expect(answerSchemaVersions(schema)).toEqual(["0.1.0", "0.2.0"]);
    expect(answerSchemaVersion(schema)).toBe("0.2.0");
    expect(answerSchemaVersion(schema)).not.toBe("");
  });

  it("gives the version of a contract that declares one version", () => {
    const schema = {
      type: "object",
      properties: { schema_version: { const: "0.1.0" } },
    };
    expect(answerSchemaVersions(schema)).toEqual(["0.1.0"]);
    expect(answerSchemaVersion(schema)).toBe("0.1.0");
  });

  it("gives the versions of the contract of the repository", () => {
    // The contract of the report declares four versions since the switch:
    // the version 0.1.0 stays readable, the version 0.2.0 is the one that
    // made a delivery verifiable, the version 0.3.0 is the one that
    // writes the findings as objects, and the version 0.4.0 is the one that
    // opens the form of a round that needs no delivery. The host asks for
    // the greatest one.
    const schema = registry.load("work-loop-report");
    expect(answerSchemaVersions(schema)).toEqual(["0.1.0", "0.2.0", "0.3.0", "0.4.0"]);
    expect(answerSchemaVersion(schema)).toBe("0.4.0");
    expect(answerSchemaVersion(schema)).not.toBe("");
  });

  it("keeps the required fields of the report at the six of the version 0.1.0", () => {
    // The contract of the report names two versions since the switch, and
    // the required set stays the one of the version 0.1.0, word for word:
    // the five fields of the version 0.2.0 are checked by the host, by
    // the version the report itself names. The list is asserted as it is
    // written, so that a field that was added to it would fail here.
    const schema = registry.load("work-loop-report");
    expect(schema["required"]).toEqual([
      "schema_version",
      "run_id",
      "dispatch_id",
      "role",
      "outcome",
      "summary",
    ]);
    // The five fields of the version 0.2.0 are declared, and they are not
    // required: the contract declares them and the host asks for them.
    const properties = schema["properties"] as Record<string, unknown>;
    for (const field of ["artifacts", "ac_refs", "test_evidence", "limitations", "open_items"]) {
      expect(Object.prototype.hasOwnProperty.call(properties, field)).toBe(true);
    }
  });

  it("tells the role the version of the contract from the id of the contract", () => {
    // The version that the role view names comes from the path segment of
    // the id of the contract and from nothing else: a contract whose id
    // was not switched with its version would tell the role that it still
    // has to write the version 0.1.0.
    const schema = registry.load("work-loop-report");
    const schemaId = String(schema["$id"]);
    expect(schemaId.split("/").slice(-2, -1)[0]).toBe("0.4.0");

    // The profile that the host writes into the message of the role: the
    // version it names is the one of the id of the contract.
    const baseline = loadCodingTeamBaseline();
    const view = roleBaselineView(baseline, "builder");
    const profile = roleProfileOf("builder", view, schema);
    expect(profile.output_contract.schema_version).toBe("0.4.0");
    expect(profile.output_contract.schema_id).toBe(schemaId);
    // The fields the role is told about are the eleven of the version
    // 0.2.0: the six that every version carries and the five that make
    // a delivery verifiable. The list is asserted as it is written, so
    // that a field that was added to it or left out of it would fail
    // here.
    expect(profile.output_contract.required_fields).toEqual([
      "schema_version",
      "run_id",
      "dispatch_id",
      "role",
      "outcome",
      "summary",
      "artifacts",
      "ac_refs",
      "test_evidence",
      "limitations",
      "open_items",
    ]);
  });

  it("keeps the six fields of the contract of the version 0.1.0", () => {
    // The fields of the answer of a role are decided by the version of
    // the contract and by nothing else. A contract of the version 0.1.0
    // has no set of a version of its own: its list stays the six fields
    // of the schema, word for word, and the runs that were closed
    // before the switch keep the contract they were given.
    const baseline = loadCodingTeamBaseline();
    const view = roleBaselineView(baseline, "builder");
    const profile = roleProfileOf("builder", view, REPORT_SCHEMA_010);
    expect(profile.output_contract.schema_version).toBe("0.1.0");
    expect(profile.output_contract.required_fields).toEqual([
      "schema_version",
      "run_id",
      "dispatch_id",
      "role",
      "outcome",
      "summary",
    ]);
  });
});

/**
 * The handover of a delivery, as the next role receives it.
 *
 * The host takes the report that a role handed back and carries it on to
 * the next role. The four fields that make a delivery verifiable travel
 * with it: a delivery that cannot be verified cannot be reviewed.
 */
function handoverOf(body: Record<string, unknown>): ReportContent {
  return contentOfReport({
    reportId: "rpt_handover",
    runId: "run_contract",
    dispatchId: "dsp_contract",
    role: "builder",
    sessionId: "synthetic-session-builder",
    body,
    createdAt: "2026-11-20T10:00:00.000Z",
  });
}

/** The body of a report of the version 0.2.0 that carries everything. */
const BODY_020 = {
  outcome: "delivered",
  summary: "The change is implemented.",
  artifacts: [
    {
      kind: "file",
      path: "packages/maef-orchestrator/src/protocol.ts",
      version: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
      digest: "1111111111111111111111111111111111111111111111111111111111111111",
    },
  ],
  findings: [],
  ac_refs: ["AC-013", "F-02"],
  test_evidence: [
    {
      command: "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
      exit_code: 0,
      covers: ["AC-013"],
    },
  ],
  limitations: ["the acceptance of a human is not signed"],
  open_items: ["the wording of the refusal of an empty list of criteria is open"],
};

/** The body of a report of the version 0.1.0: it carries none of the four. */
const BODY_010 = {
  outcome: "delivered",
  summary: "The change is implemented.",
  artifacts: ["packages/maef-orchestrator/src/protocol.ts"],
  findings: ["one finding of the builder"],
};

describe("the handover of a delivery", () => {
  it("carries the four fields of the version 0.2.0 on as they are", () => {
    // The first point of the list: the host does not write these fields,
    // does not shorten them and does not write a summary of them. The next
    // role reads the facts that the role wrote.
    const content = handoverOf({ ...BODY_020 });
    expect(content.ac_refs).toEqual(["AC-013", "F-02"]);
    expect(content.limitations).toEqual(["the acceptance of a human is not signed"]);
    expect(content.open_items).toEqual([
      "the wording of the refusal of an empty list of criteria is open",
    ]);
    const evidence = content.test_evidence ?? [];
    expect(evidence).toHaveLength(1);
    expect(typeof evidence[0]).toBe("object");
    expect(evidence[0]?.command).toBe(
      "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
    );
    expect(evidence[0]?.exit_code).toBe(0);
    expect(evidence[0]?.covers).toEqual(["AC-013"]);
  });

  it("carries no verifiable field on for the report of the version 0.1.0", () => {
    // The second point: the report of the version 0.1.0 has no criterion,
    // no evidence, no limitation and no open item. The keys are not
    // written at all: an empty list would say that the role wrote
    // something that it did not write.
    const content = handoverOf({ ...BODY_010 });
    expect("ac_refs" in content).toBe(false);
    expect("test_evidence" in content).toBe(false);
    expect("limitations" in content).toBe(false);
    expect("open_items" in content).toBe(false);
    // The artifacts of the version 0.1.0 stay paths.
    expect(content.artifacts[0]).toBe("packages/maef-orchestrator/src/protocol.ts");
    expect(typeof content.artifacts[0]).toBe("string");
  });

  it("never writes an empty list of criteria into the handover", () => {
    // The third point: the contract of the envelopes asks for at least one
    // criterion. A handover with an empty list would have the whole
    // message of the host refused, so the criterion is written either with
    // at least one entry or not at all.
    const content = handoverOf({ ...BODY_020, ac_refs: [] });
    const criteria = content.ac_refs;
    expect(criteria === undefined || criteria.length > 0).toBe(true);
    expect("ac_refs" in content).toBe(false);
  });

  it("hands the content on in a shape that the contract of the envelopes allows", () => {
    // The fourth point: the rule of the third point is not a theory. The
    // content of the handover is checked against the contract of the
    // envelopes of the repository root, and both shapes of a report pass
    // it.
    const envelope = registry.load("work-loop-envelope");
    const defs = envelope["$defs"] as Record<string, Record<string, unknown>>;
    const report = defs["report"]!;
    expect(
      validateAgainstSchema(handoverOf({ ...BODY_020 }), report, { registry, root: envelope }),
    ).toEqual([]);
    expect(
      validateAgainstSchema(handoverOf({ ...BODY_010 }), report, { registry, root: envelope }),
    ).toEqual([]);
  });

  it("writes no key at all for an artifact that carries no digest", () => {
    // The fifth point: the digest of an artifact is optional. An artifact
    // without a digest is handed on as it is: the key of the digest is not
    // written at all, and not written as a key whose value is undefined.
    // A key with the value undefined is a key of the wrong type, and the
    // host would refuse its own envelope.
    const body = {
      ...BODY_020,
      artifacts: [
        {
          kind: "file",
          path: "packages/maef-orchestrator/src/protocol.ts",
          version: "sha256:2222222222222222222222222222222222222222222222222222222222222222",
        },
      ],
    };
    const content = handoverOf(body);
    const artifact = content.artifacts[0] as Record<string, unknown>;
    expect(typeof artifact).toBe("object");
    expect("digest" in artifact).toBe(false);
    expect(artifact["digest"]).toBeUndefined();
    // The other three keys are carried on word for word.
    expect(artifact["kind"]).toBe("file");
    expect(artifact["path"]).toBe("packages/maef-orchestrator/src/protocol.ts");
    expect(artifact["version"]).toBe(
      "sha256:2222222222222222222222222222222222222222222222222222222222222222",
    );
    // An artifact that carries a digest keeps it word for word.
    const withDigest = handoverOf({ ...BODY_020 }).artifacts[0] as Record<string, unknown>;
    expect(withDigest["digest"]).toBe(
      "1111111111111111111111111111111111111111111111111111111111111111",
    );
  });

  it("hands a delivery without a digest on in a shape the contract of the envelopes allows", () => {
    // The sixth point: the fifth point is not a theory. The handover of a
    // delivery whose artifact carries no digest is checked against the
    // contract of the envelopes of the repository root, and it passes:
    // the host does not refuse its own envelope any more.
    const envelope = registry.load("work-loop-envelope");
    const defs = envelope["$defs"] as Record<string, Record<string, unknown>>;
    const report = defs["report"]!;
    const content = handoverOf({
      ...BODY_020,
      artifacts: [
        {
          kind: "file",
          path: "packages/maef-orchestrator/src/protocol.ts",
          version: "sha256:2222222222222222222222222222222222222222222222222222222222222222",
        },
      ],
    });
    expect(validateAgainstSchema(content, report, { registry, root: envelope })).toEqual([]);
  });
});

describe("the schema reader", () => {  it("refuses a document with a property the contract does not have", () => {
    const schema = registry.load("work-loop-report");
    const violations = validateAgainstSchema(
      { ...VALID_REPORT, unknown_field: true },
      schema,
      { registry, root: schema },
    );
    expect(violations.length).toBeGreaterThan(0);
  });

  it("refuses a document with the wrong version", () => {
    const schema = registry.load("work-loop-report");
    const violations = validateAgainstSchema(
      { ...VALID_REPORT, schema_version: "99.0.0" },
      schema,
      { registry, root: schema },
    );
    // The contract declares two versions since the switch, and a version
    // that it does not declare is refused with the versions it declares.
    const message = violations.map((violation) => violation.message).join(" ");
    expect(message).toContain("expected one of");
    expect(message).toContain('"0.1.0"');
    expect(message).toContain('"0.2.0"');
  });

  it("refuses a document with a field the prototype chain carries", () => {
    // The old implementation looked the property up with the inherited
    // lookup, so "__proto__" hit the prototype of Object and was treated
    // as an empty contract: the unknown field passed.
    const schema = registry.load("work-loop-report");
    const document = JSON.parse(
      JSON.stringify({ ...VALID_REPORT }).replace(
        '"role":"builder"',
        '"__proto__":{"polluted":true},"role":"builder"',
      ),
    ) as Record<string, unknown>;
    const violations = validateAgainstSchema(document, schema, { registry, root: schema });
    expect(violations.length).toBeGreaterThan(0);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("refuses a document with a field that only the prototype carries", () => {
    const schema = registry.load("work-loop-report");
    const document = { ...VALID_REPORT, constructor: { role: "guardian" } };
    const violations = validateAgainstSchema(document, schema, { registry, root: schema });
    expect(violations.length).toBeGreaterThan(0);
  });

  it("follows a reference to another contract", () => {
    const schema = registry.load("work-loop-run");
    const violations = validateAgainstSchema(
      {
        schema_version: "0.1.0",
        run_id: "run_reference",
        task_ref: "task_reference",
        project_ref: "project_reference",
        state: "active",
        budget: { total: 1, reserved: 0, consumed: 0 },
        dispatches: [],
        intents: [],
        reports: [{ ...VALID_REPORT, schema_version: "99.0.0" }],
        pauses: [],
        events: [],
        created_at: "2026-11-16T10:00:00Z",
        updated_at: "2026-11-16T10:00:00Z",
      },
      schema,
      { registry, root: schema },
    );
    expect(violations.length).toBeGreaterThan(0);
  });
});

/**
 * The manifest of the facts of the project of a run.
 *
 * The host reads the manifest before a run starts and refuses a project
 * whose manifest breaks one of the rules of the facts. The tests below
 * are the counter-examples of that: every one of them has a project of
 * its own, with a manifest of its own, and none of them shares a
 * fixture with another one.
 */
const FACT_ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

const FACT_POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

/**
 * The refusal of a run whose manifest of the facts breaks a rule.
 *
 * The project of the run is a project of this test: the fixture writes
 * the project and its sources, and the manifest of the test is written
 * over the manifest of the fixture. The run may not start, and the
 * refusal is the one of the host.
 */
function refusalOfManifest(facts: readonly unknown[]): WorkLoopError {
  const runDir = mkdtempSync(join(tmpdir(), "maef-contract-run-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-contract-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_contract" });
  writeFileSync(
    join(projectDir, "docs", "facts.json"),
    `${JSON.stringify({ schema_version: "0.1.0", facts }, null, 2)}\n`,
    "utf8",
  );
  const port = new FakeWorkLoopPort({
    roleBySession: roleMapOf(FACT_ROLES),
    script: directPassScript,
  });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_contract_facts",
    ownerId: "owner_contract_facts",
  });
  const input: WorkLoopStartInput = {
    taskRef: "task_contract",
    projectRef: "project_contract",
    projectDir,
    coreStoreId: "store_contract_facts",
    coreEpoch: "epoch_core_contract_facts",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: FACT_ROLES,
    policy: FACT_POLICY,
  };
  let failure: unknown = null;
  try {
    service.start(input);
  } catch (error) {
    failure = error;
  } finally {
    service.close();
    rmSync(runDir, { recursive: true, force: true });
    rmSync(projectDir, { recursive: true, force: true });
  }
  if (failure === null) {
    throw new Error("the run started with a manifest of the facts that breaks a rule");
  }
  expect(failure).toBeInstanceOf(WorkLoopError);
  return failure as WorkLoopError;
}

describe("the manifest of the facts of a project", () => {
  it("refuses a run whose manifest registers one id twice", () => {
    // Every fact has one id: a manifest that registers the same id twice
    // is a manifest with two authorities for one fact.
    const failure = refusalOfManifest([
      {
        id: "fixture-decision-core",
        class: "decision",
        status: "current",
        version: "0.1",
        source: "docs/decisions/fixture-decision.md",
        note: "样例项目的当前决定正文。",
      },
      {
        id: "fixture-decision-core",
        class: "background",
        status: "current",
        version: "0.1",
        source: "docs/background/fixture-background.md",
        note: "同一个 id 的第二条事实。",
      },
    ]);
    expect(failure.code).toBe("POLICY_VIOLATION");
    expect(failure.message).toContain("docs/facts.json");
    expect(failure.message).toContain("registered twice");
  });

  it("refuses a run whose manifest holds two current facts of one class", () => {
    // A class has one current fact: two current facts of one class mean
    // that the class has no current fact at all.
    const failure = refusalOfManifest([
      {
        id: "fixture-decision-core",
        class: "decision",
        status: "current",
        version: "0.1",
        source: "docs/decisions/fixture-decision.md",
        note: "样例项目的当前决定正文。",
      },
      {
        id: "fixture-decision-other",
        class: "decision",
        status: "current",
        version: "0.2",
        source: "docs/decisions/fixture-superseded-decision.md",
        note: "同一类的第二条 current 事实。",
      },
    ]);
    expect(failure.code).toBe("POLICY_VIOLATION");
    expect(failure.message).toContain("both current in the class decision");
  });

  it("refuses a run whose manifest names a source that is not there", () => {
    // The source of a fact is a file of the authorized project: a fact
    // that names a file that is not there is a fact that nobody may
    // read.
    const failure = refusalOfManifest([
      {
        id: "fixture-decision-core",
        class: "decision",
        status: "current",
        version: "0.1",
        source: "docs/decisions/fixture-decision.md",
        note: "样例项目的当前决定正文。",
      },
      {
        id: "fixture-guide-missing",
        class: "guide",
        status: "current",
        version: "0.1",
        source: "docs/guides/fixture-guide-that-is-not-there.md",
        note: "来源不在项目里。",
      },
    ]);
    expect(failure.code).toBe("POLICY_VIOLATION");
    expect(failure.message).toContain("is not a file in the authorized project");
  });
});

/**
 * The task input of a message: an index, and the book itself (F-21).
 *
 * The fixture of this block is its own: a project of its own, a run of its
 * own, a team of its own and a task book of its own. The task book of the
 * fixture is a **document** — it is longer than one sentence — so the host
 * writes it as a file and names it in the index of the task input.
 *
 * The book also travels **inside** the message, and this is the change of
 * 2026-12-03: the read face of a role is a set of paths inside the
 * project, the book of the round lives in the run directory of the round,
 * and the runtime refuses to open a file outside the session directory. A
 * book that is only named in the index is therefore a book that no role
 * ever sees: the round of 2026-12-03 (`meetus-004-r9`) ran from start to
 * end with three roles that had never seen the task of the owner.
 *
 * None of these tests shares a fixture or a test case with the tests of
 * F-10 or of F-02: the project, the run and the team are written here.
 */
const F21_ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "f21-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "f21-session-builder", synthetic: true },
  { role: "guardian", sessionId: "f21-session-guardian", synthetic: true },
];

const F21_POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

/**
 * The marker of the text of the task book of the fixture.
 *
 * The text of the task book travels inside the message, because the file
 * that holds it lives outside the session directory of the roles: the
 * marker is the proof of that, and it is the only thing of the text that a
 * test looks for.
 */
const F21_BOOK_MARKER = "F21-TASK-BOOK-MARKER";

/** The task book of the fixture: a document, not a sentence. */
function f21TaskBook(): string {
  const lines = ["# 任务书（F-21 的样例）", ""];
  for (let index = 1; index <= 40; index += 1) {
    lines.push(`第 ${index} 段：${F21_BOOK_MARKER} 这一段是任务书的正文。`);
  }
  return lines.join("\n");
}

/** One entry of the index of the task input. */
interface F21IndexEntry {
  readonly path: string;
  readonly summary: string;
  readonly chars: number;
  readonly sha256: string;
  readonly section: string;
}

/**
 * The entries of the index of a task input.
 *
 * The index is a table: every row names one body with its five elements.
 * The reader of this test reads the rows of the table and nothing else, so
 * a row that lost an element is a row that this reader cannot read.
 */
function f21IndexEntries(taskInput: string): F21IndexEntry[] {
  const rows = taskInput
    .split(/\r?\n/)
    .filter((line) => line.startsWith("| ") && !line.startsWith("| ---") && !line.includes("| # |"));
  return rows.map((row) => {
    const cells = row.split("|").slice(1, -1).map((cell) => cell.trim());
    return {
      path: cells[1] ?? "",
      summary: cells[2] ?? "",
      chars: Number(cells[3] ?? ""),
      sha256: cells[4] ?? "",
      section: cells[5] ?? "",
    };
  });
}

/** The fixture of the tests of F-21: a project, a run and a team of its own. */
function f21Fixture(options: {
  readonly taskInput?: string;
  readonly maxEnvelopeLength?: number;
  readonly maxRunEnvelopeLength?: number;
} = {}): {
  readonly service: WorkLoopService;
  readonly port: FakeWorkLoopPort;
  readonly input: WorkLoopStartInput;
  readonly projectDir: string;
  close(): void;
} {
  const runDir = mkdtempSync(join(tmpdir(), "maef-f21-run-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-f21-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_f21" });
  const port = new FakeWorkLoopPort({
    roleBySession: roleMapOf(F21_ROLES),
    script: directPassScript,
  });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_f21",
    ownerId: "owner_f21",
    ...(options.maxEnvelopeLength === undefined
      ? {}
      : { maxEnvelopeLength: options.maxEnvelopeLength }),
    ...(options.maxRunEnvelopeLength === undefined
      ? {}
      : { maxRunEnvelopeLength: options.maxRunEnvelopeLength }),
  });
  const input: WorkLoopStartInput = {
    taskRef: "task_f21",
    projectRef: "project_f21",
    projectDir,
    coreStoreId: "store_f21",
    coreEpoch: "epoch_core_f21",
    taskInput: options.taskInput ?? f21TaskBook(),
    roles: F21_ROLES,
    policy: F21_POLICY,
  };
  return {
    service,
    port,
    input,
    projectDir,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

describe("the task input of a message is an index, and the book itself (F-21)", () => {
  it("carries the text of the task book in the assignment of the Builder", async () => {
    // The task book of the run is a document: it is a file of the run, and
    // the file lives outside the project of the round, where the runtime
    // refuses to open it. The host therefore carries the text of the book
    // in the message, so that the role reads the task of the owner.
    const { service, input, port, close } = f21Fixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "assignment" && envelope.target_role === "builder");
      expect(assignment).toBeDefined();
      expect(assignment?.task_input).toContain(F21_BOOK_MARKER);
      // The index still names the file and its digest: the two may be
      // checked against each other.
      const entries = f21IndexEntries(assignment?.task_input ?? "");
      expect(entries.some((entry) => entry.path.endsWith("task-input.md"))).toBe(true);
    } finally {
      close();
    }
  });

  it("carries the text of the task book in the contract envelope of the Orchestrator", async () => {
    // The contract envelope is the message that hands the task of the
    // human to the Orchestrator. A human that wrote a book gets the book.
    const { service, input, port, close } = f21Fixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const contract = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "contract");
      expect(contract).toBeDefined();
      expect(contract?.task_input).toContain(F21_BOOK_MARKER);
    } finally {
      close();
    }
  });

  it("does not carry the contract of the assignment as a text", async () => {
    // The contract of the assignment is a file of the run: the envelope
    // names it in the index and does not carry its body.
    const { service, input, port, close } = f21Fixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "assignment" && envelope.target_role === "builder");
      expect(assignment?.task_input).not.toContain("contract_id");
    } finally {
      close();
    }
  });

  it("gives every entry of the index the five elements of an entry", async () => {
    // The five elements are the whole contract of an entry: the path, the
    // one line that says what the body is, the number of its characters,
    // the digest of its bytes and the part of it that the role has to read.
    const { service, input, port, close } = f21Fixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "assignment" && envelope.target_role === "builder");
      const entries = f21IndexEntries(assignment?.task_input ?? "");
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.path).not.toBe("");
        expect(entry.summary).not.toBe("");
        expect(Number.isInteger(entry.chars)).toBe(true);
        expect(entry.chars).toBeGreaterThan(0);
        expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(entry.section).not.toBe("");
      }
    } finally {
      close();
    }
  });

  it("writes every body of the index on the disk with the size and the digest of the index", async () => {
    // The body of an entry is a real file and the digest of the entry is
    // the digest of that file: a role may open the file and check it.
    const { service, input, port, projectDir, close } = f21Fixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "assignment" && envelope.target_role === "builder");
      const entries = f21IndexEntries(assignment?.task_input ?? "");
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        const path = isAbsolute(entry.path) ? entry.path : resolve(projectDir, entry.path);
        expect(existsSync(path)).toBe(true);
        const content = readFileSync(path, "utf8");
        expect(createHash("sha256").update(content, "utf8").digest("hex")).toBe(entry.sha256);
        expect(content.length).toBe(entry.chars);
      }
    } finally {
      close();
    }
  });

  it("stops the run with a budget error when a message is over the limit of one message", () => {
    // The cap is a hard one: the host measures the message it is about to
    // send and refuses to send it. It does not shorten it and it does not
    // send it and apologize afterwards.
    const { service, input, close } = f21Fixture({ maxEnvelopeLength: 1000 });
    let failure: unknown = null;
    try {
      service.start(input);
    } catch (error) {
      failure = error;
    } finally {
      close();
    }
    expect(failure).toBeInstanceOf(WorkLoopError);
    expect((failure as WorkLoopError).code).toBe("BUDGET_EXCEEDED");
    expect((failure as WorkLoopError).message).toContain("does not fit into the limit of 1000");
  });

  it("sends nothing when a message is over the limit of one message", () => {
    const { service, input, port, close } = f21Fixture({ maxEnvelopeLength: 1000 });
    try {
      service.start(input);
    } catch {
      // The refusal of the host is the subject of the other test.
    } finally {
      close();
    }
    expect(port.sendCount).toBe(0);
  });

  it("stops the run when the messages of the run would not fit into the limit of the run", () => {
    // The second cap of the host: the messages of a run are counted
    // together, and the run stops before it sends a message that would
    // carry the total over the limit.
    const { service, input, close } = f21Fixture({ maxRunEnvelopeLength: 1000 });
    let failure: unknown = null;
    try {
      service.start(input);
    } catch (error) {
      failure = error;
    } finally {
      close();
    }
    expect(failure).toBeInstanceOf(WorkLoopError);
    expect((failure as WorkLoopError).code).toBe("BUDGET_EXCEEDED");
    expect((failure as WorkLoopError).message).toContain("the messages of the run");
  });

  it("carries the text of a human that wrote one sentence as it was written", async () => {
    // The text of a human is carried over when it is one sentence: the
    // host transmits the text of the human and never writes a task of a
    // role, a review or a conclusion of its own.
    const sentence = "Deliver the agreed change inside the granted scope and review it.";
    const { service, input, port, close } = f21Fixture({ taskInput: sentence });
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const contract = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "contract");
      expect(contract?.task_input).toBe(sentence);
    } finally {
      close();
    }
  });
});

/**
 * The size limits of the host carry the measured volume of a real round (D1, D2).
 *
 * The volumes are the ones that were measured on run-36: a task book of
 * 5 633 characters, seven rule views whose content holds 18 339 characters
 * together, one envelope of 62 029 characters and a whole round of 390 776
 * characters.
 *
 * The test uses the **real** limits of the host. No limit is lowered and no
 * limit is injected: a test that lowers the limit proves nothing about the
 * limit that the host really runs with, and the defect `D1` was exactly a
 * limit that was too small for the round that really happens.
 */
const D2_TASK_BOOK_CHARS = 5633;
const D2_VIEW_COUNT = 7;
const D2_VIEW_CONTENT_CHARS = 18339;
const D2_ENVELOPE_CHARS = 62029;
const D2_RUN_TOTAL_CHARS = 390776;
const D2_TASK_REF = "task_d2";

const D2_FACTS: readonly FixtureFact[] = [
  {
    id: "d2-decision",
    class: "decision",
    status: "current",
    version: "0.1",
    source: "docs/decisions/d2-decision.md",
    note: "样例决定。",
  },
  {
    id: "d2-background",
    class: "background",
    status: "current",
    version: "0.1",
    source: "docs/background/d2-background.md",
    note: "样例背景。",
  },
  {
    id: "d2-guide",
    class: "guide",
    status: "current",
    version: "0.1",
    source: "docs/guides/d2-guide.md",
    note: "样例指南。",
  },
  {
    id: "d2-requirement",
    class: "requirement",
    status: "current",
    version: "0.1",
    source: "docs/requirements/d2-requirement.md",
    note: "样例需求。",
  },
  {
    id: "d2-change-note",
    class: "change_note",
    status: "current",
    version: "0.1",
    source: "docs/changes/d2-change-note.md",
    note: "样例变更说明。",
  },
];

const D2_CONSTITUTION_CHARS = 4000;

/** Write one source of a fact of the fixture of the sizes. */
function d2WriteFactSource(projectDir: string, source: string, size: number): void {
  const path = join(projectDir, ...source.split("/"));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "d".repeat(size), "utf8");
}

/** The seven rule views of the fixture: the two project rules and the five facts. */
function d2ViewsOf(projectDir: string): ProjectRuleView[] {
  const baseline = loadCodingTeamBaseline();
  const rules = readProjectRuleViews(baseline.projectRules, {
    projectDir,
    taskRef: D2_TASK_REF,
  });
  return [...rules, ...readFactViews(projectDir).views];
}

/**
 * Write the project of the sizes.
 *
 * The content of the seven views holds exactly 18 339 characters: the
 * constitution and the card of the task are written first, and the five
 * sources of the facts take the rest.
 */
function d2Project(): string {
  const dir = mkdtempSync(join(tmpdir(), "maef-d2-project-"));
  writeFixtureProject(dir, {
    taskRef: D2_TASK_REF,
    constitution: "c".repeat(D2_CONSTITUTION_CHARS),
    facts: D2_FACTS,
  });
  for (const fact of D2_FACTS) d2WriteFactSource(dir, fact.source, 100);
  const card = d2ViewsOf(dir).find((view) => view.id === "maef-task-ledger");
  const cardChars = card?.content.length ?? 0;
  const rest = D2_VIEW_CONTENT_CHARS - D2_CONSTITUTION_CHARS - cardChars;
  const each = Math.floor(rest / D2_FACTS.length);
  const remainder = rest - each * D2_FACTS.length;
  D2_FACTS.forEach((fact, index) => {
    d2WriteFactSource(dir, fact.source, index === 0 ? each + remainder : each);
  });
  return dir;
}

/**
 * The task book of the fixture.
 *
 * A line break costs one character in the book and two in the message, and
 * a control character costs one character in the book and six in the
 * message: the test uses that difference to write a message of an exact
 * size without changing the size of the book.
 */
function d2TaskBook(extra: number): string {
  return d2PaddedText("任".repeat(D2_TASK_BOOK_CHARS), extra);
}

/**
 * A text of the same size that costs more characters in the message.
 *
 * The size of the text does not change: the characters that are replaced
 * are replaced one by one, so the book keeps its 5 633 characters and the
 * seven views keep their 18 339 characters.
 */
function d2PaddedText(text: string, extra: number): string {
  if (extra <= 0) return text;
  let fives = Math.floor(extra / 5);
  let ones = extra - fives * 5;
  if (fives + ones > text.length) {
    // Not enough room for the cheap padding: the padding that costs the
    // most per character takes the place of the rest.
    fives = Math.ceil(extra / 5);
    ones = 0;
  }
  if (fives > text.length) {
    throw new Error(`the text of ${text.length} characters cannot carry ${extra} more characters`);
  }
  const head = text.slice(0, text.length - (fives + ones));
  return `${head}${("\u0001".repeat(fives) + "\n".repeat(ones))}`;
}

/** One envelope of the fixture, with the given views and the given book. */
function d2Envelope(views: readonly ProjectRuleView[], taskInput: string): HostEnvelope {
  const baseline = loadCodingTeamBaseline();
  const document = registry.load(baseline.outputSchemas["orchestrator"]);
  return {
    schema_version: ENVELOPE_SCHEMA_VERSION,
    kind: "contract",
    run_id: "run_d2",
    task_ref: D2_TASK_REF,
    task_input: taskInput,
    role_profile: roleProfileOf(
      "orchestrator",
      roleBaselineView(baseline, "orchestrator"),
      document,
      views,
    ),
  };
}

/**
 * The views of the fixture, padded to a given size.
 *
 * The padding replaces characters and never adds one: the content of the
 * seven views holds 18 339 characters before and after the padding.
 */
function d2PaddedViews(views: readonly ProjectRuleView[], extra: number): ProjectRuleView[] {
  if (extra <= 0) return [...views];
  let rest = extra;
  const out = [...views];
  for (let index = out.length - 1; index >= 0 && rest > 0; index -= 1) {
    const view = out[index];
    if (!view) continue;
    const take = Math.min(rest, view.content.length * 5);
    if (take <= 0) continue;
    const content = d2PaddedText(view.content, take);
    out[index] = {
      ...view,
      content,
      sha256: createHash("sha256").update(content, "utf8").digest("hex"),
    };
    rest -= take;
  }
  if (rest > 0) {
    throw new Error(`the views of the fixture cannot carry ${extra} more characters`);
  }
  return out;
}

/**
 * The envelope of the fixture with the size that is asked for.
 *
 * The padding goes into the task book first and into the last rule view
 * after it: the two of them together carry more characters than the
 * message needs.
 */
function d2EnvelopeOfLength(views: readonly ProjectRuleView[], target: number): HostEnvelope {
  const plain = d2Envelope(views, d2TaskBook(0));
  const delta = target - envelopeLength(plain);
  if (delta < 0) {
    throw new Error(`the envelope of the fixture is already ${-delta} characters too long`);
  }
  const bookExtra = Math.min(delta, D2_TASK_BOOK_CHARS * 5);
  const viewExtra = delta - bookExtra;
  const envelope = d2Envelope(d2PaddedViews(views, viewExtra), d2TaskBook(bookExtra));
  if (envelopeLength(envelope) !== target) {
    throw new Error(`the envelope of the fixture is not ${target} characters long`);
  }
  return envelope;
}

describe("the limits of the size carry the volume that was really measured (D1, D2)", () => {
  it("holds the constants that the card of the round asks for", () => {
    // The single envelope: at least the biggest envelope of run-36 times
    // 1.3, and never more than the bound of the card.
    expect(MAX_ENVELOPE_LENGTH).toBeGreaterThanOrEqual(80638);
    expect(MAX_ENVELOPE_LENGTH).toBeLessThanOrEqual(130000);
    // The whole round: at least the projection of run-36 times 1.3, and
    // never more than the bound of the card.
    expect(MAX_RUN_ENVELOPE_LENGTH).toBeGreaterThanOrEqual(278200);
    expect(MAX_RUN_ENVELOPE_LENGTH).toBeLessThanOrEqual(600000);
  });

  it("holds the total of a real round of run-36", () => {
    // 390 776 characters were really measured on run-36: a limit that is
    // below that number stops a round that really happened.
    expect(D2_RUN_TOTAL_CHARS).toBeLessThanOrEqual(MAX_RUN_ENVELOPE_LENGTH);
  });

  it("sends an envelope of the measured size of run-36", () => {
    // The envelope is built out of the real material: the real asset, the
    // real contract of the answer of the Orchestrator, seven rule views
    // that hold 18 339 characters together and a task book of 5 633
    // characters. The message is written to the exact size that run-36
    // measured, and it is accepted under the real limit.
    const projectDir = d2Project();
    try {
      const views = d2ViewsOf(projectDir);
      expect(views).toHaveLength(D2_VIEW_COUNT);
      expect(views.reduce((total, view) => total + view.content.length, 0)).toBe(
        D2_VIEW_CONTENT_CHARS,
      );
      const plain = d2Envelope(views, d2TaskBook(0));
      const delta = D2_ENVELOPE_CHARS - envelopeLength(plain);
      expect(delta).toBeGreaterThanOrEqual(0);
      const envelope = d2EnvelopeOfLength(views, D2_ENVELOPE_CHARS);
      expect(envelopeLength(envelope)).toBe(D2_ENVELOPE_CHARS);
      expect(checkEnvelopeLength(envelope)).toBe(D2_ENVELOPE_CHARS);
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("refuses an envelope that is over the limit of one message", () => {
    // One character more than the limit of the host: the message is not
    // sent, and the host does not shorten it.
    const projectDir = d2Project();
    try {
      const views = d2ViewsOf(projectDir);
      const target = MAX_ENVELOPE_LENGTH + 1;
      const envelope = d2EnvelopeOfLength(views, target);
      expect(envelopeLength(envelope)).toBe(target);
      let failure: unknown = null;
      try {
        checkEnvelopeLength(envelope);
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(WorkLoopError);
      expect((failure as WorkLoopError).code).toBe("BUDGET_EXCEEDED");
      expect((failure as WorkLoopError).message).toContain(
        `does not fit into the limit of ${MAX_ENVELOPE_LENGTH}`,
      );
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("starts a run whose real material is under the limit of the host", () => {
    // The real limit and the real material: the run starts, and the first
    // message of the run is under the limit of one message.
    const projectDir = d2Project();
    const runDir = mkdtempSync(join(tmpdir(), "maef-d2-run-"));
    const roles: readonly RoleBinding[] = [
      { role: "orchestrator", sessionId: "d2-session-orchestrator", synthetic: true },
      { role: "builder", sessionId: "d2-session-builder", synthetic: true },
      { role: "guardian", sessionId: "d2-session-guardian", synthetic: true },
    ];
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(roles),
      script: directPassScript,
    });
    const service = WorkLoopService.open({
      runDir,
      port,
      epoch: "epoch_d2",
      ownerId: "owner_d2",
    });
    try {
      const status = service.start({
        taskRef: D2_TASK_REF,
        projectRef: "project_d2",
        projectDir,
        coreStoreId: "store_d2",
        coreEpoch: "epoch_core_d2",
        taskInput: d2TaskBook(0),
        roles,
        policy: {
          files: ["packages/maef-orchestrator/src"],
          commands: ["pnpm run test"],
          network: [],
          budget: 12,
          wallClockMs: 900_000,
          requestTimeoutMs: 5_000,
        },
      });
      expect(status.run.state).toBe("active");
    } finally {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("stops a run whose first message is over the real limit and sends nothing", () => {
    // The cap is a hard one and it is the cap of the host: a first message
    // that does not fit into it stops the run before anything is written
    // and before anything is sent.
    const projectDir = mkdtempSync(join(tmpdir(), "maef-d2-big-project-"));
    const runDir = mkdtempSync(join(tmpdir(), "maef-d2-big-run-"));
    writeFixtureProject(projectDir, {
      taskRef: D2_TASK_REF,
      constitution: "c".repeat(19_000),
      facts: D2_FACTS,
    });
    for (const fact of D2_FACTS) d2WriteFactSource(projectDir, fact.source, 19_000);
    const roles: readonly RoleBinding[] = [
      { role: "orchestrator", sessionId: "d2-big-session-orchestrator", synthetic: true },
      { role: "builder", sessionId: "d2-big-session-builder", synthetic: true },
      { role: "guardian", sessionId: "d2-big-session-guardian", synthetic: true },
    ];
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(roles),
      script: directPassScript,
    });
    const service = WorkLoopService.open({
      runDir,
      port,
      epoch: "epoch_d2_big",
      ownerId: "owner_d2_big",
    });
    let failure: unknown = null;
    let run: unknown = "not-read";
    try {
      service.start({
        taskRef: D2_TASK_REF,
        projectRef: "project_d2_big",
        projectDir,
        coreStoreId: "store_d2_big",
        coreEpoch: "epoch_core_d2_big",
        taskInput: d2TaskBook(0),
        roles,
        policy: {
          files: ["packages/maef-orchestrator/src"],
          commands: ["pnpm run test"],
          network: [],
          budget: 12,
          wallClockMs: 900_000,
          requestTimeoutMs: 5_000,
        },
      });
    } catch (error) {
      failure = error;
      run = service.database.getActiveRunByProject("project_d2_big");
    } finally {
      service.close();
    }
    expect(failure).toBeInstanceOf(WorkLoopError);
    expect((failure as WorkLoopError).code).toBe("BUDGET_EXCEEDED");
    expect(port.sendCount).toBe(0);
    expect(run).toBeNull();
    rmSync(runDir, { recursive: true, force: true });
    rmSync(projectDir, { recursive: true, force: true });
  });
});

/**
 * The extra bodies of the index of the task input (D5, D6).
 *
 * A task book may name material that the rules of the project do not
 * carry. The host writes that material into the run and puts a row for it
 * into the index of the task input, so that the roles read the file
 * themselves.
 *
 * The host writes no body that it may not hand out: a body that is outside
 * the read surface of a role of the run is refused before the run exists,
 * and nothing is written and nothing is sent.
 *
 * The fixture of this block is its own: its own project, its own run, its
 * own team and its own task book.
 */
const D5_TASK_REF = "task_d5";
const D5_EXTRA_BODY = "docs/extra/run-notes.md";
const D5_EXTRA_TEXT = "# 运行笔记\n\n这是任务书点名的补充材料，宿主把它写进运行目录并写进索引。\n";

const D5_ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "d5-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "d5-session-builder", synthetic: true },
  { role: "guardian", sessionId: "d5-session-guardian", synthetic: true },
];

/** The task book of the fixture: a document, and not a sentence. */
function d5TaskBook(): string {
  const lines = ["# 任务书（D5 的样例）", ""];
  for (let index = 1; index <= 40; index += 1) {
    lines.push(`第 ${index} 段：任务书的正文。`);
  }
  return lines.join("\n");
}

/** Write the project of the fixture, with the extra body in it. */
function d5Project(): string {
  const dir = mkdtempSync(join(tmpdir(), "maef-d5-project-"));
  writeFixtureProject(dir, { taskRef: D5_TASK_REF });
  const path = join(dir, ...D5_EXTRA_BODY.split("/"));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, D5_EXTRA_TEXT, "utf8");
  return dir;
}

/** The fixture of the tests of D5 and of D6. */
function d5Fixture(options: {
  readonly projectDir: string;
  readonly read?: Partial<Record<WorkLoopRole, readonly string[]>>;
  readonly extraIndexBodies?: readonly string[];
}): {
  readonly service: WorkLoopService;
  readonly port: FakeWorkLoopPort;
  readonly input: WorkLoopStartInput;
  close(): void;
} {
  const runDir = mkdtempSync(join(tmpdir(), "maef-d5-run-"));
  const port = new FakeWorkLoopPort({
    roleBySession: roleMapOf(D5_ROLES),
    script: directPassScript,
  });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_d5",
    ownerId: "owner_d5",
  });
  const input: WorkLoopStartInput = {
    taskRef: D5_TASK_REF,
    projectRef: "project_d5",
    projectDir: options.projectDir,
    coreStoreId: "store_d5",
    coreEpoch: "epoch_core_d5",
    taskInput: d5TaskBook(),
    roles: D5_ROLES,
    policy: {
      files: ["packages/maef-orchestrator/src"],
      commands: ["pnpm run test"],
      network: [],
      ...(options.read === undefined ? {} : { read: options.read }),
      budget: 12,
      wallClockMs: 900_000,
      requestTimeoutMs: 5_000,
    },
    ...(options.extraIndexBodies === undefined
      ? {}
      : { extraIndexBodies: options.extraIndexBodies }),
  };
  return {
    service,
    port,
    input,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
    },
  };
}

describe("the extra bodies of the index (D5, D6)", () => {
  it("names the extra body in the index of the message of the Builder", async () => {
    // The body is a file of the run and the index names it with its five
    // elements: the path, the one line that says what it is, the number of
    // its characters, the digest of its bytes and the part of it to read.
    const projectDir = d5Project();
    const { service, input, port, close } = d5Fixture({
      projectDir,
      read: {
        orchestrator: ["docs/**"],
        builder: ["docs/**"],
        guardian: ["docs/**"],
      },
      extraIndexBodies: [D5_EXTRA_BODY],
    });
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "assignment" && envelope.target_role === "builder");
      expect(assignment).toBeDefined();
      const entries = f21IndexEntries(assignment?.task_input ?? "");
      const extra = entries.find((entry) => entry.path.endsWith("body-1.md"));
      expect(extra).toBeDefined();
      expect(extra?.summary).not.toBe("");
      expect(extra?.chars).toBe(D5_EXTRA_TEXT.length);
      expect(extra?.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(extra?.section).not.toBe("");
    } finally {
      close();
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("writes the extra body on the disk with the digest of the index", async () => {
    // The body of a row of the index is a real file: a role may open it
    // and check the digest of the row against the file.
    const projectDir = d5Project();
    const { service, input, port, close } = d5Fixture({
      projectDir,
      read: {
        orchestrator: ["docs/**"],
        builder: ["docs/**"],
        guardian: ["docs/**"],
      },
      extraIndexBodies: [D5_EXTRA_BODY],
    });
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "assignment" && envelope.target_role === "builder");
      const entries = f21IndexEntries(assignment?.task_input ?? "");
      const extra = entries.find((entry) => entry.path.endsWith("body-1.md"));
      expect(extra).toBeDefined();
      expect(existsSync(extra?.path ?? "")).toBe(true);
      const content = readFileSync(extra?.path ?? "", "utf8");
      expect(content).toBe(D5_EXTRA_TEXT);
      expect(createHash("sha256").update(content, "utf8").digest("hex")).toBe(extra?.sha256);
      expect(content.length).toBe(extra?.chars);
    } finally {
      close();
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it("refuses an extra body that is outside the read surface of a role of the run", () => {
    // The Guardian may not read `docs/`: the body is out of its surface,
    // and the host writes no body that one role of the run may not read.
    const projectDir = d5Project();
    const { service, input, port, close } = d5Fixture({
      projectDir,
      read: {
        orchestrator: ["docs/**"],
        builder: ["docs/**"],
        guardian: ["packages/**"],
      },
      extraIndexBodies: [D5_EXTRA_BODY],
    });
    let failure: unknown = null;
    let run: unknown = "not-read";
    try {
      service.start(input);
    } catch (error) {
      failure = error;
      run = service.database.getActiveRunByProject("project_d5");
    } finally {
      close();
    }
    expect(failure).toBeInstanceOf(WorkLoopError);
    expect((failure as WorkLoopError).code).toBe("POLICY_VIOLATION");
    expect((failure as WorkLoopError).message).toContain("read surface of the guardian");
    expect(port.sendCount).toBe(0);
    expect(run).toBeNull();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it("refuses an extra body that is not there in the project", () => {
    const projectDir = d5Project();
    const { service, input, port, close } = d5Fixture({
      projectDir,
      read: {
        orchestrator: ["docs/**"],
        builder: ["docs/**"],
        guardian: ["docs/**"],
      },
      extraIndexBodies: ["docs/extra/there-is-no-such-file.md"],
    });
    let failure: unknown = null;
    try {
      service.start(input);
    } catch (error) {
      failure = error;
    } finally {
      close();
    }
    expect(failure).toBeInstanceOf(WorkLoopError);
    expect((failure as WorkLoopError).code).toBe("POLICY_VIOLATION");
    expect(port.sendCount).toBe(0);
    rmSync(projectDir, { recursive: true, force: true });
  });

  it("refuses an extra body that leaves the project", () => {
    // A path that climbs out of the project is not a path of the project:
    // the host reads nothing outside the directory that a human authorized.
    const projectDir = d5Project();
    const { service, input, port, close } = d5Fixture({
      projectDir,
      read: {
        orchestrator: ["docs/**"],
        builder: ["docs/**"],
        guardian: ["docs/**"],
      },
      extraIndexBodies: ["../outside.md"],
    });
    let failure: unknown = null;
    try {
      service.start(input);
    } catch (error) {
      failure = error;
    } finally {
      close();
    }
    expect(failure).toBeInstanceOf(WorkLoopError);
    expect((failure as WorkLoopError).code).toBe("POLICY_VIOLATION");
    expect(port.sendCount).toBe(0);
    rmSync(projectDir, { recursive: true, force: true });
  });
});
