import { existsSync, mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf, type FakePortOptions } from "../src/fakes/fake-port";
import { FIXTURE_CONSTITUTION, writeFixtureProject } from "../src/fakes/project-fixture";
import {
  directPassScript,
  forgedGuardianScript,
  illegalIntentScript,
  oneReworkScript,
  outOfScopeScript,
  pauseScript,
  type FakeScript,
  type FakeTurn,
} from "../src/fakes/scripts";
import { decodeEnvelope, MAX_ENVELOPE_LENGTH, MAX_NOTE_LENGTH, MAX_RUN_ENVELOPE_LENGTH, type AssignmentEnvelope, type HostEnvelope } from "../src/protocol";
import { WorkLoopError } from "../src/errors";
import { SchemaRegistry, resolveSchemaDir, validateAgainstSchema, type JsonSchema } from "../src/schema";
import { WorkLoopService, contentOfReport } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The work loop with the synthetic stand-in.
 *
 * These tests prove how the host reacts to the answers of the roles. They
 * prove nothing about the work of a model: every answer comes from a
 * script.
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

function harness(
  script: FakeScript,
  options: Partial<FakePortOptions> = {},
  budget = POLICY.budget,
) {
  const runDir = mkdtempSync(join(tmpdir(), "maef-work-loop-"));
  // The project of the run: the roles receive the constitution and the
  // card of the task of the run, not a reference to them.
  const projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_workflow" });
  const port = new FakeWorkLoopPort({
    roleBySession: roleMapOf(ROLES),
    script,
    ...options,
  });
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
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: { ...POLICY, budget },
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

/**
 * A run whose project has no manifest of the facts.
 *
 * The fixture writes the manifest of the facts of a project: this is the
 * counter-example of that, and it has a project of its own, with its own
 * fixture. The manifest is taken away after the fixture wrote it: a
 * project whose facts nobody knows is a project whose run may not start.
 */
function harnessWithoutFactManifest() {
  const runDir = mkdtempSync(join(tmpdir(), "maef-work-loop-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_workflow" });
  const manifestPath = join(projectDir, "docs", "facts.json");
  if (existsSync(manifestPath)) unlinkSync(manifestPath);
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
    taskRef: "task_workflow",
    projectRef: "project_workflow",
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
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

/**
 * The run whose Builder answers with a report of the version 0.2.0 that
 * carries no artifacts.
 *
 * The report carries the four other fields of the version 0.2.0, so the
 * host names the one field that is missing and not the fields that are
 * there. The Builder answers again with a report of the version 0.1.0,
 * and the run goes on.
 */
const missingArtifactsScript: FakeScript = {
  name: "repairable",
  faultInjection: false,
  description: "the Builder answers with a report of the version 0.2.0 that carries no artifacts",
  turns: {
    orchestrator: [directPassScript.turns.orchestrator[0]!],
    builder: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.2.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "builder",
            outcome: "delivered",
            summary: "The change is implemented.",
            // The artifacts are missing: the report of the version 0.2.0
            // has to carry them.
            ac_refs: ["AC-013"],
            test_evidence: [],
            limitations: [],
            open_items: [],
          },
        }),
      },
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "builder",
            outcome: "delivered",
            summary: "The change is implemented.",
            artifacts: [],
            findings: [],
          },
        }),
      },
    ],
    guardian: [],
  },
};

/**
 * The run whose Builder answers with a report of the version 0.2.0 whose
 * list of artifacts is empty.
 *
 * The report carries the four other fields of the version 0.2.0 and the
 * list of its artifacts is empty: the host refuses the delivery and says
 * that one artifact is required. The Builder answers again with a report
 * of the version 0.1.0, and the run goes on.
 */
const emptyArtifactsScript: FakeScript = {
  name: "repairable",
  faultInjection: false,
  description:
    "the Builder answers with a report of the version 0.2.0 whose list of artifacts is empty",
  turns: {
    orchestrator: [directPassScript.turns.orchestrator[0]!],
    builder: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.2.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "builder",
            outcome: "delivered",
            summary: "The change is implemented.",
            // The list of the artifacts is empty: a delivery of the
            // version 0.2.0 names at least one artifact.
            artifacts: [],
            ac_refs: ["AC-013"],
            test_evidence: [],
            limitations: [],
            open_items: [],
          },
        }),
      },
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "builder",
            outcome: "delivered",
            summary: "The change is implemented.",
            artifacts: [],
            findings: [],
          },
        }),
      },
    ],
    guardian: [],
  },
};

/**
 * The run whose Builder answers with a report of the version 0.2.0 whose
 * artifact carries no digest.
 *
 * The digest of an artifact is optional in the contract of the envelopes:
 * a delivery whose artifact has no digest is a legal one, and the host has
 * to hand it on to the Guardian without refusing its own envelope.
 */
const noDigestArtifactScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description:
    "the Builder delivers an artifact without a digest and the Guardian reviews the delivery",
  turns: {
    orchestrator: [
      directPassScript.turns.orchestrator[0]!,
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            task_ref: context.taskRef,
            decision: "dispatch",
            target_role: "guardian",
            instruction: "Review the delivery against the task contract.",
            files: ["packages/maef-orchestrator/src"],
            commands: ["pnpm run test"],
            network: [],
            prior_reports: [...context.priorReports],
            reason: "the Builder delivered; the Guardian reviews",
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
            reason: "the Guardian approved the delivery; the run is done",
          },
        }),
      },
    ],
    builder: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.2.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "builder",
            outcome: "delivered",
            summary: "The change is implemented.",
            artifacts: [
              {
                kind: "file",
                path: "packages/maef-orchestrator/src/service.ts",
                version:
                  "sha256:3333333333333333333333333333333333333333333333333333333333333333",
                // The digest is missing on purpose: it is optional.
              },
            ],
            findings: [],
            ac_refs: ["AC-013", "F-02"],
            test_evidence: [],
            limitations: [],
            open_items: [],
          },
        }),
      },
    ],
    guardian: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.2.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "guardian",
            outcome: "approved",
            summary: "The delivery matches the task contract; no defect was found.",
            // The report of the version 0.2.0 names at least one artifact.
            // The digest of it is missing on purpose, like the digest of
            // the artifact of the Builder: a digest is optional.
            artifacts: [
              {
                kind: "file",
                path: "packages/maef-orchestrator/src/service.ts",
                version: "sha256:4444444444444444444444444444444444444444444444444444444444444444",
              },
            ],
            findings: [],
            ac_refs: ["AC-013"],
            test_evidence: [],
            limitations: [],
            open_items: [],
          },
        }),
      },
    ],
  },
};

/**
 * The contract of the report of the version 0.1.0, held in memory.
 *
 * The contract of the repository declares two versions since the switch.
 * The note of a repair is written for the versions that the contract
 * declares, so the note of a contract that declares the version 0.1.0
 * alone is proved here with a contract that is not written to the disk:
 * the contracts of the repository are not changed by a test, and the copy
 * of them that the host reads is the one of the repository.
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
    session_id: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$" },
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

/**
 * Let the host read one contract that is held in memory.
 *
 * The registry of the schemas is the only door the host has to the
 * contracts. The test opens that door for one contract and closes it again
 * when it is done: no file is written and the contracts of the repository
 * are not touched.
 */
function withReportSchema(schema: JsonSchema): () => void {
  const original = SchemaRegistry.prototype.load;
  SchemaRegistry.prototype.load = function (this: SchemaRegistry, name: string): JsonSchema {
    const file = name.endsWith(".schema.json") ? name : `${name}.schema.json`;
    if (file === "work-loop-report.schema.json") return schema;
    return original.call(this, name);
  };
  return () => {
    SchemaRegistry.prototype.load = original;
  };
}

/**
 * The envelopes of a run, in the order the host wrote them.
 */
function envelopesOf(port: FakeWorkLoopPort): HostEnvelope[] {
  const envelopes: HostEnvelope[] = [];
  for (const send of port.sends) {
    const envelope = decodeEnvelope(send.text);
    if (envelope) envelopes.push(envelope);
  }
  return envelopes;
}

/**
 * The note of the host on a message, when it has one.
 */
function noteOf(envelope: HostEnvelope): string | undefined {
  const note = (envelope as { readonly note?: unknown }).note;
  return typeof note === "string" ? note : undefined;
}

/**
 * The note of the host in the message of a repair.
 *
 * The note travels in the message of the host that asks the role for its
 * answer again, and it is the only place where the host tells the role
 * which shape its answer has to have.
 */
function repairNoteOf(port: FakeWorkLoopPort): string {
  for (const send of port.sends) {
    const envelope = decodeEnvelope(send.text);
    if (!envelope) continue;
    const note = (envelope as { readonly note?: unknown }).note;
    if (typeof note === "string" && note.startsWith("【宿主：请只重新给出你的回答")) return note;
  }
  return "";
}

/**
 * The version of the contract that the note of the host names.
 */
function versionInNote(note: string): string {
  return /"schema_version": "([^"]*)"/.exec(note)?.[1] ?? "";
}

/**
 * The rules of the project reach every role once (F-21).
 *
 * The fixture of this block is its own: a project of its own, a run of its
 * own and a team of its own. The rule of the delivery of F-21 is that the
 * material of the project rules arrives **in the first message of a role**
 * and is not sent to the same role again: a role that got the material
 * keeps it, and a message that carries it again is a message that is twice
 * as long as it has to be.
 *
 * None of these tests shares a fixture or a test case with the tests of
 * F-10 or of F-02: the project, the run and the team are written here.
 */
const F21_ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "f21-workflow-orchestrator", synthetic: true },
  { role: "builder", sessionId: "f21-workflow-builder", synthetic: true },
  { role: "guardian", sessionId: "f21-workflow-guardian", synthetic: true },
];

/** The fixture of the tests of F-21: a project, a run and a team of its own. */
function f21WorkflowFixture(): {
  readonly service: WorkLoopService;
  readonly port: FakeWorkLoopPort;
  readonly input: WorkLoopStartInput;
  close(): void;
} {
  const runDir = mkdtempSync(join(tmpdir(), "maef-f21-workflow-run-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-f21-workflow-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_f21_workflow" });
  const port = new FakeWorkLoopPort({
    roleBySession: roleMapOf(F21_ROLES),
    script: directPassScript,
  });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_f21_workflow",
    ownerId: "owner_f21_workflow",
  });
  const input: WorkLoopStartInput = {
    taskRef: "task_f21_workflow",
    projectRef: "project_f21_workflow",
    projectDir,
    coreStoreId: "store_f21_workflow",
    coreEpoch: "epoch_core_f21_workflow",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: F21_ROLES,
    policy: POLICY,
  };
  return {
    service,
    port,
    input,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

/** One message of the run, as the role that received it sees it. */
interface F21Message {
  readonly role: string;
  readonly views: readonly {
    readonly id: string;
    readonly kind: string;
    readonly source: string;
    readonly scope: string;
    readonly sha256: string;
    readonly content: string;
  }[];
}

/** The messages of a run, in the order the host wrote them. */
function f21MessagesOf(port: FakeWorkLoopPort): F21Message[] {
  const messages: F21Message[] = [];
  for (const send of port.sends) {
    const envelope = decodeEnvelope(send.text);
    if (!envelope) continue;
    const role = envelope.kind === "assignment" ? envelope.target_role : "orchestrator";
    const profile = envelope.role_profile as unknown as {
      project_rule_views: F21Message["views"];
    };
    messages.push({ role, views: profile.project_rule_views });
  }
  return messages;
}

describe("the rules of the project reach every role once (F-21)", () => {
  it("gives the material of the rules to the first message of every role", async () => {
    const { service, input, port, close } = f21WorkflowFixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const first = new Map<string, F21Message["views"]>();
      for (const message of f21MessagesOf(port)) {
        if (!first.has(message.role)) first.set(message.role, message.views);
      }
      expect([...first.keys()].sort()).toEqual(["builder", "guardian", "orchestrator"]);
      for (const views of first.values()) {
        expect(views.length).toBeGreaterThan(0);
      }
    } finally {
      close();
    }
  });

  it("does not send the material of the rules to the same role again", async () => {
    const { service, input, port, close } = f21WorkflowFixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const seen = new Set<string>();
      const repeated: string[] = [];
      for (const message of f21MessagesOf(port)) {
        if (seen.has(message.role) && message.views.length > 0) repeated.push(message.role);
        seen.add(message.role);
      }
      expect(repeated).toEqual([]);
    } finally {
      close();
    }
  });

  it("keeps the source and the digest of the material of the rules in the first message", async () => {
    // The delivery of F-21 does not weaken the delivery of F-10: the
    // material that arrives in the first message of a role still carries
    // its source and the digest of its bytes.
    const { service, input, port, close } = f21WorkflowFixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const first = f21MessagesOf(port)[0];
      const document = first?.views.find((view) => view.kind === "document");
      expect(document?.source).toBe(".sop/docs/constitution.md");
      expect(document?.content).toBe(FIXTURE_CONSTITUTION);
      expect(document?.sha256).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      close();
    }
  });

  it("keeps every message of the run under the limit of one message", async () => {
    const { service, input, port, close } = f21WorkflowFixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      expect(port.sends.length).toBeGreaterThan(0);
      for (const send of port.sends) {
        expect(send.text.length).toBeLessThanOrEqual(MAX_ENVELOPE_LENGTH);
      }
    } finally {
      close();
    }
  });

  it("keeps the messages of the run together under the limit of the run", async () => {
    const { service, input, port, close } = f21WorkflowFixture();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const total = port.sends.reduce((sum, send) => sum + send.text.length, 0);
      expect(total).toBeLessThanOrEqual(MAX_RUN_ENVELOPE_LENGTH);
    } finally {
      close();
    }
  });
});

describe("the work loop with the synthetic stand-in", () => {
  it("runs one task from one start without rework", async () => {
    const { service, input, port, close } = harness(directPassScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("completed");
      expect(status.dispatches.map((dispatch) => dispatch.targetRole)).toEqual([
        "orchestrator",
        "builder",
        "orchestrator",
        "guardian",
        "orchestrator",
      ]);
      expect(port.sendCount).toBe(5);
      expect(status.run.budgetConsumed).toBe(5);
      expect(status.run.budgetReserved).toBe(0);
      expect(status.reports.map((report) => report.body["outcome"])).toEqual([
        "delivered",
        "approved",
      ]);
    } finally {
      close();
    }
  });

  it("refuses a report of the version 0.2.0 that carries no artifacts, in the words of the host", async () => {
    const { service, input, close } = harness(missingArtifactsScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The host says what is missing, in the same words every time: the
      // path of the field and the reason the field is not there.
      const repair = status.events.find((event) => event.kind === "answer.repair_requested");
      expect(repair).toBeDefined();
      expect(String(repair?.detail["detail"])).toBe(
        "the builder did not answer with a report: $.artifacts the required property is missing",
      );
    } finally {
      close();
    }
  });

  it("refuses the report of the version 0.2.0 whose list of artifacts is empty", async () => {
    // The rule of the task sheet "at least one artifact" of the version
    // 0.2.0: the host says that one artifact is required, in the words
    // it always uses, and it asks the role for its answer again.
    const { service, input, close } = harness(emptyArtifactsScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      const repair = status.events.find((event) => event.kind === "answer.repair_requested");
      expect(repair).toBeDefined();
      expect(String(repair?.detail["detail"])).toContain(
        "$.artifacts at least one artifact is required",
      );
    } finally {
      close();
    }
  });

  it("tells the role which version of the contract it has to write", async () => {
    const { service, input, port, close } = harness(missingArtifactsScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      // The note of the host names the version of the contract, and it
      // never names an empty one: a role that is refused and asked again
      // with an empty version would be refused for ever.
      const note = repairNoteOf(port);
      expect(note).not.toBe("");
      const version = versionInNote(note);
      expect(version).not.toBe("");
      // The contract of the repository declares the version 0.4.0 since
      // the switch, and the note names the greatest version that the
      // contract declares.
      expect(version).toBe("0.4.0");
    } finally {
      close();
    }
  });

  it("names the fields of the version 0.4.0 under the contract of the repository", async () => {
    // The contract of the report of the repository declares the version
    // 0.4.0: the note of the host is written for that version, and it has
    // to name the fields of that version. Nothing is faked here: the run
    // reads the contract of the repository.
    const { service, input, port, close } = harness(missingArtifactsScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const note = repairNoteOf(port);
      expect(note).not.toBe("");
      // The version the role has to write is the greatest version the
      // contract declares.
      expect(versionInNote(note)).toBe("0.4.0");

      // The four fields of the version 0.3.0 are named, and the shape of
      // each one of them is written down.
      for (const field of ["ac_refs", "test_evidence", "limitations", "open_items"]) {
        expect(note).toContain(field);
      }
      expect(note).toContain("exit_code");
      expect(note).toContain("covers");
      // The artifacts of the version 0.3.0 are objects, and the note says
      // so.
      expect(note).toContain('"kind"');
      expect(note).toContain('"path"');
      // The findings of the version 0.3.0 are objects, and the note names
      // the fields of one: a note that asked for texts would send the role
      // into a repair that never ends.
      expect(note).toContain('"reviewed_version"');
      expect(note).toContain('"recommended_action"');

      // The note does not forbid the fields the contract of the version
      // 0.2.0 requires: a note that forbade them would send the role
      // into a repair that never ends.
      expect(note).not.toContain("不要写任何其它顶层字段");
      expect(note).not.toMatch(/不要写[^\n]*ac_refs/);
      expect(note).not.toMatch(/不要写[^\n]*test_evidence/);
      expect(note).not.toMatch(/不要写[^\n]*limitations/);
      expect(note).not.toMatch(/不要写[^\n]*open_items/);
      // The fields that are never part of an answer are still forbidden.
      expect(note).toContain("session_id");
      expect(note).toContain("task_ref");
      expect(note).toContain("prior_reports");
      // The note fits in the length the contract of the message allows,
      // so that nothing of it is cut away.
      expect(note.length).toBeLessThanOrEqual(MAX_NOTE_LENGTH);
      expect(note.endsWith("请回答一个 JSON 对象，不要用 YAML，不要在对象之外加解释段落。")).toBe(
        true,
      );
    } finally {
      close();
    }
  });

  it("keeps the note of a contract that declares the version 0.1.0 alone word for word", async () => {
    // A contract that declares the version 0.1.0 alone is a contract of
    // the runs that were closed before the switch. The note of a repair is
    // written for the versions that the contract declares, and for such a
    // contract it is the note it always was: the same four lines, word for
    // word, and no field of the version 0.2.0 in it.
    const restore = withReportSchema(REPORT_SCHEMA_010);
    try {
      const { service, input, port, close } = harness(missingArtifactsScript);
      try {
        const started = service.start(input);
        await service.advance(started.run.runId);

        const note = repairNoteOf(port);
        expect(note).not.toBe("");
        expect(versionInNote(note)).toBe("0.1.0");
        // The four lines of the note of the version 0.1.0, word for word.
        expect(note).toContain(
          '本次回答的字段（值照抄）："schema_version": "0.1.0", "run_id": "',
        );
        expect(note).toContain('再加上 "outcome"、"summary"、"artifacts"、"findings"。');
        expect(note).toContain(
          "summary 是一个字符串；artifacts 与 findings 的每一项都只是一个字符串。",
        );
        expect(note).toContain(
          "不要写 session_id、task_ref、prior_reports、kind、role_profile 等任何其它顶层字段。",
        );
        // The note of the version 0.1.0 names no field of the version 0.2.0.
        expect(note).not.toContain("ac_refs");
        expect(note).not.toContain("test_evidence");
        expect(note).not.toContain("limitations");
        expect(note).not.toContain("open_items");
      } finally {
        close();
      }
    } finally {
      restore();
    }
  });

  it("hands the structured artifacts of a delivery on as they are", () => {
    // The artifacts of the version 0.2.0 are objects: the path and the
    // version of an artifact are facts of the delivery, and the host does
    // not press them into a text on the way to the next role.
    const content = contentOfReport({
      reportId: "rpt_structured",
      runId: "run_workflow",
      dispatchId: "dsp_workflow",
      role: "builder",
      sessionId: "synthetic-session-builder",
      body: {
        outcome: "delivered",
        summary: "the delivery of the builder",
        artifacts: [
          {
            kind: "file",
            path: "packages/maef-orchestrator/src/contracts.ts",
            version: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
          },
        ],
        findings: [],
      },
      createdAt: "2026-11-20T10:00:00.000Z",
    });

    const artifact = content.artifacts[0] as {
      readonly kind?: string;
      readonly path?: string;
      readonly version?: string;
    };
    expect(artifact.kind).toBe("file");
    expect(artifact.path).toBe("packages/maef-orchestrator/src/contracts.ts");
    expect(artifact.version).toBe(
      "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    );
    expect(String(artifact.path)).not.toContain("[object Object]");
    // The artifact is an object and not a text: the host did not press it
    // into a string on the way to the next role.
    expect(typeof content.artifacts[0]).toBe("object");
  });

  it("hands a delivery whose artifact carries no digest on in a legal envelope", async () => {
    // The end to end of the missing digest: the Builder delivers a report
    // of the version 0.2.0 whose artifact has no digest, the Orchestrator
    // hands the delivery on to the Guardian, and the envelope of that
    // dispatch is a legal one. The host refused its own envelope and
    // crashed in this case, and the crash was not a pause.
    const { service, input, port, close } = harness(noDigestArtifactScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The run goes on: the host did not crash on its own envelope.
      expect(status.run.state).toBe("completed");
      expect(status.reports.map((report) => report.body["outcome"])).toEqual([
        "delivered",
        "approved",
      ]);

      // The envelope that the host wrote to the Guardian, and not another
      // one of the run.
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find(
          (entry): entry is AssignmentEnvelope =>
            entry?.kind === "assignment" && entry.target_role === "guardian",
        );
      expect(assignment).toBeDefined();

      // The content of the delivery of the Builder travels in that
      // envelope, and the artifact without a digest carries no key of a
      // digest at all.
      const reports = assignment?.reports ?? [];
      expect(reports).toHaveLength(1);
      const artifact = reports[0]?.artifacts[0] as Record<string, unknown>;
      expect("digest" in artifact).toBe(false);
      expect(artifact["digest"]).toBeUndefined();
      expect(artifact["path"]).toBe("packages/maef-orchestrator/src/service.ts");
      expect(artifact["version"]).toBe(
        "sha256:3333333333333333333333333333333333333333333333333333333333333333",
      );

      // The envelope itself, as an object and not as an encoded text,
      // satisfies the contract of the envelopes of the repository root.
      const registry = new SchemaRegistry(resolveSchemaDir());
      const schema = registry.load("work-loop-envelope");
      expect(validateAgainstSchema(assignment, schema, { registry, root: schema })).toEqual([]);
    } finally {
      close();
    }
  });

  it("runs one task with one simulated defect and one rework", async () => {
    const { service, input, port, close } = harness(oneReworkScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("completed");
      expect(status.dispatches).toHaveLength(9);
      expect(status.dispatches.map((dispatch) => dispatch.targetRole)).toEqual([
        "orchestrator",
        "builder",
        "orchestrator",
        "guardian",
        "orchestrator",
        "builder",
        "orchestrator",
        "guardian",
        "orchestrator",
      ]);
      expect(port.sendCount).toBe(9);
      expect(status.run.budgetConsumed).toBe(9);
      expect(status.reports.map((report) => report.body["outcome"])).toEqual([
        "delivered",
        "defect_found",
        "delivered",
        "approved",
      ]);
      // The defect of the rework script is marked as a fault of the script.
      const defect = status.reports.find((report) => report.body["outcome"] === "defect_found");
      expect(String(defect?.body["summary"])).toContain("Fault injection");
    } finally {
      close();
    }
  });

  it("ties every dispatch to the intent of the Orchestrator", async () => {
    const { service, input, close } = harness(oneReworkScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      const orchestratorDispatches = status.dispatches.filter(
        (dispatch) => dispatch.targetRole === "orchestrator",
      );
      expect(orchestratorDispatches).toHaveLength(5);
      const decisions: unknown[] = [];
      for (const dispatch of orchestratorDispatches) {
        expect(dispatch.intentRef).not.toBeNull();
        const intent = status.events.find((event) => event.detail["intent_id"] === dispatch.intentRef);
        decisions.push(intent?.detail["decision"]);
      }
      expect(decisions).toEqual(["dispatch", "dispatch", "dispatch", "dispatch", "summarize"]);
      // Every dispatch but the first one follows an Orchestrator decision.
      const assignments = status.dispatches.filter((dispatch) => dispatch.targetRole !== "orchestrator");
      expect(assignments).toHaveLength(4);
      for (const assignment of assignments) {
        expect(assignment.source).toBe("orchestrator");
      }
    } finally {
      close();
    }
  });

  it("asks for a decision that signs for a human again and pauses when it does not change", async () => {
    const { service, input, port, close } = harness(illegalIntentScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("invalid_intent");
      expect(status.pauses[0]?.evidence.join(" ")).toContain("human_approval");
      // The answer carries a field that no contract has, and that is a
      // mistake of the **shape** of the answer. The shape has an
      // allowance of its own: one repair. The host asked the Orchestrator
      // for the decision once more and then paused the round.
      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs).toHaveLength(1);
      expect(repairs[0]?.detail["repair_kind"]).toBe("shape");
      const sendsAfterTheRefusal = port.sendCount;
      expect(sendsAfterTheRefusal).toBe(4);

      // A second pass sends nothing: the run is paused.
      const again = await service.advance(started.run.runId);
      expect(port.sendCount).toBe(sendsAfterTheRefusal);
      expect(again.run.state).toBe("paused");
    } finally {
      close();
    }
  });

  it("refuses a decision that asks for a path outside the granted scope", async () => {
    const { service, input, port, close } = harness({...outOfScopeScript, turns: {...outOfScopeScript.turns, orchestrator: [...outOfScopeScript.turns.orchestrator, outOfScopeScript.turns.orchestrator.at(-1)!, outOfScopeScript.turns.orchestrator.at(-1)!]}});
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("policy_violation");
      expect(status.pauses[0]?.evidence.join(" ")).toContain("secrets/private");
      expect(port.sendCount).toBe(5);
      expect(port.sends.filter(s => s.sessionId.includes("guardian"))).toHaveLength(0);
    } finally {
      close();
    }
  });

  it("refuses a report that speaks for another role", async () => {
    const { service, input, port, close } = harness(forgedGuardianScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("invalid_report");
      expect(status.pauses[0]?.evidence.join(" ")).toContain("guardian");
      expect(status.reports).toHaveLength(0);
      expect(port.sendCount).toBe(2);
    } finally {
      close();
    }
  });

  it("pauses when the Orchestrator asks for a human", async () => {
    const { service, input, close } = harness(pauseScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      const pause = status.pauses[0];
      expect(pause?.reason).toBe("orchestrator_pause");
      expect(pause?.knownState).toContain("Guardian has not answered");
      expect(pause?.unknownEffects.length).toBeGreaterThan(0);
      expect(pause?.nextSteps.length).toBeGreaterThan(0);
      expect(pause?.evidence.length).toBeGreaterThan(0);
      expect(pause?.inputRefs.some((reference) => reference.kind === "task")).toBe(true);
    } finally {
      close();
    }
  });

  it("stops at the boundary of the budget", async () => {
    const { service, input, port, close } = harness(directPassScript, {}, 4);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("budget_exhausted");
      expect(status.run.budgetConsumed).toBe(4);
      expect(port.sendCount).toBe(4);
    } finally {
      close();
    }
  });

  it("warns the owner when the remaining dispatch budget is low", async () => {
    // The budget of the run is comfortable: the round has room and the
    // owner is not warned about a limit that is not near.
    const { service, input, close } = harness(directPassScript, {}, 12);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);
      const warnings = status.events.filter((event) => event.kind === "budget.warning");
      expect(warnings).toHaveLength(0);
    } finally {
      close();
    }

    // The budget of the round is one dispatch: the first dispatch takes it
    // and the warning says what is left, and what the owner may choose.
    const tight = harness(directPassScript, {}, 1);
    try {
      const started = tight.service.start(tight.input);
      const status = await tight.service.advance(started.run.runId);
      const warning = status.events.find((event) => event.kind === "budget.warning");
      expect(warning).toBeDefined();
      expect(warning?.detail["total"]).toBe(1);
      expect(warning?.detail["remaining"]).toBe(0);
      // The warning tells the owner what is left to choose from, and it
      // does not grant anything on its own.
      expect(warning?.detail["choices"]).toContain("append_with_explicit_grant");
      expect(String(warning?.detail["next_action"])).toContain("explicit");
      expect(status.events.some((event) => event.kind === "budget.granted")).toBe(false);
    } finally {
      tight.close();
    }
  });
});

/**
 * The decision of the Orchestrator that hands the work to one role.
 *
 * The decision cites the reports that came before it, so that the run goes
 * on and the message of the host carries the reports that the decision is
 * based on.
 */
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

/** The decision of the Orchestrator that closes the run. */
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

/** The review of the Guardian that approves the delivery. */
const GUARDIAN_TURN: FakeTurn = {
  respond: (context) => ({
    body: {
      schema_version: "0.1.0",
      run_id: context.runId,
      dispatch_id: context.dispatchId ?? "",
      role: "guardian",
      outcome: "approved",
      summary: "The delivery is reviewed and approved.",
      artifacts: [],
      findings: [],
    },
  }),
};

/**
 * The delivery of the Builder of the version 0.2.0.
 *
 * The report carries the criteria it answers, the evidence of the tests,
 * the limitations and the open items: the four fields that make a
 * delivery verifiable.
 */
const BUILDER_TURN_020: FakeTurn = {
  respond: (context) => ({
    body: {
      schema_version: "0.2.0",
      run_id: context.runId,
      dispatch_id: context.dispatchId ?? "",
      role: "builder",
      outcome: "delivered",
      summary: "The change is implemented inside the allowed paths.",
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
          command: "pnpm exec vitest run packages/maef-orchestrator/tests/workflow.test.ts",
          exit_code: 0,
          covers: ["AC-013"],
        },
      ],
      limitations: ["the acceptance of a human is not signed"],
      open_items: ["the wording of the refusal of an empty list of criteria is open"],
    },
  }),
};

/**
 * The delivery of the Builder of the version 0.1.0.
 *
 * The report of that version carries none of the four fields that make a
 * delivery verifiable, and its artifacts are paths.
 */
const BUILDER_TURN_010: FakeTurn = {
  respond: (context) => ({
    body: {
      schema_version: "0.1.0",
      run_id: context.runId,
      dispatch_id: context.dispatchId ?? "",
      role: "builder",
      outcome: "delivered",
      summary: "The change is implemented inside the allowed paths.",
      artifacts: ["packages/maef-orchestrator/src/protocol.ts"],
      findings: ["one finding of the builder"],
    },
  }),
};

/** The Orchestrator of the runs below: the Builder, then the Guardian. */
const ORCHESTRATOR_TURNS: readonly FakeTurn[] = [
  dispatchTurnOf(
    "builder",
    "Implement the agreed change inside the allowed paths.",
    "the task contract lets the Builder start",
  ),
  dispatchTurnOf(
    "guardian",
    "Review the delivery against the task contract.",
    "the Builder delivered; the Guardian reviews",
  ),
  summarizeTurnOf("the Guardian approved the delivery; the run is done"),
];

/** The run whose Builder delivers a report of the version 0.2.0. */
const verifiableDeliveryScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the Builder delivers a report of the version 0.2.0 that carries the verifiable fields",
  turns: {
    orchestrator: ORCHESTRATOR_TURNS,
    builder: [BUILDER_TURN_020],
    guardian: [GUARDIAN_TURN],
  },
};

/** The run whose Builder delivers a report of the version 0.1.0. */
const plainDeliveryScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the Builder delivers a report of the version 0.1.0 that carries none of them",
  turns: {
    orchestrator: ORCHESTRATOR_TURNS,
    builder: [BUILDER_TURN_010],
    guardian: [GUARDIAN_TURN],
  },
};

/**
 * The message of the host that hands the delivery to the Guardian.
 *
 * The message is the one that carries the report of the Builder with its
 * content: it is the only place where the handover of a delivery may be
 * observed from the outside.
 */
function guardianAssignmentOf(port: FakeWorkLoopPort): AssignmentEnvelope | null {
  for (const send of port.sends) {
    const envelope = decodeEnvelope(send.text);
    if (!envelope || envelope.kind !== "assignment") continue;
    if (envelope.target_role !== "guardian") continue;
    return envelope;
  }
  return null;
}

describe("the handover of a delivery to the Guardian", () => {
  it("carries the four verifiable fields into the assignment of the Guardian", async () => {
    // The fifth point: the run really happens. The Builder delivers a
    // report of the version 0.2.0, the Orchestrator hands the work to the
    // Guardian, and the assignment of the host carries the delivery with
    // the four fields that make it verifiable.
    const { service, input, port, close } = harness(verifiableDeliveryScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");

      const assignment = guardianAssignmentOf(port);
      expect(assignment).not.toBeNull();
      const reports = assignment?.reports ?? [];
      expect(reports).toHaveLength(1);
      const report = reports[0]!;
      expect("ac_refs" in report).toBe(true);
      expect("test_evidence" in report).toBe(true);
      expect("limitations" in report).toBe(true);
      expect("open_items" in report).toBe(true);
      expect(report.ac_refs).toEqual(["AC-013", "F-02"]);
      expect(report.limitations).toEqual(["the acceptance of a human is not signed"]);
      expect(report.open_items).toEqual([
        "the wording of the refusal of an empty list of criteria is open",
      ]);
      const evidence = report.test_evidence ?? [];
      expect(evidence).toHaveLength(1);
      expect(evidence[0]?.command).toBe(
        "pnpm exec vitest run packages/maef-orchestrator/tests/workflow.test.ts",
      );
      expect(evidence[0]?.exit_code).toBe(0);
    } finally {
      close();
    }
  });

  it("keeps the artifacts of the delivery structured and locatable", async () => {
    // The sixth point: the artifacts of a delivery reach the Guardian as
    // they are: the path and the version stay readable and the version
    // locates the file.
    const { service, input, port, close } = harness(verifiableDeliveryScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const assignment = guardianAssignmentOf(port);
      expect(assignment).not.toBeNull();
      const report = assignment?.reports[0];
      if (!report) throw new Error("the assignment of the guardian carries no report");
      const artifact = report.artifacts[0] as {
        readonly kind?: string;
        readonly path?: string;
        readonly version?: string;
      };
      expect(typeof report.artifacts[0]).toBe("object");
      expect(artifact.kind).toBe("file");
      expect(artifact.path).toBe("packages/maef-orchestrator/src/protocol.ts");
      expect(artifact.version).toBe(
        "sha256:1111111111111111111111111111111111111111111111111111111111111111",
      );
      // The artifact was not pressed into a text on the way to the next
      // role.
      expect(String(artifact.path)).not.toContain("[object Object]");
      expect(String(artifact.version)).not.toContain("[object Object]");
    } finally {
      close();
    }
  });

  it("carries no verifiable field into the assignment for a report of the version 0.1.0", async () => {
    // The seventh point: the regression. The report of the version 0.1.0
    // carries none of the four fields, so the handover of that report
    // carries none of them either, and its artifacts stay paths.
    const { service, input, port, close } = harness(plainDeliveryScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");

      const assignment = guardianAssignmentOf(port);
      expect(assignment).not.toBeNull();
      const report = assignment?.reports[0];
      if (!report) throw new Error("the assignment of the guardian carries no report");
      expect("ac_refs" in report).toBe(false);
      expect("test_evidence" in report).toBe(false);
      expect("limitations" in report).toBe(false);
      expect("open_items" in report).toBe(false);
      expect(report.artifacts[0]).toBe("packages/maef-orchestrator/src/protocol.ts");
      expect(typeof report.artifacts[0]).toBe("string");
    } finally {
      close();
    }
  });
});

/**
 * The turn that assigns the Builder.
 *
 * The turn of the Orchestrator of the crash window: it assigns the Builder
 * twice, and the two assignments carry the same material of the project.
 */
function assignBuilderTurn(reason: string): FakeTurn {
  return {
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
        prior_reports: [...context.priorReports],
        reason,
      },
    }),
  };
}

/**
 * The run whose first assignment to the Builder never left the host.
 *
 * The Orchestrator assigns the Builder, and the assignment of the second
 * round is written after a human continued the run. The two assignments
 * carry the same material of the project: the Builder is the same role of
 * the same run.
 */
const crashWindowScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the Orchestrator assigns the Builder twice",
  turns: {
    orchestrator: [
      assignBuilderTurn("the task contract lets the Builder start"),
      assignBuilderTurn("the Builder was never told anything; it starts again"),
    ],
    builder: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "builder",
            outcome: "delivered",
            summary: "The change is implemented inside the allowed paths.",
            artifacts: [],
            findings: [],
          },
        }),
      },
    ],
    guardian: [],
  },
};

/**
 * The material of the project rules that one assignment carries.
 *
 * The assignment is read from the file of the run: the body of the
 * dispatch is on the disk before the host sends it.
 */
function ruleViewsOfDispatch(
  service: WorkLoopService,
  dispatchId: string,
): readonly { readonly role: string; readonly content: string }[] {
  const body = service.database.getDispatchBody(dispatchId);
  expect(body).not.toBeNull();
  const envelope = decodeEnvelope(body ?? "");
  expect(envelope).not.toBeNull();
  const profile = envelope?.role_profile as
    | { role: string; project_rule_views: { role: string; content: string }[] }
    | undefined;
  return profile?.project_rule_views ?? [];
}

/**
 * The crash window between the writing of an assignment and its sending.
 *
 * The host writes the body of the assignment of the Builder and stops
 * before the message leaves: the dispatch stays `prepared` and nobody
 * received the rules of the project. The host closes that dispatch
 * without a delivery and the run goes on: the Orchestrator assigns the
 * Builder a second time.
 *
 * The second assignment has to carry the rules of the project again: the
 * first one never reached the Builder, and a rule that a role never got
 * may not be taken away from it on the strength of a message that never
 * arrived.
 */
describe("the crash window between the writing of an assignment and its sending", () => {
  it("keeps the rules of the project for a Builder whose first assignment never left the host", async () => {
    const { service, input, port, close } = harness(crashWindowScript);
    try {
      const started = service.start(input);
      const runId = started.run.runId;

      // The host writes the assignment of the Builder and stops: the
      // dispatch is prepared and the message never left the host.
      await service.advance(runId, { maxSteps: 2 });
      const first = service.database
        .listDispatches(runId)
        .filter((dispatch) => dispatch.targetRole === "builder");
      expect(first).toHaveLength(1);
      expect(first[0]!.status).toBe("prepared");
      // Only the contract of the run was sent: the assignment of the
      // Builder is still on the disk.
      expect(port.sends).toHaveLength(1);
      expect(port.sends[0]!.sessionId).toBe("synthetic-session-orchestrator");
      // The body of the assignment carries the rules of the project: the
      // trap of this counter-example is a body that holds the material
      // and a message that never arrived.
      expect(ruleViewsOfDispatch(service, first[0]!.dispatchId).length).toBeGreaterThan(0);

      // The dispatch that never left the host is closed without a
      // delivery: nobody received the rules of the project.
      service.database.updateDispatch(first[0]!.dispatchId, { status: "failed" });

      // The run has no open dispatch and no reason to wait: it waits for
      // a human.
      const paused = await service.advance(runId);
      expect(paused.run.state).toBe("paused");
      expect(paused.pauses[paused.pauses.length - 1]?.reason).toBe("no_progress");

      // The human continues the run and the Orchestrator assigns the
      // Builder a second time.
      service.resume(runId, {
        action: "continue",
        note: "the human read the session of the Builder and decides",
      });
      await service.advance(runId, { maxSteps: 2 });

      const second = service.database
        .listDispatches(runId)
        .filter((dispatch) => dispatch.targetRole === "builder");
      expect(second).toHaveLength(2);
      expect(second[1]!.status).toBe("prepared");
      // The second assignment carries the rules of the project: the
      // first one never reached the Builder.
      const views = ruleViewsOfDispatch(service, second[1]!.dispatchId);
      expect(views.length).toBeGreaterThan(0);
      expect(views.some((view) => view.content.includes("task_workflow"))).toBe(true);
    } finally {
      close();
    }
  });
});

/**
 * The facts of the project of a run.
 *
 * The host reads the manifest of the facts of the project before a run
 * starts: a project whose manifest is not there is a project whose facts
 * nobody knows, and the run is refused instead of started with half of
 * the facts of the project.
 */
describe("the facts of the project of a run", () => {
  it("refuses a run whose project has no manifest of the facts, and names the manifest", () => {
    const { service, input, port, close } = harnessWithoutFactManifest();
    try {
      let failure: unknown = null;
      try {
        service.start(input);
      } catch (error) {
        failure = error;
      }

      // The run was refused: the host does not start a run whose facts
      // are unknown.
      expect(failure).toBeInstanceOf(WorkLoopError);
      const refusal = failure as WorkLoopError;
      expect(refusal.code).toBe("POLICY_VIOLATION");
      // The refusal names the file that is missing: whoever has to fix
      // the project has to know which file it is.
      expect(refusal.message).toContain("docs/facts.json");
      // Nothing was sent to any role: the refusal happened before the
      // first dispatch.
      expect(port.sendCount).toBe(0);
    } finally {
      close();
    }
  });
});

/**
 * The rework of a round and the correction of a first answer.
 *
 * The two rules of this block are the ones of F-27 and of R-FIX-113:
 *
 * - A review that found a defect asks the Orchestrator to send the Builder
 *   back to its work **in the same round**, and the round may pay for that
 *   rework a limited number of times. The third rework request pauses the
 *   run with a reason of its own.
 * - The first answer of the Orchestrator does not fit the contract: the
 *   host asks for the answer again on the very same contract, and the run
 *   goes on. The run does not die on the shape of a first answer.
 */
describe("the rework of a round and the correction of a first answer", () => {
  /**
   * The delivery of the Builder of a round.
   */
  function builderDeliveryTurn(summary: string): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          dispatch_id: context.dispatchId ?? "",
          role: "builder",
          outcome: "delivered",
          summary,
          artifacts: [],
          findings: [],
        },
      }),
    };
  }

  /**
   * The review of the Guardian of a round.
   */
  function guardianReviewTurn(
    outcome: "approved" | "defect_found" | "needs_rework",
    summary: string,
  ): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          dispatch_id: context.dispatchId ?? "",
          role: "guardian",
          outcome,
          summary,
          artifacts: [],
          findings: [],
        },
      }),
    };
  }

  /**
   * The run whose Guardian finds a defect in every round.
   *
   * The round pays for two reworks and refuses the third one. The fault
   * is the one of the synthetic script: no real code of MAEF contains a
   * deliberate defect.
   */
  const threeReworkScript: FakeScript = {
    name: "one_rework",
    faultInjection: true,
    description:
      "the Guardian finds a defect in every round; the third rework of the round is refused",
    turns: {
      orchestrator: [
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the task contract lets the Builder start",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Builder delivered; the Guardian reviews",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a defect; the Builder repairs it",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the repair against the task contract.",
          "the Builder repaired the defect; the Guardian reviews again",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a second defect; the Builder repairs it",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the repair against the task contract.",
          "the Builder repaired the defect; the Guardian reviews again",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a third defect; the Builder repairs it",
        ),
      ],
      builder: [
        builderDeliveryTurn("The change is implemented inside the allowed paths."),
        builderDeliveryTurn("The defect the Guardian reported is repaired."),
        builderDeliveryTurn("The second defect the Guardian reported is repaired."),
      ],
      guardian: [
        guardianReviewTurn(
          "defect_found",
          "Fault injection of the synthetic script: the review found one simulated defect.",
        ),
        guardianReviewTurn(
          "defect_found",
          "Fault injection of the synthetic script: the review found a second simulated defect.",
        ),
        guardianReviewTurn(
          "defect_found",
          "Fault injection of the synthetic script: the review found a third simulated defect.",
        ),
      ],
    },
  };

  /**
   * The run whose Orchestrator asks the Builder for another delivery
   * after the Guardian approved the first one.
   */
  const builderAfterApprovalScript: FakeScript = {
    name: "one_rework",
    faultInjection: false,
    description:
      "the Orchestrator asks the Builder for another delivery after the Guardian approved the first one",
    turns: {
      orchestrator: [
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the task contract lets the Builder start",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Builder delivered; the Guardian reviews",
        ),
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the Guardian approved the delivery; the Builder starts again",
        ),
      ],
      builder: [builderDeliveryTurn("The change is implemented inside the allowed paths.")],
      guardian: [
        guardianReviewTurn(
          "approved",
          "The delivery matches the task contract; no defect was found.",
        ),
      ],
    },
  };

  /**
   * The first answer of the Orchestrator that does not fit the contract.
   *
   * The answer carries a field that the contract of the intent does not
   * have: the host does not read such an answer, and it asks for the
   * answer again.
   */
  function offContractTurn(): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          task_ref: context.taskRef,
          decision: "dispatch",
          target_role: "builder",
          instruction: "Implement the agreed change inside the allowed paths.",
          files: [],
          commands: [],
          network: [],
          prior_reports: [],
          reason: "the task contract lets the Builder start",
          // A field that no contract has: the answer does not fit the
          // contract of the Orchestrator.
          human_approval: { approved_by: "human", scope: "the whole task" },
        },
      }),
    };
  }

  /**
   * The run whose first answer does not fit the contract and whose second
   * one does.
   */
  const offContractFirstAnswerScript: FakeScript = {
    name: "repairable",
    faultInjection: false,
    description:
      "the first answer of the Orchestrator does not fit the contract; the second one does",
    turns: {
      orchestrator: [
        offContractTurn(),
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the task contract lets the Builder start",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Builder delivered; the Guardian reviews",
        ),
        summarizeTurnOf("the Guardian approved the delivery; the run is done"),
      ],
      builder: [builderDeliveryTurn("The change is implemented inside the allowed paths.")],
      guardian: [
        guardianReviewTurn(
          "approved",
          "The delivery matches the task contract; no defect was found.",
        ),
      ],
    },
  };

  /**
   * The run whose Orchestrator never answers with an intent.
   */
  const offContractAlwaysScript: FakeScript = {
    name: "repairable",
    faultInjection: false,
    description:
      "every answer of the Orchestrator does not fit the contract; the run pauses when the chances are gone",
    turns: {
      orchestrator: [offContractTurn(), offContractTurn(), offContractTurn()],
      builder: [],
      guardian: [],
    },
  };

  it("sends the Builder back to its work in the round itself and closes the run", async () => {
    const { service, input, port, close } = harness(oneReworkScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The round closed itself: the defect was repaired in the same
      // round, the repair was approved and the run summarized it.
      expect(status.run.state).toBe("completed");
      expect(status.dispatches.length).toBeGreaterThanOrEqual(9);

      // The ledger says that the run paid for a rework.
      const reworks = status.events.filter((event) => event.kind === "rework.dispatched");
      expect(reworks.length).toBeGreaterThanOrEqual(1);
      expect(String(reworks[0]?.detail["target_role"])).toBe("builder");

      // The rework is a dispatch to the Builder and not a new kind of
      // message: the envelope of the host is still an assignment.
      const envelopes = envelopesOf(port);
      const builderAssignments = envelopes.filter(
        (envelope) => envelope.kind === "assignment" && envelope.target_role === "builder",
      );
      expect(builderAssignments).toHaveLength(2);
      const rework = builderAssignments[1]!;
      expect(rework.kind).toBe("assignment");
      if (rework.kind !== "assignment") throw new Error("the rework is not an assignment");
      expect(rework.instruction.length).toBeGreaterThan(0);

      // The rework names the review that asked for it, and the reports of
      // the rework are the reports the control message asked for.
      const defect = status.reports.find((report) => report.body["outcome"] === "defect_found");
      expect(defect).toBeDefined();
      expect(rework.prior_reports).toContain(defect!.reportId);
      const index = envelopes.indexOf(rework);
      const before = envelopes[index - 1]!;
      expect(before.kind).toBe("control");
      if (before.kind !== "control") throw new Error("the rework was not decided on a control message");
      expect([...rework.prior_reports]).toEqual([...before.required_reports]);

      // The message of the rework is a legal message of the contract of
      // the envelopes of the repository root: no field was added to it.
      const registry = new SchemaRegistry(resolveSchemaDir());
      const schema = registry.load("work-loop-envelope");
      expect(validateAgainstSchema(rework, schema, { registry, root: schema })).toEqual([]);
    } finally {
      close();
    }
  });

  it("pauses with rework_exhausted when the round asks for a third rework", async () => {
    const { service, input, port, close } = harness(threeReworkScript, {}, 16);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The run waits for a human, and it says why: the round may not pay
      // for one more rework.
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("rework_exhausted");

      // The ledger says that the round paid for two reworks and that the
      // third one was refused.
      const reworks = status.events.filter((event) => event.kind === "rework.dispatched");
      expect(reworks).toHaveLength(2);
      const exhausted = status.events.filter((event) => event.kind === "rework.exhausted");
      expect(exhausted).toHaveLength(1);
      expect(Number(exhausted[0]?.detail["rounds_used"])).toBe(2);
      expect(Number(exhausted[0]?.detail["max_rounds"])).toBe(2);

      // The Builder was sent three times: the first delivery and the two
      // reworks that the round paid for. The third rework was never sent.
      const builderDispatches = status.dispatches.filter(
        (dispatch) => dispatch.targetRole === "builder",
      );
      expect(builderDispatches).toHaveLength(3);
      expect(port.sendCount).toBe(status.dispatches.length);
    } finally {
      close();
    }
  });

  it("refuses the Builder when the newest review approved the delivery", async () => {
    const { service, input, close } = harness(builderAfterApprovalScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The decision is refused as a whole: the run waits for a human.
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("stage_violation");

      // The Builder was sent once: the first delivery. The second one was
      // never sent, because the newest review approved the delivery.
      const builderDispatches = status.dispatches.filter(
        (dispatch) => dispatch.targetRole === "builder",
      );
      expect(builderDispatches).toHaveLength(1);
      expect(status.events.filter((event) => event.kind === "rework.dispatched")).toHaveLength(0);
    } finally {
      close();
    }
  });

  it("asks for a first answer that does not fit the contract, on the same contract", async () => {
    const { service, input, port, close } = harness(offContractFirstAnswerScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The run did not die on the shape of the first answer: it went on
      // and it closed itself.
      expect(status.run.state).toBe("completed");
      expect(status.pauses).toHaveLength(0);

      // The host asked once for the answer again.
      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs).toHaveLength(1);

      // Two contracts went to the Orchestrator: the first one and the same
      // contract with a note that says what the host refused.
      const contracts = envelopesOf(port).filter((envelope) => envelope.kind === "contract");
      expect(contracts).toHaveLength(2);
      const first = contracts[0]!;
      const corrected = contracts[1]!;
      expect(corrected.kind).toBe("contract");
      if (first.kind !== "contract" || corrected.kind !== "contract") {
        throw new Error("the messages of the run are not contracts");
      }
      // The note that asks for the answer again is on the second one and on
      // no other: the first contract carries the reading of the stage, and
      // the correction carries that reading and the refusal of the host.
      const refusals = contracts
        .map((envelope) => noteOf(envelope))
        .filter((note): note is string => typeof note === "string")
        .filter((note) => note.includes("请只重新给出你的回答"));
      expect(refusals).toHaveLength(1);
      expect(refusals[0]).toContain("宿主");
      // The correction carries its own id of a dispatch, and the kind of
      // the message did not change.
      expect(typeof (corrected as { dispatch_id?: unknown }).dispatch_id).toBe("string");
      expect(corrected.task_input).toBe(first.task_input);

      // The correction is a legal message of the contract of the envelopes
      // of the repository root: the contract of the envelopes was not
      // changed.
      const registry = new SchemaRegistry(resolveSchemaDir());
      const schema = registry.load("work-loop-envelope");
      expect(validateAgainstSchema(corrected, schema, { registry, root: schema })).toEqual([]);
    } finally {
      close();
    }
  });

  it("pauses when the chances of the correction of a first answer are gone", async () => {
    const { service, input, port, close } = harness(offContractAlwaysScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The run waits for a human: no answer fits the contract.
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("invalid_intent");

      // The host asked once for the answer again and not a second time:
      // the shape of an answer has an allowance of one repair, and a
      // second answer of the same shape pauses the round.
      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs).toHaveLength(1);

      // Two contracts went to the Orchestrator: the first one and the
      // one correction.
      const contracts = envelopesOf(port).filter((envelope) => envelope.kind === "contract");
      expect(contracts).toHaveLength(2);
      // One of them asks for the answer again; the first one carries the
      // reading of the stage.
      const refusals = contracts
        .map((envelope) => noteOf(envelope))
        .filter((note): note is string => typeof note === "string")
        .filter((note) => note.includes("请只重新给出你的回答"));
      expect(refusals).toHaveLength(1);
    } finally {
      close();
    }
  });
});

/**
 * The count of the reworks of a round comes out of the ledger.
 *
 * A round may pay for two reworks. The number of the reworks that it
 * already paid for is a fact of the file of the run and not a fact of the
 * memory of the host: a host that dies between the answer of the
 * Orchestrator and the decision about that answer has to count the same
 * rounds again when it comes back, and it may not buy a third rework with
 * the count of a process that knows nothing.
 *
 * The fixture of this block is its own: a project of its own, a run of its
 * own, a team of its own and a script of its own. Nothing of the blocks
 * above is touched, and no assertion of them is changed.
 */
describe("the count of the reworks of a round comes out of the ledger", () => {
  /** The team of the run of this block. */
  const AC50_ROLES: readonly RoleBinding[] = [
    { role: "orchestrator", sessionId: "ac50-session-orchestrator", synthetic: true },
    { role: "builder", sessionId: "ac50-session-builder", synthetic: true },
    { role: "guardian", sessionId: "ac50-session-guardian", synthetic: true },
  ];

  /** The delivery of the Builder of a round. */
  function ac50BuilderTurn(summary: string): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          dispatch_id: context.dispatchId ?? "",
          role: "builder",
          outcome: "delivered",
          summary,
          artifacts: [],
          findings: [],
        },
      }),
    };
  }

  /** The review of the Guardian that finds a defect. */
  function ac50GuardianTurn(summary: string): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          dispatch_id: context.dispatchId ?? "",
          role: "guardian",
          outcome: "defect_found",
          summary,
          artifacts: [],
          findings: [],
        },
      }),
    };
  }

  /**
   * The run whose Guardian finds a defect in every round.
   *
   * The last turn of the Orchestrator asks for a third rework. The fault
   * is the one of the synthetic script: no real code of MAEF contains a
   * deliberate defect.
   */
  const ac50Script: FakeScript = {
    name: "one_rework",
    faultInjection: true,
    description:
      "the Guardian finds a defect in every round; the answer that asks for a third rework waits for a second host",
    turns: {
      orchestrator: [
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the task contract lets the Builder start",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Builder delivered; the Guardian reviews",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a defect; the Builder repairs it",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the repair against the task contract.",
          "the Builder repaired the defect; the Guardian reviews again",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a second defect; the Builder repairs it",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the repair against the task contract.",
          "the Builder repaired the defect; the Guardian reviews again",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a third defect; the Builder repairs it",
        ),
      ],
      builder: [
        ac50BuilderTurn("The change is implemented inside the allowed paths."),
        ac50BuilderTurn("The defect the Guardian reported is repaired."),
        ac50BuilderTurn("The second defect the Guardian reported is repaired."),
      ],
      guardian: [
        ac50GuardianTurn(
          "Fault injection of the synthetic script: the review found one simulated defect.",
        ),
        ac50GuardianTurn(
          "Fault injection of the synthetic script: the review found a second simulated defect.",
        ),
        ac50GuardianTurn(
          "Fault injection of the synthetic script: the review found a third simulated defect.",
        ),
      ],
    },
  };

  /**
   * The answer that the Orchestrator gave and that no host read yet.
   *
   * The answer is in the session of the Orchestrator: the host that sent
   * the message wrote it there and died before it decided about it.
   */
  function pendingIntentOf(port: FakeWorkLoopPort): Record<string, unknown> | null {
    const messages = port.messagesOf("ac50-session-orchestrator");
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]!;
      if (message.kind !== "assistant") continue;
      try {
        return JSON.parse(message.text) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }

  it("refuses the third rework of a round with a host that knows nothing of the first one", async () => {
    const runDir = mkdtempSync(join(tmpdir(), "maef-ac50-run-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-ac50-project-"));
    writeFixtureProject(projectDir, { taskRef: "task_ac50_workflow" });
    // The port is shared by the two hosts: the sessions of a run outlive
    // the host that talks to them.
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(AC50_ROLES),
      script: ac50Script,
    });
    const input: WorkLoopStartInput = {
      taskRef: "task_ac50_workflow",
      projectRef: "project_ac50_workflow",
      projectDir,
      coreStoreId: "store_ac50_workflow",
      coreEpoch: "epoch_core_ac50_workflow",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: AC50_ROLES,
      policy: { ...POLICY, budget: 20 },
    };
    const first = WorkLoopService.open({
      runDir,
      port,
      epoch: "epoch_ac50_first",
      ownerId: "owner_ac50_first",
    });
    let firstClosed = false;
    try {
      const started = first.start(input);
      const runId = started.run.runId;

      // The first host drives the run until it stands in the window
      // between the answer of the Orchestrator and the decision about
      // that answer: the answer that asks for a third rework is in the
      // session and the dispatch of the Orchestrator is still `sent`.
      let reached = false;
      let pendingDispatchId = "";
      let before = await first.advance(runId, { maxSteps: 1 });
      for (let step = 0; step < 64 && !reached; step += 1) {
        const last = before.dispatches[before.dispatches.length - 1] ?? null;
        const pending = pendingIntentOf(port);
        const cited =
          pending !== null && Array.isArray(pending["prior_reports"])
            ? (pending["prior_reports"] as string[])
            : [];
        const newestReview = before.reports.filter((report) => report.role === "guardian").pop();
        reached =
          last !== null &&
          last.targetRole === "orchestrator" &&
          last.status === "sent" &&
          pending !== null &&
          pending["target_role"] === "builder" &&
          cited.includes(newestReview?.reportId ?? "") &&
          before.events.filter((event) => event.kind === "rework.dispatched").length === 2;
        if (reached && last !== null) {
          pendingDispatchId = last.dispatchId;
          break;
        }
        before = await first.advance(runId, { maxSteps: 1 });
      }

      // The window is the one of the test: the run is still active, the
      // round paid for two reworks and the third one waits.
      expect(reached).toBe(true);
      expect(before.run.state).toBe("active");
      expect(before.dispatches.filter((dispatch) => dispatch.targetRole === "builder")).toHaveLength(3);
      expect(before.events.filter((event) => event.kind === "rework.dispatched")).toHaveLength(2);
      expect(pendingIntentOf(port)?.["target_role"]).toBe("builder");
      const sendsBefore = port.sendCount;

      // The first host dies: it closes the file and it keeps nothing of
      // the run in its memory.
      first.close();
      firstClosed = true;

      // The second host opens the same file with another epoch. It knows
      // nothing of the run but what the file holds.
      const second = WorkLoopService.open({
        runDir,
        port,
        epoch: "epoch_ac50_second",
        ownerId: "owner_ac50_second",
      });
      try {
        expect(second).not.toBe(first);
        expect(second.database.file).toBe(first.database.file);
        expect(second.database.epoch).not.toBe(first.database.epoch);

        const after = await second.advance(runId);

        // The run waits for a human, and it says why: the round may not
        // pay for one more rework.
        expect(after.run.state).toBe("paused");
        const pause = after.pauses[after.pauses.length - 1];
        expect(pause?.reason).toBe("rework_exhausted");
        // The refusal is about the answer that waited for this host.
        expect(pause?.dispatchId).toBe(pendingDispatchId);

        // The ledger says that the round paid for two reworks and that
        // the third one was refused.
        const exhausted = after.events.filter((event) => event.kind === "rework.exhausted");
        expect(exhausted).toHaveLength(1);
        expect(Number(exhausted[0]?.detail["rounds_used"])).toBe(2);
        expect(Number(exhausted[0]?.detail["max_rounds"])).toBe(2);

        // The number of the rounds comes out of the file: the dispatches
        // to the Builder that carry a review that asked for a rework are
        // two, and they are two for the host that restarted too.
        const reworkReviews = new Set(
          after.reports
            .filter(
              (report) =>
                report.role === "guardian" &&
                (report.body["outcome"] === "defect_found" ||
                  report.body["outcome"] === "needs_rework"),
            )
            .map((report) => report.reportId),
        );
        const ledgerRounds = after.dispatches
          .filter(
            (dispatch) => dispatch.targetRole === "builder" && dispatch.source === "orchestrator",
          )
          .filter((dispatch) => {
            const body = second.database.getDispatchBody(dispatch.dispatchId);
            const envelope = body === null ? null : decodeEnvelope(body);
            if (!envelope || envelope.kind !== "assignment") return false;
            return envelope.prior_reports.some((reportId) => reworkReviews.has(reportId));
          });
        expect(ledgerRounds).toHaveLength(2);
        expect(Number(exhausted[0]?.detail["rounds_used"])).toBe(ledgerRounds.length);

        // The Builder was sent three times and not a fourth time: the
        // third rework was refused before it left the host.
        expect(after.dispatches.filter((dispatch) => dispatch.targetRole === "builder")).toHaveLength(3);
        expect(after.events.filter((event) => event.kind === "rework.dispatched")).toHaveLength(2);
        // The second host sent nothing at all: it refused the answer
        // before it wrote a message.
        expect(port.sendCount).toBe(sendsBefore);
      } finally {
        second.close();
      }
    } finally {
      if (!firstClosed) first.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});

/**
 * The rebuild of a dispatch writes the rework in the ledger.
 *
 * A host may die between the end of a dispatch and the writing of the next
 * one: the ledger keeps the decision of the Orchestrator and the end of
 * its dispatch, and the dispatch of the rework is not on the disk yet. The
 * host that comes back rebuilds that dispatch from the stored decision,
 * and the ledger has to say that the round dispatched a rework: the review
 * that asked for it, the role that got it, and the number of the rounds
 * that the round already paid for.
 *
 * The fixture of this block is its own: a project of its own, a run of its
 * own, a team of its own and a script of its own. Nothing of the blocks
 * above is touched, and no assertion of them is changed.
 */
describe("the rebuild of a dispatch writes the rework in the ledger", () => {
  /** The team of the run of this block. */
  const AC502_ROLES: readonly RoleBinding[] = [
    { role: "orchestrator", sessionId: "ac502-session-orchestrator", synthetic: true },
    { role: "builder", sessionId: "ac502-session-builder", synthetic: true },
    { role: "guardian", sessionId: "ac502-session-guardian", synthetic: true },
  ];

  /** The delivery of the Builder of a round. */
  function ac502BuilderTurn(summary: string): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          dispatch_id: context.dispatchId ?? "",
          role: "builder",
          outcome: "delivered",
          summary,
          artifacts: [],
          findings: [],
        },
      }),
    };
  }

  /** The review of the Guardian that finds a defect. */
  function ac502GuardianTurn(summary: string): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          dispatch_id: context.dispatchId ?? "",
          role: "guardian",
          outcome: "defect_found",
          summary,
          artifacts: [],
          findings: [],
        },
      }),
    };
  }

  /**
   * The run whose Guardian finds a defect and whose Orchestrator asks for
   * the rework.
   *
   * The fault is the one of the synthetic script: no real code of MAEF
   * contains a deliberate defect.
   */
  const ac502Script: FakeScript = {
    name: "one_rework",
    faultInjection: true,
    description:
      "the Guardian finds a defect; the decision of the Orchestrator waits for a second host",
    turns: {
      orchestrator: [
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the task contract lets the Builder start",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Builder delivered; the Guardian reviews",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a defect; the Builder repairs it",
        ),
      ],
      builder: [
        ac502BuilderTurn("The change is implemented inside the allowed paths."),
        ac502BuilderTurn("The defect the Guardian reported is repaired."),
      ],
      guardian: [
        ac502GuardianTurn(
          "Fault injection of the synthetic script: the review found one simulated defect.",
        ),
      ],
    },
  };

  /**
   * The decision of the Orchestrator that no host read yet.
   *
   * The decision is in the session of the Orchestrator: the host that sent
   * the message wrote it there and died before it acted on it.
   */
  function ac502PendingIntentOf(port: FakeWorkLoopPort): Record<string, unknown> | null {
    const messages = port.messagesOf("ac502-session-orchestrator");
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]!;
      if (message.kind !== "assistant") continue;
      try {
        return JSON.parse(message.text) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }

  it("writes the rework of a rebuilt dispatch in the ledger", async () => {
    const runDir = mkdtempSync(join(tmpdir(), "maef-ac502-run-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-ac502-project-"));
    writeFixtureProject(projectDir, { taskRef: "task_ac502_workflow" });
    // The port is shared by the two hosts: the sessions of a run outlive
    // the host that talks to them.
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(AC502_ROLES),
      script: ac502Script,
    });
    const input: WorkLoopStartInput = {
      taskRef: "task_ac502_workflow",
      projectRef: "project_ac502_workflow",
      projectDir,
      coreStoreId: "store_ac502_workflow",
      coreEpoch: "epoch_core_ac502_workflow",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: AC502_ROLES,
      policy: { ...POLICY, budget: 20 },
    };
    const first = WorkLoopService.open({
      runDir,
      port,
      epoch: "epoch_ac502_first",
      ownerId: "owner_ac502_first",
    });
    let firstClosed = false;
    try {
      const started = first.start(input);
      const runId = started.run.runId;

      // The first host drives the run until it stands in the window
      // between the answer of the Orchestrator and the decision about that
      // answer: the answer that asks for the rework is in the session and
      // the dispatch of the Orchestrator is still `sent`.
      let reached = false;
      let pendingDispatchId = "";
      let guardianReportId = "";
      let before = await first.advance(runId, { maxSteps: 1 });
      for (let step = 0; step < 64 && !reached; step += 1) {
        const last = before.dispatches[before.dispatches.length - 1] ?? null;
        const pending = ac502PendingIntentOf(port);
        const cited =
          pending !== null && Array.isArray(pending["prior_reports"])
            ? (pending["prior_reports"] as string[])
            : [];
        const defect = before.reports
          .filter((report) => report.role === "guardian" && report.body["outcome"] === "defect_found")
          .pop();
        reached =
          last !== null &&
          last.targetRole === "orchestrator" &&
          last.status === "sent" &&
          pending !== null &&
          pending["target_role"] === "builder" &&
          defect !== undefined &&
          cited.includes(defect.reportId) &&
          before.events.filter((event) => event.kind === "rework.dispatched").length === 0;
        if (reached && last !== null && defect !== undefined) {
          pendingDispatchId = last.dispatchId;
          guardianReportId = defect.reportId;
          break;
        }
        before = await first.advance(runId, { maxSteps: 1 });
      }

      // The window is the one of the test: the run is still active, the
      // Builder was sent once, and nothing of the rework is in the ledger.
      expect(reached).toBe(true);
      expect(before.run.state).toBe("active");
      expect(before.dispatches.filter((dispatch) => dispatch.targetRole === "builder")).toHaveLength(1);
      expect(before.events.filter((event) => event.kind === "rework.dispatched")).toHaveLength(0);
      const pending = ac502PendingIntentOf(port);
      expect(pending?.["target_role"]).toBe("builder");
      expect(pending?.["prior_reports"]).toContain(guardianReportId);

      // The host dies in that window. The ledger keeps the decision of the
      // Orchestrator and the end of its dispatch; the dispatch of the
      // rework was never written. This is the state that the rebuild of a
      // host reads: the decision is on the disk, the dispatch is not.
      const intentId = "int_ac502_rebuild";
      first.database.insertIntent(intentId, runId, pendingDispatchId, pending as Record<string, unknown>);
      first.database.appendEvent(runId, "intent.accepted", {
        dispatch_id: pendingDispatchId,
        intent_id: intentId,
        decision: "dispatch",
        target_role: "builder",
      });
      first.database.updateDispatch(pendingDispatchId, {
        status: "completed",
        intentRef: intentId,
      });
      expect(
        first.database.listIntents(runId).some((entry) => entry.dispatchId === pendingDispatchId),
      ).toBe(true);

      // The first host is gone: it keeps nothing of the run in its memory.
      first.close();
      firstClosed = true;
      const sendsBefore = port.sendCount;

      // The second host opens the same file with another epoch. It knows
      // nothing of the run but what the file holds.
      const second = WorkLoopService.open({
        runDir,
        port,
        epoch: "epoch_ac502_second",
        ownerId: "owner_ac502_second",
      });
      try {
        expect(second).not.toBe(first);
        expect(second.database.file).toBe(first.database.file);
        expect(second.database.epoch).not.toBe(first.database.epoch);

        // One step: the host rebuilds the dispatch of the rework out of
        // the stored decision.
        const after = await second.advance(runId, { maxSteps: 1 });

        // The run goes on: the rebuild is not a pause.
        expect(after.run.state).toBe("active");
        expect(after.pauses).toHaveLength(0);

        // The ledger says that the round dispatched a rework, and it says
        // which review asked for it.
        const reworks = after.events.filter((event) => event.kind === "rework.dispatched");
        expect(reworks).toHaveLength(1);
        expect(reworks[0]?.detail["target_role"]).toBe("builder");
        expect(reworks[0]?.detail["review_report_id"]).toBe(guardianReportId);
        expect(reworks[0]?.detail["review_outcome"]).toBe("defect_found");

        // The event was written by the host that came back: it stands
        // after the acceptance of the decision in the ledger.
        const accepted = after.events.find((event) => event.kind === "intent.accepted");
        expect(Number(reworks[0]?.seq)).toBeGreaterThan(Number(accepted?.seq));

        // The dispatch of the rework was written by the rebuild: it is on
        // the disk and it never left the host.
        const builderDispatches = after.dispatches.filter(
          (dispatch) => dispatch.targetRole === "builder",
        );
        expect(builderDispatches).toHaveLength(2);
        expect(builderDispatches[1]?.status).toBe("prepared");
        expect(builderDispatches[1]?.source).toBe("orchestrator");
        expect(reworks[0]?.detail["dispatch_id"]).toBe(builderDispatches[1]?.dispatchId);
        const body = second.database.getDispatchBody(builderDispatches[1]!.dispatchId);
        const envelope = body === null ? null : decodeEnvelope(body);
        expect(envelope?.kind).toBe("assignment");
        const assignment =
          envelope !== null && envelope.kind === "assignment" ? envelope : null;
        expect(assignment?.target_role).toBe("builder");
        expect(assignment?.prior_reports).toContain(guardianReportId);

        // The number of the rounds comes out of the ledger: the dispatch
        // to the Builder that carries the review which asked for a rework.
        const reworkReviews = new Set(
          after.reports
            .filter(
              (report) =>
                report.role === "guardian" &&
                (report.body["outcome"] === "defect_found" ||
                  report.body["outcome"] === "needs_rework"),
            )
            .map((report) => report.reportId),
        );
        const ledgerRounds = after.dispatches
          .filter(
            (dispatch) => dispatch.targetRole === "builder" && dispatch.source === "orchestrator",
          )
          .filter((dispatch) => {
            const dispatchBody = second.database.getDispatchBody(dispatch.dispatchId);
            const dispatchEnvelope = dispatchBody === null ? null : decodeEnvelope(dispatchBody);
            if (!dispatchEnvelope || dispatchEnvelope.kind !== "assignment") return false;
            return dispatchEnvelope.prior_reports.some((reportId) => reworkReviews.has(reportId));
          });
        expect(ledgerRounds).toHaveLength(1);
        expect(Number(reworks[0]?.detail["rounds_used"])).toBe(1);
        expect(Number(reworks[0]?.detail["rounds_used"])).toBe(ledgerRounds.length);

        // The second host sent nothing: the decision was in the ledger,
        // and the Orchestrator was not asked again.
        expect(port.sendCount).toBe(sendsBefore);
      } finally {
        second.close();
      }
    } finally {
      if (!firstClosed) first.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});

/**
 * The reading of the stage and the next step of a pause.
 *
 * These are the two rules that the round `meetus-004-r5` showed:
 *
 * - A pause that only names the rule leaves the reader with a rule and
 *   nothing to do. The pause says what the next dispatch has to be.
 * - The Orchestrator does not know the rule of the stage, and a decision
 *   that breaks it costs the owner a whole attempt. The host therefore
 *   reads the stage itself and tells the Orchestrator, before it decides,
 *   which rule holds, which role may be dispatched now and which ids a
 *   decision may name.
 *
 * The fixture of this block is its own: a project of its own, a run of its
 * own, a team of its own and scripts of its own. Nothing of the blocks
 * above is touched, and no assertion of them is changed.
 */
describe("the stage of a run is read by the host and told to the Orchestrator", () => {
  /**
   * The delivery of the Builder of a round.
   */
  function stageBuilderTurn(summary: string): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          dispatch_id: context.dispatchId ?? "",
          role: "builder",
          outcome: "delivered",
          summary,
          artifacts: [],
          findings: [],
        },
      }),
    };
  }

  /**
   * The review of the Guardian of a round.
   */
  function stageGuardianTurn(
    outcome: "approved" | "defect_found" | "needs_rework",
    summary: string,
  ): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          dispatch_id: context.dispatchId ?? "",
          role: "guardian",
          outcome,
          summary,
          artifacts: [],
          findings: [],
        },
      }),
    };
  }

  /**
   * The run whose Orchestrator sends the Guardian before the Builder
   * delivered anything: the decision breaks the rule of the stage.
   */
  const guardianBeforeBuilderScript: FakeScript = {
    name: "one_rework",
    faultInjection: false,
    description:
      "the Orchestrator sends the Guardian before the Builder delivered anything",
    turns: {
      orchestrator: [
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Guardian reviews what is there",
        ),
      ],
      builder: [],
      guardian: [],
    },
  };

  /**
   * The run whose Orchestrator asks for the Builder again after the
   * Guardian approved the first delivery.
   */
  const builderAfterApprovalScript: FakeScript = {
    name: "one_rework",
    faultInjection: false,
    description:
      "the Orchestrator asks for the Builder for another delivery after the Guardian approved the first one",
    turns: {
      orchestrator: [
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the task contract lets the Builder start",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Builder delivered; the Guardian reviews",
        ),
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the Guardian approved the delivery; the Builder starts again",
        ),
      ],
      builder: [stageBuilderTurn("The change is implemented inside the allowed paths.")],
      guardian: [
        stageGuardianTurn(
          "approved",
          "The delivery matches the task contract; no defect was found.",
        ),
      ],
    },
  };

  /**
   * The run whose Guardian finds a defect in every round.
   */
  const threeReworkScript: FakeScript = {
    name: "one_rework",
    faultInjection: true,
    description:
      "the Guardian finds a defect in every round; the third rework of the round is refused",
    turns: {
      orchestrator: [
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the task contract lets the Builder start",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Builder delivered; the Guardian reviews",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a defect; the Builder repairs it",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the repair against the task contract.",
          "the Builder repaired the defect; the Guardian reviews again",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a second defect; the Builder repairs it",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the repair against the task contract.",
          "the Builder repaired the defect; the Guardian reviews again",
        ),
        dispatchTurnOf(
          "builder",
          "Repair the defect the Guardian reported.",
          "the Guardian found a third defect; the Builder repairs it",
        ),
      ],
      builder: [
        stageBuilderTurn("The change is implemented inside the allowed paths."),
        stageBuilderTurn("The defect the Guardian reported is repaired."),
        stageBuilderTurn("The second defect the Guardian reported is repaired."),
      ],
      guardian: [
        stageGuardianTurn(
          "defect_found",
          "Fault injection of the synthetic script: the review found one simulated defect.",
        ),
        stageGuardianTurn(
          "defect_found",
          "Fault injection of the synthetic script: the review found a second simulated defect.",
        ),
        stageGuardianTurn(
          "defect_found",
          "Fault injection of the synthetic script: the review found a third simulated defect.",
        ),
      ],
    },
  };

  /**
   * The first answer of the Orchestrator that does not fit the contract.
   */
  function stageOffContractTurn(): FakeTurn {
    return {
      respond: (context) => ({
        body: {
          schema_version: "0.1.0",
          run_id: context.runId,
          task_ref: context.taskRef,
          decision: "dispatch",
          target_role: "builder",
          instruction: "Implement the agreed change inside the allowed paths.",
          files: [],
          commands: [],
          network: [],
          prior_reports: [],
          reason: "the task contract lets the Builder start",
          human_approval: { approved_by: "human", scope: "the whole task" },
        },
      }),
    };
  }

  /**
   * The run whose first answer does not fit the contract and whose second
   * one does.
   */
  const offContractFirstAnswerScript: FakeScript = {
    name: "repairable",
    faultInjection: false,
    description:
      "the first answer of the Orchestrator does not fit the contract; the second one does",
    turns: {
      orchestrator: [
        stageOffContractTurn(),
        dispatchTurnOf(
          "builder",
          "Implement the agreed change inside the allowed paths.",
          "the task contract lets the Builder start",
        ),
        dispatchTurnOf(
          "guardian",
          "Review the delivery against the task contract.",
          "the Builder delivered; the Guardian reviews",
        ),
        summarizeTurnOf("the Guardian approved the delivery; the run is done"),
      ],
      builder: [stageBuilderTurn("The change is implemented inside the allowed paths.")],
      guardian: [
        stageGuardianTurn(
          "approved",
          "The delivery matches the task contract; no defect was found.",
        ),
      ],
    },
  };

  it("tells the Orchestrator the rule of the stage before its first decision", async () => {
    const { service, input, port, close } = harness(guardianBeforeBuilderScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      // The first message of the run is the contract, and it carries the
      // reading of the stage in its note.
      const contracts = envelopesOf(port).filter((envelope) => envelope.kind === "contract");
      expect(contracts).toHaveLength(1);
      const contract = contracts[0]!;
      const note = noteOf(contract);
      expect(note).toBeDefined();

      // The reading names the rule, the role that may be dispatched now
      // and the ids that a decision may name.
      expect(note).toContain("阶段规则");
      expect(note).toContain("builder（施工角色）");
      // The ids of the facts of the project: the ones whose status is
      // `current`, and only those.
      expect(note).toContain("fixture-decision-core");
      expect(note).toContain("fixture-background-scope");
      expect(note).toContain("fixture-guide-safety");
      expect(note).not.toContain("fixture-decision-superseded");

      // The note of a message is bounded: the reading fits into it.
      expect(note!.length).toBeLessThanOrEqual(MAX_NOTE_LENGTH);
    } finally {
      close();
    }
  });

  it("tells the Orchestrator the stage again on every message it decides on", async () => {
    const { service, input, port, close } = harness(oneReworkScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      // Every control message that the Orchestrator receives carries the
      // reading of the stage in its task input: the message that asks for
      // the next decision is the message on which the role decides who
      // works next.
      const controls = envelopesOf(port).filter((envelope) => envelope.kind === "control");
      expect(controls.length).toBeGreaterThan(0);
      for (const control of controls) {
        if (control.kind !== "control") throw new Error("the message is not a control");
        expect(control.task_input).toContain("阶段读数");
        expect(control.task_input).toContain("阶段规则");
      }
    } finally {
      close();
    }
  });

  it("tells the Orchestrator the stage on the message that asks for its answer again", async () => {
    const { service, input, port, close } = harness(offContractFirstAnswerScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      // The correction of the first answer is the message on which the
      // Orchestrator decides again: it carries the reading of the stage.
      const contracts = envelopesOf(port).filter((envelope) => envelope.kind === "contract");
      expect(contracts).toHaveLength(2);
      const corrected = contracts[1]!;
      const note = noteOf(corrected);
      expect(note).toBeDefined();
      expect(note).toContain("阶段规则");
      // The note of the repair is still there: the reading is added to it
      // and does not replace it.
      expect(note).toContain("请只重新给出你的回答");
      expect(note!.length).toBeLessThanOrEqual(MAX_NOTE_LENGTH);
    } finally {
      close();
    }
  });

  it("says what the next dispatch has to be when the stage rule is broken", async () => {
    const { service, input, close } = harness(guardianBeforeBuilderScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The run waits for a human, and it says why.
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("stage_violation");

      // The pause says what may happen next: the next dispatch goes to the
      // Builder, and the Guardian reviews what the Builder delivered.
      const steps = status.pauses[0]?.nextSteps ?? [];
      expect(steps.length).toBeGreaterThan(0);
      const joined = steps.join("\n");
      expect(joined).toContain("Builder");
      expect(joined).toContain("Guardian");
    } finally {
      close();
    }
  });

  it("says what the next step is when the Builder may not be sent to again", async () => {
    const { service, input, close } = harness(builderAfterApprovalScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("stage_violation");

      // The pause names the step that is left: the round closes itself and
      // the Builder is not sent to again.
      const joined = (status.pauses[0]?.nextSteps ?? []).join("\n");
      expect(joined).toContain("decision");
      expect(joined).toContain("Builder");
    } finally {
      close();
    }
  });

  it("says what the next step is when the round has no rework left", async () => {
    const { service, input, close } = harness(threeReworkScript, {}, 16);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.pauses[0]?.reason).toBe("rework_exhausted");

      // A human decides: the round is closed as it is, or a new round is
      // opened with a new budget.
      const joined = (status.pauses[0]?.nextSteps ?? []).join("\n");
      expect(joined).toContain("human");
      expect(joined).toContain("Builder");
    } finally {
      close();
    }
  });
});
