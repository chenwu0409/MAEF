/**
 * The smallest useful efficiency statistics of a round.
 *
 * The numbers come from the evidence that a round already leaves behind:
 * the event ledger of the run and the files of the round. Nothing here
 * calls a model, polls a service or starts a process: the statistics are
 * a reading of what already happened.
 *
 * The rules of these numbers:
 *
 * - a phase without evidence is `unknown`, not zero;
 * - a phase whose evidence is partial says so instead of pretending that
 *   it measured the whole phase;
 * - the write times of files are a WRITE SPAN, not the time that a human
 *   or an assistant worked: nothing in the evidence says how long the
 *   work took;
 * - every phase names where its interval starts and where it ends, and
 *   names the phases it may lie inside of: the phases are not a partition
 *   of the wall clock, and they are not added up;
 * - the time of a dispatch that is in flight cannot be split into the time
 *   of the role and the time of the host that waits, because the ledger
 *   has no clock of the role: the split is named, not faked;
 * - the number of the dispatches is a number of the dispatches. It is not
 *   a number of tokens and it is not a number of the calls of a package.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** One phase of a round. */
export interface PhaseStat {
  readonly phase: string;
  /** False when the ledger holds no evidence for this phase. */
  readonly known: boolean;
  /** The milliseconds, or null when the phase is unknown. */
  readonly ms: number | null;
  /** Where the number comes from. */
  readonly source: string;
  /** What the number does NOT mean. */
  readonly note: string;
  /** A count that the evidence carries, when the phase has one. */
  readonly count?: number;
  /** True when the number covers only a part of the phase. */
  readonly partial?: boolean;
  /** The event or the file the interval starts at. */
  readonly from: string;
  /** The event or the file the interval ends at. */
  readonly to: string;
  /** The phases this interval may lie inside of. */
  readonly overlaps: readonly string[];
}

/** The statistics of one round. */
export interface EfficiencyStats {
  readonly ok: boolean;
  readonly problem: string | null;
  readonly run_id: string | null;
  /** The wall clock of the run, from the ledger. */
  readonly wall_clock_ms: number | null;
  readonly phases: readonly PhaseStat[];
  /** The counts of the dispatches. Counts, not tokens. */
  readonly dispatch_counts: Readonly<Record<string, number>>;
  /** The counts of the answers of the roles. */
  readonly answer_counts: Readonly<Record<string, number>>;
  readonly counts_note: string;
  /** How the phases relate to each other. */
  readonly phases_note: string;
  /** The files that were read to make these numbers. */
  readonly sources: readonly string[];
}

/** What the statistics need. */
export interface EfficiencyOptions {
  /** The evidence directory of the round. */
  readonly evidenceDir: string;
  /** The package of the round (the materials of the round). */
  readonly packageRoot?: string;
  /** The approval record of the round (the file of the owner). */
  readonly approvalFile?: string;
}

/** One event of the ledger of a round. */
export interface LedgerEvent {
  readonly seq: number;
  readonly kind: string;
  readonly created_at: string;
  readonly detail: string;
}

interface DispatchWindow {
  readonly dispatch_id: string;
  readonly sent_at: number;
  readonly end_at: number | null;
  readonly outcome: string | null;
}

const timeOf = (value: string): number | null => {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Reads the event ledger of a round. Other readings of the same round reuse this. */
export function readRoundEvents(evidenceDir: string): LedgerEvent[] {
  const file = join(evidenceDir, "dump-events.json");
  if (!existsSync(file)) return [];
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, "utf8")); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  const events: LedgerEvent[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.kind !== "string" || typeof record.created_at !== "string") continue;
    events.push({
      seq: typeof record.seq === "number" ? record.seq : events.length + 1,
      kind: record.kind,
      created_at: record.created_at,
      detail: typeof record.detail === "string" ? record.detail : "",
    });
  }
  return events.sort((left, right) => left.seq - right.seq);
}

/** The detail of an event, when it is a JSON object. */
export function detailOfEvent(event: LedgerEvent): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(event.detail);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** The files of the round that the host wrote. */
function materialTimes(packageRoot: string): number[] {
  const candidates = [
    join(packageRoot, "spec", "round-spec.json"),
    join(packageRoot, "config", "work-loop.config.json"),
    join(packageRoot, "instance-config", "opencode.json"),
    join(packageRoot, "role-models.json"),
    join(packageRoot, "managed", "round-spec.json"),
    join(packageRoot, "managed", "task-input.md"),
    join(packageRoot, "managed", "work-loop.config.json"),
    join(packageRoot, "plan", "baseline-before.json"),
    join(packageRoot, "plan", "package-facts.json"),
  ];
  const times: number[] = [];
  for (const file of candidates) {
    try {
      if (existsSync(file)) times.push(statSync(file).mtimeMs);
    } catch { /* a file that cannot be read is not evidence */ }
  }
  return times;
}

/**
 * Renders the statistics of a round as a short table.
 *
 * The table is for a human: the phases keep their identifiers, and every
 * number says where it comes from and what it does not mean. The machine
 * reading stays in the JSON of `efficiencyStats`.
 */
export function renderEfficiencyStats(stats: EfficiencyStats): string {
  const lines: string[] = [];
  const wallClock = stats.wall_clock_ms === null ? "unknown" : `${stats.wall_clock_ms} ms`;
  lines.push(`轮次 ${stats.run_id ?? "unknown"} · 墙钟 ${wallClock}`);
  lines.push("阶段（各阶段互相重叠，不能相加；未知就是未知，不是 0）");
  const rows = stats.phases.map((phase) => [
    phase.phase,
    phase.known ? "是" : "unknown",
    phase.ms === null ? "unknown" : `${phase.ms}`,
    phase.count === undefined ? "" : `${phase.count}`,
    phase.from,
    phase.to,
  ]);
  lines.push(...renderTable(["阶段", "已知", "毫秒", "计数", "从", "到"], rows));
  lines.push("· 派发次数只是次数：prepared " + String(stats.dispatch_counts.prepared ?? 0)
    + "，sent " + String(stats.dispatch_counts.sent ?? 0)
    + "，completed " + String(stats.dispatch_counts.completed ?? 0)
    + "，rejected " + String(stats.dispatch_counts.rejected ?? 0)
    + "，failed " + String(stats.dispatch_counts.failed ?? 0)
    + "；它不是 token 数，也不是套餐扣量。");
  lines.push("· " + stats.phases_note);
  return `${lines.join("\n")}\n`;
}

/** The width of a text on a terminal: a wide character counts twice. */
function displayWidth(text: string): number {
  let width = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    width += code > 0x2e80 ? 2 : 1;
  }
  return width;
}

/** Renders a table with aligned columns. */
function renderTable(header: readonly string[], rows: readonly (readonly string[])[]): string[] {
  const widths = header.map((cell, index) =>
    Math.max(displayWidth(cell), ...rows.map((row) => displayWidth(row[index] ?? ""))),
  );
  const line = (cells: readonly string[]): string =>
    cells
      .map((cell, index) => cell + " ".repeat(Math.max(0, (widths[index] ?? 0) - displayWidth(cell))))
      .join("  ")
      .replace(/\s+$/, "");
  return [line(header), ...rows.map((row) => line(row))];
}

/**
 * Reads the efficiency statistics of a round out of its evidence.
 */
export function efficiencyStats(options: EfficiencyOptions): EfficiencyStats {
  const evidenceDir = options.evidenceDir;
  const events = readRoundEvents(evidenceDir);
  const sources = [join(evidenceDir, "dump-events.json")];
  if (!events.length) {
    return {
      ok: false,
      problem: "the event ledger of the round cannot be read",
      run_id: null,
      wall_clock_ms: null,
      phases: [],
      dispatch_counts: {},
      answer_counts: {},
      counts_note: "no evidence",
      phases_note: "no evidence",
      sources,
    };
  }
  const started = events.find((event) => event.kind === "run.started");
  const completed = events.find((event) => event.kind === "run.completed");
  const startedAt = started ? timeOf(started.created_at) : null;
  const completedAt = completed ? timeOf(completed.created_at) : null;
  const runId = started ? String(detailOfEvent(started).run_id ?? "") : "";

  // The window of every dispatch: from the moment it was sent to the
  // moment it reached a final state.
  const windows = new Map<string, DispatchWindow>();
  for (const event of events) {
    const detail = detailOfEvent(event);
    const id = typeof detail.dispatch_id === "string" ? detail.dispatch_id : null;
    if (!id) continue;
    const at = timeOf(event.created_at);
    if (at === null) continue;
    const window = windows.get(id);
    if (event.kind === "dispatch.sent") {
      windows.set(id, { dispatch_id: id, sent_at: at, end_at: null, outcome: null });
      continue;
    }
    if (event.kind === "dispatch.updated") {
      const status = typeof detail.status === "string" ? detail.status : null;
      if (!status || !["completed", "failed", "rejected"].includes(status)) continue;
      const current = window ?? { dispatch_id: id, sent_at: at, end_at: null, outcome: null };
      windows.set(id, { ...current, end_at: at, outcome: status });
    }
  }
  const list = [...windows.values()].sort((left, right) => left.sent_at - right.sent_at);

  let teamMs = 0;
  let refusedMs = 0;
  let idleMs = 0;
  let inFlight = 0;
  let previousEnd: number | null = null;
  for (const window of list) {
    const end = window.end_at ?? window.sent_at;
    const span = Math.max(0, end - window.sent_at);
    if (window.outcome === "completed") teamMs += span;
    else if (window.outcome === null) {
      // The dispatch is still in flight: its window is not closed yet.
      inFlight += 1;
    } else refusedMs += span;
    if (previousEnd !== null && window.sent_at > previousEnd) idleMs += window.sent_at - previousEnd;
    previousEnd = Math.max(previousEnd ?? 0, end);
  }

  // The corrections: a refused answer and the repair of the dispatch that
  // follows it.
  let correctionMs = 0;
  let correctionCount = 0;
  const sentTimes = list.map((window) => window.sent_at).sort((left, right) => left - right);
  for (const event of events) {
    if (event.kind !== "answer.repair_requested") continue;
    correctionCount += 1;
    const at = timeOf(event.created_at);
    if (at === null) continue;
    const next = sentTimes.find((time) => time >= at);
    if (next !== undefined) correctionMs += Math.max(0, next - at);
  }

  const dispatchCounts: Record<string, number> = {
    prepared: 0, claimed: 0, sent: 0, completed: 0, failed: 0, rejected: 0,
  };
  const answerCounts: Record<string, number> = {
    repair_requested: 0, intent_accepted: 0, report_accepted: 0,
  };
  for (const event of events) {
    if (event.kind.startsWith("dispatch.")) {
      const key = event.kind.slice("dispatch.".length);
      if (key in dispatchCounts) dispatchCounts[key] = (dispatchCounts[key] ?? 0) + 1;
    }
    if (event.kind === "answer.repair_requested") answerCounts.repair_requested = (answerCounts.repair_requested ?? 0) + 1;
    if (event.kind === "intent.accepted") answerCounts.intent_accepted = (answerCounts.intent_accepted ?? 0) + 1;
    if (event.kind === "report.accepted") answerCounts.report_accepted = (answerCounts.report_accepted ?? 0) + 1;
  }
  // The final state of a dispatch is written by a `dispatch.updated` event,
  // so the outcomes are counted from the windows of the dispatches.
  for (const window of list) {
    if (window.outcome === "completed") dispatchCounts.completed = (dispatchCounts.completed ?? 0) + 1;
    if (window.outcome === "failed") dispatchCounts.failed = (dispatchCounts.failed ?? 0) + 1;
    if (window.outcome === "rejected") dispatchCounts.rejected = (dispatchCounts.rejected ?? 0) + 1;
  }

  const phases: PhaseStat[] = [];

  // 1. The materials of the round: the span of the writes of the host.
  const duringRun: number[] = [];
  if (options.packageRoot && startedAt !== null) {
    const times = materialTimes(options.packageRoot);
    // The files that were written while the round was running are the
    // activity of the host, not the preparation of the round.
    const before = times.filter((time) => time <= startedAt);
    const after = times.filter((time) => time > startedAt);
    duringRun.push(...after);
    if (before.length >= 1) {
      const first = Math.min(...before);
      const last = Math.max(...before);
      phases.push({
        phase: "material_write_span_before_run",
        known: true,
        ms: Math.round(last - first),
        source: `the write times of the materials of the round in ${options.packageRoot}`,
        note: "the span between the first and the last write of the materials of the round; it is a WRITE SPAN, not the time that anybody worked: the reading of the standing grant and the answer of the owner are NOT in this number",
        from: "the first write of the materials of the round",
        to: "the last write of the materials of the round",
        overlaps: [],
        count: before.length,
      });
      // The time between the last material and the start of the run: the
      // host waited for the approval of the owner.
      let approvalAt: number | null = null;
      if (options.approvalFile) {
        try { approvalAt = statSync(options.approvalFile).mtimeMs; } catch { approvalAt = null; }
      }
      if (approvalAt !== null && approvalAt >= last && approvalAt <= startedAt) {
        phases.push({
          phase: "owner_decision",
          known: true,
          ms: Math.round(approvalAt - last),
          source: `the write time of the approval record ${options.approvalFile} and the last material of the round`,
          note: "the time between the materials and the approval of the owner; it is waiting time, not work",
          from: "the last write of the materials of the round",
          to: `the write of the approval record ${options.approvalFile}`,
          overlaps: [],
        });
      }
    } else {
      phases.push({
        phase: "material_write_span_before_run",
        known: false,
        ms: null,
        source: `the files of the round in ${options.packageRoot}`,
        note: "the materials of the round carry no usable write times",
        from: "nothing",
        to: "nothing",
        overlaps: [],
      });
    }
  } else {
    phases.push({
      phase: "material_write_span_before_run",
      known: false,
      ms: null,
      source: "no package of the round was named",
      note: "the host writes the materials outside the event ledger; without the files there is no evidence",
      from: "nothing",
      to: "nothing",
      overlaps: [],
    });
  }

  // 2. The execution of the team.
  phases.push({
    phase: "team_execution",
    known: list.length > 0,
    ms: list.length > 0 ? teamMs : null,
    partial: inFlight > 0,
    source: "the windows of the dispatches that reached a completed state in the event ledger",
    note: "the time between the send of a dispatch and its completion; the ledger has no clock of the role, so the time of the role and the time the host waited cannot be separated"
      + (inFlight > 0 ? `; ${inFlight} dispatch(es) were still in flight and are not in this number` : ""),
    from: "the send of a dispatch",
    to: "the completion of the same dispatch",
    overlaps: ["wall_clock"],
  });

  // 3. The waiting: refused dispatches and the idle gaps between them.
  phases.push({
    phase: "waiting",
    known: list.length > 0,
    ms: list.length > 0 ? refusedMs + idleMs : null,
    partial: inFlight > 0,
    source: "the windows of the dispatches that were refused or failed, and the gaps between two dispatches",
    note: "the time the host waited for an answer that was refused, and the time it was idle between two dispatches"
      + (inFlight > 0 ? `; ${inFlight} dispatch(es) were still in flight and are not in this number` : ""),
    from: "the end of a dispatch",
    to: "the send of the next dispatch",
    overlaps: ["team_execution", "correction", "wall_clock"],
  });

  // 4. The corrections.
  phases.push({
    phase: "correction",
    known: correctionCount > 0,
    ms: correctionCount > 0 ? correctionMs : null,
    source: "the answer.repair_requested events of the ledger and the send of the next dispatch",
    note: "the interval between the request of a repair and the send of the next dispatch; it is NOT the duration of the repair itself: the work of the repair is inside the refused window, and this interval lies inside the waiting phase",
    from: "the answer.repair_requested event",
    to: "the dispatch.sent event that follows it",
    overlaps: ["waiting", "team_execution"],
    count: correctionCount,
  });

  // 5. The recovery: a pause and the continue that follows it.
  const pauses = events.filter((event) => event.kind.startsWith("run.paus"));
  const resumes = events.filter((event) => event.kind === "run.resumed");
  const pauseTimes = pauses.map((event) => timeOf(event.created_at)).filter((time): time is number => time !== null);
  const resumeTimes = resumes.map((event) => timeOf(event.created_at)).filter((time): time is number => time !== null);
  const paired = pauseTimes.filter((pause) => resumeTimes.some((resume) => resume >= pause));
  const recoveryKnown = pauseTimes.length > 0 && paired.length === pauseTimes.length;
  phases.push({
    phase: "recovery",
    known: recoveryKnown,
    ms: recoveryKnown ? paired.reduce((sum, pause) => {
      const resume = resumeTimes.find((time) => time >= pause);
      return sum + (resume === undefined ? 0 : resume - pause);
    }, 0) : null,
    source: "the pause events and the resume events of the event ledger",
    note: pauseTimes.length === 0
      ? "the round has no pause event: there is no recovery to measure"
      : recoveryKnown
        ? "the time between a pause of the round and the resume that follows it; it is waiting time for the owner, not the work of the team, and it lies inside the wall clock of the round"
        : "the ledger holds a pause without a resume that follows it: the span of the recovery is unknown and it is not zero",
    from: "the run.paused event",
    to: "the run.resumed event that follows it",
    overlaps: ["wall_clock"],
    count: pauseTimes.length,
  });

  // 6. The wrap up: the last answer and the end of the run.
  const lastAnswer = [...events].reverse().find((event) => ["dispatch.updated", "report.accepted", "intent.accepted"].includes(event.kind));
  const lastAnswerAt = lastAnswer ? timeOf(lastAnswer.created_at) : null;
  phases.push({
    phase: "wrap_up",
    known: lastAnswerAt !== null && completedAt !== null,
    ms: lastAnswerAt !== null && completedAt !== null ? Math.max(0, completedAt - lastAnswerAt) : null,
    source: "the last answer of the ledger and the run.completed event",
    note: "the time between the last answer of the team and the end of the run",
    from: "the last answer of the team",
    to: "the run.completed event",
    overlaps: ["wall_clock"],
  });

  // 7. The files that the host wrote while the round was running: a write
  // span, never the time that the assistant worked.
  phases.push({
    phase: "material_write_span_during_run",
    known: duringRun.length > 0,
    ms: duringRun.length > 0 ? Math.round(Math.max(...duringRun) - Math.min(...duringRun)) : null,
    source: "the write times of the files of the round that were written while the round was running",
    note: "the span between the first and the last write of these files; it is a WRITE SPAN and NOT the time that the assistant worked: the time of the assistant itself is written down nowhere",
    from: "the first write of these files",
    to: "the last write of these files",
    overlaps: ["wall_clock", "team_execution"],
    count: duringRun.length,
  });

  return {
    ok: true,
    problem: null,
    run_id: runId,
    wall_clock_ms: startedAt !== null && completedAt !== null ? completedAt - startedAt : null,
    phases,
    dispatch_counts: dispatchCounts,
    answer_counts: answerCounts,
    counts_note: "the number of the dispatches is a number of the dispatches: it is not a number of tokens, and it is not a number of the calls of a package",
    phases_note: "the phases are not a partition of the wall clock: several of them lie inside the same time, they overlap, and they are not added up; a phase that is unknown is not a phase of zero length",
    sources,
  };
}
