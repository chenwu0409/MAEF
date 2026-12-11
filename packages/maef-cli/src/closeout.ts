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
 *
 * The items of the list of what the round has to prove are judged into
 * **three buckets**:
 *
 * 1. **取到** (`obtained`) — the round really produced the reading. A
 *    reading that failed was still taken, so it is `obtained` too.
 * 2. **本地可证** (`locally_provable`) — the round did not take the
 *    reading, but a local test on this machine can prove it. It stays
 *    owed, and it names the local test that proves it.
 * 3. **明确不可取** (`not_obtainable`) — the reading cannot be taken
 *    here at all: it needs something this machine does not have (a
 *    sandbox, a vendor call that is not permitted, a decision only the
 *    owner can make). It is not owed any more: it becomes a **已知边界**
 *    and stops occupying "待修".
 *
 * The three buckets are the point of the closeout, so they are printed,
 * not only carried in a field.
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

/**
 * The bucket an item of the list of what the round has to prove falls into.
 *
 * - `obtained` — the round really produced the reading. A reading that
 *   failed was still taken.
 * - `locally_provable` — the round did not take the reading, but a local
 *   test on this machine can prove it. It stays owed.
 * - `not_obtainable` — the reading cannot be taken here at all. It is not
 *   owed any more: it becomes a known boundary.
 */
export type ChecklistBucket = "obtained" | "locally_provable" | "not_obtainable";

/** Where one item of the list stands, and why it stands there. */
export interface ChecklistDisposition {
  /** The bucket the item falls into. */
  readonly bucket: ChecklistBucket;
  /**
   * Why the item is in this bucket.
   *
   * It is required for `not_obtainable`, and it is the plain statement
   * that nobody named a local test when the item is `locally_provable`
   * and names none.
   */
  readonly reason: string | null;
  /** The local test that proves the item, when the item is locally provable. */
  readonly local_test: string | null;
  /**
   * The entry of the registry of the real rounds that says so.
   *
   * It is the finding that closes the item, and it is the finding that
   * turns the item into a known boundary.
   */
  readonly finding_id: string | null;
}

/** How many items of the list fall into each bucket. */
export interface ChecklistBucketCounts {
  readonly obtained: number;
  readonly locally_provable: number;
  readonly not_obtainable: number;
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
  /** The bucket the item falls into. */
  readonly disposition: ChecklistDisposition;
}

/** One item that is not owed any more: a known boundary. */
export interface KnownBoundary {
  /** The number of the item of the list, when it carries one. */
  readonly id: string | null;
  /** The entry the item lands in, when the round is registered. */
  readonly finding_id: string | null;
  /** Why the reading cannot be obtained here. */
  readonly reason: string;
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
  /** How many items of the list fall into each of the three buckets. */
  readonly buckets: ChecklistBucketCounts;
  /** The items that are not owed any more. */
  readonly known_boundaries: readonly KnownBoundary[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** The strings of a list of a JSON file, when it is a list of strings. */
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/** One finding of the registry of the real rounds. */
interface RegistryFinding {
  readonly id: string;
  readonly kind: string;
  readonly test: string | null;
  readonly test_name: string | null;
  readonly file: string | null;
  readonly contains: string | null;
  readonly command: string | null;
  readonly note: string | null;
}

/** Where one item of the list of a registered round goes. */
interface RegistryHome {
  readonly item: string;
  readonly id: string;
  readonly related: readonly string[];
  readonly note: string | null;
}

/** One round of the registry of the real rounds. */
interface RegistryRound {
  readonly id: string;
  readonly date: string;
  /** The round this entry ran as, when the round carries another name. */
  readonly ran_as: string;
  readonly checklist: readonly string[];
  readonly checklist_homes: readonly RegistryHome[];
  readonly findings: readonly RegistryFinding[];
}

/** The findings of one round of the registry, read without judging them. */
function registryFindings(value: unknown): RegistryFinding[] {
  if (!Array.isArray(value)) return [];
  const findings: RegistryFinding[] = [];
  for (const raw of value) {
    const record = asRecord(raw);
    const id = asString(record["id"]);
    if (id === null) continue;
    findings.push({
      id,
      kind: asString(record["kind"]) ?? "",
      test: asString(record["test"]),
      test_name: asString(record["test_name"]),
      file: asString(record["file"]),
      contains: asString(record["contains"]),
      command: asString(record["command"]),
      note: asString(record["note"]),
    });
  }
  return findings;
}

/** The homes of one round of the registry, read without judging them. */
function registryHomes(value: unknown): RegistryHome[] {
  if (!Array.isArray(value)) return [];
  const homes: RegistryHome[] = [];
  for (const raw of value) {
    const record = asRecord(raw);
    const item = asString(record["item"]);
    const id = asString(record["id"]);
    if (item === null || id === null) continue;
    homes.push({
      item,
      id,
      related: stringList(record["related"]),
      note: asString(record["note"]),
    });
  }
  return homes;
}

/**
 * The rounds of the registry of the real rounds, read without judging them.
 *
 * The registry is the place where every round says where its list goes and
 * where every finding says how it can be closed: a local test, a local
 * check, a local command, or the plain statement that only a real round can
 * verify it. It is read only: the closeout writes nothing into it.
 */
export function readRealRoundRegistry(installRoot: string): RegistryRound[] {
  const file = realRoundRegistryFile(installRoot);
  if (!existsSync(file)) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  const rounds = asRecord(parsed)["rounds"];
  if (!Array.isArray(rounds)) return [];
  const result: RegistryRound[] = [];
  for (const raw of rounds) {
    const record = asRecord(raw);
    const id = asString(record["id"]);
    if (id === null) continue;
    result.push({
      id,
      date: asString(record["date"]) ?? "",
      ran_as: asString(record["ran_as"]) ?? "",
      checklist: stringList(record["verification_checklist"]),
      checklist_homes: registryHomes(record["checklist_homes"]),
      findings: registryFindings(record["findings"]),
    });
  }
  return result;
}

/**
 * Whether the home of an item of a round is the home of this item.
 *
 * The registry keeps a short prefix of the item, and the prefix ends where
 * the words of the item go on, so the prefix has to end on a boundary of a
 * word: `B2` is the home of `B2 的读数`, and it is not the home of `B2x`.
 */
function homeMatchesItem(homeItem: string, item: string): boolean {
  const head = homeItem.trim();
  const text = item.trim();
  if (head === "" || text === "") return false;
  if (!text.startsWith(head)) return false;
  const next = text.slice(head.length, head.length + 1);
  return next === "" || !/[A-Za-z0-9]/.test(next);
}

/**
 * Whether two items of a list are the same item, seen from either side.
 *
 * The registry keeps a copy of the list of the round, and the copy and the
 * list of the task book are not always cut at the same place, so the two
 * are the same item when one of them starts the other.
 */
function sameItem(left: string, right: string): boolean {
  const a = left.trim();
  const b = right.trim();
  if (a === "" || b === "") return false;
  if (a === b) return true;
  if (a.startsWith(b)) return true;
  if (b.startsWith(a)) return true;
  return false;
}

/**
 * The round of the registry that this round is.
 *
 * The registry names the rounds by their own ids and not by the run id of
 * the round, so the round is found by the list it carries: the round whose
 * list is this list is the round of this round. When two entries carry the
 * same list, the later one is the round of this round: the registry keeps
 * the rounds in the order they were opened.
 */
function matchRegistryRound(
  rounds: readonly RegistryRound[],
  runId: string | null,
  items: readonly string[],
): RegistryRound | null {
  if (runId !== null) {
    for (const round of rounds) {
      if (round.id === runId || round.ran_as === runId) return round;
    }
  }
  let best: RegistryRound | null = null;
  let bestScore = 0;
  for (const round of rounds) {
    let score = 0;
    for (const item of items) {
      if (round.checklist.some((entry) => sameItem(entry, item))) score += 2;
      else if (round.checklist_homes.some((home) => homeMatchesItem(home.item, item))) score += 1;
    }
    if (score >= bestScore) {
      bestScore = score;
      best = round;
    }
  }
  return bestScore > 0 ? best : null;
}

/** The home of one item of the list, when the round is registered. */
function homeOfItem(round: RegistryRound | null, item: string): RegistryHome | null {
  if (round === null) return null;
  let best: RegistryHome | null = null;
  for (const home of round.checklist_homes) {
    if (!homeMatchesItem(home.item, item)) continue;
    if (best === null || home.item.trim().length > best.item.trim().length) best = home;
  }
  return best;
}

/** The findings that the home of an item names. */
function findingsOfHome(round: RegistryRound | null, home: RegistryHome | null): RegistryFinding[] {
  if (round === null || home === null) return [];
  const ids = new Set<string>([home.id, ...home.related]);
  return round.findings.filter((finding) => ids.has(finding.id));
}

/**
 * The bucket of one item of the list, and the reason of that bucket.
 *
 * A reading that the round really took is `obtained`, whether it passed or
 * failed: a reading that failed was still taken.
 *
 * A reading that the round did not take is judged by what the item itself
 * declares, and the declaration is read out of the registry of the real
 * rounds: the home of the item names the findings that close it, and a
 * finding that names a local test, a local check or a local command makes
 * the item **locally provable** (it stays owed, and the local test is
 * named). A finding that says that only a real round can verify it, and
 * says why, makes the item **not obtainable** (it is not owed any more: it
 * becomes a known boundary).
 *
 * An item that declares neither is **locally provable** with no local test
 * named, and the closeout says plainly that nobody named one: it is never
 * released into the third bucket without a reason, and it is never given a
 * local test that nobody wrote.
 */
function judgeItem(
  verdict: ChecklistReading["verdict"],
  findings: readonly RegistryFinding[],
): ChecklistDisposition {
  if (verdict !== "not_taken") {
    return { bucket: "obtained", reason: null, local_test: null, finding_id: null };
  }
  const test = findings.find((finding) => finding.kind === "local_test" && finding.test !== null && finding.test_name !== null);
  if (test !== undefined) {
    return {
      bucket: "locally_provable",
      reason: null,
      local_test: `${test.test} › ${test.test_name}`,
      finding_id: test.id,
    };
  }
  const check = findings.find((finding) => finding.kind === "local_check" && finding.file !== null);
  if (check !== undefined) {
    return {
      bucket: "locally_provable",
      reason: null,
      local_test: `${check.file} contains ${check.contains ?? ""}`.trim(),
      finding_id: check.id,
    };
  }
  const command = findings.find((finding) => finding.kind === "local_command" && finding.command !== null);
  if (command !== undefined) {
    return {
      bucket: "locally_provable",
      reason: null,
      local_test: command.command,
      finding_id: command.id,
    };
  }
  const pending = findings.find((finding) => finding.kind === "local_test_pending");
  if (pending !== undefined) {
    return {
      bucket: "locally_provable",
      reason: pending.note ?? "本地用例还欠着，关闭路径没有写下来",
      local_test: null,
      finding_id: pending.id,
    };
  }
  const onlyRealRound = findings.find((finding) => finding.kind === "only_real_round" && finding.note !== null);
  if (onlyRealRound !== undefined) {
    return {
      bucket: "not_obtainable",
      reason: onlyRealRound.note,
      local_test: null,
      finding_id: onlyRealRound.id,
    };
  }
  return {
    bucket: "locally_provable",
    reason: "没有人指明本地用例，也没有写明为什么取不到",
    local_test: null,
    finding_id: null,
  };
}

/**
 * The number of an item of the list, when the item carries one.
 *
 * Two shapes are read. The first is the number at the head of the item
 * (`A1 第一次读数`). The second is the number of the acceptance entry the
 * item lands in, which the list of a Chinese round writes inside the item
 * itself (`……（归宿 `AC-223`）`): the round of the framework writes its
 * list that way, so a report that names the acceptance entry in its
 * evidence has to be recognised as covering the item.
 */
function idOfItem(item: string): string | null {
  const text = item.trim();
  const match = /^([A-Za-z]{1,4}[-_]?\d{1,4})\b/.exec(text);
  if (match !== null) return match[1]!;
  const home = /归宿\s*[「『"'`]?\s*`?([A-Za-z]{1,4}[-_]?\d{1,4})`?/.exec(text);
  return home === null ? null : home[1]!;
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
    if (id !== null) {
      if (text === id || text.startsWith(`${id} `) || text.startsWith(`${id}：`) || text.startsWith(`${id}:`)) {
        return true;
      }
      // The number may sit inside the sentence of the evidence
      // (`归宿 AC-223：形状句随首条消息送达`): that is a naming too, as
      // long as it is not the prefix of a longer number.
      const at = text.indexOf(id);
      if (at >= 0) {
        const after = text.slice(at + id.length);
        if (after === "" || !/[0-9]/.test(after[0]!)) return true;
      }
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
      buckets: { obtained: 0, locally_provable: 0, not_obtainable: 0 },
      known_boundaries: [],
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
  const checklistItems = checklistItemsOf(spec.materials.task_input);
  const registry = matchRegistryRound(
    readRealRoundRegistry(paths.installRoot),
    roundId,
    checklistItems,
  );
  const checklist = readChecklist(checklistItems, paths.dbFile, evidence, registry);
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
    buckets: countBuckets(checklist),
    known_boundaries: knownBoundariesOf(checklist),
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
 * The list of what the round has to prove, read out of the task book.
 *
 * The list is frozen with the materials of the round, so the closeout reads
 * the same list that the round was asked to prove.
 */
function checklistItemsOf(taskInputFile: string): string[] {
  try {
    return readVerificationChecklist(readFileSync(taskInputFile, "utf8"));
  } catch {
    return [];
  }
}

/**
 * The list of what the round has to prove, with the reading of every item.
 *
 * The reading of every item is taken out of the evidence of the reports:
 * an item that a report covered and that the runtime confirms is
 * `passed`, an item that a report covered and that the runtime contradicts
 * is `failed`, and an item that nobody covered is `not_taken`.
 *
 * Every item is then judged into one of the three buckets. The judgement
 * reads the **declaration** of the item out of the registry of the real
 * rounds: the home of the item names the findings that close it, and a
 * finding says how it is closed — with a local test, with a local check,
 * with a local command, or with the plain statement that only a real round
 * can verify it and why.
 */
function readChecklist(
  items: readonly string[],
  dbFile: string,
  evidence: ReturnType<typeof readRoundEvidence>,
  registry: RegistryRound | null,
): ChecklistReading[] {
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
    const home = homeOfItem(registry, item);
    const disposition = judgeItem(verdict, findingsOfHome(registry, home));
    result.push({
      id,
      item: item.length > 300 ? `${item.slice(0, 300)}…` : item,
      verdict,
      evidence: commands,
      home: home === null ? null : home.id,
      disposition,
    });
  }
  return result;
}

/** How many items of the list fall into each of the three buckets. */
function countBuckets(checklist: readonly ChecklistReading[]): ChecklistBucketCounts {
  let obtained = 0;
  let locallyProvable = 0;
  let notObtainable = 0;
  for (const item of checklist) {
    if (item.disposition.bucket === "obtained") obtained += 1;
    else if (item.disposition.bucket === "locally_provable") locallyProvable += 1;
    else notObtainable += 1;
  }
  return { obtained, locally_provable: locallyProvable, not_obtainable: notObtainable };
}

/**
 * The items that are not owed any more: the known boundaries.
 *
 * A known boundary is an item that cannot be read here at all: it needs
 * something this machine does not have. It stops occupying "待修", and the
 * closeout says so out loud. The closeout **prints** it and writes it
 * nowhere: no ledger of the round is touched by the reading.
 */
function knownBoundariesOf(checklist: readonly ChecklistReading[]): KnownBoundary[] {
  const boundaries: KnownBoundary[] = [];
  for (const item of checklist) {
    if (item.disposition.bucket !== "not_obtainable") continue;
    boundaries.push({
      id: item.id,
      finding_id: item.home,
      reason: item.disposition.reason ?? "没有写明为什么取不到",
    });
  }
  return boundaries;
}

/** The Chinese name of a bucket. */
function labelOfBucket(bucket: ChecklistBucket): string {
  if (bucket === "obtained") return "取到";
  if (bucket === "locally_provable") return "本地可证";
  return "明确不可取";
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
    // The three buckets are the point of the closeout, so they are printed.
    lines.push(
      `三桶判定：取到 ${closeout.buckets.obtained}；本地可证 ${closeout.buckets.locally_provable}；明确不可取 ${closeout.buckets.not_obtainable}。`,
    );
    for (const item of closeout.checklist) {
      const bucket = item.disposition.bucket;
      if (bucket === "obtained") continue;
      const detail =
        bucket === "locally_provable"
          ? item.disposition.local_test !== null
            ? `本地用例：${item.disposition.local_test}`
            : item.disposition.reason ?? "没有人指明本地用例"
          : item.disposition.reason ?? "没有写明为什么取不到";
      lines.push(`  ${item.id ?? "（无编号）"} ${labelOfBucket(bucket)}：${detail}`);
    }
  }
  if (closeout.known_boundaries.length > 0) {
    lines.push("已知边界（当场转成已知边界，不再欠修）：");
    for (const boundary of closeout.known_boundaries) {
      lines.push(
        `  ${boundary.id ?? "（无编号）"}${boundary.finding_id === null ? "" : `（${boundary.finding_id}）`}：${boundary.reason}`,
      );
    }
  }
  lines.push("人工验收由负责人给出，本命令不代签。");
  return `${lines.join("\n")}\n`;
}

/** The file of the ledger of the real rounds of this installation. */
export function realRoundRegistryFile(installRoot: string): string {
  return join(installRoot, ".sop", "real-round-registry.json");
}
