/**
 * The continuation of a round that stopped.
 *
 * A round that stops because the network of the machine broke or
 * because the quota of the plan is gone is **not** a round that is
 * gone. It is a round that waits: the next round continues **this**
 * round — the same round number, the same ledger, the original message
 * is not sent again.
 *
 * The rule itself — the three situations in which a new round may be
 * opened — is **not** written here. It is written once, in
 * `./resume-policy.js`, and this module only reads it: the machine and
 * the host read that one copy, and a second copy of the rule would
 * drift.
 *
 * What is left here is the reading of the answer of the work loop: the
 * child of the round prints the continuation on its standard output, and
 * the runner reads it out of the text.
 */

import {
  CONTINUE_THE_SAME_ROUND,
  NEW_ROUND_ALLOWED_SITUATIONS,
  NEW_ROUND_ALLOWED_SITUATIONS_SENTENCE,
  NEW_ROUND_SITUATION_WORDING,
  OPEN_A_NEW_ROUND,
  decideResume,
  type NewRoundSituation,
  type ResumeAction,
} from "./resume-policy.js";

/**
 * The name of the situation and the name of the action.
 *
 * They are the names of the rule itself, re-exported under the names the
 * callers of this package use. The rule stays written once, in
 * `./resume-policy.js`.
 */
export type { NewRoundSituation, ResumeAction } from "./resume-policy.js";

/**
 * The action that continues the round that stopped.
 *
 * The name is the old one; the value is the one of the rule.
 */
export const CONTINUE_THIS_ROUND = CONTINUE_THE_SAME_ROUND;

/**
 * The action that opens a new round.
 *
 * The name is the old one; the value is the one of the rule.
 */
export const OPEN_NEW_ROUND = OPEN_A_NEW_ROUND;

/**
 * The three situations in which a new round may be opened, with the words
 * of the owner for each of them.
 *
 * The list is read out of the one copy of the rule, so that the host
 * prints the situations of the machine and not a list of its own.
 */
export const NEW_ROUND_CASES: readonly { readonly id: NewRoundSituation; readonly wording: string }[] =
  NEW_ROUND_ALLOWED_SITUATIONS.map((id) => ({ id, wording: NEW_ROUND_SITUATION_WORDING[id] }));

/**
 * The sentence that names the three situations.
 *
 * It is the sentence of the rule itself, and not a second one.
 */
export const NEW_ROUND_CASES_SENTENCE = NEW_ROUND_ALLOWED_SITUATIONS_SENTENCE;

/** What the machine knows about the three situations. */
export interface NewRoundFacts {
  /** The owner said in words that a new round is to be opened. */
  readonly owner_says_reopen?: boolean;
  /** The model route, the frozen digest or the spec of the round really changed. */
  readonly binding_really_changed?: boolean;
  /** The terminal state of the round really cannot be continued. */
  readonly terminal_never_continues?: boolean;
}

/** The answer of the question "may this round open a new one?". */
export interface NewRoundDecision {
  /** Whether a new round may be opened. */
  readonly may_open_new_round: boolean;
  /**
   * The action that follows by default.
   *
   * It is `continue_the_same_round` when no situation holds: the round
   * that stopped goes on, and it is the same round.
   */
  readonly default_action: ResumeAction;
  /** The situation that allows a new round, when one of them holds. */
  readonly case_id: NewRoundSituation | null;
  /** The sentence that the host prints. */
  readonly wording: string;
}

/**
 * May this round open a new one?
 *
 * The question is asked once per stopped round and it has one answer:
 * a new round is opened only when one of the three situations holds. The
 * rule is the one of `./resume-policy.js`; this function only renames the
 * facts of the caller into the facts of the rule.
 */
export function mayOpenNewRound(facts: NewRoundFacts): NewRoundDecision {
  const decision = decideResume({
    owner_says_restart: facts.owner_says_reopen === true,
    bound_thing_changed: facts.binding_really_changed === true,
    terminal_state_cannot_continue: facts.terminal_never_continues === true,
  });
  return {
    may_open_new_round: decision.action === OPEN_A_NEW_ROUND,
    default_action: decision.action,
    case_id: decision.situation,
    wording: decision.reason,
  };
}

/** The continuation that the answer of the work loop carries. */
export interface WorkLoopContinuation {
  /** Whether the run may go on where it stopped. */
  readonly resumable: boolean;
  /** The action that follows by default, when the machine names one. */
  readonly default_action: string | null;
  /** The fault of the upstream that stopped the run, when there was one. */
  readonly upstream_fault: string | null;
}

/**
 * Read the continuation out of the answer of the work loop.
 *
 * The answer of the work loop is the JSON that the child printed on its
 * standard output. A child that printed nothing, or something else,
 * gives no continuation at all: the round then keeps the behaviour of
 * today and the terminal row says nothing that it cannot prove.
 */
export function readContinuationOf(
  outcome: { readonly stdout?: string } | null | undefined,
): WorkLoopContinuation | null {
  const stdout = outcome?.stdout;
  if (typeof stdout !== "string" || stdout.trim() === "") return null;
  const answer = parseAnswer(stdout);
  if (answer === null) return null;
  const continuation = answer["continuation"];
  if (continuation === null || typeof continuation !== "object" || Array.isArray(continuation)) {
    return null;
  }
  const record = continuation as Record<string, unknown>;
  return {
    resumable: record["resumable"] === true,
    default_action: typeof record["default_action"] === "string" ? record["default_action"] : null,
    upstream_fault: typeof record["upstream_fault"] === "string" ? record["upstream_fault"] : null,
  };
}

/**
 * The answer of the work loop, as an object.
 *
 * The child prints one answer. A child that printed more than one
 * thing is read out of its last line, so that a line that is not the
 * answer does not hide it.
 */
function parseAnswer(stdout: string): Record<string, unknown> | null {
  const candidates = [stdout, ...stdout.split(/\r?\n/).reverse()];
  for (const candidate of candidates) {
    const text = candidate.trim();
    if (!text.startsWith("{") && !text.startsWith("[")) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      continue;
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    return parsed as Record<string, unknown>;
  }
  return null;
}
