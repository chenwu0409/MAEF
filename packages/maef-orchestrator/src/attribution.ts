/**
 * The attribution of one output to one dispatch.
 *
 * The work loop sends one message with one key and later asks the session
 * what happened. The answer is only accepted when it can be tied to that
 * one message:
 *
 * - the input that comes back is the message of that key, in that
 *   session, and it is an input at all;
 * - the input carries exactly the body the host sent under that key, and
 *   that body names the run, the task, the role and the dispatch;
 * - every message after it belongs to the same session and the same role;
 * - every message has its own id and a legal time, and none of them is
 *   older than the input;
 * - the pagination is consistent and reaches the end of the messages;
 * - a state record of the session is not an output and not a foreign
 *   input: it is read, checked and left out;
 * - the last output is complete and ended normally;
 * - the session is at a stable boundary: it is not working anymore and
 *   nothing new showed up after the answer.
 *
 * The last output decides, not the first one: an answer that is followed
 * by a failure is not a success. Anything else ends as waiting, unknown or
 * blocked. None of them becomes a success report, and none of them makes
 * the work loop guess.
 *
 * The whole round shares one deadline: the pages of one answer and the
 * reads around it do not each get a new full timeout. A result that comes
 * after the deadline is not applied: it is an observation, not an answer.
 *
 * The completion of a dispatch is observed, not proven. The host looks at
 * the state of the session before and after the tail of the messages, and
 * the state has to be idle on both sides and the version of the boundary
 * may not move. That is a statement about the two moments that were
 * observed: it is not a promise that nothing will ever happen in the
 * session again, and it must not be used as one.
 */

import { deadlineSpent, remainingMs, withDeadlineAt, type DeadlineBudget, type DeadlineResult } from "./deadline.js";
import { isUpstreamFaultKind, MODEL_FAILURE_REASON_PREFIX } from "./model-failure.js";
import { isOutputKind, isRuntimeRecordKind, type PortMessage, type WorkLoopPort } from "./port.js";
import { decodeEnvelope } from "./protocol.js";
import type { ProgressNotification, WorkLoopRole } from "./types.js";

export type AttributionResult =
  | {
      readonly kind: "completed";
      readonly message: PortMessage;
      /**
       * The outputs of the dispatch that are **not** its final answer.
       *
       * A role that is at work may say something before it answers. Those
       * outputs used to be dropped on the floor: they were read, checked
       * and thrown away. They are handed out now, because a progress
       * notification is one of them.
       */
      readonly intermediates: readonly PortMessage[];
    }
  | { readonly kind: "waiting"; readonly reason: string; readonly detail: string }
  | {
      readonly kind: "unknown";
      readonly reason: string;
      readonly detail: string;
      /**
       * How many times the host read the session before it gave up.
       *
       * A read of a session that failed once is not a fact about the
       * role: the instance that holds the session is a process on the
       * machine, and a process that is busy answers with an error instead
       * of an answer. The host reads again, and only a read that failed
       * again and again is a fact about the round.
       */
      readonly attempts?: number;
    }
  | {
      readonly kind: "blocked";
      readonly reason: string;
      readonly detail: string;
      readonly evidence: readonly string[];
      /**
       * Whether the fault ends the round.
       *
       * A fault of the world outside the round — a network fault of the
       * machine, an exhausted quota of the plan — is not a terminal
       * failure: the round goes on where it stopped. Every other class
       * of fault ends the round.
       */
      readonly terminalFailure?: boolean;
      /**
       * Whether the round may go on where it stopped.
       *
       * A network fault of the machine and an exhausted quota of the
       * plan are faults of the world outside the round: the work of the
       * round is not wrong, the round is not lost and it may go on. The
       * other faults keep the behaviour of today.
       */
      readonly resumable?: boolean;
    };

/**
 * Whether the class of a fault is a fault of the world outside the round.
 *
 * A network fault of the machine and an exhausted quota of the plan are
 * faults of the world outside the round: the work of the round is not
 * wrong, the round is not lost and it may go on where it stopped. Every
 * other class — a rate limit, an instance that cannot serve, a context
 * that does not fit, a broken credential — is the business of the round
 * itself and keeps the behaviour of today.
 *
 * The place that reported the fault does not decide it: a network that
 * breaks is a network that breaks, and a plan whose quota is gone is a
 * plan whose quota is gone. What decides it is the class of the fault.
 */
export function isUpstreamFault(category: string): boolean {
  return isUpstreamFaultKind(category);
}

export interface AttributionOptions {
  readonly sessionId: string;
  readonly messageKey: string;
  readonly role: WorkLoopRole;
  /** The dispatch the output has to belong to, when the host knows it. */
  readonly dispatchId?: string;
  readonly pageSize?: number;
  readonly maxPages?: number;
  /** The deadline of one call to the port. */
  readonly timeoutMs?: number;
  /**
   * How many times a read of the session is tried.
   *
   * The default is three: the first read, and two more when the first one
   * failed. A read that failed three times is a fact about the round.
   */
  readonly readAttempts?: number;
  /**
   * The wait between two attempts, in milliseconds.
   *
   * The wait is short: the host is waiting for a role that is at work, and
   * a long wait would spend the patience of the round on a process that is
   * restarting.
   */
  readonly retryDelayMs?: number;
  /**
   * The absolute deadline of the whole round, in milliseconds since the
   * epoch. Every call of the round shares it.
   */
  readonly deadlineAt?: number;
  /** The clock of the host. */
  readonly now?: () => number;
  /**
   * The body the host sent under this key.
   *
   * The input of the session has to be exactly this body. A host that
   * does not know what it sent may not accept an answer: an empty body
   * means that the expectation is missing and the answer is refused.
   */
  readonly expectedBody: string;
  /** The run the body has to name. */
  readonly runId?: string;
  /** The task the body has to name. */
  readonly taskRef?: string;
}

const DEFAULT_PAGE_SIZE = 20;
const DEFAULT_MAX_PAGES = 32;
const DEFAULT_TIMEOUT_MS = 5_000;

/**
 * How many times a read of a session is tried before the host gives up.
 */
const DEFAULT_READ_ATTEMPTS = 3;

/**
 * The wait between two attempts of a read, in milliseconds.
 */
const DEFAULT_RETRY_DELAY_MS = 250;

/**
 * The result of a read that may be tried again.
 */
interface RetriedRead<T> {
  readonly result: DeadlineResult<T>;
  /** How many times the read was made. */
  readonly attempts: number;
}

/**
 * Read the session, and read it again when the read failed.
 *
 * The instance that holds the session is a process on the machine. A
 * process that is busy, restarting or half-way through a restart answers
 * with an error instead of an answer, and the host used to read that as
 * "the outcome of the dispatch is unknown" — which is what happened to the
 * reviewer of the real round `run-70r3`: it had done its work, and the
 * report was never written down because one read of the session failed.
 *
 * So a read that fails is tried again. A read that failed again and again
 * is a fact about the round, and the host says so.
 */
async function readWithRetry<T>(
  work: (signal: AbortSignal) => Promise<T>,
  budget: DeadlineBudget,
  attempts: number,
  delayMs: number,
): Promise<RetriedRead<T>> {
  let used = 1;
  let result = await withDeadlineAt(work, budget);
  while (!result.ok && !result.timedOut && used < attempts) {
    if (deadlineSpent(budget)) break;
    if (delayMs > 0) await delay(delayMs);
    result = await withDeadlineAt(work, budget);
    used += 1;
  }
  return { result, attempts: used };
}

/** The wait between two attempts of a read. */
function delay(ms: number): Promise<void> {
  return new Promise<void>((resolveDelay) => {
    const timer = setTimeout(resolveDelay, Math.max(0, ms)) as unknown as { unref?: () => void };
    if (typeof timer.unref === "function") timer.unref();
  });
}

export async function attributeOutput(
  port: WorkLoopPort,
  options: AttributionOptions,
): Promise<AttributionResult> {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const readAttempts = Math.max(1, options.readAttempts ?? DEFAULT_READ_ATTEMPTS);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);
  const budget: DeadlineBudget = {
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    ...(options.deadlineAt === undefined ? {} : { deadlineAt: options.deadlineAt }),
    ...(options.now === undefined ? {} : { now: options.now }),
  };

  if (deadlineSpent(budget)) {
    return expired("the round ran out of its time before the input was read");
  }

  const found = await readWithRetry(
    (signal) => port.findInput(options.sessionId, options.messageKey, signal),
    budget,
    readAttempts,
    retryDelayMs,
  );
  if (!found.result.ok) {
    if (found.result.timedOut) {
      return {
        kind: "unknown",
        reason: found.result.reason === "run_deadline" ? "deadline_exceeded" : "input_lookup_timeout",
        detail: `the session did not show the input of this dispatch within ${budget.timeoutMs} ms`,
      };
    }
    return {
      kind: "unknown",
      reason: "input_lookup_failed",
      detail: "the session could not be read",
      attempts: found.attempts,
    };
  }
  if (deadlineSpent(budget)) {
    return expired("the round ran out of its time while the input was read");
  }
  const input = found.result.value;
  if (input === null) {
    return {
      kind: "unknown",
      reason: "input_not_found",
      detail: "the session does not show the input of this dispatch",
    };
  }

  const inputProblem = checkInput(input, options);
  if (inputProblem !== null) return inputProblem;

  const collected: PortMessage[] = [];
  const seenIds = new Set<string>();
  const seenCursors = new Set<string>();
  let lastSeen: PortMessage | null = null;
  let cursor: string | undefined = input.id;
  let pages = 0;

  while (true) {
    pages += 1;
    if (pages > maxPages) {
      return {
        kind: "blocked",
        reason: "pagination_incomplete",
        detail: `the messages of the session did not end within ${maxPages} pages`,
        evidence: [],
      };
    }
    if (deadlineSpent(budget)) {
      return expired(`the round ran out of its time before page ${pages} was read`);
    }
    const read = await readWithRetry(
      (signal) =>
        port.readMessages(options.sessionId, {
          ...(cursor === undefined ? {} : { afterId: cursor }),
          limit: pageSize,
          signal,
        }),
      budget,
      readAttempts,
      retryDelayMs,
    );
    if (!read.result.ok) {
      if (read.result.timedOut) {
        return {
          kind: "unknown",
          reason: read.result.reason === "run_deadline" ? "deadline_exceeded" : "read_timeout",
          detail: `the messages of the session did not come within ${budget.timeoutMs} ms`,
        };
      }
      const incomplete = paginationProblem(read.result.error);
      if (incomplete !== null) {
        return {
          kind: "blocked",
          reason: "pagination_incomplete",
          detail: incomplete,
          evidence: [],
        };
      }
      return {
        kind: "unknown",
        reason: "read_failed",
        detail: "the messages of the session could not be read",
        attempts: read.attempts,
      };
    }
    if (deadlineSpent(budget)) {
      return expired(`the round ran out of its time while page ${pages} was read`);
    }
    const page = read.result.value;

    // The page has to agree with itself: a complete page names no cursor,
    // an incomplete page names one.
    if (page.complete && page.cursor !== null) {
      return {
        kind: "blocked",
        reason: "pagination_contradiction",
        detail: "the page says that it reached the end of the session and names a cursor anyway",
        evidence: [page.cursor],
      };
    }
    if (!page.complete && page.cursor === null) {
      return {
        kind: "blocked",
        reason: "pagination_contradiction",
        detail: "the page says that it did not reach the end of the session and names no cursor",
        evidence: [],
      };
    }
    if (!page.complete && page.messages.length === 0) {
      return {
        kind: "blocked",
        reason: "pagination_incomplete",
        detail: "the page named a cursor but carried no message",
        evidence: [page.cursor ?? ""],
      };
    }

    for (const message of page.messages) {
      if (seenIds.has(message.id)) {
        return {
          kind: "blocked",
          reason: "duplicate_message",
          detail: `the session showed the message ${message.id} twice`,
          evidence: [message.id],
        };
      }
      seenIds.add(message.id);
      const problem = checkOutput(message, options, input);
      if (problem !== null) return problem;
      if (lastSeen && Date.parse(message.createdAt) < Date.parse(lastSeen.createdAt)) {
        return {
          kind: "blocked",
          reason: "out_of_order",
          detail: `the session produced the older message ${message.id} after ${lastSeen.id}`,
          evidence: [message.id],
        };
      }
      lastSeen = message;
      // A record of the runtime is read, checked and then left out: it is
      // not an output of the role and it does not answer the dispatch.
      if (isRuntimeRecordKind(message.kind)) continue;
      collected.push(message);
    }

    if (page.complete) break;
    const next = page.cursor as string;
    if (seenCursors.has(next)) {
      return {
        kind: "blocked",
        reason: "pagination_cycle",
        detail: `the cursor ${next} came back a second time`,
        evidence: [next],
      };
    }
    seenCursors.add(next);
    cursor = next;
  }

  return decide(collected, port, options, budget);
}

/**
 * The checks on the input of the dispatch.
 *
 * The input has to be the message of the key, of the session, of the role
 * and it has to carry exactly the body the host sent. The body itself has
 * to name the run, the task, the role and the dispatch of the host. A body
 * that cannot be read is refused: the host may not skip the check because
 * it could not decode the text.
 */
function checkInput(
  input: PortMessage,
  options: AttributionOptions,
): AttributionResult | null {
  if (input.id !== options.messageKey) {
    return {
      kind: "blocked",
      reason: "input_id_mismatch",
      detail: `the session answered with the message ${input.id} instead of the input ${options.messageKey}`,
      evidence: [input.id],
    };
  }
  if (input.sessionId !== options.sessionId) {
    return {
      kind: "blocked",
      reason: "input_session_mismatch",
      detail: `the input ${input.id} belongs to the session ${input.sessionId} and not to ${options.sessionId}`,
      evidence: [input.id],
    };
  }
  if (input.kind !== "user" && input.kind !== "synthetic") {
    return {
      kind: "blocked",
      reason: "input_kind_mismatch",
      detail: `the input ${input.id} is a ${input.kind} and not an input of the host`,
      evidence: [input.id],
    };
  }
  if (input.role !== options.role) {
    return {
      kind: "blocked",
      reason: "input_role_mismatch",
      detail: `the input ${input.id} belongs to the ${input.role} and not to the ${options.role}`,
      evidence: [input.id],
    };
  }
  if (!Number.isFinite(Date.parse(input.createdAt))) {
    return {
      kind: "blocked",
      reason: "input_timestamp_invalid",
      detail: `the input ${input.id} does not carry a legal time`,
      evidence: [input.id],
    };
  }
  if (options.expectedBody === undefined || options.expectedBody === "") {
    return {
      kind: "blocked",
      reason: "expected_body_missing",
      detail: "the host does not know the body it sent under this key",
      evidence: [input.id],
    };
  }
  if (input.text !== options.expectedBody) {
    return {
      kind: "blocked",
      reason: "input_body_mismatch",
      detail: `the input ${input.id} does not carry the body the host sent under the key ${options.messageKey}`,
      evidence: [input.id],
    };
  }
  const envelope = decodeEnvelope(options.expectedBody);
  if (!envelope) {
    return {
      kind: "blocked",
      reason: "expected_body_unreadable",
      detail: "the body the host sent is not a body of the host and cannot be checked",
      evidence: [],
    };
  }
  if (options.runId !== undefined && envelope.run_id !== options.runId) {
    return {
      kind: "blocked",
      reason: "input_run_mismatch",
      detail: `the body names the run ${envelope.run_id} and not the ${options.runId}`,
      evidence: [input.id],
    };
  }
  if (options.taskRef !== undefined && envelope.task_ref !== options.taskRef) {
    return {
      kind: "blocked",
      reason: "input_task_mismatch",
      detail: `the body names the task ${envelope.task_ref} and not the ${options.taskRef}`,
      evidence: [input.id],
    };
  }
  if (envelope.kind === "assignment") {
    if (envelope.target_role !== options.role) {
      return {
        kind: "blocked",
        reason: "input_role_mismatch",
        detail: `the body names the ${envelope.target_role} and not the ${options.role}`,
        evidence: [input.id],
      };
    }
    if (options.dispatchId !== undefined && envelope.dispatch_id !== options.dispatchId) {
      return {
        kind: "blocked",
        reason: "input_dispatch_mismatch",
        detail: `the input ${input.id} names the dispatch ${envelope.dispatch_id} and not ${options.dispatchId}`,
        evidence: [input.id],
      };
    }
  }
  return null;
}

/** The checks on one output of the dispatch. */
function checkOutput(
  message: PortMessage,
  options: AttributionOptions,
  input: PortMessage,
): AttributionResult | null {
  if (message.sessionId !== options.sessionId) {
    return {
      kind: "blocked",
      reason: "output_session_mismatch",
      detail: `the session produced the message ${message.id} of the session ${message.sessionId}`,
      evidence: [message.id],
    };
  }
  if (message.role !== options.role) {
    return {
      kind: "blocked",
      reason: "role_mismatch",
      detail: `the session produced a message of the ${message.role} (${message.id})`,
      evidence: [message.id],
    };
  }
  if (isRuntimeRecordKind(message.kind)) {
    // A record of the runtime is neither an output nor an input of
    // somebody else. The native runtime writes one of them when a turn
    // ends, and it writes a notice when something of the role itself has
    // happened, for example the completion of a background command that
    // the role started. The host may not read such a record as a foreign
    // input, and it may not read it as the answer of the dispatch
    // either.
    if (!Number.isFinite(Date.parse(message.createdAt))) {
      return {
        kind: "blocked",
        reason: "output_timestamp_invalid",
        detail: `the record ${message.id} does not carry a legal time`,
        evidence: [message.id],
      };
    }
    return null;
  }
  if (!isOutputKind(message.kind)) {
    return {
      kind: "blocked",
      reason: "foreign_input",
      detail: `the session received another input (${message.id}) after the input of this dispatch`,
      evidence: [message.id],
    };
  }
  if (!Number.isFinite(Date.parse(message.createdAt))) {
    return {
      kind: "blocked",
      reason: "output_timestamp_invalid",
      detail: `the message ${message.id} does not carry a legal time`,
      evidence: [message.id],
    };
  }
  if (Date.parse(message.createdAt) < Date.parse(input.createdAt)) {
    return {
      kind: "blocked",
      reason: "out_of_order",
      detail: `the session produced the older message ${message.id} after the input of this dispatch`,
      evidence: [message.id],
    };
  }
  return null;
}

/**
 * Decide what the collected outputs mean.
 *
 * The last output decides. An output that was followed by another one is
 * not the answer of the dispatch, and an answer that ended badly is not a
 * success.
 *
 * A complete answer that ended normally is not enough on its own: the
 * session has to be at a stable boundary. The host asks the port whether
 * the session is still working. A session that is still working makes the
 * host wait, and a session whose state cannot be read is not a success.
 * When the session is idle, the host looks once more at the end of the
 * messages: a session that produced something new after the answer is not
 * at a boundary the host may rely on.
 */
async function decide(
  collected: readonly PortMessage[],
  port: WorkLoopPort,
  options: AttributionOptions,
  budget: DeadlineBudget,
): Promise<AttributionResult> {
  if (collected.length === 0) {
    const state = await observeExecutionState(port, options.sessionId, budget);
    if (state.state === "running") {
      return { kind: "waiting", reason: "role_working", detail: "the role is still working" };
    }
    return {
      kind: "blocked",
      reason: "no_output",
      detail: "the session shows no output of this dispatch and is not working",
      evidence: [],
    };
  }

  const last = collected[collected.length - 1]!;
  if (last.finish === null) {
    return {
      kind: "waiting",
      reason: "not_finished",
      detail: `the output ${last.id} does not say how it ended`,
    };
  }
  if (!last.failure && (last.finish === "tool-calls" || !last.complete)) {
    const state = await observeExecutionState(port, options.sessionId, budget);
    if (state.state === "running") {
      return {
        kind: "waiting",
        reason: last.finish === "tool-calls" ? "tool_calls" : "incomplete_stream",
        detail: "the role is still producing its answer",
      };
    }
    return {
      kind: "blocked",
      reason: last.finish === "tool-calls" ? "tool_calls_unfinished" : "incomplete_stream",
      detail: `the output ${last.id} ended with ${last.finish ?? "no ending"} and the role is not working anymore`,
      evidence: [last.id],
    };
  }
  if (last.finish !== "stop" && !last.failure) {
    return {
      kind: "blocked",
      reason: "terminal_state",
      detail: `the output ${last.id} ended with ${last.finish}`,
      evidence: [last.id],
    };
  }
  if (deadlineSpent(budget)) {
    return expired("the round ran out of its time before the answer was accepted");
  }
  // The boundary is observed on both sides of the tail observation. The
  // state has to be idle before and after, and the version of the boundary
  // may not move: a session that started working again, or whose version
  // changed, is not at a boundary the host may rely on.
  const before = await observeExecutionState(port, options.sessionId, budget);
  if (before.state === "running") {
    return {
      kind: "waiting",
      reason: "role_still_running",
      detail: "the role is still working; the answer may not be the last one",
    };
  }
  if (before.state === "unknown") {
    return {
      kind: "unknown",
      reason: "execution_state_unknown",
      detail: before.detail,
    };
  }
  const tail = await readTail(port, options.sessionId, last.id, budget);
  if (tail.kind === "contradiction") {
    return {
      kind: "blocked",
      reason: "pagination_contradiction",
      detail: tail.detail,
      evidence: tail.evidence,
    };
  }
  if (tail.kind === "incomplete") {
    return {
      kind: "blocked",
      reason: "pagination_incomplete",
      detail: tail.detail,
      evidence: tail.evidence,
    };
  }
  if (tail.kind === "moved") {
    return {
      kind: "unknown",
      reason: "boundary_not_stable",
      detail: tail.detail,
    };
  }
  if (tail.kind === "foreign") {
    return {
      kind: "blocked",
      reason: "foreign_input",
      detail: tail.detail,
      evidence: tail.evidence,
    };
  }
  if (tail.kind === "failed") {
    return {
      kind: "unknown",
      reason: "boundary_not_observed",
      detail: tail.detail,
    };
  }
  const after = await observeExecutionState(port, options.sessionId, budget);
  if (after.state === "running") {
    return {
      kind: "waiting",
      reason: "role_still_running",
      detail: "the role started working again while the answer was observed",
    };
  }
  if (after.state === "unknown") {
    return {
      kind: "unknown",
      reason: "execution_state_unknown",
      detail: after.detail,
    };
  }
  if (before.version !== null && after.version !== null && before.version !== after.version) {
    return {
      kind: "unknown",
      reason: "boundary_version_changed",
      detail: `the boundary of the session changed while the answer was observed (${before.version} became ${after.version})`,
    };
  }
  if (last.failure) {
    // A network fault of the machine and an exhausted quota of the plan
    // are faults of the world outside the round. The work of the round
    // is not wrong and the round is not lost: it may go on where it
    // stopped, and the next round continues **this** round — the same
    // round number, the same ledger, the original message is not sent
    // again.
    //
    // Such a fault is therefore **not** a terminal failure: it does not
    // end the round, and the reading that travels with it says so. The
    // dispatch itself is over — the host saw the whole answer of the
    // role and the model failed in it — and the host closes it and
    // pauses the run; what does not happen is the end of the round.
    //
    // Every other class of fault keeps the behaviour of today: it ends
    // the round, and the round is not resumable.
    const resumable = isUpstreamFault(last.failure.category);
    return {
      kind: "blocked",
      reason: `${MODEL_FAILURE_REASON_PREFIX}${last.failure.category}`,
      detail: resumable
        ? `${last.failure.description}；这是上游的故障，不是这一轮做错了什么：这一轮可以续跑，下一轮默认续同一轮次（同一个轮次号、同一本账、不重发原消息）`
        : last.failure.description,
      evidence: [JSON.stringify(last.failure)],
      resumable,
      terminalFailure: !resumable,
    };
  }
  return { kind: "completed", message: last, intermediates: collected.slice(0, collected.length - 1) };
}

/** What the host saw of the state of a session. */
interface ExecutionObservation {
  readonly state: "idle" | "running" | "unknown";
  /** The version of the boundary, when the port can tell it. */
  readonly version: string | null;
  readonly detail: string;
}

/**
 * Read the state of a session once.
 *
 * A read that fails or that runs into the deadline is not a state of the
 * session: it is the absence of one, and the host treats it as unknown.
 */
async function observeExecutionState(
  port: WorkLoopPort,
  sessionId: string,
  budget: DeadlineBudget,
): Promise<ExecutionObservation> {
  if (remainingMs(budget) <= 0) {
    return {
      state: "unknown",
      version: null,
      detail: "the round had no time left to read the state of the session",
    };
  }
  const result = await withDeadlineAt((signal) => port.executionState(sessionId, signal), budget);
  if (!result.ok) {
    return {
      state: "unknown",
      version: null,
      detail: result.timedOut
        ? "the read of the state of the session ran into its deadline"
        : "the read of the state of the session failed",
    };
  }
  const value = result.value;
  return {
    state: value.state,
    version: typeof value.version === "string" ? value.version : null,
    detail: value.detail ?? "",
  };
}

/** What the tail of a session showed. */
type TailObservation =
  | { readonly kind: "stable" }
  | { readonly kind: "moved"; readonly detail: string }
  | { readonly kind: "foreign"; readonly detail: string; readonly evidence: readonly string[] }
  | { readonly kind: "contradiction"; readonly detail: string; readonly evidence: readonly string[] }
  | { readonly kind: "incomplete"; readonly detail: string; readonly evidence: readonly string[] }
  | { readonly kind: "failed"; readonly detail: string };

/**
 * Look at the end of the messages of a session once more.
 *
 * The tail is a page of the same pagination as the rest of the messages,
 * so it obeys the same rules: a page that says that it reached the end and
 * names a cursor anyway contradicts itself, and a page that says that it
 * did not reach the end names no cursor contradicts itself as well. A tail
 * that is not empty and complete is not a stable boundary.
 *
 * A state record of the session may be ignored **as a message**, but it
 * may not hide what is behind it. A page that is not complete names the
 * next page, and that page may hold an input of somebody else or a
 * second answer. The host therefore reads on through the state records
 * until it reaches the end of the messages or until it finds something
 * that is not a state record. The whole tail shares the deadline of the
 * round: a tail that does not end in time is not a stable boundary.
 *
 * The guarantee of the tail is finite: it shows what the session held at
 * the moment of the read. It cannot prove that nothing will happen after
 * that moment, and it must not be sold as such.
 */
async function readTail(
  port: WorkLoopPort,
  sessionId: string,
  lastId: string,
  budget: DeadlineBudget,
): Promise<TailObservation> {
  let cursor = lastId;
  const seenCursors = new Set<string>();
  for (let page = 0; page < DEFAULT_MAX_PAGES; page += 1) {
    if (remainingMs(budget) <= 0) {
      return {
        kind: "failed",
        detail: "the round had no time left to read the tail of the session",
      };
    }
    const read = await withDeadlineAt(
      (signal) => port.readMessages(sessionId, { afterId: cursor, limit: 1, signal }),
      budget,
    );
    if (!read.ok) {
      if (read.timedOut) {
        return {
          kind: "failed",
          detail: "the tail of the session ran into the deadline of the round",
        };
      }
      const incomplete = paginationProblem(read.error);
      if (incomplete !== null) {
        return { kind: "incomplete", detail: incomplete, evidence: [] };
      }
      return {
        kind: "failed",
        detail: "the tail of the session could not be read",
      };
    }
    const page_ = read.value;
    if (page_.complete && page_.cursor !== null) {
      return {
        kind: "contradiction",
        detail: "the tail says that it reached the end of the session and names a cursor anyway",
        evidence: [page_.cursor],
      };
    }
    if (!page_.complete && page_.cursor === null) {
      return {
        kind: "contradiction",
        detail: "the tail says that it did not reach the end of the session and names no cursor",
        evidence: [],
      };
    }
    if (!page_.complete && page_.messages.length === 0) {
      return {
        kind: "incomplete",
        detail: "the tail named a cursor but carried no message",
        evidence: [page_.cursor ?? ""],
      };
    }
    // The tail counts the messages that are not records of the runtime.
    // A record of the runtime may follow the answer without anything
    // else having happened; an output or an input of somebody else means
    // that the session moved.
    const moved = page_.messages.filter((message) => !isRuntimeRecordKind(message.kind));
    if (moved.length > 0) {
      const foreign = moved.find((message) => !isOutputKind(message.kind));
      if (foreign) {
        return {
          kind: "foreign",
          detail: `the session received another input (${foreign.id}) after the answer`,
          evidence: [foreign.id],
        };
      }
      return {
        kind: "moved",
        detail: `the session produced ${moved.length} more message(s) after the answer`,
      };
    }
    if (page_.complete) return { kind: "stable" };
    // The page was nothing but state records and it is not the end: the
    // host reads on, because the next page may hold an input of somebody
    // else or a second answer.
    const next = page_.cursor as string;
    if (seenCursors.has(next)) {
      return {
        kind: "incomplete",
        detail: `the cursor ${next} came back a second time while the tail was read`,
        evidence: [next],
      };
    }
    seenCursors.add(next);
    cursor = next;
  }
  return {
    kind: "incomplete",
    detail: `the tail of the session did not end within ${DEFAULT_MAX_PAGES} pages`,
    evidence: [],
  };
}

/**
 * The problem of a read that stopped at the limit of the pages.
 *
 * A port that reached its own limit of pages and still has a next page
 * has not read the whole session. The host reports that as an incomplete
 * pagination and not as an answer: a prefix of the messages is not the
 * messages.
 *
 * The wording is the host's own and not the text of the port: the port
 * says only that its pagination was incomplete, and the count of the
 * pages it read is a number that the host may write down. Everything
 * else that the port may have written into its error stays with the
 * port, because the error of a port is not under the control of the
 * host and may carry the raw text of the upstream.
 */
function paginationProblem(error: unknown): string | null {
  const details = (error as { details?: Record<string, unknown> } | undefined)?.details;
  if (details && details["reason"] === "pagination_incomplete") {
    const pages = details["pages"];
    return typeof pages === "number" && Number.isFinite(pages)
      ? `the messages of the session did not end within ${pages} pages`
      : "the messages of the session did not end within the limit of pages";
  }
  return null;
}

function expired(detail: string): AttributionResult {
  return { kind: "unknown", reason: "deadline_exceeded", detail };
}

/**
 * The outputs of a dispatch that are not its final answer.
 *
 * The last output of a dispatch is its answer; every output before it is
 * something the role said while it was at work. The list is empty for a
 * dispatch that has one output only.
 */
export function intermediateOutputsOf(
  outputs: readonly PortMessage[],
): readonly PortMessage[] {
  return outputs.length <= 1 ? [] : outputs.slice(0, outputs.length - 1);
}

/**
 * What the host knows about the dispatch a notification belongs to.
 *
 * The context is a fact of the run and not a guess: the role, the dispatch
 * and the run and the task the notification has to agree with.
 */
export interface ProgressRecognitionContext {
  /** The role that wrote the output. */
  readonly role: WorkLoopRole;
  /** The dispatch the output belongs to. */
  readonly dispatchId: string;
  /** The run of the dispatch, when the host knows it. */
  readonly runId?: string;
  /** The task of the dispatch, when the host knows it. */
  readonly taskRef?: string;
}

/**
 * The progress notifications of one dispatch.
 *
 * The function is **pure**: it reads the outputs it is given and it writes
 * nothing. It does not open a file, it does not look at the state of the
 * run, it does not call a model and it does not change an input. A test may
 * therefore call it directly.
 *
 * The rule is the one of the shape of the contract of the task:
 *
 * - the **final answer** of the dispatch is never a progress notification:
 *   the answer is the delivery of the role and the notification is what the
 *   role said before it;
 * - an output is a progress notification when its body holds a JSON object
 *   whose `kind` is `progress` and whose `summary` is a text that says
 *   something; the optional `checkpoint` is a text that says something as
 *   well;
 * - a JSON object that names another run or another task is **not** a
 *   notification of this run, and the output that holds it is not one
 *   either: the host does not guess and it writes nothing.
 */
export function progressNotificationsOf(
  outputs: readonly PortMessage[],
  context: ProgressRecognitionContext,
): readonly ProgressNotification[] {
  const notifications: ProgressNotification[] = [];
  for (const output of intermediateOutputsOf(outputs)) {
    const notification = progressNotificationOf(output, context);
    if (notification !== null) notifications.push(notification);
  }
  return notifications;
}

/**
 * The progress notification of one output, when it is one.
 *
 * The output holds at most one notification: the first JSON object that is
 * one. An output that holds a JSON object of another run is not a
 * notification at all, and the function says so by returning nothing.
 */
function progressNotificationOf(
  output: PortMessage,
  context: ProgressRecognitionContext,
): ProgressNotification | null {
  for (const candidate of jsonObjectsOf(output.text)) {
    if (candidate["kind"] !== "progress") continue;
    // The run and the task of the notification have to be the run and the
    // task of the dispatch. A notification of another run is not a
    // notification of this one, and the host writes nothing for it.
    if (!agreesWithRun(candidate, context)) return null;
    const summary = candidate["summary"];
    if (typeof summary !== "string" || summary.trim() === "") continue;
    const checkpoint = candidate["checkpoint"];
    if (checkpoint !== undefined && checkpoint !== null) {
      if (typeof checkpoint !== "string" || checkpoint.trim() === "") continue;
    }
    return {
      role: context.role,
      dispatchId: context.dispatchId,
      messageId: output.id,
      channel: "progress",
      summary,
      ...(typeof checkpoint === "string" ? { checkpoint } : {}),
    };
  }
  return null;
}

/**
 * Whether a notification agrees with the run and the task of the dispatch.
 *
 * A notification that names a run or a task has to name **this** run and
 * **this** task. A notification that names a run the host does not know is
 * not one of this run either: the host fails closed.
 */
function agreesWithRun(
  candidate: Record<string, unknown>,
  context: ProgressRecognitionContext,
): boolean {
  const runId = candidate["run_id"];
  if (runId !== undefined && runId !== null) {
    if (typeof runId !== "string") return false;
    if (context.runId === undefined || runId !== context.runId) return false;
  }
  const taskRef = candidate["task_ref"];
  if (taskRef !== undefined && taskRef !== null) {
    if (typeof taskRef !== "string") return false;
    if (context.taskRef === undefined || taskRef !== context.taskRef) return false;
  }
  return true;
}

/**
 * The JSON objects that a text holds.
 *
 * The scanner walks the text and takes every block that opens with a brace
 * and closes with its own brace. A block that cannot be read as JSON is not
 * a candidate: the scanner does not repair it and it does not guess what it
 * meant.
 */
export function jsonObjectsOf(text: string): readonly Record<string, unknown>[] {
  const objects: Record<string, unknown>[] = [];
  let index = 0;
  while (index < text.length) {
    const start = text.indexOf("{", index);
    if (start < 0) break;
    const end = endOfJsonObject(text, start);
    if (end < 0) {
      index = start + 1;
      continue;
    }
    const block = text.slice(start, end + 1);
    try {
      const parsed: unknown = JSON.parse(block);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        objects.push(parsed as Record<string, unknown>);
      }
    } catch {
      // A block that is not JSON is not a candidate.
    }
    index = end + 1;
  }
  return objects;
}

/**
 * The end of the JSON object that opens at the given place.
 *
 * The scanner knows the strings of JSON: a brace inside a string is a
 * character of the text and not a brace of the object. The answer is -1
 * when the object never closes.
 */
function endOfJsonObject(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index] ?? "";
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (character === "\\") {
        escaped = true;
        continue;
      }
      if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === "{") {
      depth += 1;
      continue;
    }
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}
