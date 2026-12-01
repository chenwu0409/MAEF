/**
 * The resume of a round.
 *
 * The resume is the **entrance of the decision of a human**: it mounts the
 * same session store and the same ledger of the round again, with the same
 * run id, hands the words of the owner back to the Orchestrator as a
 * `note`, and goes on.
 *
 * It never runs a finished step a second time and it never consumes the
 * one attempt of the round a second time: the ledger of the attempt has to
 * be reserved already, and the resume only reads it.
 */

import { SAFETY_CODES } from "./lib/contract.js";
import { executeRound, RunDeps, RunOutcome } from "./run.js";

/**
 * Resume a round with the words of the owner.
 *
 * A resume without words is refused: the resume is the entrance of a
 * decision of a human, and a decision without words is not a decision.
 */
export async function resumeRound({
  specFile,
  approvalFile,
  note = "",
  env = {},
  deps = {},
  budgetGrantFile = null,
  releaseDispatchId = null,
}: {
  specFile: string;
  approvalFile: string;
  note?: string;
  env?: Record<string, string | undefined>;
  deps?: RunDeps;
  /**
   * The file of the grant of the owner for this round.
   *
   * The grant of the owner gives a round more dispatches, more time or
   * more room for its messages. It travels outside the frozen materials
   * of the round, because the digest of the materials is bound to the
   * ledger of the attempt: a grant inside a material would break the
   * binding of the resume.
   */
  budgetGrantFile?: string | null;
  /**
   * The dispatch whose unknown effect the owner accepts.
   *
   * The host may not settle an unknown dispatch on its own: the name of
   * the dispatch is the name of a decision of a human.
   */
  releaseDispatchId?: string | null;
}): Promise<RunOutcome> {
  const words = typeof note === "string" ? note.trim() : "";
  if (words === "") {
    return {
      ok: false,
      refused: true,
      reason: `a resume needs the words of the owner (${SAFETY_CODES.resume_no_note})`,
      code: SAFETY_CODES.resume_no_note,
      mode: "resume",
      run_id: null,
      package_digest: null,
      steps: [],
      evidence: null,
      file: null,
      dumps: [],
      failures: [],
      violations: [],
      exitCode: 3,
    };
  }
  return executeRound({
    mode: "resume",
    specFile,
    approvalFile,
    env,
    deps,
    note: words,
    budgetGrantFile,
    releaseDispatchId,
  });
}
