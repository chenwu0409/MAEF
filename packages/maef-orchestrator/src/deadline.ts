/**
 * The deadline of one call to the port.
 *
 * Every call to the port is bounded. The host does not wait for ever for
 * a session that does not answer, and it does not send a second message
 * because the first one did not come back.
 *
 * A port may ignore the abort signal. The race below drops the late answer
 * in that case: the caller sees a timeout, and the promise that arrives
 * later has no effect on the state of the run.
 *
 * A round of the host is bounded twice: by the deadline of one request and
 * by the deadline of the whole run. The run deadline is absolute: the
 * pages of one answer share it, so a page that is read late does not get a
 * new full request timeout. The remaining time is the smaller of the two.
 */

export interface DeadlineOk<T> {
  readonly ok: true;
  readonly value: T;
}

export interface DeadlineTimeout {
  readonly ok: false;
  readonly timedOut: true;
  /**
   * Why the call was given up.
   *
   * "request_timeout" means that the call of the port took too long.
   * "run_deadline" means that the run itself ran out of wall clock: the
   * call was cut short because the round had no time left.
   */
  readonly reason?: "request_timeout" | "run_deadline";
}

export interface DeadlineFailed {
  readonly ok: false;
  readonly timedOut: false;
  readonly error: unknown;
}

export type DeadlineResult<T> = DeadlineOk<T> | DeadlineTimeout | DeadlineFailed;

/** The error of a call that ran into its deadline. */
export class PortDeadlineError extends Error {
  constructor(timeoutMs: number) {
    super(`the port did not answer within ${timeoutMs} ms`);
    this.name = "PortDeadlineError";
  }
}

/** The time that is left for one call of a round. */
export interface DeadlineBudget {
  /** The cap of one call, in milliseconds. */
  readonly timeoutMs: number;
  /**
   * The absolute instant the whole round ends, in milliseconds since the
   * epoch. The round shares one deadline: the pages of one answer and the
   * reads around it do not each get a new full timeout.
   */
  readonly deadlineAt?: number;
  /** The clock of the host. */
  readonly now?: () => number;
}

/** The milliseconds that are left for one call under a budget. */
export function remainingMs(budget: DeadlineBudget): number {
  const cap = budget.timeoutMs;
  if (budget.deadlineAt === undefined) return cap;
  const now = (budget.now ?? Date.now)();
  return Math.min(cap, budget.deadlineAt - now);
}

/** Whether the deadline of the round is over. */
export function deadlineSpent(budget: DeadlineBudget): boolean {
  if (budget.deadlineAt === undefined) return false;
  return (budget.now ?? Date.now)() >= budget.deadlineAt;
}

/**
 * Run one call to the port under a deadline.
 *
 * The work receives a signal that is aborted when the deadline is over.
 * The work may ignore it; the result is dropped either way.
 */
export async function withDeadline<T>(
  work: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<DeadlineResult<T>> {
  return withDeadlineAt(work, { timeoutMs });
}

/**
 * Run one call to the port under the deadline of one request and of the
 * whole round.
 *
 * The call gets the smaller of the two deadlines. When the round has no
 * time left, the call is not made at all: the caller sees a timeout with
 * the reason "run_deadline" and does not read anything.
 */
export async function withDeadlineAt<T>(
  work: (signal: AbortSignal) => Promise<T>,
  budget: DeadlineBudget,
): Promise<DeadlineResult<T>> {
  const now = budget.now ?? Date.now;
  const cap = budget.timeoutMs;
  const untilDeadline = budget.deadlineAt === undefined ? Infinity : budget.deadlineAt - now();
  const reason: "request_timeout" | "run_deadline" =
    untilDeadline < cap ? "run_deadline" : "request_timeout";
  const left = Math.min(cap, untilDeadline);
  if (left <= 0) {
    return { ok: false, timedOut: true, reason };
  }
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new PortDeadlineError(left));
    }, Math.max(1, left));
    if (typeof (timer as { unref?: () => void }).unref === "function") {
      (timer as { unref: () => void }).unref();
    }
  });
  try {
    const value = await Promise.race([work(controller.signal), expiry]);
    return { ok: true, value };
  } catch (error) {
    if (timedOut) return { ok: false, timedOut: true, reason };
    return { ok: false, timedOut: false, error };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
