import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import type { FakeScript, FakeTurn } from "../src/fakes/scripts";
import { parseReport } from "../src/contracts";
import {
  CONTRACT_READ_CHANNEL_MEANING,
  contractReadChannelOf,
  renderContractReadChannel,
  type ContractReadChannel,
} from "../src/dispatch-scope";
import { SchemaRegistry, resolveSchemaDir } from "../src/schema";
import { decodeEnvelope, type AssignmentEnvelope, type HostEnvelope } from "../src/protocol";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The channel of the read face of the roles.
 *
 * The scope says what a role may ask for; the channel says where the
 * material of the contract of the round is. A role that may not open a
 * path of that material finds the path in the channel and finds the
 * content of it in the message, and a role that may open it finds the
 * path and opens it itself.
 *
 * The tests below hold the six facts apart: the channel names the real
 * paths of the round, it travels with every message, the content of the
 * material that lies outside the read face travels with the message, the
 * reading is registered in the ledger of the machine itself, the contract
 * of the answer accepts what the role writes down, and nothing of it
 * widens a permission.
 */

const registry = new SchemaRegistry(resolveSchemaDir());

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

/**
 * The grant of the round.
 *
 * The read face of the two roles covers the ledger of the tasks of the
 * project and not the material that lies outside the project: the
 * checklist of the round and the workspace of the reviewer are outside
 * every read face, and the ledger of the tasks is inside the face of the
 * two of them.
 */
const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  read: {
    builder: ["docs", ".sop/tasks.json"],
    guardian: ["docs", ".sop/tasks.json"],
  },
  roleWrites: {
    builder: ["packages/maef-orchestrator/src"],
    guardian: ["packages/maef-orchestrator/src"],
  },
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

/** The task of the round. */
const TASK_REF = "task_read_channel";

/** The marker of the checklist that lies outside the project. */
const CHECKLIST_MARKER = "清单第一项：读面通道随件送达。";

/** The marker of the workspace of the reviewer. */
const WORKSPACE_MARKER = "复核者笔记：读面通道随件送达。";

/** The path of one file, as the host writes it into the channel. */
function posixPath(path: string): string {
  return resolve(path).split(sep).join("/");
}

/** Every file of a directory, with its content, as one digest. */
function digestOfTree(dir: string): string {
  const hash = createHash("sha256");
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      hash.update(relative(dir, full).split(sep).join("/"));
      hash.update(readFileSync(full));
    }
  };
  walk(dir);
  return hash.digest("hex");
}

/** The name of every file of a directory, as one list. */
function filesOfTree(dir: string): readonly string[] {
  const names: string[] = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      names.push(relative(dir, full).split(sep).join("/"));
    }
  };
  walk(dir);
  return names;
}

/** The harness of one round with a channel. */
function harness(script: FakeScript) {
  const runDir = mkdtempSync(join(tmpdir(), "maef-read-channel-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-read-channel-project-"));
  writeFixtureProject(projectDir, { taskRef: TASK_REF });

  // The workspace of the reviewer and the checklist of the round live
  // outside the project: they are outside the read face of every role.
  const workspaceDir = mkdtempSync(join(tmpdir(), "maef-read-channel-workspace-"));
  writeFileSync(join(workspaceDir, "reviewer-notes.md"), `${WORKSPACE_MARKER}\n`, "utf8");
  const checklistPath = join(tmpdir(), `maef-read-channel-checklist-${Date.now()}.md`);
  writeFileSync(checklistPath, `${CHECKLIST_MARKER}\n`, "utf8");

  const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_test",
    ownerId: "owner_test",
  });
  const input: WorkLoopStartInput = {
    taskRef: TASK_REF,
    projectRef: "project_read_channel",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core_test",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
    contractReadPaths: {
      reviewer_workspace: workspaceDir,
      acceptance_checklist: checklistPath,
      task_card: join(projectDir, ".sop", "tasks.json"),
    },
  };
  return {
    port,
    service,
    input,
    runDir,
    projectDir,
    workspaceDir,
    checklistPath,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
      rmSync(workspaceDir, { recursive: true, force: true });
      rmSync(checklistPath, { force: true });
    },
  };
}

/** Every envelope that the host sent in the round. */
function envelopesOf(port: FakeWorkLoopPort): readonly HostEnvelope[] {
  const envelopes: HostEnvelope[] = [];
  for (const send of port.sends) {
    const envelope = decodeEnvelope(send.text);
    if (envelope) envelopes.push(envelope);
  }
  return envelopes;
}

/** The assignment that the host wrote to one role. */
function assignmentTo(port: FakeWorkLoopPort, role: "builder" | "guardian"): AssignmentEnvelope | undefined {
  for (const envelope of envelopesOf(port)) {
    if (envelope.kind === "assignment" && envelope.target_role === role) return envelope;
  }
  return undefined;
}

/** The report of the builder of the version 0.1.0. */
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

/**
 * The report of the reviewer that writes down where its reading landed.
 *
 * The destination names the field of the channel that the reading came
 * from, so that the host may register the reading against that field.
 */
function guardianReportOf(
  context: { readonly runId: string; readonly dispatchId: string },
  readingDestinations?: readonly { readonly finding_id: string; readonly destination: string; readonly note?: string }[],
): Record<string, unknown> {
  return {
    schema_version: "0.3.0",
    run_id: context.runId,
    dispatch_id: context.dispatchId,
    role: "guardian",
    outcome: "approved",
    summary: "The delivery is reviewed against the checklist of the round.",
    artifacts: [
      {
        kind: "file",
        path: "packages/maef-orchestrator/src/protocol.ts",
        version: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
      },
    ],
    findings: [
      {
        summary: "The checklist of the round was read outside the read face of the reviewer.",
        reviewed_version: "0.3.0",
        ac_refs: ["AC-232"],
        severity: "minor",
        evidence: {
          reproduction: "Read the checklist of the round.",
          observed: "The checklist travels with the message of the assignment.",
        },
        recommended_action: "The owner checks the reading of the reviewer.",
        status: "open",
      },
    ],
    ac_refs: ["AC-232"],
    test_evidence: [{ command: "pnpm exec vitest run packages", exit_code: 0 }],
    limitations: ["the reading was not checked against a second path"],
    open_items: ["the reading of the checklist is open"],
    verification_plan: {
      assumptions: ["the checklist of the round is the one of the channel"],
      routes: [
        {
          purpose: "To see the checklist of the round.",
          route: "Read the checklist that travels with the message.",
          command: "pnpm run test",
        },
      ],
    },
    ...(readingDestinations === undefined
      ? {}
      : { reading_destinations: readingDestinations }),
  };
}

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

/** The round whose reviewer writes down where its reading landed. */
const readingScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the reviewer writes down where its reading of the checklist landed",
  turns: {
    orchestrator: [
      dispatchTurnOf("builder", "Implement the agreed change inside the allowed paths.", "the task lets the Builder start"),
      dispatchTurnOf("guardian", "Review the delivery against the task contract.", "the Builder delivered; the Guardian reviews"),
      summarizeTurnOf("the Guardian approved the delivery; the run is done"),
    ],
    builder: [BUILDER_TURN],
    guardian: [
      {
        respond: (context) => ({
          body: guardianReportOf(
            { runId: context.runId, dispatchId: context.dispatchId ?? "" },
            [
              {
                finding_id: "F-READ-1",
                destination: "acceptance_checklist",
                note: "The checklist of the round was read; the reading landed in this finding.",
              },
            ],
          ),
        }),
      },
    ],
  },
};

/**
 * The round whose reviewer writes down a reading that names no field of
 * the channel.
 *
 * The reading landed somewhere the host does not know: the register says
 * so, and it says it with an empty field and an empty path instead of
 * guessing.
 */
const unknownDestinationScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the reviewer writes down a reading that names no field of the channel",
  turns: {
    orchestrator: [
      dispatchTurnOf("builder", "Implement the agreed change inside the allowed paths.", "the task lets the Builder start"),
      dispatchTurnOf("guardian", "Review the delivery against the task contract.", "the Builder delivered; the Guardian reviews"),
      summarizeTurnOf("the Guardian approved the delivery; the run is done"),
    ],
    builder: [BUILDER_TURN],
    guardian: [
      {
        respond: (context) => ({
          body: guardianReportOf(
            { runId: context.runId, dispatchId: context.dispatchId ?? "" },
            [
              {
                finding_id: "F-READ-2",
                destination: "我把它写在了这一轮的证据段落里",
              },
            ],
          ),
        }),
      },
    ],
  },
};

/** The round whose reviewer writes nothing down. */
const plainScript: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the reviewer reads the contract material and writes nothing down",
  turns: {
    orchestrator: [
      dispatchTurnOf("builder", "Implement the agreed change inside the allowed paths.", "the task lets the Builder start"),
      dispatchTurnOf("guardian", "Review the delivery against the task contract.", "the Builder delivered; the Guardian reviews"),
      summarizeTurnOf("the Guardian approved the delivery; the run is done"),
    ],
    builder: [BUILDER_TURN],
    guardian: [
      {
        respond: (context) => ({
          body: guardianReportOf({ runId: context.runId, dispatchId: context.dispatchId ?? "" }),
        }),
      },
    ],
  },
};

describe("the channel of the contract material of the round", () => {
  it("names the paths of the round and writes null for a material the round does not have", async () => {
    const { service, input, port, checklistPath, workspaceDir, close } = harness(plainScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const envelopes = envelopesOf(port);
      expect(envelopes.length).toBeGreaterThan(0);
      const channel = envelopes[0]?.contract_read_channel;
      expect(channel).toBeDefined();
      // The workspace and the checklist lie outside the project: the path
      // is absolute, because a relative path of another root opens
      // nothing.
      expect(channel?.reviewer_workspace).toBe(posixPath(workspaceDir));
      expect(channel?.acceptance_checklist).toBe(posixPath(checklistPath));
      // The ledger of the tasks lies inside the project: the path is
      // relative to the project, because that is the form a role opens.
      expect(channel?.task_card).toBe(".sop/tasks.json");
      // The round has no ledger of the rounds: the channel writes null for
      // a material that is not there.
      expect(channel?.round_registry).toBeNull();
      // The register of the readings is the ledger of the machine itself.
      expect(typeof channel?.reading_register).toBe("string");
    } finally {
      close();
    }
  });

  it("travels with every message of the round", async () => {
    const { service, input, port, close } = harness(plainScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const envelopes = envelopesOf(port);
      const kinds = new Set(envelopes.map((envelope) => envelope.kind));
      expect(kinds.has("contract")).toBe(true);
      expect(kinds.has("control")).toBe(true);
      expect(kinds.has("assignment")).toBe(true);
      for (const envelope of envelopes) {
        expect(envelope.contract_read_channel).toBeDefined();
      }
    } finally {
      close();
    }
  });

  it("carries the content of the material that lies outside the read face and names the path of the material that lies inside it", async () => {
    const { service, input, port, close } = harness(plainScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const assignment = assignmentTo(port, "builder");
      expect(assignment).toBeDefined();
      const taskInput = assignment?.task_input ?? "";
      // The checklist lies outside the read face of the Builder: the
      // content travels with the message, under a label that says why.
      expect(taskInput).toContain("要验清单");
      expect(taskInput).toContain("读面之外");
      expect(taskInput).toContain(CHECKLIST_MARKER);
      // The workspace of the reviewer is a directory and not a file: the
      // listing of it travels with the message.
      expect(taskInput).toContain("这是一个目录");
      expect(taskInput).toContain("reviewer-notes.md");
      // The ledger of the tasks lies inside the read face of the Builder:
      // the role opens it itself, and the content of it travels with
      // nothing.
      expect(taskInput).not.toContain("样例检查项");
      expect(assignment?.contract_read_channel?.task_card).toBe(".sop/tasks.json");
    } finally {
      close();
    }
  });

  it("registers where the reading landed in the ledger of the machine and writes nothing into the project", async () => {
    const { service, input, projectDir, close } = harness(readingScript);
    try {
      const sopDir = join(projectDir, ".sop");
      const before = digestOfTree(sopDir);
      const filesBefore = filesOfTree(projectDir);

      const started = service.start(input);
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");

      const events = status.events.filter((event) => event.kind === "role.contract_read");
      expect(events).toHaveLength(1);
      const detail = events[0]?.detail as Record<string, unknown>;
      expect(detail["role"]).toBe("guardian");
      expect(detail["field"]).toBe("acceptance_checklist");
      expect(detail["inline"]).toBe(true);
      expect(detail["destination"]).toBe("acceptance_checklist");
      expect(detail["finding_id"]).toBe("F-READ-1");
      expect(String(detail["note"])).toContain("The checklist of the round was read");
      expect(typeof detail["dispatch_id"]).toBe("string");

      // The ledger of the machine is in the data root of the machine, and
      // the project of the round keeps its own files.
      expect(digestOfTree(sopDir)).toBe(before);
      expect(filesOfTree(projectDir)).toEqual(filesBefore);
    } finally {
      close();
    }
  });

  it("accepts the report that writes down where a reading landed and still accepts an old report", () => {
    const withReadings = guardianReportOf(
      { runId: "run_read", dispatchId: "dsp_read" },
      [{ finding_id: "F-READ-1", destination: "acceptance_checklist" }],
    );
    const parsed = parseReport(JSON.stringify(withReadings), registry);
    expect(parsed.ok).toBe(true);

    const old = {
      schema_version: "0.1.0",
      run_id: "run_read",
      dispatch_id: "dsp_read",
      role: "builder",
      outcome: "delivered",
      summary: "The change is implemented inside the allowed paths.",
      artifacts: ["packages/maef-orchestrator/src/protocol.ts"],
      findings: [],
    };
    expect(parseReport(JSON.stringify(old), registry).ok).toBe(true);
    expect(
      parseReport(JSON.stringify({ ...old, reading_destinations: [] }), registry).ok,
    ).toBe(true);
  });

  it("widens nothing: the grant of the round and the files of the project stay as they were", async () => {
    const { service, input, port, projectDir, runDir, close } = harness(plainScript);
    try {
      const filesBefore = filesOfTree(projectDir);
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      // The grant of the round is the grant of the round: the channel
      // names a path and it does not grant one.
      expect(status.run.policy.read?.builder).toEqual(["docs", ".sop/tasks.json"]);
      expect(status.run.policy.files).toEqual(["packages/maef-orchestrator/src"]);
      expect(status.run.policy.commands).toEqual(["pnpm run test"]);
      expect(status.run.policy.network).toEqual([]);

      const scope = envelopesOf(port)[0]?.dispatch_scope;
      expect(scope?.roles.builder.read).toEqual(["docs", ".sop/tasks.json"]);
      expect(scope?.roles.builder.write).toEqual(["packages/maef-orchestrator/src"]);
      expect(scope?.roles.builder.commands).toEqual(["pnpm run test"]);
      expect(scope?.roles.builder.network).toEqual([]);
      expect(scope?.files_meaning).toBe("write_requests_only");

      // The register of the readings is not inside the project of the
      // round: the ledger of the machine stays in the data root of the
      // machine.
      const register = envelopesOf(port)[0]?.contract_read_channel?.reading_register ?? "";
      expect(register.startsWith(posixPath(runDir))).toBe(true);

      // No file of the project was written and no file of the project was
      // added.
      expect(filesOfTree(projectDir)).toEqual(filesBefore);
    } finally {
      close();
    }
  });
});

/**
 * The channel that the role reads.
 *
 * The map of the paths travels in the scope of the run, and the channel
 * travels in the message: the role reads where the material of the
 * contract of the round may be found, and it reads the rule of the
 * channel with it. The channel is read-only, and it says in its own text
 * when the round has no such material.
 */
describe("the channel of the read face of the role", () => {
  it("has the shape of the channel that was granted", () => {
    // The shape is the shape of the contract: a literal meaning, the four
    // key fields of the contract of the round and the rule of the
    // channel. The assignment below does not compile when the interface
    // drifts, and the keys below fail when a field is added or renamed.
    const channel: ContractReadChannel = {
      meaning: "read_only_channel_to_the_key_fields_of_the_round_contract",
      reviewer_workspace: "复核者工作区：在 …",
      verification_checklist: "要验清单：在 …",
      task_card: "任务卡：在 …",
      round_ledger: "轮次台账：在 …",
      rule: "这条通道只读：…",
    };
    expect(Object.keys(channel)).toEqual([
      "meaning",
      "reviewer_workspace",
      "verification_checklist",
      "task_card",
      "round_ledger",
      "rule",
    ]);
    const built = contractReadChannelOf({
      reviewer_workspace: channel.reviewer_workspace,
      verification_checklist: channel.verification_checklist,
      task_card: channel.task_card,
      round_ledger: channel.round_ledger,
    });
    expect(built.meaning).toBe(CONTRACT_READ_CHANNEL_MEANING);
    expect(built.rule).toContain("这条通道只读");
    expect(built.rule).not.toBe(channel.rule);
    const text = renderContractReadChannel(built);
    expect(text).toContain("复核者工作区");
    expect(text).toContain("要验清单");
    expect(text).toContain("任务卡");
    expect(text).toContain("轮次台账");
  });

  it("travels with every message of the round that the host renders and says what the channel is", async () => {
    const { service, input, port, close } = harness(plainScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const envelopes = envelopesOf(port);
      expect(envelopes.length).toBeGreaterThan(0);
      // The contract message carries the words of the owner as they are
      // written, and the host does not rewrite them; every message that
      // the host renders carries the channel.
      const rendered = envelopes.filter(
        (envelope) => envelope.kind === "control" || envelope.kind === "assignment",
      );
      expect(rendered.length).toBeGreaterThan(0);
      for (const envelope of rendered) {
        const taskInput = envelope.task_input ?? "";
        // The channel is there, with its meaning and with its rule.
        expect(taskInput).toContain("读面通道（只读）");
        expect(taskInput).toContain("read_only_channel_to_the_key_fields_of_the_round_contract");
        expect(taskInput).toContain("这条通道只读");
        // The four key fields of the contract of the round are there.
        expect(taskInput).toContain("复核者工作区（reviewer_workspace）");
        expect(taskInput).toContain("要验清单（verification_checklist）");
        expect(taskInput).toContain("任务卡（task_card）");
        expect(taskInput).toContain("轮次台账（round_ledger）");
      }
    } finally {
      close();
    }
  });

  it("names the material of the read face by its path and carries the material outside it", async () => {
    const { service, input, port, checklistPath, close } = harness(plainScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const assignment = assignmentTo(port, "builder");
      expect(assignment).toBeDefined();
      const taskInput = assignment?.task_input ?? "";

      // The ledger of the tasks lies inside the read face of the Builder:
      // the channel names the path and the role opens it itself. The
      // content of the card does not travel with the message.
      expect(taskInput).toContain(
        "任务卡（task_card）：在 .sop/tasks.json（在你的读面之内，你自己打开它）",
      );
      expect(taskInput).not.toContain("样例检查项");

      // The checklist of the round lies outside the read face: the channel
      // names the path and says that the content travels with the message.
      expect(taskInput).toContain(
        `要验清单（verification_checklist）：在 ${posixPath(checklistPath)}（不在你的读面之内，原文随本条消息送到）`,
      );
      expect(taskInput).toContain(CHECKLIST_MARKER);

      // The read face of the role is the read face of the round: the
      // channel widened nothing. The ceilings of the role travel once,
      // with the first message of the run.
      const scope = envelopesOf(port)[0]?.dispatch_scope;
      expect(scope?.roles.builder.read).toEqual([
        "docs",
        ".sop/tasks.json",
      ]);
      expect(scope?.roles.builder.write).toEqual([
        "packages/maef-orchestrator/src",
      ]);
      expect(scope?.roles.builder.commands).toEqual([
        "pnpm run test",
      ]);
      expect(scope?.roles.builder.network).toEqual([]);
    } finally {
      close();
    }
  });

  it("says in its own text that the round has no such material", async () => {
    const { service, input, port, close } = harness(plainScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const assignment = assignmentTo(port, "builder");
      const taskInput = assignment?.task_input ?? "";
      // The project of the round has no ledger of the rounds: the channel
      // says so instead of leaving the role to guess.
      expect(taskInput).toContain("轮次台账（round_ledger）：本轮没有轮次台账。");
    } finally {
      close();
    }
  });

  it("hands over the entry of this round and not the whole ledger", async () => {
    const { service, input, port, projectDir, close } = harness(plainScript);
    try {
      // The project holds a ledger of the rounds, and the ledger does not
      // hold this round: the host hands over the entry of this round, and
      // it never hands over the whole ledger of the project.
      writeFileSync(
        join(projectDir, ".sop", "real-round-registry.json"),
        `${JSON.stringify(
          {
            schema: "0.1.0",
            rounds: [{ id: "run_of_another_round", note: "别人的那一轮" }],
          },
          null,
          2,
        )}\n`,
        "utf8",
      );

      const started = service.start(input);
      await service.advance(started.run.runId);

      const assignment = assignmentTo(port, "builder");
      const taskInput = assignment?.task_input ?? "";
      // The channel names the ledger of the rounds of the project.
      expect(taskInput).toContain("轮次台账（round_ledger）：在 .sop/real-round-registry.json");
      // The entry of this round is not in the ledger, and the host says so
      // instead of carrying the ledger of the project with the message.
      expect(taskInput).toContain("这份台账里还没有本轮");
      expect(taskInput).not.toContain("别人的那一轮");
    } finally {
      close();
    }
  });

  it("registers a reading that names no field of the channel with an empty field and an empty path", async () => {
    const { service, input, close } = harness(unknownDestinationScript);
    try {
      const started = service.start(input);
      const status = await service.advance(started.run.runId);

      const events = status.events.filter((event) => event.kind === "role.contract_read");
      expect(events).toHaveLength(1);
      const detail = events[0]?.detail as Record<string, unknown>;
      expect(detail["role"]).toBe("guardian");
      expect(detail["field"]).toBeNull();
      expect(detail["path"]).toBeNull();
      expect(detail["inline"]).toBe(false);
      expect(detail["destination"]).toBe("我把它写在了这一轮的证据段落里");
    } finally {
      close();
    }
  });
});

/**
 * The round in which the Builder is dispatched twice.
 *
 * The reviewer finds a defect, so the Builder is asked to repair it, and
 * the Builder receives a second message. The round is the one that shows
 * what a body that travels **once** means: the second message of a role
 * does not carry the whole task book and does not carry the whole
 * checklist again, and the budget of the round is not spent on a text that
 * never changes.
 */
const reworkScript: FakeScript = {
  name: "one_rework",
  faultInjection: true,
  description: "the reviewer asks for a repair, so the Builder is dispatched twice",
  turns: {
    orchestrator: [
      dispatchTurnOf("builder", "Implement the agreed change inside the allowed paths.", "the task lets the Builder start"),
      dispatchTurnOf("guardian", "Review the delivery against the task contract.", "the Builder delivered; the Guardian reviews"),
      dispatchTurnOf("builder", "Repair the defect the Guardian reported.", "the Guardian found a defect; the Builder repairs it"),
      dispatchTurnOf("guardian", "Review the repair against the task contract.", "the Builder repaired the defect; the Guardian reviews again"),
      summarizeTurnOf("the Guardian approved the repair; the run is done"),
    ],
    builder: [BUILDER_TURN, BUILDER_TURN],
    guardian: [
      {
        respond: (context) => ({
          body: {
            ...guardianReportOf({ runId: context.runId, dispatchId: context.dispatchId ?? "" }),
            outcome: "defect_found",
            summary: "The delivery does not satisfy the checklist of the round yet.",
          },
        }),
      },
      {
        respond: (context) => ({
          body: guardianReportOf({ runId: context.runId, dispatchId: context.dispatchId ?? "" }),
        }),
      },
    ],
  },
};

/** Every assignment that the host sent to one role, in the order of the round. */
function assignmentsTo(port: FakeWorkLoopPort, role: "builder" | "guardian"): readonly AssignmentEnvelope[] {
  return envelopesOf(port).filter(
    (envelope): envelope is AssignmentEnvelope =>
      envelope.kind === "assignment" && envelope.target_role === role,
  );
}

describe("the bodies that travel once", () => {
  it("carries the task book and the checklist once and names them in the later messages", async () => {
    const { service, input, port, close } = harness(reworkScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const assignments = assignmentsTo(port, "builder");
      expect(assignments.length).toBe(2);
      const first = assignments[0]?.task_input ?? "";
      const second = assignments[1]?.task_input ?? "";

      // The first message carries the whole text: the task book of the
      // round and the checklist that lies outside the read face.
      expect(first).toContain(CHECKLIST_MARKER);
      expect(first).toContain("任务书全文");

      // The second message carries neither of them again: it names them,
      // and it says that the text is already in the hands of the role.
      expect(second).not.toContain(CHECKLIST_MARKER);
      expect(second).toContain("随件送达过一次");
      expect(second).toContain("不要凭记忆往下做");
      // The index still names both bodies with their size and their
      // digest, so that the reader may check the two against each other.
      expect(second).toContain("| 字符数 | sha256 |");
    } finally {
      close();
    }
  });

  it("projects the four counts of the machine's decisions into the messages of the round", async () => {
    const { service, input, port, close } = harness(plainScript);
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      const envelopes = envelopesOf(port).filter(
        (envelope) => envelope.kind === "assignment",
      );
      expect(envelopes.length).toBeGreaterThan(0);
      for (const envelope of envelopes) {
        const taskInput = envelope.task_input ?? "";
        expect(taskInput).not.toBe("");
        // The counts live in the ledger of the machine, and a role may not
        // open that ledger: the host projects the numbers into the
        // message, so that a role reads a number and not a permission
        // error.
        expect(taskInput).toContain("机器读数（宿主自有读数）");
        expect(taskInput).toContain("机器自判 0 次");
        expect(taskInput).toContain("越界自判 0 次");
        expect(taskInput).toContain("停并问人 0 次");
      }
    } finally {
      close();
    }
  });
});
