import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The native message probe, against a stand-in of the runtime.
 *
 * The stand-in answers the five routes of the probe with the raw
 * wire of the fixed protocol of OpenCode 2.3.0: a single object is
 * wrapped in `data`, a list is `{ data: [...], cursor: {...} }` and an
 * error is not wrapped at all. The stand-in checks the body of the
 * creation of a session and refuses it when it is not the shape of the
 * fixed protocol, so that the tool cannot be helped by a stand-in that
 * is too forgiving.
 *
 * These tests prove how the tool behaves. They prove nothing about the
 * native runtime: no native instance, no session of the user, no model
 * and no credential is involved.
 *
 * The scenarios are the ones of
 * `docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`.
 */

const REPO_ROOT = resolve(__dirname, "..", "..");
const PROBE_SCRIPT = join(REPO_ROOT, "scripts", "native-message-probe.mjs");
const BUDGET_MODULE = join(REPO_ROOT, "scripts", "lib", "native-message-probe", "budget.mjs");
const PATHS_MODULE = join(REPO_ROOT, "scripts", "lib", "native-message-probe", "paths.mjs");
const HTTP_MODULE = join(REPO_ROOT, "scripts", "lib", "native-message-probe", "http.mjs");
const APPROVER = "the owner of this project";
const POLICY = [{ action: "*", resource: "*", effect: "deny" }];

/** A value that looks like a credential, built at runtime. */
const FAKE_CREDENTIAL = ["sk", "abcdefghijklmnopqrstuvwx"].join("-");

/**
 * The password of the stand-in, built at runtime.
 *
 * The stand-in does not ask for it, but the tool refuses a run whose
 * environment holds no password at all: the server of OpenCode 2.3.0
 * always asks for one.
 */
const DEFAULT_SERVER_PASSWORD = ["maef", "default", "server", "password", "3a91c4"].join("-");

interface StubRequest {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: unknown;
  /** The header of the authentication, when the client sent one. */
  readonly authorization?: string;
}

interface StubMessage {
  id: string;
  sessionID: string;
  type: "user" | "assistant" | "synthetic";
  time: { created: number; completed?: number };
  payload?: { text: string };
  finish?: string;
  error?: { name: string; message: string };
  content?: unknown[];
}

interface StubSession {
  id: string;
  location: { directory: string };
  model: { providerID: string; id: string };
  permissions: unknown;
  cost: number;
  tokens: { input: number; output: number };
  time: { created: number; updated: number; busy?: number; idle?: number };
  messages: StubMessage[];
  /**
   * The direction of the list of the session.
   *
   * The native runtime takes the direction from the first page and
   * keeps it for every page that follows a cursor: the cursor carries
   * the direction itself, so a page that follows a cursor does not
   * carry an order.
   */
  listOrder: string | null;
  /** The cursors that the stand-in issued, and the place they point at. */
  cursors: Map<string, number>;
}

interface StubMode {
  sessionId: string;
  directory: string;
  providerId: string;
  modelId: string;
  permissions: unknown;
  responseSessionId?: string;
  parentID?: string | null;
  responseDirectory?: string;
  responseModel?: unknown;
  responsePermissions?: unknown;
  omitDataWrapper?: boolean;
  redirectStatus?: number | null;
  delayMs?: number;
  delayOnPromptMs?: number;
  finishReason?: string;
  omitFinish?: boolean;
  cursorLoop?: boolean;
  endlessCursor?: boolean;
  /**
   * The number of extra answers that the session carries after the
   * answer of a prompt. They make the list of the messages longer than
   * one page, so that more than one page really happens.
   */
  extraMessages?: number;
  /**
   * The last page of the list is empty: the runtime hands out a cursor
   * at the end of the list and answers the next page with no message
   * and with no cursor.
   */
  emptyLastPage?: boolean;
  /**
   * The runtime hands out a cursor that it did not issue, so that the
   * next page is refused.
   */
  corruptCursor?: boolean;
  foreignInput?: boolean;
  ackId?: string;
  inputText?: string;
  inputSessionID?: string;
  versionMode?: "stable" | "changing" | "missing";
  busyForever?: boolean;
  credential?: string;
  failListCall?: number | null;
  expectModel?: { providerID: string; id: string } | null;
  strictCreate?: boolean;
  forgetSession?: boolean;
  /** The last answer carries an error, although it also says that it stopped. */
  outputError?: boolean;
  /** The last answer carries neither a finish reason nor a moment of completion. */
  missingCompletion?: boolean;
  /** The last answer was completed before it was created. */
  invalidTime?: boolean;
  /** The answers are not in the order of their creation. */
  outOfOrder?: boolean;
  /** The answers carry the id of another session. */
  conflictingSession?: boolean;
  /** The key of the next message is already in the session before it was sent. */
  earlyNextKey?: boolean;
  /**
   * The server asks for HTTP basic authentication, like the server of
   * OpenCode 2.3.0 does. The name of the user is the one of the
   * runtime: "opencode".
   */
  requireAuth?: { username?: string; password: string } | null;
  /** A synthetic input that the probe did not send reached the session. */
  syntheticInput?: boolean;
  /**
   * The read of the session that comes after the last prompt is late.
   * The count is the number of the reads of the session that follow the
   * first prompt: one for the wait, one before the pages, one after the
   * pages and one for the usage.
   */
  lateFinalUsageAfter?: number;
  /** How long the late read of the session is held back. */
  lateFinalUsageMs?: number;
}

function deepEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * A junction, or null when the environment does not allow one.
 *
 * A case that needs a junction and cannot get one stays open: it is
 * never counted as a pass.
 */
function tryJunction(target: string, link: string): string | null {
  try {
    symlinkSync(target, link, "junction");
    return link;
  } catch {
    return null;
  }
}

/**
 * A stand-in of the native runtime.
 *
 * It answers the five routes of the probe and nothing else. Every
 * answer carries the raw wire of the fixed protocol.
 */
class StubNative {
  readonly requests: StubRequest[] = [];
  readonly rejections: string[][] = [];
  /** The authentication headers that the stand-in saw, in order. */
  readonly authorizations: (string | undefined)[] = [];
  readonly sessions = new Map<string, StubSession>();
  /** The pages that the stand-in handed out, in order. */
  readonly listPages: { next: string | null; ids: string[] }[] = [];
  /** The cursors that the stand-in issued, in order. */
  readonly issuedCursors: string[] = [];
  readonly mode: StubMode;
  private counter = 0;
  private clock = 1_700_000_000_000;
  private listCalls = 0;
  private promptsReceived = 0;
  private sessionGetsAfterPrompt = 0;
  private lateRequest: StubRequest | null = null;
  /** The cursor that points at itself, in the mode of the self loop. */
  private loopCursor: string | null = null;

  constructor(mode: StubMode) {
    this.mode = mode;
  }

  private nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}_${String(this.counter).padStart(4, "0")}`;
  }

  /** The number of requests that a redirect would have forwarded to. */
  get forwarded(): number {
    return this.requests.filter((request) => request.path === "/redirected").length;
  }

  /** How long the answer of one request is held back. */
  delayFor(request: StubRequest): number {
    if (this.lateRequest === request) return this.mode.lateFinalUsageMs ?? 0;
    if (request.path.endsWith("/prompt")) return this.mode.delayOnPromptMs ?? 0;
    return this.mode.delayMs ?? 0;
  }

  handle(request: StubRequest): { status: number; body: unknown; headers?: Record<string, string> } {
    this.requests.push(request);
    const parts = request.path.split("/").filter((part) => part !== "");

    // The server of OpenCode 2.3.0 answers a request without the
    // right basic authentication with `401` and with nothing else.
    const required = this.mode.requireAuth;
    if (required) {
      this.authorizations.push(request.authorization);
      const user = required.username ?? "opencode";
      const expected = `Basic ${Buffer.from(`${user}:${required.password}`, "utf8").toString("base64")}`;
      if (request.authorization !== expected) {
        return { status: 401, body: { _tag: "UnauthorizedError", message: "Authentication required" } };
      }
    }

    if (request.method === "POST" && parts.length === 2 && parts[0] === "api" && parts[1] === "session") {
      return this.createSession(request);
    }
    if (request.method === "GET" && parts.length === 3 && parts[0] === "api" && parts[1] === "session") {
      if (this.promptsReceived > 0) {
        this.sessionGetsAfterPrompt += 1;
        if (
          this.mode.lateFinalUsageAfter !== undefined &&
          this.sessionGetsAfterPrompt === this.mode.lateFinalUsageAfter
        ) {
          this.lateRequest = request;
        }
      }
      const session = this.sessions.get(parts[2]!);
      if (!session) {
        return {
          status: 404,
          body: { _tag: "SessionNotFoundError", sessionID: parts[2], message: "Session not found" },
        };
      }
      return this.answer(200, this.infoOf(session));
    }
    if (request.method === "POST" && parts.length === 4 && parts[0] === "api" && parts[1] === "session" && parts[3] === "prompt") {
      return this.prompt(parts[2]!, request);
    }
    if (request.method === "GET" && parts.length === 5 && parts[0] === "api" && parts[1] === "session" && parts[3] === "message") {
      const session = this.sessions.get(parts[2]!);
      if (!session) {
        return { status: 404, body: { _tag: "SessionNotFoundError", sessionID: parts[2], message: "Session not found" } };
      }
      const message = session.messages.find((entry) => entry.id === parts[4]);
      if (!message) {
        return { status: 404, body: { _tag: "MessageNotFoundError", messageID: parts[4], message: "Message not found" } };
      }
      return this.answer(200, message);
    }
    if (request.method === "GET" && parts.length === 4 && parts[0] === "api" && parts[1] === "session" && parts[3] === "message") {
      return this.listMessages(parts[2]!, request);
    }
    return { status: 404, body: { _tag: "NotFoundError", message: "unknown route" } };
  }

  private createSession(request: StubRequest): { status: number; body: unknown } {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const mode = this.mode;
    if (mode.strictCreate !== false) {
      const problems: string[] = [];
      const keys = Object.keys(body).sort();
      if (keys.join(",") !== "id,location,model,permissions,title") problems.push("the fields of the body");
      if (body["id"] !== mode.sessionId) problems.push("the id of the session");
      const location = body["location"] as { directory?: string } | undefined;
      if (!location || location.directory !== mode.directory) problems.push("the directory of the session");
      const model = body["model"] as Record<string, unknown> | undefined;
      if (!model || typeof model !== "object") {
        problems.push("the model of the session");
      } else {
        if (Object.prototype.hasOwnProperty.call(model, "modelID")) problems.push("the model uses modelID");
        if (Object.keys(model).sort().join(",") !== "id,providerID") problems.push("the fields of the model");
        const expected = mode.expectModel ?? { providerID: mode.providerId, id: mode.modelId };
        if (model["providerID"] !== expected.providerID || model["id"] !== expected.id) {
          problems.push("the value of the model");
        }
      }
      if (!deepEqual(body["permissions"], mode.permissions)) problems.push("the permissions of the session");
      if (problems.length > 0) {
        this.rejections.push(problems);
        return { status: 400, body: { _tag: "BadRequestError", problems } };
      }
    }
    const id = String(body["id"] ?? this.nextId("ses"));
    const session: StubSession = {
      id,
      location: (body["location"] ?? { directory: "" }) as { directory: string },
      model: (body["model"] ?? { providerID: "", id: "" }) as { providerID: string; id: string },
      permissions: body["permissions"] ?? null,
      cost: 0.01,
      tokens: { input: 12, output: 4 },
      time: { created: this.clock, updated: this.clock },
      messages: [],
      listOrder: null,
      cursors: new Map<string, number>(),
    };
    this.sessions.set(id, session);
    if (mode.forgetSession === true) this.sessions.delete(id);
    return this.answer(200, this.infoOf(session));
  }

  private prompt(sessionID: string, request: StubRequest): { status: number; body: unknown; headers?: Record<string, string> } {
    const mode = this.mode;
    if (mode.redirectStatus !== undefined && mode.redirectStatus !== null) {
      return {
        status: mode.redirectStatus,
        body: { _tag: "RedirectError" },
        headers: { location: "http://127.0.0.1:1/redirected" },
      };
    }
    const session = this.sessions.get(sessionID);
    if (!session) {
      return { status: 404, body: { _tag: "SessionNotFoundError", sessionID, message: "Session not found" } };
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const key = String(body["id"] ?? this.nextId("msg"));
    const text = String(body["text"] ?? "");
    this.promptsReceived += 1;
    if (mode.earlyNextKey === true && this.promptsReceived === 1) {
      // The key of the next message is in the session before the probe
      // has sent it.
      session.messages.push({
        id: "msg_maef_probe_test_02",
        sessionID: session.id,
        type: "user",
        time: { created: this.clock },
        payload: { text: "a message that the probe has not sent yet" },
      });
    }
    session.messages.push({
      id: key,
      sessionID: session.id,
      type: "user",
      time: { created: this.clock },
      payload: { text },
    });
    const assistantTool: StubMessage = {
      id: this.nextId("msg"),
      sessionID: session.id,
      type: "assistant",
      time: { created: this.clock + 1 },
      finish: "tool-calls",
      content: [{ type: "tool-call", name: "read" }],
    };
    const assistantText: StubMessage = {
      id: this.nextId("msg"),
      sessionID: session.id,
      type: "assistant",
      time: { created: this.clock + 2 },
      content: [{ type: "text", text: "MAEF_PROBE_ECHO" }],
    };
    if (mode.omitFinish !== true) assistantText.finish = mode.finishReason ?? "stop";
    if (mode.missingCompletion === true) {
      // The last answer carries neither a finish reason nor a moment of
      // completion.
      delete assistantText.finish;
    }
    if (mode.outputError === true) {
      // The last answer says that it stopped and carries an error.
      assistantText.error = { name: "ProviderError", message: "the model answered with an error" };
    }
    if (mode.invalidTime === true) {
      assistantText.time.completed = assistantText.time.created - 1;
    }
    if (mode.outOfOrder === true) {
      assistantText.time.created = assistantTool.time.created - 1;
    }
    if (mode.conflictingSession === true) {
      assistantTool.sessionID = "ses_another_one_0001";
      assistantText.sessionID = "ses_another_one_0001";
    }
    session.messages.push(assistantTool);
    session.messages.push(assistantText);
    // Extra answers make the list of the messages longer than one page.
    for (let index = 0; index < (mode.extraMessages ?? 0); index += 1) {
      session.messages.push({
        id: this.nextId("msg"),
        sessionID: session.id,
        type: "assistant",
        time: { created: this.clock + 3 + index },
        finish: "stop",
        content: [{ type: "text", text: `MAEF_PROBE_FILLER_${index + 1}` }],
      });
    }
    if (mode.foreignInput === true) {
      session.messages.push({
        id: "msg_foreign_0001",
        sessionID: session.id,
        type: "user",
        time: { created: this.clock + 2 },
        payload: { text: "a message that the probe did not send" },
      });
    }
    if (mode.syntheticInput === true) {
      session.messages.push({
        id: "msg_synthetic_0001",
        sessionID: session.id,
        type: "synthetic",
        time: { created: this.clock + 2 },
        payload: { text: "a synthetic input that the probe did not send" },
      });
    }
    session.time.busy = this.clock;
    session.time.idle = this.clock + 2;
    session.time.updated = this.clock + 2;
    this.clock += 10;
    const ack = {
      id: mode.ackId ?? key,
      sessionID: session.id,
      type: "user",
      time: { created: this.clock },
      payload: { text },
      ...(mode.credential ? { note: mode.credential } : {}),
    };
    return this.answer(200, ack);
  }

  /**
   * A cursor of the runtime.
   *
   * The cursor is an opaque token: it carries no part of the id of a
   * message, so that a caller cannot guess where a page starts. The
   * place it points at is kept by the stand-in itself.
   */
  private issueCursor(session: StubSession, at: number): string {
    const token = `cur_${randomBytes(16).toString("hex")}`;
    session.cursors.set(token, at);
    this.issuedCursors.push(token);
    return token;
  }

  /** The messages of a session, in the order of the runtime. */
  messagesOf(sessionID: string): StubMessage[] {
    return this.sessions.get(sessionID)?.messages ?? [];
  }

  private listMessages(sessionID: string, request: StubRequest): { status: number; body: unknown } {
    const mode = this.mode;
    this.listCalls += 1;
    if (mode.failListCall !== undefined && mode.failListCall !== null && this.listCalls === mode.failListCall) {
      return { status: 500, body: { _tag: "InternalServerError", message: "the page could not be read" } };
    }
    const session = this.sessions.get(sessionID);
    if (!session) {
      return { status: 404, body: { _tag: "SessionNotFoundError", sessionID, message: "Session not found" } };
    }
    const limit = Number(request.query.get("limit") ?? "20");
    const order = request.query.get("order");
    const cursor = request.query.get("cursor");

    // The native handler of 2.3.0 refuses a request that carries a
    // cursor and an order at the same time: the cursor carries the
    // order itself, so the two of them may not be combined.
    if (cursor !== null && order !== null) {
      return {
        status: 400,
        body: { _tag: "BadRequestError", message: "Cursor cannot be combined with order" },
      };
    }

    // The direction of the list is the one of the first page. A page
    // that follows a cursor carries no order and does not fall back to
    // another direction.
    if (cursor === null) {
      session.listOrder = order ?? "desc";
    }
    const direction = session.listOrder ?? "desc";

    if (mode.endlessCursor === true) {
      const token = this.issueCursor(session, session.messages.length);
      this.listPages.push({ next: token, ids: [] });
      return this.answer(200, [], { next: token });
    }
    if (mode.cursorLoop === true) {
      const token = this.loopCursor ?? (this.loopCursor = this.issueCursor(session, 0));
      this.listPages.push({ next: token, ids: [] });
      return this.answer(200, [], { next: token });
    }

    let start = 0;
    if (cursor !== null) {
      const known = session.cursors.get(cursor);
      if (known === undefined) {
        // A cursor that the runtime did not issue is refused, and the
        // stand-in does not fall back to the first page.
        this.listPages.push({ next: null, ids: [] });
        return {
          status: 400,
          body: { _tag: "BadRequestError", message: "Cursor not found" },
        };
      }
      start = known;
    }

    const served = direction === "desc" ? [...session.messages].reverse() : session.messages;
    const page = served.slice(start, start + limit);
    const end = start + page.length;
    const more = end < served.length;
    const ids = page.map((entry) => entry.id);
    let next: string | null = null;
    if (more || (mode.emptyLastPage === true && page.length > 0)) {
      next = mode.corruptCursor === true ? "cur_0000000000000000" : this.issueCursor(session, end);
    }
    this.listPages.push({ next, ids });
    if (next === null) return this.answer(200, page);
    return this.answer(200, page, { next });
  }

  /** The raw wire of an answer: a single object is wrapped in `data`. */
  private answer(status: number, value: unknown, cursor?: { next: string }): { status: number; body: unknown } {
    if (this.mode.omitDataWrapper === true) {
      return { status, body: value };
    }
    if (Array.isArray(value)) {
      return { status, body: { data: value, ...(cursor ? { cursor } : {}) } };
    }
    return { status, body: { data: value } };
  }

  private infoOf(session: StubSession) {
    const mode = this.mode;
    const time = { ...session.time };
    if (mode.versionMode === "missing") {
      delete (time as { updated?: number }).updated;
    } else if (mode.versionMode === "changing") {
      time.updated = this.clock + this.requests.length;
    }
    if (mode.busyForever === true) {
      time.busy = this.clock + 1;
      delete time.idle;
    }
    return {
      id: mode.responseSessionId ?? session.id,
      ...(mode.parentID === undefined ? {} : { parentID: mode.parentID }),
      location: { directory: mode.responseDirectory ?? session.location.directory },
      model: mode.responseModel ?? session.model,
      permissions: mode.responsePermissions ?? session.permissions,
      cost: session.cost,
      tokens: session.tokens,
      time,
    };
  }
}

let workspace: string;
let projectRoot: string;
let stub: StubNative;
let server: Server;
let baseUrl: string;

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "maef-native-probe-"));
  projectRoot = join(workspace, "project");
  mkdirSync(projectRoot, { recursive: true });
  stub = new StubNative({
    sessionId: "ses_maefprobe00000001",
    directory: "",
    providerId: "stub-provider",
    modelId: "stub-model",
    permissions: POLICY,
  });
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(chunk as Buffer));
    request.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: unknown = null;
      try {
        body = raw === "" ? null : JSON.parse(raw);
      } catch {
        body = raw;
      }
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const probe = {
        method: request.method ?? "GET",
        path: url.pathname,
        query: url.searchParams,
        body,
        authorization: request.headers.authorization,
      };
      const answer = stub.handle(probe);
      const delay = stub.delayFor(probe);
      const send = () => {
        response.writeHead(answer.status, {
          "content-type": "application/json",
          ...(answer.headers ?? {}),
        });
        response.end(JSON.stringify(answer.body));
      };
      if (delay > 0) setTimeout(send, delay);
      else send();
    });
  });
  await new Promise<void>((resolveServer) => server.listen(0, "127.0.0.1", resolveServer));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolveServer) => server.close(() => resolveServer()));
  rmSync(workspace, { recursive: true, force: true });
});

/** A JSON text whose keys are sorted, so that a digest is stable. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

/** The digest that binds a manifest: an independent implementation of the contract. */
function digestOf(raw: Record<string, unknown>): string {
  const copy = { ...raw };
  const approval = { ...(raw["approval"] as Record<string, unknown>) };
  delete approval["status"];
  delete approval["digest"];
  copy["approval"] = approval;
  return createHash("sha256").update(canonicalJson(copy), "utf8").digest("hex");
}

interface ManifestOptions {
  readonly runId?: string;
  readonly stageId?: string;
  readonly sessionId?: string;
  readonly providerId?: string;
  readonly modelId?: string;
  readonly promptCount?: number;
  readonly approval?: Record<string, unknown>;
  readonly approvalLimits?: { sessions: number; prompts: number; wall_clock_ms: number };
  readonly budget?: Record<string, unknown>;
  readonly permissions?: unknown;
  readonly baseUrl?: string;
  readonly targetUrl?: string;
  readonly projectRoot?: string;
  readonly wallClockMs?: number;
  readonly extra?: Record<string, unknown>;
  readonly breakDigest?: boolean;
}

function buildManifest(options: ManifestOptions = {}): Record<string, unknown> {
  const runId = options.runId ?? "probe-test-01";
  const stageId = options.stageId ?? `stage-${runId}`;
  const sessionId = options.sessionId ?? "ses_maefprobe00000001";
  const providerId = options.providerId ?? "stub-provider";
  const modelId = options.modelId ?? "stub-model";
  const promptCount = options.promptCount ?? 2;
  const address = options.baseUrl ?? baseUrl;
  const prompts = Array.from({ length: promptCount }, (_entry, index) => ({
    message_key: `msg_maef_probe_test_${String(index + 1).padStart(2, "0")}`,
    text: `Reply with exactly MAEF_PROBE_ECHO_${index + 1} and nothing else.`,
  }));
  const manifest: Record<string, unknown> = {
    schema_version: "0.3.0",
    run_id: runId,
    stage_id: stageId,
    instance: {
      executable: "opencode",
      version: "2.3.0",
      run_root: `build/native-message-probe/${runId}`,
      data_home: `build/native-message-probe/${runId}/data`,
      config_dir: `build/native-message-probe/${runId}/config`,
      port: 0,
    },
    session: {
      directory: `build/native-message-probe/${runId}/workspace`,
      title: "maef native message probe",
      session_id: sessionId,
    },
    provider: { provider_id: providerId, model_id: modelId },
    prompts,
    permissions: options.permissions ?? { ruleset: POLICY },
    budget: options.budget ?? { sessions: 1, prompts: 2, wall_clock_ms: options.wallClockMs ?? 600000 },
    network: { base_url: address },
    approval: {
      status: "approved",
      approved_by: APPROVER,
      scope: "one isolated native message probe",
      approved_at: "2026-11-17T00:00:00.000Z",
      expires_at: "2099-01-01T00:00:00.000Z",
      stage_id: stageId,
      limits: options.approvalLimits ?? { sessions: 1, prompts: 2, wall_clock_ms: options.wallClockMs ?? 600000 },
      target: { base_url: options.targetUrl ?? address, project_root: options.projectRoot ?? projectRoot },
      digest: "",
      ...(options.approval ?? {}),
    },
    ...(options.extra ?? {}),
  };
  manifest["approval"] = { ...(manifest["approval"] as Record<string, unknown>) };
  (manifest["approval"] as Record<string, unknown>)["digest"] = options.breakDigest === true
    ? "0".repeat(64)
    : digestOf(manifest);
  return manifest;
}

function writeManifest(options: ManifestOptions = {}): string {
  const manifest = buildManifest(options);
  const runId = String(manifest["run_id"]);
  const path = join(workspace, `manifest-${runId}.json`);
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return path;
}

/** The directory that the tool will send for the session. */
function expectedDirectory(runId = "probe-test-01"): string {
  return resolve(projectRoot, "build", "native-message-probe", runId, "workspace");
}

async function runProbeTool(
  args: string[],
  env?: Record<string, string | undefined>,
): Promise<{ status: number; stdout: string; stderr: string }> {
  const childEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") childEnv[key] = value;
  }
  // A real run of the tool talks to a server that asks for a password,
  // so the environment of the tool carries one. A case that needs
  // another one names it; a case that needs none removes it.
  if (childEnv["OPENCODE_PASSWORD"] === undefined && childEnv["OPENCODE_SERVER_PASSWORD"] === undefined) {
    childEnv["OPENCODE_PASSWORD"] = DEFAULT_SERVER_PASSWORD;
  }
  for (const [key, value] of Object.entries(env ?? {})) {
    if (value === undefined) delete childEnv[key];
    else childEnv[key] = value;
  }
  const child = spawn(process.execPath, [PROBE_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    windowsHide: true,
    env: childEnv,
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const status = await new Promise<number>((resolveExit) => {
    child.on("exit", (code) => resolveExit(code ?? -1));
  });
  return { status, stdout, stderr };
}

/** The arguments of a real run against the stand-in. */
function executeArgs(manifestPath: string, extra: string[] = []): string[] {
  return [
    "--manifest",
    manifestPath,
    "--mode",
    "execute",
    "--approved-by",
    APPROVER,
    "--project-root",
    projectRoot,
    ...extra,
  ];
}

/** The evidence that the tool wrote. */
function readEvidence(runId = "probe-test-01"): Record<string, unknown> {
  const path = join(projectRoot, "build", "native-message-probe", runId, "evidence.json");
  if (!existsSync(path)) throw new Error("the tool wrote no evidence");
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

/** The ledger of the probe. */
function readLedger(): Record<string, unknown> {
  const path = join(projectRoot, "build", "native-message-probe", "budget.json");
  if (!existsSync(path)) throw new Error("the tool wrote no ledger");
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

/** The number of requests that reached the stand-in on the prompt route. */
function promptRequests(): StubRequest[] {
  return stub.requests.filter((request) => request.path.endsWith("/prompt"));
}

/** Give the stand-in the directory that the tool will send. */
function prepareStub(mode: Partial<StubMode> = {}, runId = "probe-test-01"): void {
  const merged: StubMode = {
    sessionId: "ses_maefprobe00000001",
    directory: expectedDirectory(runId),
    providerId: "stub-provider",
    modelId: "stub-model",
    permissions: POLICY,
    ...mode,
  };
  stub = new StubNative(merged);
}

describe("the dry run of the probe", () => {
  it("prints the plan and touches nothing", async () => {
    const manifest = writeManifest();
    const result = await runProbeTool(["--manifest", manifest, "--json", "--project-root", projectRoot]);
    expect(result.status).toBe(0);
    const plan = JSON.parse(result.stdout) as {
      mode: string;
      approved: boolean;
      steps: { id: string; network: string | null; owner?: string }[];
      openDecisions: string[];
      notDone: string[];
    };
    expect(plan.mode).toBe("dry-run");
    expect(plan.approved).toBe(true);
    expect(plan.steps.map((step) => step.id)).toContain("create-session");
    expect(plan.steps.map((step) => step.id)).toContain("send-msg_maef_probe_test_01");
    // The lifecycle belongs to the caller, the tool does not claim it.
    expect(plan.steps.find((step) => step.id === "external-lifecycle")?.owner).toBe("the caller of the tool");
    expect(plan.steps.find((step) => step.id === "external-stop")?.owner).toBe("the caller of the tool");
    expect(plan.openDecisions.join(" ")).toContain("approval");
    // No request was sent and no file was written.
    expect(stub.requests).toHaveLength(0);
    expect(existsSync(join(projectRoot, "build", "native-message-probe"))).toBe(false);
  });

  it("prints the digest that binds a manifest and approves nothing", async () => {
    const manifest = writeManifest();
    const result = await runProbeTool(["--manifest", manifest, "--print-digest"]);
    expect(result.status).toBe(0);
    const digest = result.stdout.trim();
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).toBe(digestOf(buildManifest()));
  });

  it("refuses a manifest with a field that the contract does not name", async () => {
    const manifest = writeManifest({ extra: { unknown_field: true } });
    const result = await runProbeTool(["--manifest", manifest]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("unknown_field");
    expect(stub.requests).toHaveLength(0);
  });

  it("refuses a manifest whose budget is above the ceiling of the probe", async () => {
    const manifest = writeManifest({ budget: { sessions: 1, prompts: 5, wall_clock_ms: 600000 } });
    const result = await runProbeTool(["--manifest", manifest]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("ceiling");
    expect(stub.requests).toHaveLength(0);
  });

  it("refuses a manifest that does not talk to the loopback interface", async () => {
    const manifest = writeManifest({ baseUrl: "http://example.invalid:8080" });
    const result = await runProbeTool(["--manifest", manifest]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("loopback");
    expect(stub.requests).toHaveLength(0);
  });

  it("refuses a manifest whose permission policy is not the complete default deny policy", async () => {
    const manifest = writeManifest({ permissions: { ruleset: [{ action: "*", resource: "*", effect: "allow" }] } });
    const result = await runProbeTool(["--manifest", manifest]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("default deny policy");
    expect(stub.requests).toHaveLength(0);
  });

  it("refuses a manifest whose permission policy is only a part of the default deny policy", async () => {
    const manifest = writeManifest({ permissions: { ruleset: [{ action: "read", resource: "*", effect: "deny" }] } });
    const result = await runProbeTool(["--manifest", manifest]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("default deny policy");
    expect(stub.requests).toHaveLength(0);
  });

  it("refuses a manifest whose message key does not start with msg_", async () => {
    const manifest = writeManifest();
    const parsed = JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown>;
    (parsed["prompts"] as { message_key: string }[])[0]!.message_key = "key_without_prefix";
    writeFileSync(manifest, JSON.stringify(parsed, null, 2), "utf8");
    const result = await runProbeTool(["--manifest", manifest]);
    expect(result.status).toBe(2);
    expect(stub.requests).toHaveLength(0);
  });
});

describe("T1: the read back of the session happens before the first prompt", () => {
  it("T1-1 sends no prompt when the id of the session does not match", async () => {
    prepareStub({ responseSessionId: "ses_someother0000001" });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(0);
    const evidence = readEvidence() as { session: { identity_ok: boolean }; refusals: string[] };
    expect(evidence.session.identity_ok).toBe(false);
    expect(evidence.refusals.join(" ")).toContain("id");
  });

  it("T1-2 sends no prompt when the session is not a top level session", async () => {
    prepareStub({ parentID: "ses_parent00000000001" });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(0);
    const evidence = readEvidence() as { session: { top_level: boolean } };
    expect(evidence.session.top_level).toBe(false);
  });

  it("T1-3 sends no prompt when the directory of the session does not match", async () => {
    prepareStub({ responseDirectory: "C:\\somewhere\\else" });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(0);
    const evidence = readEvidence() as { session: { directory_ok: boolean } };
    expect(evidence.session.directory_ok).toBe(false);
  });

  it("T1-4 sends no prompt when the model of the session does not match", async () => {
    prepareStub({ responseModel: { providerID: "stub-provider", id: "another-model" } });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(0);
    const evidence = readEvidence() as { session: { model_ok: boolean } };
    expect(evidence.session.model_ok).toBe(false);
  });

  it("T1-5 sends no prompt when the stored policy is not the complete default deny policy", async () => {
    prepareStub({ responsePermissions: [{ action: "read", resource: "*", effect: "deny" }] });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(0);
    const evidence = readEvidence() as { session: { permissions_ok: boolean } };
    expect(evidence.session.permissions_ok).toBe(false);
  });

  it("T1-6 refuses a manifest whose policy is not the complete default deny policy", async () => {
    const manifest = writeManifest({ permissions: { ruleset: [{ action: "*", resource: "*", effect: "ask" }] } });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(2);
    expect(stub.requests).toHaveLength(0);
  });

  it("T1-7 stops when the runtime refuses the creation of the session", async () => {
    prepareStub({ expectModel: { providerID: "another-provider", id: "another-model" } });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(0);
    // The stand-in really refused the body that the tool sent.
    expect(stub.rejections.length).toBeGreaterThan(0);
    expect(stub.rejections[0]!.join(" ")).toContain("model");
  });
});

describe("T2: one ledger, one stage, the smallest limit", () => {
  it("T2-1 refuses a plan that sends more prompts than the approval allows", async () => {
    prepareStub();
    const manifest = writeManifest({ approvalLimits: { sessions: 1, prompts: 1, wall_clock_ms: 600000 } });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(result.stderr).toContain("limit");
  });

  it("T2-2 does not let a ledger that claims 99 raise the limit of the probe", async () => {
    prepareStub();
    const area = join(projectRoot, "build", "native-message-probe");
    mkdirSync(area, { recursive: true });
    writeFileSync(
      join(area, "budget.json"),
      `${JSON.stringify(
        {
          schemaVersion: 3,
          projectRoot: projectRoot,
          createdAt: "2026-11-17T00:00:00.000Z",
          updatedAt: "2026-11-17T00:00:00.000Z",
          stages: {
            "stage-probe-test-01": {
              stageId: "stage-probe-test-01",
              limits: { session: 99, prompt: 99 },
              createdAt: "2026-11-17T00:00:00.000Z",
              updatedAt: "2026-11-17T00:00:00.000Z",
              entries: [{ unit: "prompt", runId: "an-earlier-run", purpose: "x", used: true, at: "2026-11-17T00:00:00.000Z" }],
              sessions: [],
            },
          },
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    // The limit of the code is two prompts; the ledger may not raise it.
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(result.stderr).toContain("limit");
  });

  it("T2-3 refuses the argument that would move the ledger", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(
      executeArgs(manifest, ["--ledger", join(workspace, "other-ledger.json")]),
    );
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(existsSync(join(workspace, "other-ledger.json"))).toBe(false);
    expect(existsSync(join(projectRoot, "build", "native-message-probe", "budget.json"))).toBe(false);
  });

  it("T2-4 does not reset the budget of a stage when the run id changes", async () => {
    prepareStub();
    const first = writeManifest({ runId: "probe-test-01", stageId: "stage-shared" });
    const firstResult = await runProbeTool(executeArgs(first));
    expect(firstResult.status).toBe(0);
    prepareStub();
    const second = writeManifest({ runId: "probe-test-02", stageId: "stage-shared" });
    const secondResult = await runProbeTool(executeArgs(second));
    expect(secondResult.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    const ledger = readLedger() as { stages: Record<string, { entries: unknown[] }> };
    expect(ledger.stages["stage-shared"]!.entries.length).toBe(3);
  });

  it("T2-5 initializes the ledger and the marker on the first run", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    expect(existsSync(join(projectRoot, "build", "native-message-probe", "budget.json"))).toBe(true);
    expect(existsSync(join(projectRoot, "build", "native-message-probe", "budget.initialized.json"))).toBe(true);
  });

  it("T2-6 fails closed when the ledger is gone after its initialization", async () => {
    prepareStub();
    const area = join(projectRoot, "build", "native-message-probe");
    mkdirSync(area, { recursive: true });
    writeFileSync(join(area, "budget.initialized.json"), `${JSON.stringify({ schemaVersion: 2 })}\n`, "utf8");
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(result.stderr).toContain("missing");
  });

  it("T2-7 fails closed when the ledger is corrupt", async () => {
    prepareStub();
    const area = join(projectRoot, "build", "native-message-probe");
    mkdirSync(area, { recursive: true });
    writeFileSync(join(area, "budget.json"), "{ this is not json", "utf8");
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(result.stderr).toContain("corrupt");
  });

  it("T2-8 lets only one of two processes spend the budget of the stage", async () => {
    prepareStub();
    const first = writeManifest({ runId: "probe-race-01", stageId: "stage-race", promptCount: 1 });
    const second = writeManifest({ runId: "probe-race-02", stageId: "stage-race", promptCount: 1 });
    const [a, b] = await Promise.all([
      runProbeTool(executeArgs(first)),
      runProbeTool(executeArgs(second)),
    ]);
    const successes = [a, b].filter((entry) => entry.status === 0).length;
    expect(successes).toBeLessThanOrEqual(1);
    const ledger = readLedger() as {
      stages: Record<string, { limits: { session: number; prompt: number }; entries: { unit: string }[] }>;
    };
    const stage = ledger.stages["stage-race"]!;
    expect(stage.limits.session).toBe(1);
    expect(stage.entries.filter((entry) => entry.unit === "session").length).toBeLessThanOrEqual(1);
    expect(stage.entries.filter((entry) => entry.unit === "prompt").length).toBeLessThanOrEqual(2);
  });

  it("T2-9 writes the reservation before the first request", async () => {
    prepareStub();
    const ledgerPath = join(projectRoot, "build", "native-message-probe", "budget.json");
    let ledgerAtFirstRequest: string | null = null;
    const manifest = writeManifest();
    const original = stub.handle.bind(stub);
    stub.handle = (request) => {
      if (ledgerAtFirstRequest === null && request.path.endsWith("/prompt")) {
        ledgerAtFirstRequest = existsSync(ledgerPath) ? readFileSync(ledgerPath, "utf8") : "";
      }
      return original(request);
    };
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    expect(ledgerAtFirstRequest).not.toBeNull();
    const ledger = JSON.parse(String(ledgerAtFirstRequest)) as { stages: Record<string, { entries: unknown[] }> };
    expect(ledger.stages["stage-probe-test-01"]!.entries.length).toBe(3);
  });

  it("T2-10 fails closed when the ledger cannot be written", async () => {
    const budget = (await import(pathToFileURL(BUDGET_MODULE).href)) as {
      writeLedgerAtomic: (path: string, ledger: unknown) => unknown;
      ProbeBudgetError: new (code: string, message: string) => Error;
    };
    const file = join(workspace, "not-a-directory");
    writeFileSync(file, "x", "utf8");
    expect(() => budget.writeLedgerAtomic(join(file, "ledger.json"), { schemaVersion: 2 })).toThrowError(
      /could not be written/,
    );
  });

  it("T2-11 keeps the reservation of a run that was killed", async () => {
    prepareStub({ delayOnPromptMs: 8000 });
    const manifest = writeManifest({ runId: "probe-crash-01", stageId: "stage-crash" });
    const ledgerPath = join(projectRoot, "build", "native-message-probe", "budget.json");
    const child = spawn(process.execPath, [PROBE_SCRIPT, ...executeArgs(manifest)], {
      cwd: REPO_ROOT,
      windowsHide: true,
      // The tool refuses a run whose environment holds no password of
      // the server, so the child needs one.
      env: { ...process.env, OPENCODE_PASSWORD: DEFAULT_SERVER_PASSWORD },
    });
    // The listener is attached before anything can end the child, so
    // that the wait below cannot miss the end of the process.
    const exited = new Promise<void>((resolveExit) => {
      child.on("exit", () => resolveExit());
    });
    const until = Date.now() + 15000;
    while (!existsSync(ledgerPath) && Date.now() < until) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
    expect(existsSync(ledgerPath)).toBe(true);
    child.kill("SIGKILL");
    await exited;
    // The reservation of the killed run is still spent.
    const ledger = readLedger() as {
      stages: Record<string, { entries: { unit: string; used: boolean }[] }>;
    };
    const stage = ledger.stages["stage-crash"]!;
    expect(stage.entries.filter((entry) => entry.unit === "session")).toHaveLength(1);
    expect(stage.entries.filter((entry) => entry.unit === "prompt")).toHaveLength(2);
    // The next run of the same stage is refused: a crash buys no budget.
    prepareStub();
    const second = writeManifest({ runId: "probe-crash-02", stageId: "stage-crash" });
    const result = await runProbeTool(executeArgs(second));
    expect(result.status).toBe(3);
  });

  it("T2-12 refuses the same approval in another project root and writes no ledger there", async () => {
    prepareStub();
    const manifest = writeManifest();
    const first = await runProbeTool(executeArgs(manifest));
    expect(first.status).toBe(0);

    const otherRoot = join(workspace, "other-project");
    mkdirSync(otherRoot, { recursive: true });
    prepareStub();
    const second = await runProbeTool([
      "--manifest",
      manifest,
      "--mode",
      "execute",
      "--approved-by",
      APPROVER,
      "--project-root",
      otherRoot,
    ]);
    expect(second.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(existsSync(join(otherRoot, "build", "native-message-probe", "budget.json"))).toBe(false);
    expect(second.stderr).toContain("project root");
  });
});

describe("T3: the approval binds the manifest and the target", () => {
  it("T3-1 refuses a run that names no approver", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool([
      "--manifest",
      manifest,
      "--mode",
      "execute",
      "--project-root",
      projectRoot,
    ]);
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(existsSync(join(projectRoot, "build", "native-message-probe", "budget.json"))).toBe(false);
  });

  it("T3-2 refuses a run that names another approver", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool([
      "--manifest",
      manifest,
      "--mode",
      "execute",
      "--approved-by",
      "somebody else",
      "--project-root",
      projectRoot,
    ]);
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
  });

  it("T3-3 refuses a manifest that was changed after it was frozen", async () => {
    prepareStub();
    const manifest = writeManifest({ breakDigest: true });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("digest");
    expect(stub.requests).toHaveLength(0);
  });

  it("T3-4 refuses an approval that is expired or carries an impossible date", async () => {
    prepareStub();
    const expired = writeManifest({
      approval: { approved_at: "2020-01-01T00:00:00.000Z", expires_at: "2020-01-02T00:00:00.000Z" },
    });
    const expiredResult = await runProbeTool(executeArgs(expired));
    expect(expiredResult.status).toBe(3);
    expect(stub.requests).toHaveLength(0);

    prepareStub();
    const broken = writeManifest({ approval: { approved_at: "the day before yesterday" } });
    const brokenResult = await runProbeTool(executeArgs(broken));
    expect(brokenResult.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
  });

  it("T3-5 refuses the arguments that would change the target of the run", async () => {
    prepareStub();
    const manifest = writeManifest();
    for (const argument of ["--base-url", "--run-root", "--evidence"]) {
      const result = await runProbeTool(executeArgs(manifest, [argument, join(workspace, "somewhere")]));
      expect(result.status).toBe(3);
      expect(stub.requests).toHaveLength(0);
    }
  });

  it("T3-6 refuses a run root that leaves the area through a junction", async () => {
    prepareStub();
    const area = join(projectRoot, "build", "native-message-probe");
    const outside = join(workspace, "outside");
    mkdirSync(area, { recursive: true });
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, join(area, "probe-test-01"), "junction");
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(result.stderr).toContain("area");
  });

  it("T3-7 refuses a run whose area is a junction", async (ctx) => {
    prepareStub();
    const outside = join(workspace, "outside-area");
    mkdirSync(outside, { recursive: true });
    mkdirSync(join(projectRoot, "build"), { recursive: true });
    const link = tryJunction(outside, join(projectRoot, "build", "native-message-probe"));
    if (link === null) {
      // The environment does not allow a junction here. The case stays
      // open; it is not counted as a pass.
      ctx.skip();
      return;
    }
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(existsSync(join(projectRoot, "build", "native-message-probe", "budget.json"))).toBe(false);
    expect(result.stderr).toContain("area");
  });

  it("T3-8 refuses a run whose build directory is a junction", async (ctx) => {
    prepareStub();
    const outside = join(workspace, "outside-build");
    mkdirSync(outside, { recursive: true });
    const link = tryJunction(outside, join(projectRoot, "build"));
    if (link === null) {
      // The environment does not allow a junction here. The case stays
      // open; it is not counted as a pass.
      ctx.skip();
      return;
    }
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(existsSync(join(outside, "native-message-probe", "budget.json"))).toBe(false);
    expect(result.stderr).toContain("area");
  });

  it("T3-9 refuses a target that is on another volume", async () => {
    const paths = (await import(pathToFileURL(PATHS_MODULE).href)) as {
      isInside: (candidate: string, parent: string) => boolean;
      assertInsideProject: (args: { projectRoot: string; target: string }) => unknown;
    };
    // The relative path of two paths on different volumes is an
    // absolute path, and an absolute path is never inside a parent.
    expect(paths.isInside("D:\\somewhere\\else", "C:\\project")).toBe(false);
    expect(() => paths.assertInsideProject({ projectRoot: "C:\\project", target: "D:\\somewhere\\else" })).toThrow();
  });

  it("T3-10 refuses a project root that the approval does not bind", async () => {
    prepareStub();
    const otherRoot = join(workspace, "another-project");
    mkdirSync(otherRoot, { recursive: true });
    const manifest = writeManifest();
    const result = await runProbeTool([
      "--manifest",
      manifest,
      "--mode",
      "execute",
      "--approved-by",
      APPROVER,
      "--project-root",
      otherRoot,
    ]);
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
    expect(existsSync(join(otherRoot, "build"))).toBe(false);
    expect(result.stderr).toContain("project root");
  });
});

describe("T4: the target of the requests", () => {
  it("T4-1 does not follow a 307", async () => {
    prepareStub({ redirectStatus: 307 });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(stub.forwarded).toBe(0);
    expect(promptRequests()).toHaveLength(1);
  });

  it("T4-2 does not follow a 308", async () => {
    prepareStub({ redirectStatus: 308 });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(stub.forwarded).toBe(0);
  });

  it("T4-3 does not follow a 301, a 302 or a 303", async () => {
    for (const status of [301, 302, 303]) {
      const runId = `probe-redirect-${status}`;
      prepareStub({ redirectStatus: status }, runId);
      const manifest = writeManifest({ runId, stageId: `stage-redirect-${status}` });
      const result = await runProbeTool(executeArgs(manifest));
      expect(result.status).toBe(1);
      expect(stub.forwarded).toBe(0);
    }
  });

  it("T4-4 refuses an address that carries user information and never writes it", async () => {
    prepareStub();
    const manifest = writeManifest({ baseUrl: `http://someone:secret@127.0.0.1:1` });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(2);
    expect(result.stdout).not.toContain("someone");
    expect(result.stderr).not.toContain("someone");
    expect(stub.requests).toHaveLength(0);
  });

  it("T4-5 refuses a scheme that is not http, a path and a query", async () => {
    prepareStub();
    const wrongScheme = writeManifest({ baseUrl: "ftp://127.0.0.1:21" });
    const schemeResult = await runProbeTool(executeArgs(wrongScheme));
    expect(schemeResult.status).toBe(2);
    expect(stub.requests).toHaveLength(0);

    prepareStub();
    const withPath = writeManifest({ baseUrl: `${baseUrl}/api` });
    const pathResult = await runProbeTool(executeArgs(withPath));
    expect(pathResult.status).toBe(3);
    expect(stub.requests).toHaveLength(0);

    prepareStub();
    const withQuery = writeManifest({ baseUrl: `${baseUrl}/?x=1` });
    const queryResult = await runProbeTool(executeArgs(withQuery));
    expect(queryResult.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
  });

  it("T4-6 refuses a target that is not the approved origin", async () => {
    prepareStub();
    const manifest = writeManifest({ targetUrl: "http://127.0.0.1:65000" });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
  });
});

describe("U2: the prompts run one after the other", () => {
  it("U2-1 stops when the acknowledgement does not match the message that was sent", async () => {
    prepareStub({ ackId: "msg_another_key_00001" });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as { prompts: { status: string }[] };
    expect(evidence.prompts[0]!.status).toBe("unknown");
  });

  it("U2-2 stops when the input does not read back as it was sent", async () => {
    prepareStub();
    const original = stub.handle.bind(stub);
    stub.handle = (request) => {
      const answer = original(request);
      if (request.method === "GET" && /\/message\/msg_/.test(request.path)) {
        return { status: 200, body: { data: { id: "msg_maef_probe_test_01", sessionID: "ses_maefprobe00000001", type: "user", payload: { text: "something else" } } } };
      }
      return answer;
    };
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
  });

  it("U2-3 stops when the input belongs to another session", async () => {
    prepareStub();
    const original = stub.handle.bind(stub);
    stub.handle = (request) => {
      const answer = original(request);
      if (request.method === "GET" && /\/message\/msg_/.test(request.path)) {
        return { status: 200, body: { data: { id: "msg_maef_probe_test_01", sessionID: "ses_another_one_0001", type: "user", payload: { text: "Reply with exactly MAEF_PROBE_ECHO_1 and nothing else." } } } };
      }
      return answer;
    };
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
  });

  it("U2-4 fails when the turn does not end with the successful finish reason", async () => {
    prepareStub({ finishReason: "length" });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as { prompts: { finish: { reason: string | null; terminal: boolean } }[] };
    expect(evidence.prompts[0]!.finish.reason).toBe("length");
    expect(evidence.prompts[0]!.finish.terminal).toBe(false);
  });

  it("U2-5 waits with a bound when the turn never ends", async () => {
    prepareStub({ busyForever: true });
    const manifest = writeManifest({ wallClockMs: 1500 });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
  });

  it("U2-6 puts the tail of the messages between two observations of the session", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const sessionRoute = `/api/session/ses_maefprobe00000001`;
    const listIndex = stub.requests.findIndex((request) => request.path === `${sessionRoute}/message`);
    const sessionIndexes = stub.requests
      .map((request, index) => (request.path === sessionRoute ? index : -1))
      .filter((index) => index >= 0);
    expect(listIndex).toBeGreaterThan(-1);
    expect(sessionIndexes.some((index) => index < listIndex)).toBe(true);
    expect(sessionIndexes.some((index) => index > listIndex)).toBe(true);
  });

  it("U2-7 fails when the version of the session moves between the two observations", async () => {
    prepareStub({ versionMode: "changing" });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as { prompts: { boundary: { stable: boolean | null } }[] };
    expect(evidence.prompts[0]!.boundary.stable).toBe(false);
  });

  it("U2-8 does not read two missing versions as a proof that nothing changed", async () => {
    prepareStub({ versionMode: "missing" });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as { prompts: { boundary: { stable: boolean | null } }[] };
    expect(evidence.prompts[0]!.boundary.stable).toBeNull();
  });

  it("U2-9 stops when a foreign input reached the session", async () => {
    prepareStub({ foreignInput: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as { prompts: { outputs: { foreign_input: boolean } }[] };
    expect(evidence.prompts[0]!.outputs.foreign_input).toBe(true);
  });

  it("U2-10 stops when the last output carries an error although it says that it stopped", async () => {
    prepareStub({ outputError: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as {
      prompts: { outputs: { complete: boolean; reason: string | null; problems: { code: string }[] } }[];
    };
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
    expect(evidence.prompts[0]!.outputs.reason).toBe("output_error");
    expect(evidence.prompts[0]!.outputs.problems.map((problem) => problem.code)).toContain("output_error");
    expect(evidence.prompts[1]!.status).toBe("not_run");
  });

  it("U2-11 stops when the last output carries no basis of its completion", async () => {
    prepareStub({ missingCompletion: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as {
      prompts: { outputs: { complete: boolean; reason: string | null; problems: { code: string }[] } }[];
    };
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
    expect(evidence.prompts[0]!.outputs.reason).toBe("missing_completion");
    expect(evidence.prompts[0]!.outputs.problems.map((problem) => problem.code)).toContain("missing_completion");
  });

  it("U2-12 stops when the outputs carry no valid time or are not in order", async () => {
    prepareStub({ invalidTime: true }, "probe-invalid-time");
    const invalid = writeManifest({ runId: "probe-invalid-time", stageId: "stage-invalid-time" });
    const invalidResult = await runProbeTool(executeArgs(invalid));
    expect(invalidResult.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const invalidEvidence = readEvidence("probe-invalid-time") as {
      prompts: { outputs: { reason: string | null; problems: { code: string }[] } }[];
    };
    expect(invalidEvidence.prompts[0]!.outputs.reason).toBe("invalid_time");
    expect(invalidEvidence.prompts[0]!.outputs.problems.map((problem) => problem.code)).toContain("invalid_time");

    prepareStub({ outOfOrder: true }, "probe-out-of-order");
    const unordered = writeManifest({ runId: "probe-out-of-order", stageId: "stage-out-of-order" });
    const unorderedResult = await runProbeTool(executeArgs(unordered));
    expect(unorderedResult.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const unorderedEvidence = readEvidence("probe-out-of-order") as {
      prompts: { outputs: { reason: string | null; problems: { code: string }[] } }[];
    };
    expect(unorderedEvidence.prompts[0]!.outputs.reason).toBe("out_of_order");
    expect(unorderedEvidence.prompts[0]!.outputs.problems.map((problem) => problem.code)).toContain("out_of_order");
  });

  it("U2-13 stops when an output belongs to another session", async () => {
    prepareStub({ conflictingSession: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as {
      prompts: { outputs: { complete: boolean; reason: string | null; problems: { code: string }[] } }[];
    };
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
    expect(evidence.prompts[0]!.outputs.reason).toBe("session_conflict");
    expect(evidence.prompts[0]!.outputs.problems.map((problem) => problem.code)).toContain("session_conflict");
  });

  it("U2-14 stops when the key of the next message is already in the session", async () => {
    prepareStub({ earlyNextKey: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as {
      prompts: { status: string; outputs: { complete: boolean; reason: string | null; early_next_input: boolean } }[];
    };
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
    expect(evidence.prompts[0]!.outputs.early_next_input).toBe(true);
    expect(evidence.prompts[0]!.outputs.reason).toBe("early_next_input");
    expect(evidence.prompts[1]!.status).toBe("not_run");
  });

  it("U2-15 stops when another synthetic input reached the session", async () => {
    prepareStub({ syntheticInput: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    const evidence = readEvidence() as {
      prompts: { outputs: { complete: boolean; reason: string | null; foreign_input: boolean } }[];
    };
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
    expect(evidence.prompts[0]!.outputs.foreign_input).toBe(true);
    expect(evidence.prompts[0]!.outputs.reason).toBe("foreign_input");
  });

  it("U2-16 keeps the two messages in a row and the tool round of the first one", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    expect(promptRequests()).toHaveLength(2);
    const evidence = readEvidence() as {
      prompts: {
        status: string;
        outputs: {
          complete: boolean;
          count: number;
          observations: { finish: string | null; session_checked: boolean | null; content: { tools: string[] } }[];
        };
      }[];
    };
    for (const record of evidence.prompts) {
      expect(record.status).toBe("completed");
      expect(record.outputs.complete).toBe(true);
      expect(record.outputs.count).toBeGreaterThan(0);
    }
    // The first turn holds a tool round, and the tool is named in the
    // observation without its arguments.
    expect(evidence.prompts[0]!.outputs.observations.map((entry) => entry.content.tools).flat()).toContain("read");
    // The stand-in carries a session id, so the attribution was
    // checked and it did not conflict.
    expect(evidence.prompts[0]!.outputs.observations.every((entry) => entry.session_checked === true)).toBe(true);
  });
});

describe("U3: the shape of the protocol", () => {
  it("U3-1 sends the creation of the session in the shape of the fixed protocol", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const creation = stub.requests.find((request) => request.method === "POST" && request.path === "/api/session");
    expect(creation).toBeDefined();
    const body = creation!.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["id", "location", "model", "permissions", "title"]);
    expect(body["model"]).toEqual({ providerID: "stub-provider", id: "stub-model" });
    expect(Object.prototype.hasOwnProperty.call(body, "modelID")).toBe(false);
    expect((body["location"] as { directory: string }).directory).toBe(expectedDirectory());
    expect(body["permissions"]).toEqual(POLICY);
  });

  it("U3-2 refuses a creation that answers without the wrapper of the protocol", async () => {
    prepareStub({ omitDataWrapper: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(0);
  });

  it("U3-3 refuses a read back that answers without the wrapper of the protocol", async () => {
    prepareStub();
    const original = stub.handle.bind(stub);
    stub.handle = (request) => {
      const answer = original(request);
      if (request.method === "GET" && /^\/api\/session\/ses_/.test(request.path)) {
        return { status: 200, body: { id: "ses_maefprobe00000001" } };
      }
      return answer;
    };
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(0);
  });

  it("U3-4 refuses a message that answers without the wrapper of the protocol", async () => {
    prepareStub();
    const original = stub.handle.bind(stub);
    stub.handle = (request) => {
      const answer = original(request);
      if (request.method === "GET" && /\/message\/msg_/.test(request.path)) {
        return { status: 200, body: { id: "msg_maef_probe_test_01" } };
      }
      return answer;
    };
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
  });

  it("U3-5 refuses a prompt that answers without the wrapper of the protocol", async () => {
    prepareStub();
    const original = stub.handle.bind(stub);
    stub.handle = (request) => {
      const answer = original(request);
      if (request.path.endsWith("/prompt")) {
        return { status: 200, body: { id: "msg_maef_probe_test_01" } };
      }
      return answer;
    };
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
  });

  it("U3-6 reads the list with its own shape and does not unwrap an error", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const list = stub.requests.filter((request) => request.path.endsWith("/message"));
    expect(list.length).toBeGreaterThan(1);
    expect(list[0]!.query.get("limit")).toBe("2");
    expect(list[0]!.query.get("order")).toBe("asc");
    expect(list[1]!.query.get("cursor")).toBeTruthy();

    prepareStub({ forgetSession: true }, "probe-missing-01");
    const missing = writeManifest({
      runId: "probe-missing-01",
      stageId: "stage-missing",
    });
    const before = stub.requests.length;
    const missingResult = await runProbeTool(executeArgs(missing));
    expect(missingResult.status).toBe(1);
    // The runtime answered with an error body that carries no data
    // field; the probe neither unwraps it nor sends a message.
    expect(stub.requests.slice(before).filter((request) => request.path.endsWith("/prompt"))).toHaveLength(0);
    expect(stub.requests.length).toBe(before + 2);
  });
});

describe("U4: the evidence", () => {
  it("U4-1 records every prompt of the run", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const evidence = readEvidence() as { prompts: { message_key: string; status: string }[] };
    expect(evidence.prompts).toHaveLength(2);
    expect(evidence.prompts[0]!.status).toBe("completed");
    expect(evidence.prompts[1]!.status).toBe("completed");
  });

  it("U4-2 records the acknowledgement, the input, the outputs and the boundary of every prompt", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const evidence = readEvidence() as {
      prompts: {
        ack: { id: string | null };
        input: { read_back: boolean; text_matches: boolean | null };
        outputs: { complete: boolean; count: number };
        boundary: { stable: boolean | null };
        failures: string[];
      }[];
    };
    for (const record of evidence.prompts) {
      expect(record.ack.id).toMatch(/^msg_/);
      expect(record.input.read_back).toBe(true);
      expect(record.input.text_matches).toBe(true);
      expect(record.outputs.complete).toBe(true);
      expect(record.outputs.count).toBeGreaterThan(0);
      expect(record.boundary.stable).toBe(true);
      expect(record.failures).toHaveLength(0);
    }
  });

  it("U4-3 marks the prompt that was not run", async () => {
    prepareStub({ ackId: "msg_another_key_00001" });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    const evidence = readEvidence() as { prompts: { status: string; not_run_reason: string | null }[] };
    expect(evidence.prompts[1]!.status).toBe("not_run");
    expect(evidence.prompts[1]!.not_run_reason).toBeTruthy();
    expect(promptRequests()).toHaveLength(1);
  });

  it("U4-4 records a page that could not be read and claims no success", async () => {
    prepareStub({ failListCall: 2 });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    const evidence = readEvidence() as {
      prompts: { outputs: { complete: boolean; failed: string | null } }[];
      conclusions: { id: string; level: string }[];
    };
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
    expect(evidence.prompts[0]!.outputs.failed).toBeTruthy();
    const level = evidence.conclusions.find((entry) => entry.id.includes("outputs"))?.level;
    expect(level).toBe("unknown");
  });

  it("U4-5 records a truncated list and claims no success", async () => {
    prepareStub({ endlessCursor: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    const evidence = readEvidence() as { prompts: { outputs: { complete: boolean; truncated: boolean } }[] };
    expect(evidence.prompts[0]!.outputs.truncated).toBe(true);
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
  });

  it("U4-6 records a cursor that points at itself and claims no success", async () => {
    prepareStub({ cursorLoop: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    const evidence = readEvidence() as { prompts: { outputs: { complete: boolean; cursor_loop: boolean } }[] };
    expect(evidence.prompts[0]!.outputs.cursor_loop).toBe(true);
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
  });

  it("U4-7 claims no success when the input is missing or does not match", async () => {
    prepareStub();
    const original = stub.handle.bind(stub);
    stub.handle = (request) => {
      const answer = original(request);
      if (request.method === "GET" && /\/message\/msg_/.test(request.path)) {
        return { status: 404, body: { _tag: "MessageNotFoundError", messageID: "msg_maef_probe_test_01" } };
      }
      return answer;
    };
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    const evidence = readEvidence() as { conclusions: { id: string; level: string }[] };
    const level = evidence.conclusions.find((entry) => entry.id.includes("_input"))?.level;
    expect(level).toBe("unknown");
  });

  it("U4-8 claims no success when there is no answer at all", async () => {
    prepareStub();
    const original = stub.handle.bind(stub);
    stub.handle = (request) => {
      const answer = original(request);
      if (request.method === "GET" && request.path.endsWith("/message")) {
        return { status: 200, body: { data: [], cursor: {} } };
      }
      return answer;
    };
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    const evidence = readEvidence() as { conclusions: { id: string; level: string }[] };
    expect(evidence.conclusions.find((entry) => entry.id.includes("_finish"))?.level).toBe("unknown");
  });

  it("U4-9 never overwrites the body that was sent in the journal", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const journal = JSON.parse(
      readFileSync(
        join(projectRoot, "build", "native-message-probe", "probe-test-01", "journal", "msg_maef_probe_test_01.json"),
        "utf8",
      ),
    ) as { messageKey: string; text: string; status: string };
    expect(journal.messageKey).toBe("msg_maef_probe_test_01");
    expect(journal.text).toBe("Reply with exactly MAEF_PROBE_ECHO_1 and nothing else.");
    expect(journal.status).toBe("completed");
  });

  it("U4-10 keeps the identifiers and the numbers of the usage in the evidence", async () => {
    prepareStub();
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const text = readFileSync(
      join(projectRoot, "build", "native-message-probe", "probe-test-01", "evidence.json"),
      "utf8",
    );
    expect(text).toContain("ses_maefprobe00000001");
    expect(text).toContain("msg_maef_probe_test_01");
    expect(text).toContain("\"input\": 12");
    expect(text).toContain("\"output\": 4");
    expect(text).toContain("0.01");
  });

  it("U4-11 keeps a synthetic secret out of the journal, the evidence and the output", async () => {
    prepareStub({ credential: FAKE_CREDENTIAL });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const runRoot = join(projectRoot, "build", "native-message-probe", "probe-test-01");
    const evidenceText = readFileSync(join(runRoot, "evidence.json"), "utf8");
    const journalText = readFileSync(join(runRoot, "journal", "msg_maef_probe_test_01.json"), "utf8");
    expect(evidenceText).not.toContain(FAKE_CREDENTIAL);
    expect(journalText).not.toContain(FAKE_CREDENTIAL);
    expect(result.stdout).not.toContain(FAKE_CREDENTIAL);
    expect(evidenceText).toContain("[redacted]");
  });

  it("U4-12 writes the reason of a turn that was not legal into the evidence", async () => {
    prepareStub({ outputError: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).not.toBe(0);
    const evidence = readEvidence() as {
      prompts: {
        status: string;
        outputs: {
          complete: boolean;
          reason: string | null;
          problems: { code: string; detail: string }[];
          observations: {
            id: string | null;
            finish: string | null;
            error: { present: boolean; name: string | null };
            created: number | null;
            completed: number | null;
            content: { count: number; kinds: string[]; tools: string[] };
            page: number | null;
            cursor: string | null;
          }[];
        };
      }[];
      conclusions: { id: string; level: string }[];
    };
    const record = evidence.prompts[0]!;
    expect(record.status).toBe("failed");
    expect(record.outputs.complete).toBe(false);
    expect(record.outputs.reason).toBe("output_error");
    expect(record.outputs.problems.map((problem) => problem.code)).toContain("output_error");
    expect(record.outputs.problems.map((problem) => problem.detail).join(" ")).toContain("ProviderError");
    // The facts that the check needs are kept, so that the reason can
    // be looked at again without a new run.
    const last = record.outputs.observations[record.outputs.observations.length - 1]!;
    expect(last.finish).toBe("stop");
    expect(last.error.present).toBe(true);
    expect(last.error.name).toBe("ProviderError");
    expect(last.created).not.toBeNull();
    expect(last.content.count).toBeGreaterThan(0);
    expect(last.content.kinds.length).toBeGreaterThan(0);
    expect(last.page).not.toBeNull();
    // The second message was not run, and the run claims no success.
    expect(evidence.prompts[1]!.status).toBe("not_run");
    expect(evidence.conclusions.find((entry) => entry.id.includes("_outputs"))?.level).toBe("unknown");
  });
});

describe("U5: one absolute deadline for the whole run", () => {
  it("U5-1 ends the run inside the deadline of the manifest", async () => {
    prepareStub({ delayMs: 400, delayOnPromptMs: 400 });
    const manifest = writeManifest({ wallClockMs: 2000 });
    const started = Date.now();
    const result = await runProbeTool(executeArgs(manifest));
    const elapsed = Date.now() - started;
    expect(result.status).toBe(1);
    expect(elapsed).toBeLessThan(6000);
  });

  it("U5-2 sends no request after the deadline", async () => {
    prepareStub({ delayMs: 300 });
    const manifest = writeManifest({ wallClockMs: 1200 });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    const count = stub.requests.length;
    await new Promise((resolveWait) => setTimeout(resolveWait, 600));
    expect(stub.requests.length).toBe(count);
  });

  it("U5-3 keeps the key and the unknown outcome when the send times out", async () => {
    prepareStub({ delayOnPromptMs: 800 });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest, ["--timeout-ms", "150"]));
    expect(result.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    expect((promptRequests()[0]!.body as { id: string }).id).toBe("msg_maef_probe_test_01");
    const evidence = readEvidence() as { prompts: { status: string }[] };
    expect(evidence.prompts[0]!.status).toBe("unknown");
  });

  it("U5-4 does not move the state on with a result that arrives late", async () => {
    prepareStub({ delayOnPromptMs: 800 });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest, ["--timeout-ms", "150"]));
    expect(result.status).toBe(1);
    const evidence = readEvidence() as { prompts: { status: string }[] };
    expect(evidence.prompts[0]!.status).toBe("unknown");
    expect(evidence.prompts[1]?.status ?? "not_run").toBe("not_run");
  });

  it("U5-5 does not reset the budget of a stage when the run is executed again", async () => {
    prepareStub();
    const manifest = writeManifest();
    const first = await runProbeTool(executeArgs(manifest));
    expect(first.status).toBe(0);
    prepareStub();
    const second = await runProbeTool(executeArgs(manifest));
    expect(second.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
  });

  it("U5-6 does not take a late answer for a valid observation", async () => {
    const http = (await import(pathToFileURL(HTTP_MODULE).href)) as {
      requestJson: (args: Record<string, unknown>) => Promise<{
        ok: boolean;
        timedOut: boolean;
        expired: boolean;
      }>;
    };
    let now = 0;
    // The runtime ignores the abort signal and answers after the
    // deadline of the run.
    const answer = {
      status: 200,
      text: async () => {
        now = 11;
        return "{}";
      },
    };
    const result = await http.requestJson({
      baseUrl: "http://127.0.0.1:1",
      method: "GET",
      path: "/api/session/ses_maefprobe00000001",
      deadlineAt: 10,
      clock: () => now,
      fetchImpl: async () => answer,
    });
    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
    expect(result.expired).toBe(true);
  });

  it("U5-7 does not turn a late usage into a completed run", async () => {
    // The reads of the session that follow the first prompt are: the
    // wait of the first message, the read before the pages, the read
    // after the pages, the same three for the second message and the
    // read of the usage. The seventh one is the read of the usage.
    prepareStub({ lateFinalUsageAfter: 7, lateFinalUsageMs: 2500 });
    const manifest = writeManifest({ wallClockMs: 1500 });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).not.toBe(0);
    const evidence = readEvidence() as {
      outcome: string;
      usage: unknown;
      prompts: { status: string }[];
    };
    expect(evidence.outcome).not.toBe("completed");
    expect(evidence.usage).toBeNull();
    // Both messages were finished: the run failed on the read of the
    // usage and not before.
    expect(evidence.prompts[0]!.status).toBe("completed");
    expect(evidence.prompts[1]!.status).toBe("completed");
  });

  it("U5-8 keeps the timeout, the late promise and the rerun of a stage", async () => {
    prepareStub({ delayOnPromptMs: 800 }, "probe-guard-01");
    const manifest = writeManifest({ runId: "probe-guard-01", stageId: "stage-guard" });
    const timedOut = await runProbeTool(executeArgs(manifest, ["--timeout-ms", "150"]));
    expect(timedOut.status).toBe(1);
    expect(promptRequests()).toHaveLength(1);
    expect((promptRequests()[0]!.body as { id: string }).id).toBe("msg_maef_probe_test_01");
    const guardEvidence = readEvidence("probe-guard-01") as { prompts: { status: string }[] };
    expect(guardEvidence.prompts[0]!.status).toBe("unknown");
    expect(guardEvidence.prompts[1]?.status ?? "not_run").toBe("not_run");

    prepareStub({}, "probe-guard-02");
    const second = writeManifest({ runId: "probe-guard-02", stageId: "stage-guard" });
    const refused = await runProbeTool(executeArgs(second));
    expect(refused.status).toBe(3);
    expect(stub.requests).toHaveLength(0);
  });
});

describe("A: the client authenticates against a protected server", () => {
  // The passwords are built at runtime, so that they never appear in
  // the repository.
  const PASSWORD = ["maef", "server", "password", "0f3a9c"].join("-");
  const OTHER = ["maef", "other", "password", "77b1de"].join("-");

  /** An environment without any password of the server. */
  function withoutPassword(): Record<string, string | undefined> {
    return { OPENCODE_PASSWORD: undefined, OPENCODE_SERVER_PASSWORD: undefined };
  }

  it("A-1 sends the basic authentication of the environment and completes the run", async () => {
    prepareStub({ requireAuth: { password: PASSWORD } });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest), { ...withoutPassword(), OPENCODE_PASSWORD: PASSWORD });
    expect(result.status).toBe(0);
    const expected = `Basic ${Buffer.from(`opencode:${PASSWORD}`, "utf8").toString("base64")}`;
    expect(stub.authorizations.length).toBeGreaterThan(0);
    expect(stub.authorizations.every((header) => header === expected)).toBe(true);
    expect(promptRequests()).toHaveLength(2);
  });

  it("A-2 takes the second name of the environment, like the runtime does", async () => {
    prepareStub({ requireAuth: { password: PASSWORD } });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest), { ...withoutPassword(), OPENCODE_SERVER_PASSWORD: PASSWORD });
    expect(result.status).toBe(0);
  });

  it("A-3 prefers the first name of the environment, like the runtime does", async () => {
    prepareStub({ requireAuth: { password: PASSWORD } });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest), {
      ...withoutPassword(),
      OPENCODE_PASSWORD: PASSWORD,
      OPENCODE_SERVER_PASSWORD: OTHER,
    });
    expect(result.status).toBe(0);
  });

  it("A-4 refuses a run whose environment holds no password, before it reserves the budget", async () => {
    prepareStub({ requireAuth: { password: PASSWORD } });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest), withoutPassword());
    expect(result.status).toBe(3);
    expect(result.stderr).toContain("password");
    // No request was sent and no file was written: the budget of the
    // stage was not reserved for a single `401`.
    expect(stub.requests).toHaveLength(0);
    expect(existsSync(join(projectRoot, "build", "native-message-probe", "budget.json"))).toBe(false);
    expect(existsSync(join(projectRoot, "build", "native-message-probe", "probe-test-01", "evidence.json"))).toBe(false);
  });

  it("A-5 fails the run when the password is wrong and claims no success", async () => {
    prepareStub({ requireAuth: { password: PASSWORD } });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest), { ...withoutPassword(), OPENCODE_PASSWORD: OTHER });
    expect(result.status).toBe(1);
    const evidence = readEvidence() as { outcome: string; session: { created: boolean } };
    expect(evidence.outcome).not.toBe("completed");
    expect(evidence.session.created).toBe(false);
    expect(promptRequests()).toHaveLength(0);
  });

  it("A-6 keeps the password out of the output, the journal and the evidence", async () => {
    prepareStub({ requireAuth: { password: PASSWORD } });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest), { ...withoutPassword(), OPENCODE_PASSWORD: PASSWORD });
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(PASSWORD);
    expect(result.stderr).not.toContain(PASSWORD);
    const runRoot = join(projectRoot, "build", "native-message-probe", "probe-test-01");
    expect(readFileSync(join(runRoot, "evidence.json"), "utf8")).not.toContain(PASSWORD);
    expect(readFileSync(join(runRoot, "journal", "msg_maef_probe_test_01.json"), "utf8")).not.toContain(PASSWORD);
    expect(readFileSync(join(projectRoot, "build", "native-message-probe", "budget.json"), "utf8")).not.toContain(PASSWORD);
  });
});

describe("P1: the pages of the messages, as the native runtime serves them", () => {
  // The fixed contract of the runtime of OpenCode 2.3.0: the first page
  // carries the direction and no cursor, every page that follows a
  // cursor carries the cursor and no direction, and the runtime refuses
  // a request that carries the two of them at the same time. The cursor
  // is an opaque token of the runtime.
  const CLIENT_MODULE = join(REPO_ROOT, "scripts", "lib", "native-message-probe", "client.mjs");
  const SESSION_ID = "ses_maefprobe00000001";

  /** The requests that read the list of the messages, with their place. */
  function listEntries(): { request: StubRequest; index: number }[] {
    return stub.requests
      .map((request, index) => ({ request, index }))
      .filter((entry) => entry.request.method === "GET" && entry.request.path.endsWith("/message"));
  }

  it("P1-1 sends the order with the first page only and never with a cursor", async () => {
    prepareStub({ extraMessages: 4, emptyLastPage: true });
    const manifest = writeManifest({ promptCount: 1 });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const list = listEntries().map((entry) => entry.request);
    expect(list.length).toBeGreaterThanOrEqual(4);
    // The first page carries the direction and no cursor.
    expect(list[0]!.query.get("order")).toBe("asc");
    expect(list[0]!.query.get("cursor")).toBeNull();
    expect(list[0]!.query.get("limit")).toBe("2");
    // Every page that follows a cursor carries the cursor and no order.
    for (const request of list.slice(1)) {
      expect(request.query.get("cursor")).toBeTruthy();
      expect(request.query.get("order")).toBeNull();
      expect(request.query.get("limit")).toBe("2");
    }
    // The cursor of a page is the cursor that the runtime handed out,
    // unchanged.
    list.slice(1).forEach((request, index) => {
      expect(request.query.get("cursor")).toBe(stub.listPages[index]!.next);
    });
  });

  it("P1-2 reads the whole list page by page, without a gap and without a duplicate", async () => {
    prepareStub({ extraMessages: 4, emptyLastPage: true });
    const manifest = writeManifest({ promptCount: 1 });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const canonical = stub.messagesOf(SESSION_ID).map((entry) => entry.id);
    expect(canonical.length).toBe(7);
    const pages = stub.listPages;
    // One first page, more than one page that follows a cursor and a
    // last page that is empty.
    expect(pages.length).toBeGreaterThanOrEqual(4);
    expect(pages[pages.length - 1]!.ids).toEqual([]);
    // Every message is there once, in the order of the runtime.
    const served = pages.flatMap((page) => page.ids);
    expect(served).toEqual(canonical);
    expect(new Set(served).size).toBe(served.length);
    // The direction of the first page is the direction of every page:
    // a page that follows a cursor does not fall back to another one.
    expect(stub.sessions.get(SESSION_ID)!.listOrder).toBe("asc");
  });

  it("P1-3 reads the two inputs completely and sends the second one only after the first one", async () => {
    prepareStub({ extraMessages: 2, emptyLastPage: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const evidence = readEvidence() as {
      prompts: { status: string; outputs: { complete: boolean } }[];
    };
    expect(evidence.prompts).toHaveLength(2);
    for (const record of evidence.prompts) {
      expect(record.status).toBe("completed");
      expect(record.outputs.complete).toBe(true);
    }
    const prompts = stub.requests
      .map((request, index) => ({ request, index }))
      .filter((entry) => entry.request.path.endsWith("/prompt"));
    expect(prompts).toHaveLength(2);
    const secondPrompt = prompts[1]!.index;
    const list = listEntries();
    const firstInput = list.filter((entry) => entry.index < secondPrompt);
    const secondInput = list.filter((entry) => entry.index > secondPrompt);
    expect(firstInput.length).toBeGreaterThanOrEqual(3);
    expect(secondInput.length).toBeGreaterThanOrEqual(3);
    // The last page of the first input was read before the second
    // prompt was sent.
    expect(Math.max(...firstInput.map((entry) => entry.index))).toBeLessThan(secondPrompt);
    // Each reading starts with a first page that carries the direction
    // and no cursor.
    for (const reading of [firstInput, secondInput]) {
      expect(reading[0]!.request.query.get("order")).toBe("asc");
      expect(reading[0]!.request.query.get("cursor")).toBeNull();
    }
  });

  it("P1-4 refuses a page that carries a cursor and an order, at the interface of the client", async () => {
    const { listMessages } = (await import(pathToFileURL(CLIENT_MODULE).href)) as {
      listMessages: (input: Record<string, unknown>) => Promise<unknown>;
    };
    expect(() =>
      listMessages({ baseUrl, sessionID: SESSION_ID, limit: 2, order: "asc", cursor: "cur_whatever" }),
    ).toThrow(/cursor/i);
    // The first page has to carry the direction of the messages.
    expect(() => listMessages({ baseUrl, sessionID: SESSION_ID, limit: 2 })).toThrow(/order/i);
    // A page that follows a cursor carries the cursor and no order: it
    // is not refused.
    prepareStub({ extraMessages: 4 });
    const manifest = writeManifest({ promptCount: 1 });
    await runProbeTool(executeArgs(manifest));
    const cursor = stub.listPages[0]!.next!;
    await expect(
      listMessages({ baseUrl, sessionID: SESSION_ID, limit: 2, cursor }),
    ).resolves.toBeDefined();
  });

  it("P1-5 refuses a cursor that the runtime did not issue and claims no success", async () => {
    prepareStub({ extraMessages: 4, corruptCursor: true });
    const manifest = writeManifest();
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(1);
    const evidence = readEvidence() as {
      outcome: string;
      prompts: { status: string; outputs: { complete: boolean; failed: string | null } }[];
    };
    expect(evidence.outcome).not.toBe("completed");
    expect(evidence.prompts[0]!.outputs.complete).toBe(false);
    expect(evidence.prompts[0]!.outputs.failed).toBeTruthy();
    expect(evidence.prompts[1]!.status).toBe("not_run");
    expect(promptRequests()).toHaveLength(1);
  });

  it("P1-6 hands out an opaque cursor that carries no part of a message id", async () => {
    prepareStub({ extraMessages: 4, emptyLastPage: true });
    const manifest = writeManifest({ promptCount: 1 });
    const result = await runProbeTool(executeArgs(manifest));
    expect(result.status).toBe(0);
    const ids = stub.messagesOf(SESSION_ID).map((entry) => entry.id);
    expect(stub.issuedCursors.length).toBeGreaterThan(1);
    for (const token of stub.issuedCursors) {
      for (const id of ids) {
        expect(token).not.toContain(id);
        expect(token).not.toBe(id);
      }
    }
    expect(new Set(stub.issuedCursors).size).toBe(stub.issuedCursors.length);
  });
});
