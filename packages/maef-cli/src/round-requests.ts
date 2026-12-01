/**
 * The requests of the roles, read for the owner.
 *
 * A request is not a grant. The reviewer of a round writes down the command
 * it would need and the question that command answers; the host records it
 * and runs nothing. The loop that closes is outside the round: the owner
 * reads the list and decides, and the only way the decision takes effect is
 * an amendment of the standing grant of the round.
 *
 * The round of run-66r2 closed the inner half of that loop (the request is
 * recorded, `role.command_requested`) but not the outer half: nobody had a
 * fixed entry that turns the recorded requests of a round into the list the
 * owner can decide on. This module is that entry.
 *
 * It reads the ledger of the round and the frozen spec, both read-only. It
 * does not grant anything, does not run anything and does not change the
 * standing grant: it says which line of the standing grant the owner would
 * have to amend, and whether the command is already on the list.
 */

import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { isInsideScope } from "@maef/orchestrator";
import { readRoundSpec, resolveRoundPaths } from "../../maef-runner/dist/round-spec.js";

/** The file where the owner amends the standing grant of the round. */
export const STANDING_GRANT_FILE = "templates/rounds/standing-grants.json";

export interface CommandRequestView {
  readonly role: string;
  readonly command: string;
  readonly purpose: string;
  readonly expected_outputs: readonly string[];
  readonly source: "event" | "report";
  /** The command is already on the command list of the round. */
  readonly already_granted: boolean;
  /** The outputs that the request declares are outside the write face of the role. */
  readonly outputs_outside_write_face: readonly string[];
  /** The section of the standing grant that the owner would amend. */
  readonly grant_section: string;
  /**
   * `already_granted` when the command is on the list and the outputs it
   * declares are inside the write face of the role: nothing is left to
   * decide. `needs_owner_decision` otherwise, which includes the case of a
   * command that is on the list but whose parameters the role cannot write.
   */
  readonly verdict: "already_granted" | "needs_owner_decision";
}

export interface RoundRequests {
  readonly ok: boolean;
  readonly problem: "invalid_spec" | "missing_ledger" | "unreadable_ledger" | null;
  readonly round_id: string | null;
  readonly requests: readonly CommandRequestView[];
  readonly summary: {
    readonly total: number;
    readonly needs_owner_decision: number;
    readonly already_granted: number;
  };
  readonly note: string;
}

function emptyRequests(problem: RoundRequests["problem"], roundId: string | null): RoundRequests {
  return {
    ok: false,
    problem,
    round_id: roundId,
    requests: [],
    summary: { total: 0, needs_owner_decision: 0, already_granted: 0 },
    note: "没有取得申请清单；没有修改任何状态，也没有代替负责人裁定。",
  };
}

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

interface RawRequest {
  role: string;
  command: string;
  purpose: string;
  expected_outputs: string[];
  source: "event" | "report";
}

/**
 * The requests of the round, from the events of the ledger and from the
 * reports. The event is the record of the host; the report is the record of
 * the role. A request that is in both is one request, not two.
 */
function readRawRequests(db: DatabaseSync): RawRequest[] {
  const found = new Map<string, RawRequest>();
  const events = db
    .prepare("SELECT detail FROM work_loop_events WHERE kind = 'role.command_requested' ORDER BY seq")
    .all() as { detail: string }[];
  for (const row of events) {
    let detail: unknown;
    try {
      detail = JSON.parse(row.detail);
    } catch {
      continue;
    }
    const record = asRecord(detail);
    const command = asString(record["command"]);
    if (command === null) continue;
    const role = asString(record["role"]) ?? "unknown";
    found.set(`${role}\u0000${command}`, {
      role,
      command,
      purpose: asString(record["purpose"]) ?? "",
      expected_outputs: asStringArray(record["expected_outputs"]),
      source: "event",
    });
  }
  const reports = db.prepare("SELECT role, body FROM work_loop_reports ORDER BY rowid").all() as {
    role: string;
    body: string;
  }[];
  for (const row of reports) {
    let body: unknown;
    try {
      body = JSON.parse(row.body);
    } catch {
      continue;
    }
    const requests = asRecord(body)["command_requests"];
    if (!Array.isArray(requests)) continue;
    for (const entry of requests) {
      const item = asRecord(entry);
      const command = asString(item["command"]);
      if (command === null) continue;
      const role = String(row.role);
      const key = `${role}\u0000${command}`;
      const existing = found.get(key);
      if (existing !== undefined) continue;
      found.set(key, {
        role,
        command,
        purpose: asString(item["purpose"]) ?? "",
        expected_outputs: asStringArray(item["expected_outputs"]),
        source: "report",
      });
    }
  }
  return [...found.values()];
}

/**
 * The list that the owner decides on.
 */
export function readRoundRequests({ specFile }: { specFile: string }): RoundRequests {
  let roundId: string | null = null;
  let dbFile: string;
  let whitelist: Record<string, readonly string[]>;
  let writeFace: Record<string, readonly string[]>;
  try {
    const spec = readRoundSpec(specFile);
    roundId = String(spec.run_id);
    dbFile = resolveRoundPaths(spec).dbFile;
    whitelist = {};
    writeFace = {};
    for (const role of ["orchestrator", "builder", "guardian"] as const) {
      whitelist[role] = spec.roles[role].commands;
      writeFace[role] = spec.roles[role].write;
    }
  } catch {
    return emptyRequests("invalid_spec", roundId);
  }
  if (!existsSync(dbFile)) return emptyRequests("missing_ledger", roundId);

  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbFile, { readOnly: true });
    const raw = readRawRequests(db);
    const requests: CommandRequestView[] = raw.map((entry) => {
      const own = whitelist[entry.role] ?? [];
      const everywhere = Object.values(whitelist).some((list) => list.includes(entry.command));
      const already = own.includes(entry.command) || everywhere;
      const face = writeFace[entry.role] ?? [];
      const outside = entry.expected_outputs.filter((output) => {
        const path = output.split(/\s|\u2014|\u2192/)[0] ?? output;
        if (path === "") return false;
        return !face.some((rule) => isInsideScope("files", path, rule));
      });
      return {
        role: entry.role,
        command: entry.command,
        purpose: entry.purpose,
        expected_outputs: entry.expected_outputs,
        source: entry.source,
        already_granted: already,
        outputs_outside_write_face: outside,
        grant_section: `roles.${entry.role}.commands`,
        verdict: already && outside.length === 0 ? "already_granted" : "needs_owner_decision",
      };
    });
    return {
      ok: true,
      problem: null,
      round_id: roundId,
      requests,
      summary: {
        total: requests.length,
        needs_owner_decision: requests.filter((entry) => entry.verdict === "needs_owner_decision").length,
        already_granted: requests.filter((entry) => entry.verdict === "already_granted").length,
      },
      note: "申请不是放行：宿主不运行、不改授权档。批准的路径是负责人修改常设授权档。",
    };
  } catch {
    return emptyRequests("unreadable_ledger", roundId);
  } finally {
    db?.close();
  }
}

/** A short human reading of the list, for the owner. */
export function renderRoundRequests(requests: RoundRequests): string {
  if (!requests.ok) return `轮末申请清单未取得：${requests.problem}。${requests.note}\n`;
  const lines: string[] = [];
  lines.push(
    `轮次 ${requests.round_id}：申请 ${requests.summary.total} 条，待负责人裁定 ${requests.summary.needs_owner_decision} 条，已在白名单 ${requests.summary.already_granted} 条。`,
  );
  for (const entry of requests.requests) {
    lines.push(`  [${entry.verdict}] ${entry.role} :: ${entry.command}`);
    if (entry.purpose !== "") lines.push(`      用途：${entry.purpose}`);
    if (entry.expected_outputs.length > 0) {
      lines.push(`      声明输出：${entry.expected_outputs.join("；")}`);
    }
    if (entry.outputs_outside_write_face.length > 0) {
      lines.push(`      写面外：${entry.outputs_outside_write_face.join("；")}`);
    }
    lines.push(`      若批准，改常设授权档：${STANDING_GRANT_FILE} → ${entry.grant_section}`);
  }
  lines.push(requests.note);
  return `${lines.join("\n")}\n`;
}
