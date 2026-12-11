/**
 * The card of the ledger that a round is bound to.
 *
 * A round names one card of the ledger of its project. The card is not a
 * formality: it carries the acceptance entries of the round, and a round
 * that is bound to the card of another goal does the work of that other
 * goal instead of its own. That is what happened in run-65, where the
 * round ran the card `MEETUS-002` of a different goal because nobody
 * named a card and a default stood in for one.
 *
 * The check lives in the preparation phase, before any material is
 * frozen and before a session exists: the card has to be in the ledger of
 * **this** project, it has to be open, and it has to carry acceptance
 * entries. The task book states the binding, so that the roles know what
 * the round is about and what the round does not touch.
 */

import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** The card of the ledger that the round is bound to. */
export interface TaskBinding {
  /** The id of the card in the ledger. */
  readonly id: string;
  /** The title of the card. */
  readonly title: string;
  /** The status of the card in the ledger. */
  readonly status: string;
  /**
   * The acceptance entries of the **round**: the entries of the card that
   * this round delivers.
   *
   * The card of a task may carry more acceptance entries than one round
   * delivers (a card may hold a round of tests and a later round of
   * bookkeeping). The ledger says which entries belong to this round in
   * the column `round_acceptance_ac_ids`; when the column is absent, the
   * round is judged by every entry of the card.
   */
  readonly acceptance: readonly string[];
  /** The acceptance entries of the card, whatever the round delivers. */
  readonly cardAcceptance: readonly string[];
  /** Whether the card narrows the acceptance entries of this round. */
  readonly narrowed: boolean;
}

/** Why the round may not be bound to the card it names. */
export type TaskBindingProblem =
  | "task_ref_missing"
  | "task_ledger_unreadable"
  | "task_card_missing"
  | "task_card_closed"
  | "task_card_without_acceptance"
  | "task_acceptance_subset_invalid";

/** The result of the check of the binding of a round. */
export type TaskBindingResult =
  | { readonly ok: true; readonly binding: TaskBinding }
  | { readonly ok: false; readonly problem: TaskBindingProblem; readonly detail: string };

/** The statuses of a card that is closed: a closed card is not the card of a new round. */
const CLOSED_STATUSES = new Set(["done", "closed", "cancelled", "canceled", "abandoned"]);

/** The reference of the ledger when the asset of the framework names none. */
const DEFAULT_LEDGER_REFERENCE = ".sop/tasks.json";

/**
 * The ledger of the project, as the asset of the framework names it.
 *
 * The asset of the coding team baseline declares which file of the
 * project is the ledger of its tasks. The reference is read from the
 * asset when the asset can be read; a round whose framework root carries
 * no asset falls back to the convention of the repository.
 *
 * The rules of the **business project** come first: a project that
 * carries its own asset says where its own ledger is, and the asset of
 * the installation is only the fallback. The reference of a rule is
 * always resolved against the project of the business, never against the
 * installation.
 */
export function taskLedgerPath(projectDir: string, installRoot: string): string {
  for (const root of [projectDir, installRoot]) {
    const assetFile = join(root, "policies", "coding-team.json");
    if (!existsSync(assetFile)) continue;
    try {
      const asset = JSON.parse(readFileSync(assetFile, "utf8")) as Record<string, unknown>;
      const rules = Array.isArray(asset["project_rules"]) ? (asset["project_rules"] as unknown[]) : [];
      for (const rule of rules) {
        if (rule === null || typeof rule !== "object" || Array.isArray(rule)) continue;
        const entry = rule as Record<string, unknown>;
        if (entry["kind"] !== "task_ledger") continue;
        const reference = typeof entry["reference"] === "string" ? entry["reference"].trim() : "";
        if (reference === "") continue;
        return isAbsolute(reference) ? reference : join(projectDir, ...reference.split("/"));
      }
    } catch {
      // The asset that cannot be read is not the reason to refuse a round:
      // the next place is tried, and the convention of the repository is
      // the last one.
    }
  }
  return join(projectDir, ...DEFAULT_LEDGER_REFERENCE.split("/"));
}

/**
 * Read the card that the round names and check that it may be the card of
 * this round.
 *
 * The check is a check of facts, not of the goal of the round: the card is
 * in the ledger of the project, the card is open, and the card names the
 * acceptance entries that the round is judged by.
 */
export function readTaskBinding(projectDir: string, installRoot: string, taskRef: string): TaskBindingResult {
  const reference = taskRef.trim();
  if (reference === "") {
    return { ok: false, problem: "task_ref_missing", detail: "the round names no card of the ledger" };
  }
  const ledgerFile = taskLedgerPath(projectDir, installRoot);
  if (!existsSync(ledgerFile)) {
    return {
      ok: false,
      problem: "task_ledger_unreadable",
      detail: `the ledger of the project ${ledgerFile} does not exist`,
    };
  }
  let ledger: Record<string, unknown>;
  try {
    ledger = JSON.parse(readFileSync(ledgerFile, "utf8")) as Record<string, unknown>;
  } catch (error) {
    return {
      ok: false,
      problem: "task_ledger_unreadable",
      detail: `the ledger of the project ${ledgerFile} is not JSON: ${String((error as Error | undefined)?.message ?? error)}`,
    };
  }
  const tasks = Array.isArray(ledger["tasks"]) ? (ledger["tasks"] as unknown[]) : [];
  for (const task of tasks) {
    if (task === null || typeof task !== "object" || Array.isArray(task)) continue;
    const card = task as Record<string, unknown>;
    if (String(card["id"] ?? "") !== reference) continue;
    const status = String(card["status"] ?? "");
    const acceptance = Array.isArray(card["ac_ids"])
      ? (card["ac_ids"] as unknown[]).filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
      : [];
    if (CLOSED_STATUSES.has(status.trim().toLowerCase())) {
      return {
        ok: false,
        problem: "task_card_closed",
        detail: `the card ${reference} of the ledger is closed (${status})`,
      };
    }
    if (acceptance.length === 0) {
      return {
        ok: false,
        problem: "task_card_without_acceptance",
        detail: `the card ${reference} of the ledger names no acceptance entry`,
      };
    }
    // The column that names the acceptance entries of THIS round. A card
    // may hold more entries than one round delivers; the column says which
    // of them this round delivers. An entry of the column that the card
    // does not hold is a ledger that says two things at once, and a round
    // may not be judged by it.
    const subset = Array.isArray(card["round_acceptance_ac_ids"])
      ? (card["round_acceptance_ac_ids"] as unknown[]).filter(
          (entry): entry is string => typeof entry === "string" && entry.trim() !== "",
        )
      : [];
    const unknown = subset.filter((entry) => !acceptance.includes(entry));
    if (unknown.length > 0) {
      return {
        ok: false,
        problem: "task_acceptance_subset_invalid",
        detail:
          `the card ${reference} of the ledger names the acceptance entries ${unknown.join("、")} of this round, ` +
          `and the card does not hold them: the card holds ${acceptance.join("、")}`,
      };
    }
    const roundAcceptance = subset.length > 0 ? [...new Set(subset)] : [...acceptance];
    return {
      ok: true,
      binding: {
        id: reference,
        title: String(card["title"] ?? ""),
        status,
        acceptance: roundAcceptance,
        cardAcceptance: [...acceptance],
        narrowed: subset.length > 0 && roundAcceptance.length < acceptance.length,
      },
    };
  }
  return {
    ok: false,
    problem: "task_card_missing",
    detail: `the card ${reference} is not in the ledger ${ledgerFile} of the project`,
  };
}

/**
 * The text that binds the round to its card, written into the task book.
 *
 * The text says three things: which card the round is bound to, which
 * acceptance entries of that card the round is judged by, and that the
 * leftovers of the card are **not** the work of this round.
 */
export function taskBindingText(binding: TaskBinding): string {
  const acceptance = binding.acceptance.map((entry) => `\`${entry}\``).join("、");
  const remaining = binding.cardAcceptance.filter((entry) => !binding.acceptance.includes(entry));
  const lines = [
    `本轮任务卡：\`${binding.id}\`（${binding.title}；账本状态：${binding.status}）。`,
    `本轮验收条目：${acceptance}——取自该卡；宿主在准备阶段已核对该卡存在于本项目账本、处于未关闭状态并载有这些验收条目。`,
  ];
  if (remaining.length > 0) {
    lines.push(
      `本卡其余验收条目：${remaining.map((entry) => `\`${entry}\``).join("、")}——由账本卡片显式排除在本轮之外，`
        + `本轮不交付、不验收它们。`,
    );
  }
  lines.push(
    "本轮不处理该卡遗留项：该卡上除上述验收条目以外的内容——其余验收条目、该卡登记的实现／测试／证据清单、"
      + "以及该卡的历史状态与遗留问题——一律不在本轮范围内。本轮不得顺手处理它们，也不得据此扩大写面或命令面；"
      + "需要处理的，另开轮次并另绑任务卡。",
  );
  return lines.join("\n\n");
}
