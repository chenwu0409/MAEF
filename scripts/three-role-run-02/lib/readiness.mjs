/**
 * The readiness gate of the isolated instance.
 *
 * The gate asks the instance for its catalogue of models and waits for the
 * one model that the run approved. It has to answer three things at once:
 *
 * - the request carries the Basic credential of the instance, otherwise the
 *   runtime answers with an error that says nothing about the models;
 * - the query is the deep object query of the fixed client of 2.3.0,
 *   `location[directory]=…`, and the directory is URI encoded;
 * - the answer contains the approved provider **and** the approved model,
 *   that model is active and that model is **enabled**.
 *
 * The gate has one absolute deadline that covers the response head and the
 * response body: a request that hangs in the head, a request that hangs in
 * the body and an answer that arrives after the deadline are all failures.
 * A redirect is never followed: the gate asks the instance that it was
 * told to ask and nowhere else.
 */

import { SAFETY_CODES } from "./contract.mjs";

/**
 * The failure of the readiness gate.
 *
 * The message of this error is always written by this module: it never
 * repeats the body of an answer of the runtime and never repeats the
 * message of an exception. The details carry the fixed code of the problem.
 */
export class ReadinessError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "ReadinessError";
    this.details = { code: SAFETY_CODES.readiness_failed, ...details, safe: true };
  }
}

/**
 * The URL of the catalogue of models for one directory.
 *
 * The fixed client of 2.3.0 sends the location as a deep object. A plain
 * query parameter is answered with `400`, which says nothing about the
 * models, so the encoding is part of the contract and not a detail.
 */
export function modelCatalogueUrl(baseUrl, directory) {
  return `${baseUrl}/api/model?location[directory]=${encodeURIComponent(directory)}`;
}

/**
 * The Basic credential of the instance.
 *
 * The user of the runtime is always `opencode`; only the password changes.
 */
export function basicAuthHeader(password) {
  return `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
}

/**
 * True when the status is a redirect.
 *
 * A redirect is refused: the gate does not follow it, because the answer of
 * another address is not the answer of the instance of the contract.
 */
export function isRedirectStatus(status) {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/**
 * True when the catalogue holds the approved model, that model is active
 * and that model is enabled.
 *
 * A catalogue that does not hold the model, that holds it without an
 * active status, that holds it as disabled, or that does not say at all
 * whether it is enabled, is not ready. The field of the enablement is not
 * optional: a missing field is not an enabled model.
 */
export function catalogueHasTarget(catalogue, { providerId, modelId }) {
  if (!Array.isArray(catalogue)) return false;
  return catalogue.some((entry) => {
    if (entry === null || typeof entry !== "object") return false;
    const record = entry;
    if (record.providerID !== providerId) return false;
    if (record.id !== modelId) return false;
    if (record.status !== "active") return false;
    return record.enabled === true;
  });
}

function defaultSleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Wait until the instance offers the approved model.
 *
 * The gate fails when the deadline passes. Every attempt is recorded with
 * the HTTP status only, never with the body of the answer: the body of the
 * runtime is untrusted data and may carry a secret.
 *
 * The deadline is absolute and it covers the whole exchange of one attempt:
 * the request is aborted when it passes, so a head or a body that hangs
 * cannot keep the gate waiting. An answer that arrives after the deadline
 * is a late answer and fails, even when the answer itself is correct.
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
}) {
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
    if (typeof timer.unref === "function") timer.unref();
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
        let payload = null;
        try {
          payload = await response.json();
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
          onAttempt({ attempt: attempts, status: 200, ready: true });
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
