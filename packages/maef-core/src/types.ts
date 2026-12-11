/**
 * MAEF Core public types.
 *
 * Core owns MAEF contracts only. Native OpenCode session shapes never appear
 * here; they are converted by the adapter into `NativeSessionRef`.
 */

/** Initialization modes. `simple` = one ordinary agent, `team` = three roles. */
export const MODES = ["simple", "team"] as const;
export type Mode = (typeof MODES)[number];

/** Role identifiers. `simple` uses only `ordinary_agent`. */
export const TEAM_ROLES = ["orchestrator", "builder", "guardian"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
export const SIMPLE_ROLE = "ordinary_agent" as const;
export type Role = TeamRole | typeof SIMPLE_ROLE;

/** Operation status. `reconciliation_required` wins over `partial`. */
export const OPERATION_STATUSES = [
  "pending",
  "in_progress",
  "succeeded",
  "partial",
  "failed",
  "reconciliation_required",
] as const;
export type OperationStatus = (typeof OPERATION_STATUSES)[number];

/** Step status. `unknown` means the external outcome could not be confirmed. */
export const STEP_STATUSES = [
  "not_started",
  "in_progress",
  "completed",
  "explicitly_failed",
  "unknown",
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export type ErrorCode =
  | "INVALID_INPUT"
  | "UNSUPPORTED_VERSION"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "MODE_CONFLICT"
  | "BINDING_MISMATCH"
  | "CAPABILITY_UNAVAILABLE"
  | "VERSION_MISMATCH"
  | "RECONCILIATION_REQUIRED"
  | "INTERNAL";

export class MaefError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly details: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "MaefError";
    this.code = code;
    this.httpStatus = statusForCode(code);
    this.details = details;
  }
}

function statusForCode(code: ErrorCode): number {
  switch (code) {
    case "INVALID_INPUT":
    case "UNSUPPORTED_VERSION":
      return 400;
    case "UNAUTHENTICATED":
      return 401;
    case "FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "CONFLICT":
    case "MODE_CONFLICT":
    case "BINDING_MISMATCH":
    case "RECONCILIATION_REQUIRED":
      return 409;
    case "CAPABILITY_UNAVAILABLE":
    case "VERSION_MISMATCH":
      return 503;
    default:
      return 500;
  }
}

/**
 * Status of the native persistent datastore identity.
 *
 * The pinned OpenCode 2.3.0 public API cannot attest which persistent
 * database a runtime serves. The Core therefore never stores or trusts a
 * datastore identity: the field exists to state that the guarantee is
 * *unproven* instead of leaving it implicit.
 */
export type DatastoreIdentityStatus = "unproven";

/** Evidence about the native persistent datastore identity. Never an identity. */
export interface DatastoreIdentity {
  status: DatastoreIdentityStatus;
  /** Bounded, human readable explanation. */
  detail?: string;
}

/**
 * A native session reference as persisted by Core.
 *
 * `sessionId` is a record reference to one native session. It is not a
 * credential and not a proof of a unique persistent database.
 */
export interface NativeSessionRef {
  /** Native session id. */
  sessionId: string;
  /** Native agent name bound to the session. */
  agent: string;
  /** Canonical directory the native session belongs to. */
  directory: string;
  /** Native parent session id; must be absent for top-level role sessions. */
  parentId?: string | null;
  /** Native project id observed on the record. Bounded consistency evidence only. */
  nativeProjectId?: string | null;
  /** Native creation time observed on the record. Bounded consistency evidence only. */
  nativeCreatedAt?: string | null;
  /**
   * Whether the binding was confirmed by an exact read-back of the record.
   *
   * The adapter always reports `unverified`; only the Core may promote a
   * record to `verified` after a successful read-back.
   */
  bindingStatus: "verified" | "unverified";
}

/** One initialization step (one role). */
export interface RoleStep {
  role: Role;
  status: StepStatus;
  /**
   * Native session id generated once for this intent and persisted with it.
   *
   * It is the lookup key used to reconnect to the original session after an
   * interruption or restart. It is never regenerated and never a credential.
   */
  nativeSessionId?: string | null;
  /** Native session id when the step completed. */
  sessionId?: string | null;
  /** Human-readable failure reason, already redacted. */
  error?: string | null;
  /** Timestamp of the last transition. */
  updatedAt: string;
}

/** Persisted initialization operation. */
export interface InitializationOperation {
  operationId: string;
  projectId: string;
  mode: Mode;
  clientRequestId: string;
  /** Digest over the effective request content (mode included). */
  requestDigest: string;
  status: OperationStatus;
  steps: RoleStep[];
  /** Execution epoch of the Core process that owns the operation. */
  executionEpoch: string;
  createdAt: string;
  updatedAt: string;
}

/** Registered project. */
export interface Project {
  projectId: string;
  /** Canonical (realpath) project root. */
  root: string;
  name: string;
  createdAt: string;
}

/** Active instance binding for a project (the unique active slot). */
export interface InstanceBinding {
  projectId: string;
  mode: Mode;
  operationId: string;
  status: OperationStatus;
  bindings: Record<string, NativeSessionRef>;
  /** SHA256 over the binding record; consistency only, not authentication. */
  bindingDigest: string;
  createdAt: string;
  updatedAt: string;
}

/** Persisted identity of the Core's own storage. */
export interface StoreIdentity {
  storeId: string;
  createdAt: string;
}

/** Result of an initialization request. */
export interface InitializeResult {
  operation: InitializationOperation;
  binding: InstanceBinding | null;
  /** True when an existing operation/instance was returned instead of creating one. */
  reused: boolean;
}

/** Result of a query. */
export interface QueryResult {
  operation: InitializationOperation;
  binding: InstanceBinding | null;
}

/** Adapter abstraction used by Core. Native types never leak past this boundary. */
export interface SessionAdapter {
  /** Adapter identity + what is known about the native datastore identity. */
  describe(): AdapterDescription;
  /** Capability probe. Must not create side effects. */
  probe(): Promise<AdapterProbe>;
  /**
   * Create one top-level native session for a role.
   *
   * `sessionId` is generated by the Core, persisted with the intent and reused
   * on every later attempt; the adapter must pass it to the native runtime
   * unchanged so the created record can be found by an exact read-back.
   */
  createTopLevelSession(input: {
    /** Caller supplied native session id (must start with `ses`). */
    sessionId: string;
    directory: string;
    agent: string;
    title: string;
  }): Promise<NativeSessionRef>;
  /** Read back a native session to verify existence and ownership. */
  getSession(sessionId: string): Promise<NativeSessionRef | null>;
}

export interface AdapterDescription {
  name: string;
  version: string;
  /**
   * What is known about the native persistent datastore identity.
   *
   * The pinned public API cannot attest it, so the only honest value is
   * `unproven`. It must never be derived from the URL, PID, hostname,
   * version, project id or a session id.
   */
  datastoreIdentity: DatastoreIdentity;
  /** Base URL of the native runtime, informational only. */
  baseUrl?: string;
}

export interface AdapterProbe {
  ok: boolean;
  nativeVersion?: string;
  /** Human readable detail, redacted. */
  detail?: string;
  datastoreIdentity?: DatastoreIdentity;
}
