/**
 * The reading of the ledger by task, not by volume.
 *
 * The ledger of this project is about one megabyte, the status document
 * about four hundred kilobytes and the risk document about five hundred.
 * A Build session that reads them whole spends its window on history that
 * its current task does not need, and the cost of that reading is the
 * reason the session is compacted.
 *
 * This module is the fixed reader that answers the narrow question: what
 * does the current task need to know, and where does that come from. It
 * reads the files by slices, never as a whole, and it names the source and
 * the version of every piece it returns, so that a later reading can tell
 * whether the fact is still the same one.
 *
 * It reads only. It changes no task, no document and no grant.
 */

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ContextPayloadSummary } from "./context-payload.js";

/** Where a fact came from, and which version of it was read. */
export interface SourceRef {
  /** The path of the file, relative to the project. */
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface AcEntry {
  readonly ac_id: string;
  /** The text of the acceptance entry, as the requirements document words it. */
  readonly text: string;
  readonly source: SourceRef;
}

export interface RiskEntry {
  readonly risk_id: string;
  /** The first part of the row of the risk document, cut short on purpose. */
  readonly summary: string;
  /** `owner_decision`, `rule_closed` or `fix_owed`, when the triage names it. */
  readonly triage: string | null;
  /** What the triage recorded as the decision of the owner. */
  readonly triage_decision: string | null;
  readonly triage_registered_on: string | null;
  readonly risk_source: SourceRef;
  readonly triage_source: SourceRef | null;
}

export interface TaskEntry {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly verification: string;
  readonly ac_ids: readonly string[];
  readonly depends_on: readonly string[];
  readonly owner: string | null;
  /** The next action, bounded. `next_action_full_chars` is the length in the ledger. */
  readonly next_action: string | null;
  readonly next_action_full_chars: number;
  readonly next_action_truncated: boolean;
  /** The status note, bounded. `status_note_full_chars` is the length in the ledger. */
  readonly status_note: string | null;
  readonly status_note_full_chars: number;
  readonly status_note_truncated: boolean;
  readonly implementation: readonly string[];
  readonly tests: readonly string[];
  readonly evidence: readonly string[];
  readonly source: SourceRef;
}

export interface BuildContext {
  /** True means that the reading succeeded, never that a task is accepted. */
  readonly ok: boolean;
  readonly problem:
    | "missing_ledger"
    | "unreadable_ledger"
    | "task_not_found"
    | "ac_not_found"
    | null;
  readonly project_dir: string;
  readonly task: TaskEntry | null;
  /** The tasks that carry the acceptance entry, when the read was by AC. */
  readonly tasks_with_ac: readonly string[];
  readonly acs: readonly AcEntry[];
  readonly risks: readonly RiskEntry[];
  readonly state: {
    readonly target_stage: string | null;
    readonly last_sync_stage: string | null;
    readonly last_sync_at: string | null;
    readonly last_sync_fingerprint: string | null;
    readonly source: SourceRef | null;
  };
  /** The heading of the newest dated section of the status document. */
  readonly status_heading: string | null;
  /**
   * The payload of the window, when the caller named a session.
   *
   * It is a reading of the window, not an acceptance of the work: it tells
   * the caller how full the window is and what to do at that level.
   */
  readonly payload: ContextPayloadSummary | null;
  readonly sources: readonly SourceRef[];
  readonly note: string;
}

interface RawTask {
  readonly id?: unknown;
  readonly title?: unknown;
  readonly status?: unknown;
  readonly verification?: unknown;
  readonly ac_ids?: unknown;
  readonly depends_on?: unknown;
  readonly owner?: unknown;
  readonly next_action?: unknown;
  readonly status_note?: unknown;
  readonly implementation?: unknown;
  readonly tests?: unknown;
  readonly evidence?: unknown;
}

const TASK_LEDGER = ".sop/tasks.json";
const REQUIREMENTS = ".sop/docs/requirements.md";
const RISK_DOCUMENT = ".sop/docs/risk.md";
const RISK_TRIAGE = ".sop/docs/risk-triage.md";
const STATE = ".sop/state.json";
const STATUS_DOCUMENT = "docs/PROJECT_STATUS.md";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
}

/** The source of a file: its path, its size and its digest. */
function sourceOf(projectDir: string, relative: string): SourceRef | null {
  const file = join(projectDir, relative);
  try {
    const bytes = statSync(file).size;
    const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
    return { path: relative, bytes, sha256 };
  } catch {
    return null;
  }
}

function readText(projectDir: string, relative: string): string | null {
  try {
    return readFileSync(join(projectDir, relative), "utf8");
  } catch {
    return null;
  }
}

/** The cut of a long text, with a mark that it was cut. */
function cut(text: string, limit: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= limit ? flat : `${flat.slice(0, limit)}…`;
}

/**
 * The bound of a narrative field of a card.
 *
 * The narrative fields of a card grow without limit: the longest one in
 * this project is over thirty thousand characters, and a reader that
 * returns it whole returns a window that is larger than the task. The
 * bound keeps the beginning and the end of the field, because the notes
 * are appended at both ends — some rounds prepend their note, some append
 * it — and it says how much was left out and where the whole field is.
 */
export const NARRATIVE_LIMIT = 2000;

/** A narrative field, bounded, with the truth about its length. */
export interface BoundedNarrative {
  readonly text: string | null;
  readonly full_chars: number;
  readonly truncated: boolean;
}

/**
 * Bounds a narrative field, keeping its head and its tail.
 *
 * The head holds the decision that opened the card and the tail holds the
 * outcome that closed the last round. The middle is the history of the
 * rounds in between, and it is the part a continuation does not need.
 */
export function boundNarrative(value: string | null, limit: number = NARRATIVE_LIMIT): BoundedNarrative {
  if (value === null || value.length === 0) return { text: null, full_chars: 0, truncated: false };
  if (value.length <= limit) return { text: value, full_chars: value.length, truncated: false };
  const headLength = Math.floor(limit / 2);
  const tailLength = limit - headLength;
  const omitted = value.length - limit;
  const head = value.slice(0, headLength);
  const tail = value.slice(value.length - tailLength);
  const marker = `\n…（中段省略 ${omitted} 字；完整原文见账本该卡的此字段）…\n`;
  return {
    text: `${head}${marker}${tail}`,
    full_chars: value.length,
    truncated: true,
  };
}

/**
 * The text of an acceptance entry, in both of the shapes it has in the
 * requirements document: a row of a table, and a bullet with a bold id.
 */
export function extractAcText(document: string, acId: string): string | null {
  const lines = document.split(/\r?\n/);
  const tablePattern = new RegExp(`^\\|\\s*${acId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\|`);
  const bulletPattern = new RegExp(`^\\s*-\\s*\\*\\*${acId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\*\\*`);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (tablePattern.test(line)) return cut(line, 600);
    if (bulletPattern.test(line)) {
      // The bullet of an acceptance entry can run over several lines: it
      // ends where the next entry, the next heading or an empty line starts.
      const parts: string[] = [line.trim()];
      for (let next = index + 1; next < lines.length; next += 1) {
        const follow = lines[next]!;
        if (follow.trim() === "") break;
        if (/^\s*-\s*\*\*/.test(follow) || /^#{1,6}\s/.test(follow) || /^\|/.test(follow)) break;
        parts.push(follow.trim());
      }
      return cut(parts.join(" "), 900);
    }
  }
  return null;
}

/** The risks that the text of a card names. */
export function riskIdsIn(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\bR-[A-Z]+-\d+\b/g)) found.add(match[0]);
  return [...found].sort();
}

/** The row of a risk in the risk document. */
function riskRow(document: string, riskId: string): string | null {
  const pattern = new RegExp(`^\\|\\s*${riskId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\|`);
  for (const line of document.split(/\r?\n/)) {
    if (pattern.test(line)) return line;
  }
  return null;
}

/** The row of a risk in the triage ledger: its class and its decision. */
function triageRow(document: string, riskId: string): { triage: string; decision: string; registered_on: string } | null {
  const pattern = new RegExp(`^\\|\\s*${riskId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\|`);
  for (const line of document.split(/\r?\n/)) {
    if (!pattern.test(line)) continue;
    const cells = line.split("|").map((cell) => cell.trim()).filter((cell) => cell.length > 0);
    if (cells.length < 4) return null;
    return {
      triage: cells[1]!,
      decision: cut(cells[3]!, 300),
      registered_on: cells[4] ?? "",
    };
  }
  return null;
}

/** The heading of the newest dated section of the status document. */
function newestStatusHeading(document: string): string | null {
  for (const line of document.split(/\r?\n/)) {
    const match = /^##\s+(.+)$/.exec(line);
    if (match) return match[1]!.trim();
  }
  return null;
}

function taskEntry(raw: RawTask, source: SourceRef): TaskEntry {
  const note = boundNarrative(asString(raw.status_note));
  const next = boundNarrative(asString(raw.next_action));
  return {
    id: asString(raw.id) ?? "",
    title: asString(raw.title) ?? "",
    status: asString(raw.status) ?? "unknown",
    verification: asString(raw.verification) ?? "unknown",
    ac_ids: asStringArray(raw.ac_ids),
    depends_on: asStringArray(raw.depends_on),
    owner: asString(raw.owner),
    next_action: next.text,
    next_action_full_chars: next.full_chars,
    next_action_truncated: next.truncated,
    status_note: note.text,
    status_note_full_chars: note.full_chars,
    status_note_truncated: note.truncated,
    implementation: asStringArray(raw.implementation),
    tests: asStringArray(raw.tests),
    evidence: asStringArray(raw.evidence),
    source,
  };
}

/**
 * Reads the ledger by task or by acceptance entry.
 *
 * The reading is narrow on purpose: the card, the acceptance entries it
 * names, the risks its text names, the stage of the project and the
 * heading of the newest status section. Nothing else is read, and every
 * fact names its source and the digest of the file it came from.
 */
export function readBuildContext({
  projectDir,
  taskId,
  acId,
  payload,
}: {
  projectDir: string;
  taskId?: string;
  acId?: string;
  payload?: ContextPayloadSummary | null;
}): BuildContext {
  const sources: SourceRef[] = [];
  const ledgerSource = sourceOf(projectDir, TASK_LEDGER);
  if (ledgerSource !== null) sources.push(ledgerSource);
  const empty = (problem: BuildContext["problem"]): BuildContext => ({
    ok: false,
    problem,
    project_dir: projectDir,
    task: null,
    tasks_with_ac: [],
    acs: [],
    risks: [],
    state: {
      target_stage: null,
      last_sync_stage: null,
      last_sync_at: null,
      last_sync_fingerprint: null,
      source: null,
    },
    status_heading: null,
    payload: payload ?? null,
    sources,
    note: "没有取得任务的上下文；没有修改账本、授权档或任何文档。",
  });

  if (ledgerSource === null) return empty("missing_ledger");

  let ledger: Record<string, unknown>;
  try {
    ledger = asRecord(JSON.parse(readFileSync(join(projectDir, TASK_LEDGER), "utf8")));
  } catch {
    return empty("unreadable_ledger");
  }
  const rawTasks = Array.isArray(ledger["tasks"]) ? (ledger["tasks"] as RawTask[]) : [];

  let selected: TaskEntry | null = null;
  // The raw card, kept so that the risks are read from the whole text and
  // not from the bounded one: a risk named in the omitted middle is still
  // a risk of this card.
  let selectedRaw: RawTask | null = null;
  const tasksWithAc: string[] = [];
  if (taskId !== undefined) {
    const raw = rawTasks.find((task) => asString(task.id) === taskId);
    if (raw === undefined) return empty("task_not_found");
    selectedRaw = raw;
    selected = taskEntry(raw, ledgerSource);
  }
  if (acId !== undefined) {
    for (const raw of rawTasks) {
      if (!asStringArray(raw.ac_ids).includes(acId)) continue;
      tasksWithAc.push(asString(raw.id) ?? "");
      if (selected === null) {
        selectedRaw = raw;
        selected = taskEntry(raw, ledgerSource);
      }
    }
    if (taskId === undefined && selected === null) return empty("ac_not_found");
  }

  // The acceptance entries that the task names.
  const acs: AcEntry[] = [];
  const requirementsText = readText(projectDir, REQUIREMENTS);
  const requirementsSource = requirementsText === null ? null : sourceOf(projectDir, REQUIREMENTS);
  if (requirementsText !== null && requirementsSource !== null) sources.push(requirementsSource);
  for (const id of selected?.ac_ids ?? []) {
    if (requirementsText === null) break;
    const text = extractAcText(requirementsText, id);
    if (text === null) continue;
    acs.push({ ac_id: id, text, source: requirementsSource! });
  }

  // The risks that the card names, and the triage of each of them.
  const risks: RiskEntry[] = [];
  const riskText = readText(projectDir, RISK_DOCUMENT);
  const riskSource = riskText === null ? null : sourceOf(projectDir, RISK_DOCUMENT);
  const triageText = readText(projectDir, RISK_TRIAGE);
  const triageSource = triageText === null ? null : sourceOf(projectDir, RISK_TRIAGE);
  if (riskSource !== null) sources.push(riskSource);
  if (triageSource !== null) sources.push(triageSource);
  if (selected !== null && riskText !== null && riskSource !== null) {
    const cardText = [
      selected.title,
      asString(selectedRaw?.status_note) ?? "",
      asString(selectedRaw?.next_action) ?? "",
      selected.implementation.join(" "),
    ].join(" ");
    for (const id of riskIdsIn(cardText)) {
      const row = riskRow(riskText, id);
      if (row === null) continue;
      const triage = triageText === null ? null : triageRow(triageText, id);
      risks.push({
        risk_id: id,
        summary: cut(row.replace(/^\|/, "").split("|")[0]!, 300),
        triage: triage?.triage ?? null,
        triage_decision: triage?.decision ?? null,
        triage_registered_on: triage?.registered_on ?? null,
        risk_source: riskSource,
        triage_source: triageSource,
      });
    }
  }

  // The stage of the project.
  const stateText = readText(projectDir, STATE);
  const stateSource = stateText === null ? null : sourceOf(projectDir, STATE);
  if (stateSource !== null) sources.push(stateSource);
  let state: BuildContext["state"] = {
    target_stage: null,
    last_sync_stage: null,
    last_sync_at: null,
    last_sync_fingerprint: null,
    source: stateSource,
  };
  if (stateText !== null) {
    const raw = asRecord(JSON.parse(stateText));
    const sync = asRecord(raw["last_sync"]);
    state = {
      target_stage: asString(raw["target_stage"]),
      last_sync_stage: asString(sync["stage"]),
      last_sync_at: asString(sync["synced_at"]),
      last_sync_fingerprint: asString(sync["fingerprint"]),
      source: stateSource,
    };
  }

  const statusText = readText(projectDir, STATUS_DOCUMENT);
  const statusSource = statusText === null ? null : sourceOf(projectDir, STATUS_DOCUMENT);
  if (statusSource !== null) sources.push(statusSource);
  const statusHeading = statusText === null ? null : newestStatusHeading(statusText);

  return {
    ok: true,
    problem: null,
    project_dir: projectDir,
    task: selected,
    tasks_with_ac: tasksWithAc,
    acs,
    risks,
    state,
    status_heading: statusHeading,
    payload: payload ?? null,
    sources,
    note: "这是按任务切片的读取，不是账本的全量，也不是人工验收。",
  };
}
