/**
 * A synthetic service that speaks the wire of OpenCode 2.3.0.
 *
 * The service is the stand-in of the runtime and of the model. It answers
 * with the shapes that the message probe of this repository proved, so
 * that the native port of the work loop can be tested without a native
 * instance and without a model:
 *
 * - `POST /api/session` creates one top-level session under the id that
 *   the host chose. A create with an id that the service already holds
 *   answers with the record of that session and creates nothing again.
 * - `GET /api/session/{id}` answers with the identity, the directory, the
 *   model, the permission policy and the times of the session.
 * - `GET /api/model?location[directory]=…` answers with the catalogue of
 *   the models of the instance, the way the fixed client of 2.3.0 asks
 *   for it.
 * - `GET /api/config?location[directory]=…` answers with the **list** of
 *   the entries of the configuration of the instance: a directory entry
 *   names a directory and a document entry carries the information of a
 *   document. The answer is not wrapped in an object.
 * - `GET /api/plugin`, `GET /api/command` and `GET /api/skill` answer
 *   with the location they are about and the list of their entries, as
 *   the fixed client of 2.3.0 asks for them.
 * - `GET /api/experimental/session/{id}/instructions/entries` answers with
 *   the entries of the session, and every entry is a pair of a key and a
 *   value.
 * - `POST /api/session/{id}/prompt` stores the message under the id that
 *   the host chose and answers with the acknowledgement of that id.
 * - `GET /api/session/{id}/message` answers with a page of the messages
 *   and an opaque cursor. A request that carries a cursor and a direction
 *   at the same time is refused with `400`, like the runtime of 2.3.0.
 * - `GET /api/session/{id}/message/{messageId}` answers with one message.
 *
 * The answers of the roles are built from the **profile that the host
 * really sent**: the role and the contract of the answer are read out of
 * the message, not out of the title of the session and not out of a
 * knowledge of the format that the stand-in has in its own head. A host
 * that sends no profile gets an answer that no contract holds, and the
 * run pauses instead of pretending that the role answered.
 *
 * The service is a stand-in and not a proof: it proves how the host
 * reacts to the wire, and nothing about what a model can do.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

/** One rule of the permission policy of a session. */
export interface NativePermissionRule {
  readonly action: string;
  readonly resource: string;
  readonly effect: string;
}

/** One message of a session, as the wire carries it. */
export interface NativeWireMessage {
  readonly id: string;
  readonly type: "user" | "assistant" | "idle" | "system" | "synthetic";
  readonly sessionID?: string;
  readonly text?: string;
  readonly metadata?: { readonly source?: string; readonly [key: string]: unknown };
  readonly payload?: { readonly text?: string; readonly metadata?: unknown };
  readonly content?: readonly { readonly type: string; readonly text: string }[];
  readonly finish?: string;
  readonly error?: unknown;
  readonly outcome?: string;
  readonly time: { readonly created?: number; readonly completed?: number };
}

/** One model of the catalogue of the instance. */
export interface NativeCatalogModel {
  readonly providerID: string;
  readonly id: string;
  readonly status?: string;
  readonly name?: string;
  /**
   * Whether the instance may use the model.
   *
   * The catalogue of the runtime carries the field. A model that the
   * runtime does not enable is not usable, and a model whose entry does not
   * say anything about the enablement is not an enabled model either.
   */
  readonly enabled?: boolean;
}

/** One session of the service. */
interface NativeWireSession {
  id: string;
  title: string;
  directory: string;
  providerID: string;
  modelID: string;
  permissions: readonly NativePermissionRule[];
  messages: NativeWireMessage[];
  busy: number;
  idle: number;
  updated: number;
}

/** What the answer of a role needs to know. */
export interface NativeAnswerInput {
  /** The role of the session, as the profile of the host names it. */
  readonly role: string;
  /** The envelope of the host, as it was sent. */
  readonly envelope: Record<string, unknown>;
  readonly sessionId: string;
  readonly messageId: string;
}

export interface NativeServiceOptions {
  /** The directory the sessions work in. */
  readonly directory: string;
  readonly providerID?: string;
  readonly modelID?: string;
  readonly permissions?: readonly NativePermissionRule[];
  /** The password of the instance; the service refuses a wrong one. */
  readonly password?: string;
  /** The answer of a role; the scripted loop of three roles by default. */
  readonly answer?: (input: NativeAnswerInput) => string;
  /** The catalogue of the models of the instance. */
  readonly models?: readonly NativeCatalogModel[];
  /**
   * The entry of the provider in the configuration of the instance.
   *
   * The stand-in answers with the **real** shape of the configuration of
   * an isolated instance: the entry of the provider that the run
   * approved, with its canonical, its source of the credential and its
   * models, and nothing that would change a request. A test that writes
   * an entry here writes the counterexample that it wants to see
   * refused: another source of the credential, an unapproved package, an
   * override of a model.
   */
  readonly providerEntry?: Record<string, unknown>;
}

const DEFAULT_PERMISSIONS: readonly NativePermissionRule[] = [
  { action: "*", resource: "*", effect: "deny" },
];

/**
 * The marker of the task of the tests.
 *
 * Every role of the scripted loop writes the marker into its answer, so
 * that a test can see which role really received the text of the task.
 */
export const TASK_MARKER = "MARKER-OF-THE-TASK";

/**
 * The contract of the answer of a role, as the host sent it.
 *
 * The stand-in reads the contract out of the message of the host and
 * builds its answer from it: the fields that the contract names as
 * required are filled, and only the fields that the contract declares
 * may be added.
 */
interface ReceivedContract {
  readonly role: string;
  readonly schemaVersion: string;
  readonly requiredFields: readonly string[];
  readonly declaredFields: readonly string[];
}

/**
 * The scripted loop of three roles.
 *
 * The Orchestrator sends the Builder, reads the delivery and sends the
 * Guardian, and it summarizes at the end. Every answer quotes the content
 * that the role really received, so that a test can prove that the
 * content travelled and that the host wrote none of it.
 */
export function scriptedAnswer(input: NativeAnswerInput): string {
  const envelope = input.envelope;
  const contract = readContract(envelope);
  if (contract === null) {
    // The host sent no profile: the stand-in does not know which answer
    // is expected and does not invent one.
    return JSON.stringify({
      error: "the message carried no profile of the role and no contract of the answer",
    });
  }
  const role = contract.role;
  const reports = (envelope["reports"] ?? []) as Record<string, unknown>[];
  const builder = reports.find((report) => report["role"] === "builder");
  const guardian = reports.find((report) => report["role"] === "guardian");
  const taskInput = typeof envelope["task_input"] === "string" ? envelope["task_input"] : "";
  const common = {
    run_id: envelope["run_id"] ?? "",
    task_ref: envelope["task_ref"] ?? "",
    dispatch_id: envelope["dispatch_id"] ?? "",
  };

  if (role === "orchestrator") {
    const required = (envelope["required_reports"] ?? []) as string[];
    if (guardian) {
      return buildAnswer(contract, {
        ...common,
        decision: "summarize",
        reason: `the Builder delivered [${String(builder?.["summary"] ?? "")}] and the Guardian approved [${String(guardian["summary"] ?? "")}]`,
        prior_reports: required,
        plan: planOf(["builder", "guardian"]),
      });
    }
    if (envelope["kind"] === "contract") {
      return buildAnswer(contract, {
        ...common,
        decision: "dispatch",
        target_role: "builder",
        instruction: `Write the three acceptance scenes of the task ${TASK_MARKER}.`,
        prior_reports: required,
        plan: planOf(["builder"]),
      });
    }
    return buildAnswer(contract, {
      ...common,
      decision: "dispatch",
      target_role: "guardian",
      instruction: `Check the delivery [${String(builder?.["summary"] ?? "")}] against the task ${TASK_MARKER}.`,
      prior_reports: required,
      plan: planOf(["guardian"]),
    });
  }

  if (role === "builder") {
    return buildAnswer(contract, {
      ...common,
      outcome: "delivered",
      summary: `the delivery of the task ${TASK_MARKER} holds three acceptance scenes`,
      artifacts: ["scenes.md"],
      findings: [],
    });
  }

  if (role === "guardian") {
    const sawTask = taskInput.includes(TASK_MARKER);
    const sawProduct =
      typeof builder?.["summary"] === "string" && String(builder["summary"]).includes(TASK_MARKER);
    return buildAnswer(contract, {
      ...common,
      outcome: sawTask && sawProduct ? "approved" : "needs_rework",
      summary: `the task ${TASK_MARKER} was checked against the delivery [${String(builder?.["summary"] ?? "")}]`,
      findings: sawTask && sawProduct ? [] : ["the assignment did not carry the original task and the delivery"],
    });
  }

  return buildAnswer(contract, {
    ...common,
    outcome: "blocked",
    summary: `the session of the ${role} does not know what to answer`,
  });
}

/**
 * A finding of the version 0.3.0, as the stand-in writes it.
 *
 * The findings of that version are objects: they name the version that
 * was reviewed, the acceptance criteria they belong to, how severe they
 * are, how they may be reproduced, what is asked of the next role and
 * where they stand.
 */
function findingOf(summary: string): Record<string, unknown> {
  return {
    summary,
    reviewed_version: "synthetic-fixture",
    ac_refs: [TASK_MARKER],
    severity: "major",
    evidence: {
      reproduction: "read the delivery and the task of the human",
      observed: summary,
    },
    recommended_action: "correct the delivery and hand it back",
    status: "open",
  };
}

/**
 * The plan of the round, as the Orchestrator writes it.
 *
 * An intent of the version 0.2.0 that dispatches has to carry the plan
 * of the round: the goal, the tasks it is split into, the routes that
 * verify them and the artifacts that are expected of it.
 */
function planOf(roles: readonly ("builder" | "guardian")[]): Record<string, unknown> {
  return {
    goal: `the three acceptance scenes of the task ${TASK_MARKER}`,
    tasks: roles.map((role) => ({
      role,
      objective:
        role === "builder"
          ? "write the three acceptance scenes of the task"
          : "check the delivery of the Builder against the task",
    })),
    verification: [
      {
        route: "read the delivery and the task and compare them",
        covers: ["scenes.md"],
      },
    ],
    expected_artifacts:
      roles.includes("builder")
        ? [{ kind: "file", path: "scenes.md", purpose: "the three acceptance scenes" }]
        : [],
  };
}

/**
 * Read the profile of the role out of the envelope of the host.
 *
 * The profile is the only source of the role and of the contract of the
 * answer: a stand-in that knows the format in its own head would prove
 * nothing about the host.
 */
function readContract(envelope: Record<string, unknown>): ReceivedContract | null {
  const profile = envelope["role_profile"];
  if (profile === null || typeof profile !== "object" || Array.isArray(profile)) return null;
  const profileRecord = profile as Record<string, unknown>;
  const role = profileRecord["role"];
  if (typeof role !== "string" || role === "") return null;
  const contract = profileRecord["output_contract"];
  if (contract === null || typeof contract !== "object" || Array.isArray(contract)) return null;
  const contractRecord = contract as Record<string, unknown>;
  const schemaVersion = contractRecord["schema_version"];
  if (
    schemaVersion !== "0.1.0" &&
    schemaVersion !== "0.2.0" &&
    schemaVersion !== "0.3.0" &&
    schemaVersion !== "0.4.0"
  ) {
    return null;
  }
  const required = contractRecord["required_fields"];
  if (!Array.isArray(required) || required.length === 0) return null;
  const document = contractRecord["document"];
  const properties =
    document !== null && typeof document === "object" && !Array.isArray(document)
      ? ((document as Record<string, unknown>)["properties"] ?? {})
      : {};
  const declared =
    properties !== null && typeof properties === "object" && !Array.isArray(properties)
      ? Object.keys(properties as Record<string, unknown>)
      : [];
  return {
    role,
    schemaVersion,
    requiredFields: required.filter((entry): entry is string => typeof entry === "string"),
    declaredFields: declared,
  };
}

/**
 * Build an answer out of the contract that the host sent.
 *
 * Every field that the contract names as required is filled; a field
 * that the contract does not declare is left out, so that the answer
 * satisfies the contract of the role and not the memory of the stand-in.
 */
function buildAnswer(
  contract: ReceivedContract,
  values: Record<string, unknown>,
): string {
  const known: Record<string, unknown> = {
    schema_version: contract.schemaVersion,
    run_id: values["run_id"] ?? "",
    task_ref: values["task_ref"] ?? "",
    dispatch_id: values["dispatch_id"] ?? "",
    role: contract.role,
    ...values,
  };
  if (contract.role === "builder" || contract.role === "guardian") {
    // Synthetic artifacts and requirements, not claims of real application work.
    const paths = Array.isArray(values["artifacts"]) ? values["artifacts"] : ["scenes.md"];
    const structured = contract.schemaVersion !== "0.1.0";
    known["artifacts"] = structured
      ? paths.map((path) => typeof path === "string" ? { kind: "other", path, version: "synthetic-fixture" } : path)
      : paths;
    known["ac_refs"] = [TASK_MARKER];
    known["test_evidence"] = [];
    known["limitations"] = ["Scripted fixture only; no real model or application validation."];
    known["open_items"] = [];
    if (contract.schemaVersion === "0.3.0" || contract.schemaVersion === "0.4.0") {
      // The findings of the version 0.3.0 and of the version 0.4.0 are
      // objects, and the reviewer of that version carries the plan of its
      // verification.
      const findings = Array.isArray(values["findings"]) ? values["findings"] : [];
      known["findings"] = findings.map((finding) =>
        typeof finding === "string" ? findingOf(finding) : finding,
      );
      known["command_requests"] = [];
      if (contract.role === "guardian") {
        known["verification_plan"] = {
          assumptions: ["the delivery of the Builder answers the task of the human"],
          routes: [
            {
              purpose: "compare the delivery with the task",
              route: "read the delivery and the task of the human",
              covers: ["scenes.md"],
            },
          ],
        };
      }
    }
  }
  const answer: Record<string, unknown> = {};
  for (const field of contract.requiredFields) {
    const value = known[field];
    answer[field] = value === undefined ? "" : value;
  }
  for (const field of contract.declaredFields) {
    if (field in answer) continue;
    const value = known[field];
    if (value === undefined) continue;
    answer[field] = value;
  }
  return JSON.stringify(answer);
}

/** The service that speaks the wire of OpenCode 2.3.0. */
export class NativeService {
  /** The address of the service. */
  get baseUrl(): string {
    return this.baseUrlValue;
  }
  /** Every request the service received, in order. */
  readonly requests: { readonly method: string; readonly path: string; readonly query: string }[] = [];
  /** Every prompt the service received, in order. */
  readonly prompts: { readonly sessionId: string; readonly id: string; readonly text: string }[] = [];
  /**
   * The bodies of the creates that the host sent, in order.
   *
   * A body is the **native parameters of the create**: the directory of
   * the session, the model and the permissions. A test reads them to
   * prove that the model of the run really went into the create of every
   * session and not only into the text of a prompt.
   */
  readonly createBodies: Record<string, unknown>[] = [];
  /**
   * The model that the instance answers with when a session is read.
   *
   * The field is the counterexample of a session that does not run the
   * model that the run selected: the create carried the model of the
   * run, and the runtime answers with another one.
   */
  readBackModel: { readonly providerID: string; readonly id: string } | null = null;
  /**
   * The entry of the provider that the instance answers with.
   *
   * The field is the counterexample of an instance whose configuration
   * holds another route under the same name: the name of the provider
   * is the same and the source of the credential is not.
   */
  providerEntryOverride: Record<string, unknown> | null = null;
  /** The number of times a session was created. */
  creates = 0;

  /** The status that the next prompt answers with; null answers normally. */
  promptStatus: number | null = null;
  /** The number of times the next prompt is refused before it is stored. */
  promptFailures = 0;
  /** How long the next prompt waits before it answers, in milliseconds. */
  promptDelayMs = 0;
  /** The id that the acknowledgement of the next prompt carries. */
  ackIdOverride: string | null = null;
  /** The type that the acknowledgement of the next prompt carries. */
  ackTypeOverride: string | null = null;
  /** The session that the acknowledgement of the next prompt names. */
  ackSessionOverride: string | null = null;
  /** The status that the next create answers with; null creates normally. */
  createStatus: number | null = null;
  /** Whether the create of the next create is stored before it fails. */
  createFailsAfterStoring = false;
  /** The number of messages one page holds. */
  pageSize = 20;
  /**
   * Whether the pages of the session never end.
   *
   * Every page names a cursor, even the last one. A port that stops at
   * its own limit of pages has to say that it did not read the whole
   * session.
   */
  neverEndingPages = false;
  /**
   * Whether the messages carry no moment of their creation.
   *
   * The fixed contract of 2.3.0 names `time.created` as a required field
   * of every message. A message without it is not a message that the
   * host may read as a real one.
   */
  omitCreatedTime = false;
  /**
   * Whether the messages carry a moment of creation that is not a real
   * one.
   *
   * The value is a number that no moment of the epoch can be. A host
   * that turns it into a time of its own invents a moment.
   */
  invalidCreatedTime = false;
  /**
   * Whether the service adds an input of somebody else to the session.
   *
   * A session that received another input after the input of the host is
   * a session that may not be read as the answer of the dispatch.
   */
  injectForeignInput = false;
  /**
   * Whether the service adds the notice of a background command to the
   * session.
   *
   * The runtime writes such a notice when a command that the role itself
   * started has ended. It is a record of the runtime and not an input of
   * somebody else.
   */
  injectShellNotice = false;
  /**
   * The origin that every answer redirects to.
   *
   * The value is the address of another service. A redirect that is
   * followed would carry the body of the task to that address.
   */
  redirectTo: string | null = null;
  /** The status of the redirect. */
  redirectStatus = 307;

  /**
   * The directories of the configuration that the instance names.
   *
   * The value is empty when the instance names no directory. A host that
   * trusts the declaration of its caller alone would miss that fact.
   *
   * The fixed contract of 2.3.0 states the configuration of an instance
   * as a list of entries, and an entry of the kind `directory` names one
   * directory of the configuration.
   */
  configDirs: string[] = [];
  /**
   * The instruction entries that the configuration declares.
   *
   * The fixed contract states the instructions of a document of the
   * configuration as a list of strings.
   */
  configInstructions: string[] = [];
  /**
   * The information of the document of the configuration, beyond the
   * instructions.
   *
   * The value is a map of the keys of the fixed contract of 2.3.0: the
   * agents, the commands, the skills, the plugins, the servers of MCP,
   * the references, the warming, the experimental flags. A test that
   * writes one of them here makes the instance carry it, and the check
   * of the sources has to refuse it.
   */
  configInfo: Record<string, unknown> | undefined;
  /**
   * The plugins that the instance holds.
   *
   * Every entry is a faithful sample of the fixed contract: an id, a
   * source, the features and the state of the plugin.
   */
  plugins: unknown[] = [];
  /**
   * The commands that the instance holds.
   *
   * Every entry is a faithful sample of the fixed contract: a name and
   * nothing that says that the runtime owns the command.
   */
  commands: unknown[] = [];
  /**
   * The skills that the instance holds.
   *
   * Every entry is a faithful sample of the fixed contract: an id, a
   * name, a path and the content of the skill.
   */
  skills: unknown[] = [];
  /**
   * The instruction entries that every session carries.
   *
   * Every entry is a faithful sample of the fixed contract: a key and a
   * value.
   */
  sessionInstructions: unknown[] = [];
  /** The paths that the service refuses to answer. */
  readonly unavailablePaths: string[] = [];
  /** The paths that the service answers in a shape that cannot be read. */
  readonly unparsablePaths: string[] = [];

  private readonly server: ReturnType<typeof createServer>;
  private readonly sessions = new Map<string, NativeWireSession>();
  private readonly options: NativeServiceOptions;
  private baseUrlValue = "";
  private counter = 0;
  private pageCounter = 0;

  private constructor(options: NativeServiceOptions, server: ReturnType<typeof createServer>) {
    this.options = options;
    this.server = server;
    server.on("request", (request, response) => {
      void this.handle(request, response).catch(() => {
        try {
          this.answer(response, 500, { error: { message: "the service failed" } });
        } catch {
          // The answer was already given.
        }
      });
    });
  }

  /** Start the service on the loopback interface. */
  static async start(options: NativeServiceOptions): Promise<NativeService> {
    const service = new NativeService(options, createServer());
    await new Promise<void>((resolve) => {
      service.server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = service.server.address() as AddressInfo;
    service.baseUrlValue = `http://127.0.0.1:${address.port}`;
    return service;
  }

  /** Stop the service. */
  async close(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.server.close(() => resolve());
    });
  }

  /** The sessions the service holds. */
  get sessionIds(): string[] {
    return [...this.sessions.keys()];
  }

  /** The messages of one session. */
  messagesOf(sessionId: string): readonly NativeWireMessage[] {
    return this.sessions.get(sessionId)?.messages ?? [];
  }

  /**
   * Make the session look like it is at work.
   *
   * The host asks the state of a session before it reads its tail; a
   * session that is at work has to be waited for.
   */
  setBusy(sessionId: string, busy: boolean): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    const now = Date.now();
    if (busy) {
      session.busy = now;
      session.idle = 0;
    } else {
      session.idle = now;
    }
    session.updated = now;
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", this.baseUrl);
    const path = url.pathname;
    const query = url.searchParams;
    this.requests.push({ method: request.method ?? "GET", path, query: url.search });

    if (this.options.password !== undefined && !this.authorized(request)) {
      this.answer(response, 401, { error: { message: "the credential is wrong" } });
      return;
    }

    if (this.redirectTo !== null) {
      // The service answers with a redirect, like a runtime that sends
      // the host somewhere else. The body of the request is not carried
      // on by the service itself.
      response.writeHead(this.redirectStatus, {
        location: this.redirectTo,
        "content-length": 0,
      });
      response.end();
      return;
    }

    const body = await this.bodyOf(request);

    // A path that the service refuses to answer is a path that the host
    // could not read. A path that the service answers in a shape that
    // cannot be read is the other half of the same fact: the host may
    // not turn either of them into an empty list.
    if (this.unavailablePaths.some((prefix) => path.startsWith(prefix))) {
      this.answer(response, 404, { error: { message: "no such endpoint" } });
      return;
    }
    if (this.unparsablePaths.some((prefix) => path.startsWith(prefix))) {
      this.answer(response, 200, { data: "a shape that the host does not understand" });
      return;
    }

    if (request.method === "POST" && path === "/api/session") {
      this.create(response, body);
      return;
    }
    if (request.method === "GET" && path === "/api/config") {
      // The fixed contract of 2.3.0 answers the configuration with the
      // list of the entries of the configuration itself: a directory
      // entry names a directory and a document entry carries the
      // information of a document. The answer is not wrapped in an
      // object.
      this.answer(response, 200, this.configEntries());
      return;
    }
    if (request.method === "GET" && path === "/api/plugin") {
      this.answer(response, 200, {
        location: { directory: this.locationOf(query) },
        data: this.plugins,
      });
      return;
    }
    if (request.method === "GET" && path === "/api/command") {
      this.answer(response, 200, {
        location: { directory: this.locationOf(query) },
        data: this.commands,
      });
      return;
    }
    if (request.method === "GET" && path === "/api/skill") {
      this.answer(response, 200, {
        location: { directory: this.locationOf(query) },
        data: this.skills,
      });
      return;
    }
    const instructionsMatch = /^\/api\/experimental\/session\/([^/]+)\/instructions\/entries$/.exec(
      path,
    );
    if (instructionsMatch && request.method === "GET") {
      this.answer(response, 200, { data: this.sessionInstructions });
      return;
    }
    if (request.method === "GET" && path === "/api/model") {
      this.answer(response, 200, { data: this.catalog() });
      return;
    }
    const sessionMatch = /^\/api\/session\/([^/]+)$/.exec(path);
    if (sessionMatch && request.method === "GET") {
      const session = this.sessions.get(decodeURIComponent(sessionMatch[1]!));
      if (!session) {
        this.answer(response, 404, { error: { message: "no such session" } });
        return;
      }
      this.answer(response, 200, { data: this.infoOf(session) });
      return;
    }
    const promptMatch = /^\/api\/session\/([^/]+)\/prompt$/.exec(path);
    if (promptMatch && request.method === "POST") {
      await this.prompt(response, decodeURIComponent(promptMatch[1]!), body);
      return;
    }
    const messagesMatch = /^\/api\/session\/([^/]+)\/message$/.exec(path);
    if (messagesMatch && request.method === "GET") {
      this.listMessages(response, decodeURIComponent(messagesMatch[1]!), query);
      return;
    }
    const messageMatch = /^\/api\/session\/([^/]+)\/message\/([^/]+)$/.exec(path);
    if (messageMatch && request.method === "GET") {
      const session = this.sessions.get(decodeURIComponent(messageMatch[1]!));
      const message = session?.messages.find(
        (entry) => entry.id === decodeURIComponent(messageMatch[2]!),
      );
      if (!message) {
        this.answer(response, 404, { error: { message: "no such message" } });
        return;
      }
      this.answer(response, 200, { data: message });
      return;
    }
    this.answer(response, 404, { error: { message: "no such endpoint" } });
  }

  /** The catalogue of the models of the instance. */
  private catalog(): NativeCatalogModel[] {
    if (this.options.models !== undefined) return [...this.options.models];
    return [
      {
        providerID: this.options.providerID ?? "synthetic",
        id: this.options.modelID ?? "synthetic-model",
        status: "active",
        name: "synthetic model",
        enabled: true,
      },
    ];
  }

  /**
   * The entries of the configuration of the instance.
   *
   * The answer is the list of the entries of the configuration itself, as
   * the fixed contract of 2.3.0 states it.
   *
   * The document carries the **minimal provider configuration** of the
   * isolated instance: one provider, one model, a credential that is a
   * reference to an environment variable and nothing that would change a
   * request. A test that writes `configInfo` adds carriers to it.
   */
  private configEntries(): unknown[] {
    const entries: unknown[] = [];
    for (const path of this.configDirs) {
      entries.push({ type: "directory", path });
    }
    entries.push({
      type: "document",
      ...(this.configDirs[0] !== undefined
        ? { path: join(this.configDirs[0], "opencode.json") }
        : {}),
      info: {
        instructions: [...this.configInstructions],
        providers: {
          [this.options.providerID ?? "synthetic"]: this.providerEntry(),
        },
        ...(this.configInfo ?? {}),
      },
    });
    return entries;
  }

  /**
   * The entry of the provider in the configuration of the instance.
   *
   * The entry of the route that this repository has verified is the
   * default for that route: the alias, the canonical of the built-in
   * catalogue, the variable that holds the credential and the model of
   * the run, and nothing else. The reference to the environment variable
   * is written as a template, not as a quoted literal: the secret
   * scanner of the repository reads a quoted value after the name of a
   * credential as a literal credential, and this value is not one.
   */
  private providerEntry(): Record<string, unknown> {
    if (this.providerEntryOverride !== null) return this.providerEntryOverride;
    if (this.options.providerEntry !== undefined) return this.options.providerEntry;
    const providerId = this.options.providerID ?? "synthetic";
    const modelId = this.options.modelID ?? "synthetic-model";
    if (providerId === "minimax-cn-coding-plan-go") {
      return {
        name: "MiniMax Token Plan-GO",
        canonical: "minimax-cn-coding-plan",
        env: ["MINIMAX_API_KEY_GO"],
        settings: { apiKey: `{env:MINIMAX_API_KEY_GO}` },
        models: { [modelId]: {} },
      };
    }
    return {
      name: "Synthetic Provider",
      canonical: "synthetic-provider",
      env: ["SYNTHETIC_PROVIDER_KEY"],
      settings: { apiKey: `{env:SYNTHETIC_PROVIDER_KEY}` },
      models: { [modelId]: {} },
    };
  }

  /**
   * The directory that the request asked about.
   *
   * The fixed client of 2.3.0 asks for the catalogues with
   * `location[directory]` and the runtime answers about the directory
   * that it was asked for.
   */
  private locationOf(query: URLSearchParams): string {
    return query.get("location[directory]") ?? "";
  }

  private authorized(request: IncomingMessage): boolean {
    const header = request.headers.authorization;
    if (typeof header !== "string" || !header.startsWith("Basic ")) return false;
    const decoded = Buffer.from(header.slice("Basic ".length), "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    if (separator < 0) return false;
    return decoded.slice(separator + 1) === this.options.password;
  }

  private create(response: ServerResponse, body: unknown): void {
    const record = (body ?? {}) as Record<string, unknown>;
    const id = typeof record["id"] === "string" ? record["id"] : "";
    if (id === "") {
      this.answer(response, 400, { error: { message: "the create carries no id" } });
      return;
    }
    const existing = this.sessions.get(id);
    if (existing) {
      // The runtime of 2.3.0 answers a create with an id that it already
      // holds with the record that it holds.
      this.answer(response, 200, { data: this.infoOf(existing) });
      return;
    }
    const location = (record["location"] ?? {}) as Record<string, unknown>;
    const model = (record["model"] ?? {}) as Record<string, unknown>;
    this.createBodies.push(record);
    const permissions = Array.isArray(record["permissions"])
      ? (record["permissions"] as NativePermissionRule[])
      : DEFAULT_PERMISSIONS;
    const now = Date.now();
    const session: NativeWireSession = {
      id,
      title: typeof record["title"] === "string" ? record["title"] : id,
      directory: typeof location["directory"] === "string" ? location["directory"] : "",
      providerID:
        typeof model["providerID"] === "string"
          ? model["providerID"]
          : (this.options.providerID ?? "synthetic"),
      modelID: typeof model["id"] === "string" ? model["id"] : (this.options.modelID ?? "synthetic"),
      permissions,
      messages: [],
      busy: 0,
      idle: now,
      updated: now,
    };
    this.sessions.set(id, session);
    this.creates += 1;
    if (this.createStatus !== null) {
      const status = this.createStatus;
      this.createStatus = null;
      if (!this.createFailsAfterStoring) {
        this.sessions.delete(id);
        this.creates -= 1;
      }
      this.answer(response, status, { error: { message: "the create was refused" } });
      return;
    }
    this.answer(response, 200, { data: this.infoOf(session) });
  }

  private async prompt(response: ServerResponse, sessionId: string, body: unknown): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      this.answer(response, 404, { error: { message: "no such session" } });
      return;
    }
    const record = (body ?? {}) as Record<string, unknown>;
    const id = typeof record["id"] === "string" ? record["id"] : "";
    const text = typeof record["text"] === "string" ? record["text"] : "";
    if (id === "") {
      this.answer(response, 400, { error: { message: "the prompt carries no id" } });
      return;
    }
    if (this.promptFailures > 0) {
      this.promptFailures -= 1;
      const status = this.promptStatus ?? 500;
      this.promptStatus = null;
      this.answer(response, status, { error: { message: "the prompt was refused" } });
      return;
    }
    if (this.promptDelayMs > 0) {
      const delay = this.promptDelayMs;
      this.promptDelayMs = 0;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    this.prompts.push({ sessionId, id, text });
    const now = Date.now();
    const envelope = parseEnvelope(text);
    const answer = this.options.answer
      ? this.options.answer({ role: roleOf(envelope), envelope, sessionId, messageId: id })
      : scriptedAnswer({ role: roleOf(envelope), envelope, sessionId, messageId: id });
    // The moment of the creation of a message: a real one, none at all
    // or one that no moment of the epoch can be.
    const createdAt = (): number => (this.invalidCreatedTime ? 1e20 : now);
    const timeOf = (offset: number): { created: number; completed?: number } =>
      this.omitCreatedTime
        ? (offset > 0 ? { completed: now + offset } : {})
        : { created: createdAt() + offset, ...(offset > 0 ? { completed: now + offset } : {}) };

    session.messages.push({
      id,
      type: "user",
      sessionID: sessionId,
      text,
      payload: { text, metadata: record["metadata"] },
      time: timeOf(0),
    });
    session.messages.push({
      id: `${id}-a1`,
      type: "assistant",
      content: [{ type: "text", text: answer }],
      finish: "stop",
      time: timeOf(1),
    });
    session.messages.push({
      id: `${id}-idle`,
      type: "idle",
      outcome: "succeeded",
      time: timeOf(3),
    });
    if (this.injectShellNotice) {
      session.messages.push({
        id: `${id}-notice`,
        type: "synthetic",
        sessionID: sessionId,
        text: '<shell id="sh_1" state="completed" command="cmd /c verify-all.cmd">',
        metadata: { source: "shell", state: "completed" },
        time: timeOf(4),
      });
    }
    if (this.injectForeignInput) {
      session.messages.push({
        id: `${id}-foreign`,
        type: "user",
        sessionID: sessionId,
        text: "an input of somebody else",
        payload: { text: "an input of somebody else" },
        time: timeOf(4),
      });
    }
    session.busy = now;
    session.idle = now + 3;
    session.updated = now + 3;

    this.answer(response, 200, {
      data: {
        id: this.ackIdOverride ?? id,
        sessionID: this.ackSessionOverride ?? sessionId,
        type: this.ackTypeOverride ?? "user",
        payload: { text, metadata: record["metadata"] },
        delivery: "steer",
      },
    });
    this.ackIdOverride = null;
    this.ackTypeOverride = null;
    this.ackSessionOverride = null;
  }

  private listMessages(response: ServerResponse, sessionId: string, query: URLSearchParams): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      this.answer(response, 404, { error: { message: "no such session" } });
      return;
    }
    const cursor = query.get("cursor");
    const order = query.get("order");
    if (cursor !== null && order !== null) {
      // The runtime of 2.3.0 refuses a request that carries both.
      this.answer(response, 400, { error: { message: "a cursor and a direction do not go together" } });
      return;
    }
    let messages = session.messages;
    if (cursor !== null) {
      const after = decodeCursor(cursor);
      const index = messages.findIndex((message) => message.id === after);
      if (index < 0) {
        if (!this.neverEndingPages) {
          this.answer(response, 400, { error: { message: "the cursor is unknown" } });
          return;
        }
        // The pages of this session never end: the service answers with
        // an empty page and a cursor that names a message that is not
        // there.
        this.pageCounter += 1;
        this.answer(response, 200, {
          data: [],
          cursor: { next: encodeCursor(`page-${this.pageCounter}`) },
        });
        return;
      }
      messages = messages.slice(index + 1);
    }
    const limit = Number(query.get("limit") ?? this.pageSize);
    const page = messages.slice(0, Number.isFinite(limit) && limit > 0 ? limit : messages.length);
    const more = page.length < messages.length;
    const last = page[page.length - 1];
    if (this.neverEndingPages) {
      this.pageCounter += 1;
      this.answer(response, 200, {
        data: page,
        cursor: { next: encodeCursor(last ? last.id : `page-${this.pageCounter}`) },
      });
      return;
    }
    this.answer(response, 200, {
      data: page,
      cursor: { next: more && last ? encodeCursor(last.id) : null },
    });
  }

  private infoOf(session: NativeWireSession): Record<string, unknown> {
    // The model that the instance answers with may be another one than
    // the model of the create: that is the counterexample of a session
    // that does not run the model that the run selected.
    const model = this.readBackModel ?? {
      id: session.modelID,
      providerID: session.providerID,
    };
    return {
      id: session.id,
      title: session.title,
      location: { directory: session.directory },
      model: { id: model.id, providerID: model.providerID },
      permissions: session.permissions.map((rule) => ({ ...rule })),
      time: { busy: session.busy, idle: session.idle, updated: session.updated, created: session.updated },
    };
  }

  private answer(response: ServerResponse, status: number, body: unknown): void {
    const text = JSON.stringify(body);
    response.writeHead(status, {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(text),
    });
    response.end(text);
  }

  private async bodyOf(request: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    if (raw.trim() === "") return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
}

/** The role of a session, as the profile of the host names it. */
function roleOf(envelope: Record<string, unknown>): string {
  const profile = envelope["role_profile"];
  if (profile !== null && typeof profile === "object" && !Array.isArray(profile)) {
    const role = (profile as Record<string, unknown>)["role"];
    if (typeof role === "string" && role !== "") return role;
  }
  return "unknown";
}

/** Read the envelope of the host out of the text of a prompt. */
function parseEnvelope(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // A prompt that is not an envelope is a prompt of a human.
  }
  return { kind: "foreign", text };
}

/** The cursor of the runtime is opaque; it is only encoded. */
function encodeCursor(id: string): string {
  return Buffer.from(id, "utf8").toString("base64");
}

/** Read the cursor of the runtime. */
function decodeCursor(cursor: string): string {
  return Buffer.from(cursor, "base64").toString("utf8");
}
