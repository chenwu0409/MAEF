/**
 * The plan of a round.
 *
 * The plan reads the package of the round and prints what a real round
 * would do. It starts no process, opens no socket, reads no credential and
 * writes no file.
 *
 * The plan is the place where the length of the task book is checked: a
 * task book that the protocol would refuse is refused here, before an
 * attempt of the round is spent.
 */

import { existsSync, readFileSync } from "node:fs";
import { readApproval } from "./approval.js";
import { missingMaterials, packageDigest } from "./digest.js";
import { captureFailure } from "./errors.js";
import { readAttemptLedger } from "./lib/attempt-ledger.js";
import { SAFETY_CODES, TASK_INPUT_MAX_CHARS, carriesContent } from "./lib/contract.js";
import { resolveRoundPaths, readRoundSpec, scopeFactsOf } from "./round-spec.js";

/**
 * Whether a plan carries content of its own.
 *
 * A heading is not content, and a placeholder is not content. Everything
 * else is. The rule itself lives in the contract of the host, so that the
 * request of a round and the plan of a round are judged by one rule.
 */
export function planCarriesContent(text: string): boolean {
  return carriesContent(text);
}

/** The answer of the plan. */
export interface PlanResult {
  ok: boolean;
  run_id: string | null;
  problems: string[];
  package_digest: string | null;
  scope_facts: Record<string, unknown> | null;
  approval: Record<string, unknown> | null;
  attempt_ledger: string | null;
  attempt_reserved: boolean | null;
  evidence_dir: string | null;
  instance_port: number | null;
  core_port: number | null;
  temp_root: string | null;
  missing_materials: string[];
  task_input_chars: number | null;
  steps: string[];
}

/** The steps that a real round would walk. */
export const PLAN_STEPS: readonly string[] = [
  "read the spec of the round and check it against the contract of the repository",
  "compute the digest of the materials of the round (the four materials and the spec)",
  "read the approval record of the owner and bind it to the digest and to the scope",
  "verify the bytes of the installation of the runtime",
  "check the materials of the round and the length of the task book",
  "read the one approved credential out of the environment and refuse the round without it",
  "check that the one attempt of the round is unused and that the two ports are free",
  "reserve the one attempt, exclusively",
  "prepare the isolated instance data of the round outside the repository",
  "hold the instruction file of the repository for the duration of the round",
  "start the isolated instance, hidden, with a random password that stays in memory",
  "wait for the readiness gate of the approved model",
  "start the Core as a resident child and read back its discovery record",
  "run the work loop with the per role permissions of the round",
  "in the finally: put the instruction file back, stop the children and verify the ports",
  "check the write face of the round",
  "write the evidence into a new file, with every secret removed",
  "export the dumps of the ledger of the round into the evidence directory",
];

/**
 * The plan of a round.
 *
 * The function never writes a file, never starts a process and never reads
 * a credential.
 */
export function planRound({
  specFile,
  approvalFile,
  now = () => Date.now(),
}: {
  specFile: string;
  approvalFile: string;
  now?: () => number;
}): PlanResult {
  const problems: string[] = [];
  const result: PlanResult = {
    ok: false,
    run_id: null,
    problems,
    package_digest: null,
    scope_facts: null,
    approval: null,
    attempt_ledger: null,
    attempt_reserved: null,
    evidence_dir: null,
    instance_port: null,
    core_port: null,
    temp_root: null,
    missing_materials: [],
    task_input_chars: null,
    steps: [...PLAN_STEPS],
  };

  let spec;
  try {
    spec = readRoundSpec(specFile);
  } catch (error) {
    problems.push(captureFailure(error, "read_spec").message);
    return result;
  }
  const paths = resolveRoundPaths(spec);
  result.run_id = spec.run_id;
  result.evidence_dir = paths.evidenceDir;
  result.attempt_ledger = paths.ledgerFile;
  result.instance_port = spec.instance_port;
  result.core_port = spec.core_port;
  result.temp_root = paths.tempRoot;

  const digest = packageDigest(spec, specFile);
  result.package_digest = digest;

  const scopeFacts = scopeFactsOf(spec, paths);
  result.scope_facts = scopeFacts;

  try {
    const approval = readApproval(approvalFile, {
      now,
      scopeFacts,
      packageDigest: digest,
      requiredRisks: spec.accepted_risks,
      requiredDependencyException: spec.accepted_dependency_exception,
    });
    result.approval = {
      approved_by: approval.approved_by,
      approved_at: approval.approved_at,
      expires_at: approval.expires_at ?? null,
      answer_source: approval.answer_source,
      package_digest: approval.package_digest,
      accepted_risks: [...spec.accepted_risks],
      accepted_dependency_exception: spec.accepted_dependency_exception,
    };
  } catch (error) {
    problems.push(captureFailure(error, "read_approval").message);
  }

  const missing = missingMaterials(spec, specFile);
  result.missing_materials = missing;
  if (missing.length > 0) {
    problems.push(`the materials of the round are missing: ${missing.join(", ")}`);
  } else if (existsSync(paths.planFile)) {
    // The execution plan is one of the materials the digest covers: an
    // empty one would be approved as it is, and the round would run
    // without a plan. A plan that has no words is refused here, with the
    // path of the file that has to be written.
    let text = "";
    let empty = false;
    try {
      text = readFileSync(paths.planFile, "utf8");
      empty = text.trim() === "";
    } catch {
      empty = false;
    }
    if (empty) {
      problems.push(`the execution plan of the round is empty: ${paths.planFile}`);
    } else if (!planCarriesContent(text)) {
      // A plan that carries only placeholders is a form that nobody
      // filled in. It is refused for the same reason an empty plan is
      // refused: the round would run without a plan of its own.
      problems.push(
        `the execution plan of the round carries no content of its own: ${paths.planFile}`,
      );
    }
  }

  if (existsSync(paths.taskInputFile)) {
    const taskInput = readFileSync(paths.taskInputFile, "utf8");
    result.task_input_chars = taskInput.length;
    if (taskInput.length > TASK_INPUT_MAX_CHARS) {
      problems.push(
        `the task book is ${taskInput.length} characters long and the contract of the host accepts at most ${TASK_INPUT_MAX_CHARS} (${SAFETY_CODES.task_input_too_long})`,
      );
    }
  } else {
    problems.push(`the task book of the round is missing: ${paths.taskInputFile}`);
  }

  const ledger = readAttemptLedger({ file: paths.ledgerFile });
  result.attempt_reserved = ledger.present;
  if (ledger.present) {
    problems.push(
      `the one attempt of this round was already reserved; the round is not run twice (${SAFETY_CODES.ledger_reserved})`,
    );
  }

  result.ok = problems.length === 0;
  return result;
}
