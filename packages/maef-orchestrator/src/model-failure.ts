/** Model faults are observations, never permission to replay or switch providers. */
export type ModelFailureKind = "quota_exhausted" | "rate_limited" | "network_error" | "instance_unavailable" | "context_overflow" | "authentication" | "output_format" | "unknown";
export interface ModelFailure { readonly category: ModelFailureKind; readonly description: string; readonly retryAt: string | null; readonly actions: readonly string[]; readonly status_code?: number }
const DESCRIPTIONS: Record<ModelFailureKind, string> = {
  quota_exhausted: "模型套餐或额度不足；恢复时间未知，等待可信额度信息或负责人决定",
  rate_limited: "模型请求触发速率限制；不循环试探，不自动重发",
  network_error: "模型或运行服务网络故障；先核对原消息结果",
  instance_unavailable: "运行实例自身接口不可用（状态码见证据）；先看实例侧日志再决定，不自动重发、不换模型",
  context_overflow: "上下文容量不足；保留检查点，需明确交接后恢复",
  authentication: "模型认证失败；不尝试其他密钥或套餐",
  output_format: "模型输出格式或完整性不满足契约",
  unknown: "模型故障类型未证实；保留原消息键与未知副作用",
};
/**
 * Where the fault was reported by.
 *
 * `upstream` is the default: the provider of the model. `instance` is the
 * **local isolated instance** of the round — the program that answers on
 * the port of the round. The two need a different reading: a fault that
 * the instance itself reports is a fault of the running instance, not a
 * fault of the network between the machine and the provider, and the root
 * cause of the first one is only in the log of the instance.
 */
export type ModelFailureOrigin = "upstream" | "instance";
export function classifyModelFailure(error: unknown, options: { now?: number; retryAfterSeconds?: number; origin?: ModelFailureOrigin } = {}): ModelFailure {
  const parts: string[] = []; let status: number | undefined;
  function inspect(value: unknown, depth: number): void {
    if (depth > 3) return;
    if (typeof value === "string") { parts.push(value.slice(0, 2000)); return; }
    if (!value || typeof value !== "object") return;
    const obj = value as Record<string, unknown>;
    if (typeof obj.status === "number") status = obj.status;
    for (const key of ["name", "code", "type", "message", "error", "data", "details"]) if (obj[key] !== undefined) inspect(obj[key], depth + 1);
  }

  inspect(error, 0);
  const text = parts.join(" ").toLowerCase();
  let category: ModelFailureKind = "unknown";
  // The wording of the upstream decides the class, and the same fault in
  // two languages is the same fault: the provider whose plan ran out of
  // its quota answers in Chinese ("用量上限"), and the host has to read
  // that text as the exhaustion of the quota and not as a rate limit of
  // the provider. The two need a different recovery, and only the first
  // one asks the account for a trusted moment of recovery.
  //
  // The two wordings must not be read out of one another: a rate limit
  // that names the plan ("Your plan rate limit exceeded") is a rate
  // limit, not the exhaustion of the quota. The quota wording is
  // therefore the wording that names the quota itself ("quota",
  // "exhausted", "用量上限"), and the name of the plan alone ("plan
  // ... limit") is not a quota wording.
  if (/insufficient[_ ]quota|quota.{0,25}(exceed|exhaust)|credit.{0,15}(exhaust|insufficient)|plan.{0,30}exhaust|额度.{0,10}(耗尽|不足)|套餐.{0,10}(耗尽|不足)|用量上限|用量超限|额度上限|超出用量|超出额度/.test(text)) category = "quota_exhausted";
  else if (status === 429 || /rate[_ -]?limit|too many requests|requests? per minute|\brpm\b|request limit|限流|速率限制|每分钟/.test(text)) category = "rate_limited";
  else if (status === 401 || status === 403 || /unauthori[sz]ed|invalid.{0,10}api.?key|authentication/.test(text)) category = "authentication";
  else if (/context.{0,15}(length|window|exceed|overflow)|maximum.{0,12}tokens/.test(text)) category = "context_overflow";
  // The instance of the round that answers with "the service is not
  // available" is not a network fault of the machine: the instance is the
  // one that could not serve, and the root cause of that is only in the
  // log of the instance. Reading it as a network fault sends the person
  // to look at the wrong place, and that is what the third round of the
  // demo ran into: the first dispatch was classified as a network fault,
  // and the log of the instance was the only place where the truth was.
  //
  // The class says **what was observed** — the own interface of the
  // instance answered with a service-unavailable status — and not where
  // the fault behind it sits. The status code travels with the reading,
  // so that the evidence says which answer it was.
  else if (options.origin === "instance" && (status === 503 || /service unavailable/i.test(text))) category = "instance_unavailable";
  else if (status !== undefined && status >= 500 || /econnreset|enotfound|fetch failed|network|timed? ?out|timeout/.test(text)) category = "network_error";
  else if (/invalid.?json|output.?format|missing.?completion|truncated/.test(text)) category = "output_format";
  const seconds = options.retryAfterSeconds;
  const retryAt = category === "rate_limited" && typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 && seconds <= 7 * 86400
    ? new Date((options.now ?? Date.now()) + seconds * 1000).toISOString() : null;
  return { category, description: DESCRIPTIONS[category], retryAt,
    ...(status !== undefined ? { status_code: status } : {}),
    actions: ["等待可信恢复信号或负责人决定", "按原 session/message 键只读核对后显式恢复；不自动重发或换模型"] };
}
