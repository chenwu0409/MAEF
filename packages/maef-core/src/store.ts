import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { LATEST_SCHEMA_VERSION, MIGRATIONS } from "./migrations.js";
import {
  MaefError,
  type InitializationOperation,
  type InstanceBinding,
  type Mode,
  type NativeSessionRef,
  type OperationStatus,
  type Project,
  type Role,
  type RoleStep,
  type StepStatus,
  type StoreIdentity,
} from "./types.js";
import { newId, nowIso, sha256, stableStringify } from "./util.js";

/**
 * Persistent Core store.
 *
 * Single writer by design. Every mutation runs in a short transaction; native
 * calls happen outside transactions (see `core.ts`).
 */
export class CoreStore {
  private readonly db: Database.Database;

  constructor(readonly file: string) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.db = new Database(file);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("busy_timeout = 5000");
    this.db.pragma("foreign_keys = ON");
    this.migrate();
  }

  close(): void {
    try {
      this.db.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      // A checkpoint failure must not hide the real close path.
    }
    this.db.close();
  }

  transaction<T>(work: () => T): T {
    return this.db.transaction(work)();
  }

  private migrate(): void {
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         version INTEGER PRIMARY KEY,
         name TEXT NOT NULL,
         applied_at TEXT NOT NULL
       );`,
    );
    const applied = new Set(
      (this.db.prepare("SELECT version FROM schema_migrations").all() as { version: number }[]).map(
        (row) => row.version,
      ),
    );
    const current = this.db
      .prepare("SELECT MAX(version) AS v FROM schema_migrations")
      .get() as { v: number | null };
    const currentVersion = current.v ?? 0;
    if (currentVersion > LATEST_SCHEMA_VERSION) {
      throw new MaefError(
        "VERSION_MISMATCH",
        `store schema version ${currentVersion} is newer than supported ${LATEST_SCHEMA_VERSION}`,
      );
    }
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      const run = this.db.transaction(() => {
        this.db.exec(migration.sql);
        this.db
          .prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
          .run(migration.version, migration.name, nowIso());
      });
      run();
    }
  }

  schemaVersion(): number {
    const row = this.db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as {
      v: number | null;
    };
    return row.v ?? 0;
  }

  // ---------------------------------------------------------------- identity

  storeIdentity(): StoreIdentity {
    const row = this.db.prepare("SELECT store_id, created_at FROM store_identity WHERE id = 1").get() as
      | { store_id: string; created_at: string }
      | undefined;
    if (row) return { storeId: row.store_id, createdAt: row.created_at };
    const createdAt = nowIso();
    const storeId = newId("store");
    this.db
      .prepare("INSERT INTO store_identity (id, store_id, created_at) VALUES (1, ?, ?)")
      .run(storeId, createdAt);
    return { storeId, createdAt };
  }

  /** Record a Core process start; each start is a new execution epoch. */
  startEpoch(epoch: string, pid: number): void {
    this.db
      .prepare("INSERT OR REPLACE INTO core_epochs (epoch, started_at, pid) VALUES (?, ?, ?)")
      .run(epoch, nowIso(), pid);
  }

  // ---------------------------------------------------------------- projects

  findProjectByRoot(root: string): Project | null {
    const row = this.db.prepare("SELECT * FROM projects WHERE root = ?").get(root) as
      | { project_id: string; root: string; name: string; created_at: string }
      | undefined;
    return row ? toProject(row) : null;
  }

  getProject(projectId: string): Project | null {
    const row = this.db.prepare("SELECT * FROM projects WHERE project_id = ?").get(projectId) as
      | { project_id: string; root: string; name: string; created_at: string }
      | undefined;
    return row ? toProject(row) : null;
  }

  listProjects(): Project[] {
    const rows = this.db
      .prepare("SELECT * FROM projects ORDER BY created_at ASC")
      .all() as { project_id: string; root: string; name: string; created_at: string }[];
    return rows.map(toProject);
  }

  registerProject(input: { root: string; name: string }): Project {
    const existing = this.findProjectByRoot(input.root);
    if (existing) return existing;
    const project: Project = {
      projectId: newId("prj"),
      root: input.root,
      name: input.name,
      createdAt: nowIso(),
    };
    this.db
      .prepare("INSERT INTO projects (project_id, root, name, created_at) VALUES (?, ?, ?, ?)")
      .run(project.projectId, project.root, project.name, project.createdAt);
    this.audit({ projectId: project.projectId, event: "project.registered", detail: { root: project.root } });
    return project;
  }

  // --------------------------------------------------------------- requests

  findRequest(projectId: string, clientRequestId: string):
    | { requestDigest: string; operationId: string }
    | null {
    const row = this.db
      .prepare(
        "SELECT request_digest, operation_id FROM requests WHERE project_id = ? AND client_request_id = ?",
      )
      .get(projectId, clientRequestId) as
      | { request_digest: string; operation_id: string }
      | undefined;
    return row ? { requestDigest: row.request_digest, operationId: row.operation_id } : null;
  }

  recordRequest(input: {
    projectId: string;
    clientRequestId: string;
    requestDigest: string;
    operationId: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO requests (project_id, client_request_id, request_digest, operation_id, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        input.projectId,
        input.clientRequestId,
        input.requestDigest,
        input.operationId,
        nowIso(),
      );
  }

  // -------------------------------------------------------------- operations

  getOperation(operationId: string): InitializationOperation | null {
    const row = this.db.prepare("SELECT * FROM operations WHERE operation_id = ?").get(operationId) as
      | {
          operation_id: string;
          project_id: string;
          mode: string;
          client_request_id: string;
          request_digest: string;
          status: string;
          execution_epoch: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    const steps = this.db
      .prepare("SELECT * FROM steps WHERE operation_id = ? ORDER BY rowid ASC")
      .all(operationId) as {
      role: string;
      status: string;
      session_id: string | null;
      native_session_id: string | null;
      error: string | null;
      updated_at: string;
    }[];
    return {
      operationId: row.operation_id,
      projectId: row.project_id,
      mode: row.mode as Mode,
      clientRequestId: row.client_request_id,
      requestDigest: row.request_digest,
      status: row.status as OperationStatus,
      steps: steps.map(toStep),
      executionEpoch: row.execution_epoch,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /** The unique active instance of a project, if any. */
  getActiveInstance(projectId: string): InstanceBinding | null {
    const row = this.db.prepare("SELECT * FROM instances WHERE project_id = ?").get(projectId) as
      | {
          project_id: string;
          mode: string;
          operation_id: string;
          status: string;
          binding_digest: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    const bindingRows = this.db
      .prepare("SELECT * FROM role_bindings WHERE operation_id = ? ORDER BY role ASC")
      .all(row.operation_id) as {
      role: string;
      session_id: string;
      agent: string;
      directory: string;
      parent_id: string | null;
      native_project_id: string | null;
      native_created_at: string | null;
      binding_status: string;
    }[];
    const bindings: Record<string, NativeSessionRef> = {};
    for (const binding of bindingRows) {
      bindings[binding.role] = {
        sessionId: binding.session_id,
        agent: binding.agent,
        directory: binding.directory,
        parentId: binding.parent_id,
        nativeProjectId: binding.native_project_id,
        nativeCreatedAt: binding.native_created_at,
        bindingStatus: binding.binding_status === "verified" ? "verified" : "unverified",
      };
    }
    return {
      projectId: row.project_id,
      mode: row.mode as Mode,
      operationId: row.operation_id,
      status: row.status as OperationStatus,
      bindings,
      bindingDigest: row.binding_digest,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /**
   * Atomically claim the unique active slot for a project.
   * Returns false when another operation already owns the slot.
   */
  claimActiveSlot(input: {
    projectId: string;
    mode: Mode;
    operationId: string;
    status: OperationStatus;
  }): boolean {
    const run = this.db.transaction(() => {
      const current = this.db
        .prepare("SELECT operation_id FROM instances WHERE project_id = ?")
        .get(input.projectId) as { operation_id: string } | undefined;
      if (current) return false;
      const timestamp = nowIso();
      this.db
        .prepare(
          `INSERT INTO instances (project_id, mode, operation_id, status, binding_digest, created_at, updated_at)
           VALUES (?, ?, ?, ?, '', ?, ?)`,
        )
        .run(
          input.projectId,
          input.mode,
          input.operationId,
          input.status,
          timestamp,
          timestamp,
        );
      return true;
    });
    return run();
  }

  updateInstanceStatus(projectId: string, status: OperationStatus): void {
    this.db
      .prepare("UPDATE instances SET status = ?, updated_at = ? WHERE project_id = ?")
      .run(status, nowIso(), projectId);
  }

  updateInstanceBinding(projectId: string, bindingDigest: string): void {
    this.db
      .prepare("UPDATE instances SET binding_digest = ?, updated_at = ? WHERE project_id = ?")
      .run(bindingDigest, nowIso(), projectId);
  }

  /**
   * Create the operation row, the intent step rows and the request row atomically.
   *
   * Each step carries the native session id that was generated for it. The id
   * is persisted together with the intent, before any native call, and is
   * never regenerated afterwards.
   */
  createOperationWithIntents(input: {
    operationId: string;
    projectId: string;
    mode: Mode;
    clientRequestId: string;
    requestDigest: string;
    executionEpoch: string;
    roles: Role[];
    nativeSessionIds: Record<string, string>;
  }): void {
    const run = this.db.transaction(() => {
      const timestamp = nowIso();
      this.db
        .prepare(
          `INSERT INTO operations
             (operation_id, project_id, mode, client_request_id, request_digest, status, execution_epoch, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?)`,
        )
        .run(
          input.operationId,
          input.projectId,
          input.mode,
          input.clientRequestId,
          input.requestDigest,
          input.executionEpoch,
          timestamp,
          timestamp,
        );
      for (const role of input.roles) {
        const nativeSessionId = input.nativeSessionIds[role];
        if (!nativeSessionId) {
          throw new MaefError("INTERNAL", `no native session id was generated for role ${role}`);
        }
        this.db
          .prepare(
            `INSERT INTO steps (operation_id, role, status, session_id, native_session_id, error, updated_at)
             VALUES (?, ?, 'not_started', NULL, ?, NULL, ?)`,
          )
          .run(input.operationId, role, nativeSessionId, timestamp);
      }
      this.db
        .prepare(
          `INSERT INTO requests (project_id, client_request_id, request_digest, operation_id, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          input.projectId,
          input.clientRequestId,
          input.requestDigest,
          input.operationId,
          timestamp,
        );
    });
    run();
  }

  /**
   * Atomically persist a completed native session: the binding row, the step
   * completion and the request-row update happen in one transaction.
   */
  commitSessionBinding(input: {
    operationId: string;
    role: Role;
    session: NativeSessionRef;
    executionEpoch: string;
  }): void {
    const run = this.db.transaction(() => {
      const operation = this.db
        .prepare("SELECT execution_epoch FROM operations WHERE operation_id = ?")
        .get(input.operationId) as { execution_epoch: string } | undefined;
      if (!operation) {
        throw new MaefError("NOT_FOUND", `operation ${input.operationId} not found`);
      }
      if (operation.execution_epoch !== input.executionEpoch) {
        throw new MaefError(
          "CONFLICT",
          "operation was taken over by another execution epoch; refusing late write",
          { expected: operation.execution_epoch, actual: input.executionEpoch },
        );
      }
      this.db
        .prepare(
          `INSERT INTO role_bindings
             (operation_id, role, session_id, agent, directory, parent_id, native_project_id, native_created_at, binding_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(operation_id, role) DO UPDATE SET
             session_id = excluded.session_id,
             agent = excluded.agent,
             directory = excluded.directory,
             parent_id = excluded.parent_id,
             native_project_id = excluded.native_project_id,
             native_created_at = excluded.native_created_at,
             binding_status = excluded.binding_status`,
        )
        .run(
          input.operationId,
          input.role,
          input.session.sessionId,
          input.session.agent,
          input.session.directory,
          input.session.parentId ?? null,
          input.session.nativeProjectId ?? null,
          input.session.nativeCreatedAt ?? null,
          input.session.bindingStatus,
        );
      this.db
        .prepare(
          `UPDATE steps SET status = 'completed', session_id = ?, error = NULL, updated_at = ?
           WHERE operation_id = ? AND role = ?`,
        )
        .run(input.session.sessionId, nowIso(), input.operationId, input.role);
    });
    run();
  }

  setStepStatus(input: {
    operationId: string;
    role: Role;
    status: StepStatus;
    error?: string | null;
    executionEpoch: string;
  }): void {
    const run = this.db.transaction(() => {
      const operation = this.db
        .prepare("SELECT execution_epoch FROM operations WHERE operation_id = ?")
        .get(input.operationId) as { execution_epoch: string } | undefined;
      if (!operation) {
        throw new MaefError("NOT_FOUND", `operation ${input.operationId} not found`);
      }
      if (operation.execution_epoch !== input.executionEpoch) {
        throw new MaefError(
          "CONFLICT",
          "operation was taken over by another execution epoch; refusing late write",
          { expected: operation.execution_epoch, actual: input.executionEpoch },
        );
      }
      this.db
        .prepare(
          `UPDATE steps SET status = ?, error = ?, updated_at = ?
           WHERE operation_id = ? AND role = ?`,
        )
        .run(input.status, input.error ?? null, nowIso(), input.operationId, input.role);
    });
    run();
  }

  /**
   * Mark a step as completed without touching the binding.
   *
   * Used when the binding of the same role already holds the native session
   * id: the local commit happened, only the step status was still open.
   */
  markStepCompleted(input: {
    operationId: string;
    role: Role;
    sessionId: string;
    executionEpoch: string;
  }): void {
    const run = this.db.transaction(() => {
      const operation = this.db
        .prepare("SELECT execution_epoch FROM operations WHERE operation_id = ?")
        .get(input.operationId) as { execution_epoch: string } | undefined;
      if (!operation) {
        throw new MaefError("NOT_FOUND", `operation ${input.operationId} not found`);
      }
      if (operation.execution_epoch !== input.executionEpoch) {
        throw new MaefError(
          "CONFLICT",
          "operation was taken over by another execution epoch; refusing late write",
          { expected: operation.execution_epoch, actual: input.executionEpoch },
        );
      }
      this.db
        .prepare(
          `UPDATE steps SET status = 'completed', session_id = ?, error = NULL, updated_at = ?
           WHERE operation_id = ? AND role = ?`,
        )
        .run(input.sessionId, nowIso(), input.operationId, input.role);
    });
    run();
  }

  /** Transfer ownership of an operation to a new execution epoch (resume path). */
  takeOverEpoch(operationId: string, newEpoch: string, expectedEpoch: string): void {
    const result = this.db
      .prepare("UPDATE operations SET execution_epoch = ?, updated_at = ? WHERE operation_id = ? AND execution_epoch = ?")
      .run(newEpoch, nowIso(), operationId, expectedEpoch);
    if (result.changes !== 1) throw new MaefError("CONFLICT", "operation ownership changed");
  }

  setOperationStatus(input: {
    operationId: string;
    status: OperationStatus;
    executionEpoch: string;
  }): void {
    const run = this.db.transaction(() => {
      const operation = this.db
        .prepare("SELECT execution_epoch FROM operations WHERE operation_id = ?")
        .get(input.operationId) as { execution_epoch: string } | undefined;
      if (!operation) {
        throw new MaefError("NOT_FOUND", `operation ${input.operationId} not found`);
      }
      if (operation.execution_epoch !== input.executionEpoch) {
        throw new MaefError(
          "CONFLICT",
          "operation was taken over by another execution epoch; refusing late write",
          { expected: operation.execution_epoch, actual: input.executionEpoch },
        );
      }
      this.db
        .prepare("UPDATE operations SET status = ?, updated_at = ? WHERE operation_id = ?")
        .run(input.status, nowIso(), input.operationId);
    });
    run();
  }

  /** Recompute the binding digest for an operation from persisted role bindings. */
  computeBindingDigest(operationId: string): string {
    const rows = this.db
      .prepare(
        `SELECT role, session_id, agent, directory, parent_id, native_project_id, native_created_at, binding_status
         FROM role_bindings WHERE operation_id = ? ORDER BY role ASC`,
      )
      .all(operationId) as {
      role: string;
      session_id: string;
      agent: string;
      directory: string;
      parent_id: string | null;
      native_project_id: string | null;
      native_created_at: string | null;
      binding_status: string;
    }[];
    return sha256(
      stableStringify(
        rows.map((row) => ({
          role: row.role,
          sessionId: row.session_id,
          agent: row.agent,
          directory: row.directory,
          parentId: row.parent_id,
          nativeProjectId: row.native_project_id,
          nativeCreatedAt: row.native_created_at,
          bindingStatus: row.binding_status,
        })),
      ),
    );
  }

  /** Operations of a project that have no confirmed terminal outcome. */
  listUnconfirmedOperations(projectId: string): InitializationOperation[] {
    const rows = this.db
      .prepare(
        `SELECT operation_id FROM operations
         WHERE project_id = ? AND status IN ('pending','in_progress','partial','reconciliation_required')
         ORDER BY created_at ASC`,
      )
      .all(projectId) as { operation_id: string }[];
    return rows
      .map((row) => this.getOperation(row.operation_id))
      .filter((op): op is InitializationOperation => op !== null);
  }

  audit(input: { projectId?: string; operationId?: string; event: string; detail: unknown }): void {
    this.db
      .prepare(
        `INSERT INTO audit_log (project_id, operation_id, event, detail, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        input.projectId ?? null,
        input.operationId ?? null,
        input.event,
        stableStringify(input.detail ?? {}),
        nowIso(),
      );
  }
}

function toProject(row: {
  project_id: string;
  root: string;
  name: string;
  created_at: string;
}): Project {
  return {
    projectId: row.project_id,
    root: row.root,
    name: row.name,
    createdAt: row.created_at,
  };
}

function toStep(row: {
  role: string;
  status: string;
  session_id: string | null;
  native_session_id: string | null;
  error: string | null;
  updated_at: string;
}): RoleStep {
  return {
    role: row.role as Role,
    status: row.status as StepStatus,
    nativeSessionId: row.native_session_id,
    sessionId: row.session_id,
    error: row.error,
    updatedAt: row.updated_at,
  };
}
