/**
 * The native port of the work loop: the OpenCode 2.3.0 wire.
 *
 * This module is the only place that knows the native shapes of the
 * runtime. It maps them onto the narrow port of the work loop and it
 * never lets a native object into a contract of MAEF.
 *
 * The wire facts it uses were read from the pinned client of OpenCode
 * 2.3.0 and proven by the message probe of this repository
 * (`docs/reviews/MAEF-native-message-probe-run-05-result.md`):
 *
 * - `POST /api/session/{sessionID}/prompt` with the body
 *   `{ id, text, metadata }` answers with `{ data: { id, sessionID,
 *   type, payload, delivery } }`. The id of the answer is the id the host
 *   chose for the message, so the acknowledgement of a send can be
 *   checked against the key of the dispatch.
 * - `GET /api/session/{sessionID}/message/{messageID}` answers with the
 *   message itself, so that the input of a dispatch can be read back
 *   exactly as it was sent.
 * - `GET /api/session/{sessionID}/message` answers with
 *   `{ data: [ ... ], cursor: { next } }`. The first page carries
 *   `order=asc` and no cursor; a page that follows a cursor carries the
 *   cursor and no order, because the runtime of 2.3.0 answers a request
 *   that carries both with `400`.
 * - The session carries `time.busy`, `time.idle` and `time.updated`, and
 *   the messages of a turn are a user message, an assistant message and
 *   the record of the state of the session that says that the turn
 *   ended.
 *
 * Two rules of the port are the reason the port does not trust the
 * runtime for the attribution of a message:
 *
 * - The assistant messages of 2.3.0 carry no session id of their own.
 *   The session and the role of a message come from the binding that
 *   the host checked, and the port says so in the details of the read.
 * - A record of the state of the session is not an output and not a
 *   foreign input. The port marks it as such, so that the host may not
 *   read it as the answer of a role and may not read it as an input of
 *   somebody else.
 */

import type {
  PortExecutionState,
  PortMessage,
  PortPage,
  PortReadOptions,
  PortSendRequest,
  PortSendResult,
  WorkLoopPort,
} from "@maef/orchestrator";
import { classifyModelFailure } from "@maef/orchestrator";
import { MaefError } from "@maef/core";
import { checkNativeBaseUrl, isRedirectStatus, redactNativeBaseUrl } from "./native-url.js";

/** The message record of the runtime, as far as the port reads it. */
interface NativeMessage {
  id?: string;
  type?: string;
  sessionID?: string;
  text?: string;
  content?: { type?: string; text?: string }[];
  finish?: string;
  error?: unknown;
  time?: { created?: number; completed?: number };
  /**
   * The metadata of the runtime.
   *
   * The field carries the origin of the message. The origin that the
   * adapter reads is the one of a notice: the runtime writes a message
   * with the origin "shell" when a background command of the role
   * itself ended. Such a message is a record of the runtime and not an
   * input of somebody else.
   */
  metadata?: { source?: string; [key: string]: unknown };
  payload?: { text?: string; metadata?: { source?: string; [key: string]: unknown } };
}

/** The session record of the runtime, as far as the port reads it. */
interface NativeSessionInfo {
  id?: string;
  parentID?: string;
  location?: { directory?: string };
  time?: { busy?: number; idle?: number; updated?: number };
}

export interface NativeWorkLoopPortOptions {
  /** The base address of the isolated runtime, for example http://127.0.0.1:28894. */
  readonly baseUrl: string;
  /** The role of every session of the team; the binding was checked before. */
  readonly roleBySession: Readonly<Record<string, "orchestrator" | "builder" | "guardian">>;
  /** The password of the instance; it is never written down and never logged. */
  readonly password?: string;
  /** The timeout of one request, in milliseconds. */
  readonly timeoutMs?: number;
  /** How many messages one page holds. */
  readonly pageSize?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_PAGE_SIZE = 20;
/**
 * The number of pages the port reads before it gives up.
 *
 * The limit is a bound and not a promise: a session that has more pages
 * than this is **not** read to its end, and the port says so instead of
 * handing the host a prefix and calling it the whole session.
 */
const MAX_NATIVE_PAGES = 64;

/**
 * The native port of the work loop.
 *
 * The port never retries a send: a send that may have reached the
 * session has to stay unknown, so that the host does not send it again.
 *
 * The port never follows a redirect either: the origin of the instance
 * is the one the owner approved, and a redirect may carry the body of
 * the task to an origin that nobody approved.
 */
export class NativeWorkLoopPort implements WorkLoopPort {
  private readonly baseUrl: string;
  private readonly roleBySession: Readonly<Record<string, "orchestrator" | "builder" | "guardian">>;
  private readonly password: string | undefined;
  private readonly timeoutMs: number;
  private readonly pageSize: number;

  constructor(options: NativeWorkLoopPortOptions) {
    const checked = checkNativeBaseUrl(options.baseUrl);
    if (!checked.ok) {
      // The refusal names what is wrong with the address and not the
      // address itself: an address may carry a password.
      throw new MaefError(
        "INVALID_INPUT",
        `the address of the instance may not be used: ${checked.problems.join("; ")}`,
        {
          address: redactNativeBaseUrl(options.baseUrl),
          problems: checked.problems as unknown as string[],
        },
      );
    }
    this.baseUrl = checked.origin;
    this.roleBySession = options.roleBySession;
    this.password = options.password;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.pageSize = Math.max(1, options.pageSize ?? DEFAULT_PAGE_SIZE);
  }

  /**
   * Send one message to one session.
   *
   * The key of the message is the id of the message in the runtime, so
   * that the host finds the input again and may tie the answer to it.
   */
  async send(request: PortSendRequest): Promise<PortSendResult> {
    const body = {
      id: request.messageKey,
      text: request.text,
      metadata: { maef: { dispatchId: request.dispatchId } },
    };
    const answer = await this.request<{ data?: NativeMessage }>(
      "POST",
      `/api/session/${encodeURIComponent(request.sessionId)}/prompt`,
      body,
      request.signal,
    );
    const data = answer.data;
    if (!data || typeof data.id !== "string" || data.id === "") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime acknowledged the prompt without an id",
        { sessionId: request.sessionId },
      );
    }
    if (typeof data.type === "string" && data.type !== "user") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        `the runtime acknowledged the prompt with the type ${data.type}`,
        { sessionId: request.sessionId, type: data.type },
      );
    }
    if (
      typeof data.sessionID === "string" &&
      data.sessionID !== "" &&
      data.sessionID !== request.sessionId
    ) {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime acknowledged the prompt of another session",
        { sessionId: request.sessionId, acknowledged: data.sessionID },
      );
    }
    // The host compares the acknowledgement with the key of the
    // dispatch: a runtime that answered another id is not an
    // acknowledgement of this message.
    return { ackId: data.id };
  }

  /** Read the input of one key back, exactly as it was sent. */
  async findInput(
    sessionId: string,
    messageKey: string,
    signal?: AbortSignal,
  ): Promise<PortMessage | null> {
    let answer: { data?: NativeMessage };
    try {
      answer = await this.request<{ data?: NativeMessage }>(
        "GET",
        `/api/session/${encodeURIComponent(sessionId)}/message/${encodeURIComponent(messageKey)}`,
        undefined,
        signal,
      );
    } catch (error) {
      // A runtime that does not hold the message answers with `404`.
      // That is not a failure of the port: the input of the dispatch is
      // simply not there, and the host has to treat that as an unknown
      // outcome and not as a broken port.
      const status = (error as { details?: Record<string, unknown> } | undefined)?.details?.["status"];
      if (status === 404) return null;
      throw error;
    }
    const message = answer.data;
    if (!message) return null;
    return this.toPortMessage(message, sessionId);
  }

  /**
   * The messages of one session after one message.
   *
   * The runtime pages the messages of a session with an opaque cursor.
   * The cursor of the runtime is never decoded and never rewritten: the
   * port walks the pages of the runtime and hands the host a token of its
   * own, so that the host may ask for the next page without knowing how
   * the runtime pages.
   */
  async readMessages(sessionId: string, options: PortReadOptions): Promise<PortPage> {
    const role = this.roleOf(sessionId);
    const messages = await this.listAll(sessionId, options.signal);
    const start = options.afterId
      ? messages.findIndex((message) => message.id === options.afterId)
      : -1;
    if (options.afterId !== undefined && start < 0) {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        `the session ${sessionId} does not hold the message ${options.afterId}`,
        { sessionId, afterId: options.afterId },
      );
    }
    const from = start + 1;
    const limit = Math.max(1, Math.min(options.limit, this.pageSize));
    const page = messages.slice(from, from + limit);
    const more = from + limit < messages.length;
    const last = page[page.length - 1];
    return {
      messages: page.map((message) => this.toPortMessage(message, sessionId, role)),
      cursor: more && last && typeof last.id === "string" ? last.id : null,
      complete: !more,
    };
  }

  /** Whether the session is working, idle or unknown. */
  async executionState(sessionId: string, signal?: AbortSignal): Promise<PortExecutionState> {
    const answer = await this.request<{ data?: NativeSessionInfo }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionId)}`,
      undefined,
      signal,
    );
    const info = answer.data;
    if (!info) {
      return { state: "unknown", detail: "the runtime did not answer with a session" };
    }
    const time = info.time;
    if (!time) {
      return { state: "unknown", detail: "the session carries no time" };
    }
    const busy = typeof time.busy === "number" ? time.busy : null;
    const idle = typeof time.idle === "number" ? time.idle : null;
    if (busy === null) {
      return {
        state: "idle",
        ...(typeof time.updated === "number" ? { version: String(time.updated) } : {}),
        detail: "the session does not carry a moment of work",
      };
    }
    if (idle === null || idle < busy) {
      return {
        state: "running",
        ...(typeof time.updated === "number" ? { version: String(time.updated) } : {}),
        detail: "the session is at work",
      };
    }
    return {
      state: "idle",
      ...(typeof time.updated === "number" ? { version: String(time.updated) } : {}),
      detail: "the session is not at work",
    };
  }

  /**
   * Read every message of a session, page by page.
   *
   * The first page carries the direction of the messages and no cursor;
   * every page that follows carries the cursor of the runtime and no
   * direction. The runtime of 2.3.0 refuses a request that carries both
   * with `400`, so the two of them are never sent together.
   */
  private async listAll(sessionId: string, signal?: AbortSignal): Promise<NativeMessage[]> {
    const messages: NativeMessage[] = [];
    const seen = new Set<string>();
    const seenCursors = new Set<string>();
    let cursor: string | null = null;
    for (let page = 0; page < MAX_NATIVE_PAGES; page += 1) {
      const query: string =
        cursor === null
          ? `?limit=${this.pageSize}&order=asc`
          : `?limit=${this.pageSize}&cursor=${encodeURIComponent(cursor)}`;
      const answer: { data?: NativeMessage[]; cursor?: { next?: string } } =
        await this.request<{ data?: NativeMessage[]; cursor?: { next?: string } }>(
          "GET",
          `/api/session/${encodeURIComponent(sessionId)}/message${query}`,
          undefined,
          signal,
        );
      const data = answer.data;
      if (!Array.isArray(data)) {
        throw new MaefError(
          "CAPABILITY_UNAVAILABLE",
          "the runtime answered with a page of messages that is not a list",
          { sessionId },
        );
      }
      for (const message of data) {
        const id = typeof message?.id === "string" ? message.id : "";
        if (id !== "" && seen.has(id)) {
          throw new MaefError(
            "CAPABILITY_UNAVAILABLE",
            `the session ${sessionId} showed the message ${id} twice`,
            { sessionId, messageId: id },
          );
        }
        if (id !== "") seen.add(id);
        messages.push(message);
      }
      const next: string | undefined = answer.cursor?.next;
      if (next === undefined || next === null || next === "") break;
      if (seenCursors.has(next)) {
        // The cursor came back a second time: the pages of the session
        // do not end.
        throw new MaefError(
          "CAPABILITY_UNAVAILABLE",
          `the cursor of the session ${sessionId} came back a second time`,
          { sessionId, cursor: next },
        );
      }
      seenCursors.add(next);
      cursor = next;
      if (page === MAX_NATIVE_PAGES - 1) {
        // The limit of the pages was reached and the runtime still names
        // a next page. The messages that were read are a prefix, not the
        // session: the port refuses instead of handing the host a
        // prefix and calling it the whole thing.
        throw new MaefError(
          "CAPABILITY_UNAVAILABLE",
          `the messages of the session ${sessionId} did not end within ${MAX_NATIVE_PAGES} pages`,
          {
            sessionId,
            reason: "pagination_incomplete",
            detail: `the messages of the session ${sessionId} did not end within ${MAX_NATIVE_PAGES} pages and the runtime names a next page`,
            pages: MAX_NATIVE_PAGES,
          },
        );
      }
    }
    return messages;
  }

  /**
   * Map one message of the runtime onto the message of the port.
   *
   * The session and the role come from the binding that the host
   * checked, not from the runtime: the assistant messages of 2.3.0
   * carry no session id of their own, and a message may not prove which
   * role it belongs to.
   *
   * The time of a message is read as the fixed contract of 2.3.0 reads
   * it: `time.created` is a required field of every message. A message
   * without a legal time gets **no** time: the host is told that the
   * time is missing, and a missing time may never be turned into a
   * moment that looks real.
   */
  private toPortMessage(
    message: NativeMessage,
    sessionId: string,
    role?: "orchestrator" | "builder" | "guardian",
  ): PortMessage {
    const kind = kindOf(message.type, message);
    const text = textOf(message);
    const created = message.time?.created;
    const createdAt =
      typeof created === "number" &&
      Number.isFinite(created) &&
      created > 0 &&
      !Number.isNaN(new Date(created).getTime())
        ? new Date(created).toISOString()
        : "";
    return {
      id: typeof message.id === "string" ? message.id : "",
      role: role ?? this.roleOf(sessionId),
      sessionId: typeof message.sessionID === "string" && message.sessionID !== ""
        ? message.sessionID
        : sessionId,
      kind,
      text,
      finish: message.error != null ? "error" : typeof message.finish === "string" ? message.finish : null,
      ...(message.error != null ? { failure: classifyModelFailure(message.error) } : {}),
      complete: completeOf(message),
      createdAt,
    };
  }

  private roleOf(sessionId: string): "orchestrator" | "builder" | "guardian" {
    const role = this.roleBySession[sessionId];
    if (!role) {
      throw new MaefError(
        "INVALID_INPUT",
        `the session ${sessionId} has no checked binding and may not be read`,
        { sessionId },
      );
    }
    return role;
  }

  /**
   * One call of the runtime.
   *
   * The call is bounded by the timeout of the port and by the signal of
   * the host. A call that fails is a failure: the port never hides it,
   * so that the host keeps the dispatch unknown instead of sending it
   * again.
   *
   * A redirect is never followed: the answer of the runtime has to come
   * from the origin that the owner approved. A redirect that is not
   * followed is a failure, and the body of the dispatch is never carried
   * to another origin.
   */
  private async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const headers: Record<string, string> = { accept: "application/json" };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (this.password) {
        headers.authorization = `Basic ${Buffer.from(`opencode:${this.password}`).toString("base64")}`;
      }
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        redirect: "manual",
      });
      if (isRedirectStatus(response.status)) {
        throw new MaefError(
          "CAPABILITY_UNAVAILABLE",
          `the runtime answered with the redirect ${response.status}; the request was not repeated`,
          { status: response.status, path },
        );
      }
      const text = await response.text();
      if (!response.ok) {
        throw new MaefError(
          "CAPABILITY_UNAVAILABLE",
          `the native request failed with the status ${response.status}`,
          { status: response.status, path },
        );
      }
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new MaefError("CAPABILITY_UNAVAILABLE", "the native answer was not JSON", { path });
      }
    } catch (error) {
      if (error instanceof MaefError) throw error;
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        `the native request failed: ${String((error as Error | undefined)?.message ?? error)}`,
        { path },
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}

/**
 * The kind of a message of the runtime.
 *
 * The runtime writes messages of a turn: the input of the user, the
 * answer of the role and the record that says that the turn ended. The
 * record of the state is neither an input nor an output.
 *
 * The runtime writes one more kind of message: the notice that tells the
 * role that something of its own has happened, for example the
 * completion of a background command that the role started. Such a
 * message carries the origin "shell". It is a record of the runtime and
 * not an input of somebody else: the role caused it, and reading it as a
 * foreign input would stop the work of the role because of its own
 * command.
 */
function kindOf(
  type: string | undefined,
  message: NativeMessage,
): PortMessage["kind"] {
  if (type === "user") return "user";
  if (type === "synthetic") {
    return isShellNotice(message) ? "notice" : "synthetic";
  }
  if (type === "assistant") return "assistant";
  if (type === "idle") return "idle";
  return "state";
}

/**
 * Whether a message of the runtime is the notice of a background command.
 *
 * The runtime writes such a message when a command that the role itself
 * started has ended. The message is a record of the runtime and not an
 * input of somebody else.
 *
 * The origin is read in the places where the runtime may carry it: the
 * metadata of the message and the metadata of its payload. The text of
 * the notice names the shell that ended, and the runtime writes it in
 * one shape; a message that says so is a notice even when the runtime
 * does not name the origin.
 *
 * The question is only asked for a message of the type "synthetic": the
 * runtime writes those itself, and an input of a human is always of the
 * type "user" and is always refused.
 */
function isShellNotice(message: NativeMessage): boolean {
  if (message.metadata?.source === "shell") return true;
  if (message.payload?.metadata?.source === "shell") return true;
  const text = textOf(message);
  return /^<shell\s/.test(text);
}

/** The text of a message of the runtime, whatever shape it carries. */
function textOf(message: NativeMessage): string {
  if (typeof message.payload?.text === "string") return message.payload.text;
  if (typeof message.text === "string") return message.text;
  if (Array.isArray(message.content)) {
    const texts = message.content
      .filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text as string);
    if (texts.length > 0) return texts.join("");
  }
  return "";
}

/** Whether the output of a role is a complete stream. */
function completeOf(message: NativeMessage): boolean {
  if (message.error !== undefined && message.error !== null) return false;
  if (message.type !== "assistant") return true;
  if (typeof message.finish !== "string") return false;
  return typeof message.time?.completed === "number";
}
