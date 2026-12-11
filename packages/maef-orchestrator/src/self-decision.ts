/**
 * The decisions the machine may take on its own.
 *
 * The list of the owner is one file: `docs/next-generation/self-decision-list.json`.
 * It carries one entry per situation, and every entry carries two columns:
 * the condition under which the machine may decide on its own, and the
 * condition under which it has to stop and ask the owner.
 *
 * The runtime reads **that** file. It does not keep a copy of the list: a
 * copy would drift away from the list of the owner, and a rule that the
 * owner changed would still be applied by the machine. The file is read
 * through {@link loadSelfDecisionList}, and a file that cannot be read or
 * cannot be understood grants nothing.
 *
 * The rules of the wiring are three:
 *
 * 1. **The list is a whitelist.** A situation that the list does not name
 *    is not decided by the machine: the run stops and asks the owner. The
 *    rule is not "each situation has its own case", it is "everything that
 *    is not on the list stops and asks".
 * 2. **Four kinds are never decided by the machine**, whatever the file
 *    says: a change of the business goal, the acceptance of a risk or of a
 *    dependency exception, the signature of a human acceptance, and the
 *    relaxation of a boundary of the permissions or of the isolation. The
 *    four are refused by the code and not only by the text of the file, so
 *    that a file that is edited by mistake does not hand a decision of the
 *    owner to the machine.
 * 3. **Every decision leaves a trace.** The trace says what was decided,
 *    which entry of the list it rests on, and where the run stopped. The
 *    trace is written into the ledger of the run, so that a reader of the
 *    round sees the judgement and not only its effect.
 */

import { existsSync, readFileSync } from "node:fs";

/**
 * The situations the machine may be asked about.
 *
 * The list names them in words; the code names them in symbols. The two
 * are tied together by the keyword of the list (see {@link SITUATION_KEYWORD}),
 * so that a list whose wording changed does not decide anything any more:
 * the situation is not found any more, and the run stops and asks.
 */
export type SelfDecisionKind =
  | "next_dispatch_direction"
  | "budget_sufficiency"
  | "unknown_dispatch_result"
  | "rework_scope"
  | "business_goal_change"
  | "risk_or_dependency_exception"
  | "human_acceptance_signature"
  | "isolation_boundary_relaxation";

/**
 * The keyword of the list that names each situation.
 *
 * The keyword is the **only** thing the code takes from the list. The
 * conditions of the two columns stay in the file: the code never reads them
 * as a rule, it only reads whether the situation is named at all and whether
 * the entry refuses to be decided.
 */
export const SITUATION_KEYWORD: Readonly<Record<SelfDecisionKind, string>> = Object.freeze({
  next_dispatch_direction: "派工方向",
  budget_sufficiency: "预算",
  unknown_dispatch_result: "未知",
  rework_scope: "返工",
  business_goal_change: "业务目标",
  risk_or_dependency_exception: "风险",
  human_acceptance_signature: "验收",
  isolation_boundary_relaxation: "隔离",
});

/**
 * The kinds that the machine never decides, whatever the list says.
 *
 * The four are the decisions of the owner: a change of the business goal
 * belongs to another round, the acceptance of a risk is the acceptance of
 * the owner, the signature of a human acceptance is the signature of the
 * owner, and the relaxation of a boundary is a change of the scope that
 * needs a written approval of the owner.
 */
export const NEVER_SELF_DECIDED_KINDS: readonly SelfDecisionKind[] = Object.freeze([
  "business_goal_change",
  "risk_or_dependency_exception",
  "human_acceptance_signature",
  "isolation_boundary_relaxation",
]);

/** One entry of the list of the owner. */
export interface SelfDecisionItem {
  /** The number of the entry (`编号`). */
  readonly id: string;
  /** The situation the entry names (`场景`). */
  readonly scenario: string;
  /** What the machine may decide on its own (`机器可以自己判`). */
  readonly mayDecide: string;
  /** When the machine has to stop and ask (`必须停并问人的条件`). */
  readonly mustAsk: string;
  /** Why the entry says so (`依据`). */
  readonly basis: string;
  /** Whether the entry refuses to be decided by the machine at all. */
  readonly neverSelfDecided: boolean;
}

/** The list of the owner, as the runtime reads it. */
export interface SelfDecisionList {
  /** The version of the list (`清单版本`). */
  readonly version: string;
  /** The state of the list (`状态`). */
  readonly status: string;
  /** The day the owner confirmed the list (`确认日期`), when it was confirmed. */
  readonly confirmedOn: string | null;
  /** Where the confirmation comes from (`确认来源`), when it is written down. */
  readonly confirmationSource: string | null;
  /** The entries of the list. */
  readonly items: readonly SelfDecisionItem[];
}

/** What one decision of the machine says. */
export type SelfDecisionOutcome =
  /** The machine decided on its own. */
  | "self_decided"
  /** The machine stopped and asks the owner. */
  | "must_ask_human"
  /** The situation is one the machine never decides. */
  | "never_self_decided"
  /**
   * The list is not there, or the owner has not confirmed it.
   *
   * The runtime then behaves exactly as it behaved before the wiring: the
   * list is only read when the owner confirmed it, and a run that has no
   * confirmed list changes not one word of its behaviour.
   */
  | "not_consulted";

/** The trace of one decision. */
export interface SelfDecisionTrace {
  /** The situation the decision was about. */
  readonly kind: SelfDecisionKind;
  /** The entry of the list the decision rests on. */
  readonly itemId: string;
  /** The situation as the list names it. */
  readonly scenario: string;
  /** What the decision was. */
  readonly outcome: SelfDecisionOutcome;
  /** What the machine decided, or what it did not decide. */
  readonly decided: string;
  /** The entry of the list and its basis. */
  readonly basis: string;
  /** Where the run stopped. */
  readonly stoppedAt: string;
  /** Why the decision was what it was. */
  readonly reason: string;
}

/** The result of one consultation of the list. */
export interface SelfDecisionVerdict {
  readonly outcome: SelfDecisionOutcome;
  /** The entry of the list, when the situation was found in it. */
  readonly item: SelfDecisionItem | null;
  /** The trace of the decision, when the list was consulted. */
  readonly trace: SelfDecisionTrace | null;
  /** Why the decision was what it was. */
  readonly reason: string;
}

/** What the host asks the list about. */
export interface SelfDecisionRequest {
  /** The situation the host is about. */
  readonly kind: SelfDecisionKind;
  /**
   * Whether the conditions of the entry hold.
   *
   * The host reads the facts it knows and answers this question. The
   * conditions of the entry are words, and the host cannot read words: it
   * therefore answers with the facts it can check, and every condition it
   * cannot check is a condition that stops the run and asks the owner.
   */
  readonly conditionsHold: boolean;
  /** What the machine would do when it decides on its own. */
  readonly action: string;
  /** Where the run is when the decision is taken. */
  readonly stoppedAt: string;
  /** The question the owner has to answer when the run stops. */
  readonly question?: string;
}

/**
 * Read the list of the owner.
 *
 * A file that cannot be read, that is not JSON, or that does not carry the
 * shape of the list grants nothing: the runtime then behaves as if the
 * owner had never confirmed a list.
 */
export function loadSelfDecisionList(path: string): SelfDecisionList | null {
  if (typeof path !== "string" || path.trim() === "") return null;
  if (!existsSync(path)) return null;
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  return parseSelfDecisionList(raw);
}

/**
 * Read the list out of its text.
 *
 * The whole file is read: one entry that is broken refuses the whole list,
 * because a list that keeps the readable part of a broken file would decide
 * more than the owner wrote down.
 */
export function parseSelfDecisionList(raw: string | null): SelfDecisionList | null {
  if (raw === null || raw.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const version = record["清单版本"];
  const status = record["状态"];
  const entries = record["条目"];
  if (typeof version !== "string" || version.trim() === "") return null;
  if (typeof status !== "string" || status.trim() === "") return null;
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const items: SelfDecisionItem[] = [];
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
    const item = entry as Record<string, unknown>;
    const id = item["编号"];
    const scenario = item["场景"];
    const mayDecide = item["机器可以自己判"];
    const mustAsk = item["必须停并问人的条件"];
    const basis = item["依据"];
    if (typeof id !== "string" || id.trim() === "") return null;
    if (typeof scenario !== "string" || scenario.trim() === "") return null;
    if (typeof mayDecide !== "string" || mayDecide.trim() === "") return null;
    if (typeof mustAsk !== "string" || mustAsk.trim() === "") return null;
    items.push({
      id: id.trim(),
      scenario: scenario.trim(),
      mayDecide: mayDecide.trim(),
      mustAsk: mustAsk.trim(),
      basis: typeof basis === "string" ? basis.trim() : "",
      // The entry that says that it is not decided by the machine is read
      // from the text of the entry itself: "不自判" is the word of the
      // owner for it.
      neverSelfDecided: mayDecide.includes("不自判"),
    });
  }
  const confirmedOn = record["确认日期"];
  const confirmationSource = record["确认来源"];
  return {
    version: version.trim(),
    status: status.trim(),
    confirmedOn: typeof confirmedOn === "string" && confirmedOn.trim() !== "" ? confirmedOn.trim() : null,
    confirmationSource:
      typeof confirmationSource === "string" && confirmationSource.trim() !== "" ? confirmationSource.trim() : null,
    items,
  };
}

/**
 * Whether the owner confirmed the list.
 *
 * A list that is not confirmed is not read by the runtime: the wiring is
 * there, and it changes nothing until the owner confirms the list.
 */
export function isSelfDecisionListConfirmed(list: SelfDecisionList | null): boolean {
  if (list === null) return false;
  if (!list.status.includes("已确认")) return false;
  return list.confirmedOn !== null;
}

/**
 * The entry of the list that names a situation.
 *
 * The situation is found by the keyword of the list. A list that does not
 * name the situation any more does not decide it: the run stops and asks.
 */
export function selfDecisionItemOf(
  list: SelfDecisionList,
  kind: SelfDecisionKind,
): SelfDecisionItem | null {
  const keyword = SITUATION_KEYWORD[kind];
  const found = list.items.find((item) => item.scenario.includes(keyword));
  return found ?? null;
}

/**
 * Ask the list about one situation.
 *
 * The order of the rules is the order of the safety:
 *
 * 1. the four kinds that the machine never decides are refused first, and
 *    they are refused whatever the file says;
 * 2. a list that is not there, or that the owner has not confirmed, is not
 *    consulted at all: the caller keeps the behaviour it had;
 * 3. a situation that the list does not name stops the run and asks the
 *    owner;
 * 4. an entry that refuses to be decided stops the run and asks the owner;
 * 5. an entry whose conditions the host cannot confirm stops the run and
 *    asks the owner;
 * 6. only then does the machine decide, and it leaves a trace.
 */
export function decideSelfDecision(
  list: SelfDecisionList | null,
  request: SelfDecisionRequest,
): SelfDecisionVerdict {
  if (NEVER_SELF_DECIDED_KINDS.includes(request.kind)) {
    const item = list === null ? null : selfDecisionItemOf(list, request.kind);
    const reason =
      "this kind of decision belongs to the owner: the machine never decides it, and the list of the owner says so as well";
    return {
      outcome: "never_self_decided",
      item,
      trace: {
        kind: request.kind,
        itemId: item?.id ?? "—",
        scenario: item?.scenario ?? "—",
        outcome: "never_self_decided",
        decided: request.action,
        basis: item?.basis ?? "",
        stoppedAt: request.stoppedAt,
        reason,
      },
      reason,
    };
  }
  if (!isSelfDecisionListConfirmed(list) || list === null) {
    return {
      outcome: "not_consulted",
      item: null,
      trace: null,
      reason: "the list of the owner is not confirmed, so the machine does not decide anything",
    };
  }
  const item = selfDecisionItemOf(list, request.kind);
  if (item === null) {
    const reason = `the list of the owner does not name this situation, so the run stops and asks the owner`;
    return {
      outcome: "must_ask_human",
      item: null,
      trace: {
        kind: request.kind,
        itemId: "—",
        scenario: "—",
        outcome: "must_ask_human",
        decided: request.action,
        basis: "",
        stoppedAt: request.stoppedAt,
        reason,
      },
      reason,
    };
  }
  if (item.neverSelfDecided) {
    const reason = `the entry ${item.id} of the list of the owner says that this situation is not decided by the machine`;
    return {
      outcome: "never_self_decided",
      item,
      trace: {
        kind: request.kind,
        itemId: item.id,
        scenario: item.scenario,
        outcome: "never_self_decided",
        decided: request.action,
        basis: item.basis,
        stoppedAt: request.stoppedAt,
        reason,
      },
      reason,
    };
  }
  if (!request.conditionsHold) {
    const reason = `the conditions of the entry ${item.id} do not hold, so the run stops and asks the owner`;
    return {
      outcome: "must_ask_human",
      item,
      trace: {
        kind: request.kind,
        itemId: item.id,
        scenario: item.scenario,
        outcome: "must_ask_human",
        decided: request.action,
        basis: item.basis,
        stoppedAt: request.stoppedAt,
        reason,
      },
      reason,
    };
  }
  const reason = `the entry ${item.id} of the list of the owner allows the machine to decide this`;
  return {
    outcome: "self_decided",
    item,
    trace: {
      kind: request.kind,
      itemId: item.id,
      scenario: item.scenario,
      outcome: "self_decided",
      decided: request.action,
      basis: item.basis,
      stoppedAt: request.stoppedAt,
      reason,
    },
    reason,
  };
}
