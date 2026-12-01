/**
 * The renderer of the work-loop progress board.
 *
 * There is **one** renderer for the board: the CLI (`maef work-loop status
 * --format text`) and the desktop panel render the same snapshot with it,
 * and the text of the two is the same word for word.
 *
 * The renderer is **pure**: it uses no built-in of Node and no package of a
 * third party. It writes what the snapshot says and nothing else: no number
 * is invented, no moment is formatted in the locale of the machine and no
 * state is called "running" that the snapshot does not call so.
 */

import type { ProgressBoard } from "./progress-view.js";

/**
 * Render the board of a snapshot.
 *
 * The text names the run and the moment of the write, because a snapshot
 * that is read later is a picture of an earlier moment and nobody may read
 * it as the state of the run now.
 */
export function renderProgressBoard(board: ProgressBoard): string {
  const lines: string[] = [];
  lines.push("工作循环进度看板");
  lines.push(`运行标识: ${board.runId}`);
  lines.push(`快照写入时刻: ${board.writtenAt}`);
  lines.push(`运行状态: ${board.state}`);
  lines.push(`任务引用: ${board.taskRef}`);
  lines.push(`项目引用: ${board.projectRef}`);
  lines.push(`开始时刻: ${board.startedAt}`);
  lines.push(`期限时刻: ${board.deadlineAt}`);
  lines.push(
    `预算: 总量 ${board.budget.total} / 预留 ${board.budget.reserved} / 已用 ${board.budget.consumed}`,
  );

  lines.push("派发时间线:");
  if (board.dispatches.length === 0) {
    lines.push("  （还没有派发）");
  } else {
    for (const dispatch of board.dispatches) {
      lines.push(
        `  ${dispatch.seq}  ${dispatch.source} -> ${dispatch.targetRole}  状态 ${dispatch.status}  消息键 ${dispatch.messageKey}`,
      );
    }
  }

  lines.push("报告回执:");
  if (board.reports.length === 0) {
    lines.push("  （还没有报告）");
  } else {
    for (const report of board.reports) {
      const outcome = report.outcome.trim() === "" ? "（没有结论）" : report.outcome;
      lines.push(`  ${report.role}  结论 ${outcome}  报告 ${report.reportId}`);
    }
  }

  lines.push("暂停原因:");
  if (board.pauses.length === 0) {
    lines.push("  （没有暂停）");
  } else {
    for (const pause of board.pauses) {
      lines.push(`  - ${pause.reason}: ${pause.knownState}`);
      for (const step of pause.nextSteps) {
        lines.push(`      下一步: ${step}`);
      }
    }
  }

  lines.push(`阻塞原因: ${board.blockedReason === null ? "（无）" : board.blockedReason}`);
  lines.push(`快照说明: ${board.freshness.note}`);
  return lines.join("\n");
}

/**
 * Render the board of a run that has no progress.
 *
 * The board says that it has none and why. It never shows a number that it
 * did not read.
 */
export function renderProgressUnavailable(reason: string): string {
  return `没有可用的进度\n原因: ${reason}`;
}
