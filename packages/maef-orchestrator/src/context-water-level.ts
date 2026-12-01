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
