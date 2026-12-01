/**
 * The evidence of a round: what the roles claimed, and what the runtime did.
 *
 * A role report says what it did. The instance of the runtime says what
 * actually happened: every tool call is in the database of the instance,
 * with its status and, for a shell, its exit code. The two are different
 * documents, and the round of run-66r2 showed why they have to be read
 * together:
 *
 * - the builder claimed five commands, all with exit code 0, while the
 *   runtime recorded fifty-three shell calls, most of them refused by the
 *   whitelist of the round;
 * - the reviewer of the round asked for two commands and wrote down that it
 *   could not run them, which is a capability gap and not a discipline gap.
 *
 * This module is the reader of that pair. It reads the ledger of the round
 * and the database of the instance, both read-only, and it never changes a
 * report, a task, a grant or a file of the project. What it prints is a
 * measurement, never an acceptance.
 */

import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { readRoundSpec, resolveRoundPaths } from "../../maef-runner/dist/round-spec.js";

/** One command that a role reported as its evidence. */
export interface EvidenceClaim {
  readonly role: string;
  readonly command: string;
  readonly claimed_exit_code: number | null;
  readonly measured_calls: number;
  readonly measured_statuses: readonly string[];
  readonly measured_exit_codes: readonly (number | null)[];
  /** `confirmed`, `exit_mismatch`, `not_run` or `unknown_role`. */
  readonly verdict: string;
}

/** One tool call that the runtime recorded. */
export interface MeasuredCall {
  readonly role: string;
  readonly tool: string;
  /** The whole command, for a shell. */
  readonly command: string | null;
  /** The file a file tool wrote to or read, for a file tool. */
  readonly target: string | null;
  readonly status: string;
  readonly exit_code: number | null;
  readonly denied: boolean;
  readonly reason: string | null;
}

/**
 * A command that the runtime refused, grouped by the role that tried it.
 *
 * This is the gap of the COMMAND surface: the role wanted to run a command
 * that the whitelist of the round does not carry. It is a capability gap and
 * not a discipline gap, and it is the reading that the review of the round
 * of run-66r2 needs.
 */
export interface CapabilityGap {
  readonly role: string;
  readonly command: string;
  readonly attempts: number;
  readonly reason: string;
}

/** A file that the runtime refused to write, grouped by the role that tried it. */
export interface WriteGap {
  readonly role: string;
  readonly target: string;
  readonly attempts: number;
  readonly reason: string;
}

export interface RoundEvidence {
  readonly ok: boolean;
  readonly problem:
    | "invalid_spec"
    | "missing_ledger"
    | "unreadable_ledger"
    | "missing_instance_ledger"
    | "unreadable_instance_ledger"
    | null;
  readonly round_id: string | null;
  readonly claims: readonly EvidenceClaim[];
  readonly calls: readonly MeasuredCall[];
  readonly gaps: readonly CapabilityGap[];
  readonly write_gaps: readonly WriteGap[];
  readonly claim_summary: {
    readonly total: number;
    readonly confirmed: number;
    readonly exit_mismatch: number;
    readonly not_run: number;
  };
  readonly call_summary: {
    readonly total: number;
    readonly by_tool: Readonly<Record<string, number>>;
    readonly denied: number;
  };
}

function emptyEvidence(problem: RoundEvidence["problem"], roundId: string | null): RoundEvidence {
  return {
    ok: false,
    problem,
    round_id: roundId,
    claims: [],
    calls: [],
    gaps: [],
    write_gaps: [],
    claim_summary: { total: 0, confirmed: 0, exit_mismatch: 0, not_run: 0 },
    call_summary: { total: 0, by_tool: {}, denied: 0 },
  };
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

/** The claims of the roles: the `test_evidence` of every report of the round. */
function readClaims(db: DatabaseSync): { role: string; command: string; exit: number | null }[] {
  const claims: { role: string; command: string; exit: number | null }[] = [];
  const rows = db.prepare("SELECT role, body FROM work_loop_reports ORDER BY rowid").all() as {
    role: string;
    body: string;
  }[];
  for (const row of rows) {
    let body: unknown;
    try {
      body = JSON.parse(row.body);
    } catch {
      continue;
    }
    const evidence = asRecord(body)["test_evidence"];
    if (!Array.isArray(evidence)) continue;
    for (const entry of evidence) {
      const item = asRecord(entry);
      const command = asString(item["command"]);
      if (command === null) continue;
      claims.push({ role: String(row.role), command, exit: asNumber(item["exit_code"]) });
    }
  }
  return claims;
}

/** The role of every session of the round, read from the bindings. */
function readRoleOfSession(db: DatabaseSync): Map<string, string> {
  const map = new Map<string, string>();
  const rows = db.prepare("SELECT role, session_id FROM work_loop_bindings").all() as {
    role: string;
    session_id: string;
  }[];
  for (const row of rows) map.set(row.session_id, String(row.role));
  return map;
}

interface ToolPart {
  readonly name: string;
  readonly status: string;
  readonly command: string | null;
  readonly target: string | null;
  readonly exit: number | null;
  readonly denied: boolean;
  readonly reason: string | null;
}

function readToolParts(text: string): ToolPart[] {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return [];
  }
  const content = asRecord(document)["content"];
  if (!Array.isArray(content)) return [];
  const parts: ToolPart[] = [];
  for (const raw of content) {
    const part = asRecord(raw);
    if (part["type"] !== "tool") continue;
    const name = asString(part["name"]);
    if (name === null) continue;
    const state = asRecord(part["state"]);
    const status = asString(state["status"]) ?? "unknown";
    const input = asRecord(state["input"]);
    // A shell carries a command; a file tool carries a path. The two are
    // gaps of two different surfaces and must not be counted as one.
    const command = name === "shell" ? asString(input["command"]) : null;
    const target = name === "shell" ? null : asString(input["path"]) ?? asString(input["filePath"]);
    const metadata = asRecord(state["metadata"]);
    const exit = asNumber(metadata["exit"]);
    const error = asRecord(state["error"]);
    const message = asString(error["message"]);
    const denied = status === "error" && message !== null && /permission|denied|not allowed/i.test(message);
    parts.push({ name, status, command, target, exit, denied, reason: message });
  }
  return parts;
}

/**
 * Reads the pair: the claims of the roles and the calls of the runtime.
 */
export function readRoundEvidence({ specFile }: { specFile: string }): RoundEvidence {
  let roundId: string | null = null;
  let dbFile: string;
  let instanceFile: string;
  try {
    const spec = readRoundSpec(specFile);
    roundId = String(spec.run_id);
    const paths = resolveRoundPaths(spec);
    dbFile = paths.dbFile;
    instanceFile = join(paths.instanceDataDir, "opencode.db");
  } catch {
    return emptyEvidence("invalid_spec", roundId);
  }
  if (!existsSync(dbFile)) return emptyEvidence("missing_ledger", roundId);
  if (!existsSync(instanceFile)) return emptyEvidence("missing_instance_ledger", roundId);

  let db: DatabaseSync | undefined;
  let instance: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbFile, { readOnly: true });
    const claims = readClaims(db);
    const roles = readRoleOfSession(db);
    db.close();
    db = undefined;

    instance = new DatabaseSync(instanceFile, { readOnly: true });
    const rows = instance
      .prepare("SELECT session_id, data FROM session_message ORDER BY seq")
      .all() as { session_id: string; data: string }[];
    const calls: MeasuredCall[] = [];
    for (const row of rows) {
      const role = roles.get(row.session_id) ?? "unknown";
      for (const part of readToolParts(row.data)) {
        calls.push({
          role,
          tool: part.name,
          command: part.command,
          target: part.target,
          status: part.status,
          exit_code: part.exit,
          denied: part.denied,
          reason: part.reason,
        });
      }
    }
    instance.close();
    instance = undefined;

    const measured: EvidenceClaim[] = claims.map((claim) => {
      const callsOfRole = calls.filter(
        (call) => call.role === claim.role && call.command === claim.command,
      );
      const statuses = callsOfRole.map((call) => call.status);
      const exits = callsOfRole.map((call) => call.exit_code);
      let verdict = "not_run";
      if (callsOfRole.length > 0) {
        const completed = callsOfRole.filter((call) => call.status === "completed");
        if (completed.length === 0) {
          verdict = "not_run";
        } else if (claim.exit === null) {
          verdict = "confirmed";
        } else {
          verdict = completed.some((call) => call.exit_code === claim.exit) ? "confirmed" : "exit_mismatch";
        }
      }
      return {
        role: claim.role,
        command: claim.command,
        claimed_exit_code: claim.exit,
        measured_calls: callsOfRole.length,
        measured_statuses: statuses,
        measured_exit_codes: exits,
        verdict,
      };
    });

    const gapMap = new Map<string, CapabilityGap>();
    const writeGapMap = new Map<string, WriteGap>();
    for (const call of calls) {
      if (!call.denied) continue;
      if (call.command !== null) {
        const key = `${call.role}\u0000${call.command}`;
        const current = gapMap.get(key);
        if (current === undefined) {
          gapMap.set(key, {
            role: call.role,
            command: call.command,
            attempts: 1,
            reason: call.reason ?? "denied",
          });
        } else {
          gapMap.set(key, { ...current, attempts: current.attempts + 1 });
        }
        continue;
      }
      if (call.target !== null) {
        const key = `${call.role}\u0000${call.target}`;
        const current = writeGapMap.get(key);
        if (current === undefined) {
          writeGapMap.set(key, {
            role: call.role,
            target: call.target,
            attempts: 1,
            reason: call.reason ?? "denied",
          });
        } else {
          writeGapMap.set(key, { ...current, attempts: current.attempts + 1 });
        }
      }
    }

    const byTool: Record<string, number> = {};
    let denied = 0;
    for (const call of calls) {
      byTool[call.tool] = (byTool[call.tool] ?? 0) + 1;
      if (call.denied) denied += 1;
    }

    return {
      ok: true,
      problem: null,
      round_id: roundId,
      claims: measured,
      calls,
      gaps: [...gapMap.values()].sort((left, right) =>
        left.role === right.role
          ? right.attempts - left.attempts
          : left.role.localeCompare(right.role),
      ),
      write_gaps: [...writeGapMap.values()].sort((left, right) =>
        left.role === right.role
          ? right.attempts - left.attempts
          : left.role.localeCompare(right.role),
      ),
      claim_summary: {
        total: measured.length,
        confirmed: measured.filter((claim) => claim.verdict === "confirmed").length,
        exit_mismatch: measured.filter((claim) => claim.verdict === "exit_mismatch").length,
        not_run: measured.filter((claim) => claim.verdict === "not_run").length,
      },
      call_summary: { total: calls.length, by_tool: byTool, denied },
    };
  } catch {
    return emptyEvidence("unreadable_ledger", roundId);
  } finally {
    db?.close();
    instance?.close();
  }
}

/** A short human reading of the pair, not an acceptance of the round. */
export function renderRoundEvidence(evidence: RoundEvidence): string {
  if (!evidence.ok) return `轮末证据对照未取得：${evidence.problem}。没有修改任何状态，也没有签署验收。\n`;
  const lines: string[] = [];
  lines.push(`轮次 ${evidence.round_id}：声称 ${evidence.claim_summary.total} 条，实测工具调用 ${evidence.call_summary.total} 次（被拒 ${evidence.call_summary.denied} 次）。`);
  lines.push(
    `声称对账：证实 ${evidence.claim_summary.confirmed}，退出码不符 ${evidence.claim_summary.exit_mismatch}，未见该命令 ${evidence.claim_summary.not_run}。`,
  );
  for (const claim of evidence.claims) {
    lines.push(
      `  [${claim.verdict}] ${claim.role} :: ${claim.command}（声称 exit=${claim.claimed_exit_code ?? "null"}，实测 ${claim.measured_calls} 次：${claim.measured_statuses.join("/") || "无"}）`,
    );
  }
  if (evidence.gaps.length > 0) {
    lines.push("被拒的命令（命令面缺口，不是纪律缺口）：");
    for (const gap of evidence.gaps) {
      lines.push(`  ${gap.role} ×${gap.attempts} :: ${gap.command}`);
    }
  }
  if (evidence.write_gaps.length > 0) {
    lines.push("被拒的写入（写面缺口）：");
    for (const gap of evidence.write_gaps) {
      lines.push(`  ${gap.role} ×${gap.attempts} :: ${gap.target}`);
    }
  }
  lines.push("本命令只读账本与实例数据库，不改任务状态、不改授权档、不代签验收。");
  return `${lines.join("\n")}\n`;
}
