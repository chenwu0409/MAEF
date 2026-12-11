/**
 * The state of a round — what the panel says about "how is this round
 * going right now", and how long it has been going.
 *
 * The rule the panel used before this module existed was: the state is
 * the `state` column of the ledger, and the time is "now minus the
 * start". Both are wrong for a round that is over: a round that finished
 * in sixteen minutes was counted as nine hours, because the clock of the
 * panel kept running after the round had stopped. And a round whose
 * process died in the middle said nothing at all: it kept the label
 * `active` while the page said, in the same breath, that no process was
 * left.
 *
 * The rules here are therefore:
 *
 *   - the time of a round stops at the moment of its last record. The
 *     ledger of the host has no "ended at" column, so the last event of
 *     the round is the end of the evidence, and the end of the evidence
 *     is the end of the round;
 *   - a round that is not over is counted to now, and is only counted to
 *     the deadline when it has actually passed it;
 *   - a round that says it is running but has stopped talking — its
 *     process is gone, or it has passed its deadline, or it has written
 *     nothing for a long time — is called out as suspected stuck, with
 *     the moment of its last activity and how long ago that was. It is
 *     not silently left as "running";
 *   - a round that wrote a **terminal row** of its own is over, whatever
 *     the ledger says. The ledger has no column for the end of a round:
 *     a round that ended with its process lost kept the state `active`
 *     there, and the panel called such a round suspected stuck while it
 *     had ended long ago. A row that is older than the last record of
 *     the round belongs to an earlier attempt of it, and says nothing
 *     about the round now.
 *
 * The counting lives here, apart from the file that reads the disk, so
 * that a test can check it instead of a look at the page.
 */

/**
 * The states the ledger of a round may hold that mean the round is over.
 */
export const LEDGER_TERMINAL_STATES = ["completed", "paused", "failed", "aborted", "cancelled"];

/**
 * The states a terminal row of a round may hold.
 *
 * These are the words of the runner (`packages/maef-runner/src/round-terminal.ts`),
 * which writes the rows. A round that ended with its process lost says
 * `lost` here, and that word is not a state the ledger knows — so a
 * panel that read only the ledger called such a round "suspected
 * stuck" while it had ended long ago.
 */
export const ROUND_TERMINAL_STATES = ["completed", "failed", "refused", "lost"];

/** The states of a round that mean it is over. */
export const TERMINAL_STATES = new Set([...LEDGER_TERMINAL_STATES, ...ROUND_TERMINAL_STATES]);

/** How long a running round may say nothing before the panel calls it stuck. */
export const DEFAULT_STALE_AFTER_MS = 30 * 60 * 1000;

/** The words the panel says about a state. */
const LABELS = {
  completed: "已完成",
  paused: "已暂停",
  failed: "失败",
  aborted: "已中止",
  cancelled: "已取消",
  refused: "已拒绝",
  lost: "已中断（可续）",
  active: "进行中",
  stuck: "疑似卡住",
};

/** Parses a moment written in the ledger, and answers null when it is not one. */
function parseTime(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Picks the directory the rounds live in.
 *
 * A host of the newer releases keeps its rounds under
 * `<root>/projects/<project>/runs/<round>`. A data root that points one
 * level too high — at the runtime directory instead of the projects
 * directory — finds nothing at all, and the page then says "no round
 * has ever run here", which reads exactly like a machine that never ran.
 * When the `projects` directory is there, the panel goes down into it
 * and says on its face which root it reads.
 */
export function pickDataRoot(root, hasProjectsDirectory) {
  const base = String(root ?? "").replace(/[\\/]+$/, "");
  if (hasProjectsDirectory) return { root: base + "/projects", adjusted: true };
  return { root: base, adjusted: false };
}

/**
 * The state of one round, and how long it has been going.
 *
 * `input`:
 *
 *   - `state`: the state the ledger holds (`active`, `completed`, …);
 *   - `terminalRow`: the last terminal row of the round, when the round
 *     wrote one — `{ state, endedAt, resumable, reason, detail }`. A row
 *     that is **older than the last record of the round** is a row of an
 *     earlier attempt: the round went on after it, so the row says
 *     nothing about the round now;
 *   - `startedAt`: when the round started;
 *   - `deadlineAt`: when the round was due to be over;
 *   - `lastEventAt`: when the round wrote its last record;
 *   - `alive`: whether the process of the round is still there
 *     (`null` when the panel cannot tell);
 *   - `now`: the moment the question is asked.
 */
export function judgeRound(input = {}, options = {}) {
  const now = typeof options.now === "number" ? options.now : Date.now();
  const staleAfterMs =
    typeof options.staleAfterMs === "number" ? options.staleAfterMs : DEFAULT_STALE_AFTER_MS;
  const ledgerState = input.state ?? null;
  const startedAt = parseTime(input.startedAt);
  const deadlineAt = parseTime(input.deadlineAt);
  const lastActivityAt = parseTime(input.lastEventAt);
  const alive = input.alive === undefined ? null : input.alive;

  // The terminal row of the round is the machine's own word about the
  // end of the round. It wins over the ledger when it is not older than
  // the last record of the round: a row that is older belongs to an
  // earlier attempt of the same round, and the round went on after it.
  const row = input.terminalRow ?? null;
  const rowAt = row ? parseTime(row.endedAt ?? null) : null;
  const rowState = row ? (row.state ?? null) : null;
  const rowIsCurrent =
    rowState !== null && rowAt !== null && (lastActivityAt === null || rowAt >= lastActivityAt);

  const state = rowIsCurrent ? rowState : ledgerState;
  const terminal = TERMINAL_STATES.has(state);

  const limitMs =
    deadlineAt !== null && startedAt !== null ? Math.max(0, deadlineAt - startedAt) : null;

  const reasons = [];
  let status = state ?? "unknown";
  let endAt = null;

  if (terminal) {
    // The round is over: the last record of the round is where its time
    // stops. There is no later evidence, and the clock of the panel is
    // not evidence. A round that wrote a terminal row ended at the
    // moment of that row.
    endAt = (rowIsCurrent ? rowAt : null) ?? lastActivityAt ?? now;
  } else {
    if (deadlineAt !== null && now > deadlineAt) reasons.push("期限已过");
    if (alive === false) reasons.push("实例进程已经不在");
    if (lastActivityAt !== null && now - lastActivityAt > staleAfterMs) {
      reasons.push("已经 " + Math.floor((now - lastActivityAt) / 60000) + " 分钟没有新记录");
    }
    if (reasons.length > 0) {
      status = "stuck";
      endAt = lastActivityAt ?? now;
    } else {
      status = state === "active" ? "active" : (state ?? "unknown");
      endAt = now;
    }
  }

  const elapsedMs = startedAt !== null ? Math.max(0, endAt - startedAt) : null;
  const idleMs = lastActivityAt !== null ? Math.max(0, now - lastActivityAt) : null;
  // A round that is over is measured against the moment it ended: a
  // round that finished before its deadline did not run over. A round
  // that still says it runs is measured against now, because that is
  // how long it has been over.
  const reference = terminal ? endAt : now;
  const overDeadline = deadlineAt !== null && reference > deadlineAt;
  const overtimeMs = deadlineAt !== null ? Math.max(0, reference - deadlineAt) : 0;

  return {
    state,
    ledgerState,
    status,
    label: status === "unknown" ? "状态未知" : (LABELS[status] ?? (status ?? "状态未知")),
    terminal,
    terminalState: rowIsCurrent ? rowState : null,
    resumable: rowIsCurrent ? row.resumable === true : false,
    terminalReason: rowIsCurrent ? (row.reason ?? null) : null,
    terminalDetail: rowIsCurrent ? (row.detail ?? null) : null,
    terminalEndedAt: rowIsCurrent ? rowAt : null,
    startedAt,
    deadlineAt,
    lastActivityAt,
    limitMs,
    elapsedMs,
    idleMs,
    endAt,
    overDeadline,
    overtimeMs,
    reasons,
  };
}

/**
 * The words that explain a call, in one sentence.
 *
 * The page shows it under the state, so that a round that says it is
 * running and has not written anything for hours does not need to be
 * read twice to be understood.
 */
export function judgeSentence(judgement) {
  if (!judgement) return "";
  if (judgement.status === "stuck") {
    const since = judgement.idleMs !== null ? Math.floor(judgement.idleMs / 60000) : null;
    const last = since === null ? "" : "，最后活动在 " + since + " 分钟前";
    const over = judgement.overDeadline
      ? "，期限已过 " + Math.floor(judgement.overtimeMs / 60000) + " 分钟"
      : "";
    return "疑似卡住：" + (judgement.reasons.join("、") || "没有新记录") + last + over;
  }
  if (judgement.status === "completed") {
    return "这一轮已经走完，用时停在最后一条记录上。";
  }
  if (judgement.status === "paused") return "这一轮被宿主按契约停下，用时停在暂停的那一刻。";
  if (judgement.status === "failed") return "这一轮失败，用时停在最后一条记录上。";
  if (judgement.status === "refused") return "这一轮被拒绝，用时停在最后一条记录上。";
  if (judgement.status === "lost") {
    const resumable = judgement.resumable ? "它可以接着跑。" : "它不能接着跑。";
    return "这一轮的进程丢了，用时停在它自己写下的终态上；" + resumable;
  }
  if (judgement.overDeadline) {
    return "还在跑，但已超过期限 " + Math.floor(judgement.overtimeMs / 60000) + " 分钟。";
  }
  return "还在跑，用时随现在走。";
}
