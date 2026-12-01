/**
 * The narrow port of the work loop.
 *
 * The port is the only way the work loop reaches a role. It is deliberately
 * small: send one message, find one input, read the messages of one
 * session page by page, and observe whether the session is working.
 *
 * The port says nothing about OpenCode, about native sessions or about
 * models. The synthetic stand-in of this package and the native adapter
 * of `@maef/adapter-opencode` both implement it, so that the behaviour
 * that is proven here is the behaviour of the protocol and not the
 * behaviour of one agent.
 *
 * Every call carries an abort signal and is bounded by a deadline that the
 * host sets. A port may ignore the signal; the host then keeps the
 * dispatch unknown instead of waiting for ever.
 */

import type { WorkLoopRole } from "./types.js";

/** One message of one session, as the work loop needs to see it. */
export interface PortMessage {
  readonly id: string;
  readonly role: WorkLoopRole;
  readonly sessionId: string;
  /**
   * Whether the message is an input of a human, an output of a role, a
   * notice of the runtime or a record of the state of the session.
   *
   * - "user" and "synthetic" are inputs. The input of a dispatch is the
   *   one the host sent; every other input of the session came from
   *   somewhere else.
   * - "assistant" is an output of a role.
   * - "idle" is a state record of the native runtime: the turn of the
   *   role ended. It is neither an input nor an output, and it may never
   *   be read as a foreign input.
   * - "state" is every other record of the session that is neither an
   *   input nor an output, for example a system message of the runtime.
   * - "notice" is the record of the runtime that tells the role that
   *   something of its own has happened, for example the completion of a
   *   background command that the role itself started. It is not an
   *   input of somebody else: the role caused it. It is neither an input
   *   nor an output, and it may never be read as a foreign input and it
   *   may never be read as the answer of the dispatch either.
   */
  readonly kind: "user" | "assistant" | "synthetic" | "idle" | "state" | "notice";
  /** The body of the message; a decision or a report has to be readable here. */
  readonly text: string;
  /** How the output ended, when it ended. */
  readonly finish: string | null;
  readonly failure?: import("./model-failure.js").ModelFailure;
  /** Whether the output is a complete stream. */
  readonly complete: boolean;
  readonly createdAt: string;
}

/** Whether a kind of message is an output of a role. */
export function isOutputKind(kind: PortMessage["kind"]): boolean {
  return kind === "assistant";
}

/** Whether a kind of message is a record of the state of the session. */
export function isStateKind(kind: PortMessage["kind"]): boolean {
  return kind === "idle" || kind === "state";
}

/**
 * Whether a kind of message is a record of the runtime and not a message
 * of somebody: a state record or a notice of the runtime.
 *
 * A record of the runtime never answers a dispatch and never is an input
 * of somebody else. The host reads it, checks it and leaves it out.
 */
export function isRuntimeRecordKind(kind: PortMessage["kind"]): boolean {
  return isStateKind(kind) || kind === "notice";
}


/** One page of the messages of a session. */
export interface PortPage {
  readonly messages: readonly PortMessage[];
  /** The cursor of the next page, when there is one. */
  readonly cursor: string | null;
  /** Whether the page reached the end of the messages of the session. */
  readonly complete: boolean;
}

export interface PortSendRequest {
  readonly sessionId: string;
  /**
   * The key of this message; the same key is never sent twice.
   *
   * The key is the identity of the input in the session: the port has to
   * write the message under this id, so that the host can find it again
   * and attribute the output to it.
   */
  readonly messageKey: string;
  readonly dispatchId: string;
  readonly text: string;
  /** The signal that ends the call when the host gives up on it. */
  readonly signal?: AbortSignal;
}

export interface PortSendResult {
  /** The acknowledgement of the send. */
  readonly ackId: string;
}

/** What the session is doing, as far as the port can tell. */
export interface PortExecutionState {
  readonly state: "idle" | "running" | "unknown";
  /**
   * The version of the boundary of the session.
   *
   * A port that can tell that the session changed while the host was
   * looking returns a different version: the host compares the version
   * before and after the tail observation, and a changed version means
   * that the boundary moved. A port that cannot tell returns nothing.
   */
  readonly version?: string;
  readonly detail?: string;
}

export interface PortReadOptions {
  /**
   * The message the page starts after.
   *
   * The token is the one of the port: the host passes the cursor of the
   * previous page back to the port and never looks inside it.
   */
  readonly afterId?: string;
  readonly limit: number;
  /** The signal that ends the call when the host gives up on it. */
  readonly signal?: AbortSignal;
}

export interface WorkLoopPort {
  /**
   * Send one message to one session.
   *
   * The port must not throw away a failure: a send that may have reached
   * the session has to be reported, so that the caller can keep the
   * dispatch unknown instead of sending it again.
   */
  send(request: PortSendRequest): Promise<PortSendResult>;
  /** The input message of one key, or null when the session does not show it. */
  findInput(sessionId: string, messageKey: string, signal?: AbortSignal): Promise<PortMessage | null>;
  /** The messages of one session after one message. */
  readMessages(sessionId: string, options: PortReadOptions): Promise<PortPage>;
  /** Whether the session is working, idle or unknown. */
  executionState(sessionId: string, signal?: AbortSignal): Promise<PortExecutionState>;
}
