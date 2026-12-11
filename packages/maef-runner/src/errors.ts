/**
 * The refusals of the runner and the capture of a failure.
 *
 * A refusal is a decision of the runner: the round does not start, or it
 * stops, and the reason names the fixed code of the problem. A failure is
 * an error that the runner caught: its **original** type, message and stack
 * are kept, because a fixed sentence would destroy the root cause (this is
 * what happened in run-13).
 */

import { SAFETY_CODES } from "./lib/contract.js";

/** The refusal of the runner: the round may not go on. */
export class RunRefused extends Error {
  readonly details: Record<string, unknown>;

  constructor(message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "RunRefused";
    this.details = details;
  }
}

/** The original shape of a failure, as it is written into the evidence. */
export interface CapturedFailure {
  /** The name of the class of the error, for example `Error` or `TypeError`. */
  type: string;
  /** The original message of the error, never a fixed sentence. */
  message: string;
  /** The step of the round in which the failure happened. */
  step: string;
  /** The original stack of the error. */
  stack: string | null;
  /** The fixed code of the problem, when the error carries one. */
  code: string | null;
}

/**
 * Capture a failure with its original shape.
 *
 * The message of the operating system is kept here on purpose: this record
 * never leaves the evidence file, and the evidence file is washed of the
 * secrets of the round before it is written (see `redact.ts`).
 */
export function captureFailure(error: unknown, step: string): CapturedFailure {
  const errorObject = (error ?? {}) as {
    name?: unknown;
    message?: unknown;
    stack?: unknown;
    details?: { code?: unknown };
  };
  const code = errorObject.details?.code;
  return {
    type: typeof errorObject.name === "string" && errorObject.name !== "" ? errorObject.name : "Error",
    message:
      typeof errorObject.message === "string" && errorObject.message !== ""
        ? errorObject.message
        : String(error),
    step,
    stack: typeof errorObject.stack === "string" ? errorObject.stack : null,
    code: typeof code === "string" ? code : null,
  };
}

/** The refusal of the runner with its fixed code. */
export function refuse(message: string, code: string = SAFETY_CODES.internal_error): RunRefused {
  return new RunRefused(`${message} (${code})`, { code, safe: true });
}
