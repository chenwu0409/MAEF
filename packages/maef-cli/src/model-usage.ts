/**
 * The model usage of a round, read out of the records the round left.
 *
 * What these numbers are:
 *
 * - they are the usage records of the runtime. The runtime counts the
 *   tokens of every step of every turn and writes them down; this module
 *   reads them back and attributes them to the round;
 * - they are NOT the remaining quota of the package, NOT a real charge and
 *   NOT the number of the requests of the provider. The runtime counts
 *   what it sent and received; what the provider charges for it is a
 *   matter of the provider and is not known here;
 * - the fields are read as they are reported. The input, the output, the
 *   reasoning and the cache are four different things and are never added
 *   up into one number.
 *
 * What belongs to the round:
 *
 * - a usage is counted only when it belongs to a turn that this round
 *   started. The ledger of the round names the dispatch, the role and the
 *   session; the runtime named the input of the dispatch. The turn of
 *   that input is the turn of this round;
 * - the messages of a session that come before the first input of this
 *   round are history of another round and are not counted. The totals of
 *   a session are the totals of the whole life of the session and are
 *   never used as the usage of a round;
 * - a record that cannot be attributed is `unknown` and says why. A
 *   number is never guessed and never completed with zero.
 *
 * What the boundaries of this reading are:
 *
 * - the model of a role is the model that the counted messages of the role
 *   report. The model that a session holds *now* is only the current
 *   configuration of the session: a session that was switched to another
 *   model in a later round must not report that model for the messages of
 *   this round. When the messages report more than one model, the usage is
 *   counted but it is not attributed to one model;
 * - the turns are separated by the inputs of the session and by the order
 *   of the sequence of the messages. When an input arrived while a turn was
 *   still running, or when the creation times of the messages do not prove
 *   that the turn ended before the next input, the usage is counted and
 *   marked as partial: it may belong to the wrong dispatch.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { detailOfEvent, readRoundEvents } from "./efficiency-stats.js";
import { installSqliteNoticeFilter } from "./sqlite-notice.js";
import { copyStoreToTemp } from "./temp-store-copy.js";

/** The three roles of a team and the names the owner knows them by. */
const TEAM_ROLES: readonly { readonly role: string; readonly name: string }[] = [
  { role: "orchestrator", name: "摩根 Morgan" },
  { role: "builder", name: "利奥 Leo" },
  { role: "guardian", name: "克莱尔 Claire" },
];

/** The fields of the usage of the runtime. They are never added up. */
export interface UsageFieldTotals {
  /** The input tokens of the steps. */
  readonly input: number | null;
  /** The output tokens of the steps. */
  readonly output: number | null;
  /** The reasoning tokens of the steps. */
  readonly reasoning: number | null;
  /** The tokens that were read from the cache. */
  readonly cache_read: number | null;
  /** The tokens that were written into the cache. */
  readonly cache_write: number | null;
}

/**
 * Where the model of a role comes from.
 *
 * - `message`: the counted messages of the role report this model. This is
 *   the only source that proves what was used;
 * - `mixed`: the counted messages of the role report more than one model.
 *   The usage is counted, but it is not attributed to one model;
 * - `session_config`: no counted message reports a model. Only the current
 *   configuration of the session is known, and it is not proof of what this
 *   round used;
 * - `unknown`: nothing is known about the model of the role.
 */
export type ModelSource = "message" | "mixed" | "session_config" | "unknown";

/** The usage of one role in one round. */
export interface RoleModelUsage {
  readonly role: string;
  readonly role_name: string;
  /** The provider the counted messages of this role report. */
  readonly provider_id: string | null;
  /** The model the counted messages of this role report. */
  readonly model_id: string | null;
  /** Where the reported model comes from. */
  readonly model_source: ModelSource;
  /** Every model that was found for this role, with the source of model_source. */
  readonly models_used: readonly string[];
  /** The provider the round planned for this role. */
  readonly planned_provider_id: string | null;
  /** The model the round planned for this role. */
  readonly planned_model_id: string | null;
  /** Why the planned model and the used model differ, when they differ. */
  readonly model_note: string | null;
  /** The sessions of this role that the round bound. */
  readonly session_ids: readonly string[];
  /** False when the usage of this role is unknown. */
  readonly known: boolean;
  /**
   * True when only a part of the usage of this role can be trusted: some
   * dispatches could not be attributed, or the attribution of the turns of
   * this role could not be proven.
   */
  readonly partial: boolean;
  /** Why the usage is unknown, or why it is only a part. */
  readonly reason: string | null;
  /** The dispatches of this role whose usage was counted. */
  readonly dispatches_counted: number;
  /** The dispatches of this role whose usage could not be attributed. */
  readonly dispatches_unknown: number;
  /** The messages of the runtime that were counted for this role. */
  readonly messages_counted: number;
  /** The counted messages that carry no record of the usage. */
  readonly messages_without_tokens: number;
  /** The usage itself, field by field. */
  readonly tokens: UsageFieldTotals;
  /** Why a field is unknown, field by field. */
  readonly field_reasons: Readonly<Record<string, string>>;
}

/** The model usage of a round. */
export interface ModelUsageStats {
  readonly ok: boolean;
  readonly problem: string | null;
  readonly run_id: string | null;
  readonly roles: readonly RoleModelUsage[];
  /** The usage of Build: the round holds no record of it. */
  readonly build: { readonly known: boolean; readonly reason: string };
  /** What these numbers are and what they are not. */
  readonly note: string;
  /** The files that were read to make these numbers. */
  readonly sources: readonly string[];
}

/** What the usage reader needs. */
export interface ModelUsageOptions {
  /** The evidence directory of the round. */
  readonly evidenceDir: string;
  /** The package of the round (the materials of the round). */
  readonly packageRoot?: string;
  /** The data directory of the runtime of the round, when it is named. */
  readonly instanceDataDir?: string;
}

interface DispatchInfo {
  readonly dispatch_id: string;
  readonly role: string | null;
  readonly session_id: string | null;
  readonly message_key: string | null;
}

interface StoreMessage {
  readonly id: string;
  readonly session_id: string;
  readonly type: string;
  readonly seq: number;
  readonly data: Record<string, unknown>;
}

const USAGE_NOTE = [
  "these numbers are the usage records of the runtime: the tokens that the runtime sent and received",
  "they are NOT the remaining quota of the package, NOT a real charge and NOT the number of the requests of the provider",
  "the fields are read as the runtime reports them: the input, the output, the reasoning and the cache are four different things and are not added up",
  "the input of a step counts the context of that step again: the number follows the accounting of the runtime and is not a billing",
].join("; ");

const FIELDS = ["input", "output", "reasoning", "cache_read", "cache_write"] as const;
type Field = (typeof FIELDS)[number];

/** Reads a JSON file, or null when it cannot be read. */
function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return null;
  }
}

/** The spec of the round, from the places the runner writes it. */
function readSpec(packageRoot: string | undefined): Record<string, unknown> | null {
  if (!packageRoot) return null;
  for (const relative of ["spec/round-spec.json", "managed/round-spec.json"]) {
    const file = join(packageRoot, ...relative.split("/"));
    if (!existsSync(file)) continue;
    const parsed = readJson(file);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }
  return null;
}

/** The models the round planned for the three roles. */
function readPlannedModels(packageRoot: string | undefined): Record<string, { provider_id: string; model_id: string }> {
  const planned: Record<string, { provider_id: string; model_id: string }> = {};
  if (!packageRoot) return planned;
  const file = join(packageRoot, "role-models.json");
  const parsed = readJson(file);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return planned;
  for (const [role, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    const provider = typeof entry.provider_id === "string" ? entry.provider_id : "";
    const model = typeof entry.model_id === "string" ? entry.model_id : "";
    if (provider === "" && model === "") continue;
    planned[role] = { provider_id: provider, model_id: model };
  }
  return planned;
}

/** The dispatches of the round, out of the ledger. */
function readDispatches(evidenceDir: string): DispatchInfo[] {
  const events = readRoundEvents(evidenceDir);
  const byId = new Map<string, { role: string | null; session_id: string | null; message_key: string | null }>();
  const order: string[] = [];
  for (const event of events) {
    const detail = detailOfEvent(event);
    const id = typeof detail.dispatch_id === "string" ? detail.dispatch_id : null;
    if (id === null) continue;
    if (!byId.has(id)) {
      byId.set(id, { role: null, session_id: null, message_key: null });
      order.push(id);
    }
    const current = byId.get(id)!;
    if (event.kind === "dispatch.prepared") {
      if (typeof detail.target_role === "string") current.role = detail.target_role;
      if (typeof detail.target_session_id === "string") current.session_id = detail.target_session_id;
    }
    if (
      (event.kind === "dispatch.claimed" || event.kind === "dispatch.sent") &&
      typeof detail.message_key === "string"
    ) {
      current.message_key = detail.message_key;
    }
  }
  return order.map((dispatch_id) => ({ dispatch_id, ...byId.get(dispatch_id)! }));
}

/**
 * A copy of the store of the runtime.
 *
 * The store of the runtime is read in a copy: the reading never writes
 * into the data directory of an instance of a finished round. The copy
 * is removed when the reading is over, and when the process ends.
 */

interface StoreReading {
  readonly messages: readonly StoreMessage[];
  readonly models: Readonly<Record<string, { provider_id: string | null; model_id: string | null }>>;
  readonly problem: string | null;
}

/**
 * Loads the SQLite driver of Node.
 *
 * The driver of Node is still experimental and it says so on every load.
 * The notice of the driver is silenced by the module of the notice, and
 * only that notice: every other warning of the process is let through.
 */
async function loadSqlite(): Promise<{
  DatabaseSync: new (file: string) => {
    prepare: (sql: string) => { all: () => unknown[] };
    close: () => void;
  };
}> {
  installSqliteNoticeFilter();
  return (await import("node:sqlite")) as unknown as {
    DatabaseSync: new (file: string) => {
      prepare: (sql: string) => { all: () => unknown[] };
      close: () => void;
    };
  };
}

/** Reads the messages and the models of the runtime out of its store. */
async function readStore(storeFile: string): Promise<StoreReading> {
  const copy = copyStoreToTemp(storeFile, "maef-usage-");
  if (copy === null) {
    return { messages: [], models: {}, problem: `the store of the runtime is not there: ${storeFile}` };
  }
  const sqlite = await loadSqlite();
  let db: { prepare: (sql: string) => { all: () => unknown[] }; close: () => void } | null = null;
  try {
    db = new sqlite.DatabaseSync(copy.file);
    const rows = db
      .prepare("SELECT id, session_id, type, seq, data FROM session_message ORDER BY session_id, seq")
      .all();
    const messages: StoreMessage[] = [];
    for (const row of rows) {
      if (row === null || typeof row !== "object") continue;
      const entry = row as Record<string, unknown>;
      const id = typeof entry.id === "string" ? entry.id : "";
      const sessionId = typeof entry.session_id === "string" ? entry.session_id : "";
      const type = typeof entry.type === "string" ? entry.type : "";
      const seq = typeof entry.seq === "number" ? entry.seq : 0;
      if (id === "" || sessionId === "") continue;
      let data: Record<string, unknown> = {};
      if (typeof entry.data === "string") {
        try {
          const parsed: unknown = JSON.parse(entry.data);
          if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
            data = parsed as Record<string, unknown>;
          }
        } catch {
          data = {};
        }
      }
      messages.push({ id, session_id: sessionId, type, seq, data });
    }
    const models: Record<string, { provider_id: string | null; model_id: string | null }> = {};
    try {
      for (const row of db.prepare("SELECT id, model FROM session_v2").all()) {
        if (row === null || typeof row !== "object") continue;
        const entry = row as Record<string, unknown>;
        const id = typeof entry.id === "string" ? entry.id : "";
        if (id === "") continue;
        let provider: string | null = null;
        let model: string | null = null;
        if (typeof entry.model === "string") {
          try {
            const parsed: unknown = JSON.parse(entry.model);
            if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
              const record = parsed as Record<string, unknown>;
              provider = typeof record.providerID === "string" ? record.providerID : null;
              model = typeof record.id === "string" ? record.id : null;
            }
          } catch {
            provider = null;
            model = null;
          }
        }
        models[id] = { provider_id: provider, model_id: model };
      }
    } catch {
      // A store without the table of the sessions has no model to report.
    }
    return { messages, models, problem: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { messages: [], models: {}, problem: `the store of the runtime cannot be read: ${message}` };
  } finally {
    try {
      db?.close();
    } catch {
      /* the file is closed by the operating system when the process ends */
    }
    copy.release();
  }
}

/** The dispatch that the runtime wrote into the input of a message. */
function dispatchIdOf(message: StoreMessage): string | null {
  const metadata = message.data.metadata;
  if (metadata === null || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const maef = (metadata as Record<string, unknown>).maef;
  if (maef === null || typeof maef !== "object" || Array.isArray(maef)) return null;
  const id = (maef as Record<string, unknown>).dispatchId;
  return typeof id === "string" && id !== "" ? id : null;
}

/** The usage that one message of the runtime reports. */
function tokensOf(message: StoreMessage): { present: boolean; values: Partial<Record<Field, number>> } {
  const tokens = message.data.tokens;
  if (tokens === null || typeof tokens !== "object" || Array.isArray(tokens)) {
    return { present: false, values: {} };
  }
  const record = tokens as Record<string, unknown>;
  const values: Partial<Record<Field, number>> = {};
  for (const field of ["input", "output", "reasoning"] as const) {
    const value = record[field];
    if (typeof value === "number" && Number.isFinite(value)) values[field] = value;
  }
  const cache = record.cache;
  if (cache !== null && typeof cache === "object" && !Array.isArray(cache)) {
    const cacheRecord = cache as Record<string, unknown>;
    const read = cacheRecord.read;
    const write = cacheRecord.write;
    if (typeof read === "number" && Number.isFinite(read)) values.cache_read = read;
    if (typeof write === "number" && Number.isFinite(write)) values.cache_write = write;
  }
  return { present: true, values };
}

/** The model that one message of the runtime used. */
function modelOf(message: StoreMessage): { provider_id: string | null; model_id: string | null } {
  const model = message.data.model;
  if (model === null || typeof model !== "object" || Array.isArray(model)) {
    return { provider_id: null, model_id: null };
  }
  const record = model as Record<string, unknown>;
  return {
    provider_id: typeof record.providerID === "string" ? record.providerID : null,
    model_id: typeof record.id === "string" ? record.id : null,
  };
}

interface RoleAccumulator {
  readonly counted: Map<string, StoreMessage>;
  readonly sessions: Set<string>;
  dispatchesCounted: number;
  readonly dispatchesUnknown: string[];
  overlap: boolean;
  uncertain: boolean;
}

/**
 * Reads the model usage of a round.
 *
 * The reading is read only: it opens a copy of the store of the runtime
 * and it never calls a model, never polls a service and never starts a
 * process.
 */
export async function modelUsageStats(options: ModelUsageOptions): Promise<ModelUsageStats> {
  const sources: string[] = [join(options.evidenceDir, "dump-events.json")];
  const events = readRoundEvents(options.evidenceDir);
  const started = events.find((event) => event.kind === "run.started");
  const runId = started ? String(detailOfEvent(started).run_id ?? "") : "";
  const dispatches = readDispatches(options.evidenceDir);
  const spec = readSpec(options.packageRoot);
  const planned = readPlannedModels(options.packageRoot);

  const instanceDataDir =
    options.instanceDataDir ??
    (spec && typeof spec.instance_data_dir === "string" ? spec.instance_data_dir : null);
  if (options.packageRoot) {
    sources.push(join(options.packageRoot, "role-models.json"));
    sources.push(join(options.packageRoot, "spec", "round-spec.json"));
  }

  const storeFile = instanceDataDir ? join(instanceDataDir, "opencode.db") : null;
  if (storeFile) sources.push(storeFile);

  const store: StoreReading = storeFile
    ? await readStore(storeFile)
    : {
        messages: [],
        models: {},
        problem: instanceDataDir
          ? `the store of the runtime is not there: ${storeFile}`
          : "the round named no data directory of the runtime",
      };

  const roles: RoleModelUsage[] = [];
  for (const teamRole of TEAM_ROLES) {
    const accumulator: RoleAccumulator = {
      counted: new Map<string, StoreMessage>(),
      sessions: new Set<string>(),
      dispatchesCounted: 0,
      dispatchesUnknown: [],
      overlap: false,
      uncertain: false,
    };
    const ofRole = dispatches.filter((dispatch) => dispatch.role === teamRole.role);
    for (const dispatch of ofRole) {
      const input = findInputOf(store.messages, dispatch);
      if (input === null) {
        accumulator.dispatchesUnknown.push(dispatch.dispatch_id);
        continue;
      }
      if (dispatch.session_id !== null && dispatch.session_id !== input.session_id) {
        // The ledger and the runtime name different sessions: the turn
        // cannot be attributed with confidence.
        accumulator.dispatchesUnknown.push(dispatch.dispatch_id);
        continue;
      }
      accumulator.dispatchesCounted += 1;
      accumulator.sessions.add(input.session_id);
      const turn = turnOf(store.messages, input);
      if (turn.overlap) accumulator.overlap = true;
      if (turn.uncertain) accumulator.uncertain = true;
      for (const message of turn.messages) {
        accumulator.counted.set(message.id, message);
      }
    }

    const counted = [...accumulator.counted.values()];
    const sums: Record<Field, number> = { input: 0, output: 0, reasoning: 0, cache_read: 0, cache_write: 0 };
    const missing: Record<Field, number> = { input: 0, output: 0, reasoning: 0, cache_read: 0, cache_write: 0 };
    let withoutTokens = 0;
    for (const message of counted) {
      const tokens = tokensOf(message);
      if (!tokens.present) {
        withoutTokens += 1;
        for (const field of FIELDS) missing[field] += 1;
        continue;
      }
      for (const field of FIELDS) {
        const value = tokens.values[field];
        if (value === undefined) missing[field] += 1;
        else sums[field] += value;
      }
    }

    const tokens: Record<Field, number | null> = {
      input: null,
      output: null,
      reasoning: null,
      cache_read: null,
      cache_write: null,
    };
    const fieldReasons: Record<string, string> = {};
    for (const field of FIELDS) {
      if (counted.length === 0) {
        // No message of this role could be attributed: the usage is
        // unknown and it is not zero.
        fieldReasons[field] = "no message of this role could be attributed to a turn of this round";
        continue;
      }
      if (missing[field] === 0) {
        tokens[field] = sums[field];
        continue;
      }
      fieldReasons[field] =
        missing[field] === counted.length
          ? `none of the ${counted.length} counted message(s) of this role carries this field`
          : `${missing[field]} of the ${counted.length} counted message(s) of this role carry no ${field}`;
    }

    const plannedModel = planned[teamRole.role] ?? null;
    const used = usedModel(store, accumulator, counted);
    const modelNote =
      plannedModel !== null &&
      used.source === "message" &&
      used.model_id !== null &&
      (plannedModel.model_id !== used.model_id || plannedModel.provider_id !== (used.provider_id ?? ""))
        ? `the round planned ${plannedModel.provider_id}/${plannedModel.model_id} but the runtime used ${used.provider_id ?? "unknown"}/${used.model_id}`
        : null;

    const reasons: string[] = [];
    if (ofRole.length === 0) {
      reasons.push("this round sent no dispatch to this role");
    } else if (accumulator.dispatchesCounted === 0) {
      reasons.push(
        accumulator.dispatchesUnknown.length > 0
          ? `no dispatch of this role could be attributed to a turn of the runtime: ${accumulator.dispatchesUnknown.join(", ")}`
          : "the round sent dispatches to this role, but no usage of it was found",
      );
    } else if (accumulator.dispatchesUnknown.length > 0) {
      reasons.push(
        `the usage of ${accumulator.dispatchesUnknown.length} dispatch(es) of this role could not be attributed: ${accumulator.dispatchesUnknown.join(", ")}`,
      );
    }
    if (accumulator.overlap) {
      reasons.push("an input arrived while a turn of this role was still running: the turns may be attributed to the wrong dispatch");
    }
    if (accumulator.uncertain) {
      reasons.push(
        "the creation times of the messages of a turn of this role do not prove that the turn ended before the next input arrived: the turns may be attributed to the wrong dispatch",
      );
    }
    if (used.source === "mixed") {
      reasons.push(
        `the counted messages of this role report more than one model (${used.models.join(", ")}): the usage is not attributed to one model`,
      );
    }
    if (used.source === "session_config") {
      reasons.push(
        `the counted messages of this role report no model: the session currently holds ${used.models.join(", ")}, which is only the current configuration of the session and no proof of what this round used`,
      );
    }
    if (used.source === "unknown" && accumulator.dispatchesCounted > 0) {
      reasons.push("the counted messages of this role report no model: the model that was used is unknown");
    }
    if (store.problem !== null && ofRole.length > 0) {
      reasons.push(store.problem);
    }

    const known = accumulator.dispatchesCounted > 0 && counted.length > 0;
    const partial =
      known &&
      (accumulator.dispatchesUnknown.length > 0 || accumulator.overlap || accumulator.uncertain);
    roles.push({
      role: teamRole.role,
      role_name: teamRole.name,
      provider_id: used.provider_id,
      model_id: used.model_id,
      model_source: used.source,
      models_used: used.models,
      planned_provider_id: plannedModel?.provider_id ?? null,
      planned_model_id: plannedModel?.model_id ?? null,
      model_note: modelNote,
      session_ids: [...accumulator.sessions],
      known,
      partial,
      reason: reasons.length > 0 ? reasons.join("; ") : null,
      dispatches_counted: accumulator.dispatchesCounted,
      dispatches_unknown: accumulator.dispatchesUnknown.length,
      messages_counted: counted.length,
      messages_without_tokens: withoutTokens,
      tokens: tokens as UsageFieldTotals,
      field_reasons: fieldReasons,
    });
  }

  const unassigned = dispatches.filter((dispatch) => dispatch.role === null);
  if (unassigned.length > 0) {
    roles.push({
      role: "unassigned",
      role_name: "未归属的派工",
      provider_id: null,
      model_id: null,
      model_source: "unknown",
      models_used: [],
      planned_provider_id: null,
      planned_model_id: null,
      model_note: null,
      session_ids: [],
      known: false,
      partial: false,
      reason: `the ledger names no role for ${unassigned.length} dispatch(es) of this round: their usage is unknown`,
      dispatches_counted: 0,
      dispatches_unknown: unassigned.length,
      messages_counted: 0,
      messages_without_tokens: 0,
      tokens: {
        input: null,
        output: null,
        reasoning: null,
        cache_read: null,
        cache_write: null,
      },
      field_reasons: {},
    });
  }

  return {
    ok: true,
    problem: null,
    run_id: runId === "" ? null : runId,
    roles,
    build: {
      known: false,
      reason:
        "the round holds no record of a session of Build: the usage of Build is unknown and is not guessed",
    },
    note: USAGE_NOTE,
    sources,
  };
}

/**
 * Renders the model usage of a round as a short table.
 *
 * The table is for a human: every field stands on its own, an unknown
 * field says `unknown`, and the note at the end says what these numbers
 * are not.
 */
export function renderModelUsage(usage: ModelUsageStats): string {
  const lines: string[] = [];
  lines.push("本轮各角色的模型用量（运行时记录的用量：不是套餐剩余额度，不是真实扣费，也不是供应商的请求次数）");
  const cell = (value: number | null): string => (value === null ? "unknown" : String(value));
  const rows = usage.roles.map((role) => [
    `${role.role_name}（${role.role}）`,
    role.model_id === null ? "unknown" : `${role.provider_id ?? "unknown"}/${role.model_id}`,
    cell(role.tokens.input),
    cell(role.tokens.output),
    cell(role.tokens.reasoning),
    cell(role.tokens.cache_read),
    cell(role.tokens.cache_write),
  ]);
  lines.push(...renderTable(["角色", "provider/model", "输入", "输出", "推理", "缓存读", "缓存写"], rows));
  for (const role of usage.roles) {
    if (role.reason !== null) lines.push(`· ${role.role_name}：${role.reason}`);
    if (role.model_note !== null) lines.push(`· ${role.role_name}：${role.model_note}`);
    if (role.partial) lines.push(`· ${role.role_name}：only a part of this usage can be trusted`);
    for (const [field, reason] of Object.entries(role.field_reasons)) {
      lines.push(`· ${role.role_name}·${field}：${reason}`);
    }
  }
  lines.push(`· Build：${usage.build.reason}`);
  lines.push("· 这些数字是运行时自己记录的用量：不是套餐剩余额度，不是真实扣费，也不是供应商的请求次数；输入、输出、推理、缓存按各自的语义分别呈现，不相加；每一步的输入会把它那一步的上下文再数一次。");
  lines.push("· 角色用的模型取自本轮被计消息自己的记录；会话现在挂着的模型只是当前配置，不能代替历史用过的模型；同一角色本轮用过多个模型时只统计用量、不归到一个模型上；轮次之间的回合发生交错或先后无法证明时，用量会被标成「只有一部分可信」。");
  return `${lines.join("\n")}\n`;
}

/** The width of a text on a terminal: a wide character counts twice. */
function displayWidth(text: string): number {
  let width = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    width += code > 0x2e80 ? 2 : 1;
  }
  return width;
}

/** Renders a table with aligned columns. */
function renderTable(header: readonly string[], rows: readonly (readonly string[])[]): string[] {
  const widths = header.map((cell, index) =>
    Math.max(displayWidth(cell), ...rows.map((row) => displayWidth(row[index] ?? ""))),
  );
  const line = (cells: readonly string[]): string =>
    cells
      .map((cell, index) => cell + " ".repeat(Math.max(0, (widths[index] ?? 0) - displayWidth(cell))))
      .join("  ")
      .replace(/\s+$/, "");
  return [line(header), ...rows.map((row) => line(row))];
}

/** The input of the runtime that belongs to one dispatch. */
function findInputOf(
  messages: readonly StoreMessage[],
  dispatch: DispatchInfo,
): StoreMessage | null {
  const inputs = messages.filter((message) => message.type === "user");
  const byDispatch = inputs.find((message) => dispatchIdOf(message) === dispatch.dispatch_id);
  if (byDispatch !== undefined) return byDispatch;
  if (dispatch.message_key === null) return null;
  return inputs.find((message) => message.id === dispatch.message_key) ?? null;
}

/** The turn of the runtime that one input started. */
interface Turn {
  readonly messages: readonly StoreMessage[];
  /** A message of the turn was created after the next input arrived. */
  readonly overlap: boolean;
  /** The creation times do not prove that the turn ended before the next input. */
  readonly uncertain: boolean;
}

/** The creation time of a message, or null when it carries none. */
function createdAt(message: StoreMessage): number | null {
  const created = message.data.time;
  if (created === null || typeof created !== "object" || Array.isArray(created)) return null;
  const record = created as Record<string, unknown>;
  const at = record.created;
  return typeof at === "number" ? at : null;
}

/**
 * The messages of the turn that one input started.
 *
 * The turn of an input is the messages the runtime wrote after it, until
 * the next input of the same session. When two inputs overlap, the messages
 * of the two turns cannot be told apart by order of the sequence alone, so
 * the reading says so instead of presenting a wrong attribution.
 */
function turnOf(messages: readonly StoreMessage[], input: StoreMessage): Turn {
  const ofSession = messages
    .filter((message) => message.session_id === input.session_id)
    .sort((left, right) => left.seq - right.seq);
  const nextInput = ofSession.find(
    (message) => message.type === "user" && message.seq > input.seq,
  );
  const end = nextInput?.seq ?? Number.POSITIVE_INFINITY;
  const turn = ofSession.filter(
    (message) =>
      (message.type === "assistant" || message.type === "compaction") &&
      message.seq > input.seq &&
      message.seq < end,
  );
  if (nextInput === undefined) {
    // No further input of the session: the turn is the last one and there
    // is nothing it can overlap with.
    return { messages: turn, overlap: false, uncertain: false };
  }
  const nextAt = createdAt(nextInput);
  let overlap = false;
  let uncertain = nextAt === null;
  let previous: number | null = null;
  for (const message of turn) {
    const at = createdAt(message);
    if (at === null) {
      // Without a creation time the order of the messages cannot be proven.
      uncertain = true;
      continue;
    }
    if (nextAt !== null && at > nextAt) overlap = true;
    if (previous !== null && at < previous) {
      // The messages of the turn were not written in the order of their
      // sequence: the turn ran while another one was running.
      uncertain = true;
    }
    previous = at;
  }
  return { messages: turn, overlap, uncertain };
}

/**
 * The model that the runtime used for the counted messages of one role.
 *
 * The model of a message is the model that message was answered with. The
 * model of the session is the model the session holds *now*: a session that
 * was switched to another model in a later round would otherwise report its
 * current model for the messages of this round. The messages therefore come
 * first, and the session is only a reference that is labelled as such.
 */
function usedModel(
  store: StoreReading,
  accumulator: RoleAccumulator,
  counted: readonly StoreMessage[],
): {
  readonly provider_id: string | null;
  readonly model_id: string | null;
  readonly source: ModelSource;
  readonly models: readonly string[];
} {
  const ofMessages = new Map<string, { provider_id: string | null; model_id: string }>();
  for (const message of counted) {
    const model = modelOf(message);
    if (model.model_id === null) continue;
    ofMessages.set(`${model.provider_id ?? "unknown"}/${model.model_id}`, {
      provider_id: model.provider_id,
      model_id: model.model_id,
    });
  }
  if (ofMessages.size === 1) {
    const only = [...ofMessages.values()][0]!;
    return {
      provider_id: only.provider_id,
      model_id: only.model_id,
      source: "message",
      models: [...ofMessages.keys()],
    };
  }
  if (ofMessages.size > 1) {
    return { provider_id: null, model_id: null, source: "mixed", models: [...ofMessages.keys()] };
  }
  for (const session of accumulator.sessions) {
    const model = store.models[session];
    if (model && model.model_id !== null) {
      // The session holds a model, but no message of this round proves that
      // this is the model that was used. The value is kept as a reference
      // and the model of the role stays unknown.
      return {
        provider_id: null,
        model_id: null,
        source: "session_config",
        models: [`${model.provider_id ?? "unknown"}/${model.model_id}`],
      };
    }
  }
  return { provider_id: null, model_id: null, source: "unknown", models: [] };
}
