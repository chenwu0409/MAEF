/**
 * The calls of the probe against the native runtime.
 *
 * The routes are the ones of the fixed client of OpenCode 2.3.0. Every
 * route below was read from the pinned package of this repository:
 *
 * - `POST /api/session` and `GET /api/session/{sessionID}`:
 *   `plugins/maef-desktop-panel/node_modules/@opencode/client/dist/chunks/contract-qdgaygb4.js`
 *   lines 249 and 273.
 * - `POST /api/session/{sessionID}/prompt` with the body
 *   `{ id, text, files, agents, skills, metadata, delivery, resume }`:
 *   the same file, line 330.
 * - `GET /api/session/{sessionID}/message/{messageID}`:
 *   the same file, line 479.
 * - `GET /api/session/{sessionID}/message` with the query
 *   `{ limit, order, cursor, type }`:
 *   the same file, line 1032. The handler of the runtime refuses a
 *   request that carries a cursor and an order at the same time, so
 *   `listMessages` keeps the two of them apart.
 *
 * Every endpoint has its own shape of the raw answer. The client does
 * not unwrap them all the same way: it checks the shape that the
 * endpoint carries and refuses an answer that does not match it.
 */

import { requestJson } from "./http.mjs";
import { ProbeError } from "./manifest.mjs";
import { ENDPOINTS, unwrapWire } from "./protocol.mjs";

function withEnvelope(endpointId, result) {
  if (!result.ok) return result;
  const unwrapped = unwrapWire(endpointId, result.data);
  if (!unwrapped.ok) {
    return {
      ...result,
      ok: false,
      shapeError: unwrapped,
    };
  }
  return { ...result, value: unwrapped.value, cursor: unwrapped.cursor };
}

/** Create the one synthetic session of the probe. */
export function createSession({ baseUrl, body, requestTimeoutMs, deadlineAt, clock, fetchImpl }) {
  return requestJson({
    baseUrl,
    method: ENDPOINTS["session.create"].method,
    path: ENDPOINTS["session.create"].path,
    body,
    requestTimeoutMs,
    deadlineAt,
    clock,
    fetchImpl,
  }).then((result) => withEnvelope("session.create", result));
}

/** Read the session back. */
export function getSession({ baseUrl, sessionID, requestTimeoutMs, deadlineAt, clock, fetchImpl }) {
  return requestJson({
    baseUrl,
    method: ENDPOINTS["session.get"].method,
    path: ENDPOINTS["session.get"].path.replace("{sessionID}", encodeURIComponent(sessionID)),
    requestTimeoutMs,
    deadlineAt,
    clock,
    fetchImpl,
  }).then((result) => withEnvelope("session.get", result));
}

/** Send one message under the key the host chose. */
export function sendPrompt({ baseUrl, sessionID, body, requestTimeoutMs, deadlineAt, clock, fetchImpl }) {
  return requestJson({
    baseUrl,
    method: ENDPOINTS["session.prompt"].method,
    path: ENDPOINTS["session.prompt"].path.replace("{sessionID}", encodeURIComponent(sessionID)),
    body,
    requestTimeoutMs,
    deadlineAt,
    clock,
    fetchImpl,
  }).then((result) => withEnvelope("session.prompt", result));
}

/** Read one message by its key. */
export function getMessage({ baseUrl, sessionID, messageID, requestTimeoutMs, deadlineAt, clock, fetchImpl }) {
  return requestJson({
    baseUrl,
    method: ENDPOINTS["message.get"].method,
    path: ENDPOINTS["message.get"].path
      .replace("{sessionID}", encodeURIComponent(sessionID))
      .replace("{messageID}", encodeURIComponent(messageID)),
    requestTimeoutMs,
    deadlineAt,
    clock,
    fetchImpl,
  }).then((result) => withEnvelope("message.get", result));
}

/**
 * Read the messages of a session, one page at a time.
 *
 * This is the one place where the shape of a page of messages is
 * built, so it is also the one place where the rule of the native
 * runtime of OpenCode 2.3.0 is kept:
 *
 * - the first page carries the direction of the messages and no
 *   cursor;
 * - every page that follows a cursor carries the cursor of the runtime
 *   and no direction, because the cursor carries the direction itself;
 * - the two of them are never sent together: the runtime answers such a
 *   request with `400`.
 *
 * A request that breaks the rule is refused here, before it is sent.
 * The parameter is not quietly removed: a caller that wants a page
 * without a direction has to say so.
 */
export function listMessages({ baseUrl, sessionID, limit, order, cursor, requestTimeoutMs, deadlineAt, clock, fetchImpl }) {
  const hasCursor = cursor !== undefined && cursor !== null;
  const hasOrder = order !== undefined && order !== null;
  if (hasCursor && hasOrder) {
    throw new ProbeError(
      "bad_pagination",
      "a page that follows a cursor must not carry an order: the native runtime refuses the two of them together and the cursor carries the direction itself",
    );
  }
  if (!hasCursor && !hasOrder) {
    throw new ProbeError(
      "bad_pagination",
      "the first page of the messages must carry the order of the direction that is asked for",
    );
  }
  return requestJson({
    baseUrl,
    method: ENDPOINTS["message.list"].method,
    path: ENDPOINTS["message.list"].path.replace("{sessionID}", encodeURIComponent(sessionID)),
    query: { limit, order, cursor },
    requestTimeoutMs,
    deadlineAt,
    clock,
    fetchImpl,
  }).then((result) => withEnvelope("message.list", result));
}
