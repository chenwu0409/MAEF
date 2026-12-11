import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript, type FakeScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import {
  decideSelfDecision,
  isSelfDecisionListConfirmed,
  loadSelfDecisionList,
  NEVER_SELF_DECIDED_KINDS,
  parseSelfDecisionList,
  SITUATION_KEYWORD,
  type SelfDecisionKind,
  type SelfDecisionList,
  type SelfDecisionRequest,
} from "../src/self-decision";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The list of the owner, read from the file of the owner.
 *
 * The runtime reads **that** file: `docs/next-generation/self-decision-list.json`
 * of the repository. The tests below prove that the runtime reads this file
 * and not a copy of it, and that a list which the owner has not confirmed
 * changes nothing at all.
 */
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const LIST_PATH = join(REPO_ROOT, "docs", "next-generation", "self-decision-list.json");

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

/** A run of the synthetic stand-in, with the list of the owner or without it. */
function harness(options: { selfDecisionListPath?: string } = {}, script: FakeScript = directPassScript) {
  const runDir = mkdtempSync(join(tmpdir(), "maef-self-decision-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-self-decision-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_workflow" });
  const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_test",
    ownerId: "owner_test",
    ...(options.selfDecisionListPath ? { selfDecisionListPath: options.selfDecisionListPath } : {}),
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
    service,
    input,
    close(): void {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

/** A list of the owner, written for the test. */
function writeList(name: string, entries: readonly Record<string, string>[], confirmed = true): string {
  const dir = mkdtempSync(join(tmpdir(), "maef-self-decision-list-"));
  const path = join(dir, name);
  writeFileSync(
    path,
    JSON.stringify(
      {
        清单版本: "v0",
        状态: confirmed ? "已确认：测试" : "草案",
        ...(confirmed ? { 确认日期: "2026-12-05" } : {}),
        条目: entries.map((entry, index) => ({
          编号: `D-${String(index + 1).padStart(2, "0")}`,
          ...entry,
        })),
      },
      null,
      2,
    ),
    "utf8",
  );
  return path;
}

/** The request of the host about one situation. */
function requestOf(kind: SelfDecisionKind, conditionsHold = true): SelfDecisionRequest {
  return {
    kind,
    conditionsHold,
    action: "the machine decides this on its own",
    stoppedAt: "the run of the test",
  };
}

describe("the list of the owner (the engine)", () => {
  it("reads the file of the owner and finds the eight entries of the list", () => {
    const list = loadSelfDecisionList(LIST_PATH);
    expect(list).not.toBeNull();
    expect(list!.items.map((item) => item.id)).toEqual([
      "D-01",
      "D-02",
      "D-03",
      "D-04",
      "D-05",
      "D-06",
      "D-07",
      "D-08",
    ]);
    expect(isSelfDecisionListConfirmed(list)).toBe(true);
  });

  it("refuses the four kinds of the owner, whatever the file says", () => {
    // The counter-example of the hard refusal: a file that is edited by
    // mistake and gives the machine one of the four decisions does not
    // hand that decision over. The refusal is in the code.
    for (const kind of NEVER_SELF_DECIDED_KINDS) {
      const list = parseSelfDecisionList(
        JSON.stringify({
          清单版本: "v0",
          状态: "已确认：测试",
          确认日期: "2026-12-05",
          条目: [
            {
              编号: "D-01",
              场景: `测试场景 ${SITUATION_KEYWORD[kind]}`,
              机器可以自己判: "机器可以自己判这一条",
              必须停并问人的条件: "没有条件",
            },
          ],
        }),
      );
      expect(list).not.toBeNull();
      const verdict = decideSelfDecision(list, requestOf(kind));
      expect(verdict.outcome).toBe("never_self_decided");
    }
  });

  it("does not consult a list that the owner did not confirm", () => {
    const list = parseSelfDecisionList(
      JSON.stringify({
        清单版本: "v0",
        状态: "草案",
        条目: [
          {
            编号: "D-01",
            场景: "预算额度够不够",
            机器可以自己判: "自判并记录消耗",
            必须停并问人的条件: "额度不够",
          },
        ],
      }),
    );
    expect(isSelfDecisionListConfirmed(list)).toBe(false);
    expect(decideSelfDecision(list, requestOf("budget_sufficiency")).outcome).toBe("not_consulted");
  });

  it("stops and asks when the list does not name the situation", () => {
    // The list is a whitelist: the situation of the budget is not in it,
    // so the machine does not decide it.
    const list = parseSelfDecisionList(
      JSON.stringify({
        清单版本: "v0",
        状态: "已确认：测试",
        确认日期: "2026-12-05",
        条目: [
          {
            编号: "D-01",
            场景: "派工结果未知（发出去没读回结果）",
            机器可以自己判: "只做两件固定动作",
            必须停并问人的条件: "释放重发要负责人裁定",
          },
        ],
      }),
    );
    const verdict = decideSelfDecision(list, requestOf("budget_sufficiency"));
    expect(verdict.outcome).toBe("must_ask_human");
  });

  it("stops and asks when the conditions of the entry do not hold", () => {
    const list = loadSelfDecisionList(LIST_PATH);
    const verdict = decideSelfDecision(list, requestOf("budget_sufficiency", false));
    expect(verdict.outcome).toBe("must_ask_human");
  });

  it("lets the machine decide when the entry allows it", () => {
    const list = loadSelfDecisionList(LIST_PATH);
    const verdict = decideSelfDecision(list, requestOf("budget_sufficiency"));
    expect(verdict.outcome).toBe("self_decided");
    expect(verdict.item?.id).toBe("D-02");
  });
});

describe("the list of the owner (the runtime)", () => {
  it("reads the list of the owner and leaves a trace of every decision", async () => {
    const { service, input, close } = harness({ selfDecisionListPath: LIST_PATH });
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const events = service.database
        .listEvents(started.run.runId)
        .filter((event) => event.kind === "self_decision.recorded");
      // Every decision leaves a trace: the budget of the round, the goal of
      // the round and the closure of the round are three of them.
      expect(events.length).toBeGreaterThan(0);
      const budget = events.filter((event) => event.detail["kind"] === "budget_sufficiency");
      expect(budget.length).toBeGreaterThan(0);
      // The trace names the entry of the list of the owner: the runtime
      // reads the file of the owner and not a copy of it.
      expect(budget[0]!.detail["item_id"]).toBe("D-02");
      expect(budget[0]!.detail["outcome"]).toBe("self_decided");
    } finally {
      close();
    }
  });

  it("never decides the four kinds of the owner", async () => {
    const { service, input, close } = harness({ selfDecisionListPath: LIST_PATH });
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const events = service.database
        .listEvents(started.run.runId)
        .filter((event) => event.kind === "self_decision.recorded");
      const decided = events.filter((event) => event.detail["outcome"] === "self_decided");
      for (const event of decided) {
        expect(NEVER_SELF_DECIDED_KINDS).not.toContain(event.detail["kind"]);
      }
      // The goal of the round and the signature of the human acceptance are
      // refused by the code, and the round says so in its ledger.
      const kinds = events.map((event) => event.detail["kind"]);
      expect(kinds).toContain("business_goal_change");
      expect(kinds).toContain("human_acceptance_signature");
      for (const event of events) {
        if (NEVER_SELF_DECIDED_KINDS.includes(event.detail["kind"] as SelfDecisionKind)) {
          expect(event.detail["outcome"]).toBe("never_self_decided");
        }
      }
    } finally {
      close();
    }
  });

  it("changes nothing at all when the list is not there", async () => {
    const { service, input, close } = harness();
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const events = service.database
        .listEvents(started.run.runId)
        .filter((event) => event.kind === "self_decision.recorded");
      expect(events).toEqual([]);
      // The round ends the way it ended before the wiring.
      expect(service.database.getRun(started.run.runId)?.state).toBe("completed");
    } finally {
      close();
    }
  });

  it("stops and asks when the list does not name the situation", async () => {
    // The fallback rule, read as a behaviour: a list that does not name
    // the situation of the budget stops the round instead of letting the
    // machine spend the grant of the owner.
    const path = writeList("without-budget.json", [
      {
        场景: "派工结果未知（发出去没读回结果）",
        机器可以自己判: "只做两件固定动作",
        必须停并问人的条件: "释放重发要负责人裁定",
      },
    ]);
    const { service, input, close } = harness({ selfDecisionListPath: path });
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const status = service.status(started.run.runId);
      expect(status.run.state).toBe("paused");
      const pause = status.pauses[status.pauses.length - 1]!;
      expect(pause.reason).toBe("self_decision_outside_list");
      expect(pause.evidence.join(" ")).toContain("the list of the owner");
      // The machine did not decide the situation: the trace says that the
      // run stops and asks.
      const trace = status.events.find(
        (event) => event.kind === "self_decision.recorded" && event.detail["kind"] === "budget_sufficiency",
      );
      expect(trace?.detail["outcome"]).toBe("must_ask_human");
    } finally {
      close();
    }
  });

  it("keeps the behaviour of the round when the list is a draft", async () => {
    const path = writeList(
      "draft.json",
      [
        {
          场景: "预算额度够不够",
          机器可以自己判: "自判并记录消耗",
          必须停并问人的条件: "额度不够",
        },
      ],
      false,
    );
    const { service, input, close } = harness({ selfDecisionListPath: path });
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      const events = service.database
        .listEvents(started.run.runId)
        .filter((event) => event.kind === "self_decision.recorded");
      expect(events).toEqual([]);
      expect(service.database.getRun(started.run.runId)?.state).toBe("completed");
    } finally {
      close();
    }
  });
});

describe("the list of the owner (the shape of the list)", () => {
  it("grants nothing when the file is broken", () => {
    expect(parseSelfDecisionList("{ this is not json")).toBeNull();
    expect(loadSelfDecisionList(join(REPO_ROOT, "docs", "next-generation", "no-such-list.json"))).toBeNull();
    // One broken entry refuses the whole list: a list that keeps the
    // readable part of a broken file would decide more than the owner
    // wrote down.
    const broken = parseSelfDecisionList(
      JSON.stringify({
        清单版本: "v0",
        状态: "已确认：测试",
        确认日期: "2026-12-05",
        条目: [
          {
            编号: "D-01",
            场景: "预算额度够不够",
            机器可以自己判: "自判并记录消耗",
            必须停并问人的条件: "额度不够",
          },
          { 编号: "D-02", 场景: "派工方向" },
        ],
      }),
    );
    expect(broken).toBeNull();
  });

  it("reads the entries of the list of the owner as they are written", () => {
    const list: SelfDecisionList | null = loadSelfDecisionList(LIST_PATH);
    expect(list).not.toBeNull();
    const risk = list!.items.find((item) => item.id === "D-06");
    expect(risk?.neverSelfDecided).toBe(true);
    const budget = list!.items.find((item) => item.id === "D-02");
    expect(budget?.neverSelfDecided).toBe(false);
  });
});
