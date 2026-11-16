/**
 * DDL migration source. The versioned list below is the single source of truth
 * for the Core store schema; `schema_migrations` records what was applied.
 */
export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial-store",
    sql: `
CREATE TABLE IF NOT EXISTS store_identity (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  store_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  project_id TEXT PRIMARY KEY,
  root TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requests (
  project_id TEXT NOT NULL,
  client_request_id TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, client_request_id)
);

CREATE TABLE IF NOT EXISTS operations (
  operation_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  client_request_id TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  status TEXT NOT NULL,
  execution_epoch TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS operations_request_key
  ON operations (project_id, client_request_id);

CREATE TABLE IF NOT EXISTS steps (
  operation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL,
  session_id TEXT,
  error TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (operation_id, role)
);

CREATE TABLE IF NOT EXISTS role_bindings (
  operation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  session_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  directory TEXT NOT NULL,
  parent_id TEXT,
  data_instance_id TEXT NOT NULL,
  PRIMARY KEY (operation_id, role)
);

CREATE TABLE IF NOT EXISTS instances (
  project_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  status TEXT NOT NULL,
  binding_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT,
  operation_id TEXT,
  event TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS core_epochs (
  epoch TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  pid INTEGER NOT NULL
);
`,
  },
  {
    version: 2,
    name: "session-binding-evidence",
    sql: `
-- The native session id is generated once per intent and persisted with it.
ALTER TABLE steps ADD COLUMN native_session_id TEXT;

-- role_bindings now carries bounded session binding evidence instead of a
-- claimed datastore identity. Legacy rows keep the status 'unverified': a
-- binding that predates this migration must not be silently trusted.
CREATE TABLE role_bindings_v2 (
  operation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  session_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  directory TEXT NOT NULL,
  parent_id TEXT,
  native_project_id TEXT,
  native_created_at TEXT,
  binding_status TEXT NOT NULL,
  PRIMARY KEY (operation_id, role)
);

INSERT INTO role_bindings_v2
  (operation_id, role, session_id, agent, directory, parent_id, native_project_id, native_created_at, binding_status)
SELECT operation_id, role, session_id, agent, directory, parent_id, NULL, NULL, 'unverified'
FROM role_bindings;

DROP TABLE role_bindings;
ALTER TABLE role_bindings_v2 RENAME TO role_bindings;
`,
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;
