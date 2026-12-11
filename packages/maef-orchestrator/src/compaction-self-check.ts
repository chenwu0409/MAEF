/**
 * The five questions of a compaction.
 *
 * A compaction replaces the history of a session with a summary, and a
 * summary that drops a hard constraint, a number that a decision points
 * at, or the list of the files that were changed costs the session more
 * than the tokens it saved. The review of the fourth round found no
 * acceptance of the quality of a compaction at all, and the accepted
 * answer of the framework is five questions that are asked **after** a
 * compaction, every time:
 *
 * 1. the goal of the work is still written down;
 * 2. the hard constraints of the round are still written down;
 * 3. the list of the files this session changed is still written down;
 * 4. the numbered references still resolve;
 * 5. the next step is still written down.
 *
 * The self check does not judge the truth of the summary: it judges that
 * the five things a decision needs are still there. A summary that
 * answers all five is **accepted**; a summary that misses one is
 * **refused**, and the round says which one is missing.
 */

/** The five questions, in the order they are asked. */
export const COMPACTION_SELF_CHECK_QUESTIONS: readonly string[] = Object.freeze([
  "目标还在吗？",
  "硬约束还在吗？",
  "本会话改过的文件清单还在吗？",
  "编号引用还能解析吗？",
  "下一步是什么？",
]);

/** What the session has to carry after a compaction. */
export interface CompactionFacts {
  /** The goal of the work, as it was written down. */
  readonly goal?: string | null;
  /** The hard constraints of the round. */
  readonly constraints?: readonly string[];
  /** The files this session changed. */
  readonly changed_paths?: readonly string[];
  /** The numbered references a decision may point at. */
  readonly numbered_refs?: readonly string[];
  /** The next step of the work. */
  readonly next_step?: string | null;
}

/** The verdict of the self check of one compaction. */
export interface CompactionSelfCheck {
  /** True when the five things are all there. */
  readonly ok: boolean;
  /** The questions whose answer is missing, in the order of the questions. */
  readonly missing: readonly string[];
  /** The answers that are there, keyed by the index of the question. */
  readonly answered: readonly boolean[];
}

/**
 * Ask the five questions of a compaction.
 *
 * An empty list of constraints and an empty list of changed files are
 * answers: a round with no constraint and no change has nothing to
 * carry. A goal that is missing is a missing answer.
 */
export function compactionSelfCheck(facts: CompactionFacts): CompactionSelfCheck {
  const answered: boolean[] = [
    typeof facts.goal === "string" && facts.goal.trim() !== "",
    Array.isArray(facts.constraints),
    Array.isArray(facts.changed_paths),
    Array.isArray(facts.numbered_refs),
    typeof facts.next_step === "string" && facts.next_step.trim() !== "",
  ];
  const missing = answered
    .map((has, index) => (has ? null : COMPACTION_SELF_CHECK_QUESTIONS[index]!))
    .filter((question): question is string => question !== null);
  return { ok: missing.length === 0, missing, answered };
}

/**
 * The one line that says whether a compaction may be accepted.
 *
 * The line names what was missing, so that a refusal is actionable: the
 * host that gets this line knows which of the five it has to write into
 * the summary before it compacts again.
 */
export function renderCompactionSelfCheck(check: CompactionSelfCheck): string {
  if (check.ok) {
    return "压缩自检：五问齐了（目标／硬约束／改动清单／编号引用／下一步），这一份摘要可以接受。";
  }
  return `压缩自检：缺 ${check.missing.length} 项（${check.missing.join("、")}），这一份摘要不接受，补齐后再压。`;
}
