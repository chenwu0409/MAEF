import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  allAcknowledged,
  buildCheckpoint,
  checkpointIdOf,
  decideTrigger,
  digestOfCheckpoint,
  HANDOFF_ITEM_NAMES,
  handoffAckOf,
  handoffAcksOf,
  handoffPackOf,
  isSha256,
  type Checkpoint,
  type CheckpointInput,
} from "../src/checkpoint";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript, type FakeScript } from "../src/fakes/scripts";
import { WorkLoopService, type WorkLoopFaults } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The checkpoint of a run and the handover of a checkpoint.
 *
 * These tests watch three things:
 *
 * - the **pure** part: the object of a checkpoint, the decision of the
 *   trigger, the handover pack and the acknowledgement of a handover are
 *   pure functions, and they fail closed when a fact is missing;
 * - the **ledger**: one trigger writes exactly one record and exactly one
 *   event, and it costs no dispatch, no budget and no call of the
 *   Orchestrator;
 * - the **handover**: eight facts, eight questions, and one event for every
 *   acknowledgement of a role.
 *
 * The fixtures of these tests are their own: they share nothing with the
 * tests of the other requirements.
 */

/** The roles of the run of these tests. */
const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

/** The scope of the run of these tests. */
const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

/** The task of the run of these tests. */
const TASK_REF = "task_checkpoint";

/** A digest of 64 hexadecimal characters. */
const DIGEST = "a".repeat(64);

/**
 * The fields of a checkpoint that are complete.
 *
 * Every test of the pure part starts here and changes one field: a checkpoint
 * that is missing a fact is a refusal, and the refusal is the point.
 */
function completeInput(overrides: Partial<CheckpointInput> = {}): CheckpointInput {
  return {
    checkpoint_id: "ckpt_0123456789abcdef0123456789abcdef",
    run_id: "run_checkpoint",
    dispatch_id: "dsp_checkpoint",
    role: "builder",
    created_at: "2026-11-21T09:00:00.000Z",
    trigger: "compaction",
    task_ref: TASK_REF,
    rules_digest: DIGEST,
    code_version: "0.2.0",
    done: ["builder:rpt_1"],
    open: ["dsp_next"],
    blocked: null,
    unknown: [],
    artifacts: [{ path: "packages/maef-orchestrator/src/checkpoint.ts", sha256: DIGEST }],
    ...overrides,
  };
}

/**
 * The checkpoint of the complete fields.
 *
 * The test that needs a checkpoint calls it and refuses to go on when the
 * construction was refused: a test of the handover needs a checkpoint.
 */
function checkpointOf(overrides: Partial<CheckpointInput> = {}): Checkpoint {
  const built = buildCheckpoint(completeInput(overrides));
  if (!built.ok) throw new Error(`the checkpoint was refused: ${built.problems.join(", ")}`);
  return built.checkpoint;
}

/**
 * The object of a checkpoint.
 *
 * The fields are the ones of the contract of the task, word for word, and
 * the construction fails closed: a field that is missing or that has the
 * wrong shape is a refusal and not a default.
 */
describe("the object of a checkpoint", () => {
  it("carries the fields of the contract word for word", () => {
    const checkpoint = checkpointOf();
    expect(Object.keys(checkpoint).sort()).toEqual(
      [
        "artifacts",
        "blocked",
        "checkpoint_id",
        "code_version",
        "created_at",
        "digest",
        "dispatch_id",
        "done",
        "open",
        "role",
        "rules_digest",
        "run_id",
        "task_ref",
        "trigger",
        "unknown",
      ].sort(),
    );
    expect(checkpoint.checkpoint_id).toBe("ckpt_0123456789abcdef0123456789abcdef");
    expect(checkpoint.run_id).toBe("run_checkpoint");
    expect(checkpoint.dispatch_id).toBe("dsp_checkpoint");
    expect(checkpoint.role).toBe("builder");
    expect(checkpoint.created_at).toBe("2026-11-21T09:00:00.000Z");
    expect(checkpoint.trigger).toBe("compaction");
    expect(checkpoint.task_ref).toBe(TASK_REF);
    expect(checkpoint.rules_digest).toBe(DIGEST);
    expect(checkpoint.code_version).toBe("0.2.0");
    expect(checkpoint.done).toEqual(["builder:rpt_1"]);
    expect(checkpoint.open).toEqual(["dsp_next"]);
    expect(checkpoint.blocked).toBeNull();
    expect(checkpoint.unknown).toEqual([]);
    expect(checkpoint.artifacts).toEqual([
      { path: "packages/maef-orchestrator/src/checkpoint.ts", sha256: DIGEST },
    ]);
  });

  it("carries the digest of itself and nothing else", () => {
    const checkpoint = checkpointOf();
    expect(isSha256(checkpoint.digest)).toBe(true);
    // The digest is the digest of the object without the digest: a reader
    // may recompute it and find the same text.
    const { digest, ...fields } = checkpoint;
    expect(digestOfCheckpoint(fields)).toBe(digest);
  });

  it("computes the same digest for the same checkpoint", () => {
    const first = checkpointOf();
    const second = checkpointOf();
    expect(second.digest).toBe(first.digest);
    // The function is pure: it changes nothing of what it is given.
    const input = completeInput();
    const before = JSON.stringify(input);
    buildCheckpoint(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("refuses a checkpoint without one of the facts it has to carry", () => {
    for (const field of [
      "run_id",
      "role",
      "trigger",
      "task_ref",
      "rules_digest",
      "code_version",
    ] as const) {
      const built = buildCheckpoint(completeInput({ [field]: "" }));
      expect(built.ok).toBe(false);
      if (built.ok) continue;
      expect(built.problems.join(" ")).toContain(field);
    }
  });

  it("refuses an artifact without a digest of 64 hexadecimal characters", () => {
    const withoutDigest = buildCheckpoint(
      completeInput({ artifacts: [{ path: "packages/maef-orchestrator/src/checkpoint.ts" }] }),
    );
    expect(withoutDigest.ok).toBe(false);

    const shortDigest = buildCheckpoint(
      completeInput({
        artifacts: [{ path: "packages/maef-orchestrator/src/checkpoint.ts", sha256: "abc" }],
      }),
    );
    expect(shortDigest.ok).toBe(false);
  });

  it("refuses a list that is not a list", () => {
    for (const field of ["done", "open", "unknown", "artifacts"] as const) {
      const built = buildCheckpoint(completeInput({ [field]: "not a list" }));
      expect(built.ok).toBe(false);
    }
  });

  it("accepts the empty lists", () => {
    const built = buildCheckpoint(
      completeInput({ done: [], open: [], unknown: [], artifacts: [] }),
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.checkpoint.done).toEqual([]);
    expect(built.checkpoint.open).toEqual([]);
    expect(built.checkpoint.unknown).toEqual([]);
    expect(built.checkpoint.artifacts).toEqual([]);
  });

  it("refuses a role that is not one of the three and a trigger that is not one of the four", () => {
    const role = buildCheckpoint(completeInput({ role: "auditor" }));
    expect(role.ok).toBe(false);
    const trigger = buildCheckpoint(completeInput({ trigger: "restart" }));
    expect(trigger.ok).toBe(false);
  });

  it("decides the id of a checkpoint by its facts", () => {
    const first = checkpointIdOf("run_checkpoint", "dsp_checkpoint", "compaction");
    expect(first).toBe(checkpointIdOf("run_checkpoint", "dsp_checkpoint", "compaction"));
    // Another run, another dispatch and another trigger are another
    // checkpoint.
    expect(checkpointIdOf("run_other", "dsp_checkpoint", "compaction")).not.toBe(first);
    expect(checkpointIdOf("run_checkpoint", "dsp_other", "compaction")).not.toBe(first);
    expect(checkpointIdOf("run_checkpoint", "dsp_checkpoint", "fault")).not.toBe(first);
  });
});

/**
 * The decision of the trigger.
 *
 * The decision is a pure function of four observations and it gives at most
 * one trigger: two observations at the same time are an ambiguity, and the
 * host fails closed.
 */
describe("the trigger of a checkpoint", () => {
  it("names the trigger of the one observation that is true", () => {
    expect(
      decideTrigger({
        compaction_declared: true,
        model_switched: false,
        session_ended: false,
        faulted: false,
      }),
    ).toEqual({ kind: "trigger", trigger: "compaction" });
    expect(
      decideTrigger({
        compaction_declared: false,
        model_switched: true,
        session_ended: false,
        faulted: false,
      }),
    ).toEqual({ kind: "trigger", trigger: "model_switch" });
    expect(
      decideTrigger({
        compaction_declared: false,
        model_switched: false,
        session_ended: true,
        faulted: false,
      }),
    ).toEqual({ kind: "trigger", trigger: "session_end" });
    expect(
      decideTrigger({
        compaction_declared: false,
        model_switched: false,
        session_ended: false,
        faulted: true,
      }),
    ).toEqual({ kind: "trigger", trigger: "fault" });
  });

  it("refuses two observations at the same time", () => {
    const decision = decideTrigger({
      compaction_declared: true,
      model_switched: true,
      session_ended: false,
      faulted: false,
    });
    expect(decision.kind).toBe("ambiguous");
    if (decision.kind !== "ambiguous") return;
    expect(decision.triggers).toEqual(["compaction", "model_switch"]);
  });

  it("has no trigger when no observation is true", () => {
    expect(
      decideTrigger({
        compaction_declared: false,
        model_switched: false,
        session_ended: false,
        faulted: false,
      }),
    ).toEqual({ kind: "none" });
  });

  it("changes nothing of the observations it is given", () => {
    const observations = {
      compaction_declared: true,
      model_switched: false,
      session_ended: false,
      faulted: false,
    };
    const before = JSON.stringify(observations);
    decideTrigger(observations);
    expect(JSON.stringify(observations)).toBe(before);
  });
});

/**
 * The handover pack of a checkpoint.
 *
 * The pack carries eight facts and eight questions: one question per fact,
 * and the source of the question names the fact it is about.
 */
describe("the handover pack of a checkpoint", () => {
  it("carries the eight facts of the handover", () => {
    const checkpoint = checkpointOf();
    const pack = handoffPackOf(checkpoint);
    expect(pack.rules_digest).toBe(checkpoint.rules_digest);
    expect(pack.task_ref).toBe(checkpoint.task_ref);
    expect(pack.code_version).toBe(checkpoint.code_version);
    expect(pack.delivered).toEqual(checkpoint.artifacts);
    expect(pack.done).toEqual(checkpoint.done);
    expect(pack.open).toEqual(checkpoint.open);
    expect(pack.blocked).toBe(checkpoint.blocked);
    expect(pack.unknown).toEqual(checkpoint.unknown);
    // The eight facts are the eight names of the contract.
    expect(HANDOFF_ITEM_NAMES).toEqual([
      "rules_digest",
      "task_ref",
      "code_version",
      "delivered",
      "done",
      "open",
      "blocked",
      "unknown",
    ]);
  });

  it("carries one question per fact of the handover", () => {
    const pack = handoffPackOf(checkpointOf());
    expect(pack.checklist).toHaveLength(8);
    expect(pack.checklist.map((item) => item.id)).toEqual([
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "h7",
      "h8",
    ]);
    for (const item of pack.checklist) {
      // Every question says something and every source is one of the eight
      // names of the pack.
      expect(item.question.trim().length).toBeGreaterThan(0);
      expect(HANDOFF_ITEM_NAMES).toContain(item.source);
    }
    // Every fact of the pack is asked about once.
    expect(pack.checklist.map((item) => item.source).sort()).toEqual(
      [...HANDOFF_ITEM_NAMES].sort(),
    );
  });

  it("adds no fact of its own", () => {
    const checkpoint = checkpointOf();
    const first = handoffPackOf(checkpoint);
    const second = handoffPackOf(checkpoint);
    expect(second).toEqual(first);
  });
});

/**
 * The acknowledgement of a handover.
 *
 * A role that takes over writes one JSON object per item of the checklist.
 * The host recognises them and it judges whether every item was checked: it
 * does not guess and it does not judge for the role.
 */
describe("the acknowledgement of a handover", () => {
  /** The acknowledgements of a whole checklist. */
  function acksOf(checkpointId: string, count = 8): { checkpoint_id: string; item_id: string; ok: boolean }[] {
    const acks: { checkpoint_id: string; item_id: string; ok: boolean }[] = [];
    for (let index = 1; index <= count; index += 1) {
      acks.push({ checkpoint_id: checkpointId, item_id: `h${index}`, ok: true });
    }
    return acks;
  }

  it("recognises the acknowledgements of a text", () => {
    const text = Array.from({ length: 8 }, (_unused, index) =>
      JSON.stringify({
        kind: "handoff_ack",
        checkpoint_id: "ckpt_1",
        item_id: `h${index + 1}`,
        ok: true,
      }),
    ).join("\n");
    const acks = handoffAcksOf([text]);
    expect(acks).toHaveLength(8);
    expect(acks[0]?.checkpoint_id).toBe("ckpt_1");
    expect(acks[0]?.item_id).toBe("h1");
    expect(acks[0]?.ok).toBe(true);
  });

  it("refuses an object that is not an acknowledgement", () => {
    expect(handoffAcksOf(['{"kind":"progress","summary":"a notification"}'])).toEqual([]);
    expect(
      handoffAckOf({ kind: "handoff_ack", checkpoint_id: "ckpt_1", item_id: "h1" }),
    ).toBeNull();
    expect(
      handoffAckOf({ kind: "handoff_ack", checkpoint_id: "ckpt_1", item_id: "h1", ok: "yes" }),
    ).toBeNull();
    expect(handoffAckOf({ kind: "handoff_ack", checkpoint_id: "", item_id: "h1", ok: true })).toBeNull();
    expect(handoffAckOf({ kind: "handoff_ack", checkpoint_id: "ckpt_1", item_id: "", ok: true })).toBeNull();
  });

  it("says that the handover was checked when every item was confirmed", () => {
    const pack = handoffPackOf(checkpointOf());
    expect(allAcknowledged("ckpt_1", pack.checklist, acksOf("ckpt_1"))).toBe(true);
  });

  it("says that the handover was not checked when one item is missing", () => {
    const pack = handoffPackOf(checkpointOf());
    const missing = acksOf("ckpt_1").slice(0, 7);
    expect(allAcknowledged("ckpt_1", pack.checklist, missing)).toBe(false);
    // A refusal of an item is not a confirmation of it.
    const refused = acksOf("ckpt_1").map((ack) =>
      ack.item_id === "h3" ? { ...ack, ok: false } : ack,
    );
    expect(allAcknowledged("ckpt_1", pack.checklist, refused)).toBe(false);
    // The acknowledgements of another checkpoint do not count.
    expect(allAcknowledged("ckpt_2", pack.checklist, acksOf("ckpt_1"))).toBe(false);
  });
});

/**
 * The report of the Builder of the run of these tests.
 *
 * It is the report of the version 0.1.0: the run of these tests says
 * nothing about the version 0.2.0 of the report.
 */
function builderReport(context: {
  readonly runId: string;
  readonly dispatchId: string | null;
}): Record<string, unknown> {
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

/**
 * The script of the run that writes a checkpoint.
 *
 * The Builder declares the compaction in a progress notification, writes the
 * acknowledgements of the handover of the checkpoint it declares, and
 * delivers. The acknowledgements of `h1` are written twice: the host writes
 * one event for them and not two.
 *
 * The mode of the script says what the Builder acknowledges:
 *
 * - `plain`: it acknowledges nothing;
 * - `own`: it acknowledges the eight items of the checkpoint it declares;
 * - `foreign`: it acknowledges a checkpoint that the ledger does not hold.
 */
function checkpointScript(mode: "plain" | "own" | "foreign"): FakeScript {
  return {
    name: "direct_pass",
    faultInjection: false,
    description: "the Builder declares a compaction and acknowledges the handover",
    turns: {
      orchestrator: directPassScript.turns.orchestrator,
      builder: [
        {
          respond: (context) => {
            const checkpointId = checkpointIdOf(context.runId, context.dispatchId, "compaction");
            const acks =
              mode === "plain"
                ? []
                : [
                    ...Array.from({ length: 8 }, (_unused, index) =>
                      JSON.stringify({
                        kind: "handoff_ack",
                        checkpoint_id: mode === "own" ? checkpointId : "ckpt_does_not_exist",
                        item_id: `h${index + 1}`,
                        ok: true,
                      }),
                    ),
                    // The same item a second time: the host writes one event.
                    JSON.stringify({
                      kind: "handoff_ack",
                      checkpoint_id: mode === "own" ? checkpointId : "ckpt_does_not_exist",
                      item_id: "h1",
                      ok: true,
                    }),
                  ];
            return {
              body: JSON.stringify({
                kind: "progress",
                summary: "the first half of the work is done",
                checkpoint: "checkpoint-1",
              }),
              finish: "stop",
              complete: true,
              followUps: [
                ...(acks.length > 0
                  ? [{ body: acks.join("\n"), finish: "stop", complete: true }]
                  : []),
                { body: builderReport(context), finish: "stop", complete: true },
              ],
            };
          },
        },
      ],
      guardian: directPassScript.turns.guardian,
    },
  };
}

/**
 * A run of these tests.
 *
 * The run writes into a directory of its own and the project of the run is
 * a fixture project of its own.
 */
function harness(script: FakeScript, faults?: WorkLoopFaults) {
  const runDir = mkdtempSync(join(tmpdir(), "maef-checkpoint-run-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-checkpoint-project-"));
  writeFixtureProject(projectDir, { taskRef: TASK_REF });
  const port = new FakeWorkLoopPort({
    roleBySession: roleMapOf(ROLES),
    script,
  });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_checkpoint",
    ownerId: "owner_checkpoint",
    ...(faults === undefined ? {} : { faults }),
  });
  const input: WorkLoopStartInput = {
    taskRef: TASK_REF,
    projectRef: "project_checkpoint",
    projectDir,
    coreStoreId: "store_checkpoint",
    coreEpoch: "epoch_core_checkpoint",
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

/** The events of one kind of one run. */
function eventsOfKind(
  events: readonly { readonly kind: string; readonly detail: Record<string, unknown> }[],
  kind: string,
): { readonly kind: string; readonly detail: Record<string, unknown> }[] {
  return events.filter((event) => event.kind === kind);
}

/**
 * The checkpoint in a run.
 *
 * One trigger writes exactly one record and exactly one event, and it costs
 * nothing: no dispatch, no budget and no call of the Orchestrator.
 */
describe("the checkpoint in a run", () => {
  it("writes exactly one record and exactly one event", async () => {
    const run = harness(checkpointScript("plain"));
    try {
      const started = run.service.start(run.input);
      const status = await run.service.advance(started.run.runId);

      const written = eventsOfKind(status.events, "checkpoint.written");
      expect(written).toHaveLength(1);
      const detail = written[0]?.detail ?? {};
      expect(detail["checkpoint_id"]).toBeTruthy();
      expect(detail["run_id"]).toBe(started.run.runId);
      expect(detail["dispatch_id"]).toBeTruthy();
      expect(detail["role"]).toBe("builder");
      expect(detail["trigger"]).toBe("compaction");
      expect(isSha256(String(detail["digest"]))).toBe(true);

      // The ledger holds the same checkpoint once.
      const rows = run.service.database.listCheckpoints(started.run.runId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.checkpoint_id).toBe(detail["checkpoint_id"]);
      expect(rows[0]?.trigger).toBe("compaction");
      expect(rows[0]?.digest).toBe(detail["digest"]);
      const body = rows[0]?.body ?? {};
      expect(body["run_id"]).toBe(started.run.runId);
      expect(body["role"]).toBe("builder");
      expect(body["trigger"]).toBe("compaction");
      expect(body["task_ref"]).toBe(TASK_REF);
      expect(typeof body["rules_digest"]).toBe("string");
      expect(String(body["rules_digest"]).length).toBeGreaterThan(0);
      expect(typeof body["code_version"]).toBe("string");
      expect(Array.isArray(body["done"])).toBe(true);
      expect(Array.isArray(body["open"])).toBe(true);
      expect(Array.isArray(body["unknown"])).toBe(true);
      expect(Array.isArray(body["artifacts"])).toBe(true);
    } finally {
      run.close();
    }
  });

  it("costs no dispatch, no budget and no call of the Orchestrator", async () => {
    const withCheckpoint = harness(checkpointScript("plain"));
    const plain = harness(directPassScript);
    try {
      const startedWith = withCheckpoint.service.start(withCheckpoint.input);
      const withStatus = await withCheckpoint.service.advance(startedWith.run.runId);
      const startedPlain = plain.service.start(plain.input);
      const plainStatus = await plain.service.advance(startedPlain.run.runId);

      // The run with the checkpoint is the run without it: the same
      // number of dispatches, the same budget and the same number of
      // messages for the Orchestrator.
      expect(withStatus.dispatches.length).toBe(plainStatus.dispatches.length);
      expect(withStatus.run.budgetConsumed).toBe(plainStatus.run.budgetConsumed);
      expect(
        withStatus.dispatches.filter((dispatch) => dispatch.targetRole === "orchestrator").length,
      ).toBe(plainStatus.dispatches.filter((dispatch) => dispatch.targetRole === "orchestrator").length);
      // The run itself went on and closed the same way.
      expect(withStatus.run.state).toBe(plainStatus.run.state);
    } finally {
      withCheckpoint.close();
      plain.close();
    }
  });

  it("writes one record when the host reads the output of the dispatch again", async () => {
    // The write of the report fails once: the output stays in the session
    // and the dispatch stays sent, so the host reads the same output again.
    const run = harness(checkpointScript("plain"), { failNextReportCommit: true });
    try {
      const started = run.service.start(run.input);
      await run.service.advance(started.run.runId, { maxSteps: 4 });
      const second = await run.service.advance(started.run.runId);
      expect(eventsOfKind(second.events, "checkpoint.written")).toHaveLength(1);
      expect(run.service.database.listCheckpoints(started.run.runId)).toHaveLength(1);
    } finally {
      run.close();
    }
  });

  it("writes no checkpoint for a run without a declaration", async () => {
    const run = harness(directPassScript);
    try {
      const started = run.service.start(run.input);
      const status = await run.service.advance(started.run.runId);
      expect(eventsOfKind(status.events, "checkpoint.written")).toHaveLength(0);
      expect(run.service.database.listCheckpoints(started.run.runId)).toHaveLength(0);
    } finally {
      run.close();
    }
  });
});

/**
 * The handover in a run.
 *
 * Every acknowledgement of a role is one event, and the host judges that
 * the handover was checked only when every item of the checklist was
 * confirmed.
 */
describe("the handover in a run", () => {
  it("writes one event for every acknowledgement and judges the handover", async () => {
    const run = harness(checkpointScript("own"));
    try {
      const started = run.service.start(run.input);
      const status = await run.service.advance(started.run.runId);

      const acknowledged = eventsOfKind(status.events, "handoff.acknowledged");
      // Eight items of the checklist: the acknowledgement of `h1` that was
      // written twice is one event.
      expect(acknowledged).toHaveLength(8);
      const items = acknowledged.map((event) => String(event.detail["item_id"])).sort();
      expect(items).toEqual(["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8"]);
      for (const event of acknowledged) {
        expect(event.detail["ok"]).toBe(true);
        expect(event.detail["role"]).toBe("builder");
      }

      const checkpointId = String(
        eventsOfKind(status.events, "checkpoint.written")[0]?.detail["checkpoint_id"] ?? "",
      );
      // The handover of this checkpoint was checked by the role.
      expect(run.service.handoffAcknowledged(checkpointId)).toBe(true);
      // The pack of the checkpoint carries the eight facts and the eight
      // questions.
      const pack = run.service.handoffPack(checkpointId);
      expect(pack).not.toBeNull();
      expect(pack?.checklist).toHaveLength(8);
      expect(pack?.delivered).toEqual([]);
      // A checkpoint that the ledger does not hold has no handover.
      expect(run.service.handoffPack("ckpt_unknown")).toBeNull();
      expect(run.service.handoffAcknowledged("ckpt_unknown")).toBe(false);
    } finally {
      run.close();
    }
  });

  it("writes no event for an acknowledgement of a checkpoint that does not exist", async () => {
    const run = harness(checkpointScript("foreign"));
    try {
      const started = run.service.start(run.input);
      const status = await run.service.advance(started.run.runId);
      // The role acknowledged a checkpoint that the ledger does not hold:
      // the host fails closed and writes nothing.
      expect(eventsOfKind(status.events, "handoff.acknowledged")).toHaveLength(0);
      // The checkpoint of the run itself is there and it is not checked.
      const checkpointId = String(
        eventsOfKind(status.events, "checkpoint.written")[0]?.detail["checkpoint_id"] ?? "",
      );
      expect(checkpointId).not.toBe("");
      expect(run.service.handoffAcknowledged(checkpointId)).toBe(false);
    } finally {
      run.close();
    }
  });
});
