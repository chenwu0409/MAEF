/**
 * The sources of the instructions that the roles of a run may receive.
 *
 * A role of a run does not only read the message of the host. The runtime
 * may put instructions of its own into the context of a session: a file
 * that is named `AGENTS.md` in the directory of the session or in one of
 * its ancestors, a global configuration directory that holds such a file,
 * a plugin, a command, a skill, an entry that the runtime manages per
 * session, or an entry of the configuration of the instance.
 *
 * The rule of this module is one rule: **an instruction source that a
 * human did not approve is a reason to refuse the run.** The default
 * allowed set is empty, and the run that is approved for the product
 * roles of this repository approves nothing outside the prompt that the
 * host itself writes.
 *
 * Four things are deliberately done here, and they are the four rules of
 * the check:
 *
 * - **No file is read that was not approved.** The check of a file
 *   candidate is a check of its existence. The content of a file that no
 *   human approved is never read, not even to compute a digest of it: a
 *   check must not become a way of loading the very thing it refuses.
 * - **A state that cannot be read is not a state that is empty.** A path
 *   that the file system refuses to answer for — a directory that may
 *   not be entered, a link that cannot be resolved, a fault of the disk
 *   — leaves the check with three answers instead of two, and the third
 *   one is a refusal.
 * - **No final snapshot is claimed.** The instructions that the runtime
 *   really assembles for a session exist only when the session is
 *   assembled, and that happens with the first prompt. The check of the
 *   built-in context keys therefore lives in
 *   `checkBuiltInContextKeys`, which is an **after-the-fact** check: the
 *   host calls it when it reads the context of a session back, and never
 *   before the first prompt, because there is nothing to read before it.
 * - **No diagnosis carries a source.** A problem and its evidence name a
 *   **stable code**, a **kind** and a **count**, and a source is named by
 *   a **safe identifier**: the first twelve hexadecimal digits of the
 *   digest of the value. A name of a plugin, a path of a file, an
 *   identifier of a session, an address of an instruction and the text of
 *   an exception are never written into a diagnosis, because a diagnosis
 *   is read by a human and may be written down.
 *
 * The module decides nothing about the runtime: it reads facts that the
 * adapter gives it and it says whether the run may continue.
 */

import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, readSync, realpathSync, statSync, type Stats } from "node:fs";
import { dirname, isAbsolute, join, parse, resolve } from "node:path";
import {
  checkProviderRouteFacts,
  providerRouteFactsOf,
  verifiedRouteOf,
  type ProviderRouteFacts,
} from "./provider-route.js";
import { safeId } from "./safe-id.js";

export { safeId } from "./safe-id.js";

/** The name of the file that the runtime reads as an instruction. */
export const INSTRUCTION_FILE_NAME = "AGENTS.md";

/**
 * The stable codes of the problems of the check.
 *
 * A code says what kind of failure it is and it never changes with the
 * wording of a sentence. The evidence of a run is read by a human and by
 * a machine, and the machine needs a name that does not move.
 */
export const INSTRUCTION_PROBLEM_CODES = Object.freeze({
  /** A fact that the check needs could not be read. */
  unreadable: "IS-01",
  /** An approved file could not be judged. */
  approvedFile: "IS-02",
  /** The configuration declares an instruction entry that nobody approved. */
  configInstruction: "IS-03",
  /** A carrier of the configuration breaks the policy of the run. */
  configCarrier: "IS-04",
  /** The declaration of the configuration directory does not hold. */
  configDirectory: "IS-05",
  /** The directory of a session is not the approved directory. */
  sessionDirectory: "IS-06",
  /** A session carries an instruction entry that nobody approved. */
  sessionEntry: "IS-07",
  /** A catalogue of the instance holds an entry that nobody approved. */
  catalogueEntry: "IS-08",
  /** A command of the instance is not one of the fixed native candidates. */
  nativeCommand: "IS-09",
  /** The installation of the runtime could not be read. */
  nativeInstallation: "IS-10",
  /** A path of the run is not an absolute and verifiable real path. */
  pathPolicy: "IS-11",
  /** A directory of the sources holds the instruction file of the runtime. */
  instructionFile: "IS-12",
  /** The actual provider of the instance is not the route that was approved. */
  providerRoute: "IS-13",
  /** The provider that the run selected is not a route that was verified. */
  providerSelection: "IS-14",
  /** A document of the configuration comes from a source that was not approved. */
  configDocument: "IS-15",
});

/**
 * The kinds of instruction sources that a human may allow.
 *
 * A source of one kind may not be allowed as a source of another kind: a
 * plugin that was approved as a command is not an approved plugin.
 */
export type InstructionSourceKind =
  | "file"
  | "plugin"
  | "command"
  | "skill"
  | "session_entry"
  | "config_entry";

/** One instruction source that a human approved. */
export interface AllowedInstructionSource {
  readonly kind: InstructionSourceKind;
  /** The absolute path of a file, or the name of an entry. */
  readonly name: string;
  /** The digest of the file; a file may not be allowed without one. */
  readonly sha256?: string;
}

/**
 * One entry of a catalogue of the runtime.
 *
 * The entry carries the name that the runtime gives it and the answer of
 * one question: does the fixed contract of the runtime prove that this
 * entry is one of its own?
 *
 * The answer is the field `builtin` and nothing else, and it is true in
 * one case only: the runtime states it in the source of a plugin
 * (`source.type === "builtin"`). The contract of a command and the
 * contract of a skill carry no source at all, so the answer is false
 * for them and their entries are additional entries.
 *
 * The contract is deliberately narrow. An entry that no human approved
 * is refused, and an entry that the runtime did not prove to be its own
 * is an entry that a human has to approve.
 */
export interface NativeInstructionEntry {
  readonly name: string;
  /**
   * The identifier that the runtime gives to the entry, when it gives one.
   *
   * The identifier of 2.3.0 is a slug in lower case and it is **not** the
   * name of the entry: the runtime registers its own skill `opencode`
   * under the name `OpenCode`, and the address of that skill is built
   * from the identifier and not from the name.
   *
   * The field is optional because the contract of a plugin and the
   * contract of a command carry no identifier. An entry that names no
   * identifier has no address of the runtime, and an entry that has no
   * address of the runtime is refused.
   */
  readonly id?: string;
  /** Whether the fixed contract proves that the entry is one of the runtime's own. */
  readonly builtin: boolean;
  /** The description of the entry, when the fixed contract carries one. */
  readonly description?: string;
  /**
   * The place where the entry lives, when the fixed contract carries one.
   *
   * The path is the **only** metadata that the contract of 2.3.0 gives for
   * the source of a skill, and it is a place and not a value: it may name a
   * directory of the installation of the runtime, a directory of the run or
   * a directory of the daily environment of the user. The check never
   * writes it into a diagnosis; it names the **category** of the place and
   * the safe identifier of the path.
   */
  readonly path?: string;
  /** Whether the entry may be invoked without the user asking for it. */
  readonly autoinvoke?: boolean;
}

/**
 * One carrier of a document of the configuration.
 *
 * A carrier is one key of the information of a document of the
 * configuration: the instructions, the agents, the commands, the skills,
 * the plugins, the servers of MCP, the references, the warming, the
 * providers and the experimental flags.
 *
 * The carrier says whether it holds anything and whether its shape is one
 * that the policy can judge. It never says what it holds: the value of a
 * carrier may hold a credential, and a diagnosis never writes a value.
 */
export interface NativeConfigCarrier {
  /** The name of the key in the information of the document. */
  readonly carrier: string;
  /** The number of things that the carrier holds. */
  readonly count: number;
  /** Whether the carrier holds anything at all. */
  readonly nonEmpty: boolean;
  /** Whether the shape of the carrier is one that the policy can judge. */
  readonly malformed: boolean;
  /**
   * Whether the value of the carrier is the boolean `false` and nothing else.
   *
   * The flag is what tells a carrier that is **off** from a carrier that
   * holds **nothing**: an empty object, an empty text and a `null` hold
   * nothing, and none of them is the switch that the policy of the
   * warming names. The flag is read from the value itself and never
   * from the shape that the value was reduced to.
   */
  readonly strictlyOff: boolean;
  /** The kind of the value of the carrier. */
  readonly shape: "empty" | "false" | "true" | "list" | "map" | "scalar";
  /** The names of the keys of the carrier, when the carrier is a map. */
  readonly keys?: readonly string[];
}

/**
 * The projection of the providers of a document of the configuration.
 *
 * The projection is the part of the providers that the check may look at:
 * the names of the providers, the number of request overrides and the
 * number of credentials that are not a reference to an environment
 * variable. It never holds the credential itself and it never holds the
 * value of a header.
 */
export interface NativeProviderProjection {
  /** The number of providers that the document declares. */
  readonly count: number;
  /** The names of the providers. */
  readonly providerIds: readonly string[];
  /** The number of request overrides: headers, bodies and variants. */
  readonly requestOverrides: number;
  /** The number of credentials that are not a reference to an environment variable. */
  readonly literalCredentials: number;
  /** The number of settings that the fixed contract does not name. */
  readonly unknownSettings: number;
  /**
   * The facts of the route of every provider of the document.
   *
   * The facts hold what the check of the route needs and nothing else:
   * the canonical that the entry names, the **name** of the variable that
   * the credential comes from, the names of the environment variables,
   * the fields that the verified route does not name and the models with
   * the fields of their definitions. The credential itself is never
   * held.
   */
  readonly routes: readonly { readonly providerId: string; readonly facts: ProviderRouteFacts }[];
}

/** One document of the configuration of the instance. */
export interface NativeConfigDocument {
  /** Whether the answer carries the path of the document. */
  readonly hasPath: boolean;
  /** The path of the document, when the answer carries one. */
  readonly path?: string;
  /** The carriers of the document. */
  readonly carriers: readonly NativeConfigCarrier[];
  /** The projection of the providers of the document. */
  readonly providers?: NativeProviderProjection;
}

/** The facts of the configuration of the instance. */
export interface NativeInstructionConfig {
  /**
   * The directories that the instance names for its configuration.
   *
   * The list is empty when the runtime names no directory. The list is
   * then a missing fact and not a fact that says "there is nothing": the
   * check refuses the run rather than trusting a declaration of the
   * caller.
   */
  readonly configDirs: readonly string[];
  /** The instruction entries that the configuration declares. */
  readonly instructionEntries: readonly string[];
  /** The kinds of the entries that the answer of the configuration carried. */
  readonly kinds: readonly string[];
  /** The documents of the configuration, with their carriers. */
  readonly documents?: readonly NativeConfigDocument[];
}

/** One session of the team, as the check needs it. */
export interface InstructionSourceSession {
  readonly sessionId: string;
  readonly role: string;
  /** The directory that the session really works in, read back. */
  readonly directory: string;
}

/**
 * The facts that the check is made of.
 *
 * Every list is a list of what the runtime really answered. A read that
 * failed is written into `unreadable` and never leaves the list empty by
 * accident: an empty list that stands for "we could not look" would hide
 * the very thing the check exists for.
 */
export interface InstructionSourceFacts {
  readonly sessions: readonly InstructionSourceSession[];
  /** The directory of the configuration that the run declares. */
  readonly declaredGlobalConfigDir: string;
  /** The plugins, commands and skills that the instance holds. */
  readonly plugins: readonly NativeInstructionEntry[];
  readonly commands: readonly NativeInstructionEntry[];
  readonly skills: readonly NativeInstructionEntry[];
  /** The instruction entries that every session carries. */
  readonly sessionEntries: readonly {
    readonly sessionId: string;
    readonly entries: readonly string[];
  }[];
  /** The configuration of the instance. */
  readonly config: NativeInstructionConfig;
  /** The reads that could not be made; every one of them is a failure. */
  readonly unreadable: readonly string[];
}

/** The verdict of the check. */
export interface InstructionSourceCheck {
  readonly ok: boolean;
  readonly problems: readonly string[];
  readonly evidence: readonly string[];
}

/**
 * The carriers of one document of the configuration.
 *
 * Every key of the information of the document is a carrier, and a
 * carrier that the fixed contract does not name is a carrier too: it is
 * reported and it is the policy of the run that decides whether it may
 * hold anything.
 */
export function carriersOf(info: Record<string, unknown>): readonly NativeConfigCarrier[] {
  const carriers: NativeConfigCarrier[] = [];
  for (const [name, value] of Object.entries(info)) {
    if (value === undefined) continue;
    carriers.push(carrierOf(name, value));
  }
  return carriers;
}

/** One carrier of the configuration, as a fact that carries no value. */
export function carrierOf(name: string, value: unknown): NativeConfigCarrier {
  if (value === null) {
    return {
      carrier: name,
      count: 0,
      nonEmpty: false,
      malformed: true,
      strictlyOff: false,
      shape: "empty",
    };
  }
  if (Array.isArray(value)) {
    return {
      carrier: name,
      count: value.length,
      nonEmpty: value.length > 0,
      malformed: value.some((item) => item === null || item === undefined),
      strictlyOff: false,
      shape: "list",
    };
  }
  if (typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>);
    return {
      carrier: name,
      count: keys.length,
      nonEmpty: keys.length > 0,
      malformed: false,
      strictlyOff: false,
      shape: keys.length === 0 ? "empty" : "map",
      keys,
    };
  }
  if (typeof value === "boolean") {
    return {
      carrier: name,
      count: 1,
      nonEmpty: value,
      malformed: false,
      // The switch that the policy of the warming names is the boolean
      // `false` and nothing else. Every other boolean is on.
      strictlyOff: value === false,
      shape: value ? "true" : "false",
    };
  }
  if (typeof value === "string") {
    return {
      carrier: name,
      count: 1,
      nonEmpty: value !== "",
      malformed: false,
      strictlyOff: false,
      shape: value === "" ? "empty" : "scalar",
    };
  }
  if (typeof value === "number") {
    return {
      carrier: name,
      count: 1,
      nonEmpty: true,
      malformed: false,
      strictlyOff: false,
      shape: "scalar",
    };
  }
  return {
    carrier: name,
    count: 1,
    nonEmpty: true,
    malformed: true,
    strictlyOff: false,
    shape: "scalar",
  };
}

/**
 * The projection of the providers of one document of the configuration.
 *
 * The projection counts what may change a request to a model: the
 * headers, the bodies, the variants and the settings that the fixed
 * contract does not name. It counts the credentials that are not a
 * reference to an environment variable. It never holds a value.
 */
export function providersOf(info: Record<string, unknown>): NativeProviderProjection | undefined {
  const raw = info["providers"];
  if (raw === undefined) return undefined;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      count: 0,
      providerIds: [],
      requestOverrides: 0,
      literalCredentials: 0,
      unknownSettings: 1,
      routes: [],
    };
  }
  const providers = raw as Record<string, unknown>;
  const providerIds = Object.keys(providers);
  let requestOverrides = 0;
  let literalCredentials = 0;
  let unknownSettings = 0;
  const routes: { providerId: string; facts: ProviderRouteFacts }[] = [];
  for (const id of providerIds) {
    const provider = providers[id];
    if (provider === null || typeof provider !== "object" || Array.isArray(provider)) {
      unknownSettings += 1;
      continue;
    }
    const record = provider as Record<string, unknown>;
    // The facts of the route are read here and not later: the facts hold
    // what the check of the route needs, and they hold no value.
    routes.push({ providerId: id, facts: providerRouteFactsOf(record) });
    if (record["headers"] !== undefined) requestOverrides += 1;
    if (record["body"] !== undefined) requestOverrides += 1;
    const providerSettings = settingsOf(record["settings"], PROVIDER_SETTING_KEYS);
    requestOverrides += providerSettings.requestOverrides;
    literalCredentials += providerSettings.literalCredentials;
    unknownSettings += providerSettings.unknownSettings;
    const models = record["models"];
    if (models === undefined) continue;
    if (models === null || typeof models !== "object" || Array.isArray(models)) {
      unknownSettings += 1;
      continue;
    }
    for (const model of Object.values(models as Record<string, unknown>)) {
      if (model === null || typeof model !== "object" || Array.isArray(model)) {
        unknownSettings += 1;
        continue;
      }
      const modelRecord = model as Record<string, unknown>;
      if (modelRecord["headers"] !== undefined) requestOverrides += 1;
      if (modelRecord["body"] !== undefined) requestOverrides += 1;
      if (modelRecord["variants"] !== undefined) requestOverrides += 1;
      const modelSettings = settingsOf(modelRecord["settings"], MODEL_SETTING_KEYS);
      requestOverrides += modelSettings.requestOverrides;
      literalCredentials += modelSettings.literalCredentials;
      unknownSettings += modelSettings.unknownSettings;
    }
  }
  return {
    count: providerIds.length,
    providerIds,
    requestOverrides,
    literalCredentials,
    unknownSettings,
    routes,
  };
}

/** The settings that the fixed contract of a provider names. */
export const PROVIDER_SETTING_KEYS: readonly string[] = Object.freeze([
  "timeout",
  "headerTimeout",
  "chunkTimeout",
  "compaction",
  "cache",
  "transport",
  "encoding",
  "tls",
]);

/** The settings that the fixed contract of a model names. */
export const MODEL_SETTING_KEYS: readonly string[] = Object.freeze([
  "compaction",
  "cache",
  "encoding",
]);

/**
 * The settings of a provider or of a model, counted.
 *
 * A setting that the fixed contract does not name is counted, because a
 * setting that nobody read may carry anything. A credential is counted
 * unless it is a reference to an environment variable, in the two shapes
 * that the fixed contract allows: the object `{env: NAME}` and the text
 * `{env:NAME}`.
 */
export function settingsOf(
  raw: unknown,
  known: readonly string[],
): {
  readonly requestOverrides: number;
  readonly literalCredentials: number;
  readonly unknownSettings: number;
} {
  if (raw === undefined) {
    return { requestOverrides: 0, literalCredentials: 0, unknownSettings: 0 };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { requestOverrides: 0, literalCredentials: 0, unknownSettings: 1 };
  }
  const requestOverrides = 0;
  let literalCredentials = 0;
  let unknownSettings = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key === "apiKey") {
      if (!isEnvironmentReference(value)) literalCredentials += 1;
      continue;
    }
    if (!known.includes(key)) unknownSettings += 1;
  }
  return { requestOverrides, literalCredentials, unknownSettings };
}

/** Whether a value is a reference to an environment variable. */
export function isEnvironmentReference(value: unknown): boolean {
  if (typeof value === "string") {
    return /^\{env:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value as Record<string, unknown>);
  if (keys.length !== 1 || keys[0] !== "env") return false;
  const name = (value as Record<string, unknown>)["env"];
  return typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
}


/**
 * The state of one path of the file system.
 *
 * The check needs three answers and not two. A path that is there, a
 * path that is certainly not there, and a path whose state could not be
 * read: a directory that may not be entered, a link that cannot be
 * resolved, a fault of the disk.
 *
 * The third answer is not "not there". A check that could not look may
 * not say that there is nothing to find: the state `undetermined` is a
 * failure of the check and the run is refused.
 */
export type InstructionSourceState = "present" | "absent" | "undetermined";

/**
 * The reader of the file system that the check uses.
 *
 * The reader is an argument so that the check is a pure function in the
 * tests: a test says which files exist, which files cannot be read, and
 * the check says what it would do with them. The reader of the host
 * reads the file system of the machine.
 */
export interface InstructionSourceReader {
  /** The state of the path as a file. */
  fileState(path: string): InstructionSourceState;
  /** The state of the path as a directory. */
  directoryState(path: string): InstructionSourceState;
  /** The chain of the ancestors of a directory, up to the root of the volume. */
  ancestorsOf(directory: string): readonly string[];
  /**
   * The digest of the content of a file, or null when it cannot be read.
   *
   * The digest is asked only of a file that a human approved. The reader
   * is never asked about the content of a file that no human approved: a
   * check must not become a way of loading the very thing it refuses.
   */
  fileDigest(path: string): string | null;
  /**
   * The real path of a path, or null when it cannot be determined.
   *
   * The real path is what the file system answers after it resolved every
   * link on the way. A path whose real path is not the path that was
   * named is an alias, and an alias is refused by the policy of the run:
   * a check may not call two names one place because two strings look
   * alike.
   */
  realPath(path: string): string | null;
}

/** The reader that reads the file system of the machine. */
export const nodeInstructionSourceReader: InstructionSourceReader = Object.freeze({
  fileState: (path: string): InstructionSourceState => stateOf(path, "file"),
  directoryState: (path: string): InstructionSourceState => stateOf(path, "directory"),
  ancestorsOf,
  fileDigest(path: string): string | null {
    try {
      return createHash("sha256").update(readFileSync(path)).digest("hex");
    } catch {
      return null;
    }
  },
  realPath(path: string): string | null {
    try {
      return realpathSync(path);
    } catch {
      return null;
    }
  },
});

/**
 * The state of one path of the file system of the machine.
 *
 * The state is read with one call and one failure is enough to make the
 * state unknown: a path that is there but is not the kind of thing that
 * was asked for is not a path that is "not there", and neither is a path
 * that the file system refused to answer for.
 */
function stateOf(path: string, kind: "file" | "directory"): InstructionSourceState {
  let stats: Stats;
  try {
    stats = statSync(path);
  } catch (error) {
    return stateOfFailure((error as NodeJS.ErrnoException | undefined)?.code);
  }
  const isIt = kind === "file" ? stats.isFile() : stats.isDirectory();
  return isIt ? "present" : "undetermined";
}

/**
 * The state that a failure of the file system leaves behind.
 *
 * Only two answers of the file system prove that a path is not there:
 * the path itself is missing (`ENOENT`) or one of its parents is not a
 * directory (`ENOTDIR`). Every other failure leaves the state of the
 * path unknown: a directory that may not be entered (`EACCES`,
 * `EPERM`), a fault of the disk (`EIO`), a link that cannot be resolved
 * (`ELOOP`), a name that the system cannot hold (`ENAMETOOLONG`).
 *
 * An unknown state is not "absent": the check refuses the run.
 */
export function stateOfFailure(code: string | undefined): InstructionSourceState {
  if (code === "ENOENT" || code === "ENOTDIR") return "absent";
  return "undetermined";
}

/**
 * The chain of the ancestors of a directory, up to the root of the volume.
 *
 * The chain is the **upper bound** of the discovery of the runtime: the
 * runtime stops its search at the project directory or at the home
 * directory of the user, and this chain goes on to the root of the volume.
 * A candidate that is not in this chain is in no chain of the runtime
 * either, and a candidate that is in this chain is in the chain of the
 * runtime in at least one of its two rules.
 */
export function ancestorsOf(directory: string): readonly string[] {
  const absolute = resolve(directory);
  const root = parse(absolute).root;
  const chain: string[] = [];
  let current = absolute;
  for (;;) {
    chain.push(current);
    if (current === root) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return chain;
}

/**
 * The built-in context keys that the plan proposes to allow.
 *
 * The set is a **proposal** and not an approval: the plan of the run
 * records it as the candidate set, and the check of the keys is an
 * after-the-fact check. The key `core/instructions` is deliberately not
 * in the set: that key carries the instructions that the runtime found,
 * and it is the one thing that the check of the sources has to judge.
 */
export const PROPOSED_BUILTIN_CONTEXT_KEYS: readonly string[] = Object.freeze([
  "core/codemode",
  "core/date",
  "core/environment",
  "core/reference-guidance",
  "core/skill-guidance",
  "core/mcp-guidance",
  "core/packages/gaxios",
]);

/**
 * Check the built-in context keys that a session really carried.
 *
 * This is the **after-the-fact** half of the rule. It is called when the
 * host reads the context of a session back, never before the first
 * prompt: before the first prompt there is no assembled context, and a
 * check that would claim one would be a check of nothing.
 *
 * A key that no human approved is a failure and not a warning: the key
 * set that the runtime assembles is not known in advance, and an unknown
 * key may carry instructions of its own.
 */
export function checkBuiltInContextKeys(
  keys: readonly string[],
  allowed: readonly string[] = PROPOSED_BUILTIN_CONTEXT_KEYS,
): InstructionSourceCheck {
  const problems: string[] = [];
  const evidence: string[] = [];
  const allowedKeys = new Set(allowed);
  for (const key of keys) {
    if (allowedKeys.has(key)) {
      evidence.push(`the context carries the built-in key ${key}`);
      continue;
    }
    problems.push(`the context carries the key ${key} that no human approved`);
  }
  if (keys.length === 0) {
    problems.push("the context carries no key at all, so the context cannot be judged");
  }
  evidence.push(`${keys.length} built-in context keys were read back`);
  return { ok: problems.length === 0, problems, evidence };
}

/**
 * The rule that one carrier of the configuration obeys.
 *
 * - `not_instruction_bearing`: the carrier does not take part in the
 *   check of the instruction sources and is left alone;
 * - `empty`: the carrier may be absent, and it may not hold anything;
 * - `warming_off`: the carrier may be absent or explicitly `false`;
 * - `minimal_providers`: the carrier holds the approved providers and
 *   nothing that would change a request.
 */
export type ConfigCarrierRule =
  | "not_instruction_bearing"
  | "empty"
  | "warming_off"
  | "minimal_providers";

/** The policy of the carriers of the configuration. */
export interface InstructionCarrierPolicy {
  /** The name of the policy; it is bound to one run and one version. */
  readonly id: string;
  /** The rule of every carrier that the policy knows. */
  readonly rules: Readonly<Record<string, ConfigCarrierRule>>;
}

/**
 * The context that the policy of the carriers is judged against.
 *
 * The context carries the **selection of the run**: the provider and the
 * model that the owner chose once for the three roles. The selection is
 * not an optional part of the context: the check of the actual entry of
 * the provider has to be compared with a selection that exists, and a
 * check that could be called without one would be a check that could be
 * skipped.
 */
export interface InstructionCarrierContext {
  /** The providers that a human approved for the run. */
  readonly approvedProviderIds: readonly string[];
  /** The provider that the run selected for the three roles. */
  readonly selectedProviderId: string;
  /** The model that the run selected for the three roles. */
  readonly selectedModelId: string;
}

/**
 * The policy of the carriers for the run-02 exercise.
 *
 * The policy is **bound to this run**: it is the policy of a run that
 * approves the minimal provider configuration of one isolated instance
 * and nothing else. It is not a general rule and it is not an exemption
 * for any other run.
 *
 * The classification of the thirty keys of the fixed contract of 2.3.0
 * is this one:
 *
 * - **approved**: `providers`, and only the approved provider without a
 *   request override and without a literal credential;
 * - **forbidden**: `instructions`, `agents`, `default_agent`, `commands`,
 *   `skills`, `plugins`, `mcp`, `references`, `permissions`, `policies`,
 *   `experimental` and `warming`, all of which may hold instructions or
 *   start work of their own;
 * - **not a part of this check**: `$schema`, `shell`, `model`, `update`,
 *   `share`, `enterprise`, `username`, `timezone`, `snapshots`,
 *   `watcher`, `formatter`, `lsp`, `media`, `tool_output`, `compaction`,
 *   `websearch` and `worktree`, none of which carries an instruction
 *   into the context of a session.
 */
export const RUN02_INSTRUCTION_POLICY: InstructionCarrierPolicy = Object.freeze({
  id: "run-02-minimal-v1",
  rules: Object.freeze({
    $schema: "not_instruction_bearing",
    shell: "not_instruction_bearing",
    model: "not_instruction_bearing",
    default_agent: "empty",
    update: "not_instruction_bearing",
    share: "not_instruction_bearing",
    enterprise: "not_instruction_bearing",
    username: "not_instruction_bearing",
    timezone: "not_instruction_bearing",
    permissions: "empty",
    policies: "empty",
    agents: "empty",
    snapshots: "not_instruction_bearing",
    watcher: "not_instruction_bearing",
    formatter: "not_instruction_bearing",
    lsp: "not_instruction_bearing",
    media: "not_instruction_bearing",
    tool_output: "not_instruction_bearing",
    mcp: "empty",
    compaction: "not_instruction_bearing",
    skills: "empty",
    commands: "empty",
    instructions: "empty",
    references: "empty",
    websearch: "not_instruction_bearing",
    plugins: "empty",
    worktree: "not_instruction_bearing",
    warming: "warming_off",
    providers: "minimal_providers",
    experimental: "empty",
  }),
});

/**
 * A command that the fixed installation of the runtime registers itself.
 *
 * The candidate is a **pair** of a name and of the description that the
 * fixed contract states, and a **marker**: the bytes of the installation
 * that prove that the runtime registers the command by itself.
 *
 * The candidate is not a permission. It says that a command that the
 * instance shows is one that the installation itself put there, and it
 * says nothing about the right to run it. The run of the exercise never
 * calls a command at all.
 */
export interface NativeCommandCandidate {
  readonly name: string;
  readonly description: string;
  readonly marker: string;
}

/**
 * The commands that the installation of OpenCode 2.3.0 registers itself.
 *
 * The three candidates are the three registrations that the installation
 * makes without a gate of the configuration:
 *
 * - `init` and `review` are registered by the plugin `opencode.command`
 *   through `command.transform`; both of them execute by sending a
 *   prompt to the session;
 * - `goal` is registered by the plugin `opencode.goal` through
 *   `command.transform` as well, and the plugin holds no gate of the
 *   configuration.
 *
 * The command `schedule` is **not** a candidate: the installation
 * registers it only when `experimental.schedules` is on, and the policy
 * of the carriers forbids that flag. A command that is not one of these
 * three is refused, and the refusal does not depend on the name of the
 * command.
 */
export const NATIVE_COMMAND_CANDIDATES: readonly NativeCommandCandidate[] = Object.freeze([
  Object.freeze({
    name: "init",
    description: "guided AGENTS.md setup",
    marker: 'name:"init",description:"guided AGENTS.md setup"',
  }),
  Object.freeze({
    name: "review",
    description: "review changes [commit|branch|pr], defaults to uncommitted",
    marker:
      'name:"review",description:"review changes [commit|branch|pr], defaults to uncommitted"',
  }),
  Object.freeze({
    name: "goal",
    description: "keep working until an objective is met [pause|resume|clear]",
    marker:
      'name:"goal",description:"keep working until an objective is met [pause|resume|clear]"',
  }),
]);

/**
 * The facts that the installation of the runtime gives.
 *
 * The facts are the digest of the file and the markers that were found in
 * it. A fact that is missing is not a fact that says "nothing is there".
 */
export interface NativeInstallationFacts {
  /** The digest of the installation, or null when it could not be read. */
  readonly sha256: string | null;
  /** The markers that the installation really holds. */
  readonly markers: readonly string[];
}

/**
 * The facts about the commands of the instance and the installation that
 * registered them.
 */
export interface NativeCommandFacts {
  /** The installation of the runtime, or null when it could not be read. */
  readonly installation: NativeInstallationFacts | null;
}

/**
 * The reader of the installation of the runtime.
 *
 * The reader reads the file once, in pieces, and answers two things: the
 * digest of the file and the markers that the file really holds. The
 * reader never writes anything and never keeps the file in memory.
 */
export interface NativeInstallationReader {
  read(path: string, markers: readonly string[]): NativeInstallationFacts | null;
}

/** The size of one piece of the installation. */
const INSTALLATION_CHUNK = 1024 * 1024;

/** The reader that reads the installation of the machine. */
export const nodeNativeInstallationReader: NativeInstallationReader = Object.freeze({
  read(path: string, markers: readonly string[]): NativeInstallationFacts | null {
    let handle: number | undefined;
    try {
      handle = openSync(path, "r");
    } catch {
      return null;
    }
    try {
      const needles = markers.map((marker) => ({
        marker,
        needle: Buffer.from(marker, "utf8"),
      }));
      const overlap = needles.reduce((longest, entry) => Math.max(longest, entry.needle.length - 1), 0);
      const hash = createHash("sha256");
      const buffer = Buffer.allocUnsafe(INSTALLATION_CHUNK);
      const found = new Set<string>();
      let tail = Buffer.alloc(0);
      for (;;) {
        const read = readSync(handle, buffer, 0, buffer.length, null);
        if (read <= 0) break;
        const chunk = Buffer.from(buffer.subarray(0, read));
        hash.update(chunk);
        const window = Buffer.concat([tail, chunk]);
        for (const entry of needles) {
          if (found.has(entry.marker)) continue;
          if (window.indexOf(entry.needle) >= 0) found.add(entry.marker);
        }
        tail = Buffer.from(window.subarray(Math.max(0, window.length - overlap)));
      }
      return { sha256: hash.digest("hex"), markers: [...found] };
    } catch {
      return null;
    } finally {
      if (handle !== undefined) {
        try {
          closeSync(handle);
        } catch {
          // A handle that cannot be closed is not a reason to fail the
          // check: the facts were read already.
        }
      }
    }
  },
});

/**
 * The category of the place where an entry of a catalogue lives.
 *
 * The category is the **reason** that the check may accept an entry or
 * that it has to refuse it. It is a closed list, and every category is
 * proved by a fact and never guessed:
 *
 * - `runtime-embedded`: the place is a `skill://` address of the runtime
 *   itself, so the content is inside the installation and not on the disk
 *   of the user;
 * - `runtime-installation`: the place is a file of the installation of the
 *   runtime, whose digest the run pinned;
 * - `approved-root`: the place is inside a directory that the run approved;
 * - `unapproved`: the place is somewhere else, and the check cannot say
 *   whose place it is;
 * - `unknown`: the answer of the runtime carried no place at all.
 *
 * The last two categories are refusals, and they stay refusals: a place
 * that cannot be attributed is not the place of the runtime.
 *
 * **A category is a diagnosis and never a proof.** The classification
 * names the *place* of an entry; it says nothing about *who* put the entry
 * there. A `skill://` address that no installation registers and a file
 * that lies next to the binary are places of the runtime in the shape of
 * the answer, and neither of them is evidence. The acceptance of an entry
 * is decided by the rules of the check itself (a fact of the fixed native
 * contract, an approval of a human, or a registration that the **pinned**
 * installation really holds).
 */
export type NativeSourceCategory =
  | "runtime-embedded"
  | "runtime-installation"
  | "approved-root"
  | "unapproved"
  | "unknown";

/** The places that the classification of a source is made against. */
export interface SourceAnchors {
  /** The directory of the installation of the runtime that the run pinned. */
  readonly installationRoot?: string;
  /** The directories that the run approved. */
  readonly approvedRoots?: readonly string[];
}

/**
 * The category of the place where an entry of a catalogue lives.
 *
 * The classification is made on the **place** and never on the name of an
 * entry: a name may be anything, and a name that a user chose may even
 * be the name of a skill of the runtime.
 */
export function classifySource(
  path: string | undefined,
  anchors: SourceAnchors = {},
): NativeSourceCategory {
  const trimmed = (path ?? "").trim();
  if (trimmed === "") return "unknown";
  if (/^skill:\/\/[^/]+\/SKILL\.md$/i.test(trimmed)) return "runtime-embedded";
  if (!isAbsolute(trimmed)) return "unapproved";
  const target = resolve(trimmed).replace(/[\\/]+$/, "");
  const installation = anchors.installationRoot;
  if (installation !== undefined && installation.trim() !== "") {
    if (isInsidePath(target, resolve(installation))) return "runtime-installation";
  }
  for (const root of anchors.approvedRoots ?? []) {
    if (root.trim() === "") continue;
    if (isInsidePath(target, resolve(root))) return "approved-root";
  }
  return "unapproved";
}

/** Whether a path lies inside a directory. */
function isInsidePath(target: string, root: string): boolean {
  const normalizedRoot = root.replace(/[\\/]+$/, "");
  if (samePath(target, normalizedRoot)) return true;
  const prefix = normalizedRoot.endsWith("\\") || normalizedRoot.endsWith("/") ? normalizedRoot : `${normalizedRoot}\\`;
  const candidate = process.platform === "win32" ? target.toLowerCase() : target;
  const compared = process.platform === "win32" ? prefix.toLowerCase() : prefix;
  return candidate.startsWith(compared) || candidate.startsWith(prefix);
}

/**
 * The declaration of a provider that the run approved.
 *
 * The declaration is the **approved document** of the configuration of the
 * run: the file that the run itself wrote into the configuration directory
 * that it declared. The runtime answers with the configuration that it
 * **loaded**, and a loaded configuration is not the declaration: the
 * runtime expands a reference to an environment variable when it loads a
 * document, and the answer then carries the value of the variable where
 * the declaration carries the reference.
 *
 * The facts of the declaration therefore hold the **name** of the variable
 * that the credential comes from and never the credential itself, and the
 * check of the credential is made against the declaration and never
 * against the value that the runtime projected.
 */
export interface ApprovedProviderDeclaration {
  readonly providerId: string;
  readonly facts: ProviderRouteFacts;
}

/**
 * One document of the configuration that the run approved.
 *
 * The document is the **file** that the run wrote into the configuration
 * directory that it declared, and the projection of its providers is the
 * projection of the file and not the projection of the answer of the
 * runtime: the runtime expands a reference to an environment variable
 * when it loads a document, and the file keeps the reference.
 */
export interface ApprovedConfigurationDocument {
  /** The absolute path of the file of the document. */
  readonly path: string;
  /** The projection of the providers of the file. */
  readonly providers?: NativeProviderProjection;
}

/**
 * The options of the check of the instruction sources.
 *
 * The options are the parts of the check that are bound to one run: the
 * policy of the carriers, the directory that the run approved and the
 * installation of the runtime. A check without the options is the
 * general check of the module, and it judges the sources and nothing else.
 */
export interface InstructionSourceCheckOptions {
  /** The policy of the carriers of the configuration. */
  readonly carrierPolicy?: InstructionCarrierPolicy;
  /** The context that the policy of the carriers is judged against. */
  readonly carrierContext?: InstructionCarrierContext;
  /** The directory that the run approved for the sessions of the team. */
  readonly approvedDirectory?: string;
  /** The facts about the installation of the runtime. */
  readonly nativeCommands?: NativeCommandFacts;
  /**
   * The places that the classification of a source is made against.
   *
   * The anchors do not approve anything: they say where the runtime and
   * the run live, and the check uses them to name the **category** of the
   * place of an entry of a catalogue. An entry of a place that is neither
   * of the two is refused whatever the anchors say.
   */
  readonly sourceAnchors?: SourceAnchors;
  /**
   * The declarations of the providers that the run approved.
   *
   * The declarations are the declaration of the **run**: they say which
   * providers the run approved at all. They are used for that question
   * and for nothing else.
   *
   * They never explain a value that the runtime projected in a document
   * of an unknown origin: the value of a credential is read with the
   * semantics of the runtime only in the document that the run attributed
   * to an approved file, and the declaration of that file is the source
   * of truth there. The check never counts the value of a credential: it
   * compares the **declaration** with the route that this repository has
   * verified.
   */
  readonly approvedProviders?: readonly ApprovedProviderDeclaration[];
  /**
   * The documents of the configuration that the run approved.
   *
   * The list is what makes the **attribution** of a document possible: a
   * document of the answer of the runtime that names no file, that names
   * a file outside the directories that the run approved, or that names a
   * file inside them that no human approved is refused instead of being
   * judged. Only the document that names one of these files may be read
   * with the semantics of the runtime that this repository has verified.
   */
  readonly approvedDocuments?: readonly ApprovedConfigurationDocument[];
}

/**
 * Check the instruction sources of a run.
 *
 * The check refuses the run when
 *
 * - a source that no human approved was found;
 * - a fact that the check needs could not be read;
 * - the directory of the configuration that the run declares is not the
 *   directory that the instance names;
 * - a carrier of the configuration breaks the policy of the run;
 * - the directory of a session is not the directory that the run approved;
 * - a command of the instance is not one of the fixed native candidates,
 *   or the installation does not prove that the runtime registered it.
 *
 * The check never refuses a run because of a source that was approved and
 * that was found unchanged.
 */
export function checkInstructionSources(
  facts: InstructionSourceFacts,
  allowed: readonly AllowedInstructionSource[],
  reader: InstructionSourceReader = nodeInstructionSourceReader,
  options: InstructionSourceCheckOptions = {},
): InstructionSourceCheck {
  const problems: string[] = [];
  const evidence: string[] = [];

  // 1. Every read that failed is a failure of the check itself.
  if (facts.unreadable.length > 0) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.unreadable}] a fact of the instruction sources could not be read (count=${facts.unreadable.length})`,
    );
  }

  // 2. The files that a human approved are read and compared. These are
  //    the only files whose content the check ever reads: an approved
  //    file whose content changed is not the approved file.
  judgeApprovedFiles(allowed, reader, problems, evidence);

  // 3. The configuration of the instance: the carriers of the documents
  //    are judged against the policy of the run.
  if (options.carrierPolicy !== undefined) {
    const context = options.carrierContext;
    if (context === undefined) {
      // A policy without a selection is a policy that could not judge the
      // route of the instance. The check is refused instead of skipped.
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.providerSelection}] the run selected no provider and no model, so the actual provider of the instance cannot be checked`,
      );
    } else {
      judgeCarriers(
        facts.config,
        options.carrierPolicy,
        context,
        options,
        problems,
        evidence,
      );
    }
  }

  // 4. The instruction entries that the configuration declares. An entry
  //    of the configuration is a source like any other: it needs an
  //    approval of its own.
  for (const entry of facts.config.instructionEntries) {
    if (allowedEntryOf(allowed, "config_entry", entry) !== undefined) {
      evidence.push(`the configuration declares an approved instruction entry (id=${safeId(entry)})`);
      continue;
    }
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.configInstruction}] the configuration of the instance declares an instruction entry that no human approved (id=${safeId(entry)})`,
    );
  }
  evidence.push(
    `the configuration of the instance carries ${facts.config.kinds.length} entries of the kinds ${facts.config.kinds.join(", ")}`,
  );

  // 5. The directory of the configuration: the declaration of the run is
  //    checked against the instance, and a missing fact is a failure.
  const declared = facts.declaredGlobalConfigDir.trim();
  if (declared === "") {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.configDirectory}] the run names no directory of the configuration of the isolated instance`,
    );
  } else {
    const state = reader.directoryState(declared);
    if (state === "undetermined") {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configDirectory}] the configuration directory that the run declares could not be read, so its sources cannot be checked (id=${safeId(declared)})`,
      );
    } else if (state === "absent") {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configDirectory}] the configuration directory that the run declares does not exist, so its sources cannot be checked (id=${safeId(declared)})`,
      );
    } else if (facts.config.configDirs.length === 0) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configDirectory}] the instance names no directory of its configuration, so the declared directory cannot be verified (id=${safeId(declared)})`,
      );
    } else {
      // The declared directory has to be an absolute path whose real path
      // is the path that was named: an alias is refused, because the
      // check may not call two names one place.
      const verdict = judgeRealPath(declared, reader);
      if (!verdict.ok) {
        problems.push(
          `[${INSTRUCTION_PROBLEM_CODES.pathPolicy}] the configuration directory that the run declares is not a verifiable real path: ${verdict.reason} (id=${safeId(declared)})`,
        );
      } else if (!facts.config.configDirs.some((named) => samePath(named, declared))) {
        problems.push(
          `[${INSTRUCTION_PROBLEM_CODES.configDirectory}] the instance does not name the configuration directory that the run declares (declared=${safeId(declared)}, named=${facts.config.configDirs.map(safeId).join(",")})`,
        );
      } else {
        evidence.push(
          `the instance uses the configuration directory that the run declares (id=${safeId(declared)})`,
        );
      }
    }
  }

  // 6. Every directory that the instance names for its configuration is a
  //    candidate: a file of instructions may sit in any of them.
  for (const directory of facts.config.configDirs) {
    if (directory.trim() === "") continue;
    judgeDirectory(directory, declared, allowed, reader, problems, evidence);
  }

  // 7. The sessions of the team and the files around them.
  for (const session of facts.sessions) {
    const identity = safeId(session.sessionId);
    if (session.directory.trim() === "") {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.sessionDirectory}] a session names no directory, so its sources cannot be checked (id=${identity})`,
      );
      continue;
    }
    const state = reader.directoryState(session.directory);
    if (state === "undetermined") {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.sessionDirectory}] the directory of a session could not be read, so its sources cannot be checked (id=${identity})`,
      );
      continue;
    }
    if (state === "absent") {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.sessionDirectory}] the directory of a session does not exist, so its sources cannot be checked (id=${identity})`,
      );
      continue;
    }
    // The path of the session has to be an absolute and verifiable real
    // path, and it has to be the directory that the run approved. A
    // clean list of one directory is not a guarantee for a session that
    // works in another one.
    if (options.approvedDirectory !== undefined) {
      const verdict = judgeRealPath(session.directory, reader);
      if (!verdict.ok) {
        problems.push(
          `[${INSTRUCTION_PROBLEM_CODES.pathPolicy}] the directory of a session is not a verifiable real path: ${verdict.reason} (id=${identity})`,
        );
        continue;
      }
      if (!samePath(session.directory, options.approvedDirectory)) {
        problems.push(
          `[${INSTRUCTION_PROBLEM_CODES.sessionDirectory}] the directory of a session is not the directory that the run approved (id=${identity}, actual=${safeId(session.directory)}, approved=${safeId(options.approvedDirectory)})`,
        );
        continue;
      }
    }
    // The chain of the ancestors of the directory of the session: the
    // runtime looks for the instruction file of the runtime in it, and
    // the level says how far up the file sits (0 is the directory
    // itself, 1 is its parent, and so on).
    const chain = reader.ancestorsOf(session.directory);
    chain.forEach((ancestor, level) => {
      judgeInstructionFile(
        ancestor,
        join(ancestor, INSTRUCTION_FILE_NAME),
        allowed,
        reader,
        problems,
        evidence,
        level,
      );
    });
  }

  // 8. The instruction entries that the runtime manages per session.
  for (const entry of facts.sessionEntries) {
    for (const name of entry.entries) {
      if (allowedEntryOf(allowed, "session_entry", name) !== undefined) {
        evidence.push(
          `a session carries an approved instruction entry (id=${safeId(entry.sessionId)}, entry=${safeId(name)})`,
        );
        continue;
      }
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.sessionEntry}] a session carries an instruction entry that no human approved (id=${safeId(entry.sessionId)}, entry=${safeId(name)})`,
      );
    }
  }

  // 9. The catalogues of the instance.
  //
  //    An entry of a catalogue is accepted in three cases and refused in
  //    every other one:
  //
  //    - the **fixed native contract** says that the entry is one of the
  //      runtime itself. The contract states it in one field only, for a
  //      plugin: `source.type === "builtin"`. A skill of the contract has
  //      no such field, so no skill is ever accepted by the shape of the
  //      answer;
  //    - a human approved the entry by its name;
  //    - the **pinned installation** holds the registration of that very
  //      entry: the place of the entry is the address that the runtime
  //      gives to a skill of itself, and the bytes of the installation
  //      really hold that address. The digest of the installation is what
  //      makes the proof a proof, and the address is what makes it the
  //      proof of *this* entry and not of another one.
  //
  //    The **place** of an entry never accepts it. A `skill://` address
  //    that no installation registers and a file that lies next to the
  //    binary are places, and a place is not evidence. The category of the
  //    place is the diagnosis that the refusal carries, nothing more.
  const catalogues: readonly {
    readonly kind: InstructionSourceKind;
    readonly entries: readonly NativeInstructionEntry[];
  }[] = [
    { kind: "plugin", entries: facts.plugins },
    { kind: "skill", entries: facts.skills },
  ];
  const anchors = options.sourceAnchors ?? {};
  const installation = options.nativeCommands?.installation ?? null;
  const installationProven = installation !== null;
  for (const catalogue of catalogues) {
    const refused = new Map<
      NativeSourceCategory,
      { count: number; ids: string[]; reason?: string }
    >();
    for (const entry of catalogue.entries) {
      if (entry.builtin) {
        // The fixed contract says that the entry is one of the runtime
        // itself. The entry is the runtime and not a source that a user
        // added, and it is written down so that the reader of the
        // evidence sees it.
        evidence.push(`the instance holds its own ${catalogue.kind} (id=${safeId(entry.name)})`);
        continue;
      }
      if (allowedEntryOf(allowed, catalogue.kind, entry.name) !== undefined) {
        evidence.push(
          `the instance holds an approved ${catalogue.kind} (id=${safeId(entry.name)})`,
        );
        continue;
      }
      const category = classifySource(entry.path, anchors);
      const address = runtimeAddressOf(entry);
      if (address !== undefined && installationProven && installation.markers.includes(address)) {
        // The pinned installation really holds the registration of this
        // entry. This is the only proof that a place can carry.
        evidence.push(
          `the pinned installation of the runtime holds the registration of a ${catalogue.kind} of itself (category=${category}, id=${safeId(entry.name)}${entry.autoinvoke === true ? ", autoinvoke=yes" : ""})`,
        );
        continue;
      }
      collectRefusal(
        refused,
        category,
        entry,
        refusalReasonOf(entry, address, installationProven),
      );
    }
    for (const [category, group] of refused) {
      const ids = group.ids.slice(0, 8).join(",");
      const more = group.count > group.ids.slice(0, 8).length ? ", ..." : "";
      const reason = group.reason === undefined ? "" : `, reason=${group.reason}`;
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}] the instance holds ${group.count} additional ${catalogue.kind}(s) of a source that no human approved (category=${category}${reason}, ids=${ids}${more})`,
      );
    }
  }

  // 10. The commands of the instance. A command of the fixed contract
  //     carries no source, so no command is proven to be one of the
  //     runtime itself: a command is either one of the fixed native
  //     candidates, and the installation proves it, or it is refused.
  judgeCommands(facts.commands, allowed, options, problems, evidence);

  return { ok: problems.length === 0, problems, evidence };
}

/**
 * Judge the carriers of the documents of the configuration.
 *
 * Every **document** is judged on its own. The carriers of the documents
 * are not gathered into one set before they are judged: a value that is
 * read out of a shape that several documents share is not the value of
 * any document, and a policy that is judged on such a value judges
 * something that no human wrote. The rule of the warming is the clearest
 * case: an empty object, an empty text and a `null` all mean "holds
 * nothing" once they are reduced to a shape, and none of them is the
 * switch that the policy names.
 *
 * A carrier that the policy does not name is refused, and its name is
 * written as a safe identifier: the name comes from a document that
 * nobody approved and it may be anything.
 */
function judgeCarriers(
  config: NativeInstructionConfig,
  policy: InstructionCarrierPolicy,
  context: InstructionCarrierContext,
  options: InstructionSourceCheckOptions,
  problems: string[],
  evidence: string[],
): void {
  const documents = config.documents;
  if (documents === undefined || documents.length === 0) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration of the instance carries no document, so its carriers cannot be judged`,
    );
    return;
  }

  // The selection of the run is judged first: the route that the
  // configuration really uses can only be compared with a selection that
  // is a route that this repository has verified.
  if (verifiedRouteOf(context.selectedProviderId) === null) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.providerSelection}] the provider that the run selected is not a route that this repository has verified for OpenCode 2.3.0 (id=${safeId(context.selectedProviderId)})`,
    );
  }
  if (context.selectedModelId.trim() === "") {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.providerSelection}] the run selected no model, so the actual model of the instance cannot be checked`,
    );
  }

  let sawProviders = false;
  let refusedProviders = false;
  for (const document of documents) {
    // The attribution of the document comes first: a document that names
    // a file outside the directories that the run approved is a document
    // of somebody else, and no carrier of it may be judged as if the run
    // had approved it.
    const attribution = attributeDocument(document, options);
    if (!attribution.ok) {
      // The document cannot be attributed to an approved declaration of
      // the run, so none of its carriers may be judged as if the run had
      // approved them. The reason says **why** the document is refused:
      // no path at all, a path outside the approved roots, or a path
      // inside an approved root that names no approved document. The
      // three cases are different, and one reason for the three of them
      // would hide the difference.
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configDocument}] a document of the configuration of the instance is refused (reason=${attribution.reason ?? "unknown"}, id=${safeId(document.path ?? "")})`,
      );
      if ((document.providers?.count ?? 0) > 0) refusedProviders = true;
      continue;
    }
    const declarations = attribution.declarations;
    for (const carrier of document.carriers) {
      const name = carrier.carrier;
      const rule = policy.rules[name];
      if (rule === undefined) {
        // The name of a carrier that the policy does not name comes from
        // a document that nobody approved: it is written as a safe
        // identifier and never as a name.
        problems.push(
          `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration carries a carrier that the policy does not name (id=${safeId(name)}, count=${carrier.count})`,
        );
        continue;
      }
      if (rule === "not_instruction_bearing") continue;
      if (carrier.malformed) {
        problems.push(
          `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] a carrier of the configuration has a shape that the policy cannot judge (carrier=${name})`,
        );
        continue;
      }
      if (rule === "empty") {
        if (carrier.nonEmpty) {
          problems.push(
            `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration carries a carrier that the policy forbids to be non-empty (carrier=${name}, count=${carrier.count})`,
          );
        }
        continue;
      }
      if (rule === "warming_off") {
        // Only the boolean `false` is off. An empty object, an empty text,
        // a `null` and a list hold nothing, and none of them is the
        // switch that the policy names: the value of the carrier is read
        // from the carrier itself and never from a shape.
        if (!carrier.strictlyOff) {
          problems.push(
            `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration carries a carrier that the policy forbids to be on (carrier=${name})`,
          );
          continue;
        }
        evidence.push(`a carrier of the configuration is explicitly off (carrier=${name})`);
        continue;
      }
      if (rule === "minimal_providers") {
        sawProviders = true;
        judgeProvidersOfDocument(document, context, declarations, options, problems, evidence);
      }
    }
  }

  if (!sawProviders && policy.rules["providers"] === "minimal_providers") {
    if (refusedProviders) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration declares a provider only in a document that no human approved, so the approved provider cannot be verified`,
      );
    } else {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration declares no provider, so the approved provider cannot be verified`,
      );
    }
  }
}

/**
 * The attribution of one document of the configuration.
 *
 * The contract of 2.3.0 lets a document of the configuration carry the
 * path of the file that it was read from, and the path is what makes the
 * document attributable. The attribution of a document is a
 * **correspondence** between the file that the runtime names and a file
 * that a human approved, and the correspondence has to be exact:
 *
 * - a document that names **no file** cannot be attributed at all. The
 *   runtime says which configuration it loaded, but not which file of
 *   it, so nothing of it may be read as the declaration of the run;
 * - a document that names a file **outside** the directories that the run
 *   approved is a document of somebody else, and the check refuses it;
 * - a document that names a file **inside** an approved directory but that
 *   is not one of the approved documents is a document that no human
 *   approved, and the check refuses it: living next to an approved file
 *   is not an approval;
 * - a document that names **one of the approved documents** is the
 *   document of the run, and its declaration — that very file — is the
 *   source of truth for the credential of its providers.
 *
 * Only the last case may be read with the semantics of the runtime that
 * this repository has verified (a reference to an environment variable
 * that the runtime expands when it loads the document). The other cases
 * are refused, and no document ever borrows the declaration of another
 * one.
 */
function attributeDocument(
  document: NativeConfigDocument,
  options: InstructionSourceCheckOptions,
): {
  readonly ok: boolean;
  readonly reason?: string;
  readonly declarations: readonly ApprovedProviderDeclaration[];
} {
  if (!document.hasPath || (document.path ?? "").trim() === "") {
    return {
      ok: false,
      reason: "the document names no file, so it cannot be attributed to an approved declaration of the run",
      declarations: [],
    };
  }
  const path = (document.path ?? "").trim();
  const roots = options.sourceAnchors?.approvedRoots ?? [];
  const inside = roots.some((root) => {
    if (root.trim() === "") return false;
    return isInsidePath(resolve(path), resolve(root));
  });
  if (!inside) {
    return {
      ok: false,
      reason: "the document comes from a place that no human approved",
      declarations: [],
    };
  }
  const approved = (options.approvedDocuments ?? []).find(
    (entry) => samePath(entry.path, path),
  );
  if (approved === undefined) {
    return {
      ok: false,
      reason: "the document is not one of the approved documents of the run, although it lies in an approved directory",
      declarations: [],
    };
  }
  return {
    ok: true,
    declarations: (approved.providers?.routes ?? []).map((route) => ({
      providerId: route.providerId,
      facts: route.facts,
    })),
  };
}

/**
 * Judge the providers that one document of the configuration declares.
 *
 * The document is judged on its own: a provider that one document
 * declares and that another document does not is still a provider of the
 * configuration of the instance.
 */
function judgeProvidersOfDocument(
  document: NativeConfigDocument,
  context: InstructionCarrierContext,
  declarations: readonly ApprovedProviderDeclaration[],
  options: InstructionSourceCheckOptions,
  problems: string[],
  evidence: string[],
): void {
  const providers = document.providers;
  if (providers === undefined || providers.count === 0) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration declares no provider, so the approved provider cannot be verified`,
    );
    return;
  }
  if (providers.requestOverrides > 0) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] a provider of the configuration carries a request override (count=${providers.requestOverrides})`,
    );
  }
  if (providers.unknownSettings > 0) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] a provider of the configuration carries a setting that the fixed contract does not name (count=${providers.unknownSettings})`,
    );
  }

  // The credential of a provider is judged against the **declaration** of
  // the run and never against the value that the runtime projected.
  //
  // The runtime expands a reference to an environment variable when it
  // loads a document of the configuration: the answer of the runtime then
  // carries a value where the declaration carries the reference. The value
  // is never read into a fact and never counted as a source of a
  // credential.
  //
  // There are two cases, and the answer itself tells them apart:
  //
  // - the runtime shows the **reference** (the answer holds
  //   `{env:NAME}`): the reference of the answer is judged, because the
  //   runtime did not expand it and the answer says where the credential
  //   comes from;
  // - the runtime shows a **value**: the answer says nothing about the
  //   source of the credential any more, and the declaration of the
  //   **attributed document** is the source of truth.
  //
  // The second case is only allowed for a document that the run
  // attributed to an approved file: the expansion of a value is read with
  // the semantics of the runtime only when the file that the runtime
  // loaded is the file that a human approved. A document of an unknown
  // origin never borrows the declaration of another one.
  //
  // A provider that no declaration names is refused in both cases: a
  // credential whose source cannot be shown is a credential that cannot
  // be approved.
  let explained = true;
  // The declaration of the run is the declaration that the run itself
  // approved. It is used for one thing only: to know which providers the
  // run approved at all. It never explains a value of a document that
  // the run did not approve, and it never stands in for the declaration
  // of the document that the runtime really loaded.
  const runDeclarations = options.approvedProviders ?? [];
  for (const id of providers.providerIds) {
    if (!context.approvedProviderIds.includes(id)) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration names a provider that was not approved (id=${safeId(id)})`,
      );
      explained = false;
      continue;
    }
    if (!runDeclarations.some((entry) => entry.providerId === id)) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration names a provider that the approved declaration of the run does not declare (id=${safeId(id)})`,
      );
      explained = false;
      continue;
    }
    const declaration = declarations.find((entry) => entry.providerId === id);
    if (declaration === undefined) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration names a provider that the approved document of the run does not declare (id=${safeId(id)})`,
      );
      explained = false;
      continue;
    }
    const route = verifiedRouteOf(id);
    const answer = providers.routes.find((entry) => entry.providerId === id);
    const showsReference =
      answer !== undefined &&
      !answer.facts.credentialIsLiteral &&
      answer.facts.credentialEnv !== undefined;
    const source = showsReference ? answer.facts : declaration.facts;
    if (source.credentialIsLiteral || source.credentialEnv === undefined) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the approved declaration carries a credential that is not a reference to an environment variable (id=${safeId(id)})`,
      );
      explained = false;
      continue;
    }
    if (route !== null && source.credentialEnv !== route.credentialEnv) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the approved declaration carries a credential that comes from a variable that is not the approved variable of that route (id=${safeId(id)})`,
      );
      explained = false;
      continue;
    }
    evidence.push(
      `the approved declaration carries the credential of the provider as a reference to an environment variable (id=${safeId(id)}, variable=${safeId(source.credentialEnv)})`,
    );
  }
  if (!explained && providers.literalCredentials > 0) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration carries a credential that the approved declaration of the run does not explain (count=${providers.literalCredentials})`,
    );
  }
  judgeProviderRoute(providers.routes, context, declarations, problems, evidence);
  evidence.push(`the configuration carries the approved provider (count=${providers.count})`);
}

/**
 * Judge the route of the provider that the instance really uses.
 *
 * The name of the provider is not the route: the entry of the provider
 * in the configuration of the instance carries the canonical, the source
 * of the credential, the models and every override that could move the
 * request of the run to a route that nobody approved. The entry is
 * therefore compared with the route that this repository has verified,
 * and the comparison is made on **facts**: the facts hold the name of the
 * variable of the credential and never the credential itself.
 */
function judgeProviderRoute(
  routes: readonly { readonly providerId: string; readonly facts: ProviderRouteFacts }[],
  context: InstructionCarrierContext,
  declarations: readonly ApprovedProviderDeclaration[],
  problems: string[],
  evidence: string[],
): void {
  if (verifiedRouteOf(context.selectedProviderId) === null) {
    // The selection itself was refused already.
    return;
  }
  const selected = routes.find((route) => route.providerId === context.selectedProviderId);
  if (selected === undefined) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.providerRoute}] the configuration of the instance does not declare the provider that the run selected (id=${safeId(context.selectedProviderId)})`,
    );
    return;
  }
  // The credential of the route is taken from the **declaration of the
  // attributed document** when the runtime projected a value: the runtime
  // expanded the reference when it loaded the document, and the value
  // says nothing about where the credential comes from. When the runtime
  // shows the reference itself, the answer is the source of truth. Every
  // other fact of the route is taken from the answer of the runtime,
  // because the expansion touches nothing else.
  const declaration = declarations.find((entry) => entry.providerId === selected.providerId);
  const showsReference =
    !selected.facts.credentialIsLiteral && selected.facts.credentialEnv !== undefined;
  const source = showsReference || declaration === undefined ? selected.facts : declaration.facts;
  const facts: ProviderRouteFacts = {
    ...selected.facts,
    credentialEnv: source.credentialEnv,
    credentialIsLiteral: source.credentialIsLiteral,
  };
  const check = checkProviderRouteFacts({
    providerId: selected.providerId,
    facts,
    selectedModelId: context.selectedModelId,
  });
  for (const problem of check.problems) {
    problems.push(`[${INSTRUCTION_PROBLEM_CODES.providerRoute}] ${problem}`);
  }
  for (const detail of check.details) {
    evidence.push(detail);
  }
}

/**
 * Judge the commands of the instance.
 *
 * A command is accepted only when it is one of the fixed native
 * candidates, when the installation of the runtime really holds the
 * registration of that candidate and when the description of the command
 * is the fixed one. The installation that could not be read leaves every
 * command refused: a command that cannot be traced is a command that
 * cannot be accepted.
 */
function judgeCommands(
  commands: readonly NativeInstructionEntry[],
  allowed: readonly AllowedInstructionSource[],
  options: InstructionSourceCheckOptions,
  problems: string[],
  evidence: string[],
): void {
  const native = options.nativeCommands;
  if (native === undefined) {
    for (const entry of commands) {
      if (allowedEntryOf(allowed, "command", entry.name) !== undefined) {
        evidence.push(`the instance holds an approved command (id=${safeId(entry.name)})`);
        continue;
      }
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}] the instance holds an additional command that no human approved (id=${safeId(entry.name)})`,
      );
    }
    return;
  }

  if (commands.length === 0) {
    evidence.push("the instance holds no command at all");
    return;
  }

  const installation = native.installation;
  if (installation === null) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.nativeInstallation}] the installation of the runtime was not read, so no command of the instance may be accepted (count=${commands.length})`,
    );
    return;
  }

  for (const entry of commands) {
    const identity = safeId(entry.name);
    const candidate = NATIVE_COMMAND_CANDIDATES.find((one) => one.name === entry.name);
    if (candidate === undefined) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.nativeCommand}] the instance holds a command that is not one of the fixed native candidates (id=${identity})`,
      );
      continue;
    }
    if (!installation.markers.includes(candidate.marker)) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.nativeCommand}] the installation does not hold the registration of a fixed native candidate (id=${identity})`,
      );
      continue;
    }
    if (entry.description !== candidate.description) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.nativeCommand}] a fixed native candidate does not carry its fixed description (id=${identity})`,
      );
      continue;
    }
    evidence.push(
      `the instance holds a fixed native command as visible metadata only (id=${identity})`,
    );
  }
}

/**
 * Judge one directory of the configuration of the instance.
 *
 * Every directory that the instance names is a place where the runtime
 * may find the file of its instructions. The file is not read: only its
 * existence is judged, and a file that is there and that no human
 * approved is a reason to refuse.
 *
 * The directory itself is judged before the file is looked for:
 *
 * - a directory that **cannot be read** is a failure of the check: a
 *   state that could not be determined is not the state of a directory
 *   that holds nothing;
 * - a directory that is **certainly not there** holds no source. The
 *   fixed contract of the reader is the basis of that answer: the file
 *   system itself answered that the path is missing, and the answer is
 *   written down instead of being dropped;
 * - a directory that is there has to be an **absolute path whose real
 *   path is the path that was named**. An alias is refused: the check
 *   may not call two names one place.
 */
function judgeDirectory(
  directory: string,
  declared: string,
  allowed: readonly AllowedInstructionSource[],
  reader: InstructionSourceReader,
  problems: string[],
  evidence: string[],
): void {
  const state = reader.directoryState(directory);
  if (state === "undetermined") {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.configDirectory}] a directory of the configuration of the instance could not be read, so its sources cannot be checked (id=${safeId(directory)})`,
    );
    return;
  }
  if (state === "absent") {
    evidence.push(
      `a directory of the configuration of the instance is certainly not there, so it holds no source (id=${safeId(directory)})`,
    );
    return;
  }
  const verdict = judgeRealPath(directory, reader);
  if (!verdict.ok) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.pathPolicy}] a directory of the configuration of the instance is not a verifiable real path: ${verdict.reason} (id=${safeId(directory)})`,
    );
    return;
  }
  judgeInstructionFile(
    directory,
    join(directory, INSTRUCTION_FILE_NAME),
    allowed,
    reader,
    problems,
    evidence,
  );
}

/**
 * Judge the files that a human approved.
 *
 * These are the only files whose content the check ever reads: an
 * approved file whose content changed is not the approved file.
 *
 * The judgment is the one of the start of a run: the plan of a round
 * reads the same function, so the plan and the start cannot disagree
 * about an approved file.
 */
function judgeApprovedFiles(
  allowed: readonly AllowedInstructionSource[],
  reader: InstructionSourceReader,
  problems: string[],
  evidence: string[],
): void {
  for (const entry of allowed) {
    if (entry.kind !== "file") continue;
    const identity = safeId(entry.name);
    const state = reader.fileState(entry.name);
    if (state === "undetermined") {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.approvedFile}] the existence of an approved file could not be determined (id=${identity})`,
      );
      continue;
    }
    if (state === "absent") {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.approvedFile}] an approved file is not there (id=${identity})`,
      );
      continue;
    }
    const digest = reader.fileDigest(entry.name);
    if (digest === null) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.approvedFile}] the content of an approved file could not be read (id=${identity})`,
      );
      continue;
    }
    if (entry.sha256 !== undefined && digest.toLowerCase() !== entry.sha256.toLowerCase()) {
      problems.push(
        `[${INSTRUCTION_PROBLEM_CODES.approvedFile}] an approved file does not have the approved content (id=${identity})`,
      );
      continue;
    }
    evidence.push(`an approved file holds the approved content (id=${identity})`);
  }
}

/**
 * Judge one candidate of the instruction file of the runtime.
 *
 * The file is not read when no human approved it: a check must not
 * become a way of loading the very thing it refuses. The content of a
 * file that was approved is read, because the digest is part of the
 * approval: a file whose content changed is not the approved file.
 *
 * A candidate whose state cannot be read is not a candidate that is not
 * there: the check refuses the run.
 *
 * The **level** says where the candidate sits: 0 is the directory of
 * the project itself and 1 is its parent, 2 is the parent of that
 * parent, and so on. The level is not a path and it does not name a
 * place: it says how far the file is above the project, and it is the
 * one piece of the diagnosis that a human can act on without reading a
 * path. A candidate that sits in no known chain carries no level.
 */
function judgeInstructionFile(
  directory: string,
  candidate: string,
  allowed: readonly AllowedInstructionSource[],
  reader: InstructionSourceReader,
  problems: string[],
  evidence: string[],
  level: number | null = null,
): void {
  const state = reader.fileState(candidate);
  if (state === "absent") return;
  if (state === "undetermined") {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}] the existence of the instruction file of the runtime could not be determined (id=${safeId(candidate)})`,
    );
    return;
  }
  const approval = allowed.find(
    (candidateEntry) => candidateEntry.kind === "file" && samePath(candidateEntry.name, candidate),
  );
  if (approval === undefined) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}] a directory of the sources holds the instruction file ${INSTRUCTION_FILE_NAME} that no human approved (id=${safeId(candidate)}${level === null ? "" : `, level=${level}`}); either the owner approves this file in the standing grant of the round (instruction_sources) or the file is moved out of the path of the project`,
    );
    return;
  }
  if (approval.sha256 === undefined) {
    evidence.push(`the instruction file of the runtime is approved and unchanged (id=${safeId(candidate)})`);
    return;
  }
  const digest = reader.fileDigest(candidate);
  if (digest === null) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}] the content of the instruction file of the runtime could not be read (id=${safeId(candidate)})`,
    );
    return;
  }
  if (digest.toLowerCase() !== approval.sha256.toLowerCase()) {
    problems.push(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}] the instruction file of the runtime does not have the approved content (id=${safeId(candidate)})`,
    );
    return;
  }
  evidence.push(`the instruction file of the runtime is approved and unchanged (id=${safeId(candidate)})`);
}

/**
 * Check the instruction sources of a directory, before a round starts.
 *
 * The check is the half of the rule of the start that needs nothing
 * but the file system: the files that a human approved are read and
 * compared, and the instruction file of the runtime is looked for in
 * the directory itself and in every one of its ancestors.
 *
 * It is the **same** judgment as the one of the start: the start looks
 * for the instruction file of the runtime in the chain of the
 * ancestors of the directory of the sessions, and the plan of a round
 * looks for it in the chain of the ancestors of the directory of the
 * project. The two are the same chain, and the two use the same
 * function, so the plan and the start cannot disagree about it.
 *
 * The check reads files only: it starts no process, opens no socket
 * and writes nothing.
 *
 * The **held away** files are the files that the round holds away for
 * its duration: the instruction file of the round leaves the project
 * while the round runs, and the check of the start does not see it
 * there. The plan has to see the same thing, and it says so with the
 * same list.
 */
export function checkInstructionSourcesOfDirectory(
  directory: string,
  allowed: readonly AllowedInstructionSource[],
  reader: InstructionSourceReader = nodeInstructionSourceReader,
  heldAway: readonly string[] = [],
): InstructionSourceCheck {
  const problems: string[] = [];
  const evidence: string[] = [];
  judgeApprovedFiles(allowed, reader, problems, evidence);
  const chain = reader.ancestorsOf(directory);
  chain.forEach((ancestor, level) => {
    const candidate = join(ancestor, INSTRUCTION_FILE_NAME);
    // A file that the round holds away is not there while the round
    // runs: the plan sees the tree as the start of the run sees it.
    if (heldAway.some((path) => samePath(path, candidate))) {
      evidence.push(
        `the instruction file of the round is held away for the duration of the round (id=${safeId(candidate)})`,
      );
      return;
    }
    judgeInstructionFile(
      ancestor,
      candidate,
      allowed,
      reader,
      problems,
      evidence,
      level,
    );
  });
  if (chain.length > 0) {
    evidence.push(
      `the instruction file of the runtime was looked for in the directory of the project and in ${chain.length - 1} of its ancestors`,
    );
  }
  return { ok: problems.length === 0, problems, evidence };
}

/**
 * The verdict of the policy of the paths.
 *
 * The policy of the run-02 exercise is narrow on purpose: a path has to
 * be absolute, and the real path of it has to be the path that was
 * named. A name that is a link, a junction, a short name or a name in
 * another case is refused, because the discovery of the runtime follows
 * the real path and the check cannot prove what the real path finds.
 */
function judgeRealPath(
  path: string,
  reader: InstructionSourceReader,
): { ok: true } | { ok: false; reason: string } {
  const trimmed = path.trim();
  if (trimmed === "") return { ok: false, reason: "it names nothing" };
  if (!isAbsolute(trimmed)) return { ok: false, reason: "it is not an absolute path" };
  const lexical = resolve(trimmed).replace(/[\\/]+$/, "");
  const real = reader.realPath(lexical);
  if (real === null) return { ok: false, reason: "its real path could not be determined" };
  const canonical = real.replace(/[\\/]+$/, "");
  if (!samePath(lexical, canonical)) {
    return { ok: false, reason: "its real path is not the path that was named" };
  }
  return { ok: true };
}

/** The approved entry of a catalogue, or undefined. */
function allowedEntryOf(
  allowed: readonly AllowedInstructionSource[],
  kind: InstructionSourceKind,
  name: string,
): AllowedInstructionSource | undefined {
  return allowed.find((entry) => entry.kind === kind && entry.name === name);
}

/** Whether two paths name the same place. */
function samePath(left: string, right: string): boolean {
  if (left.trim() === "" || right.trim() === "") return false;
  const a = resolve(left).replace(/[\\/]+$/, "");
  const b = resolve(right).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * The address that the runtime gives to a skill of itself.
 *
 * The runtime carries the skills of itself under an address of its own
 * scheme. The address is **not** a proof: an answer may carry any string,
 * and a string that looks like the address of the runtime proves nothing
 * about who put the skill there. The address becomes a proof only when
 * the **pinned** installation really holds that very address.
 *
 * The address is built from the **identifier** of the skill and never
 * from its name. The runtime of 2.3.0 registers its own skills under a
 * slug in lower case, and the name that it shows to a human is another
 * string: the skill that is named `OpenCode` lives at the address of the
 * identifier `opencode`, and the address of the name is an address that
 * the installation never holds.
 *
 * @param id The identifier of the skill, not its name.
 */
export function runtimeSkillAddress(id: string): string {
  return `skill://${id}/SKILL.md`;
}

/**
 * The address of the runtime that an entry of a catalogue carries, if any.
 *
 * An entry carries the address of the runtime only when its place is
 * exactly the address that the runtime gives to a skill **of that very
 * identifier**. An entry that names no identifier carries no address at
 * all, and an entry of the same identifier that lives somewhere else
 * carries no address of the runtime either: the identifier is not the
 * place, and the place has to be the address and nothing else.
 */
function runtimeAddressOf(entry: NativeInstructionEntry): string | undefined {
  const id = (entry.id ?? "").trim();
  if (id === "") return undefined;
  const path = (entry.path ?? "").trim();
  if (path === "") return undefined;
  const address = runtimeSkillAddress(id);
  return path === address ? address : undefined;
}

/**
 * The reason why an entry of a catalogue is refused.
 *
 * The reason says **what is missing** and never names a place: a place
 * may hold the name of the user and the reason is written into an
 * evidence file that a human reads.
 */
function refusalReasonOf(
  entry: NativeInstructionEntry,
  address: string | undefined,
  installationProven: boolean,
): string | undefined {
  if (address === undefined) {
    return "the place of the entry is not the address that the runtime gives to a skill of itself, and no installation registers it";
  }
  if (!installationProven) {
    return "the installation of the runtime was not proven, so no registration of the runtime may be accepted";
  }
  return "the pinned installation of the runtime does not hold the registration of this entry";
}

/**
 * Remember one refused entry of a catalogue.
 *
 * The entries are remembered per **category**: a diagnosis that names one
 * category and one count says more than a diagnosis that repeats the same
 * refusal sixty-one times.
 */
function collectRefusal(
  refused: Map<NativeSourceCategory, { count: number; ids: string[]; reason?: string }>,
  category: NativeSourceCategory,
  entry: NativeInstructionEntry,
  reason?: string,
): void {
  const group = refused.get(category) ?? { count: 0, ids: [], ...(reason ? { reason } : {}) };
  group.count += 1;
  if (group.ids.length < 8) group.ids.push(safeId(entry.name));
  refused.set(category, group);
}
