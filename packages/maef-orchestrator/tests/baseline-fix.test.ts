import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BASELINE_APPROVAL_FILE,
  BASELINE_ASSET_FILE,
  loadCodingTeamBaseline,
} from "../src/baseline";
import { writeBaselineFixture } from "../src/fakes/baseline-fixture";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import {
  FIXTURE_CONSTITUTION,
  FIXTURE_FACTS,
  writeFactsOfFixtureProject,
  writeFixtureProject,
} from "../src/fakes/project-fixture";
import { directPassScript, pauseThenContinueScript, pauseScript } from "../src/fakes/scripts";
import { decodeEnvelope } from "../src/protocol";
import { readProjectRuleViews } from "../src/project-rules";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The counter-examples of the review of the coding team baseline.
 *
 * Every test here is one row of the table of
 * `docs/reviews/MAEF-coding-team-baseline-review.md`: what the reviewed
 * implementation did and what the host does now. The four findings are
 * CTB-01 (the approval of the content that is in force), CTB-02 (the
 * contract of a role and the view that the run is bound to), CTB-03 (the
 * project rules that the roles really receive) and CTB-04 (the final
 * state of a run).
 *
 * The answers of the roles come from scripts of the synthetic stand-in.
 * Nothing here proves anything about a model: these tests prove what the
 * host accepts, what it refuses and what it writes.
 */

const POLICY_DIR = "policies";
const SCHEMA_DIR = "schemas";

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

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-baseline-fix-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

/** Read a JSON file of the repository. */
function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

/** Write a JSON file. */
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

/**
 * Copy the asset of the repository and its anchor into a directory.
 *
 * The copy is the starting point of the counter-examples: the anchor of
 * the repository approves exactly the content of the repository, so a
 * change of the copy is a change that nobody approved.
 */
function copyPolicies(name: string): string {
  const dir = join(workspace, name);
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(POLICY_DIR, BASELINE_ASSET_FILE), join(dir, BASELINE_ASSET_FILE));
  copyFileSync(join(POLICY_DIR, BASELINE_APPROVAL_FILE), join(dir, BASELINE_APPROVAL_FILE));
  return dir;
}

/** The digest of a text. */
function digestOf(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function openService(options: {
  readonly runDir: string;
  readonly port: FakeWorkLoopPort;
  readonly epoch?: string;
  readonly ownerId?: string;
  readonly policyDir?: string;
  readonly schemaDir?: string;
}): WorkLoopService {
  return WorkLoopService.open({
    runDir: options.runDir,
    port: options.port,
    epoch: options.epoch ?? "epoch_fix",
    ownerId: options.ownerId ?? "owner_fix",
    ...(options.policyDir ? { policyDir: options.policyDir } : {}),
    ...(options.schemaDir ? { schemaDir: options.schemaDir } : {}),
  });
}

function makeInput(
  projectDir: string,
  overrides: Partial<WorkLoopStartInput> = {},
): WorkLoopStartInput {
  return {
    taskRef: "task_fix",
    projectRef: "project_fix",
    projectDir,
    coreStoreId: "store_fix",
    coreEpoch: "epoch_core_fix",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
    ...overrides,
  };
}

/**
 * Write a project whose ledger holds two tasks.
 *
 * The second task belongs to the project and not to this run: the run
 * may not receive it.
 */
function writeProjectWithTwoTasks(dir: string, taskRef: string): string {
  const sop = join(dir, ".sop");
  mkdirSync(join(sop, "docs"), { recursive: true });
  writeFileSync(join(sop, "docs", "constitution.md"), FIXTURE_CONSTITUTION, "utf8");
  const ledger = {
    schema_version: "0.1.0",
    release: { required_task_ids: [taskRef] },
    tasks: [
      {
        id: taskRef,
        title: "本任务卡片",
        phase: 1,
        status: "in_progress",
        verification: "planned",
        ac_ids: ["AC-FIXTURE-001"],
        depends_on: [],
        owner: "项目负责人",
        implementation: ["packages/maef-orchestrator/src"],
        tests: ["packages/maef-orchestrator/tests"],
        evidence: [".sop/evidence/result.json"],
        secret_note: "本任务卡片里不该外传的内容",
      },
      {
        id: "task_other",
        title: "另一个任务的标题",
        phase: 2,
        status: "planned",
        verification: "planned",
        ac_ids: ["AC-OTHER-001"],
        depends_on: [],
        owner: "项目负责人",
        implementation: [],
        tests: [],
        evidence: [],
      },
    ],
    release_history: [],
  };
  writeFileSync(join(sop, "tasks.json"), `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  // The manifest of the facts of the project is written here as well: the
  // host reads it before a run starts and refuses a project whose manifest
  // is not there, so a fixture project without one is a project whose runs
  // never start.
  writeFactsOfFixtureProject(dir, FIXTURE_FACTS);
  return dir;
}

describe("CTB-01 the approval of the content that is in force", () => {
  it("loads the asset of the repository and agrees with the anchor of its approval", () => {
    const baseline = loadCodingTeamBaseline();
    // The asset says which approved content it claims to carry, and the
    // anchor of the approval says which content a human approved.
    expect(baseline.effective.approvedVersion).toBe(baseline.version);
    expect(baseline.effective.contentSha256).toBe(baseline.contentSha256);
    expect(baseline.approval.approvedVersion).toBe(baseline.version);
    expect(baseline.approval.approvedContentSha256).toBe(baseline.contentSha256);
    expect(baseline.approval.baselineId).toBe(baseline.baselineId);
  });

  it("refuses a content version that the approval does not carry", () => {
    // The counter-example of the review: a temporary asset with the
    // version 99.0.0 was accepted. The anchor approves the version that
    // is in force (0.2.0 since 2026-11-25) and nothing else, so the
    // asset of another version is refused.
    const dir = copyPolicies("unknown-version");
    const path = join(dir, BASELINE_ASSET_FILE);
    const asset = readJson(path);
    asset["baseline_version"] = "99.0.0";
    (asset["effective"] as Record<string, unknown>)["approved_version"] = "99.0.0";
    writeJson(path, asset);

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /is not the approved version 0\.3\.0/,
    );
  });

  it("refuses a common rule that was rewritten under the same version", () => {
    // The second counter-example of the review: the first common rule was
    // changed to an unapproved text and the version stayed 0.1.0.
    const dir = copyPolicies("rewritten-rule");
    const path = join(dir, BASELINE_ASSET_FILE);
    const asset = readJson(path);
    const rules = asset["common_rules"] as Record<string, unknown>[];
    rules[0]!["text"] = "UNAPPROVED RULE";
    writeJson(path, asset);

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /the content of the asset is .* and the approved content is/,
    );
  });

  it("refuses the text of a role that was rewritten under the same version", () => {
    const dir = copyPolicies("rewritten-role");
    const path = join(dir, BASELINE_ASSET_FILE);
    const asset = readJson(path);
    const roles = asset["roles"] as Record<string, Record<string, unknown>>;
    roles["builder"]!["duty"] = "UNAPPROVED DUTY";
    writeJson(path, asset);

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /the content of the asset is .* and the approved content is/,
    );
  });

  it("refuses an asset whose metadata claims another digest", () => {
    // The metadata of the asset and the anchor of the approval have to
    // agree with the content that was really read.
    const dir = copyPolicies("wrong-digest");
    const path = join(dir, BASELINE_ASSET_FILE);
    const asset = readJson(path);
    (asset["effective"] as Record<string, unknown>)["content_sha256"] = "a".repeat(64);
    writeJson(path, asset);

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /the asset claims the content .* and the approval approves the content/,
    );
  });

  it("refuses an asset without an anchor and falls back to no copy", () => {
    // There is no built-in copy of the rules: an asset without the
    // approval of a human is refused before its content is even read.
    const dir = join(workspace, "no-anchor");
    mkdirSync(dir, { recursive: true });
    copyFileSync(
      join(POLICY_DIR, BASELINE_ASSET_FILE),
      join(dir, BASELINE_ASSET_FILE),
    );

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /approval anchor .* does not exist/,
    );
  });

  it("refuses a damaged anchor", () => {
    const dir = copyPolicies("damaged-anchor");
    writeFileSync(join(dir, BASELINE_APPROVAL_FILE), "{ this is not JSON", "utf8");

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(/is not JSON/);
  });

  it("refuses an anchor that approves another baseline", () => {
    const dir = copyPolicies("other-baseline");
    const path = join(dir, BASELINE_APPROVAL_FILE);
    const anchor = readJson(path);
    anchor["baseline_id"] = "maef.other-team";
    writeJson(path, anchor);

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /the asset is the baseline maef\.coding-team and the approval approves the baseline/,
    );
  });
});

describe("CTB-02 the contract of a role and the view that the run is bound to", () => {
  it("refuses the Orchestrator that answers with the contract of a report", () => {
    // The counter-example of the review: the contract of the
    // Orchestrator was named the report of the role, the file exists and
    // the load succeeded. The name is not enough: the contract has to
    // fit the role and the way the host parses the answer.
    const dir = join(workspace, "orchestrator-report");
    const asset = readJson(join(POLICY_DIR, BASELINE_ASSET_FILE));
    (asset["output_contracts"] as Record<string, string>)["orchestrator"] = "work-loop-report";
    writeBaselineFixture(dir, asset);

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /the contract of the answer of the orchestrator names the schema work-loop-report and not the work-loop-intent that the host parses for it/,
    );
  });

  it("refuses the Builder and the Guardian that answer with the contract of a decision", () => {
    for (const role of ["builder", "guardian"] as const) {
      const dir = join(workspace, `${role}-intent`);
      const asset = readJson(join(POLICY_DIR, BASELINE_ASSET_FILE));
      (asset["output_contracts"] as Record<string, string>)[role] = "work-loop-intent";
      writeBaselineFixture(dir, asset);

      expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
        new RegExp(
          `the contract of the answer of the ${role} names the schema work-loop-intent and not the work-loop-report that the host parses for it`,
        ),
      );
    }
  });

  it("accepts the right mapping of the roles to their contracts", () => {
    const baseline = loadCodingTeamBaseline();
    expect(baseline.outputSchemas.orchestrator).toBe("work-loop-intent");
    expect(baseline.outputSchemas.builder).toBe("work-loop-report");
    expect(baseline.outputSchemas.guardian).toBe("work-loop-report");
  });

  it("blocks the run when the contract of a role changed under the same asset", async () => {
    // The second counter-example of the review: the schema of the report
    // was changed while the asset stayed the same, the host was closed
    // and opened again, and the view of the Builder was another one under
    // the same binding. The run may not go on with another format.
    const runDir = join(workspace, "run-contract");
    const projectDir = join(workspace, "project-contract");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    first.close();

    // The schemas of the root are copied file by file and the contract of
    // the report is changed: the asset of the baseline stays the same.
    const schemaDir = join(workspace, "schemas-changed");
    mkdirSync(schemaDir, { recursive: true });
    for (const name of readdirSync(SCHEMA_DIR)) {
      copyFileSync(join(SCHEMA_DIR, name), join(schemaDir, name));
    }
    const reportPath = join(schemaDir, "work-loop-report.schema.json");
    const report = readJson(reportPath);
    (report["properties"] as Record<string, Record<string, unknown>>)["summary"] = {
      type: "string",
      minLength: 40,
    };
    writeJson(reportPath, report);

    const second = openService({
      runDir,
      port,
      epoch: "epoch_fix_two",
      ownerId: "owner_fix_two",
      schemaDir,
    });
    try {
      const sendsBefore = port.sendCount;
      const resumed = second.resume(started.run.runId, {
        action: "continue",
        note: "the human read the session and decides",
      });
      // The run is blocked and nothing was sent under the new format.
      expect(resumed.run.state).toBe("paused");
      expect(resumed.pauses[0]?.reason).toBe("baseline_version_mismatch");
      expect(resumed.pauses[0]?.evidence.join(" ")).toMatch(
        /the contract work-loop-report of the builder changed since the run/,
      );
      expect(port.sendCount).toBe(sendsBefore);
    } finally {
      second.close();
    }
  });

  it("continues the run when nothing changed", async () => {
    const runDir = join(workspace, "run-unchanged");
    const projectDir = join(workspace, "project-unchanged");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: pauseThenContinueScript,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    const paused = await first.advance(started.run.runId);
    expect(paused.run.state).toBe("paused");
    first.close();

    const second = openService({
      runDir,
      port,
      epoch: "epoch_fix_two",
      ownerId: "owner_fix_two",
    });
    try {
      const resumed = second.resume(started.run.runId, {
        action: "continue",
        note: "the human read the session and decides",
      });
      expect(resumed.run.state).toBe("active");
      expect(resumed.pauses.some((pause) => pause.reason === "baseline_version_mismatch")).toBe(
        false,
      );
    } finally {
      second.close();
    }
  });
});

describe("CTB-03 the project rules that the roles really receive", () => {
  it("hands the three roles the content of the rules of the project and its source", async () => {
    const runDir = join(workspace, "run-rules");
    const projectDir = join(workspace, "project-rules");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService({ runDir, port });
    try {
      const started = service.start(makeInput(projectDir));
      await service.advance(started.run.runId);

      // Every role receives the material of the project rules with its
      // source: a role that has no tool may not read the file itself.
      //
      // The material is delivered **once** per role: the first message of
      // the role carries it, and the messages that the host writes to the
      // same role after it do not repeat it (F-21). The rule of the review
      // is not weakened by that: the material still has to arrive, with
      // its source and with its digest, and a role that got it keeps it.
      type View = {
        id: string;
        kind: string;
        source: string;
        scope: string;
        sha256: string;
        content: string;
      };
      const firstOfRole = new Map<string, View[]>();
      const repeated: string[] = [];
      expect(port.sends.length).toBeGreaterThan(0);
      for (const send of port.sends) {
        const envelope = JSON.parse(send.text) as {
          role_profile: { role: string; project_rule_views: View[] };
        };
        const role = envelope.role_profile.role;
        const views = envelope.role_profile.project_rule_views;
        if (!firstOfRole.has(role)) {
          firstOfRole.set(role, views);
          continue;
        }
        if (views.length > 0) repeated.push(role);
      }
      // The three roles really received it.
      expect([...firstOfRole.keys()].sort()).toEqual(["builder", "guardian", "orchestrator"]);
      // The material of the rules is not sent twice to the same role.
      expect(repeated).toEqual([]);
      for (const views of firstOfRole.values()) {
        const document = views.find((view) => view.kind === "document");
        expect(document?.source).toBe(".sop/docs/constitution.md");
        expect(document?.content).toBe(FIXTURE_CONSTITUTION);
        expect(document?.sha256).toBe(digestOf(FIXTURE_CONSTITUTION));
        const card = views.find((view) => view.kind === "task_ledger");
        expect(card?.scope).toBe("task_card");
        expect(card?.content).toContain("task_fix");
      }
    } finally {
      service.close();
    }
  });

  it("delivers the card of the task of the run and not the whole ledger", async () => {
    const runDir = join(workspace, "run-ledger");
    const projectDir = join(workspace, "project-ledger");
    writeProjectWithTwoTasks(projectDir, "task_fix");
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService({ runDir, port });
    try {
      const started = service.start(makeInput(projectDir));
      await service.advance(started.run.runId);
      const send = port.sends[0]!;
      const envelope = JSON.parse(send.text) as {
        role_profile: { project_rule_views: { kind: string; content: string }[] };
      };
      const card = envelope.role_profile.project_rule_views.find(
        (view) => view.kind === "task_ledger",
      );
      expect(card?.content).toContain("task_fix");
      expect(card?.content).not.toContain("另一个任务的标题");
      // The notes of the card that the run does not need are not handed
      // to the roles either.
      expect(card?.content).not.toContain("本任务卡片里不该外传的内容");
    } finally {
      service.close();
    }
  });

  it("refuses a material that is not there", () => {
    const dir = join(workspace, "project-empty");
    mkdirSync(dir, { recursive: true });
    const rules = loadCodingTeamBaseline().projectRules;
    expect(() =>
      readProjectRuleViews(rules, { projectDir: dir, taskRef: "task_fix" }),
    ).toThrow(/is not there in the authorized project/);
  });

  it("refuses a reference that leaves the authorized project", () => {
    const dir = join(workspace, "project-outside");
    mkdirSync(dir, { recursive: true });
    const rules = [
      {
        id: "outside",
        reference: "../outside.md",
        note: "a material of another project",
        kind: "document" as const,
      },
    ];
    expect(() =>
      readProjectRuleViews(rules, { projectDir: dir, taskRef: "task_fix" }),
    ).toThrow(/is outside the authorized project/);
  });

  it("refuses an absolute path", () => {
    const dir = join(workspace, "project-absolute");
    mkdirSync(dir, { recursive: true });
    const rules = [
      {
        id: "absolute",
        reference: join(dir, "constitution.md"),
        note: "an absolute path",
        kind: "document" as const,
      },
    ];
    expect(() =>
      readProjectRuleViews(rules, { projectDir: dir, taskRef: "task_fix" }),
    ).toThrow(/names the absolute path/);
  });

  it("refuses a ledger that does not hold the task of the run", () => {
    const dir = join(workspace, "project-other-task");
    writeFixtureProject(dir, { taskRef: "task_other" });
    const rules = loadCodingTeamBaseline().projectRules;
    expect(() =>
      readProjectRuleViews(rules, { projectDir: dir, taskRef: "task_fix" }),
    ).toThrow(/holds no task task_fix/);
  });

  it("delivers the acceptance entries of the run and not the ones the ledger excludes", async () => {
    const runDir = join(workspace, "run-subset");
    const projectDir = join(workspace, "project-subset");
    writeFixtureProject(projectDir, {
      taskRef: "task_fix",
      cardAcIds: ["AC-FIX-001", "AC-FIX-002"],
      roundAcceptanceAcIds: ["AC-FIX-001"],
    });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService({ runDir, port });
    try {
      const started = service.start(makeInput(projectDir));
      await service.advance(started.run.runId);
      const envelope = JSON.parse(port.sends[0]!.text) as {
        role_profile: { project_rule_views: { kind: string; content: string }[] };
      };
      const card = envelope.role_profile.project_rule_views.find((view) => view.kind === "task_ledger");
      // The runtime contract is built from the card that the roles
      // receive: the entry that this run does not deliver is not in it.
      expect(card?.content).toContain("AC-FIX-001");
      expect(card?.content).not.toContain("AC-FIX-002");
    } finally {
      service.close();
    }
  });

  it("refuses a ledger whose column of the run names entries the card does not hold", () => {
    const dir = join(workspace, "project-bad-subset");
    writeFixtureProject(dir, {
      taskRef: "task_fix",
      cardAcIds: ["AC-FIX-001"],
      roundAcceptanceAcIds: ["AC-FIX-404"],
    });
    const rules = loadCodingTeamBaseline().projectRules;
    expect(() =>
      readProjectRuleViews(rules, { projectDir: dir, taskRef: "task_fix" }),
    ).toThrow(/names the acceptance entries AC-FIX-404 of this run/);
  });

  it("refuses a ledger that is not JSON", () => {
    const dir = join(workspace, "project-broken-ledger");
    mkdirSync(join(dir, ".sop", "docs"), { recursive: true });
    writeFileSync(join(dir, ".sop", "docs", "constitution.md"), FIXTURE_CONSTITUTION, "utf8");
    writeFileSync(join(dir, ".sop", "tasks.json"), "{ not json", "utf8");
    const rules = loadCodingTeamBaseline().projectRules;
    expect(() =>
      readProjectRuleViews(rules, { projectDir: dir, taskRef: "task_fix" }),
    ).toThrow(/is not JSON/);
  });

  it("writes no run when the material of the project is missing", () => {
    const runDir = join(workspace, "run-no-material");
    const projectDir = join(workspace, "project-no-material");
    mkdirSync(projectDir, { recursive: true });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService({ runDir, port });
    try {
      expect(() => service.start(makeInput(projectDir))).toThrow(
        /the rules of the project may not be read|is not there in the authorized project/,
      );
      // Nothing was written: there is no run and no dispatch.
      expect(service.database.getActiveRunByProject("project_fix")).toBeNull();
      expect(port.sendCount).toBe(0);
    } finally {
      service.close();
    }
  });
});

describe("CTB-04 the final state of a run", () => {
  it("refuses every resume of a run that is over and keeps the final state", async () => {
    // The counter-example of the review: a run that was completed was
    // closed, the host was opened again with another asset and the resume
    // wrote the run as paused. A run that is over is over.
    const runDir = join(workspace, "run-final");
    const projectDir = join(workspace, "project-final");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    const finished = await first.advance(started.run.runId);
    expect(finished.run.state).toBe("completed");
    const before = first.status(started.run.runId);
    // The sessions of a run that ended were given back to the team.
    const beforeOwners = first.database.listSessionOwners(started.run.runId);
    first.close();

    // Another asset: the same rules with one changed word, approved by an
    // anchor of its own. It is a valid asset and another asset.
    const otherDir = join(workspace, "policies-other");
    const asset = readJson(join(POLICY_DIR, BASELINE_ASSET_FILE));
    const rules = asset["common_rules"] as Record<string, unknown>[];
    rules[0]!["text"] = `${String(rules[0]!["text"])}（另一个版本）`;
    writeBaselineFixture(otherDir, asset);

    const second = openService({
      runDir,
      port,
      epoch: "epoch_fix_two",
      ownerId: "owner_fix_two",
      policyDir: otherDir,
    });
    try {
      for (const action of ["continue", "abandon", "retry"] as const) {
        expect(() =>
          second.resume(started.run.runId, {
            dispatchId: before.dispatches[0]!.dispatchId,
            action,
            note: "the human read the session and decides",
          }),
        ).toThrow(/is completed and may not be continued/);
      }
      // Nothing was written: the state, the budget and the dispatches are
      // the ones of the run that ended.
      const after = second.status(started.run.runId);
      expect(after.run.state).toBe("completed");
      expect(after.pauses).toHaveLength(0);
      expect(after.dispatches).toHaveLength(before.dispatches.length);
      expect(after.run.budgetConsumed).toBe(before.run.budgetConsumed);
      expect(after.run.budgetReserved).toBe(before.run.budgetReserved);
      expect(after.events).toHaveLength(before.events.length);
      // The team of the run was not touched either: the sessions of a
      // run that ended were given back and no owner was written again.
      expect(second.database.listSessionOwners(started.run.runId)).toHaveLength(
        beforeOwners.length,
      );
    } finally {
      second.close();
    }
  });

  it("does not revive a run that is over when the host drives it again", async () => {
    const runDir = join(workspace, "run-final-advance");
    const projectDir = join(workspace, "project-final-advance");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService({ runDir, port });
    try {
      const started = service.start(makeInput(projectDir));
      const finished = await service.advance(started.run.runId);
      expect(finished.run.state).toBe("completed");
      const sendsBefore = port.sendCount;
      const again = await service.advance(started.run.runId);
      expect(again.run.state).toBe("completed");
      expect(again.dispatches).toHaveLength(finished.dispatches.length);
      expect(port.sendCount).toBe(sendsBefore);
    } finally {
      service.close();
    }
  });

  it("blocks a paused run whose asset changed and sends nothing", async () => {
    const runDir = join(workspace, "run-paused-mismatch");
    const projectDir = join(workspace, "project-paused-mismatch");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: pauseScript,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    const paused = await first.advance(started.run.runId);
    expect(paused.run.state).toBe("paused");
    first.close();

    const otherDir = join(workspace, "policies-other-paused");
    const asset = readJson(join(POLICY_DIR, BASELINE_ASSET_FILE));
    const rules = asset["common_rules"] as Record<string, unknown>[];
    rules[0]!["text"] = `${String(rules[0]!["text"])}（另一个版本）`;
    writeBaselineFixture(otherDir, asset);

    const second = openService({
      runDir,
      port,
      epoch: "epoch_fix_two",
      ownerId: "owner_fix_two",
      policyDir: otherDir,
    });
    try {
      const sendsBefore = port.sendCount;
      const resumed = second.resume(started.run.runId, {
        action: "continue",
        note: "the human read the session and decides",
      });
      // The run keeps waiting: it may not go on with the rules of another
      // version, and nothing was sent.
      expect(resumed.run.state).toBe("paused");
      expect(resumed.pauses.some((pause) => pause.reason === "baseline_version_mismatch")).toBe(
        true,
      );
      expect(port.sendCount).toBe(sendsBefore);
    } finally {
      second.close();
    }
  });
});

/**
 * One row of the index of the task input.
 *
 * The row carries the five elements of the contract of an entry: the path
 * of the body, the one line that says what it is, the number of its
 * characters, the digest of its bytes and the part of it to read.
 */
interface IndexRow {
  readonly path: string;
  readonly summary: string;
  readonly chars: string;
  readonly sha256: string;
  readonly section: string;
}

/** The rows of the index of the task input of one message. */
function indexRowsOf(taskInput: string): IndexRow[] {
  const rows: IndexRow[] = [];
  for (const line of taskInput.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").map((cell) => cell.trim());
    // The table has six columns and the line has two empty cells around
    // them: the first one and the last one.
    if (cells.length !== 8) continue;
    if (!/^\d+$/.test(cells[1] ?? "")) continue;
    rows.push({
      path: cells[2] ?? "",
      summary: cells[3] ?? "",
      chars: cells[4] ?? "",
      sha256: cells[5] ?? "",
      section: cells[6] ?? "",
    });
  }
  return rows;
}

/**
 * This round: the extra bodies of the index beside the material of the
 * project.
 *
 * A task book may name material that the rules of the project do not
 * carry. The host writes that material into the run directory and names it
 * in the index of the task input of every message of the run.
 *
 * The extra bodies are **not** project rules: they are not a part of the
 * binding of the run, they do not change the material of the project and
 * they do not appear among the views of the rules. The two channels stay
 * apart, and a run that carries extra bodies is bound to the same rules as
 * a run that carries none.
 */
describe("this round: the extra bodies of the index beside the material of the project", () => {
  const EXTRA_BODY = "docs/extra/run-notes.md";
  const EXTRA_TEXT = "# 运行笔记\n\n任务书点名的补充材料：它不进规则，只进索引。\n";

  /** A project of the fixture with one extra body in it. */
  function projectWithExtraBody(name: string): string {
    const dir = join(workspace, name);
    mkdirSync(dir, { recursive: true });
    writeFixtureProject(dir, { taskRef: "task_fix" });
    const path = join(dir, ...EXTRA_BODY.split("/"));
    mkdirSync(join(dir, "docs", "extra"), { recursive: true });
    writeFileSync(path, EXTRA_TEXT, "utf8");
    return dir;
  }

  /** The input of a run that carries the extra body. */
  function inputWithExtraBody(projectDir: string, projectRef: string): WorkLoopStartInput {
    return {
      ...makeInput(projectDir),
      projectRef,
      extraIndexBodies: [EXTRA_BODY],
      policy: {
        ...POLICY,
        read: {
          orchestrator: ["docs/**"],
          builder: ["docs/**"],
          guardian: ["docs/**"],
        },
      },
    };
  }

  it("keeps the extra body out of the material of the project rules", async () => {
    // The extra body is named in the index of the task input and nowhere
    // else: the views of the rules of the project are the views of the
    // project and nothing more.
    const projectDir = projectWithExtraBody("project-extra-views");
    const runDir = join(workspace, "run-extra-views");
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService({ runDir, port });
    try {
      const started = service.start(inputWithExtraBody(projectDir, "project_extra_views"));
      await service.advance(started.run.runId);
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "assignment" && envelope.target_role === "builder");
      expect(assignment).toBeDefined();
      // The rules of the project carry neither the extra body nor its
      // path: the extra material is not a rule.
      const views = assignment?.role_profile?.project_rule_views ?? [];
      expect(views.length).toBeGreaterThan(0);
      for (const view of views) {
        expect(view.content).not.toContain("任务书点名的补充材料");
        expect(view.source).not.toContain("run-notes.md");
      }
      // The index of the task input names the extra body with its five
      // elements.
      const rows = indexRowsOf(assignment?.task_input ?? "");
      const extra = rows.find((row) => row.path.endsWith("body-1.md"));
      expect(extra).toBeDefined();
      expect(extra?.summary).not.toBe("");
      expect(extra?.chars).toBe(String(EXTRA_TEXT.length));
      expect(extra?.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(extra?.section).not.toBe("");
    } finally {
      service.close();
    }
  });

  it("binds a run with extra bodies to the same rules as a run without them", () => {
    // The extra bodies are not a part of the binding of the run: the
    // digest of the rules of every role is the one of the project and not
    // the one of the bodies that the task book named.
    const projectDir = projectWithExtraBody("project-extra-binding");
    const withBodies = openService({
      runDir: join(workspace, "run-extra-binding-with"),
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: directPassScript }),
    });
    const withoutBodies = openService({
      runDir: join(workspace, "run-extra-binding-without"),
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: directPassScript }),
    });
    try {
      const first = withBodies.start(inputWithExtraBody(projectDir, "project_extra_binding_with"));
      const second = withoutBodies.start(makeInput(projectDir, { projectRef: "project_extra_binding_without" }));
      const firstViews = withBodies.database.getRoleViews(first.run.runId);
      const secondViews = withoutBodies.database.getRoleViews(second.run.runId);
      expect(firstViews).toHaveLength(secondViews.length);
      for (const view of firstViews) {
        const other = secondViews.find((entry) => entry.role === view.role);
        expect(other).toBeDefined();
        // The rule track is the one of the project: the extra bodies did
        // not change it.
        expect(view.ruleSha256).toBe(other?.ruleSha256);
        expect(view.ruleSha256).not.toBe("");
      }
    } finally {
      withBodies.close();
      withoutBodies.close();
    }
  });

  it("goes on after a restart and names the extra bodies in the index again", async () => {
    // The bodies of the index are read from the disk and not from the
    // memory of the process: a host that restarted finds the same index
    // and the run keeps its binding.
    const projectDir = projectWithExtraBody("project-extra-restart");
    const runDir = join(workspace, "run-extra-restart");
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: pauseThenContinueScript,
    });
    const first = openService({ runDir, port });
    let runId: string;
    try {
      const started = first.start(inputWithExtraBody(projectDir, "project_extra_restart"));
      runId = started.run.runId;
      const paused = await first.advance(runId);
      expect(paused.run.state).toBe("paused");
    } finally {
      first.close();
    }

    const second = openService({
      runDir,
      port,
      epoch: "epoch_fix_two",
      ownerId: "owner_fix_two",
    });
    try {
      const resumed = second.resume(runId, {
        action: "continue",
        note: "the human read the session and decides",
      });
      // The binding of the run holds: the extra bodies did not change it.
      expect(resumed.run.state).toBe("active");
      expect(resumed.pauses.some((pause) => pause.reason === "baseline_version_mismatch")).toBe(
        false,
      );
      await second.advance(runId);
      const assignment = port.sends
        .map((send) => decodeEnvelope(send.text))
        .find((envelope) => envelope?.kind === "assignment" && envelope.target_role === "guardian");
      expect(assignment).toBeDefined();
      // The index of the next message names the extra body again: the
      // bodies are on the disk and the host reads them there.
      const rows = indexRowsOf(assignment?.task_input ?? "");
      const extra = rows.find((row) => row.path.endsWith("body-1.md"));
      expect(extra).toBeDefined();
      expect(extra?.chars).toBe(String(EXTRA_TEXT.length));
      expect(extra?.sha256).toBe(digestOf(EXTRA_TEXT));
    } finally {
      second.close();
    }
  });
});
