/**
 * The reading of the upstream quota that is taken before a round starts.
 *
 * The lesson of this installation is written in the risk register: a
 * round that started into a plan that had no room left spent its whole
 * budget on the first dispatch and came back with **nothing at all** —
 * no reading, no report, no evidence of what happened. The reading was
 * not missing because the plan had no room: it was missing because
 * nobody asked the question.
 *
 * This module asks it, once, before the round starts, and it does two
 * things with the answer:
 *
 * - it writes the reading into the ledger of the quota and into the
 *   evidence of the round, so that the round **carries a reading** even
 *   when the plan is exhausted;
 * - it prints one line, so that the host sees it without opening a file.
 *
 * What it does **not** do: it does not read the value of a credential,
 * and it does not guess an address of a provider it does not know.
 *
 * The reading **can** stop a round, and it stops it in one case only:
 * the provider says that the plan has no room left. That is the case
 * the gate of the round refuses (`MAEFGATE-QUOTA-001`), because a round
 * that starts into a plan that has no room spends its whole budget on
 * the first dispatch. A reading that could not be taken is a missing
 * reading and not a refusal: the round goes on and carries the reason.
 */

import { join } from "node:path";
import { readRoundSpec, resolveRoundPaths } from "../../maef-runner/dist/index.js";
import { probeQuota, type QuotaReading } from "./quota-probe.js";
import { quotaRouteOf, quotaRouteOfCredentialEnv } from "./quota-endpoints.js";

/** What the pre-run reading found. */
export interface PreRunQuotaReading {
  /** Whether a reading was taken at all. */
  readonly taken: boolean;
  /** The reading, when there is one. */
  readonly reading: QuotaReading | null;
  /** Why no reading was taken, when there was none. */
  readonly reason: string | null;
  /** The file that received the copy of the reading. */
  readonly snapshot: string | null;
  /** The file that the reading was appended to. */
  readonly ledger: string | null;
}

/** The options of the pre-run reading. */
export interface PreRunQuotaOptions {
  readonly specFile: string;
  readonly env: NodeJS.ProcessEnv;
  /** The transport of the probe. It is a parameter so that the tests do not talk to a provider. */
  readonly fetchImpl?: typeof fetch;
}

/**
 * The ledger of the quota, when the host names none.
 *
 * The ledger lives outside of the round and is shared by the rounds of
 * the machine: it is the place where the readings of the plan pile up. A
 * machine that names none gets the ledger of its own data root, so that
 * a reading is never missing because nobody named a place to write it.
 */
function defaultLedgerOf(runtimeRoot: string): string {
  return join(runtimeRoot, "quota", "ledger.jsonl");
}

/**
 * Take the reading of the upstream quota before a round starts.
 *
 * The function never throws: a reading that could not be taken is a
 * missing reading, and a missing reading never stops a round.
 */
export async function probeQuotaBeforeRound(
  options: PreRunQuotaOptions,
): Promise<PreRunQuotaReading> {
  let providerId = "";
  let modelId = "";
  let credentialEnv = "";
  let runtimeRoot = "";
  let evidenceDir = "";
  try {
    const spec = readRoundSpec(options.specFile);
    const paths = resolveRoundPaths(spec);
    providerId = spec.provider.id;
    modelId = spec.provider.model;
    credentialEnv = spec.provider.credential_env;
    runtimeRoot = paths.runtimeRoot;
    evidenceDir = paths.evidenceDir;
  } catch {
    return { taken: false, reading: null, reason: "the spec of the round cannot be read", snapshot: null, ledger: null };
  }
  if (providerId === "" || modelId === "") {
    return { taken: false, reading: null, reason: "the spec of the round names no provider", snapshot: null, ledger: null };
  }
  // The route of the provider is found by the id of the provider, and
  // by the name of the variable that holds the credential: the variable
  // names the package, and the package names the route.
  const route = quotaRouteOf(providerId) ?? quotaRouteOfCredentialEnv(credentialEnv);
  const endpoint = options.env["MAEF_QUOTA_ENDPOINT"] ?? route?.endpoint ?? null;
  if (endpoint === null || endpoint === "") {
    return {
      taken: false,
      reading: null,
      reason: `the address of the provider ${providerId} is not known, and the probe never guesses one`,
      snapshot: null,
      ledger: null,
    };
  }
  // The credential of the provider. The **name** of the variable is what
  // the spec names; the value is read here and it goes nowhere but into
  // the request of the probe. A variable that holds no value is a
  // missing reading and not a reading about an exhausted plan: the
  // round carries no reading, and the round is not stopped.
  if (credentialEnv !== "") {
    const value = options.env[credentialEnv];
    if (typeof value !== "string" || value.trim() === "") {
      return {
        taken: false,
        reading: null,
        reason: `the variable ${credentialEnv} that holds the credential of the provider holds no value`,
        snapshot: null,
        ledger: null,
      };
    }
  }
  const ledger =
    options.env["MAEF_QUOTA_LEDGER"] ??
    (runtimeRoot === "" ? null : defaultLedgerOf(runtimeRoot));
  if (ledger === null) {
    return { taken: false, reading: null, reason: "the machine names no place to write the reading", snapshot: null, ledger: null };
  }
  // The copy that the round carries. The round that has no reading of its
  // own cannot be reconciled with the ledger afterwards.
  const snapshot = evidenceDir === "" ? null : join(evidenceDir, "quota-reading.json");
  try {
    const reading = await probeQuota({
      provider: providerId,
      model: modelId,
      endpoint,
      credentialEnv,
      ledger,
      env: options.env,
      ...(snapshot === null ? {} : { snapshot }),
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    });
    return {
      taken: true,
      reading,
      reason: null,
      snapshot: reading.snapshot,
      ledger: reading.ledger,
    };
  } catch (error) {
    return {
      taken: false,
      reading: null,
      reason: error instanceof Error ? error.message : String(error),
      snapshot: null,
      ledger,
    };
  }
}

/** The one line that the host sees. */
export function renderPreRunQuota(result: PreRunQuotaReading): string {
  if (!result.taken || result.reading === null) {
    return `上游额度读数未取得：${result.reason ?? "未知"}。读数缺失不挡这一轮，只有额度触顶才挡路。`;
  }
  const reading = result.reading;
  return `上游额度读数（额度触顶才挡开跑）：${reading.state}；分类 ${reading.failure_category ?? "无"}。`;
}
