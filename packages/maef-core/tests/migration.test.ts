import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Core, CoreStore, MIGRATIONS } from "@maef/core";
import { FakeAdapter } from "./fake-adapter.js";

let root: string;

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "maef-migration-test-")));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * Build a store that only knows schema v1, with a binding that carries the
 * old claimed datastore identity and no session binding evidence.
 */
function writeLegacyStore(file: string): void {
  const db = new Database(file);
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );`);
  db.exec(MIGRATIONS[0]!.sql);
  db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, ?, ?)").run(
    MIGRATIONS[0]!.name,
    "2026-11-16T00:00:00.000Z",
  );
  const now = "2026-11-16T00:00:00.000Z";
  db.prepare("INSERT INTO store_identity (id, store_id, created_at) VALUES (1, ?, ?)").run("store_legacy", now);
  db.prepare("INSERT INTO projects (project_id, root, name, created_at) VALUES (?, ?, ?, ?)").run(
    "prj_legacy",
    root,
    "legacy",
    now,
  );
  db.prepare("INSERT INTO requests (project_id, client_request_id, request_digest, operation_id, created_at) VALUES (?, ?, ?, ?, ?)").run(
    "prj_legacy",
    "legacy-request",
    "digest",
    "op_legacy",
    now,
  );
  db.prepare(
    `INSERT INTO operations
       (operation_id, project_id, mode, client_request_id, request_digest, status, execution_epoch, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run("op_legacy", "prj_legacy", "simple", "legacy-request", "digest", "succeeded", "epoch_old", now, now);
  db.prepare(
    "INSERT INTO steps (operation_id, role, status, session_id, error, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run("op_legacy", "ordinary_agent", "completed", "ses_legacy0001", null, now);
  db.prepare(
    `INSERT INTO role_bindings (operation_id, role, session_id, agent, directory, parent_id, data_instance_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run("op_legacy", "ordinary_agent", "ses_legacy0001", "build", root, null, "claimed-data-instance");
  db.prepare(
    `INSERT INTO instances (project_id, mode, operation_id, status, binding_digest, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run("prj_legacy", "simple", "op_legacy", "succeeded", "", now, now);
  db.close();
}

it("a store from schema v1 is migrated and its legacy binding stays unverified", () => {
  const file = join(root, "legacy.db");
  writeLegacyStore(file);
  const store = new CoreStore(file);
  try {
    expect(store.schemaVersion()).toBe(2);
    const instance = store.getActiveInstance("prj_legacy");
    expect(instance!.bindings.ordinary_agent!.bindingStatus).toBe("unverified");
    expect(instance!.bindings.ordinary_agent!.nativeProjectId).toBeNull();
    expect(instance!.bindings.ordinary_agent!.nativeCreatedAt).toBeNull();
    const operation = store.getOperation("op_legacy");
    // The legacy intent has no persisted native session id.
    expect(operation!.steps[0]!.nativeSessionId).toBeNull();
  } finally {
    store.close();
  }
});

it("a legacy binding without binding evidence is never trusted silently", () => {
  const file = join(root, "legacy.db");
  writeLegacyStore(file);
  const store = new CoreStore(file);
  try {
    const core = new Core({ store, adapter: new FakeAdapter(), executionEpoch: "epoch_new" });
    expect(() => core.getOperation("op_legacy")).toThrow(/reconcile/);
  } finally {
    store.close();
  }
});
