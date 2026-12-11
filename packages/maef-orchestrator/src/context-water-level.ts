/**
 * The ladder of the window, and the reading the host takes of it.
 *
 * The window of a session fills up. The host cannot see the window of a
 * session, but it can see what it delivered into it, and the size of that
 * payload is the reading the host owns: it is the number of characters the
 * host has put into the session of a role, divided by the window of the
 * model, at the rate of 3.00 characters per token that was measured on this
 * runtime.
 *
 * That reading is a **lower bound** of the occupancy of the session: the
 * tool returns of the role and its own reasoning are not in it. It is
 * never written down as the occupancy of the window, only as the payload
 * the host delivered.
 *
 * The ladder itself has four steps and three thresholds:
 *
 * - under 60%: nothing changes;
 * - from 60%: cut the payload — read in slices, thin gates, summaries
 *   instead of whole files;
 * - from 75%: write the handover and ask for a new session;
 * - from 85%: only wrap up; no new whole-file read.
 *
 * The three numbers are the start of the ladder, not a conclusion about
 * this project: they are the numbers of the plan of the 26th of November
 * 2026, and the reading that is measured here is the reading of the host.
 *
 * This module is the one truth of the ladder: the CLI reads the same
 * ladder through it, so that a band and its action never differ between
 * the reading of a session and the instruction of a round.
 */

/** The four bands of the ladder. */
export const WATER_LEVEL_BANDS = ["under_60", "60_75", "75_85", "over_85"] as const;
export type WaterLevelBand = (typeof WATER_LEVEL_BANDS)[number];

/** The band of the window and what the session is supposed to do in it. */
export interface WaterLevel {
  /** `under_60`, `60_75`, `75_85` or `over_85`. */
  readonly band: WaterLevelBand;
  /** The occupancy in percent, or `null` when there is no reading. */
  readonly occupancy_pct: number | null;
  /** What to do at this level. It is advice, not an approval. */
  readonly action: string;
}

/** The three thresholds of the ladder, in percent of the window. */
export const WATER_LEVEL_THRESHOLDS = {
  /** From here on the payload is cut. */
  trim: 60,
  /** From here on the handover is written and a new session is asked for. */
  handover: 75,
  /** From here on only the wrap up is left. */
  wrap_up: 85,
} as const;

/** The window of the model, in tokens, when the reading does not name one. */
export const HOST_WINDOW_TOKENS = 204_800;

/** The characters per token that was measured on this runtime. */
export const HOST_CHARS_PER_TOKEN = 3.0;

/**
 * The band of an occupancy and the action that belongs to it.
 *
 * A reading that does not exist is not a zero: the action of a missing
 * reading is to take one, not to behave as if the window were empty.
 */
export function waterLevelOf(occupancyPct: number | null): WaterLevel {
  if (occupancyPct === null) {
    return {
      band: "under_60",
      occupancy_pct: null,
      action: "没有读数：先量一次载荷再决定，不要凭感觉整读。",
    };
  }
  if (occupancyPct >= WATER_LEVEL_THRESHOLDS.wrap_up) {
    return {
      band: "over_85",
      occupancy_pct: occupancyPct,
      action: "只做收尾：不再开新的整读，落交接说明与风险记录，把会话交出去。",
    };
  }
  if (occupancyPct >= WATER_LEVEL_THRESHOLDS.handover) {
    return {
      band: "75_85",
      occupancy_pct: occupancyPct,
      action: "准备换会话：先落交接说明（目标／已改文件与版本／验证结果／阻塞／下一步／待裁定项），再交接。",
    };
  }
  if (occupancyPct >= WATER_LEVEL_THRESHOLDS.trim) {
    return {
      band: "60_75",
      occupancy_pct: occupancyPct,
      action: "先做分区裁剪：改切片读与薄门禁，日志与脚本输出落盘只回摘要，不要整读。",
    };
  }
  return {
    band: "under_60",
    occupancy_pct: occupancyPct,
    action: "正常：继续按需切片读，保持每轮留交接；不需要换会话。",
  };
}

/**
 * The occupancy of the window that the payload the host delivered implies.
 *
 * The reading is the number of characters of the payload, at 3.00
 * characters per token, over the window of the model. It is the payload
 * the host delivered and nothing else: the tool returns of the role and
 * its own reasoning are not counted, so the number is a lower bound of the
 * occupancy of the session.
 */
export function occupancyPctOfPayload(
  payloadChars: number,
  windowTokens: number = HOST_WINDOW_TOKENS,
): number {
  if (!Number.isFinite(payloadChars) || payloadChars <= 0) return 0;
  if (!Number.isFinite(windowTokens) || windowTokens <= 0) return 0;
  const tokens = payloadChars / HOST_CHARS_PER_TOKEN;
  return (tokens / windowTokens) * 100;
}

/**
 * The one line that tells a role where the ladder stands.
 *
 * The line says what was measured, in the words of the reading: the
 * characters the host delivered, the window they are measured against and
 * the band they fall into. A role that reads the line knows whether it
 * has to cut its payload, to hand over or to wrap up.
 */
export function renderWaterLevelLine(level: WaterLevel, payloadChars: number): string {
  const occupancy =
    level.occupancy_pct === null ? "unknown" : `${level.occupancy_pct.toFixed(1)}%`;
  return (
    `窗口占用下界（下界＝宿主已交付给本角色的消息字符 ${payloadChars}，` +
    `按 ${HOST_CHARS_PER_TOKEN.toFixed(2)} 字符/token 折算，窗口 ${HOST_WINDOW_TOKENS} token）：` +
    `${occupancy}；档位 ${level.band}；本轮动作：${level.action}`
  );
}

/**
 * The largest return of one tool call, in tokens.
 *
 * The rule of the framework: a return that is larger than this is cut
 * into slices before it travels. The rule was measured: after a
 * compaction, **50.9%** of the filling of the window was the return of
 * the tools, and a session that keeps asking for whole files pays for
 * them twice -- once in the return and once in the read back.
 */
export const MAX_TOOL_RETURN_TOKENS = 8_000;

/** The largest return of one tool call, in characters. */
export const MAX_TOOL_RETURN_CHARS = MAX_TOOL_RETURN_TOKENS * HOST_CHARS_PER_TOKEN;

/**
 * What the host does in a band of the ladder.
 *
 * The ladder is advice until the host acts on it, and the host is the
 * only one that can act: the role may be told to read in slices, but
 * only the host decides what it hands over. The plan is the decision
 * of the host for one band.
 */
export interface DegradationPlan {
  /** The band the plan belongs to. */
  readonly band: WaterLevelBand;
  /** The host hands over slices of a body instead of the whole body. */
  readonly read_in_slices: boolean;
  /** The host trims the noise of a listing before it travels. */
  readonly trim_listings: boolean;
  /** The host writes the handover note and asks for a new session. */
  readonly write_handover: boolean;
  /** Only the wrap up is left: no new whole file is read. */
  readonly wrap_up_only: boolean;
  /** The largest return of one tool call in this band. */
  readonly max_tool_chars: number;
}

/**
 * The plan of the host for the band of a reading.
 *
 * The plan only ever takes away: under 60% the host hands over what it
 * has, from 60% it hands over slices, from 75% it asks for a new session
 * and from 85% it stops reading altogether.
 */
export function degradationPlanOf(level: WaterLevel): DegradationPlan {
  switch (level.band) {
    case "over_85":
      return {
        band: level.band,
        read_in_slices: true,
        trim_listings: true,
        write_handover: true,
        wrap_up_only: true,
        max_tool_chars: Math.floor(MAX_TOOL_RETURN_CHARS / 2),
      };
    case "75_85":
      return {
        band: level.band,
        read_in_slices: true,
        trim_listings: true,
        write_handover: true,
        wrap_up_only: false,
        max_tool_chars: MAX_TOOL_RETURN_CHARS,
      };
    case "60_75":
      return {
        band: level.band,
        read_in_slices: true,
        trim_listings: true,
        write_handover: false,
        wrap_up_only: false,
        max_tool_chars: MAX_TOOL_RETURN_CHARS,
      };
    default:
      return {
        band: level.band,
        read_in_slices: false,
        trim_listings: false,
        write_handover: false,
        wrap_up_only: false,
        max_tool_chars: MAX_TOOL_RETURN_CHARS,
      };
  }
}

/** One slice of a body, and what was left out of it. */
export interface Slice {
  /** The text that travels. */
  readonly text: string;
  /** The marker that names what was left out. */
  readonly marker: string;
  /** The number of the lines of the whole body. */
  readonly lines: number;
  /** The number of the characters of the whole body. */
  readonly chars: number;
}

/**
 * Cut a body into a slice that fits.
 *
 * The cut keeps the **head** and the **tail** of the body and names the
 * lines it left out. The runtime of the model keeps the tail and drops
 * the head, and the measurement says that the dropped head is noise in
 * 99.1% of the cases -- but a host that drops the head silently is a
 * host that loses the beginning of a file without saying so. The marker
 * names the range that is missing, so that the reader can open exactly
 * that range.
 */
export function sliceForDelivery(text: string, maxChars: number = MAX_TOOL_RETURN_CHARS): Slice {
  const lines = text.split("\n");
  const chars = text.length;
  if (chars <= maxChars || lines.length <= 4) {
    return { text, marker: "", lines: lines.length, chars };
  }
  const headCount = Math.max(2, Math.floor(lines.length / 2));
  const tailCount = Math.max(1, lines.length - headCount);
  const head = lines.slice(0, headCount).join("\n");
  const tail = lines.slice(lines.length - tailCount).join("\n");
  const missingFrom = headCount + 1;
  const missingTo = lines.length - tailCount;
  const marker = `[showing lines 1-${headCount} and ${lines.length - tailCount + 1}-${lines.length} of ${lines.length}]`;
  const body = `${head}\n${marker}\n${tail}`;
  const note = `（中间第 ${missingFrom}-${missingTo} 行没有随这一份交付，要读就读这一段，不要整读）`;
  return { text: `${body}\n${note}`, marker, lines: lines.length, chars };
}

/**
 * The noise of a listing: the entries that no one has to read.
 *
 * The measurement says that the listing of the directories is a quarter
 * of the output of the shell and that removing its noise saves 1.0% of
 * the window -- the bucket is large, the saving is small, and a host
 * that pays for the whole bucket pays for the noise of it.
 */
export const LISTING_NOISE_PATTERNS: readonly RegExp[] = Object.freeze([
  /(^|[\\/])(node_modules|dist|build|out|coverage|target|__pycache__|\.git|obj|bin)([\\/]|$)/i,
  /\.(map|log|tmp|cache|lock|pyc|so|dll|exe)$/i,
]);

/** The result of trimming a listing. */
export interface TrimmedListing {
  /** The lines that stay. */
  readonly lines: readonly string[];
  /** The lines that were dropped. */
  readonly dropped: readonly string[];
  /** The characters the trimming saved. */
  readonly saved_chars: number;
}

/**
 * Trim the noise of a listing.
 *
 * The lines that stay are the lines a reader may open. The dropped
 * lines are counted and named, so that the trimming is visible and not a
 * silent loss.
 */
export function trimListing(
  lines: readonly string[],
  noise: readonly RegExp[] = LISTING_NOISE_PATTERNS,
): TrimmedListing {
  const kept: string[] = [];
  const dropped: string[] = [];
  let saved = 0;
  for (const line of lines) {
    if (noise.some((pattern) => pattern.test(line))) {
      dropped.push(line);
      saved += line.length + 1;
      continue;
    }
    kept.push(line);
  }
  return { lines: kept, dropped, saved_chars: saved };
}
