import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  progressRoundIndexPath,
  progressRoundSnapshotPath,
  progressSnapshotPath,
  renderProgressSnapshotOf,
  statusWorkLoopText,
  writeProgressRoundSnapshot,
  writeProgressSnapshot,
} from "../../packages/maef-cli/src/work-loop-commands.js";
import { parseProgressSnapshot } from "../../packages/maef-gui/src/progress-view.js";
import { createProgressReader } from "../../plugins/maef-desktop-panel/src/progress-read";
import { buildPanelView } from "../../plugins/maef-desktop-panel/src/panel-view";

/**
 * The tests of the progress snapshot of the work loop.
 *
 * The snapshot is the whole data channel between the host of the work loop
 * and the desktop panel. These tests watch four things:
 *
 * - the write of the snapshot is **atomic**: a reader sees the old snapshot
 *   or the new one, never half of one;
 * - a write that fails is reported and never throws, so that a run of the
 *   host goes on;
 * - the CLI and the desktop panel render the **same** snapshot with the
 *   **same** text;
 * - a snapshot of the old version is still read, and a snapshot of a
 *   version nobody knows is refused **with a reason** by both sides.
 */

/** A root of a project in a temporary directory. */
function projectRoot(): string {
  return mkdtempSync(join(tmpdir(), "maef-progress-"));
}

/** A snapshot of a run of the version 0.2.0, as the host writes it. */
function snapshotOfRun(): Record<string, unknown> {
  return {
    schema_version: "0.2.0",
    run_id: "run_integration",
    written_at: "2026-11-19T10:00:00.000Z",
    run: {
      state: "active",
      task_ref: "B1-S1-O",
      project_ref: "proj-1",
      started_at: "2026-11-19T09:00:00.000Z",
      deadline_at: "2026-11-19T12:00:00.000Z",
      updated_at: "2026-11-19T10:00:00.000Z",
      budget: { total: 8, reserved: 1, consumed: 3 },
    },
    dispatches: [
      {
        seq: 1,
        source: "contract",
        target_role: "orchestrator",
        status: "completed",
        message_key: "msg_1",
        dispatch_id: "dsp_1",
        created_at: "2026-11-19T09:00:00.000Z",
        budget_cost: 1,
        intent_ref: "int_1",
        report_ref: null,
      },
      {
        seq: 2,
        source: "orchestrator",
        target_role: "builder",
        status: "sent",
        message_key: "msg_2",
        dispatch_id: "dsp_2",
        created_at: "2026-11-19T09:10:00.000Z",
        budget_cost: 1,
        intent_ref: null,
        report_ref: null,
      },
    ],
    reports: [
      {
        role: "builder",
        outcome: "delivered",
        report_id: "rpt_1",
        summary: "the builder did the work",
        artifacts: ["packages/maef-gui/src/progress-view.ts"],
        findings: ["one finding of the builder"],
      },
    ],
    pauses: [],
    events: [
      {
        seq: 1,
        kind: "run.started",
        detail: JSON.stringify({ run_id: "run_integration" }),
        created_at: "2026-11-19T09:00:00.000Z",
      },
      {
        seq: 2,
        kind: "dispatch.prepared",
        detail: JSON.stringify({ dispatch_id: "dsp_2", target_role: "builder" }),
        created_at: "2026-11-19T09:10:00.000Z",
      },
    ],
    intents: [
      {
        decision: "dispatch",
        target_role: "builder",
        reason: "the builder has to do the work",
        instruction: "write the code",
        known_state: "the files are read",
        next_steps: ["the builder writes the code"],
        unknown_effects: ["the build may fail"],
      },
    ],
    sessions: [
      { role: "orchestrator", session_id: "ses_orch", model: "the-model" },
      { role: "builder", session_id: "ses_builder", model: "the-model" },
      { role: "guardian", session_id: "ses_guardian", model: "the-model" },
    ],
    blocked_reason: null,
  };
}

/** A snapshot of a run of the old version 0.1.0. */
function legacySnapshotOfRun(): Record<string, unknown> {
  return {
    schema_version: "0.1.0",
    run_id: "run_legacy",
    written_at: "2026-11-19T10:00:00.000Z",
    run: {
      state: "active",
      task_ref: "B1-S1-O",
      project_ref: "proj-1",
      started_at: "2026-11-19T09:00:00.000Z",
      deadline_at: "2026-11-19T12:00:00.000Z",
      updated_at: "2026-11-19T10:00:00.000Z",
      budget: { total: 8, reserved: 1, consumed: 3 },
    },
    dispatches: [
      { seq: 1, source: "contract", target_role: "orchestrator", status: "sent", message_key: "msg_1" },
    ],
    reports: [{ role: "builder", outcome: "delivered", report_id: "rpt_1" }],
    pauses: [],
    blocked_reason: null,
  };
}

/** A snapshot of a version that nobody knows. */
function snapshotOfUnknownVersion(): Record<string, unknown> {
  const snapshot = snapshotOfRun();
  snapshot["schema_version"] = "0.9.9";
  return snapshot;
}

/** The reader of the panel, with the file system of the test. */
function readerOf() {
  return createProgressReader({
    readTextFile: async (path) => readFileSync(path, "utf8"),
  });
}

/**
 * The 32 moments of a real run that are not the heart beat of the host.
 *
 * They are the moments of the run of `run-09`: the start of the run, the
 * life of the five dispatches, the three work orders the roles handed back
 * (the last one closes the run), the two receipts and the end of the run.
 */
const REAL_EVENTS: readonly {
  readonly kind: string;
  readonly detail: Record<string, unknown>;
}[] = [
  { kind: "run.started", detail: { run_id: "run_real" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_1", target_role: "orchestrator" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_1", target_role: "orchestrator" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_1", target_role: "orchestrator" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_1", decision: "dispatch" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_1", status: "completed" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_2", target_role: "builder" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_2", target_role: "builder" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_2", target_role: "builder" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_2", status: "sent" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_2", decision: "dispatch" } },
  { kind: "report.accepted", detail: { dispatch_id: "dsp_2", role: "builder" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_2", status: "completed" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_3", target_role: "guardian" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_3", target_role: "guardian" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_3", target_role: "guardian" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_3", status: "sent" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_3", decision: "dispatch" } },
  { kind: "report.accepted", detail: { dispatch_id: "dsp_3", role: "guardian" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_3", status: "completed" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_4", target_role: "builder" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_4", target_role: "builder" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_4", target_role: "builder" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_4", decision: "dispatch" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_4", status: "completed" } },
  { kind: "dispatch.prepared", detail: { dispatch_id: "dsp_5", target_role: "orchestrator" } },
  { kind: "dispatch.claimed", detail: { dispatch_id: "dsp_5", target_role: "orchestrator" } },
  { kind: "dispatch.sent", detail: { dispatch_id: "dsp_5", target_role: "orchestrator" } },
  { kind: "intent.accepted", detail: { dispatch_id: "dsp_5", decision: "summarize" } },
  { kind: "dispatch.updated", detail: { dispatch_id: "dsp_5", status: "completed" } },
  { kind: "run.continued", detail: { reason: "the host continued the run" } },
  { kind: "run.completed", detail: { reason: "the three roles are closed" } },
];

/** The number of the events of the run. */
const REAL_EVENT_COUNT = 1225;

/** The number of the heart beats of the host among them. */
const REAL_WAITING_COUNT = 1193;

/** The moment of the event of the given number. */
function realMomentOf(seq: number): string {
  return new Date(Date.parse("2026-11-19T09:00:00.000Z") + (seq - 1) * 500).toISOString();
}

/**
 * A snapshot of the shape a real run wrote.
 *
 * These are the facts of the run of `run-09`: 1225 events of which 1193
 * are the heart beat of the host, 3 work orders of which the third one
 * closes the run and names no role, 3 sessions, 5 dispatches, 2 receipts
 * and no pause.
 */
function realSnapshotOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const events: Record<string, unknown>[] = [];
  let seq = 0;
  const push = (kind: string, detail: Record<string, unknown>): void => {
    seq += 1;
    events.push({
      seq,
      kind,
      detail: JSON.stringify(detail),
      created_at: realMomentOf(seq),
    });
  };
  for (const event of REAL_EVENTS) {
    push(event.kind, event.detail);
    for (let index = 0; index < 37; index += 1) {
      push("dispatch.waiting", { dispatch_id: "dsp_2", target_role: "builder" });
    }
  }
  while (events.length < REAL_EVENT_COUNT) {
    push("dispatch.waiting", { dispatch_id: "dsp_2", target_role: "builder" });
  }

  return {
    schema_version: "0.2.0",
    run_id: "run_real",
    written_at: "2026-11-19T10:30:00.000Z",
    run: {
      state: "completed",
      task_ref: "B1-S1-Q",
      project_ref: "proj-1",
      started_at: "2026-11-19T09:00:00.000Z",
      deadline_at: "2026-11-19T12:00:00.000Z",
      updated_at: "2026-11-19T10:30:00.000Z",
      budget: { total: 20, reserved: 0, consumed: 5 },
    },
    dispatches: [
      {
        seq: 1,
        source: "contract",
        target_role: "orchestrator",
        status: "completed",
        message_key: "msg_1",
        dispatch_id: "dsp_1",
        created_at: "2026-11-19T09:00:00.000Z",
        budget_cost: 1,
        intent_ref: "int_1",
        report_ref: null,
      },
      {
        seq: 2,
        source: "orchestrator",
        target_role: "builder",
        status: "completed",
        message_key: "msg_2",
        dispatch_id: "dsp_2",
        created_at: "2026-11-19T09:00:00.500Z",
        budget_cost: 1,
        intent_ref: "int_2",
        report_ref: "rpt_1",
      },
      {
        seq: 3,
        source: "orchestrator",
        target_role: "guardian",
        status: "completed",
        message_key: "msg_3",
        dispatch_id: "dsp_3",
        created_at: "2026-11-19T09:00:01.000Z",
        budget_cost: 1,
        intent_ref: "int_3",
        report_ref: "rpt_2",
      },
      {
        seq: 4,
        source: "orchestrator",
        target_role: "builder",
        status: "completed",
        message_key: "msg_4",
        dispatch_id: "dsp_4",
        created_at: "2026-11-19T09:00:01.500Z",
        budget_cost: 1,
        intent_ref: "int_4",
        report_ref: null,
      },
      {
        seq: 5,
        source: "orchestrator",
        target_role: "orchestrator",
        status: "completed",
        message_key: "msg_5",
        dispatch_id: "dsp_5",
        created_at: "2026-11-19T09:00:02.000Z",
        budget_cost: 1,
        intent_ref: "int_5",
        report_ref: null,
      },
    ],
    reports: [
      {
        role: "builder",
        outcome: "delivered",
        report_id: "rpt_1",
        summary: "the builder did the work",
        artifacts: ["packages/maef-gui/src/progress-view.ts"],
        findings: ["one finding of the builder"],
      },
      {
        role: "guardian",
        outcome: "approved",
        report_id: "rpt_2",
        summary: "the guardian checked the work",
        artifacts: [],
        findings: [],
      },
    ],
    pauses: [],
    events,
    intents: [
      {
        decision: "dispatch",
        target_role: "builder",
        reason: "the builder has to do the work",
        instruction: "write the code",
        known_state: "the files are read",
        next_steps: ["the builder writes the code"],
        unknown_effects: ["the build may fail"],
      },
      {
        decision: "dispatch",
        target_role: "guardian",
        reason: "the guardian has to check the work",
        instruction: "check the code",
        known_state: "the builder is done",
        next_steps: ["the guardian checks the code"],
        unknown_effects: ["the check may find a defect"],
      },
      {
        // The work order that closes the run names no role: the contract
        // of the intent does not ask for one and the key is not here.
        decision: "summarize",
        reason: "the three roles are done",
        instruction: "close the run",
        known_state: "the three roles handed back their receipts",
        next_steps: ["the run is closed"],
        unknown_effects: [],
      },
    ],
    sessions: [
      { role: "orchestrator", session_id: "ses_orch", model: "the-model" },
      { role: "builder", session_id: "ses_builder", model: "the-model" },
      { role: "guardian", session_id: "ses_guardian", model: "the-model" },
    ],
    blocked_reason: null,
    ...overrides,
  };
}

describe("the snapshot of the work loop", () => {
  it("is written where the panel reads it", () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);
      expect(written.path).toBe(progressSnapshotPath(root));

      const content = readFileSync(written.path, "utf8");
      const parsed = parseProgressSnapshot(JSON.parse(content));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.value.runId).toBe("run_integration");
      expect(parsed.value.budget.consumed).toBe(3);
      expect(parsed.value.dispatches).toHaveLength(2);
      expect(parsed.value.events).toHaveLength(2);
      expect(parsed.value.intents).toHaveLength(1);
      expect(parsed.value.sessions).toHaveLength(3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("leaves no temporary file behind and is always complete", () => {
    const root = projectRoot();
    try {
      for (let index = 0; index < 5; index += 1) {
        const snapshot = snapshotOfRun();
        (snapshot["run"] as Record<string, unknown>)["updated_at"] = `2026-11-19T10:0${index}:00.000Z`;
        const written = writeProgressSnapshot(root, snapshot);
        expect(written.ok).toBe(true);
        // The file that is on the disk is always a whole snapshot.
        const parsed = parseProgressSnapshot(JSON.parse(readFileSync(written.path, "utf8")));
        expect(parsed.ok).toBe(true);
      }
      const files = readdirSync(join(root, ".maef", "work"));
      expect(files).toEqual(["progress.json"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports a write that fails instead of throwing", () => {
    const root = projectRoot();
    try {
      // A file where the directory of the snapshot should be: the write
      // cannot succeed and it may not throw.
      writeFileSync(join(root, ".maef"), "this is a file, not a directory");
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(false);
      expect(written.detail).not.toBe("");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the panel reads the snapshot and nothing else", () => {
  it("reads the same files when the snapshot carries the verifiable keys", async () => {
    const root = projectRoot();
    try {
      // The snapshot of a delivery that carries the verifiable part of the
      // version 0.2.0 of the report.
      const verifiable = snapshotOfRun();
      const report = (verifiable["reports"] as Record<string, unknown>[])[0]!;
      report["artifact_details"] = [
        {
          kind: "file",
          path: "packages/maef-orchestrator/src/contracts.ts",
          version: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
        },
      ];
      report["ac_refs"] = ["AC-013", "F-02"];
      report["test_evidence"] = [
        {
          command: "pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts",
          exit_code: 0,
          covers: ["AC-013"],
        },
      ];
      report["limitations"] = ["the command of the Guardian was not run"];
      report["open_items"] = ["the contract of the report is still the version 0.1.0"];

      const readsOf = async (snapshot: Record<string, unknown>): Promise<string[]> => {
        const read: string[] = [];
        const reader = createProgressReader({
          readTextFile: async (path) => {
            read.push(path);
            return readFileSync(path, "utf8");
          },
        });
        const written = writeProgressSnapshot(root, snapshot);
        expect(written.ok).toBe(true);
        const panel = await reader.readProgressForProjectRoot(root);
        expect(panel.kind).toBe("ready");
        return read;
      };

      const before = await readsOf(snapshotOfRun());
      const after = await readsOf(verifiable);

      // The panel reads the same files and no other one: the new keys of
      // the snapshot do not open a new door.
      expect(after).toEqual(before);
      // Everything the panel reads is inside the work directory of the
      // project, and the snapshot of the run is one of them.
      const normalize = (value: string): string => value.replace(/\\/g, "/");
      const workDirectory = normalize(join(root, ".maef", "work"));
      for (const path of after) {
        expect(normalize(path).startsWith(workDirectory)).toBe(true);
      }
      expect(after.map(normalize)).toContain(normalize(progressSnapshotPath(root)));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the CLI and the desktop panel read the same snapshot", () => {
  it("render the same text", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);

      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");

      // The two texts are the same word for word.
      expect(panel.kind === "ready" ? panel.text : "").toBe(cliText);
      expect(cliText).toContain("运行标识: run_integration");
      expect(cliText).toContain("快照写入时刻:");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("say the same thing when there is no snapshot", async () => {
    const root = projectRoot();
    try {
      const cliText = renderProgressSnapshotOf(root);
      const reader = createProgressReader({
        readTextFile: async () => null,
      });
      const panel = await reader.readProgressForProjectRoot(root);

      expect(cliText).toContain("没有可用的进度");
      expect(panel.kind).toBe("unavailable");
      expect(panel.kind === "unavailable" ? panel.text : "").toBe(cliText);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("say the same thing when the snapshot is not a snapshot", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, { nonsense: true });
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);

      expect(cliText).toContain("没有可用的进度");
      expect(panel.kind).toBe("unavailable");
      expect(panel.kind === "unavailable" ? panel.text : "").toBe(cliText);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("say the same thing when the version of the snapshot is one nobody knows", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, snapshotOfUnknownVersion());
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);

      // The panel fails closed: it says why the snapshot was refused and
      // it names the version it does not know. It is never a blank page.
      expect(panel.kind).toBe("unavailable");
      expect(panel.kind === "unavailable" ? panel.text : "").toBe(cliText);
      expect(cliText).toContain("没有可用的进度");
      expect(cliText).toContain("0.9.9");
      if (panel.kind === "unavailable") expect(panel.reason).toContain("0.9.9");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("read a snapshot of the old version 0.1.0", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, legacySnapshotOfRun());
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;

      // The old snapshot is still read: the two texts are the same word
      // for word.
      expect(panel.text).toBe(cliText);

      // The sections the old snapshot does not carry are empty and not
      // wrong, and no number of them is invented.
      expect(panel.board.events).toHaveLength(0);
      expect(panel.board.intents).toHaveLength(0);
      expect(panel.board.sessions).toHaveLength(0);
      expect(panel.board.dispatches[0]?.budgetCost).toBeNull();
      expect(panel.board.dispatches[0]?.createdAt).toBe("");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("give the panel the structured board of the same snapshot", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;

      // The board and the text are the same snapshot: the panel never
      // renders a second meaning of its own.
      expect(panel.board.runId).toBe("run_integration");
      expect(panel.board.state).toBe("active");
      expect(panel.board.budget.consumed).toBe(3);
      expect(panel.board.dispatches).toHaveLength(2);
      expect(panel.board.events).toHaveLength(2);
      expect(panel.board.intents).toHaveLength(1);
      expect(panel.board.sessions).toHaveLength(3);
      expect(panel.text).toBe(cliText);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("show on the panel no number that the raw text does not carry", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;

      const view = buildPanelView(panel.board, panel.text);

      // The counts of the folds are the counts of the entries the raw text
      // lists under the same title.
      const lines = cliText.split("\n");
      const section = (title: string, prefix: string): number => {
        const body: string[] = [];
        for (const line of lines.slice(lines.findIndex((line) => line.trim() === title) + 1)) {
          if (line.trim() === "" || !line.startsWith("  ")) break;
          if (line.startsWith(prefix)) body.push(line);
        }
        return body.length;
      };

      expect(view.dispatchTable).toHaveLength(section("派发时间线:", "  "));
      expect(view.reports).toHaveLength(section("报告回执:", "  "));
      expect(view.pauses).toHaveLength(section("暂停原因:", "  - "));

      // Every number of the budget is in the raw text.
      expect(cliText).toContain(`总量 ${view.header.budget.total}`);
      expect(cliText).toContain(`预留 ${view.header.budget.reserved}`);
      expect(cliText).toContain(`已用 ${view.header.budget.consumed}`);

      // The number of every dispatch is in the raw text as well. The raw
      // text names the roles by their identifier; the panel shows the name
      // of the person and keeps the identifier on the row.
      for (const row of view.dispatchTable) {
        expect(cliText).toContain(`${row.seq}  ${row.sourceRaw} -> ${row.targetRoleRaw}`);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * The rounds of the project (D-01).
 *
 * The host writes the snapshot of every round below the root of the project
 * and an index of them. The panel reads those files and **writes nothing**:
 * a read-only panel that wrote a file would change the very thing it shows.
 */
describe("the rounds of the project", () => {
  it("gives the panel the words of the CLI for the round the host wrote", async () => {
    const root = projectRoot();
    try {
      // The host writes the snapshot of the current round and the copy of
      // that round: the two are the same bytes.
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);
      const round = writeProgressRoundSnapshot(root, snapshotOfRun());
      expect(round.ok).toBe(true);

      // The CLI renders the snapshot of the current round.
      const cliText = renderProgressSnapshotOf(root);

      // The panel reads the copy of that round out of the rounds directory.
      const panel = await readerOf().readRoundForProjectRoot(root, "run_integration");
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;
      expect(panel.text).toBe(cliText);
      expect(panel.board.runId).toBe("run_integration");

      // The panel wrote nothing at all: the bytes of the two files are the
      // bytes of the host and the directory of the work holds what the
      // host put there.
      expect(readFileSync(progressSnapshotPath(root), "utf8")).toBe(
        readFileSync(progressRoundSnapshotPath(root, "run_integration"), "utf8"),
      );
      expect(readdirSync(join(root, ".maef", "work")).sort()).toEqual([
        "latest-round.json",
        "progress.json",
        "rounds",
      ]);
      expect(readdirSync(join(root, ".maef", "work", "rounds")).sort()).toEqual([
        "index.json",
        "run_integration.json",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("lists the rounds of the project for the picker of the panel", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);
      const round = writeProgressRoundSnapshot(root, snapshotOfRun());
      expect(round.ok).toBe(true);

      const rounds = await readerOf().listRoundsForProjectRoot(root);
      expect(rounds.kind).toBe("ready");
      if (rounds.kind !== "ready") return;
      // The round of the run is the one that runs now, and the index of the
      // host names it.
      expect(rounds.rounds.map((entry) => entry.runId)).toEqual(["run_integration"]);
      expect(rounds.currentRunId).toBe("run_integration");
      // The index of the host is where the picker learns the round from.
      expect(readFileSync(progressRoundIndexPath(root), "utf8")).toContain("run_integration");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("lists the rounds of the project newest first and reads an older round of it", async () => {
    const root = projectRoot();
    try {
      // The host writes two rounds: the older one first and the newer one
      // after it. The newer one is the round that runs now.
      const older = snapshotOfRun();
      older["run_id"] = "run_older";
      older["written_at"] = "2026-11-19T09:00:00.000Z";
      const newer = snapshotOfRun();
      newer["run_id"] = "run_newer";
      newer["written_at"] = "2026-11-19T11:00:00.000Z";

      const written = writeProgressSnapshot(root, newer);
      expect(written.ok).toBe(true);
      const first = writeProgressRoundSnapshot(root, older);
      expect(first.ok).toBe(true);
      const second = writeProgressRoundSnapshot(root, newer);
      expect(second.ok).toBe(true);

      // The bytes of the host before the panel reads anything.
      const before = readFileSync(progressSnapshotPath(root), "utf8");

      const rounds = await readerOf().listRoundsForProjectRoot(root);
      expect(rounds.kind).toBe("ready");
      if (rounds.kind !== "ready") return;
      // The newest round comes first, and the round that runs now is the
      // one the host named.
      expect(rounds.rounds.map((entry) => entry.runId)).toEqual([
        "run_newer",
        "run_older",
      ]);
      expect(rounds.currentRunId).toBe("run_newer");

      // The body of the older round is still there and is the body of that
      // round and not of the round that runs now.
      const olderRound = await readerOf().readRoundForProjectRoot(root, "run_older");
      expect(olderRound.kind).toBe("ready");
      if (olderRound.kind !== "ready") return;
      expect(olderRound.board.runId).toBe("run_older");

      // The panel wrote nothing at all: the bytes of the snapshot of the
      // current round are the bytes of the host, and the directory of the
      // work holds what the host put there.
      expect(readFileSync(progressSnapshotPath(root), "utf8")).toBe(before);
      expect(readdirSync(join(root, ".maef", "work")).sort()).toEqual([
        "latest-round.json",
        "progress.json",
        "rounds",
      ]);
      expect(readdirSync(join(root, ".maef", "work", "rounds")).sort()).toEqual([
        "index.json",
        "run_newer.json",
        "run_older.json",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses an unsafe run id and reads no file at all", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);
      const round = writeProgressRoundSnapshot(root, snapshotOfRun());
      expect(round.ok).toBe(true);

      const read: string[] = [];
      const reader = createProgressReader({
        readTextFile: async (path) => {
          read.push(path);
          return readFileSync(path, "utf8");
        },
      });

      for (const unsafe of ["../../secrets", "a/b", "..", ".hidden", "run a", ""]) {
        const result = await reader.readRoundForProjectRoot(root, unsafe);
        expect(result.kind).toBe("unavailable");
        if (result.kind !== "unavailable") return;
        expect(result.reason).toContain("不认识这一轮");
      }

      // Not one file was read: an unsafe run id never reaches the disk.
      expect(read).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("says that a project has no round when the host wrote none", async () => {
    const root = projectRoot();
    try {
      // Only the snapshot of the current round: the host wrote no copy and
      // no index, so the picker has nothing to show.
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);

      const rounds = await readerOf().listRoundsForProjectRoot(root);
      expect(rounds.kind).toBe("unavailable");
      if (rounds.kind !== "unavailable") return;
      expect(rounds.reason).toContain("还没有任何一轮");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the status of the work loop in text", () => {
  it("says that there is no progress when there is no ledger", () => {
    const root = projectRoot();
    try {
      const text = statusWorkLoopText({ runId: "run_integration", runDir: root });
      expect(text).toContain("没有可用的进度");
      expect(text).toContain("work-loop.db");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * The whole way from the file on the disk to the cards of the panel, with
 * the snapshot of a real run.
 *
 * The defects of run-09 were found here: the panel refused the snapshot of
 * its own host, and its timeline held the 1193 heart beats of the host.
 */
describe("the snapshot of a real run on the disk", () => {
  it("is read by the CLI and by the panel in the same words", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, realSnapshotOf());
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);

      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;
      expect(panel.text).toBe(cliText);
      expect(cliText).toContain("运行标识: run_real");
      expect(cliText).toContain("预算: 总量 20 / 预留 0 / 已用 5");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("gives the panel the whole run and not the heart beats of the host", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, realSnapshotOf());
      expect(written.ok).toBe(true);

      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;

      // The snapshot is the record of what happened: every heart beat of
      // the host is in it.
      expect(panel.board.events).toHaveLength(REAL_EVENT_COUNT);
      expect(
        panel.board.events.filter((event) => event.kind === "dispatch.waiting"),
      ).toHaveLength(REAL_WAITING_COUNT);
      expect(panel.board.intents).toHaveLength(3);
      expect(panel.board.sessions).toHaveLength(3);
      expect(panel.board.dispatches).toHaveLength(5);
      expect(panel.board.reports).toHaveLength(2);
      expect(panel.board.pauses).toHaveLength(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("shows the 32 moments of the run and not the 1225 events of the snapshot", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, realSnapshotOf());
      expect(written.ok).toBe(true);

      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;

      const view = buildPanelView(panel.board, panel.text);
      expect(view.timeline).toHaveLength(32);
      expect(view.timeline.length).toBe(REAL_EVENT_COUNT - REAL_WAITING_COUNT);
      for (const entry of view.timeline) {
        expect(entry.label).not.toBe("dispatch.waiting");
      }
      expect(view.blocks.find((block) => block.id === "timeline")?.count).toBe(32);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is refused by both sides when a work order that is not a summary names no role", async () => {
    const root = projectRoot();
    try {
      const raw = realSnapshotOf();
      const intents = raw["intents"] as Record<string, unknown>[];
      delete intents[0]!["target_role"];
      const written = writeProgressSnapshot(root, raw);
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);

      // The strictness is not weakened: the snapshot is refused as a whole
      // and both sides say the same thing about it.
      expect(cliText).toContain("没有可用的进度");
      expect(panel.kind).toBe("unavailable");
      expect(panel.kind === "unavailable" ? panel.text : "").toBe(cliText);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is read by both sides in its old shape", async () => {
    const root = projectRoot();
    try {
      const raw = realSnapshotOf();
      delete raw["events"];
      delete raw["intents"];
      delete raw["sessions"];
      raw["schema_version"] = "0.1.0";
      const written = writeProgressSnapshot(root, raw);
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;

      // The sections the old snapshot does not carry are empty and not
      // wrong.
      expect(panel.text).toBe(cliText);
      expect(panel.board.events).toHaveLength(0);
      expect(panel.board.intents).toHaveLength(0);
      expect(panel.board.sessions).toHaveLength(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is refused by both sides with a reason when the version is one nobody knows", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, realSnapshotOf({ schema_version: "0.9.9" }));
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);

      expect(cliText).toContain("没有可用的进度");
      expect(cliText).toContain("0.9.9");
      expect(panel.kind).toBe("unavailable");
      expect(panel.kind === "unavailable" ? panel.text : "").toBe(cliText);
      if (panel.kind === "unavailable") expect(panel.reason).toContain("0.9.9");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * The frozen snapshot of run-11 on the disk.
 *
 * The fixture is the redacted copy of the snapshot that run-11 really
 * wrote; it carries a work order with `decision` `pause` and **no** target
 * role at all. The defect R-FIX-32 was that both sides refused the whole
 * snapshot because of it.
 *
 * The fixture is a **test** input: the product reads the snapshot of the
 * project it was granted and nothing else. The assertions below are
 * invariants and not the counts of that one run.
 */
describe("the frozen snapshot of run-11 on the disk", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const fixtureText = readFileSync(
    join(
      here,
      "..",
      "..",
      "plugins",
      "maef-desktop-panel",
      "tests",
      "fixtures",
      "run-11-progress.redacted.json",
    ),
    "utf8",
  );

  it("is read by the CLI and by the panel in the same words", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, JSON.parse(fixtureText));
      expect(written.ok).toBe(true);

      const cliText = renderProgressSnapshotOf(root);
      const panel = await readerOf().readProgressForProjectRoot(root);

      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;
      expect(panel.text).toBe(cliText);

      // The work order that pauses names no role and both sides read it.
      const pausing = panel.board.intents.find((intent) => intent.decision === "pause");
      expect(pausing).toBeDefined();
      expect(pausing?.targetRole).toBe("");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("gives the panel the three cards of the names of the owner", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, JSON.parse(fixtureText));
      expect(written.ok).toBe(true);

      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;

      const view = buildPanelView(panel.board, panel.text);
      // The card of a role shows the name of the person and the post of
      // the web panel in one line, and the identifier of the system stays
      // a field of its own.
      expect(view.sessions.map((session) => session.title)).toEqual([
        "摩根 Morgan（编排者 Orchestrator）",
        "利奥 Leo（构建者 Builder）",
        "克莱尔 Claire（监督者 Guardian）",
      ]);
      // The identifier of the system stays on the card.
      expect(view.sessions.map((session) => session.role)).toEqual([
        "orchestrator",
        "builder",
        "guardian",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * The board of the work loop in the full-screen view (run-23).
 *
 * The panel may be seen full screen. The full-screen view holds the **same**
 * panel, so it holds the **same** board of the work loop, of the **same**
 * poll and of the **same** bridge of the main process.
 */
describe("the board of the work loop in the full-screen view", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const pluginSrc = join(here, "..", "..", "plugins", "maef-desktop-panel", "src");

  /** The source of a file of the plugin. */
  function sourceOf(name: string): string {
    return readFileSync(join(pluginSrc, name), "utf8");
  }

  /** How many times a text is in a text. */
  function countOf(haystack: string, needle: string): number {
    return haystack.split(needle).length - 1;
  }

  it("polls the board once and asks the main process three times", () => {
    const gui = sourceOf("gui.tsx");
    const files = [
      "bridge.ts",
      "contract.ts",
      "core-access.ts",
      "gui.tsx",
      "main.ts",
      "node-fs.ts",
      "panel-controller.ts",
      "panel-view.ts",
      "panel.tsx",
      "progress-read.ts",
      "team-avatars.ts",
    ];
    let polls = 0;
    for (const name of files) polls += countOf(sourceOf(name), "setInterval(");
    expect(polls).toBe(1);
    expect(gui).toContain("}, 2000);");
    expect(countOf(gui, "client.")).toBe(3);
  });

  it("shows the same board of the work loop in the full-screen view", async () => {
    const root = projectRoot();
    try {
      const written = writeProgressSnapshot(root, snapshotOfRun());
      expect(written.ok).toBe(true);

      const panel = await readerOf().readProgressForProjectRoot(root);
      expect(panel.kind).toBe("ready");
      if (panel.kind !== "ready") return;

      const view = buildPanelView(panel.board, panel.text);
      // The board of the work loop is the one of the web panel, in the two
      // views alike.
      expect(view.dispatchTable).toHaveLength(2);
      expect(view.reports).toHaveLength(1);
      expect(view.sessions).toHaveLength(3);
      expect(view.timeline[0]?.momentText).toMatch(/^\d{2}:\d{2}:\d{2}$/);

      // The full-screen view holds that very board: one component, one
      // place that renders it there.
      const panelSource = sourceOf("panel.tsx");
      const tag = "<" + "TeamPanel";
      expect(countOf(panelSource, tag)).toBe(1);
      const full = panelSource.slice(panelSource.indexOf("export function TeamFullScreen("));
      expect(full).toContain(tag);
      expect(full).toContain("props.progress");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
