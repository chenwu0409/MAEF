/**
 * 宿主侧读「这一轮停了之后怎么办」。
 *
 * 这一层只做一件事：把**终态行**里机器已经写下的判断，读成宿主能照着
 * 做的一句话——续同一轮次，还是新开一轮。
 *
 * 规则本身不在这里。规则写在运行器的那一份拷贝里
 * （`packages/maef-runner/src/resume-policy.ts`），这一层通过
 * `mayOpenNewRound` 读它，所以机器与宿主读的是同一份，不会漂。
 *
 * 三条事实决定答案：
 *
 * 1. 终态行自己写了 `default_action` —— 机器的判断，宿主照抄；
 * 2. 终态行写了 `resumable` —— 这一轮能不能在原地续；
 * 3. 终态行什么也没写（旧轮次／极老的宿主）—— 宿主退回规则本身，
 *    并且**不知道**负责人有没有明说重开、绑定有没有真变，所以这两条
 *    一律按「没有」算。
 *
 * 宿主永远不替负责人说「重开」：那一条只有负责人的原话算数。
 */

import {
  CONTINUE_THIS_ROUND,
  NEW_ROUND_CASES_SENTENCE,
  OPEN_NEW_ROUND,
  mayOpenNewRound,
  type NewRoundSituation,
} from "../../maef-runner/dist/index.js";
import type { RoundTerminalRow } from "../../maef-runner/dist/round-terminal.js";

/**
 * 宿主对「这一轮停了怎么办」的读数。
 *
 * `action` 只有两个值，与规则里的两个动作同名：`continue_the_same_round`
 * 与 `open_a_new_round`。
 */
export interface RoundContinuation {
  /** 这一轮能不能在原地续。 */
  readonly resumable: boolean;
  /** 默认动作：续同一轮次，还是新开一轮。 */
  readonly action: typeof CONTINUE_THIS_ROUND | typeof OPEN_NEW_ROUND;
  /** 允许新开一轮的那一条情形；默认续同一轮次时为 null。 */
  readonly case_id: NewRoundSituation | null;
  /** 机器停下来的原因（终态行里的 reason），没有就是 null。 */
  readonly reason: string | null;
  /** 说给负责人听的那句话。 */
  readonly wording: string;
}

/**
 * 读终态行，读出「这一轮停了怎么办」。
 *
 * 没有终态行的时候，宿主**不**因此说「重开一轮」：没有行只说明这一轮
 * 还没有写下结论（或者宿主太老，没写过），它不是「不可续」的证据。
 * 所以没有行的时候默认仍然是续同一轮次。
 */
export function continuationOfTerminalRow(row: RoundTerminalRow | null): RoundContinuation {
  if (row === null) {
    return {
      resumable: true,
      action: CONTINUE_THIS_ROUND,
      case_id: null,
      reason: null,
      wording: `这一轮没有写下终态行，宿主不据此新开一轮：默认续同一轮次。${NEW_ROUND_CASES_SENTENCE}`,
    };
  }
  // 机器自己写下的判断：终态行有它，宿主照抄。
  const written = row.default_action;
  if (written === CONTINUE_THIS_ROUND || written === OPEN_NEW_ROUND) {
    return {
      resumable: row.resumable,
      action: written,
      case_id: written === OPEN_NEW_ROUND ? "terminal_state_cannot_continue" : null,
      reason: row.reason,
      wording:
        written === CONTINUE_THIS_ROUND
          ? `这一轮可以续：默认续同一轮次（同一个轮次号、同一本账、不重发原消息）。${NEW_ROUND_CASES_SENTENCE}`
          : "这一轮的终态确实不可续：可以新开一轮。",
    };
  }
  // 终态行没有写默认动作（很老的轮次）：宿主退回规则本身算一次。
  const decision = mayOpenNewRound({
    owner_says_reopen: false,
    binding_really_changed: false,
    terminal_never_continues: !row.resumable,
  });
  return {
    resumable: row.resumable,
    action: decision.default_action,
    case_id: decision.case_id,
    reason: row.reason,
    wording: decision.wording,
  };
}
