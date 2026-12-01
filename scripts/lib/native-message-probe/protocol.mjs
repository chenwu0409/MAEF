/**
 * The fixed protocol facts of the native message probe.
 *
 * Everything in this module is a fact that was read from a pinned
 * source. Nothing here is a guess and nothing here is a promise about
 * the behaviour of a running native instance.
 *
 * The sources are:
 *
 * - the pinned client of OpenCode 2.3.0 in this repository:
 *   `plugins/maef-desktop-panel/node_modules/@opencode/client/dist/chunks/contract-qdgaygb4.js`
 *   (session.create line 249, session.get line 273, session.prompt line 330,
 *   message.get line 479, message.list line 1032, session.list line 229)
 *   and `plugins/maef-desktop-panel/node_modules/@opencode/client/dist/promise/generated/types.d.ts`
 *   (`ModelRef` line 589, `SessionInfo` line 3221, `PermissionRuleset` line 1457).
 * - the official source of the permission implementation, read only, at the
 *   commit `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7`:
 *   `packages/core/src/permission.ts` and `packages/core/src/util/wildcard.ts`.
 * - the synthetic native wire evidence of this project:
 *   `.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json`.
 *
 * The native evidence proves the wire of the endpoints it actually
 * called: `POST /api/session` answers `{ data: { ... } }`, `GET
 * /api/session` answers `{ data: [ ... ], cursor: { ... } }` and a
 * missing session answers an unwrapped `{ _tag: "SessionNotFoundError" }`.
 * It does not prove the other endpoints; those are read from the fixed
 * protocol source instead, and the probe checks the shape of every
 * answer at runtime instead of trusting it.
 */

/**
 * The complete default deny policy of the probe.
 *
 * The source of the rule is the official permission implementation:
 * `packages/core/src/permission.ts` line 20 declares
 * `missingAgentPermissions: Permission.Ruleset = [{ action: "*", resource: "*", effect: "deny" }]`,
 * line 94 evaluates the rules with `Wildcard.match` and keeps the last
 * rule that matches, line 106 merges rule sets, lines 169-173 build the
 * configured rule set as `merge(agent?.permissions ?? missingAgentPermissions, session.permissions ?? [])`
 * and line 184-187 denies first. The wildcard maps `*` to `.*`.
 *
 * The session rules come last, so a session rule wins over the agent
 * rules. A rule with the action `*` and the resource `*` therefore
 * denies every action on every resource.
 *
 * This is the only policy the probe installs. A shorter list, a list
 * with another effect or a list with another action does not express a
 * complete default deny and is refused.
 */
export const PERMISSION_POLICY = Object.freeze([
  Object.freeze({ action: "*", resource: "*", effect: "deny" }),
]);

/** Where the policy above comes from, so that a reader can check it. */
export const PERMISSION_POLICY_SOURCE = Object.freeze({
  repository: "https://github.com/anomalyco/opencode",
  commit: "a6b15d33daf6ab7d35569f6d711fdb630b9f04e7",
  files: ["packages/core/src/permission.ts", "packages/core/src/util/wildcard.ts"],
  lines: {
    missingAgentPermissions: 20,
    evaluate: 94,
    merge: 106,
    configured: "169-173",
    denied: 176,
    evaluateInput: "184-187",
  },
  statement:
    "the session rules are evaluated last, so a session rule with the action * and the resource * denies every action on every resource",
});

/** The finish reasons of the fixed protocol. */
export const FINISH_REASONS = Object.freeze([
  "stop",
  "length",
  "tool-calls",
  "content-filter",
  "error",
  "unknown",
]);

/** The finish reason that means: the turn ended normally. */
export const TERMINAL_FINISH = "stop";

/** The finish reasons that end a turn without a successful answer. */
export const NON_SUCCESS_FINISH = Object.freeze(["length", "content-filter", "error", "unknown"]);

/**
 * The fixed contract of the pages of the messages.
 *
 * The route of the list of the messages of a session of OpenCode 2.3.0
 * is `GET /api/session/{sessionID}/message` with the query
 * `{ limit, order, cursor, type }`. The handler of the runtime refuses
 * a request that carries a cursor and an order at the same time: it
 * answers `400` with the message "Cursor cannot be combined with
 * order".
 *
 * The rule that follows from it:
 *
 * - the first page carries the direction of the messages (`order=asc`)
 *   and no cursor;
 * - every page that follows a cursor carries the cursor of the runtime
 *   and no direction, because the cursor itself carries the direction
 *   and the place of the page;
 * - the cursor is an opaque token of the runtime. It is passed on
 *   unchanged, it is never decoded, rewritten or guessed, and it is
 *   never replaced by the first page of the list.
 *
 * The probe keeps the two of them apart in the one place where a page
 * is built, and the stand-in of the tests refuses the illegal
 * combination in the same way as the runtime.
 */
export const MESSAGE_PAGE_CONTRACT = Object.freeze({
  route: "/api/session/{sessionID}/message",
  query: Object.freeze(["limit", "order", "cursor", "type"]),
  first_page: Object.freeze({ order: "asc", cursor: null }),
  continuation_page: Object.freeze({ order: null, cursor: "the opaque token of the runtime, unchanged" }),
  mutual_exclusion: "a cursor and an order are never sent together; the runtime answers such a request with 400",
  refusal: "Cursor cannot be combined with order",
  provenance:
    "contract-qdgaygb4.js:1032 (query {limit,order,cursor,type}), the handler of the runtime of 2.3.0 refuses a request that carries a cursor and an order, native evidence GET /api/session -> {data:[...],cursor:{...}}",
});

/**
 * The endpoints of the probe and the shape of their raw answer.
 *
 * `envelope` says how the raw body of the HTTP answer is built:
 *
 * - `data_object`: the body is `{ "data": { ... } }`.
 * - `data_list`: the body is `{ "data": [ ... ], "cursor": { ... } }`.
 *
 * The probe never unwraps every answer the same way: each endpoint
 * carries its own shape and the probe refuses an answer whose shape
 * does not match. An error body is never wrapped and is never
 * unwrapped.
 */
export const ENDPOINTS = Object.freeze({
  "session.create": Object.freeze({
    method: "POST",
    path: "/api/session",
    envelope: "data_object",
    provenance: "contract-qdgaygb4.js:249 (request body), native evidence POST /api/session -> {data:{...}}",
  }),
  "session.get": Object.freeze({
    method: "GET",
    path: "/api/session/{sessionID}",
    envelope: "data_object",
    provenance: "contract-qdgaygb4.js:273 (answer.data), native evidence GET /api/session/{id} 404 -> unwrapped error body",
  }),
  "session.prompt": Object.freeze({
    method: "POST",
    path: "/api/session/{sessionID}/prompt",
    envelope: "data_object",
    provenance: "contract-qdgaygb4.js:330 (request body {id,text,files,agents,skills,metadata,delivery,resume}), answer.data",
  }),
  "message.get": Object.freeze({
    method: "GET",
    path: "/api/session/{sessionID}/message/{messageID}",
    envelope: "data_object",
    provenance: "contract-qdgaygb4.js:479 (answer.data)",
  }),
  "message.list": Object.freeze({
    method: "GET",
    path: "/api/session/{sessionID}/message",
    envelope: "data_list",
    provenance:
      "contract-qdgaygb4.js:1032 (query {limit,order,cursor,type}), the runtime refuses a request that carries a cursor and an order, native evidence GET /api/session -> {data:[...],cursor:{...}}",
  }),
});

/**
 * The body of the creation of a session.
 *
 * The model of the fixed protocol is a `ModelRef`, that is `{ id,
 * providerID }` and not `{ modelID }` (types.d.ts line 589). The
 * directory of the session is the canonical absolute directory of the
 * synthetic workspace, not a relative path.
 */
export function buildSessionCreateBody({
  sessionId,
  title,
  directory,
  providerId,
  modelId,
  permissions = PERMISSION_POLICY,
}) {
  return {
    id: sessionId,
    title,
    location: { directory },
    model: { providerID: providerId, id: modelId },
    permissions: permissions.map((rule) => ({ ...rule })),
  };
}

/** The body of one prompt of the probe. */
export function buildPromptBody({ id, text, metadata }) {
  return {
    id,
    text,
    ...(metadata === undefined ? {} : { metadata }),
  };
}

/**
 * Unwrap the raw answer of one endpoint.
 *
 * The result says whether the answer had the shape that the fixed
 * protocol prescribes for this endpoint. An answer that does not match
 * is refused instead of being coerced: the probe does not guess.
 */
export function unwrapWire(endpointId, body) {
  const endpoint = ENDPOINTS[endpointId];
  if (!endpoint) {
    return { ok: false, reason: "unknown_endpoint", detail: `the endpoint ${endpointId} is not known` };
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      reason: "shape_mismatch",
      detail: `the answer of ${endpointId} is not a JSON object`,
    };
  }
  if (!Object.prototype.hasOwnProperty.call(body, "data")) {
    return {
      ok: false,
      reason: "shape_mismatch",
      detail: `the answer of ${endpointId} has no data field; the fixed protocol wraps the answer in data`,
    };
  }
  if (endpoint.envelope === "data_object") {
    const data = body["data"];
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      return {
        ok: false,
        reason: "shape_mismatch",
        detail: `the answer of ${endpointId} carries a data field that is not an object`,
      };
    }
    return { ok: true, value: data, cursor: null };
  }
  const data = body["data"];
  if (!Array.isArray(data)) {
    return {
      ok: false,
      reason: "shape_mismatch",
      detail: `the answer of ${endpointId} carries a data field that is not a list`,
    };
  }
  const cursor = body["cursor"] ?? null;
  if (cursor !== null && (typeof cursor !== "object" || Array.isArray(cursor))) {
    return {
      ok: false,
      reason: "shape_mismatch",
      detail: `the answer of ${endpointId} carries a cursor that is not an object`,
    };
  }
  return { ok: true, value: data, cursor };
}

/**
 * Whether the state of a session says that it is working.
 *
 * The rule is fixed: a session without a `time.busy` is not busy, a
 * session with a `time.busy` and without a `time.idle` is busy, and a
 * session with both is busy while `idle` is older than `busy`. A
 * session whose time is missing has an unknown state.
 */
export function busyState(sessionInfo) {
  const time = sessionInfo?.time;
  if (!time || typeof time !== "object") return null;
  const busy = typeof time.busy === "number" ? time.busy : null;
  const idle = typeof time.idle === "number" ? time.idle : null;
  if (busy === null) return false;
  if (idle === null) return true;
  return idle < busy;
}

/**
 * The version of the boundary of a session.
 *
 * The version is the moment the session was updated. A session without
 * that moment has no version, and two missing versions are not a proof
 * that nothing changed.
 */
export function boundaryVersion(sessionInfo) {
  const updated = sessionInfo?.time?.updated;
  return typeof updated === "number" ? String(updated) : null;
}

/** Whether the model of a session is exactly the one that was asked for. */
export function modelMatches(sessionInfo, { providerId, modelId }) {
  const model = sessionInfo?.model;
  if (!model || typeof model !== "object") return false;
  return model.id === modelId && model.providerID === providerId;
}

/** Whether the stored permissions are exactly the complete default deny policy. */
export function permissionsMatch(stored) {
  if (!Array.isArray(stored)) return false;
  if (stored.length !== PERMISSION_POLICY.length) return false;
  return stored.every((rule, index) => {
    const expected = PERMISSION_POLICY[index];
    if (!rule || typeof rule !== "object") return false;
    return rule.action === expected.action && rule.resource === expected.resource && rule.effect === expected.effect;
  });
}
