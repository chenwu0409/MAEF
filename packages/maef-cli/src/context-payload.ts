/**
 * The payload of a session: what actually enters the window.
 *
 * The context window of a session fills up with the returns of the tools
 * and with the reasoning of the model, and a compaction only rearranges it.
 * The reading of this module is the measurement of that load:
 *
 * - how many requests the session made and how full the window was at the
 *   peak;
 * - how many bytes the tools returned into the window, and which tools
 *   returned them;
 * - how much of that came from reading the same thing again;
 * - where the session stands in the degradation ladder, and what the
 *   session is supposed to do at that level.
 *
 * The rules of these numbers:
 *
 * - the store of the runtime is read in a copy; the reading never writes
 *   into the data directory of an instance;
 * - a number that the store does not carry is `null`, never a zero;
 * - the window of a request is the window of the model that answered it,
 *   read out of the catalogue of the runtime. A session that changed its
 *   model has more than one window, and each request is measured against
 *   its own;
 * - the token estimate of a payload is a character count over 3.00, the
 *   rate that was measured on this runtime (the earlier 3.33 is void);
 * - the reading is a measurement of a past, never an acceptance of it and
 *   never a decision about the work.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { waterLevelOf, type WaterLevel } from "@maef/orchestrator";

import { copyStoreToTemp } from "./temp-store-copy.js";

/**
 * The ladder of the window.
 *
 * The ladder is the one of the host: the orchestrator reads it from
 * `@maef/orchestrator`, and the reading of a session reads it from the
 * same place. A band and its action never differ between the reading of a
 * session and the instruction of a round.
 */
export { waterLevelOf };
export type { WaterLevel };

/** The window that is used when the catalogue does not know the model. */
export const DEFAULT_WINDOW_TOKENS = 204_800;

/** The characters per token that was measured on this runtime. */
export const CHARS_PER_TOKEN = 3.0;

/** One tool and what it returned. */
export interface ToolBucket {
  readonly calls: number;
  readonly bytes: number;
}

/** One file that was read more than once. */
export interface DuplicateRead {
  readonly path: string;
  readonly calls: number;
  readonly repeated_calls: number;
  readonly bytes: number;
  readonly repeated_bytes: number;
}

/**
 * Where the window of a model came from.
 *
 * `model_catalog`: the catalogue of the runtime names that provider and
 * that model. `model_id_fallback`: the provider of the local configuration
 * is not in the catalogue, and the window was taken from the model id
 * alone. `default`: the catalogue does not know the model at all.
 */
export type WindowSource = "model_catalog" | "model_id_fallback" | "default";

/** One model that answered the session, with the window it had. */
export interface ModelUse {
  readonly provider_id: string | null;
  readonly model_id: string | null;
  readonly window_tokens: number | null;
  /** Where the window came from. */
  readonly window_source: WindowSource;
  readonly requests: number;
  readonly peak_prompt_tokens: number;
  /** The peak of the window, in percent. */
  readonly peak_occupancy_pct: number | null;
}

/** One request of the session, with its account of the window. */
export interface PayloadRequest {
  readonly seq: number;
  readonly at: string | null;
  readonly prompt_tokens: number;
  readonly reasoning_tokens: number;
  readonly output_tokens: number;
  readonly tool_return_bytes: number;
  readonly window_tokens: number | null;
  readonly occupancy_pct: number | null;
  readonly model_provider_id: string | null;
  readonly model_id: string | null;
}

/** The band of the window and what the session is supposed to do in it. */
export interface ContextPayload {
  readonly ok: boolean;
  readonly problem: "missing_store" | "unreadable_store" | null;
  readonly session_id: string | null;
  readonly session_title: string | null;
  readonly store: string | null;
  /** The window of the last request of the session. */
  readonly window_tokens: number;
  /** Where the window came from. */
  readonly window_source: WindowSource;
  readonly requests: number;
  readonly first_request_tokens: number | null;
  readonly peak_request_tokens: number | null;
  readonly peak_at: string | null;
  /** The peak of the window, in percent. */
  readonly occupancy_pct: number | null;
  readonly compactions: number;
  /** The median number of minutes between two compactions. */
  readonly compaction_interval_minutes: number | null;
  readonly models: readonly ModelUse[];
  readonly tool_returns: {
    readonly calls: number;
    readonly bytes: number;
    readonly tokens_est: number;
    readonly by_tool: Readonly<Record<string, ToolBucket>>;
    readonly read_bytes: number;
    readonly other_bytes: number;
    readonly reasoning_tokens: number;
    readonly argument_bytes: number;
  };
  readonly duplicate_reads: {
    readonly repeated_calls: number;
    readonly repeated_bytes: number;
    /** The repeated bytes over the bytes of the reads. */
    readonly ratio: number | null;
    readonly top: readonly DuplicateRead[];
  };
  readonly water_level: WaterLevel;
  /** Only when the caller asked for the whole list. */
  readonly requests_detail?: readonly PayloadRequest[];
  readonly sources: readonly string[];
  readonly note: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * The store of the runtime that the reading may use.
 *
 * An explicit store wins, then the data directory of an instance of a
 * round, and otherwise the store of the local runtime.
 */
export function resolveStoreFile(options: {
  readonly storeFile?: string | undefined;
  readonly instanceDataDir?: string | undefined;
}): string {
  if (options.storeFile !== undefined) return options.storeFile;
  if (options.instanceDataDir !== undefined) return join(options.instanceDataDir, "opencode.db");
  return join(homedir(), ".local", "share", "opencode", "opencode.db");
}

/** The text that a tool returned, and the arguments that it was called with. */
function toolOf(part: Record<string, unknown>): {
  readonly name: string;
  readonly return_bytes: number;
  readonly argument_bytes: number;
  readonly path: string | null;
} | null {
  if (part["type"] !== "tool") return null;
  const name = asString(part["name"]);
  if (name === null) return null;
  const state = asRecord(part["state"]);
  const input = asRecord(state["input"]);
  let returnBytes = 0;
  const content = state["content"];
  if (Array.isArray(content)) {
    for (const entry of content) {
      const text = asString(asRecord(entry)["text"]);
      if (text !== null) returnBytes += text.length;
    }
  }
  const error = asRecord(state["error"]);
  const errorText = asString(error["message"]);
  if (errorText !== null) returnBytes += errorText.length;
  const path = asString(input["path"]) ?? asString(input["filePath"]);
  let argumentBytes = 0;
  try {
    argumentBytes = JSON.stringify(input).length;
  } catch {
    argumentBytes = 0;
  }
  return { name, return_bytes: returnBytes, argument_bytes: argumentBytes, path };
}

/**
 * The short form of the payload, for the fixed entries that carry it.
 *
 * The entries stay thin: the summary names the occupancy, the water level
 * and the action, and the full reading stays in `maef context-payload`.
 */
export interface ContextPayloadSummary {
  readonly session_id: string | null;
  readonly occupancy_pct: number | null;
  readonly peak_request_tokens: number | null;
  readonly window_tokens: number;
  readonly window_source: WindowSource;
  readonly band: WaterLevel["band"];
  readonly action: string;
  readonly tool_return_bytes: number;
  readonly duplicate_read_ratio: number | null;
}

/** The short form of a reading. */
export function summarizePayload(payload: ContextPayload): ContextPayloadSummary {
  return {
    session_id: payload.session_id,
    occupancy_pct: payload.occupancy_pct,
    peak_request_tokens: payload.peak_request_tokens,
    window_tokens: payload.window_tokens,
    window_source: payload.window_source,
    band: payload.water_level.band,
    action: payload.water_level.action,
    tool_return_bytes: payload.tool_returns.bytes,
    duplicate_read_ratio: payload.duplicate_reads.ratio,
  };
}

/**
 * The thin reading of the payload, for a session that reads one file.
 *
 * The full list of the requests stays in the JSON; the text names the
 * numbers that a decision needs and points at the entry that carries the
 * rest.
 */
export function renderContextPayload(payload: ContextPayload): string {
  if (!payload.ok) {
    return `载荷读数未取得：${payload.problem}（存储 ${payload.store ?? "未知"}）。没有修改任何状态。\n`;
  }
  const lines: string[] = [];
  lines.push(`# 上下文载荷（会话 ${payload.session_id ?? "未知"}）`);
  lines.push("");
  const occupancy = payload.occupancy_pct === null
    ? "unknown"
    : `${payload.occupancy_pct.toFixed(1)}%`;
  lines.push(
    `窗口占用峰值：${occupancy}（峰值请求 ${payload.peak_request_tokens ?? 0} token`
    + `，窗口 ${payload.window_tokens} token，来源 ${payload.window_source}）`
    + `${payload.peak_at === null ? "" : `，出现在 ${payload.peak_at}`}`,
  );
  lines.push(
    `起点：${payload.first_request_tokens === null ? "unknown" : `${payload.first_request_tokens} token`}`
    + `；请求 ${payload.requests} 次；压缩 ${payload.compactions} 次`
    + (payload.compaction_interval_minutes === null
      ? "；压缩间隔 unknown"
      : `；压缩间隔中位 ${payload.compaction_interval_minutes.toFixed(1)} 分钟`),
  );
  if (payload.models.length > 0) {
    lines.push("用过的模型（各自的窗口）：");
    for (const model of payload.models) {
      lines.push(
        `  - ${model.provider_id ?? "?"} / ${model.model_id ?? "?"}：${model.requests} 次`
        + `，窗口 ${model.window_tokens ?? "unknown"} token（来源 ${model.window_source}）`
        + `，峰值 ${model.peak_prompt_tokens} token`
        + `（${model.peak_occupancy_pct === null ? "unknown" : `${model.peak_occupancy_pct.toFixed(1)}%`}）`,
      );
    }
  }
  lines.push(
    `工具返回：${payload.tool_returns.calls} 次，${payload.tool_returns.bytes} 字`
    + `（≈ ${payload.tool_returns.tokens_est} token）；`
    + `读类 ${payload.tool_returns.read_bytes} 字 / 其它 ${payload.tool_returns.other_bytes} 字；`
    + `工具参数 ${payload.tool_returns.argument_bytes} 字；推理 ${payload.tool_returns.reasoning_tokens} token`,
  );
  const ratio = payload.duplicate_reads.ratio === null
    ? "unknown"
    : `${(100 * payload.duplicate_reads.ratio).toFixed(1)}%`;
  lines.push(
    `重复读取：${payload.duplicate_reads.repeated_calls} 次重复，${payload.duplicate_reads.repeated_bytes} 字`
    + `（占读类返回 ${ratio}）`,
  );
  for (const entry of payload.duplicate_reads.top.slice(0, 5)) {
    lines.push(`  - ${entry.path}：读 ${entry.calls} 次，重复 ${entry.repeated_calls} 次，重复 ${entry.repeated_bytes} 字`);
  }
  lines.push(`水位：${payload.water_level.band} → ${payload.water_level.action}`);
  lines.push(payload.note);
  return `${lines.join("\n")}\n`;
}

/**
 * The one line that a fixed entry adds when it names a session.
 *
 * The line is a reading of the window, never an acceptance of the work.
 */
export function payloadLine(payload: ContextPayload): string {
  if (!payload.ok) return `载荷：未取得（${payload.problem ?? "unknown"}）。`;
  const occupancy = payload.occupancy_pct === null ? "unknown" : `${payload.occupancy_pct.toFixed(1)}%`;
  return `载荷：占用 ${occupancy}（${payload.peak_request_tokens ?? 0} token）；水位 ${payload.water_level.band} → ${payload.water_level.action}`;
}

/** Writes the reading to a file, for a caller that wants to keep it. */
export function writeContextPayload(file: string, payload: ContextPayload): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    return true;
  } catch {
    return false;
  }
}

/**
 * The windows of the models, out of the catalogue that the runtime cached.
 *
 * The catalogue is the only source of the window that the provider gave:
 * a session that changed its model has a different window per request, and
 * the reading measures each request against its own.
 *
 * A provider of the local configuration may be a custom one that the
 * catalogue does not name. Its models are then resolved by the model id
 * alone, and the window that the catalogue gives most often for that model
 * is the one that is used. The source of the window says which of the two
 * ways was taken.
 */
function readModelWindows(
  db: { prepare: (sql: string) => { all: (...params: unknown[]) => unknown[] } },
): {
  readonly exact: Map<string, number>;
  readonly byModelId: Map<string, number>;
} {
  const exact = new Map<string, number>();
  // How often the catalogue gives a window for a model id, per window.
  const counts = new Map<string, Map<number, number>>();
  const empty = (): { exact: Map<string, number>; byModelId: Map<string, number> } => ({
    exact,
    byModelId: new Map<string, number>(),
  });
  let raw: unknown;
  try {
    const rows = db.prepare("SELECT value FROM kv WHERE key = ?").all("models-dev:v2:catalog");
    const first = rows[0];
    if (first === null || typeof first !== "object") return empty();
    raw = (first as Record<string, unknown>)["value"];
  } catch {
    return empty();
  }
  if (typeof raw !== "string") return empty();
  let catalogue: unknown;
  try {
    catalogue = JSON.parse(raw);
  } catch {
    return empty();
  }
  const root = asRecord(catalogue);
  let body: unknown = root["body"];
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return empty();
    }
  }
  const providers = asRecord(body);
  for (const [providerId, provider] of Object.entries(providers)) {
    const models = asRecord(asRecord(provider)["models"]);
    for (const [modelId, model] of Object.entries(models)) {
      const limit = asNumber(asRecord(asRecord(model)["limit"])["context"]);
      if (limit === null || limit <= 0) continue;
      exact.set(`${providerId}/${modelId}`, limit);
      const seen = counts.get(modelId) ?? new Map<number, number>();
      seen.set(limit, (seen.get(limit) ?? 0) + 1);
      counts.set(modelId, seen);
    }
  }
  // The window that the catalogue gives most often for a model id. A tie
  // goes to the smaller window: the reading errs towards saying that the
  // window is fuller than it is.
  const fallback = new Map<string, number>();
  for (const [modelId, limits] of counts) {
    let best: number | null = null;
    let bestCount = 0;
    for (const [limit, count] of limits) {
      if (count > bestCount || (count === bestCount && best !== null && limit < best)) {
        best = limit;
        bestCount = count;
      }
    }
    if (best !== null) fallback.set(modelId, best);
  }
  return { exact, byModelId: fallback };
}

/**
 * Reads the payload of a session out of the store of the runtime.
 *
 * The session is the one that was named, or the latest session of the
 * project, or the latest session of the store.
 */
export async function readContextPayload(options: {
  readonly storeFile?: string | undefined;
  readonly instanceDataDir?: string | undefined;
  readonly sessionId?: string | undefined;
  readonly projectDir?: string | undefined;
  readonly full?: boolean | undefined;
  readonly windowTokens?: number | undefined;
}): Promise<ContextPayload> {
  const fallbackWindow = options.windowTokens ?? DEFAULT_WINDOW_TOKENS;
  const storeFile = resolveStoreFile(options);
  const copy = copyStoreToTemp(storeFile, "maef-payload-");
  if (copy === null) {
    return emptyPayload("missing_store", storeFile, fallbackWindow);
  }

  const sqlite = (await import("node:sqlite")) as unknown as {
    DatabaseSync: new (file: string) => {
      prepare: (sql: string) => { all: (...params: unknown[]) => unknown[] };
      close: () => void;
    };
  };

  let db: { prepare: (sql: string) => { all: (...params: unknown[]) => unknown[] }; close: () => void } | null = null;
  try {
    db = new sqlite.DatabaseSync(copy.file);
    const sessions = db
      .prepare("SELECT id, title, directory, time_created FROM session_v2")
      .all() as { id: string; title: string | null; directory: string | null; time_created: number }[];
    const wanted = options.sessionId;
    let session = wanted === undefined
      ? undefined
      : sessions.find((entry) => entry.id === wanted);
    if (session === undefined && wanted === undefined) {
      const project = options.projectDir;
      const inProject = project === undefined
        ? []
        : sessions.filter((entry) => {
          if (entry.directory === null) return false;
          const left = entry.directory.replace(/[\\/]+$/, "").toLowerCase();
          const right = project.replace(/[\\/]+$/, "").toLowerCase();
          return left === right;
        });
      const pool = inProject.length > 0 ? inProject : sessions;
      session = [...pool].sort((left, right) => right.time_created - left.time_created)[0];
    }
    if (session === undefined) {
      return emptyPayload("unreadable_store", storeFile, fallbackWindow);
    }

    const windows = readModelWindows(db);
    /**
     * The window of one model, and where that window came from.
     *
     * The catalogue is asked by the provider and the model first. A
     * provider of the local configuration may be one that the catalogue
     * does not name; the model id alone is then the second way. The
     * source says which way was taken, so that a reading never hides that
     * it guessed.
     */
    const windowOf = (providerId: string | null, modelId: string | null): {
      readonly tokens: number | null;
      readonly source: WindowSource;
    } => {
      if (providerId === null || modelId === null) {
        return { tokens: null, source: "default" };
      }
      const exact = windows.exact.get(`${providerId}/${modelId}`);
      if (exact !== undefined) return { tokens: exact, source: "model_catalog" };
      const byModelId = windows.byModelId.get(modelId);
      if (byModelId !== undefined) return { tokens: byModelId, source: "model_id_fallback" };
      return { tokens: null, source: "default" };
    };
    const rows = db
      .prepare("SELECT seq, type, time_created, data FROM session_message WHERE session_id = ? ORDER BY seq")
      .all(session.id) as { seq: number; type: string; time_created: number; data: string }[];

    const requests: PayloadRequest[] = [];
    const byTool: Record<string, ToolBucket> = {};
    const readPaths = new Map<string, { calls: number; bytes: number }>();
    const modelUses = new Map<string, ModelUse>();
    let toolCalls = 0;
    let toolBytes = 0;
    let readBytes = 0;
    let otherBytes = 0;
    let argumentBytes = 0;
    let reasoningTokens = 0;
    let compactions = 0;
    const compactionTimes: number[] = [];

    for (const row of rows) {
      if (row.type === "compaction") {
        compactions += 1;
        compactionTimes.push(row.time_created);
        continue;
      }
      if (row.type !== "assistant") continue;
      let message: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(row.data);
        message = asRecord(parsed);
      } catch {
        continue;
      }
      const tokens = asRecord(message["tokens"]);
      const cache = asRecord(tokens["cache"]);
      const promptTokens = (asNumber(tokens["input"]) ?? 0) + (asNumber(cache["read"]) ?? 0);
      const reasoning = asNumber(tokens["reasoning"]) ?? 0;
      const output = asNumber(tokens["output"]) ?? 0;
      reasoningTokens += reasoning;

      const model = asRecord(message["model"]);
      const providerId = asString(model["providerID"]);
      const modelId = asString(model["id"]);
      const modelKey = `${providerId ?? "?"}/${modelId ?? "?"}`;
      const resolved = windowOf(providerId, modelId);
      const window = resolved.tokens;

      let requestBytes = 0;
      const content = message["content"];
      if (Array.isArray(content)) {
        for (const raw of content) {
          const tool = toolOf(asRecord(raw));
          if (tool === null) continue;
          toolCalls += 1;
          toolBytes += tool.return_bytes;
          requestBytes += tool.return_bytes;
          argumentBytes += tool.argument_bytes;
          if (tool.name === "read") readBytes += tool.return_bytes;
          else otherBytes += tool.return_bytes;
          const bucket = byTool[tool.name] ?? { calls: 0, bytes: 0 };
          byTool[tool.name] = { calls: bucket.calls + 1, bytes: bucket.bytes + tool.return_bytes };
          if (tool.name === "read" && tool.path !== null) {
            const key = tool.path.replace(/[\\/]+$/, "").toLowerCase();
            const seen = readPaths.get(key) ?? { calls: 0, bytes: 0 };
            readPaths.set(key, { calls: seen.calls + 1, bytes: seen.bytes + tool.return_bytes });
          }
        }
      }
      if (promptTokens === 0 && output === 0 && requestBytes === 0) continue;

      const occupancy = window === null || window <= 0
        ? null
        : (100 * promptTokens) / window;
      const use = modelUses.get(modelKey) ?? {
        provider_id: providerId,
        model_id: modelId,
        window_tokens: window,
        window_source: resolved.source,
        requests: 0,
        peak_prompt_tokens: 0,
        peak_occupancy_pct: null,
      };
      modelUses.set(modelKey, {
        ...use,
        requests: use.requests + 1,
        peak_prompt_tokens: Math.max(use.peak_prompt_tokens, promptTokens),
        peak_occupancy_pct: occupancy === null
          ? use.peak_occupancy_pct
          : Math.max(use.peak_occupancy_pct ?? 0, occupancy),
      });

      requests.push({
        seq: row.seq,
        at: new Date(row.time_created).toISOString(),
        prompt_tokens: promptTokens,
        reasoning_tokens: reasoning,
        output_tokens: output,
        tool_return_bytes: requestBytes,
        window_tokens: window,
        occupancy_pct: occupancy,
        model_provider_id: providerId,
        model_id: modelId,
      });
    }

    const promptSeries = requests.map((request) => request.prompt_tokens).filter((value) => value > 0);
    const firstRequest = promptSeries.length > 0 ? promptSeries[0]! : null;
    // The request that filled its own window the most. The window differs
    // per model, so the occupancy and the token count that belong to it
    // are the ones of the same request.
    let fullestRequest: PayloadRequest | null = null;
    let largestPrompt: number | null = null;
    for (const request of requests) {
      if (largestPrompt === null || request.prompt_tokens > largestPrompt) {
        largestPrompt = request.prompt_tokens;
      }
      if (request.occupancy_pct === null) continue;
      if (fullestRequest === null || request.occupancy_pct > (fullestRequest.occupancy_pct ?? 0)) {
        fullestRequest = request;
      }
    }
    const peak = fullestRequest?.prompt_tokens ?? largestPrompt;
    const peakAt = fullestRequest?.at ?? null;
    const peakOccupancy = fullestRequest?.occupancy_pct ?? null;

    const lastRequest = requests.length > 0 ? requests[requests.length - 1]! : null;
    const windowTokens = fullestRequest?.window_tokens ?? lastRequest?.window_tokens ?? fallbackWindow;
    const modelOf = (request: PayloadRequest | null): ModelUse | null => {
      if (request === null) return null;
      return modelUses.get(`${request.model_provider_id ?? "?"}/${request.model_id ?? "?"}`) ?? null;
    };
    const windowSource: WindowSource = (() => {
      const model = modelOf(fullestRequest) ?? modelOf(lastRequest);
      if (model === null) return "default";
      return model.window_source;
    })();

    const gaps: number[] = [];
    const orderedCompactions = [...compactionTimes].sort((left, right) => left - right);
    for (let index = 1; index < orderedCompactions.length; index += 1) {
      gaps.push((orderedCompactions[index]! - orderedCompactions[index - 1]!) / 60000);
    }
    gaps.sort((left, right) => left - right);
    const compactionInterval = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)]! : null;

    const duplicates: DuplicateRead[] = [];
    let repeatedCalls = 0;
    let repeatedBytes = 0;
    for (const [path, seen] of readPaths) {
      if (seen.calls < 2) continue;
      const perCall = seen.calls > 0 ? seen.bytes / seen.calls : 0;
      const extraCalls = seen.calls - 1;
      const extraBytes = Math.round(perCall * extraCalls);
      repeatedCalls += extraCalls;
      repeatedBytes += extraBytes;
      duplicates.push({
        path,
        calls: seen.calls,
        repeated_calls: extraCalls,
        bytes: seen.bytes,
        repeated_bytes: extraBytes,
      });
    }
    duplicates.sort((left, right) => right.repeated_bytes - left.repeated_bytes);

    return {
      ok: true,
      problem: null,
      session_id: session.id,
      session_title: session.title ?? null,
      store: storeFile,
      window_tokens: windowTokens,
      window_source: windowSource,
      requests: requests.length,
      first_request_tokens: firstRequest,
      peak_request_tokens: peak,
      peak_at: peakAt,
      occupancy_pct: peakOccupancy,
      compactions,
      compaction_interval_minutes: compactionInterval,
      models: [...modelUses.values()].sort((left, right) => right.requests - left.requests),
      tool_returns: {
        calls: toolCalls,
        bytes: toolBytes,
        tokens_est: Math.round(toolBytes / CHARS_PER_TOKEN),
        by_tool: byTool,
        read_bytes: readBytes,
        other_bytes: otherBytes,
        reasoning_tokens: reasoningTokens,
        argument_bytes: argumentBytes,
      },
      duplicate_reads: {
        repeated_calls: repeatedCalls,
        repeated_bytes: repeatedBytes,
        ratio: readBytes > 0 ? repeatedBytes / readBytes : null,
        top: duplicates.slice(0, 10),
      },
      water_level: waterLevelOf(peakOccupancy),
      ...(options.full === true ? { requests_detail: requests } : {}),
      sources: [storeFile],
      note: "这是对已经发生过的会话的读数，不是验收，也不是对工作的结论；存储是在副本里读的。",
    };
  } catch {
    return emptyPayload("unreadable_store", storeFile, fallbackWindow);
  } finally {
    try {
      db?.close();
    } catch {
      /* the operating system closes the file when the process ends */
    }
    copy.release();
  }
}

/** A reading that carries nothing, for a store that could not be read. */
function emptyPayload(
  problem: "missing_store" | "unreadable_store",
  storeFile: string,
  windowTokens: number,
): ContextPayload {
  return {
    ok: false,
    problem,
    session_id: null,
    session_title: null,
    store: storeFile,
    window_tokens: windowTokens,
    window_source: "default",
    requests: 0,
    first_request_tokens: null,
    peak_request_tokens: null,
    peak_at: null,
    occupancy_pct: null,
    compactions: 0,
    compaction_interval_minutes: null,
    models: [],
    tool_returns: {
      calls: 0,
      bytes: 0,
      tokens_est: 0,
      by_tool: {},
      read_bytes: 0,
      other_bytes: 0,
      reasoning_tokens: 0,
      argument_bytes: 0,
    },
    duplicate_reads: { repeated_calls: 0, repeated_bytes: 0, ratio: null, top: [] },
    water_level: waterLevelOf(null),
    sources: [storeFile],
    note: "没有读到运行时的存储；没有修改任何文件，也没有改动任何状态。",
  };
}
