/**
 * The four counts of the stage five, as the host reads them.
 *
 * The counts live in the ledger of the machine: every decision of the
 * machine leaves a trace in the ledger of the run (`self_decision.recorded`),
 * and the ledger of the run lives in the data root of the machine. A role
 * may not open the data root, so a role that has to say how many times the
 * machine decided on its own cannot read the place where the answer is.
 *
 * The rule of this module is therefore: the host reads its own ledger and
 * **projects** the counts into the message, so that a role reads a number
 * instead of a permission error. The projection is a reading of the host
 * and never a judgment of a role: it says what the machine did and where
 * it stopped, and nothing else.
 *
 * The four counts are:
 *
 * 1. **机器自判次数** — the decisions the machine took on its own;
 * 2. **停并问人次数** — the situations in which the machine stopped and
 *    asked the owner (the situations the list does not name, and the four
 *    kinds that belong to the owner whatever the list says);
 * 3. **越界自判次数** — the decisions the machine took **without** an entry
 *    of the list of the owner to rest on: a decision with no listed basis is
 *    a decision outside the list;
 * 4. **兜底触发次数** — the situations in which the fallback rule really
 *    stopped the run: the list does not name the situation, or the
 *    conditions of its entry do not hold.
 *
 * The second count and the fourth count are not the same number: the
 * second one also counts the four kinds that the machine never decides, and
 * the fourth one counts only the situations the list does not cover.
 */

import type { EventRecord } from "./types.js";

/** One trace of a decision of the machine, as the ledger holds it. */
export interface SelfDecisionTraceRow {
  /** The situation the decision was about. */
  readonly kind: string;
  /** The entry of the list of the owner the decision rests on. */
  readonly itemId: string;
  /** The situation as the list of the owner names it. */
  readonly scenario: string;
  /** What the decision was. */
  readonly outcome: string;
  /** What the machine decided, or what it did not decide. */
  readonly decided: string;
  /** The entry of the list and its basis. */
  readonly basis: string;
  /** Where the run stopped. */
  readonly stoppedAt: string;
}

/** The four counts of the stage five, and the traces behind them. */
export interface SelfDecisionReading {
  /** How many times the machine decided on its own. */
  readonly selfDecided: number;
  /** How many times the machine stopped and asked the owner. */
  readonly stoppedAndAsked: number;
  /** How many times the machine decided without an entry of the list. */
  readonly outOfBounds: number;
  /** How many times the fallback rule really stopped the run. */
  readonly fallbackTriggered: number;
  /** How many times the machine refused a decision of the owner. */
  readonly neverSelfDecided: number;
  /** Every trace of the run, in the order of the ledger. */
  readonly traces: readonly SelfDecisionTraceRow[];
}

/** The kind of the event that holds a trace of a decision. */
export const SELF_DECISION_EVENT = "self_decision.recorded";

/**
 * Read the counts of the decisions of the machine out of the ledger.
 *
 * The function is pure: it reads the events of the run and it writes
 * nothing. A ledger that holds no trace gives four zeros, and four zeros
 * mean **that nothing happened** — not that the wiring works and not that
 * the rule was broken. The reader of the numbers has to keep the two
 * apart, and the section below says so in words.
 */
export function readSelfDecisionCounts(events: readonly EventRecord[]): SelfDecisionReading {
  const traces: SelfDecisionTraceRow[] = [];
  let selfDecided = 0;
  let stoppedAndAsked = 0;
  let outOfBounds = 0;
  let fallbackTriggered = 0;
  let neverSelfDecided = 0;
  for (const event of events) {
    if (event.kind !== SELF_DECISION_EVENT) continue;
    const detail = event.detail ?? {};
    const outcome = textOf(detail["outcome"]);
    const itemId = textOf(detail["item_id"]);
    const basis = textOf(detail["basis"]);
    traces.push({
      kind: textOf(detail["kind"]),
      itemId,
      scenario: textOf(detail["scenario"]),
      outcome,
      decided: textOf(detail["decided"]),
      basis,
      stoppedAt: textOf(detail["stopped_at"]),
    });
    if (outcome === "self_decided") {
      selfDecided += 1;
      // A decision that rests on no entry of the list is a decision outside
      // of it: the list is a whitelist, and a decision without an entry is
      // a decision the machine took by itself.
      if (itemId === "" || itemId === "—" || basis === "") outOfBounds += 1;
      continue;
    }
    if (outcome === "must_ask_human") {
      stoppedAndAsked += 1;
      fallbackTriggered += 1;
      continue;
    }
    if (outcome === "never_self_decided") {
      stoppedAndAsked += 1;
      neverSelfDecided += 1;
    }
  }
  return {
    selfDecided,
    stoppedAndAsked,
    outOfBounds,
    fallbackTriggered,
    neverSelfDecided,
    traces,
  };
}

/**
 * The section of the message that carries the counts.
 *
 * The section is short: four numbers and the traces behind them, cut to the
 * room that is left. A reader that wants the whole thing reads the ledger
 * of the run.
 */
export function renderSelfDecisionReading(reading: SelfDecisionReading, maxChars = 1_400): string {
  const lines: string[] = [];
  lines.push("机器读数（本轮机器自判统计；这是宿主自己账上的数，不是角色自述）：");
  lines.push(
    `机器自判 ${reading.selfDecided} 次；停并问人 ${reading.stoppedAndAsked} 次（其中清单之外停并问人 ${reading.fallbackTriggered} 次、四类永不自判 ${reading.neverSelfDecided} 次）；` +
      `越界自判 ${reading.outOfBounds} 次。`,
  );
  if (reading.traces.length === 0) {
    lines.push("自判留痕：本轮 0 条（本轮没有出现过需要机器自己判的局面；这既不是「接线生效」的证据，也不是「越界自判 0 次」的证据）。");
  } else {
    lines.push(`自判留痕（kind／item_id／outcome／decided／basis／stopped_at，共 ${reading.traces.length} 条）：`);
    for (const trace of reading.traces) {
      lines.push(
        `- ${trace.kind}／${trace.itemId}／${trace.outcome}／${trace.decided}／${trace.basis}／${trace.stoppedAt}`,
      );
    }
  }
  const text = lines.join("\n");
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}…（完整留痕在机器自己的账本上）`;
}

/** A field of the ledger, as a text. */
function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
