/**
 * The handover note of a round.
 *
 * A session that ends without a note loses its state: the next session
 * reads the files again, repeats the work and fills the window that the
 * compaction had just emptied. The measurement of the review says what a
 * note is worth: a new session that starts at **11,126 tokens** (5.4%
 * of the window) against a session that starts at **24%–30%** after a
 * compaction that keeps the old content, and a note of 2,840 characters
 * costs about **950–1,210 tokens** -- about forty times cheaper.
 *
 * The shape of the note is fixed by the decision of the owner of the
 * 26th of November 2026 (the minimum content list of the handover) and
 * it has six parts:
 *
 * 1. the **goal** of the work;
 * 2. the **files that were changed** and their versions;
 * 3. the **result of the verification**;
 * 4. the **blockers**;
 * 5. the **next step**;
 * 6. the **questions that wait for the owner**.
 *
 * The note has a budget of about 1,200 characters. A note that does not
 * fit is cut by the least important part, and the cut is said out loud:
 * a handover that hides what it dropped is a handover that lies.
 */

import { shapePackage, type PackageEntry } from "./source-index.js";

/** The budget of the note, in characters. */
export const HANDOVER_MAX_CHARS = 1_200;

/** What the round hands over. */
export interface HandoverInput {
  /** The goal of the work. */
  readonly goal: string;
  /** The files that were changed, with the version of each of them. */
  readonly changed?: readonly { readonly path: string; readonly version?: string }[];
  /** The result of the verification. */
  readonly verification?: readonly string[];
  /** The blockers of the round. */
  readonly blockers?: readonly string[];
  /** The next step of the work. */
  readonly next_step?: string;
  /** The questions that wait for the owner. */
  readonly pending_decisions?: readonly string[];
}

/** The note of the handover, and what it had to drop. */
export interface HandoverNote {
  /** The text of the note. */
  readonly text: string;
  /** True when the note fits in the budget. */
  readonly within_budget: boolean;
  /** The parts that were dropped to fit in the budget. */
  readonly dropped: readonly string[];
  /** The characters the note carries. */
  readonly chars: number;
}

/** The six parts of the note, in the order they are written. */
const SECTIONS = ["目标", "已改文件与版本", "验证结果", "阻塞", "下一步", "待裁定项"] as const;

/**
 * The note of the handover of a round.
 *
 * The changed files are written **once**, at the top, with their
 * versions: the fourth round of the review measured 4,048 characters of
 * the same source reference written again under every entry of a
 * package, and the fix is a top level index and a reference in every
 * entry.
 */
export function renderHandoverNote(input: HandoverInput, budget = HANDOVER_MAX_CHARS): HandoverNote {
  const changed = input.changed ?? [];
  const entries: PackageEntry[] = changed.map((file, index) => ({
    id: `changed-${index}`,
    body: `已改文件与版本：${file.path}${file.version === undefined ? "" : `（版本 ${file.version}）`}`,
    source_path: file.path,
  }));
  const shaped = shapePackage(entries);
  const lines: string[] = [];
  lines.push(`目标：${input.goal.trim() === "" ? "（未写）" : input.goal.trim()}`);
  if (shaped.sources.length > 0) {
    lines.push(
      "已改文件与版本（一次列全，下面的条目只引用它）：" +
        shaped.sources
          .map((source) => {
            const file = changed.find((entry) => entry.path === source.path);
            return `${source.path}${file?.version === undefined ? "" : `（版本 ${file.version}）`}`;
          })
          .join("、"),
    );
  }
  const verification = input.verification ?? [];
  lines.push(`验证结果：${verification.length === 0 ? "（没有记）" : verification.join("；")}`);
  const blockers = input.blockers ?? [];
  lines.push(`阻塞：${blockers.length === 0 ? "（无）" : blockers.join("；")}`);
  lines.push(`下一步：${input.next_step === undefined || input.next_step.trim() === "" ? "（未写）" : input.next_step.trim()}`);
  const decisions = input.pending_decisions ?? [];
  lines.push(`待裁定项：${decisions.length === 0 ? "（无）" : decisions.join("；")}`);

  let text = lines.join("\n");
  const dropped: string[] = [];
  if (text.length > budget) {
    // The note is cut by the least important part first: the questions
    // that wait for the owner come before the verification, and the
    // verification comes before the goal, because the goal is the one
    // part that may never be missing.
    const order = ["待裁定项", "验证结果", "阻塞", "已改文件与版本（一次列全，下面的条目只引用它）："];
    let index = 0;
    while (text.length > budget && index < order.length) {
      const marker = order[index]!;
      const at = text.indexOf(`${marker}`);
      if (at >= 0) {
        const end = text.indexOf("\n", at);
        const last = end < 0 ? text.length : end;
        text = `${text.slice(0, at)}${marker}（这一段没有写进交接说明）${text.slice(last)}`;
        dropped.push(marker);
      }
      index += 1;
    }
    if (text.length > budget) text = `${text.slice(0, budget)}…`;
  }
  return { text, within_budget: text.length <= budget, dropped, chars: text.length };
}

/** The names of the six parts, for the reader that checks the shape. */
export const HANDOVER_SECTIONS = SECTIONS;
