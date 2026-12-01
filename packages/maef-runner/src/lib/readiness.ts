/**
 * The readiness gate of the isolated instance.
 *
 * 提升自 `scripts/three-role-run-02/lib/readiness.mjs`，原件留档未改。
 *
 * The gate asks the instance for its catalogue of models and waits for the
 * one model that the run approved. It has to answer three things at once:
 *
 * - the request carries the Basic credential of the instance;
 * - the query is the deep object query of the fixed client of 2.3.0,
 *   `location[directory]=…`, and the directory is URI encoded;
 * - the answer contains the approved provider **and** the approved model,
 *   that model is active and that model is **enabled**.
 *
 * The gate has one absolute deadline that covers the response head and the
 * response body. A redirect is never followed.
 */

import { SAFETY_CODES } from "./contract.js";

/**
 * The failure of the readiness gate.
 *
 * The message of this error is always written by this module: it never
 * repeats the body of an answer of the runtime and never repeats the
 * message of an exception. The details carry the fixed code of the problem.
 */
export class ReadinessError extends Error {
  readonly details: Record<string, unknown>;

  constructor(message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ReadinessError";
    this.details = { code: SAFETY_CODES.readiness_failed, ...details, safe: true };
  }
}

/**
 * The URL of the catalogue of models for one directory.
 */
export function modelCatalogueUrl(baseUrl: string, directory: string): string {
  return `${baseUrl}/api/model?location[directory]=${encodeURIComponent(directory)}`;
}

/**
 * The Basic credential of the instance.
 *
 * The user of the runtime is always `opencode`; only the password changes.
 */
export function basicAuthHeader(password: string): string {
  return `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
}

/** True when the status is a redirect. */
export function isRedirectStatus(status: unknown): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/**
 * True when the catalogue holds the approved model, that model is active
 * and that model is enabled.
 */
export function catalogueHasTarget(
  catalogue: unknown,
  { providerId, modelId }: { providerId: string; modelId: string },
): boolean {
  if (!Array.isArray(catalogue)) return false;
  return catalogue.some((entry) => {
    if (entry === null || typeof entry !== "object") return false;
    const record = entry as Record<string, unknown>;
    if (record["providerID"] !== providerId) return false;
    if (record["id"] !== modelId) return false;
    if (record["status"] !== "active") return false;
    return record["enabled"] === true;
  });
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Wait until the instance offers the approved model.
 *
 * Every attempt is recorded with the HTTP status only, never with the body
 * of the answer: the body of the runtime is untrusted data and may carry a
 * secret.
 */
export async function waitForModelReadiness({
  baseUrl,
  password,
  directory,
  providerId,
  modelId,
  timeoutMs,
  pollMs = 2000,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleep = defaultSleep,
  onAttempt = () => {},
}: {
  baseUrl: string;
  password: string;
  directory: string;
  providerId: string;
  modelId: string;
  timeoutMs: number;
  pollMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onAttempt?: (attempt: { attempt: number; status: string; ready: boolean }) => void;
}): Promise<{ ok: true; attempts: number; url: string; startedAt: number }> {
  if (typeof fetchImpl !== "function") {
    throw new ReadinessError("the readiness gate has no way to reach the instance");
  }
  const url = modelCatalogueUrl(baseUrl, directory);
  const headers = { accept: "application/json", authorization: basicAuthHeader(password) };
  const startedAt = now();
  const deadline = startedAt + timeoutMs;
  let attempts = 0;
  let lastStatus = "none";
  for (;;) {
    attempts += 1;
    const remaining = deadline - now();
    if (remaining <= 0) {
      onAttempt({ attempt: attempts, status: lastStatus, ready: false });
      throw new ReadinessError(
        "the isolated instance did not offer the approved model before the deadline",
        { attempts, lastStatus, timeoutMs },
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    if (typeof (timer as { unref?: () => void }).unref === "function") {
      (timer as { unref: () => void }).unref();
    }
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: controller.signal,
      });
      lastStatus = String(response?.status ?? "none");
      if (isRedirectStatus(response?.status)) {
        clearTimeout(timer);
        onAttempt({ attempt: attempts, status: lastStatus, ready: false });
        throw new ReadinessError(
          "the isolated instance answered with a redirect; the request was not repeated to another address",
          { attempts, lastStatus, timeoutMs },
        );
      }
      if (response?.status === 200) {
        let payload: { data?: unknown } | null = null;
        try {
          payload = (await response.json()) as { data?: unknown };
        } catch {
          payload = null;
        }
        if (now() > deadline) {
          clearTimeout(timer);
          onAttempt({ attempt: attempts, status: lastStatus, ready: false });
          throw new ReadinessError(
            "the answer of the isolated instance arrived after the deadline of the readiness gate",
            { attempts, lastStatus, timeoutMs },
          );
        }
        const catalogue = payload?.data;
        if (catalogueHasTarget(catalogue, { providerId, modelId })) {
          clearTimeout(timer);
          onAttempt({ attempt: attempts, status: "200", ready: true });
          return { ok: true, attempts, url, startedAt };
        }
      }
    } catch (error) {
      if (error instanceof ReadinessError) throw error;
      lastStatus = "unreachable";
      onAttempt({ attempt: attempts, status: "unreachable", ready: false });
    } finally {
      clearTimeout(timer);
    }
    const rest = deadline - now();
    if (rest <= 0) {
      onAttempt({ attempt: attempts, status: lastStatus, ready: false });
      throw new ReadinessError(
        "the isolated instance did not offer the approved model before the deadline",
        { attempts, lastStatus, timeoutMs },
      );
    }
    await sleep(Math.min(pollMs, rest));
  }
}
