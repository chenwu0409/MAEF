/**
 * The errors of the work loop.
 *
 * The work loop has its own error codes: the Core error codes of MAEF
 * describe the control API, and a dispatch that stays unknown or a budget
 * that is exhausted is not a Core condition. The codes are stable strings so
 * that a host can map them without reading this file.
 */

export type WorkLoopErrorCode =
  | "INVALID_INPUT"
  | "INVALID_INTENT"
  | "INVALID_REPORT"
  | "NOT_FOUND"
  | "POLICY_VIOLATION"
  | "STALE_REFERENCE"
  | "BUDGET_EXCEEDED"
  | "RUN_CONFLICT"
  | "SESSION_BUSY"
  | "OWNER_EXISTS"
  | "STALE_EPOCH"
  | "UNKNOWN_OUTCOME"
  | "RESUME_REFUSED"
  | "DEADLINE_EXCEEDED"
  | "PORT_ERROR"
  | "ATTRIBUTION_FAILED"
  | "LOCAL_WRITE_FAILED"
  | "SCHEMA_ERROR"
  | "READ_ONLY";

export class WorkLoopError extends Error {
  readonly code: WorkLoopErrorCode;
  readonly detail: Record<string, unknown>;

  constructor(code: WorkLoopErrorCode, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.name = "WorkLoopError";
    this.code = code;
    this.detail = detail;
  }
}

export function isWorkLoopError(error: unknown): error is WorkLoopError {
  return error instanceof WorkLoopError;
}
