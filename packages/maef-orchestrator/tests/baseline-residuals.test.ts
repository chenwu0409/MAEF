import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BASELINE_APPROVAL_FILE, BASELINE_ASSET_FILE, loadCodingTeamBaseline } from "../src/baseline";
import { writeApprovalAnchor, writeBaselineFixture } from "../src/fakes/baseline-fixture";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { FIXTURE_CONSTITUTION, writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import { readProjectRuleViews } from "../src/project-rules";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The counter-examples of the residuals of the repair of the coding team
 * baseline.
 *
 * Two findings are open: CTB-02 (the entry that settles an answer has to
 * use the guard of the binding of the run) and CTB-03 (the real target of
 * the material of the project rules has to be inside the real root of the
 * authorized project).
 *
 * The answers of the roles come from the scripts of the synthetic
 * stand-in. Nothing here proves anything about a model: these tests prove
 * what the host settles, what it refuses and what it writes.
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
  workspace = mkdtempSync(join(tmpdir(), "maef-baseline-residuals-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

/**
 * Whether this machine lets a test create a link of a file.
 *
 * A link of a file needs a privilege that a normal session on Windows does
 * not have. The counter-example of the link of a file is then skipped and
 * the rule is covered by the counter-example of the junction, which is the
 * same policy on a link that this machine does allow.
 */
const FILE_LINK_SUPPORTED = (() => {
  try {
    const probe = mkdtempSync(join(tmpdir(), "maef-file-link-probe-"));
    const source = join(probe, "source.md");
    writeFileSync(source, "probe", "utf8");
    symlinkSync(source, join(probe, "link.md"), "file");
    return true;
  } catch {
    return false;
  }
})();

/** Read a JSON file of the repository. */
function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

/** Write a JSON file. */
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

/** Create a junction of a directory; the target has to be absolute. */
function makeJunction(target: string, path: string): boolean {
  try {
    symlinkSync(target, path, "junction");
    return true;
  } catch {
    return false;
  }
}

function openService(options: {
  readonly runDir: string;
  readonly port: FakeWorkLoopPort;
  readonly epoch?: string;
  readonly ownerId?: string;
  readonly policyDir?: string;
  readonly schemaDir?: string;
  readonly clock?: () => number;
}): WorkLoopService {
  return WorkLoopService.open({
    runDir: options.runDir,
    port: options.port,
    epoch: options.epoch ?? "epoch_residual",
    ownerId: options.ownerId ?? "owner_residual",
    ...(options.policyDir ? { policyDir: options.policyDir } : {}),
    ...(options.schemaDir ? { schemaDir: options.schemaDir } : {}),
    ...(options.clock ? { clock: options.clock } : {}),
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
    coreStoreId: "store_residual",
    coreEpoch: "epoch_core_residual",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
    ...overrides,
  };
}

/**
 * An asset that is valid and another asset.
 *
 * The rules of the repository with one changed word, approved by an anchor
 * of its own. It is not a broken asset: it is another asset, and a run that
 * was bound to the first one may not go on with the second one.
 */
function writeOtherAsset(name: string): string {
  const dir = join(workspace, name);
  const asset = readJson(join(POLICY_DIR, BASELINE_ASSET_FILE));
  const rules = asset["common_rules"] as Record<string, unknown>[];
  rules[0]!["text"] = `${String(rules[0]!["text"])}（另一个版本）`;
  writeBaselineFixture(dir, asset);
  return dir;
}

/**
 * A directory of schemas that holds another contract.
 *
 * The contract of the Orchestrator is the same schema with another
 * description: the answers still satisfy it, but the content that the run
 * was bound to is another content.
 */
function writeOtherSchemaDir(name: string): string {
  const dir = join(workspace, name);
  mkdirSync(dir, { recursive: true });
  for (const file of [
    "coding-team-baseline.schema.json",
    "work-loop-intent.schema.json",
    "work-loop-report.schema.json",
    "work-loop-run.schema.json",
    "work-loop-envelope.schema.json",
  ]) {
    copyFileSync(join(SCHEMA_DIR, file), join(dir, file));
  }
  const path = join(dir, "work-loop-intent.schema.json");
  const schema = readJson(path);
  schema["description"] = `${String(schema["description"] ?? "")}（另一个合同）`;
  writeJson(path, schema);
  return dir;
}

/** Change the material of the project rules of a run that is on disk. */
function changeProjectMaterial(projectDir: string): void {
  writeFileSync(
    join(projectDir, ".sop", "docs", "constitution.md"),
    `${FIXTURE_CONSTITUTION}\n- 这一条在运行之后被写进去了。\n`,
    "utf8",
  );
}

/** Write a ledger that holds the card of one task. */
function writeLedger(path: string, taskRef: string): void {
  const ledger = {
    schema_version: "0.1.0",
    release: { required_task_ids: [taskRef] },
    tasks: [
      {
        id: taskRef,
        title: `任务 ${taskRef}`,
        phase: 1,
        status: "in_progress",
        verification: "planned",
        ac_ids: ["AC-FIXTURE-001"],
        depends_on: [],
        owner: "项目负责人",
        implementation: [],
        tests: [],
        evidence: [],
      },
    ],
    release_history: [],
  };
  writeFileSync(path, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
}

describe("CTB-02 the guard of the binding in the entry that settles an answer", () => {
  it("refuses to reconcile an unknown dispatch when the project material changed", async () => {
    // The counter-example of the review: a dispatch that was accepted and
    // answered, but whose acknowledgement was lost. The host closed, the
    // constitution of the project was written again and the host opened
    // again. The reconciliation settled the answer of the Orchestrator and
    // prepared the next dispatch under rules that the run never received.
    const runDir = join(workspace, "run-unknown-project-change");
    const projectDir = join(workspace, "project-unknown-project-change");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      // The message is accepted and the answer is in the session; only the
      // acknowledgement names another key.
      wrongAckFromSend: 1,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    const unknown = await first.advance(started.run.runId);
    expect(unknown.dispatches[0]!.status).toBe("unknown");
    expect(port.sendCount).toBe(1);
    first.close();

    changeProjectMaterial(projectDir);

    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
    });
    try {
      const result = await second.reconcile(started.run.runId);
      // The answer of the Orchestrator is not settled and the next
      // dispatch is not prepared: the run waits for a human.
      expect(result.outcome).toBe("still_unknown");
      expect(result.status.run.state).toBe("paused");
      expect(result.status.blockedReason).toBe("baseline_version_mismatch");
      expect(result.status.dispatches).toHaveLength(1);
      expect(result.status.dispatches[0]!.status).toBe("unknown");
      expect(result.status.reports).toHaveLength(0);
      expect(result.status.events.some((event) => event.kind === "run.binding_mismatch")).toBe(
        true,
      );
      // Nothing was sent again.
      expect(port.sendCount).toBe(1);
    } finally {
      second.close();
    }
  });

  it("refuses to reconcile an unknown dispatch when the asset changed", async () => {
    const runDir = join(workspace, "run-unknown-asset-change");
    const projectDir = join(workspace, "project-unknown-asset-change");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      wrongAckFromSend: 1,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    await first.advance(started.run.runId);
    first.close();

    const otherDir = writeOtherAsset("policies-other-asset");
    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
      policyDir: otherDir,
    });
    try {
      const result = await second.reconcile(started.run.runId);
      expect(result.outcome).toBe("still_unknown");
      expect(result.status.blockedReason).toBe("baseline_version_mismatch");
      expect(result.status.dispatches[0]!.status).toBe("unknown");
      expect(result.status.reports).toHaveLength(0);
      expect(port.sendCount).toBe(1);
    } finally {
      second.close();
    }
  });

  it("refuses to reconcile an unknown dispatch when the contract changed", async () => {
    const runDir = join(workspace, "run-unknown-contract-change");
    const projectDir = join(workspace, "project-unknown-contract-change");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      wrongAckFromSend: 1,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    await first.advance(started.run.runId);
    first.close();

    const schemaDir = writeOtherSchemaDir("schemas-other");
    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
      schemaDir,
    });
    try {
      const result = await second.reconcile(started.run.runId);
      expect(result.outcome).toBe("still_unknown");
      expect(result.status.blockedReason).toBe("baseline_version_mismatch");
      expect(result.status.dispatches[0]!.status).toBe("unknown");
      expect(result.status.reports).toHaveLength(0);
      expect(port.sendCount).toBe(1);
    } finally {
      second.close();
    }
  });

  it("refuses to accept the report of the Builder when the project material changed", async () => {
    // The report of the Builder is an answer like every other answer: it
    // may not be accepted under rules that the run never received.
    const runDir = join(workspace, "run-builder-report");
    const projectDir = join(workspace, "project-builder-report");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      // The second send is the one of the Builder.
      wrongAckFromSend: 2,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    const unknown = await first.advance(started.run.runId);
    const builderDispatch = unknown.dispatches.find(
      (dispatch) => dispatch.targetRole === "builder",
    );
    expect(builderDispatch?.status).toBe("unknown");
    expect(unknown.reports.some((report) => report.role === "builder")).toBe(false);
    first.close();

    changeProjectMaterial(projectDir);

    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
    });
    try {
      const result = await second.reconcile(started.run.runId);
      expect(result.outcome).toBe("still_unknown");
      expect(result.status.blockedReason).toBe("baseline_version_mismatch");
      // The report of the Builder is not accepted and no report is written.
      expect(result.status.reports.some((report) => report.role === "builder")).toBe(false);
      const dispatch = result.status.dispatches.find(
        (entry) => entry.targetRole === "builder",
      );
      expect(dispatch?.status).toBe("unknown");
      expect(port.sendCount).toBe(2);
    } finally {
      second.close();
    }
  });

  it("refuses to accept the report of the Guardian when the project material changed", async () => {
    const runDir = join(workspace, "run-guardian-report");
    const projectDir = join(workspace, "project-guardian-report");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      // The fourth send is the one of the Guardian.
      wrongAckFromSend: 4,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    const unknown = await first.advance(started.run.runId);
    const guardianDispatch = unknown.dispatches.find(
      (dispatch) => dispatch.targetRole === "guardian",
    );
    expect(guardianDispatch?.status).toBe("unknown");
    // The report of the Builder was accepted before the loss; the report
    // of the Guardian was never written.
    expect(unknown.reports.some((report) => report.role === "guardian")).toBe(false);
    first.close();

    changeProjectMaterial(projectDir);

    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
    });
    try {
      const result = await second.reconcile(started.run.runId);
      expect(result.outcome).toBe("still_unknown");
      expect(result.status.blockedReason).toBe("baseline_version_mismatch");
      // The report of the Guardian is not accepted and no report of it is
      // written.
      expect(result.status.reports.some((report) => report.role === "guardian")).toBe(false);
      const dispatch = result.status.dispatches.find(
        (entry) => entry.targetRole === "guardian",
      );
      expect(dispatch?.status).toBe("unknown");
      expect(port.sendCount).toBe(4);
    } finally {
      second.close();
    }
  });

  it("refuses to settle a sent dispatch when the project material changed", async () => {
    // A dispatch that was sent and acknowledged but whose answer was not
    // collected yet is an open dispatch as well: the reconciliation may
    // not settle it under rules that the run never received.
    const runDir = join(workspace, "run-sent-dispatch");
    const projectDir = join(workspace, "project-sent-dispatch");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    const sent = await first.advance(started.run.runId, { maxSteps: 1 });
    expect(sent.dispatches[0]!.status).toBe("sent");
    expect(port.sendCount).toBe(1);
    first.close();

    changeProjectMaterial(projectDir);

    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
    });
    try {
      const result = await second.reconcile(started.run.runId);
      expect(result.outcome).toBe("still_unknown");
      expect(result.status.blockedReason).toBe("baseline_version_mismatch");
      // The dispatch is neither settled nor prepared again.
      expect(result.status.dispatches).toHaveLength(1);
      expect(result.status.dispatches[0]!.status).toBe("sent");
      expect(result.status.reports).toHaveLength(0);
      expect(port.sendCount).toBe(1);
    } finally {
      second.close();
    }
  });

  it("converges and does not send again when the binding still holds", async () => {
    // The other side of the guard: a run whose binding holds is settled as
    // before. The reconciliation reads the session and never sends.
    const runDir = join(workspace, "run-binding-holds");
    const projectDir = join(workspace, "project-binding-holds");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      wrongAckFromSend: 1,
    });
    const first = openService({ runDir, port });
    const started = first.start(makeInput(projectDir));
    await first.advance(started.run.runId);
    const keyOfTheFirstSend = port.sends[0]!.messageKey;
    first.close();

    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
    });
    try {
      const result = await second.reconcile(started.run.runId);
      expect(result.outcome).toBe("converged");
      expect(result.status.blockedReason).toBeNull();
      // The dispatch of the Orchestrator is settled and the next dispatch
      // is prepared.
      expect(result.status.dispatches[0]!.status).toBe("completed");
      expect(result.status.dispatches).toHaveLength(2);
      expect(result.status.dispatches[1]!.status).toBe("prepared");
      // The message of the first dispatch was not sent again.
      expect(port.sendCount).toBe(1);
      expect(port.sends.filter((send) => send.messageKey === keyOfTheFirstSend)).toHaveLength(1);
    } finally {
      second.close();
    }
  });

  it("keeps the final state of a run that is over", async () => {
    // The guard of the binding may not write anything into a run that
    // ended: the terminal protection comes first.
    const runDir = join(workspace, "run-final-state");
    const projectDir = join(workspace, "project-final-state");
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
    first.close();

    changeProjectMaterial(projectDir);

    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
    });
    try {
      const result = await second.reconcile(started.run.runId);
      expect(result.outcome).toBe("nothing_open");
      expect(result.status.run.state).toBe("completed");
      expect(result.status.pauses).toHaveLength(before.pauses.length);
      expect(result.status.dispatches).toHaveLength(before.dispatches.length);
      expect(port.sendCount).toBe(before.dispatches.length);
    } finally {
      second.close();
    }
  });

  it("keeps the absolute deadline of the run", async () => {
    // The reconciliation does not apply a result after the deadline of the
    // run: the deadline comes before the guard of the binding.
    const runDir = join(workspace, "run-deadline");
    const projectDir = join(workspace, "project-deadline");
    writeFixtureProject(projectDir, { taskRef: "task_fix" });
    let now = Date.parse("2026-01-01T00:00:00.000Z");
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      wrongAckFromSend: 1,
    });
    const first = openService({ runDir, port, clock: () => now });
    const started = first.start(
      makeInput(projectDir, {
        policy: { ...POLICY, wallClockMs: 1_000 },
      }),
    );
    await first.advance(started.run.runId);
    first.close();

    const second = openService({
      runDir,
      port,
      epoch: "epoch_residual_two",
      ownerId: "owner_residual_two",
      clock: () => now,
    });
    try {
      now = Date.parse("2026-01-01T01:00:00.000Z");
      const result = await second.reconcile(started.run.runId);
      expect(result.outcome).toBe("still_unknown");
      // The deadline of the run is absolute: the reconciliation does not
      // apply an answer after it and it says why the run waits.
      expect(result.status.pauses.some((pause) => pause.reason === "wall_clock_exhausted")).toBe(
        true,
      );
      expect(result.status.run.state).toBe("paused");
      expect(result.status.dispatches[0]!.status).toBe("unknown");
      expect(port.sendCount).toBe(1);
    } finally {
      second.close();
    }
  });
});

describe("the metadata of the approval is not a second approval", () => {
  it("agrees with the anchor on the date and on the words of the approval", () => {
    // The non-blocking record of the review: the date and the words of
    // the approval are written twice, in the asset and in the anchor. The
    // two copies have to be the same.
    const baseline = loadCodingTeamBaseline();
    expect(baseline.source.approvedOn).toBe(baseline.approval.approvedOn);
    expect(baseline.source.approval).toBe(baseline.approval.approval);
  });

  it("refuses an asset whose copy of the date of the approval differs from the anchor", () => {
    const dir = join(workspace, "policies-other-date");
    mkdirSync(dir, { recursive: true });
    const asset = readJson(join(POLICY_DIR, BASELINE_ASSET_FILE));
    const source = asset["source"] as Record<string, unknown>;
    source["approved_on"] = "2020-01-01";
    writeBaselineFixture(dir, asset);
    // The anchor keeps the date of the approval of the repository: the
    // copy in the asset tells another story.
    writeApprovalAnchor(dir, {
      ...readJson(join(dir, BASELINE_APPROVAL_FILE)),
      approved_on: "2026-11-17",
    });

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /names the date of the approval 2020-01-01 and the anchor names/,
    );
  });

  it("refuses an asset whose copy of the words of the approval differs from the anchor", () => {
    const dir = join(workspace, "policies-other-words");
    mkdirSync(dir, { recursive: true });
    const asset = readJson(join(POLICY_DIR, BASELINE_ASSET_FILE));
    const source = asset["source"] as Record<string, unknown>;
    source["approval"] = "这一条批准是另写的";
    writeBaselineFixture(dir, asset);
    writeApprovalAnchor(dir, {
      ...readJson(join(dir, BASELINE_APPROVAL_FILE)),
      approval: "认可该草案，按此落地",
    });

    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(
      /names the words of the approval/,
    );
  });
});

describe("CTB-03 the real target of the material of the project rules", () => {
  const rules = loadCodingTeamBaseline().projectRules;

  it("refuses a junction of the project that leaves the project", () => {
    // The counter-example of the review: the `.sop` of the authorized
    // project was a junction to a directory of another project. The check
    // of the name of the file passed and the text of the other project
    // entered the view of the roles.
    const root = join(workspace, "junction-outside");
    const project = join(root, "project");
    const other = join(root, "other-project");
    mkdirSync(project, { recursive: true });
    writeFixtureProject(other, { taskRef: "task_fix" });
    // The `.sop` of the authorized project is a junction to the `.sop` of
    // the other project: every name of the material stays inside the
    // project and every real target does not.
    expect(makeJunction(join(other, ".sop"), join(project, ".sop"))).toBe(true);

    expect(() =>
      readProjectRuleViews(rules, { projectDir: project, taskRef: "task_fix" }),
    ).toThrow(/is outside the authorized project/);
  });

  it("refuses a link of an ancestor of the material that leaves the project", () => {
    // The link is not on the file itself but on the directory that holds
    // it: the real target is still outside the project.
    const root = join(workspace, "ancestor-outside");
    const project = join(root, "project");
    const outsideDocs = join(root, "outside-docs");
    mkdirSync(join(project, ".sop"), { recursive: true });
    mkdirSync(outsideDocs, { recursive: true });
    writeFileSync(join(outsideDocs, "constitution.md"), FIXTURE_CONSTITUTION, "utf8");
    writeLedger(join(project, ".sop", "tasks.json"), "task_fix");
    expect(makeJunction(outsideDocs, join(project, ".sop", "docs"))).toBe(true);

    expect(() =>
      readProjectRuleViews(rules, { projectDir: project, taskRef: "task_fix" }),
    ).toThrow(/is outside the authorized project/);
  });

  it.skipIf(!FILE_LINK_SUPPORTED)(
    "refuses a link of the file that leaves the project",
    () => {
      // The same policy on a link of the file itself.
      const root = join(workspace, "file-link-outside");
      const project = join(root, "project");
      const outside = join(root, "outside.md");
      mkdirSync(join(project, ".sop", "docs"), { recursive: true });
      writeFileSync(outside, FIXTURE_CONSTITUTION, "utf8");
      writeLedger(join(project, ".sop", "tasks.json"), "task_fix");
      symlinkSync(outside, join(project, ".sop", "docs", "constitution.md"), "file");

      expect(() =>
        readProjectRuleViews(rules, { projectDir: project, taskRef: "task_fix" }),
      ).toThrow(/is outside the authorized project/);
    },
  );

  it("delivers the material of a project that is reached through an alias", () => {
    // The root of the project is the real root: the alias does not widen
    // the scope and does not make the host mistake one project for
    // another.
    const root = join(workspace, "alias-project");
    const real = join(root, "real-project");
    const alias = join(root, "alias");
    writeFixtureProject(real, {
      taskRef: "task_fix",
      constitution: "PROJECT A 的宪法正文",
    });
    expect(makeJunction(real, alias)).toBe(true);

    const views = readProjectRuleViews(rules, { projectDir: alias, taskRef: "task_fix" });
    const constitution = views.find((view) => view.id === "maef-project-constitution");
    expect(constitution?.content).toContain("PROJECT A");
  });

  it("does not mistake another project for the project of the alias", () => {
    const root = join(workspace, "alias-other-project");
    const real = join(root, "real-project");
    const alias = join(root, "alias");
    writeFixtureProject(real, {
      taskRef: "task_fix",
      constitution: "PROJECT A 的宪法正文",
    });
    writeFixtureProject(join(root, "other-project"), {
      taskRef: "task_fix",
      constitution: "PROJECT B 的宪法正文",
    });
    expect(makeJunction(real, alias)).toBe(true);

    const views = readProjectRuleViews(rules, { projectDir: alias, taskRef: "task_fix" });
    const constitution = views.find((view) => view.id === "maef-project-constitution");
    expect(constitution?.content).toContain("PROJECT A");
    expect(constitution?.content).not.toContain("PROJECT B");
  });

  it("delivers a link that stays inside the project", () => {
    // A link is not a boundary by itself: the real target is. A link that
    // stays inside the real root of the project is the content of the same
    // project and is delivered.
    const root = join(workspace, "link-inside");
    const project = join(root, "project");
    const shared = join(project, "shared");
    mkdirSync(shared, { recursive: true });
    mkdirSync(join(project, ".sop"), { recursive: true });
    writeFileSync(join(shared, "constitution.md"), "项目内的共享正文", "utf8");
    writeLedger(join(project, ".sop", "tasks.json"), "task_fix");
    expect(makeJunction(shared, join(project, ".sop", "docs"))).toBe(true);

    const views = readProjectRuleViews(rules, { projectDir: project, taskRef: "task_fix" });
    const constitution = views.find((view) => view.id === "maef-project-constitution");
    expect(constitution?.content).toContain("项目内的共享正文");
  });

  it("writes no run when the material of the project leaves the project", () => {
    const root = join(workspace, "service-junction-outside");
    const runDir = join(root, "run");
    const project = join(root, "project");
    const other = join(root, "other-project");
    mkdirSync(project, { recursive: true });
    writeFixtureProject(other, { taskRef: "task_fix" });
    expect(makeJunction(join(other, ".sop"), join(project, ".sop"))).toBe(true);

    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService({ runDir, port });
    try {
      expect(() => service.start(makeInput(project))).toThrow(
        /is outside the authorized project/,
      );
      // Nothing was written and nothing was sent.
      expect(service.database.getActiveRunByProject("project_fix")).toBeNull();
      expect(port.sendCount).toBe(0);
    } finally {
      service.close();
    }
  });
});
