import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalJson } from "../src/baseline";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { pauseScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, TaskPolicy, WorkLoopStartInput } from "../src/types";

/**
 * The two tracks of the view of a role.
 *
 * The decision of the owner of the project of 2026-11-20 ("C 双轨") says:
 * a change of the **rule track** stops a run, and a change of the
 * **derived track** does not stop it, but it is written into the ledger
 * of the run, item by item.
 *
 * These tests prove the four cases:
 *
 * - a derived track that changed lets the run go on, and the change is
 *   written into the ledger with the items that changed;
 * - a rule track that changed stops the run;
 * - a run that was bound before the two tracks were told apart stops,
 *   because its rules may not be checked;
 * - a fact whose content changed stops the run when the round may not
 *   write that file: the material that the roles were given changed under
 *   the round, and nobody asked for that. A fact whose content changed
 *   **inside the write face** of the round is the work of the round: it is
 *   written into the ledger and the round goes on (`R-FIX-236`).
 *
 * The answers of the roles come from the scripts of the synthetic
 * stand-in. Nothing here proves anything about a model: these tests prove
 * what the host settles, what it refuses and what it writes.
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

const CONSTITUTION = "# 项目宪法（双轨样例）\n\n- 只在已批准范围内工作。\n";

let workspace: string;
let projectDir: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-view-tracks-"));
  projectDir = join(workspace, "project");
  writeProject(projectDir);
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

/**
 * A project with a constitution, a ledger and a manifest of facts.
 *
 * The manifest is written here and not by the fixture of the package: the
 * fixture of the package does not write it yet, and that gap belongs to
 * the round that is open (`R-FIX-81`). Writing it here keeps this test
 * independent of that round and does not repair it.
 */
function writeProject(dir: string): void {
  const sop = join(dir, ".sop");
  const docs = join(sop, "docs");
  mkdirSync(docs, { recursive: true });
  mkdirSync(join(dir, "docs", "facts"), { recursive: true });
  writeFileSync(join(docs, "constitution.md"), CONSTITUTION, "utf8");
  writeFileSync(
    join(sop, "tasks.json"),
    `${JSON.stringify(
      {
        schema_version: "0.1.0",
        release: { required_task_ids: ["task_tracks"] },
        tasks: [
          {
            id: "task_tracks",
            title: "任务 task_tracks",
            phase: 1,
            status: "in_progress",
            verification: "planned",
            ac_ids: ["AC-TRACKS-001"],
            depends_on: [],
            owner: "项目负责人",
            implementation: ["packages/maef-orchestrator/src"],
            tests: ["packages/maef-orchestrator/tests"],
            evidence: [],
          },
        ],
        release_history: [],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  writeFileSync(
    join(dir, "docs", "facts", "decision-core.md"),
    "# 核心架构决定\n\nMAEF 的三个角色各自独立。\n",
    "utf8",
  );
  writeFileSync(
    join(dir, "docs", "facts.json"),
    `${JSON.stringify(
      {
        schema_version: "0.1.0",
        facts: [
          {
            id: "maef-decision-core-architecture",
            class: "decision",
            status: "current",
            version: "1",
            source: "docs/facts/decision-core.md",
            note: "三个角色各自独立。",
          },
        ],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

function input(policy: TaskPolicy = POLICY): WorkLoopStartInput {
  return {
    taskRef: "task_tracks",
    projectRef: "project_tracks",
    projectDir,
    coreStoreId: "store_tracks",
    coreEpoch: "epoch_core_tracks",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy,
  };
}

/** Start a run, let it pause, and return the id of the run. */
async function startAndPause(runDir: string, policy?: TaskPolicy): Promise<string> {
  const service = WorkLoopService.open({
    runDir,
    port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: pauseScript }),
    epoch: "epoch_tracks",
    ownerId: "owner_tracks",
  });
  try {
    const started = service.start(input(policy));
    await service.advance(started.run.runId);
    expect(service.status(started.run.runId).run.state).toBe("paused");
    return started.run.runId;
  } finally {
    service.close();
  }
}

/** The file of the ledger of a run. */
function ledgerOf(runDir: string): string {
  return join(runDir, "work-loop.db");
}

/**
 * Write the derived track of a role into the ledger of a run.
 *
 * This is what an implementation that changed its own assembly looks like
 * from the outside: the run was bound to a track that the implementation
 * assembles in another way now. The test writes the track that the run
 * was bound to, so that the guard of the host sees a derived track that
 * changed.
 */
function writeBoundDerivedTrack(
  runDir: string,
  role: string,
  track: { fact_views: unknown[]; required_fields: string[] },
): void {
  const json = canonicalJson(track);
  const digest = createHash("sha256").update(json, "utf8").digest("hex");
  const db = new Database(ledgerOf(runDir));
  try {
    db.prepare(
      `UPDATE work_loop_role_views SET derived_sha256 = ?, derived_json = ? WHERE role = ?`,
    ).run(digest, json, role);
  } finally {
    db.close();
  }
}

describe("the two tracks of the view of a role", () => {
  it("lets a run go on when the derived track changed, and writes the change into the ledger", async () => {
    const runDir = join(workspace, "run-derived");
    const runId = await startAndPause(runDir);

    // The run was bound to a derived track that held no fact and named
    // the fields of the schema of the contract: the implementation that
    // is in the tree now assembles the fact into the view and names the
    // fields of the version of the contract.
    writeBoundDerivedTrack(runDir, "builder", {
      fact_views: [],
      required_fields: ["schema_version", "run_id", "dispatch_id", "role", "outcome", "summary"],
    });

    const service = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: pauseScript }),
      epoch: "epoch_tracks_two",
      ownerId: "owner_tracks_two",
    });
    try {
      const resumed = service.resume(runId, {
        action: "continue",
        note: "a human read the session and continues the run",
      });
      // The derived track changed, but that is not a refusal: the run
      // goes on.
      expect(resumed.run.state).toBe("active");
      expect(resumed.blockedReason).not.toBe("baseline_version_mismatch");

      // The change is written into the ledger of the run, item by item.
      const events = resumed.events.filter((event) => event.kind === "run.derived_view_change");
      expect(events.length).toBeGreaterThan(0);
      const detail = events[0]!.detail as {
        changes: { role: string; items: string[] }[];
      };
      const builder = detail.changes.find((change) => change.role === "builder");
      expect(builder).toBeDefined();
      // F-10 now delivers a draft's identity/status in the catalogue, never its body as current knowledge.
      expect(builder!.items.join(" ")).toContain("_maef_knowledge_catalogue");
      const envelope = JSON.parse(service.database.getDispatchBody(resumed.dispatches.at(-1)!.dispatchId)!);
      const factViews = envelope.role_profile.project_rule_views;
      expect(factViews.some((v: {id:string}) => v.id === "maef-decision-core-architecture")).toBe(false);
      const catalogue = factViews.find((v: {id:string}) => v.id === "_maef_knowledge_catalogue");
      if (catalogue) expect(catalogue.content).toContain("maef-decision-core-architecture");
    } finally {
      service.close();
    }
  });

  it("stops a run when the rules changed", async () => {
    const runDir = join(workspace, "run-rules");
    const runId = await startAndPause(runDir);

    // The constitution of the project is the rule track of the roles: it
    // is the authoritative material that they were given.
    writeFileSync(
      join(projectDir, ".sop", "docs", "constitution.md"),
      `${CONSTITUTION}\n- 这一条在运行之后被写进去了。\n`,
      "utf8",
    );

    const service = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: pauseScript }),
      epoch: "epoch_tracks_three",
      ownerId: "owner_tracks_three",
    });
    try {
      const resumed = service.resume(runId, { action: "continue", note: "go on" });
      expect(resumed.run.state).toBe("paused");
      expect(resumed.blockedReason).toBe("baseline_version_mismatch");
      const pause = resumed.pauses[resumed.pauses.length - 1]!;
      expect(pause.reason).toBe("baseline_version_mismatch");
      expect(pause.evidence.join(" ")).toContain("the rules of the");
    } finally {
      service.close();
    }
  });

  it("stops a run that was bound before the two tracks were told apart", async () => {
    const runDir = join(workspace, "run-old");
    const runId = await startAndPause(runDir);

    // A file of an older version holds no track: the rules of that run
    // may not be told apart from the material that was derived from them.
    const db = new Database(ledgerOf(runDir));
    try {
      db.prepare(`UPDATE work_loop_role_views SET rule_sha256 = ''`).run();
    } finally {
      db.close();
    }

    const service = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: pauseScript }),
      epoch: "epoch_tracks_four",
      ownerId: "owner_tracks_four",
    });
    try {
      const resumed = service.resume(runId, { action: "continue", note: "go on" });
      expect(resumed.run.state).toBe("paused");
      expect(resumed.blockedReason).toBe("baseline_version_mismatch");
      const pause = resumed.pauses[resumed.pauses.length - 1]!;
      expect(pause.evidence.join(" ")).toContain("bound before the rules");
    } finally {
      service.close();
    }
  });

  it("stops a run when the content of a fact changed", async () => {
    const runDir = join(workspace, "run-facts");
    const runId = await startAndPause(runDir);

    // The facts are the authoritative material of the project: they are
    // not a derived quantity, and a fact whose content changed is a
    // refusal.
    writeFileSync(
      join(projectDir, "docs", "facts", "decision-core.md"),
      "# 核心架构决定\n\n这一条在运行之后被改了。\n",
      "utf8",
    );

    const service = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: pauseScript }),
      epoch: "epoch_tracks_five",
      ownerId: "owner_tracks_five",
    });
    try {
      const resumed = service.resume(runId, { action: "continue", note: "go on" });
      expect(resumed.run.state).toBe("paused");
      expect(resumed.blockedReason).toBe("baseline_version_mismatch");
      const pause = resumed.pauses[resumed.pauses.length - 1]!;
      expect(pause.evidence.join(" ")).toContain("the facts of the");
      // The refusal names the file that changed: a human sees what to
      // undo, to grant or to repair.
      expect(pause.evidence.join(" ")).toContain("docs/facts/decision-core.md");
    } finally {
      service.close();
    }
  });

  it("lets a run go on when the content of a fact changed and the round may write that file", async () => {
    const runDir = join(workspace, "run-facts-written");
    // The round may write the document that the fact points at: the
    // source of a fact is material that the implementation may update.
    const policy: TaskPolicy = {
      ...POLICY,
      files: [...POLICY.files, "docs/**"],
      roleWrites: { orchestrator: [], builder: ["docs/**"], guardian: [] },
    };
    const runId = await startAndPause(runDir, policy);

    writeFileSync(
      join(projectDir, "docs", "facts", "decision-core.md"),
      "# 核心架构决定\n\n这一条在运行之后被改了。\n",
      "utf8",
    );

    const service = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: pauseScript }),
      epoch: "epoch_tracks_six",
      ownerId: "owner_tracks_six",
    });
    try {
      const resumed = service.resume(runId, { action: "continue", note: "go on" });
      // The change is inside the write face of the round: it is the work
      // of the round and not a change of the rules.
      expect(resumed.run.state).toBe("active");
      expect(resumed.blockedReason).not.toBe("baseline_version_mismatch");

      // The change is written into the ledger of the run, with the name of
      // the file that changed.
      const events = resumed.events.filter((event) => event.kind === "run.derived_view_change");
      expect(events.length).toBeGreaterThan(0);
      const detail = events[0]!.detail as {
        changes: { role: string; items: string[] }[];
      };
      const items = detail.changes.flatMap((change) => change.items);
      expect(items.join(" ")).toContain("docs/facts/decision-core.md");
    } finally {
      service.close();
    }
  });

  it("says that a run that waits for its binding may not be continued", async () => {
    const runDir = join(workspace, "run-not-resumable");
    const runId = await startAndPause(runDir);

    writeFileSync(
      join(projectDir, ".sop", "docs", "constitution.md"),
      `${CONSTITUTION}\n- 这一条在运行之后被写进去了。\n`,
      "utf8",
    );

    const service = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: pauseScript }),
      epoch: "epoch_tracks_seven",
      ownerId: "owner_tracks_seven",
    });
    try {
      const resumed = service.resume(runId, { action: "continue", note: "go on" });
      const pause = resumed.pauses[resumed.pauses.length - 1]!;
      expect(pause.reason).toBe("baseline_version_mismatch");
      // The pause says that the round may not be continued: the resume
      // runs the same guard and is refused as well.
      expect(pause.nextSteps.join(" ")).toContain("may not be continued");
    } finally {
      service.close();
    }
  });

  it("writes the two tracks into the ledger of the run when it starts", async () => {
    const runDir = join(workspace, "run-rows");
    await startAndPause(runDir);
    const db = new Database(ledgerOf(runDir), { readonly: true });
    try {
      const rows = db
        .prepare(
          `SELECT role, rule_sha256, rule_json, derived_sha256, derived_json
             FROM work_loop_role_views ORDER BY role`,
        )
        .all() as Record<string, string>[];
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        expect(row["rule_sha256"]).toMatch(/^[0-9a-f]{64}$/);
        expect(row["derived_sha256"]).toMatch(/^[0-9a-f]{64}$/);
        const rule = JSON.parse(row["rule_json"] ?? "{}") as { rule_views: { id: string }[] };
        expect(rule.rule_views.map((view) => view.id)).toContain("maef-project-constitution");
        const derived = JSON.parse(row["derived_json"] ?? "{}") as {
          fact_views: { id: string }[];
          required_fields: string[];
        };
        expect(derived.fact_views.map((view) => view.id)).toContain(
          "maef-decision-core-architecture",
        );
        expect(derived.required_fields.length).toBeGreaterThan(0);
      }
    } finally {
      db.close();
    }
    // The file of the run is the one of the host, and the ledger is a
    // real file of the run.
    expect(readFileSync(ledgerOf(runDir)).length).toBeGreaterThan(0);
  });
});
