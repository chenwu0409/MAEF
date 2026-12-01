/**
 * The synthetic stand-in of the three roles.
 *
 * The stand-in implements the port of the work loop. It holds one session
 * per role, answers with the script of that role and counts every send.
 *
 * It is a stand-in and not an agent: it proves how the host reacts to
 * messages, to pages and to missing answers. It proves nothing about what
 * a model can do.
 *
 * The stand-in is faithful about the things that matter:
 *
 * - the input of a key is written under the id of that key, so that the
 *   host can find it again and attribute the output to it;
 * - a send that fails before the message was accepted leaves no trace,
 *   and a send that fails after the message was accepted leaves the input
 *   and the side effect behind. The two are not the same failure and the
 *   host has to treat them differently;
 * - the port may ignore the abort signal and may answer late. The host
 *   has to drop the late answer.
 */

import { decodeEnvelope } from "../protocol.js";
import type {
  PortExecutionState,
  PortMessage,
  PortPage,
  PortReadOptions,
  PortSendRequest,
  PortSendResult,
  WorkLoopPort,
} from "../port.js";
import type { RoleBinding, WorkLoopRole } from "../types.js";
import { contextOf, type FakeScript } from "./scripts.js";

/**
 * What a send does.
 *
 * - "answer": the message is accepted and the answer comes back.
 * - "reject_before_accept": the message was never accepted; nothing was
 *   written into the session.
 * - "accept_lost_ack": the message was accepted and the side effect
 *   happened, but the answer of the session was lost on the way.
 * - "hang": the send never ends; the port ignores the abort signal.
 * - "late_ack": the answer comes back after the deadline of the host.
 * - "wrong_ack" and "empty_ack": the answer does not name the key.
 */
export type FakeSendMode =
  | "answer"
  | "reject_before_accept"
  | "accept_lost_ack"
  | "hang"
  | "late_ack"
  | "wrong_ack"
  | "empty_ack";

/**
 * How the pages of a session behave.
 *
 * - "normal": the pages follow each other and end.
 * - "contradictory_complete": a page says that it reached the end and
 *   names a cursor anyway.
 * - "incomplete_without_cursor": a page says that it did not reach the
 *   end and names no cursor.
 * - "duplicate_page": the same page comes back.
 * - "cyclic_cursor": the pages move but the cursor never changes.
 * - "missing_page": a page names a cursor and carries no message.
 */
export type FakePaginationMode =
  | "normal"
  | "contradictory_complete"
  | "incomplete_without_cursor"
  | "duplicate_page"
  | "cyclic_cursor"
  | "missing_page";

export interface FakePortOptions {
  readonly roleBySession: Readonly<Record<string, WorkLoopRole>>;
  readonly script: FakeScript;
  /** What the send answers with. */
  readonly sendMode?: FakeSendMode;
  /** Whether the host may see the input of a key. */
  readonly hideInputs?: boolean;
  /** Whether the session says that it is still working. */
  readonly working?: boolean;
  /**
   * What the session says about its work.
   *
   * "running" means that the role is still working, "unknown" means that
   * the port cannot tell. Both are answers that the host may not build a
   * report on.
   */
  readonly executionState?: "idle" | "running" | "unknown";
  /**
   * What the session says about its work, per read.
   *
   * The last entry repeats when the reads outnumber the entries. "fail"
   * and "hang" make the read fail or never answer.
   */
  readonly executionStateSequence?: readonly ("idle" | "running" | "unknown" | "fail" | "hang")[];
  /**
   * The version of the boundary of the session, per read.
   *
   * A different version on the second read tells the host that the
   * boundary moved while it was looking.
   */
  readonly stateVersionSequence?: readonly (string | undefined)[];
  /** The read of the state fails. */
  readonly stateFails?: boolean;
  /** The read of the state never ends; the port ignores the abort signal. */
  readonly stateHangs?: boolean;
  /**
   * The page the port answers with when the host reads the tail of the
   * session.
   *
   * The tail is a page of the same pagination as the rest of the
   * messages, so it may contradict itself the same way.
   */
  readonly tailPage?: PortPage;
  /**
   * A message the fake writes into the session when the state is read.
   *
   * It shows the session that is not at a stable boundary: the answer of
   * the role is followed by something else.
   */
  readonly injectOnStateRead?: (context: {
    readonly sessionId: string;
    readonly role: WorkLoopRole;
    readonly index: number;
  }) => PortMessage | null;
  /** How many messages one page holds. */
  readonly pageSize?: number;
  /**
   * A hook that runs before every page read.
   *
   * The tests use it to move the clock of the host while the pagination
   * is running.
   */
  readonly onRead?: (context: {
    readonly sessionId: string;
    readonly role: WorkLoopRole;
    readonly index: number;
  }) => void;
  /**
   * The body the session records under the key.
   *
   * A stand-in that changes it shows a host that accepts an input that is
   * not the body it sent.
   */
  readonly rewriteInput?: (text: string) => string;
  /** How the pages of a session behave. */
  readonly pagination?: FakePaginationMode;
  /**
   * The send from this number on answers with an acknowledgement that
   * names another key.
   *
   * The message is accepted and the answer is in the session, but the
   * host cannot tie the answer to the dispatch: the dispatch stays
   * unknown and the host has to reconcile it. It is the situation of a
   * crash between the acceptance of a message and the acknowledgement of
   * it, and it is the situation of the counter-examples of the review of
   * the repair of the coding team baseline.
   */
  readonly wrongAckFromSend?: number;
  /** How long a late answer needs, in milliseconds. */
  readonly lateAckMs?: number;
  /** A message the fake puts into the session after the input. */
  readonly injectAfterInput?: (context: {
    readonly sessionId: string;
    readonly role: WorkLoopRole;
    readonly index: number;
  }) => PortMessage | null;
}

export interface FakeSend {
  readonly sessionId: string;
  readonly messageKey: string;
  readonly dispatchId: string;
  readonly text: string;
}

interface FakeSession {
  readonly id: string;
  readonly role: WorkLoopRole;
  readonly messages: PortMessage[];
  turns: number;
  pages: number;
  stateReads: number;
}

const BASE_TIME = Date.parse("2026-01-01T00:00:00.000Z");

export class FakeWorkLoopPort implements WorkLoopPort {
  readonly sends: FakeSend[] = [];
  /** The keys whose message the session really accepted. */
  readonly accepted: string[] = [];
  /** The simulated side effects of the accepted messages. */
  sideEffects = 0;
  private readonly sessions = new Map<string, FakeSession>();
  private counter = 0;

  constructor(private readonly options: FakePortOptions) {
    for (const [sessionId, role] of Object.entries(options.roleBySession)) {
      this.sessions.set(sessionId, { id: sessionId, role, messages: [], turns: 0, pages: 0, stateReads: 0 });
    }
  }

  /** The number of sends the host made. */
  get sendCount(): number {
    return this.sends.length;
  }

  /** The messages of one session, in the order the fake wrote them. */
  messagesOf(sessionId: string): readonly PortMessage[] {
    return this.sessions.get(sessionId)?.messages ?? [];
  }

  async send(request: PortSendRequest): Promise<PortSendResult> {
    this.sends.push({
      sessionId: request.sessionId,
      messageKey: request.messageKey,
      dispatchId: request.dispatchId,
      text: request.text,
    });
    const mode = this.options.sendMode ?? "answer";
    if (mode === "reject_before_accept") {
      // The message was refused before it was accepted: the session holds
      // no input and no side effect happened.
      throw new Error("the session refused the message before it was accepted");
    }
    if (mode === "hang") {
      // The port ignores the abort signal of the host.
      return new Promise<PortSendResult>(() => {});
    }
    const session = this.sessions.get(request.sessionId);
    if (!session) throw new Error(`the session ${request.sessionId} is not known`);
    const envelope = decodeEnvelope(request.text);
    if (!envelope) throw new Error("the body of the dispatch is not an envelope");

    // The message is accepted: the input is written under the key of the
    // dispatch, so that the host finds exactly that message again.
    const inputText = this.options.rewriteInput
      ? this.options.rewriteInput(request.text)
      : request.text;
    const input = this.makeMessage(session, "user", inputText, null, true, request.messageKey);
    session.messages.push(input);
    this.accepted.push(request.messageKey);
    this.sideEffects += 1;

    if (mode === "accept_lost_ack") {
      // The message was accepted and the side effect happened; only the
      // answer was lost.
      throw new Error("the answer of the session was lost after the message was accepted");
    }

    const injected = this.options.injectAfterInput?.({
      sessionId: session.id,
      role: session.role,
      index: session.turns,
    });
    if (injected) session.messages.push(injected);

    const turns = this.options.script.turns[session.role];
    const turn = turns[session.turns];
    session.turns += 1;
    if (turn) {
      const response = turn.respond(contextOf(envelope, session.turns - 1));
      const text =
        typeof response.body === "string" ? response.body : JSON.stringify(response.body);
      session.messages.push(
        this.makeMessage(session, "assistant", text, response.finish ?? "stop", response.complete ?? true),
      );
      for (const followUp of response.followUps ?? []) {
        const followUpText =
          typeof followUp.body === "string" ? followUp.body : JSON.stringify(followUp.body);
        session.messages.push(
          this.makeMessage(
            session,
            "assistant",
            followUpText,
            followUp.finish ?? "stop",
            followUp.complete ?? true,
          ),
        );
      }
    }

    if (mode === "late_ack") {
      await delay(this.options.lateAckMs ?? 50);
      return { ackId: request.messageKey };
    }
    const wrongFrom = this.options.wrongAckFromSend;
    if (wrongFrom !== undefined && this.sends.length >= wrongFrom) {
      // The message was accepted and the answer is in the session, but the
      // acknowledgement names another key: the host cannot tie the answer
      // to this dispatch.
      return { ackId: `${request.messageKey}-other` };
    }
    if (mode === "wrong_ack") return { ackId: `${request.messageKey}-other` };
    if (mode === "empty_ack") return { ackId: "" };
    return { ackId: request.messageKey };
  }

  async findInput(sessionId: string, messageKey: string): Promise<PortMessage | null> {
    if (this.options.hideInputs) return null;
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    return session.messages.find((message) => message.id === messageKey) ?? null;
  }

  async readMessages(sessionId: string, options: PortReadOptions): Promise<PortPage> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`the session ${sessionId} is not known`);
    this.options.onRead?.({
      sessionId: session.id,
      role: session.role,
      index: session.pages,
    });
    const messages = session.messages;
    const newest = messages[messages.length - 1];
    const isTail = options.afterId !== undefined && options.afterId === newest?.id;
    if (isTail && this.options.tailPage) {
      session.pages += 1;
      return this.options.tailPage;
    }
    const mode = this.options.pagination ?? "normal";
    const limit = Math.max(1, Math.min(options.limit, this.options.pageSize ?? options.limit));
    session.pages += 1;

    if (mode === "missing_page") {
      return { messages: [], cursor: `syn-cursor-missing-${session.pages}`, complete: false };
    }

    const start = options.afterId
      ? messages.findIndex((message) => message.id === options.afterId) + 1
      : 0;
    if (mode === "duplicate_page" && session.pages > 1) {
      const first = messages.slice(0, limit);
      const last = first[first.length - 1];
      return { messages: first, cursor: last ? last.id : null, complete: true };
    }
    const offset = mode === "cyclic_cursor" ? (session.pages - 1) * limit : start;
    const page = messages.slice(offset, offset + limit);
    const more = offset + limit < messages.length;
    const last = page[page.length - 1];
    let cursor = more && last ? last.id : null;
    let complete = !more;
    if (mode === "contradictory_complete") {
      complete = true;
      cursor = cursor ?? `syn-cursor-contradictory-${session.pages}`;
    } else if (mode === "incomplete_without_cursor") {
      complete = false;
      cursor = null;
    } else if (mode === "cyclic_cursor") {
      complete = false;
      cursor = "syn-cursor-cycle";
    }
    return { messages: page, cursor, complete };
  }

  async executionState(sessionId: string): Promise<PortExecutionState> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`the session ${sessionId} is not known`);
    if (this.options.stateFails === true) {
      throw new Error("the port cannot read the state of the session");
    }
    if (this.options.stateHangs === true) {
      // The port ignores the abort signal of the host.
      return new Promise<PortExecutionState>(() => {});
    }
    const index = session.stateReads;
    const sequence = this.options.executionStateSequence;
    const mode =
      sequence !== undefined
        ? (sequence[Math.min(index, sequence.length - 1)] ?? "idle")
        : (this.options.executionState ?? (this.options.working === true ? "running" : "idle"));
    if (mode === "fail") {
      throw new Error("the port cannot read the state of the session");
    }
    if (mode === "hang") {
      // The port ignores the abort signal of the host.
      return new Promise<PortExecutionState>(() => {});
    }
    const versions = this.options.stateVersionSequence;
    const version =
      versions === undefined ? undefined : versions[Math.min(index, versions.length - 1)];
    session.stateReads += 1;
    const injected = this.options.injectOnStateRead?.({
      sessionId: session.id,
      role: session.role,
      index,
    });
    if (injected) session.messages.push(injected);
    return { state: mode, ...(version === undefined ? {} : { version }) };
  }

  private makeMessage(
    session: FakeSession,
    kind: PortMessage["kind"],
    text: string,
    finish: string | null,
    complete: boolean,
    id?: string,
  ): PortMessage {
    this.counter += 1;
    return {
      id: id ?? `syn-msg-${String(this.counter).padStart(4, "0")}`,
      role: session.role,
      sessionId: session.id,
      kind,
      text,
      finish,
      complete,
      createdAt: new Date(BASE_TIME + this.counter * 1000).toISOString(),
    };
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(0, ms));
    if (typeof (timer as { unref?: () => void }).unref === "function") {
      (timer as { unref: () => void }).unref();
    }
  });
}

/** A message that is older than the input of the dispatch. */
export function oldOutputMessage(sessionId: string, role: WorkLoopRole): PortMessage {
  return {
    id: "syn-msg-old",
    role,
    sessionId,
    kind: "assistant",
    text: JSON.stringify({ old: true }),
    finish: "stop",
    complete: true,
    createdAt: new Date(BASE_TIME - 60_000).toISOString(),
  };
}

/** A message of another input inside the session. */
export function foreignInputMessage(sessionId: string, role: WorkLoopRole): PortMessage {
  return {
    id: "syn-msg-foreign",
    role,
    sessionId,
    kind: "user",
    text: "a message of somebody else",
    finish: null,
    complete: true,
    createdAt: new Date(BASE_TIME + 30_000).toISOString(),
  };
}

/** An output that claims to belong to another session. */
export function wrongSessionOutputMessage(
  sessionId: string,
  role: WorkLoopRole,
): PortMessage {
  return {
    id: "syn-msg-wrong-session",
    role,
    sessionId: `${sessionId}-other`,
    kind: "assistant",
    text: JSON.stringify({ wrong_session: true }),
    finish: "stop",
    complete: true,
    createdAt: new Date(BASE_TIME + 30_000).toISOString(),
  };
}

/** The role map of a set of role bindings. */
export function roleMapOf(roles: readonly RoleBinding[]): Record<string, WorkLoopRole> {
  const map: Record<string, WorkLoopRole> = {};
  for (const binding of roles) map[binding.sessionId] = binding.role;
  return map;
}
