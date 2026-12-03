import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  approvalCoversPlan,
  readBatch,
  readBatchAdvance,
  readBatchApproval,
  readBatchPlan,
  readNextTask,
  renderBatch,
  renderBatchAdvance,
  renderNextTask,
} from "../src/batch-commands";
import { digestOfBatchPlan } from "@maef/orchestrator";

/**
 * The batch plan and the batch approval, read from the outside.
 *
 * These are the entries that make a project level continuation a fact of
 * the framework: the plan is a persistent object, the approval of the
 * owner binds its digest, and the next task is derived from that
 * approval instead of being decided again for every task.
 */

const ROOT = process.cwd();
const SCHEMAS = join(ROOT, "schemas");
const PLAN_FILE = join(ROOT, "examples", "batch-plan.json");
const APPROVAL_FILE = join(ROOT, "examples", "batch-approval.json");

function withTempDir<T>(body: (directory: string) => T): T {
  const directory = mkdtempSync(join(tmpdir(), "maef-batch-"));
  try {
    return body(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function approvalWith(state: string, decision: unknown): Record<string, unknown> {
  const base = JSON.parse(readFileSync(APPROVAL_FILE, "utf8")) as Record<string, unknown>;
  return { ...base, state, decision };
}

describe("the plan of a batch", () => {
  it("reads the plan of the examples and says that it hangs together", () => {
    const reading = readBatchPlan(PLAN_FILE, SCHEMAS);
    expect(reading.ok).toBe(true);
    expect(reading.problems).toEqual([]);
    expect(reading.violations).toEqual([]);
    expect(reading.digest).toBe(digestOfBatchPlan(JSON.parse(readFileSync(PLAN_FILE, "utf8"))));
  });

  it("names every failure of a plan that does not hang together", () => {
    withTempDir((directory) => {
      const plan = JSON.parse(readFileSync(PLAN_FILE, "utf8")) as Record<string, unknown>;
      (plan["scope"] as Record<string, unknown>)["files"] = ["packages/maef-cli/src/**"];
      const file = join(directory, "plan.json");
      writeFileSync(file, JSON.stringify(plan), "utf8");
      const reading = readBatchPlan(file, SCHEMAS);
      expect(reading.ok).toBe(false);
      expect(reading.problems.some((entry) => entry.includes("超出批次范围"))).toBe(true);
    });
  });

  it("says that a plan file it cannot read is not a plan", () => {
    const reading = readBatchPlan(join(ROOT, "examples", "no-such-batch-plan.json"), SCHEMAS);
    expect(reading.ok).toBe(false);
    expect(reading.violations.length).toBeGreaterThan(0);
  });
});

describe("the approval of the owner", () => {
  it("does not cover a plan that it does not bind", () => {
    const cover = approvalCoversPlan(
      { state: "approved", decision: { actor_type: "human" }, batch_id: "EB-1", plan_sha256: "a".repeat(64), expires_at: "2027-01-01T00:00:00Z" } as never,
      "b".repeat(64),
      "EB-1",
    );
    expect(cover.covers).toBe(false);
    expect(cover.reason).toContain("摘要");
  });

  it("does not cover a plan when the record is not approved", () => {
    const cover = approvalCoversPlan(
      { state: "pending", decision: null, batch_id: "EB-1", plan_sha256: "a".repeat(64), expires_at: "2027-01-01T00:00:00Z" } as never,
      "a".repeat(64),
      "EB-1",
    );
    expect(cover.covers).toBe(false);
  });

  it("does not cover a plan when the record has expired", () => {
    const cover = approvalCoversPlan(
      { state: "approved", decision: { actor_type: "human" }, batch_id: "EB-1", plan_sha256: "a".repeat(64), expires_at: "2020-01-01T00:00:00Z" } as never,
      "a".repeat(64),
      "EB-1",
    );
    expect(cover.covers).toBe(false);
    expect(cover.reason).toContain("过期");
  });

  it("covers the plan it binds, when the decision of the human is there", () => {
    const digest = "a".repeat(64);
    const cover = approvalCoversPlan(
      { state: "approved", decision: { actor_type: "human" }, batch_id: "EB-1", plan_sha256: digest, expires_at: "2027-01-01T00:00:00Z" } as never,
      digest,
      "EB-1",
    );
    expect(cover.covers).toBe(true);
  });
});

describe("where the batch stands", () => {
  it("says the first task when the batch has not run", () => {
    const reading = readBatch(PLAN_FILE, { schemaDir: SCHEMAS });
    expect(reading.ok).toBe(true);
    expect(reading.next_task).toBe("B1-S1-CM");
    expect(reading.stopped).toBe(false);
  });

  it("says the task that comes after the one that is done", () => {
    withTempDir((directory) => {
      const stateFile = join(directory, "state.json");
      writeFileSync(
        stateFile,
        JSON.stringify({
          batch_id: "EB-2026-11-27-01",
          updated_at: "2026-11-27T00:00:00Z",
          tasks: {
            "B1-S1-CM": {
              status: "done",
              rework_count: 0,
              dispatches_used: 8,
              unknown_effects: [],
              out_of_scope_actions: 0,
              human_accepted: true,
            },
          },
        }),
        "utf8",
      );
      const reading = readBatch(PLAN_FILE, { stateFile, schemaDir: SCHEMAS });
      expect(reading.next_task).toBe("B1-S1-CN");
    });
  });

  it("renders the reading in the words of the owner", () => {
    const reading = readBatch(PLAN_FILE, { schemaDir: SCHEMAS });
    const text = renderBatch(reading);
    expect(text).toContain("下一张任务：B1-S1-CM");
    expect(text).toContain("没有开新一轮");
  });
});

describe("the next task under the approval", () => {
  it("is not given while the approval does not cover the plan", () => {
    const next = readNextTask(PLAN_FILE, { approvalFile: APPROVAL_FILE, schemaDir: SCHEMAS });
    expect(next.ok).toBe(false);
    expect(next.reason).toContain("批准");
  });

  it("is given when the approval of the owner covers the plan", () => {
    withTempDir((directory) => {
      const approvalFile = join(directory, "approval.json");
      writeFileSync(
        approvalFile,
        JSON.stringify(
          approvalWith("approved", {
            actor_type: "human",
            actor_id: "owner",
            decided_at: "2026-11-27T10:00:00Z",
            reason: "批准这个批次",
            verification_record: "docs/PROJECT_STATUS.md",
          }),
        ),
        "utf8",
      );
      const next = readNextTask(PLAN_FILE, { approvalFile, schemaDir: SCHEMAS });
      expect(next.ok).toBe(true);
      expect(next.task?.task_ref).toBe("B1-S1-CM");
      expect(next.needs_human_acceptance).toBe(true);
      expect(next.budget?.dispatches).toBe(8);
    });
  });

  it("says that an approval record that is approved and carries no decision is not a decision", () => {
    withTempDir((directory) => {
      const approvalFile = join(directory, "approval.json");
      writeFileSync(approvalFile, JSON.stringify(approvalWith("approved", null)), "utf8");
      const reading = readBatchApproval(approvalFile, SCHEMAS);
      expect(reading.approval).toBeNull();
      expect(reading.reason).toContain("没有负责人的决定");
    });
  });

  it("says that an approval record that does not hold together is not no record at all", () => {
    withTempDir((directory) => {
      const approvalFile = join(directory, "approval.json");
      writeFileSync(approvalFile, JSON.stringify({ ...approvalWith("pending", null), unknown_field: true }), "utf8");
      const reading = readBatchApproval(approvalFile, SCHEMAS);
      expect(reading.approval).toBeNull();
      expect(reading.violations.length).toBeGreaterThan(0);
    });
  });

  it("renders the next task in the words of the owner", () => {
    const next = readNextTask(PLAN_FILE, { schemaDir: SCHEMAS });
    const text = renderNextTask(next);
    expect(text).toContain("下一张任务取不到");
    expect(text).toContain("没有开新一轮");
  });
});

describe("the advance of the batch", () => {
  function approvedApproval(directory: string): string {
    const approvalFile = join(directory, "approval.json");
    writeFileSync(
      approvalFile,
      JSON.stringify(
        approvalWith("approved", {
          actor_type: "human",
          actor_id: "owner",
          decided_at: "2026-11-27T10:00:00Z",
          reason: "批准这个批次",
          verification_record: "docs/PROJECT_STATUS.md",
        }),
      ),
      "utf8",
    );
    return approvalFile;
  }

  it("does not advance while the approval of the owner does not cover the plan", () => {
    const advance = readBatchAdvance(PLAN_FILE, { approvalFile: APPROVAL_FILE, schemaDir: SCHEMAS });
    expect(advance.ok).toBe(false);
    expect(advance.reason).toContain("批准");
    expect(advance.action).toBe("advance_batch");
  });

  it("advances to the next task of the plan under one approval", () => {
    withTempDir((directory) => {
      const approvalFile = approvedApproval(directory);
      const advance = readBatchAdvance(PLAN_FILE, { approvalFile, schemaDir: SCHEMAS });
      expect(advance.ok).toBe(true);
      expect(advance.next_task).toBe("B1-S1-CM");
      expect(advance.needs_human_acceptance).toBe(true);
      expect(advance.budget?.dispatches).toBe(8);
      expect(advance.stopped).toBe(false);
    });
  });

  it("stops on the countable condition and says which one stopped it", () => {
    withTempDir((directory) => {
      const approvalFile = approvedApproval(directory);
      const stateFile = join(directory, "state.json");
      writeFileSync(
        stateFile,
        JSON.stringify({
          batch_id: "EB-2026-11-27-01",
          updated_at: "2026-11-27T00:00:00Z",
          tasks: {
            "B1-S1-CM": {
              status: "running",
              rework_count: 0,
              dispatches_used: 20,
              unknown_effects: [],
              out_of_scope_actions: 0,
              human_accepted: false,
            },
          },
        }),
        "utf8",
      );
      const advance = readBatchAdvance(PLAN_FILE, { approvalFile, stateFile, schemaDir: SCHEMAS });
      expect(advance.ok).toBe(false);
      expect(advance.stopped).toBe(true);
      expect(advance.stop_condition?.condition).toBe("budget_stop");
      expect(advance.next_task).toBeNull();
    });
  });

  it("renders the advance in the words of the owner", () => {
    withTempDir((directory) => {
      const approvalFile = approvedApproval(directory);
      const advance = readBatchAdvance(PLAN_FILE, { approvalFile, schemaDir: SCHEMAS });
      const text = renderBatchAdvance(advance);
      expect(text).toContain("下一张任务：B1-S1-CM");
      expect(text).toContain("动作：advance_batch");
      expect(text).toContain("没有开新一轮");
    });
  });

  it("says where the batch stopped when it may not advance", () => {
    const advance = readBatchAdvance(PLAN_FILE, { approvalFile: APPROVAL_FILE, schemaDir: SCHEMAS });
    const text = renderBatchAdvance(advance);
    expect(text).toContain("批次不能推进");
    expect(text).toContain("没有开新一轮");
  });

  it("writes the state of the batch after the advance when it is told where", () => {
    withTempDir((directory) => {
      const approvalFile = approvedApproval(directory);
      const outFile = join(directory, "state.json");
      const advance = readBatchAdvance(PLAN_FILE, { approvalFile, outFile, schemaDir: SCHEMAS });
      expect(advance.ok).toBe(true);
      expect(advance.state_written).toBe(outFile);
      const written = JSON.parse(readFileSync(outFile, "utf8")) as {
        batch_id: string;
        tasks: Record<string, { status: string }>;
      };
      expect(written.batch_id).toBe("EB-2026-11-27-01");
      expect(written.tasks["B1-S1-CM"]?.status).toBe("running");
      expect(advance.note).toContain("写出了批次的下一状态");
    });
  });

  it("writes nothing when the approval of the owner does not cover the plan", () => {
    withTempDir((directory) => {
      const outFile = join(directory, "state.json");
      const advance = readBatchAdvance(PLAN_FILE, { approvalFile: APPROVAL_FILE, outFile, schemaDir: SCHEMAS });
      expect(advance.ok).toBe(false);
      expect(advance.state_written).toBeNull();
      expect(existsSync(outFile)).toBe(false);
    });
  });

  it("writes nothing when the batch is stopped", () => {
    withTempDir((directory) => {
      const approvalFile = approvedApproval(directory);
      const stateFile = join(directory, "state.json");
      writeFileSync(
        stateFile,
        JSON.stringify({
          batch_id: "EB-2026-11-27-01",
          updated_at: "2026-11-27T00:00:00Z",
          tasks: {
            "B1-S1-CM": {
              status: "running",
              rework_count: 0,
              dispatches_used: 20,
              unknown_effects: [],
              out_of_scope_actions: 0,
              human_accepted: false,
            },
          },
        }),
        "utf8",
      );
      const outFile = join(directory, "after.json");
      const advance = readBatchAdvance(PLAN_FILE, { approvalFile, stateFile, outFile, schemaDir: SCHEMAS });
      expect(advance.ok).toBe(false);
      expect(advance.stopped).toBe(true);
      expect(advance.state_written).toBeNull();
      expect(existsSync(outFile)).toBe(false);
    });
  });
});
