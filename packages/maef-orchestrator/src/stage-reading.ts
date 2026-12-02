/**
 * The reading of the host about the stage of a run.
 *
 * The Orchestrator is the role that decides who works next, and it does not
 * know the rule of the stage: the rule belongs to the framework and not to
 * the duty of the role. A decision that breaks the rule is a decision that
 * pauses the round, and a round that pauses costs the owner a whole
 * attempt. The host therefore tells the Orchestrator, before it decides,
 * which rule holds and which role may be dispatched now.
 *
 * The reading is a reading of the **host**: it never contains a judgment
 * of a role, a verdict about a delivery or a conclusion about the work. It
 * names facts that the host read itself: the rule, the counts of the round
 * and the ids of the facts of the project.
 *
 * The reading has a **budget**: the note of a message is bounded, and a
 * reading that does not fit is shortened by dropping the list of the ids
 * before it drops the rule. The rule and the state of the stage are what a
 * decision needs; the list of the ids is what a decision needs when it
 * names a fact, and a decision that names no fact is still a decision.
 */

/** The role that may be dispatched now. */
export type StageNext = "builder" | "guardian" | "close" | "human";

/** What the host read about the stage of the run. */
export interface StageReading {
  /** The ids of the facts whose status is `current`. */
  readonly ids: readonly string[];
  /** The role that may be dispatched now. */
  readonly next: StageNext;
  /** How many deliveries the run has. */
  readonly deliveries: number;
  /** How many reviews the run has. */
  readonly reviews: number;
  /** How many rework rounds the run has already paid for. */
  readonly reworkSpent: number;
}

/**
 * How many rework rounds a round may pay for.
 *
 * The number is counted out of the **ledger** of the run and not out of the
 * memory of the process: a host that restarts finds the same count, and a
 * run may not buy a third rework with a restart.
 */
export const MAX_REWORK_ROUNDS = 2;

/** The default budget of a reading, in characters. */
export const DEFAULT_STAGE_READING_BUDGET = 700;

/**
 * The reading of the host, in the words it uses.
 *
 * The reading has three parts, in this order: the rule of the stage, the
 * state of the stage and the ids that a decision may name. The order is the
 * order of what a decision needs: the rule says what is allowed, the state
 * says what is allowed now, and the ids say what a decision may point at.
 */
export function renderStageReading(
  reading: StageReading,
  budget = DEFAULT_STAGE_READING_BUDGET,
): string {
  const next =
    reading.next === "builder"
      ? "builder（施工角色）：先让施工角色交付，尚无交付可供评审"
      : reading.next === "guardian"
        ? "guardian（审查角色）：已有交付（或一份「本轮无需交付」的说明）等待评审，让审查角色评审这一份交付"
        : reading.next === "human"
          ? "无：本轮返工次数已用尽，等一个人来决定"
          : "无：最新评审已通过且没有待返工项，本轮应收口（summarize），不要再派工";
  const head = "【宿主：阶段规则与当前阶段】";
  const rule =
    `阶段规则：先由施工角色交付，再由审查角色评审；施工角色只有在审查角色要求返工时才能再被派工；` +
    `一轮最多返工 ${MAX_REWORK_ROUNDS} 次。` +
    `本轮确实不需要交付时，让施工角色先交一份「本轮无需交付」的说明（outcome 写 no_delivery_required）再请审查角色评审；` +
    `不要用一份没有实质改动的交付冒充交付。`;
  const counts = `当前可派工：${next}（已交付 ${reading.deliveries} 次、已评审 ${reading.reviews} 次、返工已用 ${reading.reworkSpent}/${MAX_REWORK_ROUNDS}）。`;
  const base = [head, rule, counts];
  const idsLine = (list: readonly string[]): string =>
    list.length > 0
      ? `knowledge_refs 只能填这些当前事实 id（也可整项留空）：${list.join(", ")}`
      : "knowledge_refs 只能填当前事实 id；本项目当前没有事实，该项留空即可";
  // The rule and the state come first: they are the reading that a
  // decision needs. The list of the ids comes last and is the part that is
  // dropped when the budget is small.
  for (const kept of [reading.ids.length, 8, 4, 2, 1]) {
    const text = [...base, idsLine(reading.ids.slice(0, kept))].join("\n");
    if (text.length <= budget) return text;
  }
  return base.join("\n").slice(0, budget);
}
