/**
 * The gateway that creates and reads the sessions of a team.
 *
 * The gateway is the narrow way from the host to the sessions of the
 * runtime. It creates one top-level session under the id that the host
 * chose and it reads one session back; it decides nothing.
 *
 * The facts of the create are the ones of the fixed protocol of OpenCode
 * 2.3.0 and they are the ones the message probe of this repository
 * proved:
 *
 * - the body of a create is `{ id, title, location: { directory },
 *   model: { providerID, id }, permissions }`;
 * - the answer of a create is `{ data: { ... } }`, and the record that it
 *   holds is the record of the session;
 * - a create with an id that the runtime already holds answers with the
 *   record of that session and does not apply the request again. The id
 *   is therefore the reason that a repeated attempt does not create a
 *   second session.
 * - the answer of a read is `{ data: { id, parentID, location, model,
 *   permissions, time } }`.
 */

import { resolve } from "node:path";
import { MaefError } from "@maef/core";
import type { NativeSessionFacts, NativeSessionGateway, PermissionRule } from "@maef/orchestrator";
import {
  checkNativeBaseUrl,
  isRedirectStatus,
  redactNativeBaseUrl,
} from "./native-url.js";
import {
  carriersOf,
  providersOf,
  type NativeConfigDocument,
  type NativeInstructionConfig,
  type NativeInstructionEntry,
} from "./instruction-sources.js";

/** The permission policy of the sessions of a team: the complete deny. */
export const DEFAULT_DENY_POLICY: readonly PermissionRule[] = Object.freeze([
  Object.freeze({ action: "*", resource: "*", effect: "deny" }),
]);

/**
 * One model of the catalogue of the instance.
 *
 * The catalogue is what the instance itself believes to be available. A
 * model that is not in it is not usable, and a model that the instance
 * marks as deprecated is filtered out by the runtime itself.
 */
export interface NativeModelFacts {
  readonly providerId: string;
  readonly modelId: string;
  readonly status: string;
  readonly name: string;
  /**
   * Whether the instance may use the model.
   *
   * The catalogue of the runtime carries the field. A model that the
   * runtime marks as disabled is not usable, and a catalogue that does not
   * say anything about the enablement does not say that the model may be
   * used: the field is therefore never guessed here.
   */
  readonly enabled: boolean;
}

export interface NativeTeamGatewayOptions {
  readonly baseUrl: string;
  /** The password of the instance; it is never written down and never logged. */
  readonly password?: string;
  readonly timeoutMs?: number;
}

interface NativeSessionRecord {
  id?: string;
  parentID?: string;
  location?: { directory?: string };
  model?: { id?: string; providerID?: string };
  permissions?: PermissionRule[];
  time?: { created?: number };
}

interface NativeModelRecord {
  id?: string;
  providerID?: string;
  status?: string;
  name?: string;
  enabled?: boolean;
}

/**
 * The gateway of the sessions of a team.
 *
 * The gateway only reaches the address it was given. The address of the
 * isolated instance of the owner is the only one it ever talks to, and
 * a redirect is never followed.
 */
export class NativeTeamGateway implements NativeSessionGateway {
  private readonly baseUrl: string;
  private readonly password: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: NativeTeamGatewayOptions) {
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
    this.password = options.password;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  /**
   * Create one top-level session under the id the host chose.
   *
   * The call is never repeated: a lost answer does not prove that the
   * session was not created, and the host reads the session back instead.
   */
  async create(input: {
    readonly sessionId: string;
    readonly directory: string;
    readonly agent: string;
    readonly title: string;
    readonly model: { readonly providerId: string; readonly modelId: string };
    readonly permissions: readonly PermissionRule[];
  }): Promise<NativeSessionFacts> {
    const body = {
      id: input.sessionId,
      title: input.title,
      location: { directory: input.directory },
      // The agent is only sent when the host knows its name. The create
      // of the probe of this repository did not send one, and a runtime
      // that answers without an agent is a runtime that named no agent.
      ...(input.agent === "" ? {} : { agent: input.agent }),
      model: { providerID: input.model.providerId, id: input.model.modelId },
      permissions: input.permissions.map((rule) => ({ ...rule })),
    };
    const answer = await this.request<{ data?: NativeSessionRecord }>(
      "POST",
      "/api/session",
      body,
    );
    const record = answer.data;
    if (!record || typeof record.id !== "string" || record.id === "") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime created no session under the id of the host",
        { sessionId: input.sessionId },
      );
    }
    return factsOf(record);
  }

  /** Read one session back, or null when the runtime does not hold it. */
  async read(sessionId: string): Promise<NativeSessionFacts | null> {
    try {
      const answer = await this.request<{ data?: NativeSessionRecord }>(
        "GET",
        `/api/session/${encodeURIComponent(sessionId)}`,
      );
      const record = answer.data;
      if (!record || typeof record.id !== "string") return null;
      return factsOf(record);
    } catch (error) {
      if (error instanceof MaefError && error.code === "NOT_FOUND") return null;
      throw error;
    }
  }

  /**
   * The catalogue of the models of the instance.
   *
   * The query is the one of the fixed client of 2.3.0: the location is a
   * deep object, `location[directory]=…`. The answer is the list of the
   * models that the instance believes to be available for that
   * directory, with the status of every one of them.
   *
   * This is the only honest way to know that a model is usable before a
   * session is created: a file that names the model somewhere says
   * nothing about what the instance may reach.
   */
  async models(directory: string): Promise<readonly NativeModelFacts[]> {
    const query = `location[directory]=${encodeURIComponent(directory)}`;
    const answer = await this.request<{ data?: unknown }>(
      "GET",
      `/api/model?${query}`,
    );
    const data = answer.data;
    if (!Array.isArray(data)) {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a catalogue of models that is not a list",
        { directory },
      );
    }
    const models: NativeModelFacts[] = [];
    for (const entry of data) {
      if (entry === null || typeof entry !== "object") continue;
      const record = entry as NativeModelRecord;
      if (typeof record.id !== "string" || record.id === "") continue;
      if (typeof record.providerID !== "string" || record.providerID === "") continue;
      models.push({
        providerId: record.providerID,
        modelId: record.id,
        status: typeof record.status === "string" ? record.status : "",
        name: typeof record.name === "string" ? record.name : "",
        // The catalogue of the runtime says whether the model may be used.
        // A record that does not say it is not an enabled model: the field
        // is never guessed.
        enabled: record.enabled === true,
      });
    }
    return models;
  }

  /**
   * The instruction entries that the runtime manages for one session.
   *
   * The list is the list of the runtime itself and not a list that the
   * host chose. The fixed contract of 2.3.0 states that an entry of this
   * list is a pair of a **key** and a value: the key is the name of the
   * entry and the value is the instruction itself. The value is never
   * written into the evidence of the check.
   *
   * An answer that is not a list, or an entry that names nothing, is a
   * shape that this adapter does not understand: the read fails rather
   * than answer with an empty list, because an empty list would say
   * "there is nothing" where the truth is "we did not look".
   */
  async sessionInstructionEntries(sessionId: string): Promise<readonly string[]> {
    const answer = await this.request<{ data?: unknown }>(
      "GET",
      `/api/experimental/session/${encodeURIComponent(sessionId)}/instructions/entries`,
    );
    return instructionKeysOf(answer.data, `session ${sessionId}`);
  }

  /**
   * The plugins that the instance holds.
   *
   * The read is bound to the directory of the team: the fixed client of
   * 2.3.0 asks for the plugins of a directory with `location[directory]`
   * and the answer carries the directory it is about. A plugin is one of
   * the runtime itself only when the fixed contract says so, and the
   * contract says it in one field only: `source.type === "builtin"`.
   * Every other source is an additional entry.
   */
  async plugins(directory: string): Promise<readonly NativeInstructionEntry[]> {
    return this.entriesOf("/api/plugin", "plugin", directory);
  }

  /** The commands that the instance holds. */
  async commands(directory: string): Promise<readonly NativeInstructionEntry[]> {
    return this.entriesOf("/api/command", "command", directory);
  }

  /** The skills that the instance holds. */
  async skills(directory: string): Promise<readonly NativeInstructionEntry[]> {
    return this.entriesOf("/api/skill", "skill", directory);
  }

  /**
   * The configuration of the instance.
   *
   * The answer of the fixed contract of 2.3.0 is the **list** of the
   * entries of the configuration itself: a directory entry names a
   * directory of the configuration and a document entry carries the
   * information of a document of the configuration. The answer is not
   * wrapped in an object and the name of the directory of the
   * configuration is not guessed: it is the path of the entry whose type
   * is `directory`.
   *
   * A runtime that names no directory gives an empty list and not a
   * guess: the caller has to compare that list with the directory that
   * the run declares, and a missing fact is a reason to refuse.
   */
  async config(directory: string): Promise<NativeInstructionConfig> {
    const query = `location[directory]=${encodeURIComponent(directory)}`;
    const answer = await this.request<unknown>("GET", `/api/config?${query}`);
    return configOf(answer);
  }

  private async entriesOf(
    path: string,
    kind: "plugin" | "command" | "skill",
    directory: string,
  ): Promise<readonly NativeInstructionEntry[]> {
    const query = `location[directory]=${encodeURIComponent(directory)}`;
    const answer = await this.request<unknown>("GET", `${path}?${query}`);
    const record = recordOf(answer, `the list of the ${kind}s`);
    locationOf(record, directory, `the list of the ${kind}s`);
    const data = record["data"];
    if (!Array.isArray(data)) {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        `the runtime answered with a list of the ${kind}s that is not a list`,
        { directory },
      );
    }
    if (kind === "plugin") return pluginEntriesOf(data);
    if (kind === "command") return commandEntriesOf(data);
    return skillEntriesOf(data);
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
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
        // The create of a session carries the directory and the model of
        // the run. A redirect is never followed: the body would reach an
        // origin that nobody approved.
        throw new MaefError(
          "CAPABILITY_UNAVAILABLE",
          `the runtime answered with the redirect ${response.status}; the request was not repeated`,
          { status: response.status, path },
        );
      }
      const text = await response.text();
      if (!response.ok) {
        throw new MaefError(
          response.status === 404 ? "NOT_FOUND" : "CAPABILITY_UNAVAILABLE",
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
    }
  }
}

/**
 * The record of an answer of the runtime.
 *
 * The fixed contract of 2.3.0 answers with a JSON value, and the value
 * has to be an object where an object is expected. Anything else is a
 * shape that this adapter does not understand, and an unknown shape is a
 * failure of the read.
 */
function recordOf(answer: unknown, what: string): Record<string, unknown> {
  if (answer === null || typeof answer !== "object" || Array.isArray(answer)) {
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      `the runtime answered with ${what} that is not an object`,
      {},
    );
  }
  return answer as Record<string, unknown>;
}

/**
 * The location that the answer of a catalogue is about.
 *
 * The fixed contract of 2.3.0 carries the location in the answer of the
 * catalogues of the plugins, of the commands and of the skills. The read
 * is bound to the directory of the team, and an answer that is about
 * another directory is not the answer that was asked for.
 */
function locationOf(record: Record<string, unknown>, directory: string, what: string): void {
  const location = record["location"];
  if (location === null || typeof location !== "object" || Array.isArray(location)) {
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      `the runtime answered with ${what} that names no location`,
      { directory },
    );
  }
  const named = (location as Record<string, unknown>)["directory"];
  if (typeof named !== "string" || named === "") {
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      `the runtime answered with ${what} that names no directory`,
      { directory },
    );
  }
  if (!sameDirectory(named, directory)) {
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      `the runtime answered with ${what} about the directory ${named} and not about the directory ${directory}`,
      { directory },
    );
  }
}

/** Whether two paths name the same directory. */
function sameDirectory(left: string, right: string): boolean {
  const a = resolve(left).replace(/[\\/]+$/, "");
  const b = resolve(right).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * The keys of the entries that the runtime manages for one session.
 *
 * The fixed contract of 2.3.0 states that such an entry is a pair of a
 * key and a value. The key is the name of the entry; the value is the
 * instruction itself and is never read into the evidence of a check.
 */
function instructionKeysOf(data: unknown, what: string): readonly string[] {
  if (!Array.isArray(data)) {
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      `the runtime answered with a list of the ${what} that is not a list`,
      {},
    );
  }
  const keys: string[] = [];
  for (const entry of data) {
    const record = recordOf(entry, `an entry of the ${what}`);
    const key = record["key"];
    if (typeof key !== "string" || key === "") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        `the runtime answered with an entry of the ${what} that names nothing`,
        {},
      );
    }
    keys.push(key);
  }
  return keys;
}

/**
 * The plugins of the instance, as the fixed contract of 2.3.0 states them.
 *
 * The source of a plugin is the only thing that may decide whether the
 * plugin belongs to the runtime itself, and the contract states it in
 * one field only: `source.type === "builtin"`. A plugin of any other
 * source is an additional entry, and an additional entry is an entry
 * that a human has to approve.
 */
function pluginEntriesOf(data: readonly unknown[]): readonly NativeInstructionEntry[] {
  const entries: NativeInstructionEntry[] = [];
  for (const entry of data) {
    const record = recordOf(entry, "a plugin");
    const source = record["source"];
    if (source === null || typeof source !== "object" || Array.isArray(source)) {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a plugin that names no source",
        {},
      );
    }
    const sourceRecord = source as Record<string, unknown>;
    const type = sourceRecord["type"];
    if (type !== "builtin" && type !== "package" && type !== "local" && type !== "sdk") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a plugin whose source is of a kind that this adapter does not understand",
        {},
      );
    }
    const id = record["id"];
    const name = typeof id === "string" && id !== "" ? id : nameOfSource(sourceRecord, type);
    const place = sourceRecord["path"];
    entries.push({
      name,
      builtin: type === "builtin",
      ...(typeof place === "string" && place !== "" ? { path: place } : {}),
    });
  }
  return entries;
}

/** The name of a plugin whose id the answer does not carry. */
function nameOfSource(source: Record<string, unknown>, type: string): string {
  if (type === "package") {
    const target = source["target"];
    if (typeof target !== "string" || target === "") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a plugin of a package that names no target",
        {},
      );
    }
    return `package:${target}`;
  }
  if (type === "local") {
    const path = source["path"];
    if (typeof path !== "string" || path === "") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a plugin of the local kind that names no path",
        {},
      );
    }
    return `local:${path}`;
  }
  return type;
}

/**
 * The commands of the instance, as the fixed contract of 2.3.0 states them.
 *
 * A command of the contract carries a name and a description and nothing
 * that says that the runtime owns it. An entry that is not proven to be
 * built in is an additional entry.
 *
 * The description is part of the answer and it is kept: the fixed
 * description of a command is what tells one native command from another
 * command that carries the same name. The description is never written
 * into a diagnosis; the check of the commands names a command by its safe
 * identifier only.
 */
function commandEntriesOf(data: readonly unknown[]): readonly NativeInstructionEntry[] {
  const entries: NativeInstructionEntry[] = [];
  for (const entry of data) {
    const record = recordOf(entry, "a command");
    const name = record["name"];
    if (typeof name !== "string" || name === "") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a command that names nothing",
        {},
      );
    }
    const description = record["description"];
    if (description !== undefined && typeof description !== "string") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a command whose description is not a text",
        {},
      );
    }
    entries.push({
      name,
      builtin: false,
      ...(typeof description === "string" ? { description } : {}),
    });
  }
  return entries;
}

/**
 * The skills of the instance, as the fixed contract of 2.3.0 states them.
 *
 * A skill of the contract carries an id, a name, a path and its content.
 * The path says where the skill lives and not that the runtime owns it:
 * an entry that is not proven to be built in is an additional entry.
 *
 * The path is **kept**, because it is the only metadata that the contract
 * gives for the source of a skill and because the check has to be able to
 * tell the skills of the installation of the runtime from the skills of
 * the daily environment of the user. The path is never written into a
 * diagnosis: the check names the category of the place and the safe
 * identifier of the path.
 *
 * The **id** is kept as well. The runtime builds the address of a skill
 * of itself out of that id and not out of the name that it shows to a
 * human, and the check has to be able to look for that very address.
 */
function skillEntriesOf(data: readonly unknown[]): readonly NativeInstructionEntry[] {
  const entries: NativeInstructionEntry[] = [];
  for (const entry of data) {
    const record = recordOf(entry, "a skill");
    const id = record["id"];
    if (typeof id !== "string" || id === "") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a skill that names no id",
        {},
      );
    }
    const name = record["name"];
    if (typeof name !== "string" || name === "") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a skill that names nothing",
        {},
      );
    }
    const path = record["path"];
    if (path !== undefined && path !== null && typeof path !== "string") {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with a skill whose path is not a text",
        {},
      );
    }
    const autoinvoke = record["autoinvoke"];
    entries.push({
      name,
      id,
      builtin: false,
      ...(typeof path === "string" && path !== "" ? { path } : {}),
      ...(autoinvoke === true ? { autoinvoke: true } : {}),
    });
  }
  return entries;
}

/**
 * The configuration of the instance, as the fixed contract of 2.3.0 states it.
 *
 * The answer is the list of the entries of the configuration itself: a
 * directory entry names a directory of the configuration and a document
 * entry carries the information of a document of the configuration. The
 * answer is not wrapped in an object, and the name of the directory of
 * the configuration is not guessed: it is the path of the entry whose
 * type is `directory`.
 *
 * The information of a document is not thrown away. Every key of it is a
 * **carrier**, and a carrier is reported with the only things that a
 * diagnosis may hold: whether it holds anything, how many things it
 * holds and whether its shape is one that a policy can judge. The value
 * of a carrier never leaves this function: a carrier may hold a
 * credential, and the value of a credential is never read into a fact.
 */
function configOf(answer: unknown): NativeInstructionConfig {
  if (!Array.isArray(answer)) {
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      "the runtime answered with a configuration that is not a list of entries",
      {},
    );
  }
  const configDirs: string[] = [];
  const instructionEntries: string[] = [];
  const kinds: string[] = [];
  const documents: NativeConfigDocument[] = [];
  for (const entry of answer) {
    const record = recordOf(entry, "an entry of the configuration");
    const type = record["type"];
    if (type === "directory") {
      const path = record["path"];
      if (typeof path !== "string" || path === "") {
        throw new MaefError(
          "CAPABILITY_UNAVAILABLE",
          "the runtime answered with a directory of the configuration that names no path",
          {},
        );
      }
      configDirs.push(path);
    } else if (type === "document") {
      const info = record["info"];
      if (info === null || typeof info !== "object" || Array.isArray(info)) {
        throw new MaefError(
          "CAPABILITY_UNAVAILABLE",
          "the runtime answered with a document of the configuration that carries no information",
          {},
        );
      }
      const infoRecord = info as Record<string, unknown>;
      const declared = infoRecord["instructions"];
      if (declared !== undefined) {
        if (!Array.isArray(declared)) {
          throw new MaefError(
            "CAPABILITY_UNAVAILABLE",
            "the runtime answered with a document of the configuration whose instructions are not a list",
            {},
          );
        }
        for (const instruction of declared) {
          if (typeof instruction !== "string" || instruction === "") {
            throw new MaefError(
              "CAPABILITY_UNAVAILABLE",
              "the runtime answered with an instruction of the configuration that names nothing",
              {},
            );
          }
          instructionEntries.push(instruction);
        }
      }
      const path = record["path"];
      const hasPath = typeof path === "string" && path !== "";
      const providers = providersOf(infoRecord);
      documents.push({
        hasPath,
        ...(hasPath ? { path: path as string } : {}),
        carriers: carriersOf(infoRecord),
        ...(providers === undefined ? {} : { providers }),
      });
    } else {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "the runtime answered with an entry of the configuration of a kind that this adapter does not understand",
        {},
      );
    }
    kinds.push(String(type));
  }
  return { configDirs, instructionEntries, kinds, documents };
}

/** The facts of a session, as the host checks them. */
function factsOf(record: NativeSessionRecord): NativeSessionFacts {
  const model =
    record.model && typeof record.model.id === "string" && typeof record.model.providerID === "string"
      ? { providerId: record.model.providerID, modelId: record.model.id }
      : undefined;
  return {
    sessionId: String(record.id),
    parentId:
      typeof record.parentID === "string" && record.parentID !== "" ? record.parentID : null,
    directory: typeof record.location?.directory === "string" ? record.location.directory : "",
    agent: typeof (record as { agent?: unknown }).agent === "string"
      ? ((record as { agent?: string }).agent as string)
      : "",
    ...(model ? { model } : {}),
    ...(Array.isArray(record.permissions) ? { permissions: record.permissions } : {}),
    createdAt:
      typeof record.time?.created === "number"
        ? new Date(record.time.created).toISOString()
        : null,
  };
}
