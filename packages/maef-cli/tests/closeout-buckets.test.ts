/**
 * The three buckets of the closeout: 取到, 本地可证 and 明确不可取.
 *
 * Every item of the list of what the round has to prove lands in one of
 * the three buckets, and the bucket is derived from two things only: the
 * verdict of the item (did the round really take the reading?) and the
 * declaration of the item itself (the registry of the real rounds says how
 * the item is closed). The closeout prints the buckets and the known
 * boundaries, and it writes nothing into any ledger.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { makeRoundFixture } from "../../maef-runner/tests/helpers.js";
import { readRoundCloseout, renderRoundCloseout } from "../src/closeout.js";

type Fixture = ReturnType<typeof makeRoundFixture>;

/** The task book of a round that carries the given items of the list. */
function taskInputWith(items: readonly string[]): string {
  const bullets = items.map((item) => `- ${item}`).join("\n");
  return `# the task of the fixture\n\n## 本轮要验清单\n\n${bullets}\n`;
}

/**
 * The registry of the real rounds, written into the installation of the
 * fixture. The installation is read only for the closeout, so the registry
 * is written before the round is read and never written by it.
 */
function writeRegistry(fixture: Fixture, rounds: readonly unknown[]): void {
  const file = join(fixture.paths.installRoot, ".sop", "real-round-registry.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ rounds }, null, 2)}\n`, "utf8");
}

/** One claim of a role, with the items of the list that it covers. */
interface ReportClaim {
  readonly role: string;
  readonly command: string;
  readonly exit_code: number;
  readonly covers?: readonly string[];
}

/** The ledger of the round: one report per claim, one run, one binding. */
function writeLedger(fixture: Fixture, claims: readonly ReportClaim[]): void {
  mkdirSync(dirname(fixture.paths.dbFile), { recursive: true });
  const db = new DatabaseSync(fixture.paths.dbFile);
  db.exec(`
    CREATE TABLE work_loop_runs (run_id TEXT, state TEXT, budget_total INTEGER, budget_consumed INTEGER, budget_reserved INTEGER);
    CREATE TABLE work_loop_dispatches (run_id TEXT, status TEXT);
    CREATE TABLE work_loop_reports (run_id TEXT, role TEXT, body TEXT);
    CREATE TABLE work_loop_intents (run_id TEXT);
    CREATE TABLE work_loop_events (run_id TEXT, seq INTEGER, kind TEXT, detail TEXT);
    CREATE TABLE work_loop_bindings (role TEXT, session_id TEXT);
  `);
  db.prepare("INSERT INTO work_loop_runs VALUES (?,?,?,?,?)").run(
    fixture.spec.run_id,
    "completed",
    16,
    5,
    0,
  );
  db.prepare("INSERT INTO work_loop_bindings VALUES (?,?)").run("builder", "ses_builder");
  const insert = db.prepare("INSERT INTO work_loop_reports VALUES (?,?,?)");
  for (const claim of claims) {
    insert.run(
      fixture.spec.run_id,
      claim.role,
      JSON.stringify({
        outcome: "delivered",
        test_evidence: [
          {
            command: claim.command,
            exit_code: claim.exit_code,
            covers: claim.covers ?? [],
          },
        ],
      }),
    );
  }
  db.close();
}

/** The database of the instance: the shell calls that the runtime recorded. */
function writeInstance(fixture: Fixture, calls: readonly { command: string; exit: number }[]): void {
  mkdirSync(fixture.paths.instanceDataDir, { recursive: true });
  const db = new DatabaseSync(join(fixture.paths.instanceDataDir, "opencode.db"));
  db.exec(
    "CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT)",
  );
  const insert = db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)");
  calls.forEach((call, index) => {
    insert.run(
      `m${index}`,
      "ses_builder",
      "assistant",
      index + 1,
      0,
      0,
      JSON.stringify({
        time: {},
        content: [
          {
            type: "tool",
            id: `t${index}`,
            name: "shell",
            executed: false,
            state: {
              status: "completed",
              input: { command: call.command },
              metadata: { exit: call.exit },
            },
          },
        ],
      }),
    );
  });
  db.close();
}

describe("the three buckets of the closeout", () => {
  it("puts a reading that the round really took into 取到", () => {
    const fixture = makeRoundFixture({
      runId: "run-bucket-taken",
      threeRoots: true,
      taskInput: taskInputWith(["A1 第一次读数"]),
    });
    try {
      writeRegistry(fixture, [
        {
          id: "maef-bucket-taken",
          date: "2026-12-05",
          verification_checklist: ["A1 第一次读数"],
          checklist_homes: [{ item: "A1", id: "F-TAKEN" }],
          findings: [
            { id: "F-TAKEN", kind: "only_real_round", note: "只有真实轮次能取到这条读数" },
          ],
        },
      ]);
      writeLedger(fixture, [
        { role: "builder", command: "pnpm run typecheck", exit_code: 0, covers: ["A1"] },
      ]);
      writeInstance(fixture, [{ command: "pnpm run typecheck", exit: 0 }]);
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.checklist.length).toBe(1);
      // The round really took the reading: the runtime confirms the command.
      expect(closeout.checklist[0]!.verdict).toBe("passed");
      // A reading that the round took is 取到, whatever the item declares.
      expect(closeout.checklist[0]!.disposition.bucket).toBe("obtained");
      expect(closeout.buckets.obtained).toBe(1);
      expect(closeout.buckets.locally_provable).toBe(0);
      expect(closeout.buckets.not_obtainable).toBe(0);
    } finally {
      fixture.cleanup();
    }
  });

  it("puts a reading that the round took and that failed into 取到 too", () => {
    const fixture = makeRoundFixture({
      runId: "run-bucket-failed",
      threeRoots: true,
      taskInput: taskInputWith(["A1 第一次读数"]),
    });
    try {
      writeRegistry(fixture, [
        {
          id: "maef-bucket-failed",
          date: "2026-12-05",
          verification_checklist: ["A1 第一次读数"],
          checklist_homes: [{ item: "A1", id: "F-FAILED" }],
          findings: [{ id: "F-FAILED", kind: "only_real_round", note: "只有真实轮次能取到这条读数" }],
        },
      ]);
      writeLedger(fixture, [
        { role: "builder", command: "pnpm run typecheck", exit_code: 0, covers: ["A1"] },
      ]);
      // The runtime measured another exit code: the reading failed.
      writeInstance(fixture, [{ command: "pnpm run typecheck", exit: 1 }]);
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.checklist[0]!.verdict).toBe("failed");
      // A reading that was taken and that failed was still taken.
      expect(closeout.checklist[0]!.disposition.bucket).toBe("obtained");
      expect(closeout.buckets.obtained).toBe(1);
    } finally {
      fixture.cleanup();
    }
  });

  it("puts a reading that nobody took but that a local test proves into 本地可证, and names the local test", () => {
    const fixture = makeRoundFixture({
      runId: "run-bucket-local",
      threeRoots: true,
      taskInput: taskInputWith(["B2 第二次读数"]),
    });
    try {
      writeRegistry(fixture, [
        {
          id: "maef-bucket-local",
          date: "2026-12-05",
          verification_checklist: ["B2 第二次读数"],
          checklist_homes: [{ item: "B2", id: "F-LOCAL" }],
          findings: [
            {
              id: "F-LOCAL",
              kind: "local_test",
              test: "packages/maef-cli/tests/closeout-buckets.test.ts",
              test_name: "the local case that proves the second reading",
            },
          ],
        },
      ]);
      // The report covers nothing of the list, so the reading was not taken.
      writeLedger(fixture, [
        { role: "builder", command: "pnpm run typecheck", exit_code: 0, covers: [] },
      ]);
      writeInstance(fixture, [{ command: "pnpm run typecheck", exit: 0 }]);
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.checklist[0]!.verdict).toBe("not_taken");
      expect(closeout.checklist[0]!.disposition.bucket).toBe("locally_provable");
      // The local test is named, and it is the one the registry names.
      expect(closeout.checklist[0]!.disposition.local_test).toContain(
        "packages/maef-cli/tests/closeout-buckets.test.ts",
      );
      expect(closeout.checklist[0]!.disposition.local_test).toContain(
        "the local case that proves the second reading",
      );
      expect(closeout.buckets.locally_provable).toBe(1);
      // It stays owed: it is not a known boundary.
      expect(closeout.known_boundaries.length).toBe(0);
      const text = renderRoundCloseout(closeout);
      expect(text).toContain("本地可证");
      expect(text).toContain("the local case that proves the second reading");
    } finally {
      fixture.cleanup();
    }
  });

  it("puts a reading that only a real round can take into 明确不可取, and it becomes a 已知边界", () => {
    const fixture = makeRoundFixture({
      runId: "run-bucket-bound",
      threeRoots: true,
      taskInput: taskInputWith(["C3 第三次读数"]),
    });
    try {
      writeRegistry(fixture, [
        {
          id: "maef-bucket-bound",
          date: "2026-12-05",
          verification_checklist: ["C3 第三次读数"],
          checklist_homes: [{ item: "C3", id: "F-BOUND" }],
          findings: [
            { id: "F-BOUND", kind: "only_real_round", note: "这条读数只有真实轮次能取到" },
          ],
        },
      ]);
      writeLedger(fixture, [
        { role: "builder", command: "pnpm run typecheck", exit_code: 0, covers: [] },
      ]);
      writeInstance(fixture, [{ command: "pnpm run typecheck", exit: 0 }]);
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.checklist[0]!.verdict).toBe("not_taken");
      expect(closeout.checklist[0]!.disposition.bucket).toBe("not_obtainable");
      // The reason is the one the item itself declares.
      expect(closeout.checklist[0]!.disposition.reason).toBe("这条读数只有真实轮次能取到");
      expect(closeout.buckets.not_obtainable).toBe(1);
      // It is not owed any more: it is a known boundary now.
      expect(closeout.known_boundaries.length).toBe(1);
      expect(closeout.known_boundaries[0]!.reason).toBe("这条读数只有真实轮次能取到");
      const text = renderRoundCloseout(closeout);
      expect(text).toContain("已知边界");
      expect(text).toContain("不再欠修");
      expect(text).toContain("这条读数只有真实轮次能取到");
    } finally {
      fixture.cleanup();
    }
  });

  it("counts the three buckets in the summary of the closeout", () => {
    const fixture = makeRoundFixture({
      runId: "run-bucket-counts",
      threeRoots: true,
      taskInput: taskInputWith(["A1 第一次读数", "B2 第二次读数", "C3 第三次读数"]),
    });
    try {
      writeRegistry(fixture, [
        {
          id: "maef-bucket-counts",
          date: "2026-12-05",
          verification_checklist: ["A1 第一次读数", "B2 第二次读数", "C3 第三次读数"],
          checklist_homes: [
            { item: "A1", id: "F-A" },
            { item: "B2", id: "F-B" },
            { item: "C3", id: "F-C" },
          ],
          findings: [
            {
              id: "F-B",
              kind: "local_test",
              test: "packages/maef-cli/tests/closeout-buckets.test.ts",
              test_name: "the local case that proves the second reading",
            },
            { id: "F-C", kind: "only_real_round", note: "这条读数只有真实轮次能取到" },
          ],
        },
      ]);
      writeLedger(fixture, [
        { role: "builder", command: "pnpm run typecheck", exit_code: 0, covers: ["A1"] },
      ]);
      writeInstance(fixture, [{ command: "pnpm run typecheck", exit: 0 }]);
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.checklist.length).toBe(3);
      expect(closeout.buckets).toEqual({ obtained: 1, locally_provable: 1, not_obtainable: 1 });
      const text = renderRoundCloseout(closeout);
      expect(text).toContain("三桶判定：取到 1；本地可证 1；明确不可取 1。");
    } finally {
      fixture.cleanup();
    }
  });

  it("never invents a local test that nobody wrote", () => {
    const fixture = makeRoundFixture({
      runId: "run-bucket-pending",
      threeRoots: true,
      taskInput: taskInputWith(["D4 第四次读数"]),
    });
    try {
      writeRegistry(fixture, [
        {
          id: "maef-bucket-pending",
          date: "2026-12-05",
          verification_checklist: ["D4 第四次读数"],
          checklist_homes: [{ item: "D4", id: "F-PENDING" }],
          findings: [
            {
              id: "F-PENDING",
              kind: "local_test_pending",
              note: "本地用例还欠着，关闭路径是补一条真实轮次的读数",
            },
          ],
        },
      ]);
      writeLedger(fixture, [
        { role: "builder", command: "pnpm run typecheck", exit_code: 0, covers: [] },
      ]);
      writeInstance(fixture, [{ command: "pnpm run typecheck", exit: 0 }]);
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.checklist[0]!.disposition.bucket).toBe("locally_provable");
      // Nobody named a local test, so none is named.
      expect(closeout.checklist[0]!.disposition.local_test).toBeNull();
      expect(closeout.checklist[0]!.disposition.reason).toContain("本地用例还欠着");
      const text = renderRoundCloseout(closeout);
      expect(text).not.toContain("本地用例：");
      expect(text).not.toContain(".test.ts");
    } finally {
      fixture.cleanup();
    }
  });

  it("recognises the acceptance entry the item lands in, so a report that names it covers the item", () => {
    const item = "预防一·回答形状：角色第一次收到的消息里就写明它这次要交的东西的形状（归宿 `AC-223`）";
    const fixture = makeRoundFixture({
      runId: "run-bucket-acceptance",
      threeRoots: true,
      taskInput: taskInputWith([item]),
    });
    try {
      writeRegistry(fixture, [
        {
          id: "maef-bucket-acceptance",
          date: "2026-12-06",
          verification_checklist: [item],
          checklist_homes: [{ item: "预防一·回答形状", id: "F-AC" }],
          findings: [
            { id: "F-AC", kind: "only_real_round", note: "只有真实轮次能取到这条读数" },
          ],
        },
      ]);
      // The report names the acceptance entry the item lands in.
      writeLedger(fixture, [
        {
          role: "builder",
          command: "pnpm run typecheck",
          exit_code: 0,
          covers: ["AC-223 形状句随首条消息送达"],
        },
      ]);
      writeInstance(fixture, [{ command: "pnpm run typecheck", exit: 0 }]);
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      // The number of the acceptance entry is the number of the item.
      expect(closeout.checklist[0]!.id).toBe("AC-223");
      expect(closeout.checklist[0]!.verdict).toBe("passed");
      expect(closeout.checklist[0]!.disposition.bucket).toBe("obtained");
      expect(closeout.buckets.obtained).toBe(1);
    } finally {
      fixture.cleanup();
    }
  });

  it("puts a Chinese item that nobody covered into 本地可证, and names the local test", () => {
    const item = "乙·角色读面通道：角色读得到复核者工作区／要验清单／任务卡／轮次台账，读数归宿有登记（归宿 `AC-232`）";
    const fixture = makeRoundFixture({
      runId: "run-bucket-chinese",
      threeRoots: true,
      taskInput: taskInputWith([item]),
    });
    try {
      writeRegistry(fixture, [
        {
          id: "maef-bucket-chinese",
          date: "2026-12-06",
          verification_checklist: [item],
          checklist_homes: [{ item: "乙·角色读面通道", id: "F-CH" }],
          findings: [
            {
              id: "F-CH",
              kind: "local_test",
              test: "packages/maef-cli/tests/closeout-buckets.test.ts",
              test_name: "the local case that proves the second reading",
            },
          ],
        },
      ]);
      writeLedger(fixture, [
        { role: "builder", command: "pnpm run typecheck", exit_code: 0, covers: [] },
      ]);
      writeInstance(fixture, [{ command: "pnpm run typecheck", exit: 0 }]);
      const closeout = readRoundCloseout({ specFile: fixture.specFile });
      expect(closeout.checklist[0]!.id).toBe("AC-232");
      expect(closeout.checklist[0]!.verdict).toBe("not_taken");
      expect(closeout.checklist[0]!.disposition.bucket).toBe("locally_provable");
      expect(closeout.checklist[0]!.disposition.local_test).toContain(
        "packages/maef-cli/tests/closeout-buckets.test.ts",
      );
      expect(closeout.buckets.locally_provable).toBe(1);
    } finally {
      fixture.cleanup();
    }
  });
});
