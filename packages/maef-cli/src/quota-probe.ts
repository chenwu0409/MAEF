/**
 * The upstream quota of a provider, read by one fixed probe.
 *
 * Until now the quota of the plan was read by hand, before a round, by
 * whoever prepared it, and the reading was not a record of the framework:
 * there was no fixed place to ask, and no way to tell afterwards whether
 * the round ran on a plan that had room or on one that had not.
 *
 * This module is that fixed place. It asks the provider one small
 * question and it reads the answer in the only way that is honest:
 *
 * - **the provider answered** ⇒ the plan had room at this moment. The
 *   amount that is left is **not** read: no provider of this round
 *   reports a trusted amount, and a number that is not read is not
 *   written down;
 * - **the provider says that the quota is exhausted** ⇒ the plan had no
 *   room, and the round stops;
 * - **the answer says nothing about the quota** ⇒ the state is unknown,
 *   and unknown is not "available".
 *
 * The probe asks the provider itself. It never guesses an endpoint, it
 * never reads a credential file, and it never prints or writes the value
 * of the credential: the name of the environment variable that holds it
 * is the only thing the caller gives.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { classifyModelFailure } from "@maef/orchestrator";

/** What the probe could read. */
export type QuotaState = "available" | "exhausted" | "degraded" | "unknown";

export interface QuotaProbeOptions {
  /** The provider the probe asks. */
  readonly provider: string;
  /** The model the probe asks for. */
  readonly model: string;
  /** The address of the provider. The probe never guesses one. */
  readonly endpoint: string;
  /** The name of the environment variable that holds the credential. */
  readonly credentialEnv: string;
  /** The file the reading is appended to. */
  readonly ledger: string;
  /** The deadline of the one request. */
  readonly timeoutMs?: number;
  /** The transport of the probe. It is a parameter so that the tests do not talk to a provider. */
  readonly fetchImpl?: typeof fetch;
  /**
   * The environment the credential is read from.
   *
   * The value of the credential never enters a reading, and the name of
   * the variable is the only thing the caller gives. The environment
   * itself is a parameter so that a test may give a value of its own
   * without touching the environment of the machine.
   */
  readonly env?: NodeJS.ProcessEnv;
  /**
   * The file that receives a copy of the reading.
   *
   * The ledger of the quota lives outside of the round, and a round that
   * does not carry its own reading cannot be reconciled afterwards. The
   * snapshot is a **copy**: the ledger keeps its place and its way of
   * working, and the round carries a reading that belongs to it.
   */
  readonly snapshot?: string;
}

export interface QuotaReading {
  readonly ok: boolean;
  readonly state: QuotaState;
  readonly provider: string;
  readonly model: string;
  /** The amount that is left. It is always null: no trusted source of it is read. */
  readonly remaining: null;
  /** The category of the fault, when the provider refused. */
  readonly failure_category: string | null;
  /** What the provider said, without the secret and without the whole body. */
  readonly provider_message: string | null;
  /** The file the reading was appended to. */
  readonly ledger: string | null;
  /**
   * Whether the ledger itself is the problem.
   *
   * A ledger that cannot be read back is a different fact from a provider
   * that answered nothing: the first one is a fault of the reading, the
   * second one is a fact about the plan. The caller tells them apart by
   * this field and not by the absence of the file.
   */
  readonly ledger_problem: boolean;
  /**
   * The file that received the copy of this reading, when one was asked
   * for and the copy was written.
   */
  readonly snapshot: string | null;
  /** Whether the copy of the reading could not be written. */
  readonly snapshot_problem: boolean;
  readonly note: string;
}

const NOTE =
  "这一次读数是「能不能用」，不是「还剩多少」：没有可信的剩余额度来源，就没有剩余额度的数字。" +
  "没有调用厂商的业务接口，没有写入业务库，没有打印凭据。";

/** The longest provider message that is kept. */
const MAX_MESSAGE = 400;

/**
 * Read the upstream quota of a provider.
 *
 * The function talks to the provider once and it writes one line into the
 * ledger. It never throws for a refusal of the provider: a refusal is a
 * reading, and the reading says which kind of refusal it was.
 *
 * When the host names a **snapshot** file, a copy of the reading is
 * written into it. The snapshot is what a round carries: the ledger of
 * the quota lives outside of the round, and a round that does not carry
 * its own reading cannot be reconciled with the ledger afterwards.
 */
export async function probeQuota(options: QuotaProbeOptions): Promise<QuotaReading> {
  const reading = await readQuota(options);
  if (options.snapshot === undefined || options.snapshot.trim() === "") {
    return { ...reading, snapshot: null, snapshot_problem: false };
  }
  const written = writeSnapshot(options.snapshot, reading);
  return {
    ...reading,
    snapshot: written ? options.snapshot : null,
    snapshot_problem: !written,
  };
}

/**
 * Write the copy of the reading into the snapshot file of the round.
 *
 * The copy is the whole reading, without the secret (the reading holds
 * none) and without the answer of the provider in full (the reading
 * already shortens it). A snapshot that cannot be written is a fact that
 * the caller has to know: the round then carries no reading of its own.
 */
function writeSnapshot(
  file: string,
  reading: Omit<QuotaReading, "snapshot" | "snapshot_problem">,
): boolean {
  try {
    const directory = dirname(file);
    if (directory !== "" && !existsSync(directory)) mkdirSync(directory, { recursive: true });
    writeFileSync(
      file,
      `${JSON.stringify({ ...reading, snapshot: file, snapshot_problem: false }, null, 2)}\n`,
      "utf8",
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * The reading itself, without the copy that the round carries.
 *
 * The function talks to the provider once and it writes one line into the
 * ledger. It never throws for a refusal of the provider: a refusal is a
 * reading, and the reading says which kind of refusal it was.
 */
async function readQuota(
  options: QuotaProbeOptions,
): Promise<Omit<QuotaReading, "snapshot" | "snapshot_problem">> {
  const base: Omit<
    QuotaReading,
    | "state"
    | "failure_category"
    | "provider_message"
    | "ledger"
    | "ledger_problem"
    | "snapshot"
    | "snapshot_problem"
  > = {
    ok: false,
    provider: options.provider,
    model: options.model,
    remaining: null,
    note: NOTE,
  };
  if (!isSafeEndpoint(options.endpoint)) {
    return {
      ...base,
      state: "unknown",
      failure_category: "unknown",
      provider_message: "端点不是 https 地址",
      ledger: null,
      ledger_problem: false,
    };
  }
  const credential = (options.env ?? process.env)[options.credentialEnv];
  if (typeof credential !== "string" || credential.trim() === "") {
    return {
      ...base,
      state: "unknown",
      failure_category: "authentication",
      provider_message: `环境变量 ${options.credentialEnv} 没有值`,
      ledger: null,
      ledger_problem: false,
    };
  }
  const ledgerProblem = checkLedger(options.ledger);
  if (ledgerProblem !== null) {
    return {
      ...base,
      state: "unknown",
      failure_category: "unknown",
      provider_message: ledgerProblem,
      ledger: null,
      ledger_problem: true,
    };
  }
  const transport = options.fetchImpl ?? fetch;
  let state: QuotaState = "unknown";
  let category: string | null = null;
  let message: string | null = null;
  try {
    const response = await transport(options.endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${credential}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        model: options.model,
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 8,
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
    const text = await response.text();
    if (response.ok) {
      state = "available";
    } else {
      const failure = classifyModelFailure({ status: response.status, message: text.slice(0, 2000) });
      category = failure.category;
      message = shorten(text);
      state = failure.category === "quota_exhausted" ? "exhausted" : "degraded";
    }
  } catch (error) {
    const failure = classifyModelFailure(error);
    category = failure.category;
    message = shorten(error instanceof Error ? error.message : String(error));
    state = "degraded";
  }
  const written = appendReading(options.ledger, {
    at: new Date().toISOString(),
    provider: options.provider,
    model: options.model,
    state,
    failure_category: category,
  });
  return {
    ok: state === "available",
    state,
    provider: options.provider,
    model: options.model,
    remaining: null,
    failure_category: category,
    provider_message: message,
    ledger: written ? options.ledger : null,
    ledger_problem: !written,
    note: NOTE,
  };
}

/** Whether the endpoint is an address the probe may talk to. */
function isSafeEndpoint(endpoint: string): boolean {
  if (typeof endpoint !== "string" || endpoint.trim() === "") return false;
  if (!endpoint.startsWith("https://")) return false;
  return !/\s/.test(endpoint);
}

/**
 * The reading of the ledger, before the probe writes into it.
 *
 * A ledger that cannot be read is not a ledger: the probe refuses to
 * write a reading into a file it cannot read back, because a reading
 * that cannot be found again is not a record.
 */
function checkLedger(ledger: string): string | null {
  if (typeof ledger !== "string" || ledger.trim() === "") return "没有给出台账文件";
  if (!existsSync(ledger)) return null;
  try {
    const size = statSync(ledger).size;
    if (size > 4 * 1024 * 1024) return "台账文件过大，读不出来";
    readFileSync(ledger, "utf8");
    return null;
  } catch {
    return "台账文件读不出来";
  }
}

/** Append one reading into the ledger, and say whether it was written. */
function appendReading(ledger: string, entry: Record<string, unknown>): boolean {
  try {
    const directory = dirname(ledger);
    if (directory !== "" && !existsSync(directory)) mkdirSync(directory, { recursive: true });
    appendFileSync(ledger, `${JSON.stringify(entry)}\n`, "utf8");
    return true;
  } catch {
    return false;
  }
}

/** The message of the provider, without its whole body. */
function shorten(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > MAX_MESSAGE ? `${one.slice(0, MAX_MESSAGE)}…` : one;
}

/** The reading as text, for the owner. */
export function renderQuotaReading(reading: QuotaReading): string {
  const lines = [
    `上游额度读数：${reading.provider} / ${reading.model}`,
    `状态：${stateText(reading.state)}`,
    `剩余额度：未知（本读数不给数字）`,
  ];
  if (reading.failure_category !== null) lines.push(`故障分类：${reading.failure_category}`);
  if (reading.provider_message !== null) lines.push(`厂商原话：${reading.provider_message}`);
  if (reading.ledger_problem) lines.push("台账：读不出来或写不进去，这次读数没有落账");
  else if (reading.ledger !== null) lines.push(`台账：${reading.ledger}`);
  if (reading.snapshot_problem) lines.push("轮次副本：写不进去，这一轮没有自带读数");
  else if (reading.snapshot !== null) lines.push(`轮次副本：${reading.snapshot}`);
  lines.push(reading.note);
  return `${lines.join("\n")}\n`;
}

/** The state in the words of the owner. */
function stateText(state: QuotaState): string {
  if (state === "available") return "可用（厂商答了这一次请求）";
  if (state === "exhausted") return "额度触顶（厂商说额度不足）";
  if (state === "degraded") return "读不出（厂商这一次的回答不是额度问题，或网络/认证/限速问题）";
  return "未知（没有可信的额度读数）";
}
