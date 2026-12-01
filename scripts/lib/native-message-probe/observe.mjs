/**
 * The observation of the runtime.
 *
 * Two things are observed: the messages of a session and the state of
 * the session around them. Both have a rule that is fixed here, so
 * that the probe cannot read them in a convenient way.
 *
 * The messages are read page by page until the runtime says that the
 * list is complete. A page that fails, a message that appears twice, a
 * cursor that points at itself and an input that is missing are all
 * recorded; none of them is turned into a success.
 *
 * The outputs of one message are checked against the fixed shape of the
 * protocol of OpenCode 2.3.0: the order of the outputs, the error
 * field, the basis of the completion and the attribution to the
 * session. The shape of an assistant message of 2.3.0 carries no
 * session id of its own, so the attribution is only checked when the
 * runtime does carry one, and a field that the protocol does not carry
 * is never invented.
 *
 * The state of the session is read twice: once before the pages and
 * once after them, so that the tail of the messages lies between two
 * observations. Two missing versions are not a proof that nothing
 * changed, so the boundary is unknown in that case.
 */

import { listMessages, getSession } from "./client.mjs";
import { boundaryVersion, busyState } from "./protocol.mjs";

/** How many pages the probe reads before it calls the list truncated. */
export const MAX_PAGES = 64;

/** The size of one page. It is small on purpose, so that more than one page really happens. */
export const PAGE_LIMIT = 2;

/** How long the probe waits between two observations of the state. */
export const POLL_INTERVAL_MS = 200;

/**
 * The codes of the problems that an output may have.
 *
 * The codes are stable: they are the reason that the evidence gives
 * for a turn that was not legal.
 */
export const OUTPUT_PROBLEM_CODES = Object.freeze([
  "output_error",
  "missing_completion",
  "invalid_time",
  "out_of_order",
  "session_conflict",
  "early_next_input",
  "foreign_input",
]);

/** The length of the text of an error that the evidence keeps. */
const ERROR_TEXT_LIMIT = 240;

/**
 * The summary of the content of one output.
 *
 * Only the structure is kept: the kinds of the parts and the names of
 * the tools. The text of the answer and the arguments of a tool are
 * not written, because the evidence is a record of a check and not a
 * copy of the conversation.
 */
function summarizeContent(content) {
  if (!Array.isArray(content)) return { count: 0, kinds: [], tools: [] };
  const kinds = [];
  const tools = [];
  for (const part of content) {
    kinds.push(typeof part?.type === "string" ? part.type : "unknown");
    if (typeof part?.name === "string") tools.push(part.name);
  }
  return { count: content.length, kinds, tools };
}

/** The name of an error of the runtime. */
function errorName(error) {
  if (typeof error === "string") return "error";
  if (typeof error?.name === "string") return error.name;
  if (typeof error?.type === "string") return error.type;
  return "error";
}

/** The text of an error of the runtime, bounded. */
function errorText(error) {
  const text = typeof error === "string" ? error : (error?.message ?? error?.data?.message ?? "");
  if (typeof text !== "string") return "";
  return text.length > ERROR_TEXT_LIMIT ? `${text.slice(0, ERROR_TEXT_LIMIT)}...` : text;
}

/**
 * The bounded observation of one output.
 *
 * The observation carries the facts that the check needs and that a
 * human may want to see again: the key, the type, the finish, the
 * error, the moments of the creation and of the completion, the
 * attribution and the structure of the content. It carries no text of
 * the answer and no reasoning of the model.
 */
function observeOutput({ message, page, cursor, index, sessionID }) {
  const time = message?.time ?? {};
  const created = typeof time.created === "number" ? time.created : null;
  const completed = typeof time.completed === "number" ? time.completed : null;
  const hasError = message?.error !== undefined && message?.error !== null;
  const hasSession =
    Object.prototype.hasOwnProperty.call(message ?? {}, "sessionID") &&
    message.sessionID !== undefined &&
    message.sessionID !== null;
  return {
    index,
    id: message?.id ?? null,
    type: message?.type ?? null,
    finish: typeof message?.finish === "string" ? message.finish : null,
    error: hasError ? { present: true, name: errorName(message.error), message: errorText(message.error) } : { present: false },
    created,
    completed,
    // The attribution is only known when the runtime carries a session
    // id. The fixed shape of 2.3.0 does not carry one, and a field
    // that is not there is never invented.
    session_checked: hasSession ? message.sessionID === sessionID : null,
    content: summarizeContent(message?.content),
    page: page ?? null,
    cursor: cursor ?? null,
  };
}

/**
 * Check the outputs of one message against the fixed protocol.
 *
 * The rules are:
 *
 * - an output that carries an error is a failure; a finish reason
 *   never covers an error;
 * - an output whose session id differs from the session of the probe
 *   is a failure; an output without a session id is not a conflict,
 *   and the observation says that the attribution was not checked;
 * - an output needs a moment of creation, and a moment of completion
 *   that is not before the creation;
 * - the outputs are ordered by a creation that does not go backwards;
 * - the last output needs a basis of its completion: a finish reason
 *   or a moment of completion.
 */
export function evaluateOutputs({ outputs = [], sessionID }) {
  const problems = [];
  const observations = [];
  let previousCreated = null;
  outputs.forEach((entry, index) => {
    const message = entry?.message ?? {};
    const observation = observeOutput({ message, page: entry?.page, cursor: entry?.cursor, index, sessionID });
    observations.push(observation);
    const where = `the output ${String(observation.id ?? index)}`;
    if (observation.error.present) {
      problems.push({
        code: "output_error",
        message_id: observation.id,
        detail: `${where} carries the error ${observation.error.name}: ${observation.error.message}`,
      });
    } else if (observation.session_checked === false) {
      problems.push({
        code: "session_conflict",
        message_id: observation.id,
        detail: `${where} belongs to another session than the session of the probe`,
      });
    } else if (observation.created === null) {
      problems.push({
        code: "invalid_time",
        message_id: observation.id,
        detail: `${where} carries no moment of creation`,
      });
    } else if (observation.completed !== null && observation.completed < observation.created) {
      problems.push({
        code: "invalid_time",
        message_id: observation.id,
        detail: `${where} was completed before it was created`,
      });
    } else if (previousCreated !== null && observation.created < previousCreated) {
      problems.push({
        code: "out_of_order",
        message_id: observation.id,
        detail: `${where} was created before the output before it`,
      });
    }
    if (observation.created !== null) previousCreated = observation.created;
  });
  const last = observations.length > 0 ? observations[observations.length - 1] : null;
  if (last !== null && !last.error.present && last.finish === null && last.completed === null) {
    problems.push({
      code: "missing_completion",
      message_id: last.id,
      detail: `the last output ${String(last.id ?? "")} carries neither a finish reason nor a moment of completion`,
    });
  }
  return { ok: problems.length === 0, problems, observations };
}

/**
 * Read the messages of a session page by page.
 *
 * The result never says that the outputs are complete unless every
 * page was read, the input was found, no message appeared twice, the
 * cursor did not loop, no foreign input was in the session and every
 * output is legal.
 */
export async function collectOutputs({
  baseUrl,
  sessionID,
  inputID,
  priorKeys = [],
  laterKeys = [],
  limit = PAGE_LIMIT,
  requestTimeoutMs,
  deadlineAt,
  clock,
  fetchImpl,
}) {
  const pages = [];
  const seen = new Set();
  const seenCursors = new Set();
  const messages = [];
  const places = [];
  let cursor = null;
  let truncated = false;
  let cursorLoop = false;
  let failed = null;
  let reason = null;
  let contractProblem = null;

  const empty = {
    pages,
    messages,
    places,
    outputs: [],
    observations: [],
    problems: [],
    duplicate: false,
    gap: false,
    cursorLoop: false,
    foreign: false,
    earlyNextInput: false,
    historicalInputs: 0,
    truncated: false,
    failed: null,
    reason: null,
  };

  for (let page = 0; page < MAX_PAGES; page += 1) {
    // The first page carries the direction of the messages and no
    // cursor. Every page that follows a cursor carries the cursor of
    // the runtime and no direction: the cursor carries the direction
    // itself, and the runtime refuses a request that carries the two of
    // them together.
    const query = cursor === null ? { limit, order: "asc" } : { limit, cursor };
    let response;
    try {
      response = await listMessages({
        baseUrl,
        sessionID,
        ...query,
        requestTimeoutMs,
        deadlineAt,
        clock,
        fetchImpl,
      });
    } catch (error) {
      // A page that breaks the contract of the pages is not sent and is
      // not turned into a success: the reason is kept in the evidence.
      contractProblem = {
        code: "bad_pagination",
        detail: error instanceof Error ? error.message : String(error),
      };
      failed = "pagination";
      reason = "pagination";
      break;
    }
    if (!response.ok) {
      failed = response.expired
        ? "deadline"
        : response.timedOut
          ? "timeout"
          : response.redirected
            ? "redirect"
            : response.shapeError
              ? "shape"
              : "error";
      reason = failed;
      break;
    }
    const data = response.value;
    const next = response.cursor?.next ?? null;
    pages.push({
      index: page,
      messages: data.length,
      cursor: next,
      complete: next === null || next === undefined,
    });
    for (const message of data) {
      const id = String(message?.id ?? "");
      if (seen.has(id)) {
        return {
          ...empty,
          ok: false,
          duplicate: true,
          reason: "duplicate",
        };
      }
      seen.add(id);
      messages.push(message);
      places.push({ page, cursor });
    }
    if (next === null || next === undefined) break;
    if (seenCursors.has(next)) {
      cursorLoop = true;
      reason = "cursor_loop";
      break;
    }
    seenCursors.add(next);
    cursor = next;
    if (page === MAX_PAGES - 1) {
      truncated = true;
      reason = "truncated";
    }
  }

  const index = messages.findIndex((message) => String(message?.id ?? "") === inputID);
  if (index < 0) {
    return {
      ...empty,
      ok: false,
      gap: true,
      cursorLoop,
      truncated,
      failed,
      reason: reason ?? "input_missing",
      problems: contractProblem === null ? [] : [contractProblem],
    };
  }

  // The inputs of the session are told apart: an input of an earlier
  // message of this probe is a historical input, an input of a message
  // that the probe has not sent yet appeared too early, and every other
  // input came from somewhere else.
  const inputs = messages.filter(
    (message) =>
      (message?.type === "user" || message?.type === "synthetic") &&
      String(message?.id ?? "") !== inputID,
  );
  const historical = [];
  const early = [];
  const foreign = [];
  for (const message of inputs) {
    const id = String(message?.id ?? "");
    if (priorKeys.includes(id)) historical.push(id);
    else if (laterKeys.includes(id)) early.push(id);
    else foreign.push(id);
  }

  const outputs = [];
  messages.forEach((message, messageIndex) => {
    if (messageIndex <= index) return;
    if (message?.type !== "assistant") return;
    outputs.push({ message, page: places[messageIndex]?.page ?? null, cursor: places[messageIndex]?.cursor ?? null });
  });

  const evaluated = evaluateOutputs({ outputs, sessionID });
  const problems = [...evaluated.problems];
  if (contractProblem !== null) problems.unshift(contractProblem);
  if (early.length > 0) {
    problems.push({
      code: "early_next_input",
      message_id: early[0],
      detail: `the input ${early[0]} of a message that the probe has not sent yet was already in the session`,
    });
  }
  if (foreign.length > 0) {
    problems.push({
      code: "foreign_input",
      message_id: foreign[0],
      detail: `the input ${foreign[0]} came from somewhere else than the probe`,
    });
  }

  return {
    ok: reason === null && failed === null && problems.length === 0,
    pages,
    messages,
    places,
    outputs: outputs.map((entry) => entry.message),
    observations: evaluated.observations,
    problems,
    duplicate: false,
    gap: false,
    cursorLoop,
    foreign: foreign.length > 0,
    earlyNextInput: early.length > 0,
    historicalInputs: historical.length,
    truncated,
    failed,
    reason: reason ?? (problems.length > 0 ? problems[0].code : null),
  };
}

/**
 * Wait until the session is not busy any more.
 *
 * The wait is bounded by the deadline of the run. A session that stays
 * busy, or whose state cannot be read, ends the wait with an unknown
 * outcome.
 */
export async function waitForCompletion({
  baseUrl,
  sessionID,
  requestTimeoutMs,
  deadlineAt,
  clock,
  sleep,
  fetchImpl,
}) {
  const observations = [];
  for (;;) {
    const remaining = deadlineAt === undefined ? requestTimeoutMs : deadlineAt - clock();
    if (remaining <= 0) {
      return { ok: false, reason: "deadline", observations, info: null };
    }
    const response = await getSession({
      baseUrl,
      sessionID,
      requestTimeoutMs,
      deadlineAt,
      clock,
      fetchImpl,
    });
    if (!response.ok) {
      const reason = response.expired
        ? "deadline"
        : response.timedOut
          ? "timeout"
          : response.redirected
            ? "redirect"
            : response.shapeError
              ? "shape"
              : "error";
      return { ok: false, reason, observations, info: null };
    }
    const busy = busyState(response.value);
    observations.push({ busy, version: boundaryVersion(response.value) });
    if (busy === false) {
      return { ok: true, reason: null, observations, info: response.value };
    }
    await sleep(Math.min(POLL_INTERVAL_MS, Math.max(1, remaining)));
  }
}

/**
 * The boundary of the observation of a session.
 *
 * The two observations have to show a session that is not busy and a
 * version that did not move. A version that is missing on one side
 * leaves the boundary unknown: two missing versions are not a proof.
 */
export function boundaryFrom(before, after) {
  const busyBefore = before ? busyState(before) : null;
  const busyAfter = after ? busyState(after) : null;
  const versionBefore = before ? boundaryVersion(before) : null;
  const versionAfter = after ? boundaryVersion(after) : null;
  let stable = null;
  if (before !== null && after !== null && versionBefore !== null && versionAfter !== null) {
    stable = busyBefore === false && busyAfter === false && versionBefore === versionAfter;
  }
  return {
    observed: before !== null && after !== null,
    busy_before: busyBefore,
    busy_after: busyAfter,
    version_before: versionBefore,
    version_after: versionAfter,
    stable,
  };
}
