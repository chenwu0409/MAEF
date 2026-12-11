/**
 * Where every role has read, and what changed since it read it.
 *
 * A round delivers an index: the paths of the bodies, their size and their
 * digest. The role opens the bodies it needs. The host cannot see what the
 * role opened, but it knows what it delivered and it knows the digest of
 * every body it wrote: a body whose digest did not move is a body the
 * role already had.
 *
 * That is the ledger of the read positions: for every role, the path of
 * the body, the digest of the body when it was delivered and the round it
 * was delivered in. Two rules:
 *
 * - the ledger is a reading of the delivery, not of the reading of the
 *   role: a body is written down as delivered, never as read;
 * - a body whose digest did not move is not delivered again: the round
 *   says so in the task input, so that a role does not open a file it
 *   already has, and so that a role that comes back after a compaction
 *   rebuilds its position from the ledger instead of reading everything
 *   once more.
 *
 * The ledger lives in the directory of the run, next to the bodies of the
 * index. It is written by the host and is read by the host; the role sees
 * the part of it that belongs to the round.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The name of the file of the ledger inside the directory of the run. */
export const READ_POSITION_LEDGER_FILE = "read-positions.json";

/**
 * One range of lines that a role read inside a body.
 *
 * A range is the smallest thing the host may remember about a reading:
 * the file was not read, the **lines** were read. The measurement of the
 * fourth round says that a repeated read of a hot file is the largest
 * avoidable part of the read back (7.7% of every read is a pure repeat),
 * and a host that remembers only the file has to tell the role to open
 * the whole file again. A host that remembers the lines tells the role
 * which lines it still does not have.
 */
export interface LineRange {
  /** The first line of the range, counted from one. */
  readonly from: number;
  /** The last line of the range, counted from one. */
  readonly to: number;
}

/** One body that the host delivered, and the round it was delivered in. */
export interface ReadPosition {
  /** The path of the body, as the role reads it. */
  readonly path: string;
  /** The digest of the body when it was delivered. */
  readonly sha256: string;
  /** The number of characters of the body. */
  readonly chars: number;
  /** The round in which the body was delivered in that shape. */
  readonly round: number;
  /**
   * The lines the role read inside the body.
   *
   * The field is absent when the whole body was read, and it is the
   * list of the ranges when only parts of it were read.
   */
  readonly lines?: readonly LineRange[];
}

/** The ledger of the read positions, for every role of the run. */
export interface ReadPositionLedger {
  readonly version: 1;
  readonly roles: Readonly<Record<string, readonly ReadPosition[]>>;
}

/** The ledger of a run that has delivered nothing yet. */
export function emptyReadPositionLedger(): ReadPositionLedger {
  return { version: 1, roles: {} };
}

/** The path of the ledger inside the directory of the run. */
export function readPositionLedgerPath(runDir: string): string {
  return join(runDir, "tasks", READ_POSITION_LEDGER_FILE);
}

/**
 * The ledger of the run, as it is on the disk.
 *
 * A ledger that is not there is an empty ledger. A ledger that cannot be
 * read is an empty ledger as well, and the round that follows says so in
 * the task input: a host that lost its ledger may not tell a role that
 * its position is known when it is not.
 */
export function readPositionLedgerOf(file: string): {
  readonly ledger: ReadPositionLedger;
  readonly readable: boolean;
} {
  if (!existsSync(file)) return { ledger: emptyReadPositionLedger(), readable: true };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { ledger: emptyReadPositionLedger(), readable: false };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ledger: emptyReadPositionLedger(), readable: false };
  }
  const roles = (parsed as Record<string, unknown>)["roles"];
  if (roles === null || typeof roles !== "object" || Array.isArray(roles)) {
    return { ledger: emptyReadPositionLedger(), readable: false };
  }
  const entries: Record<string, readonly ReadPosition[]> = {};
  for (const [role, value] of Object.entries(roles as Record<string, unknown>)) {
    if (!Array.isArray(value)) continue;
    const positions: ReadPosition[] = [];
    for (const item of value) {
      if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      const path = typeof record["path"] === "string" ? record["path"] : "";
      const sha256 = typeof record["sha256"] === "string" ? record["sha256"] : "";
      const chars = typeof record["chars"] === "number" ? record["chars"] : 0;
      const round = typeof record["round"] === "number" ? record["round"] : 0;
      if (path === "" || sha256 === "") continue;
      const lines = readLineRanges(record["lines"]);
      positions.push(lines === undefined ? { path, sha256, chars, round } : { path, sha256, chars, round, lines });
    }
    entries[role] = positions;
  }
  return { ledger: { version: 1, roles: entries }, readable: true };
}

/**
 * The lines of a reading, as they are on the disk.
 *
 * A ledger that carries no lines says nothing about the lines: the host
 * that lost them may not tell a role that it read a range it does not
 * know about.
 */
function readLineRanges(value: unknown): readonly LineRange[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ranges: LineRange[] = [];
  for (const item of value) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const from = typeof record["from"] === "number" ? record["from"] : 0;
    const to = typeof record["to"] === "number" ? record["to"] : 0;
    if (from < 1 || to < from) continue;
    ranges.push({ from, to });
  }
  return ranges;
}

/**
 * What changed for one role, and what did not.
 *
 * A body is unchanged when the ledger already carries its path with the
 * same digest. Everything else is new or changed: the role has to open it.
 */
export interface ReadPositionDelta {
  /** The bodies that are new or that changed since the last round. */
  readonly changed: readonly ReadPosition[];
  /** The bodies that the role already has in the same shape. */
  readonly unchanged: readonly ReadPosition[];
  /** The ledger after the round. */
  readonly ledger: ReadPositionLedger;
}

/**
 * Merge the bodies of one round into the ledger of a role.
 *
 * The ledger grows with the bodies and never with the rounds: a body that
 * did not change keeps the round it was delivered in, so that the ledger
 * says how old the copy of the role is.
 */
export function mergeReadPositions(
  role: string,
  previous: readonly ReadPosition[],
  entries: readonly {
    readonly path: string;
    readonly sha256: string;
    readonly chars: number;
    readonly lines?: readonly LineRange[];
  }[],
  round: number,
  roles: Readonly<Record<string, readonly ReadPosition[]>> = {},
): ReadPositionDelta {
  const byPath = new Map<string, ReadPosition>();
  for (const position of previous) byPath.set(position.path, position);
  const changed: ReadPosition[] = [];
  const unchanged: ReadPosition[] = [];
  const next: ReadPosition[] = [];
  for (const entry of entries) {
    const known = byPath.get(entry.path);
    if (known !== undefined && known.sha256 === entry.sha256) {
      unchanged.push(known);
      next.push(known);
      continue;
    }
    const position: ReadPosition = {
      path: entry.path,
      sha256: entry.sha256,
      chars: entry.chars,
      round,
      ...(entry.lines === undefined ? {} : { lines: entry.lines }),
    };
    changed.push(position);
    next.push(position);
  }
  return {
    changed,
    unchanged,
    ledger: { version: 1, roles: { ...roles, [role]: next } },
  };
}

/**
 * The lines of a body that a role still does not have.
 *
 * The host hands a role the lines it has to open, and never the whole
 * body: a body that was read in two rounds has two ranges, and the host
 * that remembers only the file makes the role open it once more.
 *
 * A body that was read as a whole has no range: the whole body is
 * missing, and the answer says so.
 */
export function missingLinesOf(
  known: readonly LineRange[] | undefined,
  wanted: readonly LineRange[],
): readonly LineRange[] {
  if (known === undefined) return wanted;
  const missing: LineRange[] = [];
  for (const range of wanted) {
    let pieces: LineRange[] = [{ from: range.from, to: range.to }];
    for (const read of known) {
      const next: LineRange[] = [];
      for (const piece of pieces) {
        if (read.to < piece.from || read.from > piece.to) {
          next.push(piece);
          continue;
        }
        if (read.from > piece.from) next.push({ from: piece.from, to: read.from - 1 });
        if (read.to < piece.to) next.push({ from: read.to + 1, to: piece.to });
      }
      pieces = next;
      if (pieces.length === 0) break;
    }
    missing.push(...pieces);
  }
  return missing;
}

/**
 * Write the ledger of the run on the disk.
 *
 * The write goes through a temporary file and a rename, so that a crash in
 * the middle of the write leaves the old ledger and not a half of one.
 */
export function writeReadPositionLedger(file: string, ledger: ReadPositionLedger): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  renameSync(temporary, file);
}

/**
 * The section of the task input that tells the role where it stands.
 *
 * The section is short on purpose: it names the bodies that changed, and
 * it names the bodies that did not in one line. A role that reads it knows
 * what it has to open, and it knows what it may leave alone.
 */
export function renderReadPositionSection(
  delta: ReadPositionDelta,
  ledgerReadable: boolean,
  maxChars = 1_200,
): string {
  const lines: string[] = [];
  if (!ledgerReadable) {
    lines.push("已读位置台账：这一轮读不出来，所以本轮不假定任何位置；请按索引自己判断要读什么。");
    return lines.join("\n");
  }
  if (delta.changed.length === 0 && delta.unchanged.length === 0) {
    lines.push("已读位置台账：本轮没有新的正文（索引为空或正文未变），没有需要重读的部分。");
    return lines.join("\n");
  }
  const changed = delta.changed.map((position) => {
    const range =
      position.lines === undefined || position.lines.length === 0
        ? ""
        : ` · 行 ${position.lines.map((line) => `${line.from}-${line.to}`).join("、")}`;
    return `${position.path}（${position.chars} 字${range}）`;
  });
  lines.push(`已读位置台账 · 需要读（新增或已改动 ${delta.changed.length} 份）：${changed.join("、")}`);
  const unchanged = delta.unchanged.map((position) => position.path);
  lines.push(
    `已读位置台账 · 不用重读（与上一轮同一份，${delta.unchanged.length} 份）：` +
      `${unchanged.join("、")}；除非你要其中的新段落，否则不要再整读。`,
  );
  const text = lines.join("\n");
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}…（台账全文在 ${READ_POSITION_LEDGER_FILE}）`;
}
