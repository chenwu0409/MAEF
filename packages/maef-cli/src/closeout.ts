/**
 * The closeout of a round: every reading of the round, read once.
 *
 * The closeout of a round used to be a list of a dozen commands that the
 * host typed one after the other, and every one of them answered a
 * different part of the same question: what does this round actually
 * prove? The host read them, put them side by side, and wrote the result
 * down. That is mechanical, and it is done here by the program instead.
 *
 * The readings are **measurements**, not acceptances. The program never
 * writes "passed" for the acceptance of the owner: the reading of the
 * acceptance is always `not_verified`, because the acceptance is the
 * owner's own signature and a program that writes it down writes down a
 * permission that nobody gave.
 *
 * Every reading that the round did not produce is written as
 * `not_verified`, with the reason why. A missing reading is never
 * reported as a passed one.
 */

import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { readRoundSpec, resolveRoundPaths } from "../../maef-runner/dist/round-spec.js";
import { readVerificationChecklist } from "../../maef-runner/dist/prepare.js";
import { readRoundReport } from "../../maef-runner/dist/report.js";
import { readRoundEvidence } from "./round-evidence.js";
import { readRoundRequests } from "./round-requests.js";

/** How a reading stands. */
export type CloseoutVerdict = "read" | "not_verified";

/** One reading of the closeout. */
export interface CloseoutReading {
  /** The name of the reading. */
  readonly id: string;
  /** What the reading answers. */
  readonly title: string;
  readonly verdict: CloseoutVerdict;
  /** The reading itself, when there is one. */
  readonly data: unknown;
  /** Why there is no reading, when there is none. */
  readonly reason: string | null;
}

/** One item of the list of what the round has to prove. */
export interface ChecklistReading {
  /** The number of the item, when it carries one. */
  readonly id: string | null;
  /** The item itself, cut short. */
  readonly item: string;
  /** `passed`, `failed` or `not_taken`. */
  readonly verdict: "passed" | "failed" | "not_taken";
  /** The commands that the round ran for this item. */
  readonly evidence: readonly string[];
  /** Where the reading of this item lands, when the round is registered. */
  readonly home: string | null;
}

/** The whole closeout of a round. */
export interface RoundCloseout {
  readonly ok: boolean;
  readonly problem: "invalid_spec" | null;
  readonly round_id: string | null;
  readonly readings: readonly CloseoutReading[];
  readonly checklist: readonly ChecklistReading[];
  /** The readings that the round did not produce. */
  readonly not_verified: number;
  /** The acceptance of the owner: always `not_verified` here. */
  readonly owner_acceptance: "not_verified";
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** The number of an item of the list, when the item carries one. */
function idOfItem(item: string): string | null {
  const match = /^([A-Za-z]{1,4}[-_]?\d{1,4})\b/.exec(item.trim());
  return match === null ? null : match[1]!;
}

/**
 * Whether a piece of evidence covers the item of the list.
 *
 * The evidence of a report names what it covers. The name is either the
 * number of the item (`A1`) or the words of the item. Both are read; a
 * piece of evidence that names neither covers nothing.
 */
function coversItem(covers: readonly string[], id: string | null, item: string): boolean {
  const head = item.trim().slice(0, 24);
  return covers.some((cover) => {
    const text = cover.trim();
    if (text === "") return false;
    if (id !== null && (text === id || text.startsWith(`${id} `) || text.startsWith(`${id}：`) || text.startsWith(`${id}:`))) {
      return true;
    }
    return head !== "" && (text.includes(head) || head.includes(text));
  });
}

/** One piece of evidence that a report of the round wrote down. */
interface ReportEvidence {
  readonly role: string;
  readonly command: string;
  readonly covers: readonly string[];
}

/** The evidence of every report of the round, with what every piece covers. */
function readReportEvidence(dbFile: string): { ok: boolean; entries: ReportEvidence[]; reason: string | null } {
  if (!existsSync(dbFile)) {
    return { ok: false, entries: [], reason: "the ledger of the round is not there" };
  }
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbFile, { readOnly: true });
    const rows = db.prepare("SELECT role, body FROM work_loop_reports ORDER BY rowid").all() as {
      role: string;
      body: string;
    }[];
    const entries: ReportEvidence[] = [];
    for (const row of rows) {
      let body: unknown;
      try {
        body = JSON.parse(row.body);
      } catch {
        continue;
      }
      const evidence = asRecord(body)["test_evidence"];
      if (!Array.isArray(evidence)) continue;
      for (const raw of evidence) {
        const item = asRecord(raw);
        const command = asString(item["command"]);
        if (command === null) continue;
        const covers = Array.isArray(item["covers"])
          ? item["covers"].filter((entry): entry is string => typeof entry === "string")
          : [];
        entries.push({ role: String(row.role), command, covers });
      }
    }
    return { ok: true, entries, reason: null };
  } catch {
    return { ok: false, entries: [], reason: "the ledger of the round cannot be read" };
  } finally {
    db?.close();
  }
}

/**
 * The closeout of a round: the readings of the round, read once.
 *
 * The reader changes nothing: it reads the ledger, the database of the
 * instance and the frozen spec of the round, and it writes nothing down.
 */
export function readRoundCloseout(options: {
  readonly specFile: string;
  readonly runId?: string | undefined;
}): RoundCloseout {
  const readings: CloseoutReading[] = [];
  let roundId: string | null = null;
  let spec: ReturnType<typeof readRoundSpec>;
  let paths: ReturnType<typeof resolveRoundPaths>;
  try {
    spec = readRoundSpec(options.specFile);
    paths = resolveRoundPaths(spec);
    roundId = String(spec.run_id);
  } catch {
    return {
      ok: false,
      problem: "invalid_spec",
      round_id: null,
      readings: [],
      checklist: [],
      not_verified: 0,
      owner_acceptance: "not_verified",
    };
  }

  // 1. The state of the round.
  const report = readRoundReport({
    specFile: options.specFile,
    ...(options.runId === undefined ? {} : { runId: options.runId }),
  });
  const ledgerProblem = report.ok ? null : `the ledger of the round could not be read: ${report.problem ?? "unknown"}`;
  readings.push({
    id: "round_state",
    title: "the state of the round",
    verdict: report.ok ? "read" : "not_verified",
    data: {
      state: report.state,
      dispatches: report.dispatches,
      intents: report.intents,
      recovery: report.recovery,
    },
    reason: ledgerProblem,
  });

  // 2. The reports of the three roles.
  readings.push({
    id: "role_reports",
    title: "the reports of the three roles",
    verdict: report.ok ? "read" : "not_verified",
    data: report.reports,
    reason: ledgerProblem,
  });

  // 4. The claims of the roles against the calls of the runtime.
  const evidence = readRoundEvidence({ specFile: options.specFile });
  readings.push({
    id: "claims_against_calls",
    title: "the claims of the roles against the calls of the runtime",
    verdict: evidence.ok ? "read" : "not_verified",
    data: {
      claim_summary: evidence.claim_summary,
      call_summary: evidence.call_summary,
      capability_gaps: evidence.gaps.length,
      write_gaps: evidence.write_gaps.length,
    },
    reason: evidence.ok ? null : `the evidence of the round could not be read: ${evidence.problem ?? "unknown"}`,
  });

  // 3. The list of what the round has to prove, item by item.
  const checklist = readChecklist(spec.materials.task_input, paths.dbFile, evidence);
  readings.push({
    id: "verification_checklist",
    title: "the items of the list of what the round has to prove",
    verdict: checklist.length === 0 ? "not_verified" : "read",
    data: checklist,
    reason:
      checklist.length === 0
        ? "the round carries no item of the list of what it has to prove"
        : null,
  });

  // 5. The requests of the roles for the commands that are not granted.
  const requests = readRoundRequests({ specFile: options.specFile });
  readings.push({
    id: "command_requests",
    title: "the requests of the roles for the commands that are not granted",
    verdict: requests.ok ? "read" : "not_verified",
    data: requests.summary,
    reason: requests.ok ? null : `the requests of the round could not be read: ${requests.problem ?? "unknown"}`,
  });

  // 6. The narrowing of the write face and the writes that were refused.
  readings.push({
    id: "write_face",
    title: "the narrowing of the write face and the writes that were refused",
    verdict: "read",
    data: {
      declared_read_only: spec.read_only_write_faces ?? [],
      refused_writes: evidence.ok ? evidence.write_gaps : [],
    },
    reason: null,
  });

  // 7. The budget of the round.
  readings.push({
    id: "budget",
    title: "the budget of the round",
    verdict: report.budget === null ? "not_verified" : "read",
    data: report.budget,
    reason: report.budget === null ? "the budget of the round is not in the ledger" : null,
  });

  // 8. The calls that reached the vendor.
  const facts = readFactsOf(spec.materials.plan);
  readings.push({
    id: "vendor_calls",
    title: "the calls that reached the vendor",
    verdict: facts === null ? "not_verified" : "read",
    data: facts === null ? null : (facts["vendor_call_gate"] ?? null),
    reason:
      facts === null
        ? "the facts of the package are not there, so the gate of the vendor calls cannot be read"
        : null,
  });

  // 9. The pauses of the round and the effects that are still unknown.
  readings.push({
    id: "pauses_and_unknown_effects",
    title: "the pauses of the round and the effects that are still unknown",
    verdict: report.ok ? "read" : "not_verified",
    data: {
      recovery: report.recovery,
      unresolved_dispatches: report.dispatches.unresolved,
    },
    reason: ledgerProblem,
  });

  // 10. The acceptance of the owner. The program never writes it down.
  readings.push({
    id: "owner_acceptance",
    title: "the acceptance of the owner",
    verdict: "not_verified",
    data: null,
    reason: "the acceptance of the owner is the owner's own signature; the program does not write it down and does not replace it",
  });

  const notVerified = readings.filter((reading) => reading.verdict === "not_verified").length;
  return {
    ok: true,
    problem: null,
    round_id: roundId,
    readings,
    checklist,
    not_verified: notVerified,
    owner_acceptance: "not_verified",
  };
}

/** The facts of the package, read next to the execution plan of the round. */
function readFactsOf(planFile: string): Record<string, unknown> | null {
  const factsFile = join(dirname(planFile), "package-facts.json");
  try {
    const parsed: unknown = JSON.parse(readFileSync(factsFile, "utf8"));
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * The list of what the round has to prove, with the reading of every item.
 *
 * The list is read out of the task book that was frozen for the round, and
 * the reading of every item is taken out of the evidence of the reports:
 * an item that a report covered and that the runtime confirms is
 * `passed`, an item that a report covered and that the runtime contradicts
 * is `failed`, and an item that nobody covered is `not_taken`.
 */
function readChecklist(
  taskInputFile: string,
  dbFile: string,
  evidence: ReturnType<typeof readRoundEvidence>,
): ChecklistReading[] {
  let items: string[] = [];
  try {
    items = readVerificationChecklist(readFileSync(taskInputFile, "utf8"));
  } catch {
    return [];
  }
  if (items.length === 0) return [];
  const reports = readReportEvidence(dbFile);
  const result: ChecklistReading[] = [];
  for (const item of items) {
    const id = idOfItem(item);
    const covering = reports.entries.filter((entry) => coversItem(entry.covers, id, item));
    const commands = covering.map((entry) => `${entry.role}: ${entry.command}`);
    let verdict: ChecklistReading["verdict"] = "not_taken";
    if (covering.length > 0 && evidence.ok) {
      // A report that names the item is not a reading by itself: the
      // runtime has to show that the command ran. The claims of the roles
      // against the calls of the runtime are the reading.
      const verdicts = covering.map((entry) =>
        evidence.claims.find(
          (claim) => claim.role === entry.role && claim.command === entry.command,
        )?.verdict,
      );
      if (verdicts.includes("exit_mismatch")) verdict = "failed";
      else if (verdicts.includes("confirmed")) verdict = "passed";
    }
    result.push({
      id,
      item: item.length > 300 ? `${item.slice(0, 300)}…` : item,
      verdict,
      evidence: commands,
      home: null,
    });
  }
  return result;
}

/** A short human reading of the closeout. */
export function renderRoundCloseout(closeout: RoundCloseout): string {
  if (!closeout.ok) {
    return `收口读数未取得：${closeout.problem ?? "unknown"}。没有修改任何状态，也没有代签验收。\n`;
  }
  const lines: string[] = [];
  lines.push(`轮次 ${closeout.round_id}：读数 ${closeout.readings.length} 条，未取得 ${closeout.not_verified} 条。`);
  for (const reading of closeout.readings) {
    if (reading.verdict === "read") {
      lines.push(`  [已取得] ${reading.title}`);
    } else {
      lines.push(`  [未取得] ${reading.title}：${reading.reason ?? "未取得读数"}`);
    }
  }
  if (closeout.checklist.length > 0) {
    lines.push("要验清单逐条：");
    for (const item of closeout.checklist) {
      const label = item.verdict === "passed" ? "通过" : item.verdict === "failed" ? "不通过" : "未取证";
      lines.push(`  ${item.id ?? "（无编号）"} ${label}：${item.item}`);
    }
  }
  lines.push("人工验收由负责人给出，本命令不代签。");
  return `${lines.join("\n")}\n`;
}

/** The file of the ledger of the real rounds of this installation. */
export function realRoundRegistryFile(installRoot: string): string {
  return join(installRoot, ".sop", "real-round-registry.json");
}
