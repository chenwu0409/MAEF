/**
 * The thin reading of a gate run.
 *
 * The runtime of the SOP already writes the full log of every gate into
 * `.sop/evidence/<run_id>/<gate>.log` and a report of the whole run into
 * `.sop/evidence/<run_id>/report.json`. What was missing is a fixed entry
 * that reads that report and answers the three questions the owner asks
 * after a run: did it pass, what failed, and where is the evidence.
 *
 * This module is that entry. It reads the report of a run that already
 * happened; it never runs a gate, never changes a task, a grant or a
 * file, and never decides that a run is acceptable. The report is a
 * measurement.
 *
 * The default reading is thin: the conclusion, the failing gates with the
 * lines that matter, the integrity flags of the run and the paths of the
 * evidence. The complete report stays in its file and is returned only
 * when the caller asks for it.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** One gate of the run, as the report of the runtime recorded it. */
export interface GateVerdict {
  readonly gate: string;
  readonly status: string;
  readonly exit_code: number | null;
  /** The path of the full log, relative to the project. */
  readonly log_path: string | null;
  readonly log_sha256: string | null;
}

/** The lines of the log that show why a gate did not pass. */
export interface GateFailure {
  readonly gate: string;
  readonly exit_code: number | null;
  readonly log_path: string | null;
  readonly highlights: readonly string[];
}

/** The flags that say whether the reading of the run was whole. */
export interface GateIntegrity {
  /** The source of the project did not change while the gates ran. */
  readonly source_unchanged: boolean | null;
  readonly setup_status: string | null;
  readonly cleanup_status: string | null;
  readonly config_sha256: string | null;
  readonly source_sha256: string | null;
}

export interface BuildGateResult {
  /** True means that the report was read, never that a human accepted it. */
  readonly ok: boolean;
  readonly problem: "missing_evidence" | "unreadable_report" | null;
  readonly run_id: string | null;
  readonly generated_at: string | null;
  readonly scope: string | null;
  /** `pass`, `fail` or `unknown`. A missing or unreadable report is `unknown`. */
  readonly conclusion: "pass" | "fail" | "unknown";
  readonly gates: readonly GateVerdict[];
  readonly failures: readonly GateFailure[];
  readonly integrity: GateIntegrity;
  /** The directory that carries the full logs of the run. */
  readonly evidence_dir: string | null;
  /** The complete report, only when the caller asked for it. */
  readonly full?: unknown;
  readonly note: string;
}

const FAILURE_PATTERN = /(error|fail(ed|ure)?|not ok|✗|×|assert|exception|denied|refused)/i;

/** The digest of a file, in the shape of a sha256. */
export function sha256File(file: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The lines of a log that show a failure, at most `limit` of them. */
function highlightsOf(log: string | null, limit = 8): string[] {
  if (log === null) return [];
  const lines = log.split(/\r?\n/);
  const found: string[] = [];
  for (const line of lines) {
    const text = line.trim();
    if (text === "") continue;
    if (!FAILURE_PATTERN.test(text)) continue;
    found.push(text.length > 400 ? `${text.slice(0, 400)}…` : text);
    if (found.length >= limit) break;
  }
  return found;
}

/**
 * Reads the report of a gate run and answers it thinly.
 *
 * The project directory is the root of the project; the evidence is read
 * from `.sop/evidence` inside it. A run id names one run; without one the
 * latest run of the project is read.
 */
export function readBuildGate({
  projectDir,
  runId,
  full,
}: {
  projectDir: string;
  runId?: string;
  full?: boolean;
}): BuildGateResult {
  const evidenceRoot = join(projectDir, ".sop", "evidence");
  const reportFile = runId === undefined
    ? join(evidenceRoot, "latest.json")
    : join(evidenceRoot, runId, "report.json");
  const unknown = (problem: BuildGateResult["problem"]): BuildGateResult => ({
    ok: false,
    problem,
    run_id: runId ?? null,
    generated_at: null,
    scope: null,
    conclusion: "unknown",
    gates: [],
    failures: [],
    integrity: {
      source_unchanged: null,
      setup_status: null,
      cleanup_status: null,
      config_sha256: null,
      source_sha256: null,
    },
    evidence_dir: existsSync(evidenceRoot) ? evidenceRoot : null,
    note: "没有取得门禁报告；没有运行任何门禁，也没有签署验收。",
  });
  if (!existsSync(reportFile)) return unknown("missing_evidence");

  let report: Record<string, unknown>;
  try {
    report = asRecord(JSON.parse(readFileSync(reportFile, "utf8")));
  } catch {
    return unknown("unreadable_report");
  }

  const results = asRecord(report["results"]);
  const gates: GateVerdict[] = [];
  for (const [gate, raw] of Object.entries(results)) {
    const item = asRecord(raw);
    gates.push({
      gate,
      status: asString(item["status"]) ?? "unknown",
      exit_code: asNumber(item["exit_code"]),
      log_path: asString(item["log"]),
      log_sha256: asString(item["log_sha256"]),
    });
  }

  const failures: GateFailure[] = [];
  for (const gate of gates) {
    if (gate.status === "passed") continue;
    const logPath = gate.log_path === null ? null : join(projectDir, gate.log_path);
    let log: string | null = null;
    try {
      if (logPath !== null && existsSync(logPath)) log = readFileSync(logPath, "utf8");
    } catch {
      log = null;
    }
    failures.push({
      gate: gate.gate,
      exit_code: gate.exit_code,
      log_path: gate.log_path,
      highlights: highlightsOf(log),
    });
  }

  const lifecycle = asRecord(report["lifecycle"]);
  const setup = asRecord(lifecycle["setup"]);
  const cleanup = asRecord(lifecycle["cleanup"]);
  const integrity: GateIntegrity = {
    source_unchanged: typeof report["source_unchanged"] === "boolean" ? report["source_unchanged"] : null,
    setup_status: asString(setup["status"]),
    cleanup_status: asString(cleanup["status"]),
    config_sha256: asString(report["config_sha256"]),
    source_sha256: asString(report["source_sha256"]),
  };

  const passed = gates.length > 0 && gates.every((gate) => gate.status === "passed");
  const conclusion: BuildGateResult["conclusion"] = gates.length === 0
    ? "unknown"
    : passed
      ? "pass"
      : "fail";

  const result: BuildGateResult = {
    ok: true,
    problem: null,
    run_id: asString(report["run_id"]),
    generated_at: asString(report["generated_at"]),
    scope: asString(report["scope"]),
    conclusion,
    gates,
    failures,
    integrity,
    evidence_dir: evidenceRoot,
    note: "这是门禁的读数，不是人工验收；完整日志在证据目录里，按需读取。",
  };
  return full === true ? { ...result, full: report } : result;
}

/** The size of a report file, for the comparison of the readings. */
export function reportBytes(reportFile: string): number | null {
  try {
    return statSync(reportFile).size;
  } catch {
    return null;
  }
}
