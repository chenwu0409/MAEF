/**
 * The rule of the round that comes next.
 *
 * A round that stops because the network of the machine broke or because
 * the quota of the plan is gone is **not** a round that is gone. It is a
 * round that waits: the next round continues **this** round — the same
 * round number, the same ledger, the original message is not sent again.
 *
 * Only three situations allow a new round, and they are written down
 * here, once:
 *
 * 1. the owner says in words that a new round is to be opened
 *    (`owner_says_restart`);
 * 2. the thing that this round is bound to really changed — the model
 *    route, the frozen digest, the spec (`bound_thing_changed`);
 * 3. the terminal state of this round really cannot be continued
 *    (`terminal_state_cannot_continue`).
 *
 * Every other stop continues the round that stopped. There is no fourth
 * situation, and there is no situation that is written down twice: the
 * machine (the runner, which writes the default action into the terminal
 * row of the round) and the host (which prints the three situations to
 * the owner) read this same copy. A second copy of the rule would drift,
 * and a drift here is a round that is opened twice or a round that is
 * given up.
 */

/**
 * The three situations in which a new round may be opened.
 *
 * The list holds exactly three situations and it is the only place in
 * the program where they are written down.
 */
export const NEW_ROUND_ALLOWED_SITUATIONS = [
  "owner_says_restart",
  "bound_thing_changed",
  "terminal_state_cannot_continue",
] as const;

/** One situation in which a new round may be opened. */
export type NewRoundSituation = (typeof NEW_ROUND_ALLOWED_SITUATIONS)[number];

/** The action that continues the round that stopped. */
export const CONTINUE_THE_SAME_ROUND = "continue_the_same_round";

/** The action that opens a new round. */
export const OPEN_A_NEW_ROUND = "open_a_new_round";

/** The action that follows by default. */
export type ResumeAction = typeof CONTINUE_THE_SAME_ROUND | typeof OPEN_A_NEW_ROUND;

/**
 * The words of the owner for each of the three situations.
 *
 * The wording lives with the situation, so that the list and the
 * sentence that names them can never say two different things.
 */
export const NEW_ROUND_SITUATION_WORDING: Readonly<Record<NewRoundSituation, string>> = {
  owner_says_restart: "负责人明说重开一轮",
  bound_thing_changed: "这一轮绑着的东西真变了（模型路线／冻结摘要／规格书）",
  terminal_state_cannot_continue: "这一轮的终态确实不可续",
};

/**
 * The sentence that names the three situations.
 *
 * It is built out of the list, so that the situations are written once
 * and the sentence and the list can never drift apart.
 */
export const NEW_ROUND_ALLOWED_SITUATIONS_SENTENCE = `只有三种情况允许新开一轮：${NEW_ROUND_ALLOWED_SITUATIONS.map(
  (situation) => NEW_ROUND_SITUATION_WORDING[situation],
).join("；")}。`;

/**
 * What the machine knows about the round that stopped.
 *
 * The three facts are the three situations of the rule: the key of a
 * fact is the situation it belongs to, and the fact holds when the
 * situation holds. A caller that knows the terminal state of the round
 * reads it here: a round that ended in `completed` or in `refused`
 * cannot be continued, and a round that is `failed` or `lost` may go on
 * where it stopped.
 */
export type ResumeInput = Partial<Record<NewRoundSituation, boolean>>;

/**
 * The answer of the question "what follows this round?".
 *
 * The answer is one action, one situation and one reason:
 *
 * - `action` is the action that follows by default;
 * - `situation` is the situation that allows a new round, and it is null
 *   when the round that stopped goes on;
 * - `reason` is the sentence that the host prints.
 */
export interface ResumeDecision {
  /** The action that follows by default. */
  readonly action: ResumeAction;
  /** The situation that allows a new round, when one of them holds. */
  readonly situation: NewRoundSituation | null;
  /** The sentence that the host prints. */
  readonly reason: string;
}

/**
 * What follows the round that stopped?
 *
 * The question is asked once per stopped round and it has one answer: a
 * new round is opened only when one of the three situations holds. Every
 * other stop — a network fault of the machine, an exhausted quota of the
 * plan — continues the round that stopped.
 *
 * The order of the situations is the order of their authority: the words
 * of the owner come first, then the binding that really changed, and
 * last the terminal state that cannot be continued. The order decides
 * which situation is named in the answer; it never decides the action
 * itself, because every one of the three opens a new round.
 */
export function decideResume(input: ResumeInput): ResumeDecision {
  const situations: readonly (readonly [NewRoundSituation, boolean])[] = [
    ["owner_says_restart", input["owner_says_restart"] === true],
    ["bound_thing_changed", input["bound_thing_changed"] === true],
    ["terminal_state_cannot_continue", input["terminal_state_cannot_continue"] === true],
  ];
  for (const [situation, holds] of situations) {
    if (!holds) continue;
    return {
      action: OPEN_A_NEW_ROUND,
      situation,
      reason: `可以新开一轮：${NEW_ROUND_SITUATION_WORDING[situation]}。`,
    };
  }
  return {
    action: CONTINUE_THE_SAME_ROUND,
    situation: null,
    reason: `这一轮可以续：下一轮默认续同一轮次（同一个轮次号、同一本账、不重发原消息）。${NEW_ROUND_ALLOWED_SITUATIONS_SENTENCE}`,
  };
}
