/**
 * The package of the runner of a round.
 *
 * The runner reads the spec of a round, checks it against the contract of
 * the repository, binds the approval record of the owner to it and runs
 * one attempt of the round.
 *
 * The three entrances are:
 *
 * - `planRound`: a check without a side effect;
 * - `runRound`: one attempt of the round;
 * - `resumeRound`: the entrance of the decision of a human.
 */

export * from "./errors.js";
export * from "./approval.js";
export * from "./continuation.js";
export * from "./digest.js";
export * from "./json-schema.js";
export * from "./plan.js";
export * from "./resume.js";
export * from "./round-spec.js";
export * from "./run.js";
export * from "./report.js";
export * from "./prepare.js";
export * from "./model-choice.js";
export * from "./task-binding.js";
export * from "./lib/attempt-ledger.js";
export * from "./lib/contract.js";
export * from "./lib/dumps.js";
export * from "./lib/env.js";
export * from "./lib/instruction-file.js";
export * from "./lib/lifecycle.js";
export * from "./lib/readiness.js";
export * from "./lib/redact.js";
export * from "./lib/runtime-guard.js";
export * from "./lib/sop-fingerprint.js";
export * from "./lib/workspace.js";
export * from "./lib/write-face.js";

export { readRecoveryRun } from "./recovery-state.js";
