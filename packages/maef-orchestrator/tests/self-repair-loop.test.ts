import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import {
  directPassScript,
  type FakeScript,
  type FakeTurnContext,
} from "../src/fakes/scripts";
import { decodeEnvelope, MAX_NOTE_LENGTH, type HostEnvelope } from "../src/protocol";
import { WorkLoopService, redactedExcerpt } from "../src/service";
import { extractJsonCandidates, parseIntent } from "../src/contracts";
import { SchemaRegistry, resolveSchemaDir } from "../src/schema";
import { ANSWER_SHAPE_REQUIREMENT } from "../src/answer-shape";
import { AUTHORIZATION_FILES } from "../src/authorization-files";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The self-repairing loop of a round (the proposal of 2026-12-05).
 *
 * The eight cases below are the eight things the round has to prove, and
 * each of them is a behaviour of the host and not a claim about a model:
 *
 * - P1: the first message of a role carries the shape of its answer;
 * - P2: the projection of the scope says how a command request has to be
 *   written, and it names the base of every granted command;
 * - P3: a request for a file of the boundary is refused on the spot, and
 *   the projection names every file of the boundary;
 * - P4: the projection of the scope says how a read reference has to be
 *   written;
 * - S1: the repair of a **meaning** carries the scope the role may copy;
 * - S2: a body that carries more than one object is read as the first one
 *   that satisfies the contract of the role;
 * - S3: the shape of an answer has an allowance of its own, and the repair
 *   of a shape carries no scope;
 * - S4: the answer that was refused stays in the ledger, cut and masked.
 */

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

/** The policy of the run, with the face of every role. */
const POLICY = {
  files: ["packages/maef-orchestrator/src", "templates/rounds/standing-grants.json"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
  // The projection of the scope is delivered only when the run knows the
  // face of every role.
  roleWrites: {
    orchestrator: [] as string[],
    builder: ["packages/maef-orchestrator/src", "templates/rounds/standing-grants.json"],
    guardian: ["packages/maef-orchestrator/src"],
  },
  roleCommands: {
    orchestrator: [] as string[],
    builder: ["pnpm run test"],
    guardian: ["pnpm run test"],
  },
  read: {
    orchestrator: ["packages/maef-orchestrator/src"] as string[],
    builder: ["packages/maef-orchestrator/src"] as string[],
    guardian: ["packages/maef-orchestrator/src"] as string[],
  },
};

/** A harness of the synthetic stand-in, with the ledger of the run. */
function harness(script: FakeScript, policy: Partial<typeof POLICY> = {}) {
  const runDir = mkdtempSync(join(tmpdir(), "maef-self-repair-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-self-repair-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_self_repair" });
  const port = new FakeWorkLoopPort({
    roleBySession: roleMapOf(ROLES),
    script,
  });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_test",
    ownerId: "owner_test",
  });
  const input: WorkLoopStartInput = {
    taskRef: "task_self_repair",
    projectRef: "project_self_repair",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core_test",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: { ...POLICY, ...policy },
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

/** Every message the host sent, read back as an envelope. */
function envelopesOf(port: FakeWorkLoopPort): HostEnvelope[] {
  const envelopes: HostEnvelope[] = [];
  for (const send of port.sends) {
    const envelope = decodeEnvelope(send.text);
    if (envelope) envelopes.push(envelope);
  }
  return envelopes;
}

/** The note of the host on a message, when it has one. */
function noteOf(envelope: HostEnvelope): string | undefined {
  const note = (envelope as { readonly note?: unknown }).note;
  return typeof note === "string" ? note : undefined;
}

/** The projection of the scope of a message, when it carries one. */
function scopeOf(envelope: HostEnvelope): Record<string, unknown> | undefined {
  const scope = (envelope as { readonly dispatch_scope?: unknown }).dispatch_scope;
  return scope && typeof scope === "object"
    ? (scope as Record<string, unknown>)
    : undefined;
}

/** A script whose roles answer with the bodies the test wrote. */
function scriptOf(
  orchestratorTurns: readonly ((context: FakeTurnContext) => Record<string, unknown>)[],
  builderTurns: readonly ((context: FakeTurnContext) => Record<string, unknown>)[] = [],
): FakeScript {
  return {
    name: "direct_pass",
    faultInjection: false,
    description: "the orchestrator answers with what the test wrote",
    turns: {
      orchestrator: orchestratorTurns.map((respond) => ({ respond: (context) => ({ body: respond(context) }) })),
      builder: builderTurns.map((respond) => ({ respond: (context) => ({ body: respond(context) }) })),
      guardian: [],
    },
  };
}

/** A decision of the Orchestrator that dispatches the Builder. */
function dispatchBuilder(
  files: readonly string[],
  commands: readonly string[] = ["pnpm run test"],
): (context: FakeTurnContext) => Record<string, unknown> {
  return (context) => ({
    schema_version: "0.1.0",
    run_id: context.runId,
    task_ref: context.taskRef,
    decision: "dispatch",
    target_role: "builder",
    instruction: "Implement the agreed change inside the allowed paths.",
    files: [...files],
    commands: [...commands],
    network: [],
    prior_reports: [...context.priorReports],
    reason: "the task contract lets the Builder start",
  });
}

/** The report of a delivered Builder. */
function builderDelivered(context: FakeTurnContext): Record<string, unknown> {
  return {
    schema_version: "0.1.0",
    run_id: context.runId,
    dispatch_id: context.dispatchId ?? "",
    role: "builder",
    outcome: "delivered",
    summary: "The change is implemented inside the allowed paths.",
    artifacts: [],
    findings: [],
  };
}

describe("the first message of a role carries the shape of its answer (P1)", () => {
  it("tells the Orchestrator the shape of its answer in the first message of the run", async () => {
    const { service, input, port, close } = harness(directPassScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const contract = envelopesOf(port).find((envelope) => envelope.kind === "contract");
      const note = noteOf(contract as HostEnvelope) ?? "";
      // The sentence stands at the head and at the tail of the note, so
      // that a note that is cut in the middle keeps it.
      expect(note.startsWith(`【回答形状】${ANSWER_SHAPE_REQUIREMENT}`)).toBe(true);
      expect(note.endsWith(ANSWER_SHAPE_REQUIREMENT)).toBe(true);
      // The list of the fields of the answer travels with it: the role
      // does not have to guess them.
      expect(note).toContain("本次回答的字段（值照抄）");
      expect(note).toContain("允许的顶层字段只有");
      expect(note.length).toBeLessThanOrEqual(MAX_NOTE_LENGTH);
    } finally {
      close();
    }
  });

  it("tells a dispatched role the shape of its answer in its first message", async () => {
    const { service, input, port, close } = harness(directPassScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const assignment = envelopesOf(port).find((envelope) => envelope.kind === "assignment");
      const note = noteOf(assignment as HostEnvelope) ?? "";
      expect(note.startsWith(`【回答形状】${ANSWER_SHAPE_REQUIREMENT}`)).toBe(true);
      expect(note.endsWith(ANSWER_SHAPE_REQUIREMENT)).toBe(true);
      expect(note).toContain("本次回答的字段（值照抄）");
    } finally {
      close();
    }
  });
});

describe("the projection of the scope says how a request has to be written (P2, P4)", () => {
  it("names the form of a command request and the base of every granted command", async () => {
    // The grant of the round carries the marker of the arguments: it is a
    // pattern, and a request is not a pattern.
    const { service, input, port, close } = harness(
      scriptOf([
        dispatchBuilder(["packages/maef-orchestrator/src"], [
          "pnpm run test packages/maef-orchestrator",
        ]),
      ]),
      {
        commands: ["pnpm run test *"],
        roleCommands: {
          orchestrator: [],
          builder: ["pnpm run test *"],
          guardian: ["pnpm run test *"],
        },
      },
    );
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const contract = envelopesOf(port).find((envelope) => envelope.kind === "contract");
      const scope = scopeOf(contract as HostEnvelope);
      expect(scope).toBeDefined();
      // The rule of a request of a command: a whole command with its own
      // arguments, and never the wildcard of a grant.
      expect(scope?.["command_request_meaning"]).toBe("whole_command_with_its_own_arguments");
      expect(String(scope?.["command_request_rule"])).toContain("具体整串");
      // The base of every command of every role, so that the Orchestrator
      // writes a request and does not copy the pattern of the grant.
      const roles = scope?.["roles"] as Record<string, Record<string, unknown>>;
      expect(roles["builder"]?.["command_baselines"]).toEqual(["pnpm run test"]);
      expect(roles["guardian"]?.["command_baselines"]).toEqual(["pnpm run test"]);
      // The grant itself keeps its form: the projection does not rewrite
      // what the human granted.
      expect(roles["builder"]?.["commands"]).toEqual(["pnpm run test *"]);
    } finally {
      close();
    }
  });

  it("names the form of a read reference", async () => {
    const { service, input, port, close } = harness(directPassScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const contract = envelopesOf(port).find((envelope) => envelope.kind === "contract");
      const scope = scopeOf(contract as HostEnvelope);
      expect(scope?.["read_reference_meaning"]).toBe(
        "inside_the_read_list_of_the_role_that_is_dispatched",
      );
      expect(String(scope?.["read_reference_rule"])).toContain("read_files");
      expect(String(scope?.["read_reference_rule"])).toContain("被派角色");
    } finally {
      close();
    }
  });
});

describe("the files of the boundary are refused on the spot (P3)", () => {
  it("refuses a request that writes a file of the boundary and dispatches nothing", async () => {
    // The grant of the round covers the file of the boundary, so that the
    // only reason of the refusal is the boundary itself.
    const { service, input, port, close } = harness(
      scriptOf([dispatchBuilder(["templates/rounds/standing-grants.json"])]),
    );
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The refusal names the file and what it is.
      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs.length).toBeGreaterThan(0);
      const detail = String(repairs[0]?.detail["detail"] ?? "");
      expect(detail).toContain("授权文件");
      expect(detail).toContain("templates/rounds/standing-grants.json");
      // The class of the refusal is the meaning of the answer: the form of
      // the answer is in order.
      expect(repairs[0]?.detail["repair_kind"]).toBe("meaning");
      // Nothing went to the Builder: the request was refused before any
      // worker received it.
      const assignments = envelopesOf(port).filter((envelope) => envelope.kind === "assignment");
      expect(assignments).toHaveLength(0);
    } finally {
      close();
    }
  });

  it("names every file of the boundary in the projection of the scope", async () => {
    const { service, input, port, close } = harness(directPassScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const contract = envelopesOf(port).find((envelope) => envelope.kind === "contract");
      const scope = scopeOf(contract as HostEnvelope);
      expect(scope?.["authorization_files_meaning"]).toBe("no_role_may_write_them");
      expect(scope?.["authorization_files"]).toEqual(
        AUTHORIZATION_FILES.map((file) => file.path),
      );
    } finally {
      close();
    }
  });
});

describe("the repair of a meaning carries the scope the role may copy (S1)", () => {
  it("hands the copyable scope back to the Orchestrator when a request left the grant", async () => {
    const { service, input, port, close } = harness(
      scriptOf(
        [
          dispatchBuilder(["packages/maef-orchestrator/src"]),
          (context) => ({
            schema_version: "0.1.0",
            run_id: context.runId,
            task_ref: context.taskRef,
            decision: "dispatch",
            target_role: "guardian",
            instruction: "Review the delivery.",
            // Outside the grant of the round.
            files: ["secrets/private"],
            commands: ["pnpm run test"],
            network: [],
            prior_reports: [...context.priorReports],
            reason: "the review needs the private folder",
          }),
        ],
        [builderDelivered],
      ),
    );
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs.length).toBeGreaterThan(0);
      expect(repairs[0]?.detail["repair_kind"]).toBe("meaning");

      // The note of the repair carries the scope in the form a request may
      // take, so that the role does not have to guess it a second time.
      const notes = envelopesOf(port)
        .map((envelope) => noteOf(envelope) ?? "")
        .filter((note) => note.includes("请只重新给出你的回答"));
      expect(notes.length).toBeGreaterThan(0);
      expect(notes[0]).toContain("可抄清单");
      expect(notes[0]).toContain("packages/maef-orchestrator/src");
      expect(notes[0]).toContain("pnpm run test <参数>");
    } finally {
      close();
    }
  });
});

describe("a body that carries more than one object is read as the one that fits (S2)", () => {
  it("reads the candidates in their order", () => {
    const candidates = extractJsonCandidates(
      '先说一句：{"note": "我先说明一下"}\n{"decision": "summarize"}',
    );
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    expect(candidates[0]).toContain("我先说明一下");
    expect(candidates[1]).toContain("summarize");
  });

  it("takes the first candidate that satisfies the contract of the role", () => {
    const registry = new SchemaRegistry(resolveSchemaDir());
    const body = [
      '{"note": "我先说明一下，这是我要问的问题"}',
      '{"schema_version": "0.1.0", "run_id": "run_x", "task_ref": "task_x", "decision": "summarize", "prior_reports": [], "reason": "the round is done", "known_state": "the delivery is accepted"}',
    ].join("\n");
    const parsed = parseIntent(body, registry);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.decision).toBe("summarize");
    }
  });

  it("still refuses a body that carries no object at all", () => {
    const registry = new SchemaRegistry(resolveSchemaDir());
    const parsed = parseIntent("这不是 JSON", registry);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(
        parsed.violations.some((violation) => violation.message.includes("not a JSON object")),
      ).toBe(true);
    }
  });
});

describe("the shape of an answer has an allowance of its own (S3)", () => {
  it("asks once for the shape of the answer and pauses on the second one", async () => {
    // The Builder answers with a report that carries no summary: the shape
    // of the answer is wrong.
    const badReport = (context: FakeTurnContext): Record<string, unknown> => ({
      schema_version: "0.1.0",
      run_id: context.runId,
      dispatch_id: context.dispatchId ?? "",
      role: "builder",
      outcome: "delivered",
      artifacts: [],
    });
    const { service, input, port, close } = harness(
      scriptOf(
        [
          dispatchBuilder(["packages/maef-orchestrator/src"]),
          dispatchBuilder(["packages/maef-orchestrator/src"]),
        ],
        [badReport, badReport],
      ),
    );
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("invalid_report");
      // One repair for the shape: the allowance of the shape is one, and
      // the run pauses when it is spent.
      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      expect(repairs).toHaveLength(1);
      expect(repairs[0]?.detail["repair_kind"]).toBe("shape");

      // The repair of a shape carries no scope: a form that is wrong does
      // not need the scope of a role.
      const notes = envelopesOf(port)
        .map((envelope) => noteOf(envelope) ?? "")
        .filter((note) => note.includes("请只重新给出你的回答"));
      expect(notes.length).toBeGreaterThan(0);
      expect(notes[0]).not.toContain("可抄清单");
      // The shape of the answer still stands in the note of the repair.
      expect(notes[0]).toContain("本次回答的字段（值照抄）");
    } finally {
      close();
    }
  });
});

describe("the answer that was refused stays in the ledger (S4)", () => {
  it("keeps the refused answer in the event of the repair", async () => {
    const { service, input, close } = harness(
      scriptOf([
        dispatchBuilder(["templates/rounds/standing-grants.json"]),
        dispatchBuilder(["templates/rounds/standing-grants.json"]),
      ]),
    );
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      const repairs = status.events.filter((event) => event.kind === "answer.repair_requested");
      const refused = repairs.find((event) => event.detail["rejected_body"] !== undefined);
      expect(refused).toBeDefined();
      expect(String(refused?.detail["rejected_body"])).toContain("decision");
    } finally {
      close();
    }
  });

  it("masks a value that looks like a credential and cuts a long answer", () => {
    const masked = redactedExcerpt('{"note": "API_KEY=abcd1234 and Bearer xyz"}');
    expect(masked).not.toContain("abcd1234");
    expect(masked).not.toContain("Bearer xyz");
    expect(masked).toContain("API_KEY=***");

    const long = redactedExcerpt(`{"a": "${"x".repeat(9000)}"}`);
    expect(long.length).toBeLessThanOrEqual(4000);
    // The cut keeps the head and the tail.
    expect(long.startsWith('{"a": "')).toBe(true);
  });
});
