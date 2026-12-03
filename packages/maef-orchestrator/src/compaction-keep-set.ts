/**
 * What survives a compaction of a session.
 *
 * The measurement of the fourth round of the review says what a
 * compaction may keep and what it may not:
 *
 * - keeping the **whole file** of a source that the session changed is
 *   **1.252 times** more expensive than letting the session read it
 *   back (347 compaction windows, 72 of them cheaper to keep): a
 *   compaction that keeps whole files pays more than it saves;
 * - keeping the **change** of the session costs **2.6%** and is the only
 *   form that pays for itself;
 * - turning `keep.tokens` up does not help: 60.9% of the read back falls
 *   outside the keep region.
 *
 * So the keep set of the host holds the **changes of this session** and
 * never the whole file. The module is the one truth of that rule: it
 * builds the keep set, it measures it against the whole files it
 * replaces, and it says out loud when a keep set is **not** cheaper --
 * because a keep set that costs more than the whole files is the trap
 * the measurement found, and a host that does not see the trap repeats
 * it.
 *
 * The hard constraints are the **zero compression zone**: they are always
 * in the keep set, and they are carried as a reference (a path and a
 * digest) instead of a payload, because a hard constraint that is copied
 * into every compaction window is a payload that grows with every
 * window.
 */

/** One file that the session changed during the round. */
export interface ChangedFile {
  /** The path of the file, as the session knows it. */
  readonly path: string;
  /** The digest of the file after the change. */
  readonly sha256: string;
  /** The size of the whole file, in characters. */
  readonly whole_chars: number;
  /** The size of the change of this session, in characters. */
  readonly change_chars: number;
  /** The number of the lines the change touched. */
  readonly changed_lines: number;
  /**
   * True when the file carries a hard constraint of the round.
   *
   * A hard constraint is in the zero compression zone: it is never
   * compacted away, and it is carried as a reference.
   */
  readonly hard_constraint?: boolean;
}

/** One entry of the keep set. */
export interface KeepSetEntry {
  /** The path of the file. */
  readonly path: string;
  /** `change` for the change of the session, `hard_constraint` for a rule. */
  readonly kind: "change" | "hard_constraint";
  /** The characters this entry carries. */
  readonly chars: number;
  /** The digest of the file the entry points at. */
  readonly sha256: string;
  /** The lines the change touched; zero for a rule. */
  readonly changed_lines: number;
}

/**
 * The verdict of a keep set.
 *
 * `cheaper_than_whole` says that the keep set costs less than the whole
 * files it replaces. `not_cheaper_than_whole` says the opposite, and it
 * is the trap: the host has to drop the whole files from the keep set
 * and let the session read them back instead.
 */
export type KeepSetVerdict = "cheaper_than_whole" | "not_cheaper_than_whole";

/** The keep set of one session. */
export interface KeepSet {
  /** The entries, in the order they were given. */
  readonly entries: readonly KeepSetEntry[];
  /** The characters the whole set carries. */
  readonly kept_chars: number;
  /** The characters the whole files of the same paths would carry. */
  readonly whole_chars: number;
  /** `kept_chars` over `whole_chars`, as a percentage. */
  readonly ratio_pct: number;
  /** What the measurement of the set says. */
  readonly verdict: KeepSetVerdict;
}

/**
 * The keep set of the changes of a session.
 *
 * The set holds the change of every file the session touched, and it
 * holds a hard constraint as a reference. A file that the session did
 * not change is not in the set at all: a compaction that keeps a file
 * that did not change pays for a body the session already has.
 */
export function buildKeepSet(changes: readonly ChangedFile[]): KeepSet {
  const entries: KeepSetEntry[] = [];
  let kept = 0;
  let whole = 0;
  for (const change of changes) {
    const isRule = change.hard_constraint === true;
    const chars = isRule ? 0 : Math.max(0, change.change_chars);
    entries.push({
      path: change.path,
      kind: isRule ? "hard_constraint" : "change",
      chars,
      sha256: change.sha256,
      changed_lines: isRule ? 0 : Math.max(0, change.changed_lines),
    });
    kept += chars;
    whole += Math.max(0, change.whole_chars);
  }
  const ratioPct = whole === 0 ? 0 : (kept / whole) * 100;
  return {
    entries,
    kept_chars: kept,
    whole_chars: whole,
    ratio_pct: ratioPct,
    verdict: whole === 0 || kept <= whole ? "cheaper_than_whole" : "not_cheaper_than_whole",
  };
}

/**
 * The paths of the hard constraints of a set: the zero compression zone.
 *
 * A hard constraint is never dropped from a compaction. The zone is a
 * list of paths, and the host that renders a keep set keeps those paths
 * in every window it writes.
 */
export function zeroCompressionZoneOf(changes: readonly ChangedFile[]): readonly string[] {
  return changes.filter((change) => change.hard_constraint === true).map((change) => change.path);
}

/**
 * The one line that tells the session what survived its compaction.
 *
 * The line says what was measured -- the characters kept, the characters
 * of the whole files they replace and the ratio -- and it says what the
 * session has to do: open the files it still needs, or read them back.
 */
export function renderKeepSetNote(keepSet: KeepSet, budget = 400): string {
  const changes = keepSet.entries.filter((entry) => entry.kind === "change");
  const rules = keepSet.entries.filter((entry) => entry.kind === "hard_constraint");
  const parts: string[] = [];
  parts.push(
    `压缩保留区：保留本会话的改动 ${changes.length} 处（${keepSet.kept_chars} 字），` +
      `整份文件同一批路径为 ${keepSet.whole_chars} 字（${keepSet.ratio_pct.toFixed(1)}%）。`,
  );
  if (keepSet.verdict === "not_cheaper_than_whole") {
    parts.push("这一批保留区不比整份文件便宜：按实测，整份文件贵 1.252 倍，所以请改回按需读，不要整读。");
  } else {
    parts.push("只保住改动，不保住整份文件（实测：保住整份文件贵 1.252 倍，保住改动的代价 2.6%）。");
  }
  if (rules.length > 0) {
    parts.push(`零压缩区（硬约束，不可丢）：${rules.map((entry) => entry.path).join("、")}`);
  }
  if (changes.length > 0) {
    parts.push(`改过的文件：${changes.map((entry) => `${entry.path}（${entry.changed_lines} 行）`).join("、")}`);
  }
  const text = parts.join(" ");
  return text.length <= budget ? text : `${text.slice(0, budget)}…`;
}
