/**
 * The digest of the role reports of a round.
 *
 * A role report is the largest text that a role hands back: its summary
 * may be four thousand characters, and every report of the round is
 * carried into the message of the next role. Read whole, the reports of a
 * round fill a window that was meant for work.
 *
 * This module reads the ledger of the round and returns a digest: the
 * conclusion of every report, the counts of what the report carries, and
 * a pointer to the full text. The full text stays where it is: in the
 * ledger, or in a file of the caller's choosing when the caller names a
 * directory. What enters the window is the conclusion and the pointer.
 *
 * The reading is read-only: it opens the ledger read-only and it writes
 * only into the directory the caller named.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readRoundSpec, resolveRoundPaths } from "../../maef-runner/dist/round-spec.js";

/** One report of the round, as the digest carries it. */
export interface ReportDigest {
  readonly report_id: string;
  readonly role: string;
  readonly outcome: string;
  /**
   * The conclusion of the report, cut at the cap.
   *
   * The text is cut where it is cut: the digest says how long the whole
   * summary was, so that a reader knows that there is more and knows
   * where to read it.
   */
  readonly summary: string;
  readonly summary_chars: number;
  readonly summary_truncated: boolean;
  /** How many artifacts and findings the report carries. */
  readonly artifacts: number;
  readonly findings: number;
  /** How many characters the whole body of the report has. */
  readonly body_chars: number;
  /** The file the full text was written to, when the caller named a directory. */
  readonly body_file: string | null;
  /** Where the full text is, when it was not written to a file. */
  readonly body_pointer: string;
}

export interface ReportDigestSet {
  readonly ok: boolean;
  readonly problem: "invalid_spec" | "missing_ledger" | "unreadable_ledger" | null;
  readonly run_id: string | null;
  readonly round_id: string | null;
  readonly reports: readonly ReportDigest[];
  /** The characters that the whole bodies of the reports have. */
  readonly body_chars: number;
  /** The characters that the digest returned. */
  readonly returned_chars: number;
  readonly summary_cap: number;
  readonly note: string;
}

/** The cap of the summary of one report, in characters. */
export const DEFAULT_SUMMARY_CAP = 400;

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function countOf(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/**
 * Reads the reports of a round and cuts them down to their conclusions.
 *
 * The ledger is opened read-only. A caller that names a directory gets
 * the full body of every report written into a file of that directory,
 * and the digest points at that file; a caller that names none gets a
 * pointer to the ledger itself.
 */
export function readReportDigest({
  specFile,
  runId,
  outDir,
  summaryCap = DEFAULT_SUMMARY_CAP,
}: {
  readonly specFile: string;
  readonly runId?: string | undefined;
  readonly outDir?: string | undefined;
  readonly summaryCap?: number;
}): ReportDigestSet {
  let dbFile: string;
  let roundId: string | null = null;
  try {
    const spec = readRoundSpec(specFile);
    roundId = String(spec.run_id);
    dbFile = resolveRoundPaths(spec).dbFile;
  } catch {
    return emptyDigest("invalid_spec", roundId);
  }
  if (!existsSync(dbFile)) return emptyDigest("missing_ledger", roundId);

  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbFile, { readOnly: true });
    const rows = db
      .prepare(
        "SELECT report_id, run_id, role, body FROM work_loop_reports"
        + (runId === undefined ? "" : " WHERE run_id = ?")
        + " ORDER BY created_at, report_id",
      )
      .all(...(runId === undefined ? [] : [runId])) as {
        report_id: string;
        run_id: string;
        role: string;
        body: string;
      }[];

    if (outDir !== undefined) mkdirSync(outDir, { recursive: true });

    const reports: ReportDigest[] = [];
    let bodyChars = 0;
    let returnedChars = 0;
    for (const row of rows) {
      const raw = typeof row.body === "string" ? row.body : "";
      bodyChars += raw.length;
      let body: Record<string, unknown> = {};
      try {
        body = asRecord(JSON.parse(raw));
      } catch {
        body = {};
      }
      const summary = typeof body["summary"] === "string" ? body["summary"] : "";
      const cut = summary.length > summaryCap ? summary.slice(0, summaryCap) : summary;
      let bodyFile: string | null = null;
      if (outDir !== undefined) {
        bodyFile = join(outDir, `report-${row.report_id}.json`);
        writeFileSync(bodyFile, raw, "utf8");
      }
      const pointer = bodyFile === null
        ? `ledger ${dbFile} -> work_loop_reports.body where report_id = ${row.report_id}`
        : bodyFile;
      returnedChars += cut.length;
      reports.push({
        report_id: String(row.report_id),
        role: String(row.role),
        outcome: typeof body["outcome"] === "string" ? body["outcome"] : "",
        summary: cut,
        summary_chars: summary.length,
        summary_truncated: summary.length > cut.length,
        artifacts: countOf(body["artifacts"]),
        findings: countOf(body["findings"]),
        body_chars: raw.length,
        body_file: bodyFile,
        body_pointer: pointer,
      });
    }

    return {
      ok: true,
      problem: null,
      run_id: runId ?? (rows[0] === undefined ? null : String(rows[0].run_id)),
      round_id: roundId,
      reports,
      body_chars: bodyChars,
      returned_chars: returnedChars,
      summary_cap: summaryCap,
      note: "全文在账本里（已落盘时在证据文件里）；窗口里只留结论与指针。要细节就读那一个文件。",
    };
  } catch {
    return emptyDigest("unreadable_ledger", roundId);
  } finally {
    db?.close();
  }
}

function emptyDigest(problem: ReportDigestSet["problem"], roundId: string | null): ReportDigestSet {
  return {
    ok: false,
    problem,
    run_id: null,
    round_id: roundId,
    reports: [],
    body_chars: 0,
    returned_chars: 0,
    summary_cap: DEFAULT_SUMMARY_CAP,
    note: "未取得报告；没有修改账本、授权档或任何文档。",
  };
}

/** The digest as a short text, for a session that reads one file. */
export function renderReportDigest(digest: ReportDigestSet): string {
  const lines: string[] = [];
  lines.push(`# 角色报告摘要（${digest.round_id ?? "无轮次"}）`);
  if (!digest.ok) {
    lines.push("");
    lines.push(`未取得：${digest.problem}。${digest.note}`);
    return `${lines.join("\n")}\n`;
  }
  lines.push("");
  lines.push(
    `报告 ${digest.reports.length} 份：全文 ${digest.body_chars} 字，摘要返回 ${digest.returned_chars} 字`
    + `（每份结论上限 ${digest.summary_cap} 字）。`,
  );
  for (const report of digest.reports) {
    lines.push("");
    lines.push(
      `- ${report.role} / ${report.report_id}：${report.outcome || "无结论"}`
      + `｜产物 ${report.artifacts}｜发现 ${report.findings}`,
    );
    if (report.summary.length > 0) {
      lines.push(`  结论：${report.summary}${report.summary_truncated ? " …（已截断）" : ""}`);
    }
    if (report.summary_truncated) {
      lines.push(`  全文 ${report.summary_chars} 字，位置：${report.body_pointer}`);
    }
  }
  lines.push("");
  lines.push(digest.note);
  return `${lines.join("\n")}\n`;
}
