/**
 * The HTTP client of the probe.
 *
 * The probe talks to one address: the isolated instance that the
 * caller started. The client refuses any other address, any redirect,
 * any user information in the address and any part of the address
 * that the approval does not carry. A run can therefore not reach the
 * daily service of the user or any other host by accident.
 *
 * Every call is bounded by the absolute deadline of the run. A call
 * that runs into the deadline is not a failure that may be repeated:
 * the caller has to treat the outcome as unknown and stop.
 *
 * The clock is checked after every wait, not only before the request.
 * A runtime that ignores the abort signal may answer late, and a body
 * that is read late is as late as an answer that arrives late: both
 * are turned into an unknown outcome instead of a success.
 */

import { basicAuthHeader, readServerAuth } from "./auth.mjs";
import { ProbeError } from "./manifest.mjs";

/** The result of one call. */
export function ok(status, data) {
  return { ok: true, status, data, timedOut: false, expired: false, redirected: false };
}

export function failed(status, data, extra = {}) {
  return { ok: false, status, data, timedOut: false, expired: false, redirected: false, ...extra };
}

export function timedOut({ expired = false } = {}) {
  return { ok: false, status: 0, data: null, timedOut: true, expired, redirected: false };
}

export function errored(error, { expired = false } = {}) {
  return { ok: false, status: 0, data: null, timedOut: false, expired, redirected: false, error };
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** Refuse any address that is not the loopback interface. */
export function assertLoopback(baseUrl) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new ProbeError("not_loopback", `the base url ${String(baseUrl)} is not a url`);
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "[::1]" && host !== "::1") {
    throw new ProbeError(
      "not_loopback",
      `the probe only talks to the loopback interface, not to ${parsed.hostname}`,
    );
  }
  return parsed;
}

/**
 * Check the address of the run against the address of the approval.
 *
 * The address has to be the approved origin exactly: the same scheme,
 * the same host and the same port. It may not carry a user name, a
 * password, a path, a query or a fragment, and it has to be on the
 * loopback interface.
 */
export function assertApprovedTarget(baseUrl, approvedBaseUrl) {
  let parsed;
  let approved;
  try {
    parsed = new URL(baseUrl);
    approved = new URL(approvedBaseUrl);
  } catch {
    throw new ProbeError("bad_target", "the address of the run is not a url");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ProbeError(
      "bad_target",
      `the probe only speaks http and https, not ${parsed.protocol.replace(":", "")}`,
    );
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new ProbeError(
      "bad_target",
      "the address of the run carries user information; the probe refuses it and never writes it",
    );
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new ProbeError("bad_target", "the address of the run carries a path; the probe only talks to the root of the origin");
  }
  if (parsed.search !== "") {
    throw new ProbeError("bad_target", "the address of the run carries a query; the probe only talks to the root of the origin");
  }
  if (parsed.hash !== "") {
    throw new ProbeError("bad_target", "the address of the run carries a fragment; the probe only talks to the root of the origin");
  }
  if (parsed.origin !== approved.origin) {
    throw new ProbeError(
      "bad_target",
      `the address of the run ${parsed.origin} is not the approved origin ${approved.origin}`,
    );
  }
  assertLoopback(baseUrl);
  return parsed;
}

/**
 * One request with a deadline.
 *
 * The body is JSON. The answer is parsed as JSON when the runtime sends
 * JSON; a body that is not JSON is kept as a string, so that the
 * evidence shows what the runtime really answered.
 *
 * A redirect is never followed: the answer of a redirect is a failure
 * that is reported, and the request that the redirect points at is
 * never sent.
 *
 * The server of OpenCode 2.3.0 asks for HTTP basic authentication.
 * The credentials are read from the environment of the process, never
 * from the manifest: `auth` may be an object with a name and a
 * password, `null` to send no header at all, and it is read from the
 * environment when it is not given. The header is only used for the
 * request and is never recorded.
 */
export async function requestJson({
  baseUrl,
  method = "GET",
  path,
  query,
  body,
  requestTimeoutMs = 10_000,
  deadlineAt,
  clock = () => Date.now(),
  fetchImpl,
  auth,
}) {
  const remaining = deadlineAt === undefined ? requestTimeoutMs : deadlineAt - clock();
  if (remaining <= 0) {
    return timedOut({ expired: true });
  }
  const url = new URL(path, baseUrl);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue;
    url.searchParams.set(key, String(value));
  }
  const timeout = Math.max(1, Math.min(requestTimeoutMs, remaining));
  const controller = new AbortController();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, timeout);
  const doFetch = fetchImpl ?? globalThis.fetch;
  const pastDeadline = () => deadlineAt !== undefined && clock() >= deadlineAt;
  const authorization = basicAuthHeader(auth === undefined ? readServerAuth() : auth);
  try {
    const response = await doFetch(url.toString(), {
      method,
      redirect: "manual",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: {
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(authorization === null ? {} : { authorization }),
      },
      signal: controller.signal,
    });
    // The answer may arrive after the deadline, and a runtime that
    // ignores the abort signal may even answer with a success. The
    // clock is checked again here, so that a late answer is never
    // taken for a valid observation.
    if (expired || pastDeadline()) return timedOut({ expired: pastDeadline() });
    const text = await response.text();
    // The body may be read long after the answer arrived. The clock is
    // checked once more, because a late body is as late as a late
    // answer.
    if (expired || pastDeadline()) return timedOut({ expired: pastDeadline() });
    let data = text;
    try {
      data = text === "" ? null : JSON.parse(text);
    } catch {
      // The runtime answered something that is not JSON: keep the text.
    }
    if (REDIRECT_STATUSES.has(response.status)) {
      return failed(response.status, data, { redirected: true });
    }
    if (response.status >= 200 && response.status < 300) return ok(response.status, data);
    return failed(response.status, data);
  } catch (error) {
    if (expired) {
      const ranOut = deadlineAt !== undefined && clock() >= deadlineAt;
      return timedOut({ expired: ranOut });
    }
    return errored(error, { expired: deadlineAt !== undefined && clock() >= deadlineAt });
  } finally {
    clearTimeout(timer);
  }
}
