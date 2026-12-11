import { parseBudgetGrant } from "./budget.js";
/**
 * The persistent store of the work loop.
 *
 * One SQLite file holds every run, dispatch, report, pause and event. The
 * file is the single authority: the exported run document is a copy of it,
 * never a second book of records.
 *
 * The constraints in the schema are the ones that matter across processes:
 * one active run per project, one owner per session and one open dispatch
 * per session. A second process that opens the same file sees the same
 * constraints, so the exclusivity does not live in the memory of one
 * process.
 *
 * Every write checks the execution epoch first. A callback of an older
 * owner that arrives after a restart finds another epoch and is refused.
 *
 * The local steps of a run are written in one transaction each: the intent
 * of a role, the end of its dispatch, the settlement of the budget and the
 * next step of the run belong together. A crash in the middle of them
 * leaves nothing behind, so a restart may apply them again without writing
 * anything twice.
 */

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { newId, nowIso, stableStringify } from "@maef/core";
import { WorkLoopError } from "./errors.js";
import type {
  BindingRecord,
  BindingState,
  CheckpointRecord,
  ContractReadPaths,
  DispatchRecord,
  DispatchSource,
  DispatchStatus,
  EventRecord,
  PauseRecord,
  ReportRecord,
  RoleViewRecord,
  FactViewRecord,
  RunRecord,
  RunState,
  TaskPolicy,
  WorkLoopRole,
} from "./types.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS work_loop_budget_grants (
  grant_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_loop_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  owner_epoch TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS work_loop_runs (
  run_id TEXT PRIMARY KEY,
  task_ref TEXT NOT NULL,
  task_input TEXT NOT NULL DEFAULT '',
  project_ref TEXT NOT NULL,
  project_dir TEXT NOT NULL DEFAULT '',
  state_dir TEXT NOT NULL DEFAULT '',
  core_store_id TEXT NOT NULL,
  core_epoch TEXT NOT NULL,
  policy TEXT NOT NULL,
  state TEXT NOT NULL,
  baseline_id TEXT NOT NULL DEFAULT '',
  baseline_version TEXT NOT NULL DEFAULT '',
  baseline_sha256 TEXT NOT NULL DEFAULT '',
  budget_total INTEGER NOT NULL,
  budget_reserved INTEGER NOT NULL DEFAULT 0,
  budget_consumed INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT '',
  deadline_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS work_loop_one_active_run_per_project
  ON work_loop_runs(project_ref)
  WHERE state IN ('active', 'paused');

CREATE TABLE IF NOT EXISTS work_loop_sessions (
  session_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  role TEXT NOT NULL,
  acquired_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS work_loop_dispatches (
  dispatch_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  source TEXT NOT NULL,
  target_role TEXT NOT NULL,
  target_session_id TEXT NOT NULL,
  message_key TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL,
  owner_epoch TEXT NOT NULL,
  status TEXT NOT NULL,
  intent_ref TEXT,
  report_ref TEXT,
  reject_reason TEXT,
  budget_cost INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (run_id, seq)
);

CREATE UNIQUE INDEX IF NOT EXISTS work_loop_one_open_dispatch_per_session
  ON work_loop_dispatches(target_session_id)
  WHERE status IN ('prepared', 'claimed', 'sent', 'acknowledged', 'unknown');

CREATE TABLE IF NOT EXISTS work_loop_reports (
  report_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  dispatch_id TEXT NOT NULL,
  role TEXT NOT NULL,
  session_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS work_loop_intents (
  intent_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  dispatch_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS work_loop_pauses (
  pause_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  dispatch_id TEXT,
  reason TEXT NOT NULL,
  known_state TEXT NOT NULL,
  unknown_effects TEXT NOT NULL,
  next_steps TEXT NOT NULL,
  evidence TEXT NOT NULL,
  input_refs TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS work_loop_events (
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (run_id, seq)
);

CREATE TABLE IF NOT EXISTS work_loop_bindings (
  team_key TEXT NOT NULL,
  role TEXT NOT NULL,
  session_id TEXT NOT NULL,
  state TEXT NOT NULL,
  directory TEXT NOT NULL DEFAULT '',
  agent TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (team_key, role)
);

CREATE TABLE IF NOT EXISTS work_loop_role_views (
  run_id TEXT NOT NULL,
  role TEXT NOT NULL,
  contract_schema TEXT NOT NULL,
  contract_sha256 TEXT NOT NULL,
  view_sha256 TEXT NOT NULL,
  rule_sha256 TEXT NOT NULL DEFAULT '',
  rule_json TEXT NOT NULL DEFAULT '',
  derived_sha256 TEXT NOT NULL DEFAULT '',
  derived_json TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (run_id, role)
);

CREATE TABLE IF NOT EXISTS work_loop_fact_views (
  run_id TEXT NOT NULL,
  role TEXT NOT NULL,
  contract_schema TEXT NOT NULL,
  contract_sha256 TEXT NOT NULL,
  view_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (run_id, role)
);

CREATE TABLE IF NOT EXISTS work_loop_checkpoints (
  checkpoint_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  dispatch_id TEXT,
  role TEXT NOT NULL,
  "trigger" TEXT NOT NULL,
  digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  body TEXT NOT NULL
);
`;

export interface PrepareDispatchInput {
  readonly runId: string;
  readonly source: DispatchSource;
  readonly targetRole: WorkLoopRole;
  readonly targetSessionId: string;
  readonly messageKey: string;
  /** The body of the message; it is written before the host sends it. */
  readonly body: string;
  /** The id of the dispatch; the host chooses it when the body names it. */
  readonly dispatchId?: string;
  readonly budgetCost: number;
}

/** The three parts of a start that have to be written together. */
export interface StartRunInput {
  readonly run: RunRecord;
  readonly roles: readonly { readonly sessionId: string; readonly role: WorkLoopRole }[];
  /**
   * The content identity of the view of every role.
   *
   * The rows are written with the run: a run that does not know the
   * contract and the view that its roles were given may not be continued
   * with another one.
   */
  readonly roleViews: readonly RoleViewRecord[];
  /**
   * The content identity of the facts that every role of the run was given.
   *
   * The rows are written with the run: a run that does not know the facts
   * that its roles were given may not be continued with another set of
   * them.
   */
  readonly factViews: readonly FactViewRecord[];
  readonly initialDispatch: {
    readonly dispatchId: string;
    readonly source: DispatchSource;
    readonly targetRole: WorkLoopRole;
    readonly targetSessionId: string;
    readonly messageKey: string;
    readonly body: string;
    readonly budgetCost: number;
  };
}

/**
 * What happens to a run after a decision of a role was accepted.
 *
 * The three kinds are the three local steps of the host: it sends the next
 * dispatch, it pauses the run, or it ends the run and gives the team back.
 */
export type RunTransition =
  | { readonly kind: "dispatch"; readonly dispatch: PrepareDispatchInput }
  | { readonly kind: "pause"; readonly pause: PauseRecord }
  | {
      readonly kind: "complete";
      readonly reason: string;
      readonly detail?: Record<string, unknown>;
    };

/** The deadline of a local step, as the host sees it. */
export interface TransitionGuard {
  /** The absolute deadline of the run, in milliseconds since the epoch. */
  readonly deadlineAt?: number;
  /** The time of the host, in milliseconds since the epoch. */
  readonly nowMs?: number;
}

function asRun(row: Record<string, unknown>): RunRecord {
  const policy = JSON.parse(String(row["policy"])) as TaskPolicy;
  const createdAt = String(row["created_at"]);
  return {
    runId: String(row["run_id"]),
    baselineId: String(row["baseline_id"] ?? ""),
    baselineVersion: String(row["baseline_version"] ?? ""),
    baselineSha256: String(row["baseline_sha256"] ?? ""),
    taskRef: String(row["task_ref"]),
    taskInput: row["task_input"] ? String(row["task_input"]) : "",
    projectRef: String(row["project_ref"]),
    projectDir: row["project_dir"] ? String(row["project_dir"]) : "",
    stateDir: row["state_dir"] ? String(row["state_dir"]) : "",
    coreStoreId: String(row["core_store_id"]),
    coreEpoch: String(row["core_epoch"]),
    policy,
    contractReadPaths: contractReadPathsOf(row["contract_read_paths"]),
    state: String(row["state"]) as RunState,
    budgetTotal: Number(row["budget_total"]),
    budgetReserved: Number(row["budget_reserved"]),
    budgetConsumed: Number(row["budget_consumed"]),
    startedAt: row["started_at"] ? String(row["started_at"]) : createdAt,
    deadlineAt: row["deadline_at"] ? String(row["deadline_at"]) : createdAt,
    createdAt,
    updatedAt: String(row["updated_at"]),
  };
}

/**
 * The paths of the contract material of the run, as the row holds them.
 *
 * A run of an older file holds no paths, and a row that names no paths is
 * a run whose channel is empty: the host writes `null` for every field of
 * it.
 */
function contractReadPathsOf(value: unknown): ContractReadPaths {
  if (typeof value !== "string" || value.trim() === "") return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    const paths: Record<string, string> = {};
    for (const [field, entry] of Object.entries(record)) {
      if (typeof entry === "string" && entry.trim() !== "") paths[field] = entry;
    }
    return paths as ContractReadPaths;
  } catch {
    return {};
  }
}

function asDispatch(row: Record<string, unknown>): DispatchRecord {
  return {
    dispatchId: String(row["dispatch_id"]),
    runId: String(row["run_id"]),
    seq: Number(row["seq"]),
    source: String(row["source"]) as DispatchSource,
    targetRole: String(row["target_role"]) as WorkLoopRole,
    targetSessionId: String(row["target_session_id"]),
    messageKey: String(row["message_key"]),
    ownerEpoch: String(row["owner_epoch"]),
    status: String(row["status"]) as DispatchStatus,
    intentRef: row["intent_ref"] === null ? null : String(row["intent_ref"]),
    reportRef: row["report_ref"] === null ? null : String(row["report_ref"]),
    rejectReason:
      row["reject_reason"] === null || row["reject_reason"] === undefined
        ? null
        : String(row["reject_reason"]),
    budgetCost: Number(row["budget_cost"]),
    createdAt: String(row["created_at"]),
    updatedAt: String(row["updated_at"]),
  };
}

export class WorkLoopStore {
  private readonly db: Database.Database;
  /** Whether the file was opened for reading only. */
  readonly readOnly: boolean;

  /**
   * A fault the tests open on purpose.
   *
   * The next local transition fails in the middle of its transaction. The
   * transaction is rolled back, so the file keeps the state it had before
   * the transition: that is the crash window of the local writes.
   */
  failNextTransition = false;

  constructor(
    readonly file: string,
    readonly epoch: string,
    options: { readonly readOnly?: boolean } = {},
  ) {
    this.readOnly = options.readOnly === true;
    if (this.readOnly) {
      // A query may not change the file of a run: it does not create a
      // table, it does not migrate a column, it does not write an index
      // again and it does not take the ownership of the file. The file is
      // opened read-only, so that every one of those is impossible and
      // not only unwanted.
      this.db = new Database(file, { readonly: true, fileMustExist: true });
      return;
    }
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.db = new Database(file);
    try {
      this.db.pragma("journal_mode = WAL");
      this.db.pragma("busy_timeout = 5000");
      this.db.pragma("foreign_keys = ON");
      this.db.exec(SCHEMA);
      try {
        this.db.exec(
          `CREATE UNIQUE INDEX IF NOT EXISTS work_loop_one_report_per_dispatch
             ON work_loop_reports(dispatch_id)`,
        );
      } catch {
        // An older file may hold two reports of one dispatch; the service
        // refuses to write a second one anyway.
      }
      this.addColumnIfMissing("work_loop_runs", "started_at", "TEXT NOT NULL DEFAULT ''");
      this.addColumnIfMissing("work_loop_runs", "deadline_at", "TEXT NOT NULL DEFAULT ''");
      // The task text of the human is kept with the run: every later
      // message of the host carries it over to the role that needs it.
      this.addColumnIfMissing("work_loop_runs", "task_input", "TEXT NOT NULL DEFAULT ''");
      // The binding of the normative asset: a run remembers the version
      // and the digest of the asset that its roles were given.
      this.addColumnIfMissing("work_loop_runs", "baseline_id", "TEXT NOT NULL DEFAULT ''");
      this.addColumnIfMissing("work_loop_runs", "baseline_version", "TEXT NOT NULL DEFAULT ''");
      this.addColumnIfMissing("work_loop_runs", "baseline_sha256", "TEXT NOT NULL DEFAULT ''");
      // The directory of the project that a human authorized: the host
      // reads the project rules of the run inside it.
      this.addColumnIfMissing("work_loop_runs", "project_dir", "TEXT NOT NULL DEFAULT ''");
      // The directory of the state of the runtime: the lease of the team,
      // the progress snapshot and the file of the work loop live in it. A
      // run of an older version keeps the state in the project directory.
      this.addColumnIfMissing("work_loop_runs", "state_dir", "TEXT NOT NULL DEFAULT ''");
      // The paths of the contract material of the round: the channel of the
      // run is written from them, and a host that restarts writes the same
      // channel as the host that started the run.
      this.addColumnIfMissing("work_loop_runs", "contract_read_paths", "TEXT NOT NULL DEFAULT ''");
      // The two tracks of the view of a role: the rules that the run was
      // bound to and the material that the implementation derives from
      // them. A file of an older version holds no track: the run of such a
      // file may not be continued, because the rules it was given may not
      // be told apart from the material that was derived from them.
      this.addColumnIfMissing("work_loop_role_views", "rule_sha256", "TEXT NOT NULL DEFAULT ''");
      this.addColumnIfMissing("work_loop_role_views", "rule_json", "TEXT NOT NULL DEFAULT ''");
      this.addColumnIfMissing("work_loop_role_views", "derived_sha256", "TEXT NOT NULL DEFAULT ''");
      this.addColumnIfMissing("work_loop_role_views", "derived_json", "TEXT NOT NULL DEFAULT ''");
      // The reason of a rejected dispatch. A file of an older version holds
      // no reason: the dispatch of such a file was rejected without a
      // reason, and that is what it says.
      this.addColumnIfMissing("work_loop_dispatches", "reject_reason", "TEXT");
      // The index of the open dispatches is written again: a file of an
      // older version does not know the state "claimed", and a dispatch
      // that was claimed may already have reached its role.
      this.db.exec("DROP INDEX IF EXISTS work_loop_one_open_dispatch_per_session");
      this.db.exec(
        `CREATE UNIQUE INDEX work_loop_one_open_dispatch_per_session
           ON work_loop_dispatches(target_session_id)
           WHERE status IN ('prepared', 'claimed', 'sent', 'acknowledged', 'unknown')`,
      );
    } catch (error) {
      // A file that is not a database, or a file of an older structure that
      // cannot be read, leaves the handle of the file open. The handle is
      // closed here: an open handle keeps the file of the run alive on
      // Windows, and the host that reads the failure has to be able to
      // remove the file it was given.
      try {
        this.db.close();
      } catch {
        // The handle is already gone; the original failure is the one that
        // matters.
      }
      throw error;
    }
  }

  /**
   * Open the file of the work loop for reading only.
   *
   * A query may not change the file of a run: it does not create a
   * table, it does not migrate a column, it does not write an index
   * again and it does not take the ownership of the file.
   *
   * A file of an older version is read as it is: the columns that it does
   * not carry are read as empty, and the file keeps its own shape.
   */
  static openReadOnly(file: string): WorkLoopStore {
    return new WorkLoopStore(file, "", { readOnly: true });
  }

  /** Add a column to a table of an older file, without losing its rows. */
  private addColumnIfMissing(table: string, column: string, definition: string): void {
    const columns = this.db.pragma(`table_info(${table})`) as { name: string }[];
    if (columns.some((entry) => entry.name === column)) return;
    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  close(): void {
    this.db.close();
  }

  /** Take the ownership of the file for this epoch. */
  claim(ownerId: string): void {
    if (this.readOnly) {
      throw new WorkLoopError(
        "READ_ONLY",
        "a file that was opened for reading only has no owner to claim",
        { file: this.file },
      );
    }
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO work_loop_meta (id, owner_epoch, owner_id, updated_at)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET owner_epoch = excluded.owner_epoch,
                                        owner_id = excluded.owner_id,
                                        updated_at = excluded.updated_at`,
      )
      .run(this.epoch, ownerId, now);
  }

  /** The epoch that owns the file right now. */
  currentOwnerEpoch(): string | null {
    const row = this.db.prepare(`SELECT owner_epoch FROM work_loop_meta WHERE id = 1`).get() as
      | Record<string, unknown>
      | undefined;
    return row ? String(row["owner_epoch"]) : null;
  }

  /**
   * Refuse a write of an owner that is not the owner anymore.
   *
   * A callback of a process that died and came back with a new epoch must
   * not change the state of the new owner.
   */
  assertOwner(): void {
    if (this.readOnly) {
      throw new WorkLoopError(
        "READ_ONLY",
        "the work-loop file was opened for reading only and may not be written",
        { file: this.file },
      );
    }
    const current = this.currentOwnerEpoch();
    if (current === null) {
      throw new WorkLoopError("STALE_EPOCH", "the work-loop file has no owner", { epoch: this.epoch });
    }
    if (current !== this.epoch) {
      throw new WorkLoopError("STALE_EPOCH", "this owner does not own the work-loop file anymore", {
        epoch: this.epoch,
        current,
      });
    }
  }

  /**
   * Start one run in one transaction.
   *
   * The run, the ownership of the three sessions, the first dispatch with
   * its message key and the reservation of the budget are written
   * together or not at all: a conflict on the second session may not
   * leave a run that nobody owns.
   *
   * The budget of the run is checked in the same transaction, before the
   * first row is written. A run whose budget does not pay for its first
   * dispatch does not exist: no run, no owner, no dispatch, no
   * reservation.
   */
  startRun(input: StartRunInput): DispatchRecord {
    const run = input.run;
    const now = run.createdAt;
    const write = this.db.transaction(() => {
      this.assertOwner();
      const dispatch = input.initialDispatch;
      this.assertBudget(run, dispatch.budgetCost);
      try {
        this.db
          .prepare(
            `INSERT INTO work_loop_runs
               (run_id, task_ref, task_input, project_ref, project_dir, state_dir, core_store_id, core_epoch, policy, state,
                baseline_id, baseline_version, baseline_sha256, contract_read_paths,
                budget_total, budget_reserved, budget_consumed, started_at, deadline_at,
                created_at, updated_at)
             VALUES (@runId, @taskRef, @taskInput, @projectRef, @projectDir, @stateDir, @coreStoreId, @coreEpoch, @policy, @state,
                     @baselineId, @baselineVersion, @baselineSha256, @contractReadPaths,
                     @budgetTotal, 0, 0, @startedAt, @deadlineAt, @createdAt, @updatedAt)`,
          )
          .run({
            runId: run.runId,
            taskRef: run.taskRef,
            taskInput: run.taskInput,
            projectRef: run.projectRef,
            projectDir: run.projectDir ?? "",
            // A run that names no state directory keeps the state of the
            // runtime in the project directory, which is where it was
            // before the field existed.
            stateDir: run.stateDir ?? run.projectDir ?? "",
            coreStoreId: run.coreStoreId,
            coreEpoch: run.coreEpoch,
            policy: stableStringify(run.policy),
            state: run.state,
            // A run that names no version is a run of an older file: it
            // is stored with an empty binding, and the host refuses to
            // continue it with rules that it never received.
            baselineId: run.baselineId ?? "",
            baselineVersion: run.baselineVersion ?? "",
            baselineSha256: run.baselineSha256 ?? "",
            contractReadPaths: stableStringify(run.contractReadPaths ?? {}),
            budgetTotal: run.budgetTotal,
            startedAt: run.startedAt,
            deadlineAt: run.deadlineAt,
            createdAt: now,
            updatedAt: now,
          });
      } catch (error) {
        if (isConstraintError(error)) {
          throw new WorkLoopError(
            "RUN_CONFLICT",
            `the project ${run.projectRef} already has an active work-loop run`,
            { projectRef: run.projectRef, runId: run.runId },
          );
        }
        throw error;
      }
      for (const binding of input.roles) {
        try {
          this.db
            .prepare(
              `INSERT INTO work_loop_sessions (session_id, run_id, role, acquired_at)
               VALUES (?, ?, ?, ?)`,
            )
            .run(binding.sessionId, run.runId, binding.role, now);
        } catch (error) {
          if (isConstraintError(error)) {
            throw new WorkLoopError(
              "SESSION_BUSY",
              `the session ${binding.sessionId} already has an owner`,
              { sessionId: binding.sessionId, runId: run.runId },
            );
          }
          throw error;
        }
      }
      const inserted = this.insertDispatchRow(
        {
          runId: run.runId,
          source: dispatch.source,
          targetRole: dispatch.targetRole,
          targetSessionId: dispatch.targetSessionId,
          messageKey: dispatch.messageKey,
          body: dispatch.body,
          dispatchId: dispatch.dispatchId,
          budgetCost: dispatch.budgetCost,
        },
        1,
        now,
      );
      for (const view of input.roleViews) {
        this.db
          .prepare(
            `INSERT INTO work_loop_role_views
               (run_id, role, contract_schema, contract_sha256, view_sha256,
                rule_sha256, rule_json, derived_sha256, derived_json, created_at)
             VALUES (@runId, @role, @contractSchema, @contractSha256, @viewSha256,
                     @ruleSha256, @ruleJson, @derivedSha256, @derivedJson, @createdAt)`,
          )
          .run({
            runId: run.runId,
            role: view.role,
            contractSchema: view.contractSchema,
            contractSha256: view.contractSha256,
            viewSha256: view.viewSha256,
            ruleSha256: view.ruleSha256,
            ruleJson: view.ruleJson,
            derivedSha256: view.derivedSha256,
            derivedJson: view.derivedJson,
            createdAt: now,
          });
      }
      for (const view of input.factViews) {
        this.db
          .prepare(
            `INSERT INTO work_loop_fact_views
               (run_id, role, contract_schema, contract_sha256, view_sha256, created_at)
             VALUES (@runId, @role, @contractSchema, @contractSha256, @viewSha256, @createdAt)`,
          )
          .run({
            runId: run.runId,
            role: view.role,
            contractSchema: view.contractSchema,
            contractSha256: view.contractSha256,
            viewSha256: view.viewSha256,
            createdAt: now,
          });
      }
      this.reserveBudget(run.runId, dispatch.budgetCost, now);
      this.appendEvent(run.runId, "run.started", {
        run_id: run.runId,
        task_ref: run.taskRef,
        project_ref: run.projectRef,
        budget_total: run.budgetTotal,
        deadline_at: run.deadlineAt,
      });
      this.appendEvent(run.runId, "dispatch.prepared", {
        dispatch_id: inserted.dispatchId,
        seq: 1,
        source: dispatch.source,
        target_role: dispatch.targetRole,
        target_session_id: dispatch.targetSessionId,
        budget_cost: dispatch.budgetCost,
      });
    });
    write();
    return this.getDispatch(input.initialDispatch.dispatchId)!;
  }

  /**
   * Take the right to send one dispatch.
   *
   * The claim is written before the host talks to the session. Only the
   * owner of the file may claim, only a dispatch that is still prepared
   * may be claimed, and only a dispatch of this owner epoch may be
   * claimed. A second claim of the same dispatch changes nothing.
   */
  claimDispatch(dispatchId: string): DispatchRecord | null {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const current = this.getDispatch(dispatchId);
      if (!current) return null;
      if (current.status !== "prepared") return null;
      if (current.ownerEpoch !== this.epoch) return null;
      const run = this.getRun(current.runId);
      if (!run || run.state !== "active") return null;
      const result = this.db
        .prepare(
          `UPDATE work_loop_dispatches SET status = 'claimed', updated_at = @now
            WHERE dispatch_id = @dispatchId AND status = 'prepared' AND owner_epoch = @epoch`,
        )
        .run({ now: nowIso(), dispatchId, epoch: this.epoch });
      if (result.changes === 0) return null;
      this.appendEvent(current.runId, "dispatch.claimed", {
        dispatch_id: dispatchId,
        message_key: current.messageKey,
        target_role: current.targetRole,
      });
      return this.getDispatch(dispatchId);
    });
    return write();
  }

  /**
   * End a run and give the team back in one transaction.
   *
   * The team is only released when every dispatch of the run is
   * terminated: a run that still has an open or unknown dispatch keeps
   * its sessions, because those sessions may still be working.
   */
  finishRun(
    runId: string,
    state: "completed" | "failed",
    reason: string,
    detail: Record<string, unknown> = {},
  ): RunRecord {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const run = this.getRun(runId);
      if (!run) throw new WorkLoopError("NOT_FOUND", `the run ${runId} does not exist`, { runId });
      this.assertNoOpenDispatch(run);
      this.completeRun(run, state, reason, detail);
      return this.getRun(runId)!;
    });
    return write();
  }

  createRun(run: RunRecord): void {
    const insert = this.db.prepare(
      `INSERT INTO work_loop_runs
         (run_id, task_ref, task_input, project_ref, core_store_id, core_epoch, policy, state,
          budget_total, budget_reserved, budget_consumed, created_at, updated_at)
       VALUES (@runId, @taskRef, @taskInput, @projectRef, @coreStoreId, @coreEpoch, @policy, @state,
               @budgetTotal, 0, 0, @createdAt, @updatedAt)`,
    );
    try {
      this.assertOwner();
      insert.run({
        runId: run.runId,
        taskRef: run.taskRef,
        taskInput: run.taskInput ?? "",
        projectRef: run.projectRef,
        coreStoreId: run.coreStoreId,
        coreEpoch: run.coreEpoch,
        policy: stableStringify(run.policy),
        state: run.state,
        budgetTotal: run.budgetTotal,
        createdAt: run.createdAt,
        updatedAt: run.updatedAt,
      });
    } catch (error) {
      if (isConstraintError(error)) {
        throw new WorkLoopError(
          "RUN_CONFLICT",
          `the project ${run.projectRef} already has an active work-loop run`,
          { projectRef: run.projectRef, runId: run.runId },
        );
      }
      throw error;
    }
  }

  getRun(runId: string): RunRecord | null {
    if (!this.hasTable("work_loop_runs")) return null;
    const row = this.db.prepare(`SELECT * FROM work_loop_runs WHERE run_id = ?`).get(runId) as
      | Record<string, unknown>
      | undefined;
    return row ? asRun(row) : null;
  }

  /**
   * Whether the file holds a table.
   *
   * A file of an older version does not hold every table. A read of such
   * a file answers with what is there and with nothing for the rest; it
   * never writes the missing table, because a query may not change the
   * file of a run.
   */
  private hasTable(name: string): boolean {
    const row = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name) as Record<string, unknown> | undefined;
    return row !== undefined;
  }

  getActiveRunByProject(projectRef: string): RunRecord | null {
    const row = this.db
      .prepare(`SELECT * FROM work_loop_runs WHERE project_ref = ? AND state IN ('active', 'paused')`)
      .get(projectRef) as Record<string, unknown> | undefined;
    return row ? asRun(row) : null;
  }

  /** Grant and audit are atomic and idempotent; no dispatch is created here. */
  grantBudget(runId: string, value: unknown, nowMs: number): { reused: boolean } {
    const grant = parseBudgetGrant(value, nowMs);
    return this.db.transaction(() => {
      this.assertOwner();
      const run = this.requireRun(runId); this.assertNotFinal(run);
      if (grant.run_id !== runId) throw new WorkLoopError("INVALID_INPUT", "grant belongs to another run");
      const existing = this.db.prepare("SELECT body FROM work_loop_budget_grants WHERE grant_id=?").get(grant.id) as {body:string} | undefined;
      const serialized = JSON.stringify(Object.fromEntries(Object.entries(grant).sort(([a],[b]) => a.localeCompare(b))));
      if (existing) {
        if (existing.body !== serialized) throw new WorkLoopError("INVALID_INPUT", "grant id was already used with another scope");
        return { reused: true };
      }
      // The grant of the owner is the way a run that may not go on any more
      // goes on: a run that waits for a human (`paused`) and a run whose
      // wall clock is spent while it is still `active` are the two states
      // in which the run cannot move by itself. The limits that the grant
      // names must be the limits that the run really has.
      const spent = Date.parse(run.deadlineAt) <= nowMs;
      const grantable = run.state === "paused" || (run.state === "active" && spent);
      if (!grantable || run.budgetTotal !== grant.expected_total || run.deadlineAt !== grant.expected_deadline)
        throw new WorkLoopError("INVALID_INPUT", "grant requires the exact limits of a run that waits for a human");
      const total = run.budgetTotal + grant.additional_dispatches;
      const deadlineMs = Date.parse(run.deadlineAt) + grant.extend_ms;
      if (!Number.isSafeInteger(total) || deadlineMs <= nowMs) throw new WorkLoopError("INVALID_INPUT", "grant leaves no valid budget or time");
      // The volume of the messages of the run is a third ceiling. The grant
      // may give the run more room for its messages, and the room is
      // written into the policy of the run: the ceiling of the protocol
      // stays the default for every run that nobody granted anything to.
      const characters = (run.policy.additionalEnvelopeCharacters ?? 0) + (grant.additional_characters ?? 0);
      const policy = {
        ...run.policy,
        budget: total,
        wallClockMs: run.policy.wallClockMs + grant.extend_ms,
        ...(characters > 0 ? { additionalEnvelopeCharacters: characters } : {}),
      };
      this.db.prepare("UPDATE work_loop_runs SET budget_total=?, deadline_at=?, policy=?, updated_at=? WHERE run_id=?")
        .run(total, new Date(deadlineMs).toISOString(), stableStringify(policy), new Date(nowMs).toISOString(), runId);
      this.db.prepare("INSERT INTO work_loop_budget_grants VALUES(?,?,?,?)").run(grant.id, runId, serialized, new Date(nowMs).toISOString());
      this.appendEvent(runId, "budget.granted", { ...grant, new_total: total, new_deadline: new Date(deadlineMs).toISOString(), new_characters: characters, money_authorized: false });
      return { reused: false };
    })();
  }

  updateRun(
    runId: string,
    patch: {
      readonly state?: RunState;
      readonly budgetReserved?: number;
      readonly budgetConsumed?: number;
    },
  ): void {
    const current = this.getRun(runId);
    if (!current) throw new WorkLoopError("NOT_FOUND", `the run ${runId} does not exist`, { runId });
    this.assertOwner();
    const reserved = patch.budgetReserved ?? current.budgetReserved;
    const consumed = patch.budgetConsumed ?? current.budgetConsumed;
    this.assertBudgetAmounts(current, reserved, consumed);
    this.db
      .prepare(
        `UPDATE work_loop_runs
            SET state = @state, budget_reserved = @reserved, budget_consumed = @consumed,
                updated_at = @updatedAt
          WHERE run_id = @runId`,
      )
      .run({
        runId,
        state: patch.state ?? current.state,
        reserved,
        consumed,
        updatedAt: nowIso(),
      });
  }

  /** Take the ownership of one session for one run. */
  acquireSession(sessionId: string, runId: string, role: WorkLoopRole): void {
    try {
      this.assertOwner();
      this.db
        .prepare(
          `INSERT INTO work_loop_sessions (session_id, run_id, role, acquired_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(sessionId, runId, role, nowIso());
    } catch (error) {
      if (isConstraintError(error)) {
        throw new WorkLoopError("SESSION_BUSY", `the session ${sessionId} already has an owner`, {
          sessionId,
          runId,
        });
      }
      throw error;
    }
  }

  releaseSessions(runId: string): void {
    this.assertOwner();
    this.db.prepare(`DELETE FROM work_loop_sessions WHERE run_id = ?`).run(runId);
  }

  listSessionOwners(runId: string): { sessionId: string; role: WorkLoopRole }[] {
    const rows = this.db
      .prepare(`SELECT session_id, role FROM work_loop_sessions WHERE run_id = ?`)
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      sessionId: String(row["session_id"]),
      role: String(row["role"]) as WorkLoopRole,
    }));
  }

  /**
   * The persisted binding of one role of one team.
   *
   * The binding is written before the session is created and it is the
   * reason a restart does not create a second session: the id of the
   * session is decided by the host and is the same in every attempt.
   */
  getBinding(teamKey: string, role: WorkLoopRole): BindingRecord | null {
    const row = this.db
      .prepare(`SELECT * FROM work_loop_bindings WHERE team_key = ? AND role = ?`)
      .get(teamKey, role) as Record<string, unknown> | undefined;
    return row ? bindingOf(row) : null;
  }

  /** Every persisted binding of one team, in the order of the roles. */
  listBindings(teamKey: string): BindingRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM work_loop_bindings WHERE team_key = ? ORDER BY role`)
      .all(teamKey) as Record<string, unknown>[];
    return rows.map((row) => bindingOf(row));
  }

  /**
   * Write one binding of a team.
   *
   * The write is a compare and set on the state: a binding that is
   * "ready" is never overwritten by a write that comes later. Two owners
   * that initialize the same team at the same time may not turn one
   * binding into two.
   *
   * A **conflict** is the one exception: it is not an intent but a fact
   * about the session of the runtime, and a fact that is not written
   * down is a fact that the host will not see again. A binding that was
   * checked may therefore become a conflict, and it may never fall back
   * to the intent of a create.
   */
  putBinding(record: {
    readonly teamKey: string;
    readonly role: WorkLoopRole;
    readonly sessionId: string;
    readonly state: BindingState;
    readonly directory?: string;
    readonly agent?: string;
    readonly model?: string;
    readonly evidence?: readonly string[];
  }): BindingRecord {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const current = this.getBinding(record.teamKey, record.role);
      if (
        current &&
        current.state === "ready" &&
        record.state !== "ready" &&
        record.state !== "conflict"
      ) {
        // A binding that was checked may not fall back to an intent.
        return current;
      }
      const now = nowIso();
      const createdAt = current?.createdAt ?? now;
      this.db
        .prepare(
          `INSERT INTO work_loop_bindings
             (team_key, role, session_id, state, directory, agent, model, evidence, created_at, updated_at)
           VALUES (@teamKey, @role, @sessionId, @state, @directory, @agent, @model, @evidence, @createdAt, @updatedAt)
           ON CONFLICT(team_key, role) DO UPDATE SET
             session_id = excluded.session_id,
             state = excluded.state,
             directory = excluded.directory,
             agent = excluded.agent,
             model = excluded.model,
             evidence = excluded.evidence,
             updated_at = excluded.updated_at`,
        )
        .run({
          teamKey: record.teamKey,
          role: record.role,
          sessionId: record.sessionId,
          state: record.state,
          directory: record.directory ?? current?.directory ?? "",
          agent: record.agent ?? current?.agent ?? "",
          model: record.model ?? current?.model ?? "",
          evidence: JSON.stringify(record.evidence ?? current?.evidence ?? []),
          createdAt,
          updatedAt: now,
        });
      return this.getBinding(record.teamKey, record.role)!;
    });
    return write();
  }

  nextDispatchSeq(runId: string): number {
    const row = this.db
      .prepare(`SELECT COALESCE(MAX(seq), 0) AS seq FROM work_loop_dispatches WHERE run_id = ?`)
      .get(runId) as Record<string, unknown> | undefined;
    return Number(row?.["seq"] ?? 0) + 1;
  }

  /**
   * Write one dispatch, its budget reservation and its event in one
   * transaction.
   *
   * The message key is on disk before the host sends anything, so a crash
   * between the send and the answer cannot produce a second send.
   */
  prepareDispatch(input: PrepareDispatchInput): DispatchRecord {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const run = this.getRun(input.runId);
      if (!run) throw new WorkLoopError("NOT_FOUND", `the run ${input.runId} does not exist`);
      this.assertBudget(run, input.budgetCost);
      const seq = this.nextDispatchSeq(input.runId);
      const now = nowIso();
      const dispatch = this.insertDispatchRow(input, seq, now);
      this.reserveBudget(input.runId, input.budgetCost, now);
      this.appendEvent(input.runId, "dispatch.prepared", {
        dispatch_id: dispatch.dispatchId,
        seq,
        source: dispatch.source,
        target_role: dispatch.targetRole,
        target_session_id: dispatch.targetSessionId,
        budget_cost: dispatch.budgetCost,
      });
      return dispatch;
    });
    return write();
  }

  /**
   * Accept the intent of a role and apply the next step of the run.
   *
   * The intent, the end of its dispatch, the settlement of the budget and
   * the next step are one transaction: a crash in the middle of them
   * leaves the run exactly as it was, and a restart may apply them again.
   */
  commitIntent(input: {
    readonly runId: string;
    readonly dispatchId: string;
    readonly intentId: string;
    readonly intent: unknown;
    readonly transition: RunTransition;
    readonly guard?: TransitionGuard;
    /**
     * The events that belong to this intent and are written with it.
     *
     * A fact of the run that is written **after** the transaction has closed
     * may be lost by a crash in the narrow window between the two writes.
     * The host therefore hands the events of the intent to the transaction
     * itself: the maker is called inside the transaction, after the next
     * step of the run is on disk, so that the event reads the same ledger
     * that the transaction is writing. A maker that returns `null` writes
     * nothing.
     */
    readonly events?: readonly (() => {
      readonly kind: string;
      readonly detail: Record<string, unknown>;
    } | null)[];
  }): void {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const run = this.requireRun(input.runId);
      this.assertNotFinal(run);
      this.assertDeadline(run, input.guard);
      this.insertIntentRow(input.intentId, input.runId, input.dispatchId, input.intent);
      this.maybeFail("intent");
      const dispatch = this.settleDispatch(
        input.dispatchId,
        { status: "completed", intentRef: input.intentId },
        nowIso(),
      );
      this.appendEvent(input.runId, "intent.accepted", {
        dispatch_id: input.dispatchId,
        intent_id: input.intentId,
        decision: (input.intent as { decision?: unknown } | null)?.decision ?? null,
        target_role: (input.intent as { target_role?: unknown } | null)?.target_role ?? null,
      });
      this.applyTransition(run, dispatch, input.transition);
      for (const make of input.events ?? []) {
        const event = make();
        if (event === null) continue;
        this.appendEvent(input.runId, event.kind, event.detail);
      }
    });
    write();
  }

  /**
   * Accept the report of a role and apply the next step of the run.
   *
   * The report, the end of its dispatch, the settlement of the budget and
   * the next control message are one transaction, like the intent.
   */
  commitReport(input: {
    readonly runId: string;
    readonly dispatchId: string;
    readonly report: ReportRecord;
    readonly transition: RunTransition | null;
    readonly guard?: TransitionGuard;
  }): void {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const run = this.requireRun(input.runId);
      this.assertNotFinal(run);
      this.assertDeadline(run, input.guard);
      const written = this.insertReportRow(input.report);
      this.maybeFail("report");
      const dispatch = this.settleDispatch(
        input.dispatchId,
        { status: "completed", reportRef: written.reportId },
        nowIso(),
      );
      this.appendEvent(input.runId, "report.accepted", {
        dispatch_id: input.dispatchId,
        report_id: written.reportId,
        role: input.report.role,
        outcome: input.report.body["outcome"] ?? null,
      });
      if (input.transition) this.applyTransition(run, dispatch, input.transition);
    });
    write();
  }

  /**
   * Pause a run in one transaction.
   *
   * The pause and the state of the run belong together: a run that is
   * paused is a run whose pause can be read.
   */
  commitPause(pause: PauseRecord, guard?: TransitionGuard, terminalFailureDispatch?: string): void {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const run = this.requireRun(pause.runId);
      this.assertNotFinal(run);
      this.assertDeadline(run, guard);
      if (terminalFailureDispatch) {
        const dispatch = this.getDispatch(terminalFailureDispatch);
        if (!dispatch || dispatch.runId !== run.runId) throw new WorkLoopError("INVALID_INPUT", "failure dispatch mismatch");
        this.settleDispatch(terminalFailureDispatch, { status: "failed" }, nowIso());
      } else if (pause.dispatchId) {
        // The dispatch that the pause answers is over: the run paused
        // instead of taking its answer. It is closed here, so that the
        // session of the role may take the next message when the run goes
        // on. A dispatch whose outcome is unknown is not closed: the host
        // cannot tell what the role did with it.
        const dispatch = this.getDispatch(pause.dispatchId);
        if (
          dispatch &&
          dispatch.runId === run.runId &&
          dispatch.status !== "unknown" &&
          isOpenStatus(dispatch.status)
        ) {
          this.settleDispatch(
            pause.dispatchId,
            { status: "rejected", rejectReason: `paused:${pause.reason}` },
            nowIso(),
          );
        }
      }
      this.insertPauseRow(pause);
      this.maybeFail("pause");
      this.setRunState(pause.runId, "paused", nowIso());
    });
    write();
  }

  /**
   * Continue a paused run in one transaction.
   *
   * The new control message and the state of the run belong together: a
   * run that is active always has the message that may be sent.
   */
  commitResume(input: {
    readonly runId: string;
    readonly dispatch: PrepareDispatchInput;
    readonly detail?: Record<string, unknown>;
    readonly guard?: TransitionGuard;
  }): void {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const run = this.requireRun(input.runId);
      this.assertNotFinal(run);
      this.assertDeadline(run, input.guard);
      this.assertBudget(run, input.dispatch.budgetCost);
      const seq = this.nextDispatchSeq(input.runId);
      const now = nowIso();
      // One session has one open dispatch at a time. A dispatch that a
      // pause left open is over: the run paused instead of taking its
      // answer. It is closed here, so that the session may take the
      // message of the resume. A dispatch whose outcome is unknown is
      // not closed: the host cannot tell what the role did with it.
      for (const open of this.listOpenDispatches(input.runId)) {
        if (open.targetSessionId !== input.dispatch.targetSessionId) continue;
        if (open.status === "unknown") continue;
        this.settleDispatch(
          open.dispatchId,
          { status: "rejected", rejectReason: "resumed" },
          now,
        );
      }
      const dispatch = this.insertDispatchRow(input.dispatch, seq, now);
      this.reserveBudget(input.runId, input.dispatch.budgetCost, now);
      this.appendEvent(input.runId, "dispatch.prepared", {
        dispatch_id: dispatch.dispatchId,
        seq,
        source: dispatch.source,
        target_role: dispatch.targetRole,
        target_session_id: dispatch.targetSessionId,
        budget_cost: dispatch.budgetCost,
      });
      this.setRunState(input.runId, "active", now);
      this.appendEvent(input.runId, "run.continued", input.detail ?? {});
    });
    write();
  }

  /**
   * The decision of a human that releases the session of an unknown
   * dispatch, in one transaction.
   *
   * A dispatch whose outcome the host does not know keeps its session
   * bound to the run: the role may still be working on it, and a message
   * of the host that arrives in the middle of that work is not a message
   * to a free session.
   *
   * A human may decide that the attempt is over. Then:
   *
   * - the dispatch ends without an answer: it is closed as "failed",
   *   because no answer of the role belongs to it;
   * - the session of the role is free again, so that the run may go on
   *   with a new message to that role;
   * - the note of the human is written into the ledger, with the event
   *   `dispatch.released`;
   * - the unknown effect stays in the record of the run: nothing is
   *   claimed about what the role did with the dispatch;
   * - the run waits for a human again: the release does not continue the
   *   run by itself.
   */
  commitRelease(input: {
    readonly runId: string;
    readonly dispatchId: string;
    readonly note: string;
    readonly pause: PauseRecord;
    readonly guard?: TransitionGuard;
  }): void {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const run = this.requireRun(input.runId);
      this.assertNotFinal(run);
      this.assertDeadline(run, input.guard);
      const dispatch = this.getDispatch(input.dispatchId);
      if (!dispatch || dispatch.runId !== input.runId) {
        throw new WorkLoopError(
          "NOT_FOUND",
          `the dispatch ${input.dispatchId} does not exist`,
          { dispatchId: input.dispatchId },
        );
      }
      if (dispatch.status !== "unknown") {
        throw new WorkLoopError(
          "INVALID_INPUT",
          `the dispatch ${dispatch.dispatchId} is ${dispatch.status} and does not need a release`,
          { dispatchId: dispatch.dispatchId, status: dispatch.status },
        );
      }
      this.settleDispatch(input.dispatchId, { status: "failed" }, nowIso());
      this.appendEvent(input.runId, "dispatch.released", {
        dispatch_id: dispatch.dispatchId,
        target_role: dispatch.targetRole,
        target_session_id: dispatch.targetSessionId,
        message_key: dispatch.messageKey,
        note: input.note,
        effect:
          "the attempt ended without an answer; the session of the role may take the next message of the run; the old message key is never sent again",
      });
      this.insertPauseRow(input.pause);
      this.setRunState(input.runId, "paused", nowIso());
    });
    write();
  }

  /**
   * The content identity of the views of the roles of one run.
   *
   * The rows are the binding of the run to the contract and to the view
   * that its roles were given. A file of an older version holds no such
   * table and the answer is an empty list: the run of such a file is
   * blocked by the check of the views.
   */
  getRoleViews(runId: string): RoleViewRecord[] {
    if (!this.hasTable("work_loop_role_views")) return [];
    const rows = this.db
      .prepare(
        `SELECT role, contract_schema, contract_sha256, view_sha256,
                rule_sha256, rule_json, derived_sha256, derived_json
           FROM work_loop_role_views WHERE run_id = ?`,
      )
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      role: String(row["role"]) as WorkLoopRole,
      contractSchema: String(row["contract_schema"]),
      contractSha256: String(row["contract_sha256"]),
      viewSha256: String(row["view_sha256"]),
      ruleSha256: String(row["rule_sha256"] ?? ""),
      ruleJson: String(row["rule_json"] ?? ""),
      derivedSha256: String(row["derived_sha256"] ?? ""),
      derivedJson: String(row["derived_json"] ?? ""),
    }));
  }

  /**
   * The content identity of the facts of the roles of one run.
   *
   * The rows are the binding of the run to the facts that its roles were
   * given. A file of an older version holds no such table and the answer is
   * an empty list: the run of such a file is blocked by the check of the
   * facts.
   */
  getFactViews(runId: string): FactViewRecord[] {
    if (!this.hasTable("work_loop_fact_views")) return [];
    const rows = this.db
      .prepare(
        `SELECT role, contract_schema, contract_sha256, view_sha256
           FROM work_loop_fact_views WHERE run_id = ?`,
      )
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      role: String(row["role"]) as WorkLoopRole,
      contractSchema: String(row["contract_schema"]),
      contractSha256: String(row["contract_sha256"]),
      viewSha256: String(row["view_sha256"]),
    }));
  }

  getDispatch(dispatchId: string): DispatchRecord | null {
    const row = this.db.prepare(`SELECT * FROM work_loop_dispatches WHERE dispatch_id = ?`).get(
      dispatchId,
    ) as Record<string, unknown> | undefined;
    return row ? asDispatch(row) : null;
  }

  getDispatchByMessageKey(messageKey: string): DispatchRecord | null {
    const row = this.db.prepare(`SELECT * FROM work_loop_dispatches WHERE message_key = ?`).get(
      messageKey,
    ) as Record<string, unknown> | undefined;
    return row ? asDispatch(row) : null;
  }

  /** The body of one dispatch; it is on disk before the send. */
  getDispatchBody(dispatchId: string): string | null {
    const row = this.db.prepare(`SELECT body FROM work_loop_dispatches WHERE dispatch_id = ?`).get(
      dispatchId,
    ) as Record<string, unknown> | undefined;
    return row ? String(row["body"]) : null;
  }

  /**
   * The proof that the decision about a dispatch was consumed already.
   *
   * The decision of a human about a dispatch whose outcome the host does
   * not know is consumed once. The ledger writes the event
   * `dispatch.released` when it consumes it, and that event is the proof:
   * a second submission of the same decision is refused, and this is the
   * reading that lets it be refused.
   *
   * A ledger that holds no such event holds no consumed decision.
   */
  consumedDecisionOf(dispatchId: string): { createdAt: string; note: string } | null {
    if (!this.hasTable("work_loop_events")) return null;
    const rows = this.db
      .prepare(
        `SELECT detail, created_at FROM work_loop_events WHERE kind = 'dispatch.released' ORDER BY run_id, seq`,
      )
      .all() as Record<string, unknown>[];
    for (const row of rows) {
      let detail: Record<string, unknown>;
      try {
        detail = JSON.parse(String(row["detail"])) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (detail["dispatch_id"] !== dispatchId) continue;
      return {
        createdAt: String(row["created_at"]),
        note: typeof detail["note"] === "string" ? detail["note"] : "",
      };
    }
    return null;
  }

  listDispatches(runId: string): DispatchRecord[] {
    if (!this.hasTable("work_loop_dispatches")) return [];
    const rows = this.db
      .prepare(`SELECT * FROM work_loop_dispatches WHERE run_id = ? ORDER BY seq`)
      .all(runId) as Record<string, unknown>[];
    return rows.map(asDispatch);
  }

  getLastDispatch(runId: string): DispatchRecord | null {
    const rows = this.db
      .prepare(`SELECT * FROM work_loop_dispatches WHERE run_id = ? ORDER BY seq DESC LIMIT 1`)
      .all(runId) as Record<string, unknown>[];
    return rows.length > 0 ? asDispatch(rows[0]!) : null;
  }

  listOpenDispatches(runId: string): DispatchRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM work_loop_dispatches
          WHERE run_id = ? AND status IN ('prepared', 'claimed', 'sent', 'acknowledged', 'unknown')
          ORDER BY seq`,
      )
      .all(runId) as Record<string, unknown>[];
    return rows.map(asDispatch);
  }

  /**
   * Change the state of one dispatch.
   *
   * A dispatch that leaves the open state spends its reservation: the
   * budget of a rejected or unknown send stays spent, because the host
   * cannot know what the role did with it.
   */
  updateDispatch(
    dispatchId: string,
    patch: {
      readonly status?: DispatchStatus;
      readonly intentRef?: string | null;
      readonly reportRef?: string | null;
      readonly rejectReason?: string | null;
    },
  ): DispatchRecord {
    const current = this.getDispatch(dispatchId);
    if (!current) {
      throw new WorkLoopError("NOT_FOUND", `the dispatch ${dispatchId} does not exist`, { dispatchId });
    }
    const write = this.db.transaction(() => {
      this.assertOwner();
      this.settleDispatch(dispatchId, patch, nowIso());
      return this.getDispatch(dispatchId)!;
    });
    return write();
  }

  insertIntent(intentId: string, runId: string, dispatchId: string, body: unknown): void {
    this.assertOwner();
    this.insertIntentRow(intentId, runId, dispatchId, body);
  }

  listIntents(runId: string): { intentId: string; dispatchId: string; body: Record<string, unknown> }[] {
    // The order of the intents is the order of the decisions, not the order
    // of their random identifiers.
    const rows = this.db
      .prepare(
        `SELECT i.intent_id, i.dispatch_id, i.body
           FROM work_loop_intents i
           JOIN work_loop_dispatches d ON d.dispatch_id = i.dispatch_id
          WHERE i.run_id = ?
          ORDER BY d.seq`,
      )
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      intentId: String(row["intent_id"]),
      dispatchId: String(row["dispatch_id"]),
      body: JSON.parse(String(row["body"])) as Record<string, unknown>,
    }));
  }

  /**
   * Write one report.
   *
   * A dispatch carries at most one report: a report that is written twice
   * is the same report, not a second one.
   */
  insertReport(report: ReportRecord): ReportRecord {
    this.assertOwner();
    return this.insertReportRow(report);
  }

  /** The report of one dispatch, if it has one. */
  getReportByDispatch(dispatchId: string): ReportRecord | null {
    const row = this.db.prepare(`SELECT * FROM work_loop_reports WHERE dispatch_id = ?`).get(
      dispatchId,
    ) as Record<string, unknown> | undefined;
    return row ? asReport(row) : null;
  }

  getReport(reportId: string): ReportRecord | null {
    const row = this.db.prepare(`SELECT * FROM work_loop_reports WHERE report_id = ?`).get(reportId) as
      | Record<string, unknown>
      | undefined;
    return row ? asReport(row) : null;
  }

  listReports(runId: string): ReportRecord[] {
    if (!this.hasTable("work_loop_reports")) return [];
    // The order of the reports is the order of the dispatches they answer.
    const rows = this.db
      .prepare(
        `SELECT r.* FROM work_loop_reports r
           JOIN work_loop_dispatches d ON d.dispatch_id = r.dispatch_id
          WHERE r.run_id = ?
          ORDER BY d.seq`,
      )
      .all(runId) as Record<string, unknown>[];
    return rows.map(asReport);
  }

  insertPause(pause: PauseRecord): void {
    this.assertOwner();
    this.insertPauseRow(pause);
  }

  listPauses(runId: string): PauseRecord[] {
    if (!this.hasTable("work_loop_pauses")) return [];
    const rows = this.db
      .prepare(`SELECT * FROM work_loop_pauses WHERE run_id = ? ORDER BY created_at, pause_id`)
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      pauseId: String(row["pause_id"]),
      runId: String(row["run_id"]),
      dispatchId: row["dispatch_id"] === null ? null : String(row["dispatch_id"]),
      reason: String(row["reason"]),
      knownState: String(row["known_state"]),
      unknownEffects: JSON.parse(String(row["unknown_effects"])) as string[],
      nextSteps: JSON.parse(String(row["next_steps"])) as string[],
      evidence: JSON.parse(String(row["evidence"])) as string[],
      inputRefs: JSON.parse(String(row["input_refs"])) as {
        kind: string;
        ref: string;
        version: string | null;
      }[],
      createdAt: String(row["created_at"]),
    }));
  }

  /**
   * Write one checkpoint of a run and the event that says so.
   *
   * The row and the event belong together: a checkpoint that is on the disk
   * and that nobody heard of is a checkpoint that a reader of the events
   * does not know about.
   *
   * A checkpoint is written **once**: the id of a checkpoint is decided by
   * the facts of the checkpoint, so a host that settles the same dispatch
   * twice writes one row and one event and not two of them. The write
   * costs no dispatch, no budget and no call of the Orchestrator: it is a
   * row and a line of a ledger, nothing else.
   */
  commitCheckpoint(checkpoint: {
    readonly checkpointId: string;
    readonly runId: string;
    readonly dispatchId: string | null;
    readonly role: string;
    readonly trigger: string;
    readonly digest: string;
    readonly createdAt: string;
    readonly body: unknown;
  }): boolean {
    const write = this.db.transaction(() => {
      this.assertOwner();
      const existing = this.getCheckpoint(checkpoint.checkpointId);
      if (existing) return false;
      this.db
        .prepare(
          `INSERT INTO work_loop_checkpoints
             (checkpoint_id, run_id, dispatch_id, role, "trigger", digest, created_at, body)
           VALUES (@checkpointId, @runId, @dispatchId, @role, @trigger, @digest, @createdAt, @body)`,
        )
        .run({
          checkpointId: checkpoint.checkpointId,
          runId: checkpoint.runId,
          dispatchId: checkpoint.dispatchId,
          role: checkpoint.role,
          trigger: checkpoint.trigger,
          digest: checkpoint.digest,
          createdAt: checkpoint.createdAt,
          body: stableStringify(checkpoint.body),
        });
      this.appendEvent(checkpoint.runId, "checkpoint.written", {
        checkpoint_id: checkpoint.checkpointId,
        run_id: checkpoint.runId,
        dispatch_id: checkpoint.dispatchId,
        role: checkpoint.role,
        trigger: checkpoint.trigger,
        digest: checkpoint.digest,
      });
      return true;
    });
    return write();
  }

  /** The checkpoint of one id, when the ledger holds it. */
  getCheckpoint(checkpointId: string): CheckpointRecord | null {
    if (!this.hasTable("work_loop_checkpoints")) return null;
    const row = this.db
      .prepare(`SELECT * FROM work_loop_checkpoints WHERE checkpoint_id = ?`)
      .get(checkpointId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      checkpoint_id: String(row["checkpoint_id"]),
      run_id: String(row["run_id"]),
      dispatch_id: row["dispatch_id"] === null ? null : String(row["dispatch_id"]),
      role: String(row["role"]),
      trigger: String(row["trigger"]),
      digest: String(row["digest"]),
      created_at: String(row["created_at"]),
      body: JSON.parse(String(row["body"])) as Record<string, unknown>,
    };
  }

  /** The checkpoints of one run, in the order they were written. */
  listCheckpoints(runId: string): CheckpointRecord[] {
    if (!this.hasTable("work_loop_checkpoints")) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM work_loop_checkpoints WHERE run_id = ? ORDER BY created_at, checkpoint_id`,
      )
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      checkpoint_id: String(row["checkpoint_id"]),
      run_id: String(row["run_id"]),
      dispatch_id: row["dispatch_id"] === null ? null : String(row["dispatch_id"]),
      role: String(row["role"]),
      trigger: String(row["trigger"]),
      digest: String(row["digest"]),
      created_at: String(row["created_at"]),
      body: JSON.parse(String(row["body"])) as Record<string, unknown>,
    }));
  }

  appendEvent(runId: string, kind: string, detail: Record<string, unknown>): void {
    const row = this.db
      .prepare(`SELECT COALESCE(MAX(seq), 0) AS seq FROM work_loop_events WHERE run_id = ?`)
      .get(runId) as Record<string, unknown> | undefined;
    const seq = Number(row?.["seq"] ?? 0) + 1;
    this.db
      .prepare(
        `INSERT INTO work_loop_events (run_id, seq, kind, detail, created_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(runId, seq, kind, stableStringify(detail), nowIso());
  }

  listEvents(runId: string): EventRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM work_loop_events WHERE run_id = ? ORDER BY seq`)
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      seq: Number(row["seq"]),
      kind: String(row["kind"]),
      detail: JSON.parse(String(row["detail"])) as Record<string, unknown>,
      createdAt: String(row["created_at"]),
    }));
  }

  // --- the parts of the local steps -------------------------------------

  private requireRun(runId: string): RunRecord {
    const run = this.getRun(runId);
    if (!run) throw new WorkLoopError("NOT_FOUND", `the run ${runId} does not exist`, { runId });
    return run;
  }

  /** The budget of the run has to pay for one more dispatch. */
  private assertBudget(run: RunRecord, cost: number): void {
    const used = run.budgetReserved + run.budgetConsumed;
    if (used + cost > run.budgetTotal) {
      throw new WorkLoopError(
        "BUDGET_EXCEEDED",
        `the run ${run.runId} spent ${used} of its ${run.budgetTotal} dispatches`,
        { runId: run.runId, used, total: run.budgetTotal, cost },
      );
    }
  }

  /** The money of a run may never be more than its budget. */
  private assertBudgetAmounts(run: RunRecord, reserved: number, consumed: number): void {
    if (reserved < 0 || consumed < 0) {
      throw new WorkLoopError(
        "BUDGET_EXCEEDED",
        `the run ${run.runId} has a negative budget`,
        { runId: run.runId, reserved, consumed },
      );
    }
    if (reserved + consumed > run.budgetTotal) {
      throw new WorkLoopError(
        "BUDGET_EXCEEDED",
        `the run ${run.runId} spent ${reserved + consumed} of its ${run.budgetTotal} dispatches`,
        { runId: run.runId, used: reserved + consumed, total: run.budgetTotal },
      );
    }
  }

  /** A local step may not be applied after the deadline of the run. */
  private assertDeadline(run: RunRecord, guard?: TransitionGuard): void {
    if (!guard || guard.deadlineAt === undefined || guard.nowMs === undefined) return;
    if (guard.nowMs >= guard.deadlineAt) {
      throw new WorkLoopError(
        "DEADLINE_EXCEEDED",
        `the run ${run.runId} ran out of its wall clock at ${run.deadlineAt}`,
        { runId: run.runId, deadlineAt: run.deadlineAt, nowMs: guard.nowMs },
      );
    }
  }

  /**
   * A run that is over may not be written any more.
   *
   * A run that is `completed` or `failed` is over: a check that comes
   * later, a mismatch of the asset or a request of a human may not turn
   * it back into a paused or an active run. The state of such a run is
   * final, and the refusal happens before any row is written.
   */
  private assertNotFinal(run: RunRecord): void {
    if (run.state === "completed" || run.state === "failed") {
      throw new WorkLoopError(
        "INVALID_INPUT",
        `the run ${run.runId} is ${run.state} and may not be continued`,
        { runId: run.runId, state: run.state },
      );
    }
  }

  /** A run may only end when no dispatch of it is open. */
  private assertNoOpenDispatch(run: RunRecord): void {
    const open = this.listOpenDispatches(run.runId);
    if (open.length > 0) {
      throw new WorkLoopError(
        "INVALID_INPUT",
        `the run ${run.runId} still has ${open.length} open dispatches`,
        { runId: run.runId, dispatchIds: open.map((entry) => entry.dispatchId) },
      );
    }
  }

  /** The fault of the tests: the transition fails in the middle. */
  private maybeFail(stage: string): void {
    if (!this.failNextTransition) return;
    this.failNextTransition = false;
    throw new WorkLoopError(
      "LOCAL_WRITE_FAILED",
      `the host was told to fail its own write while it accepted a ${stage}`,
      { stage },
    );
  }

  private insertDispatchRow(input: PrepareDispatchInput, seq: number, now: string): DispatchRecord {
    const dispatchId = input.dispatchId ?? newId("dsp");
    try {
      this.db
        .prepare(
          `INSERT INTO work_loop_dispatches
             (dispatch_id, run_id, seq, source, target_role, target_session_id,
              message_key, body, owner_epoch, status, intent_ref, report_ref, budget_cost, created_at, updated_at)
           VALUES (@dispatchId, @runId, @seq, @source, @targetRole, @targetSessionId,
                   @messageKey, @body, @ownerEpoch, 'prepared', NULL, NULL, @budgetCost, @now, @now)`,
        )
        .run({
          dispatchId,
          runId: input.runId,
          seq,
          source: input.source,
          targetRole: input.targetRole,
          targetSessionId: input.targetSessionId,
          messageKey: input.messageKey,
          body: input.body,
          ownerEpoch: this.epoch,
          budgetCost: input.budgetCost,
          now,
        });
    } catch (error) {
      if (isConstraintError(error)) {
        throw new WorkLoopError(
          "SESSION_BUSY",
          `the session ${input.targetSessionId} already has an open dispatch`,
          { sessionId: input.targetSessionId, runId: input.runId },
        );
      }
      throw error;
    }
    return this.getDispatch(dispatchId)!;
  }

  private reserveBudget(runId: string, cost: number, now: string): void {
    this.db
      .prepare(
        `UPDATE work_loop_runs SET budget_reserved = budget_reserved + ?, updated_at = ? WHERE run_id = ?`,
      )
      .run(cost, now, runId);
  }

  /**
   * Change the state of one dispatch and settle its budget.
   *
   * A dispatch that leaves the open state spends its reservation: the
   * money of a refused or unknown send stays spent, because the host
   * cannot know what the role did with it.
   */
  private settleDispatch(
    dispatchId: string,
    patch: {
      readonly status?: DispatchStatus;
      readonly intentRef?: string | null;
      readonly reportRef?: string | null;
      readonly rejectReason?: string | null;
    },
    now: string,
  ): DispatchRecord {
    const current = this.getDispatch(dispatchId);
    if (!current) {
      throw new WorkLoopError("NOT_FOUND", `the dispatch ${dispatchId} does not exist`, { dispatchId });
    }
    const status = patch.status ?? current.status;
    const wasOpen = isOpenStatus(current.status);
    const isOpen = isOpenStatus(status);
    this.db
      .prepare(
        `UPDATE work_loop_dispatches
            SET status = @status, intent_ref = @intentRef, report_ref = @reportRef,
                reject_reason = @rejectReason, updated_at = @now
          WHERE dispatch_id = @dispatchId`,
      )
      .run({
        dispatchId,
        status,
        intentRef: patch.intentRef === undefined ? current.intentRef : patch.intentRef,
        reportRef: patch.reportRef === undefined ? current.reportRef : patch.reportRef,
        rejectReason:
          patch.rejectReason === undefined ? current.rejectReason : patch.rejectReason,
        now,
      });
    if (wasOpen && !isOpen) {
      this.db
        .prepare(
          `UPDATE work_loop_runs
              SET budget_reserved = budget_reserved - ?, budget_consumed = budget_consumed + ?,
                  updated_at = ?
            WHERE run_id = ?`,
        )
        .run(current.budgetCost, current.budgetCost, now, current.runId);
    }
    this.appendEvent(current.runId, "dispatch.updated", {
      dispatch_id: dispatchId,
      status,
      previous_status: current.status,
    });
    return this.getDispatch(dispatchId)!;
  }

  private insertIntentRow(intentId: string, runId: string, dispatchId: string, body: unknown): void {
    this.db
      .prepare(
        `INSERT INTO work_loop_intents (intent_id, run_id, dispatch_id, body, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(intentId, runId, dispatchId, stableStringify(body), nowIso());
  }

  private insertReportRow(report: ReportRecord): ReportRecord {
    const existing = this.getReportByDispatch(report.dispatchId);
    if (existing) return existing;
    try {
      this.db
        .prepare(
          `INSERT INTO work_loop_reports (report_id, run_id, dispatch_id, role, session_id, body, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          report.reportId,
          report.runId,
          report.dispatchId,
          report.role,
          report.sessionId,
          stableStringify(report.body),
          report.createdAt,
        );
    } catch (error) {
      if (isConstraintError(error)) {
        const again = this.getReportByDispatch(report.dispatchId);
        if (again) return again;
      }
      throw error;
    }
    return report;
  }

  private insertPauseRow(pause: PauseRecord): void {
    this.db
      .prepare(
        `INSERT INTO work_loop_pauses
           (pause_id, run_id, dispatch_id, reason, known_state, unknown_effects, next_steps, evidence, input_refs, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        pause.pauseId,
        pause.runId,
        pause.dispatchId,
        pause.reason,
        pause.knownState,
        stableStringify(pause.unknownEffects),
        stableStringify(pause.nextSteps),
        stableStringify(pause.evidence),
        stableStringify(pause.inputRefs),
        pause.createdAt,
      );
    this.appendEvent(pause.runId, "run.paused", {
      pause_id: pause.pauseId,
      reason: pause.reason,
      dispatch_id: pause.dispatchId,
    });
  }

  private setRunState(runId: string, state: RunState, now: string): void {
    this.db.prepare(`UPDATE work_loop_runs SET state = ?, updated_at = ? WHERE run_id = ?`).run(
      state,
      now,
      runId,
    );
  }

  private completeRun(
    run: RunRecord,
    state: "completed" | "failed",
    reason: string,
    detail: Record<string, unknown>,
  ): void {
    const now = nowIso();
    this.setRunState(run.runId, state, now);
    this.db.prepare(`DELETE FROM work_loop_sessions WHERE run_id = ?`).run(run.runId);
    this.appendEvent(run.runId, `run.${state}`, { reason, ...detail });
  }

  /** Apply the next step of a run inside the transaction of the step. */
  private applyTransition(run: RunRecord, dispatch: DispatchRecord, transition: RunTransition): void {
    const now = nowIso();
    if (transition.kind === "dispatch") {
      this.assertBudget(run, transition.dispatch.budgetCost);
      const seq = this.nextDispatchSeq(run.runId);
      const next = this.insertDispatchRow(transition.dispatch, seq, now);
      this.reserveBudget(run.runId, transition.dispatch.budgetCost, now);
      this.appendEvent(run.runId, "dispatch.prepared", {
        dispatch_id: next.dispatchId,
        seq,
        source: next.source,
        target_role: next.targetRole,
        target_session_id: next.targetSessionId,
        budget_cost: next.budgetCost,
      });
      return;
    }
    if (transition.kind === "pause") {
      this.insertPauseRow(transition.pause);
      this.setRunState(run.runId, "paused", now);
      return;
    }
    this.assertNoOpenDispatch(run);
    this.completeRun(run, "completed", transition.reason, transition.detail ?? {});
  }
}

function bindingOf(row: Record<string, unknown>): BindingRecord {
  let evidence: string[] = [];
  try {
    const parsed = JSON.parse(String(row["evidence"] ?? "[]")) as unknown;
    if (Array.isArray(parsed)) evidence = parsed.map((entry) => String(entry));
  } catch {
    evidence = [];
  }
  return {
    teamKey: String(row["team_key"]),
    role: String(row["role"]) as WorkLoopRole,
    sessionId: String(row["session_id"]),
    state: String(row["state"]) as BindingState,
    directory: String(row["directory"] ?? ""),
    agent: String(row["agent"] ?? ""),
    model: String(row["model"] ?? ""),
    evidence,
    createdAt: String(row["created_at"]),
    updatedAt: String(row["updated_at"]),
  };
}

function asReport(row: Record<string, unknown>): ReportRecord {
  return {
    reportId: String(row["report_id"]),
    runId: String(row["run_id"]),
    dispatchId: String(row["dispatch_id"]),
    role: String(row["role"]) as WorkLoopRole,
    sessionId: String(row["session_id"]),
    body: JSON.parse(String(row["body"])) as Record<string, unknown>,
    createdAt: String(row["created_at"]),
  };
}

function isOpenStatus(status: DispatchStatus): boolean {
  return (
    status === "prepared" ||
    status === "claimed" ||
    status === "sent" ||
    status === "acknowledged" ||
    status === "unknown"
  );
}

function isConstraintError(error: unknown): boolean {
  const message = String((error as Error | undefined)?.message ?? error);
  return message.includes("UNIQUE constraint failed") || message.includes("PRIMARY KEY");
}
