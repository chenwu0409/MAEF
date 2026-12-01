/**
 * The ledger of the one attempt of a round.
 *
 * The ledger is read, never written and never reset here. A ledger that is
 * missing, that is damaged or that describes another round is a refusal:
 * the runner never guesses what happened.
 *
 * 提升自 `scripts/three-role-run-13/lib/run-13-runner.mjs`
 * （`readAttemptLedger`），原件留档未改。
 */

import { existsSync, readFileSync } from "node:fs";
import { ATTEMPT_LEDGER_SCOPE, SAFETY_CODES } from "./contract.js";

/** The content of the ledger of the one attempt of a round. */
export interface AttemptLedger {
  scope: string;
  package_digest: string;
  approved_by: string;
  approved_at: string;
  reserved_at: string;
  accepted_risks: string[];
  accepted_dependency_exception: string;
}

/** The answer of the reading of the ledger. */
export interface AttemptLedgerVerdict {
  ok: boolean;
  present: boolean;
  payload: Record<string, unknown> | null;
  file: string;
  reason: string | null;
  code: string | null;
}

/** Read the ledger of the one attempt of a round. */
export function readAttemptLedger({ file }: { file: string }): AttemptLedgerVerdict {
  if (!existsSync(file)) {
    return { ok: false, present: false, payload: null, file, reason: null, code: null };
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {
      ok: false,
      present: true,
      payload: null,
      file,
      reason:
        "the ledger of the attempt is damaged; the run does not delete it and does not reset it",
      code: SAFETY_CODES.ledger_damaged,
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      present: true,
      payload: null,
      file,
      reason:
        "the ledger of the attempt is damaged; the run does not delete it and does not reset it",
      code: SAFETY_CODES.ledger_damaged,
    };
  }
  const payload = parsed as Record<string, unknown>;
  if (payload["scope"] !== ATTEMPT_LEDGER_SCOPE) {
    return {
      ok: false,
      present: true,
      payload,
      file,
      reason: "the ledger of the attempt describes another round; it is never used for this round",
      code: SAFETY_CODES.ledger_damaged,
    };
  }
  return { ok: true, present: true, payload, file, reason: null, code: null };
}

/** The payload that the runner writes into the ledger of the attempt. */
export function attemptLedgerPayload({
  packageDigest,
  approvedBy,
  approvedAt,
  reservedAt,
  acceptedRisks,
  acceptedDependencyException,
}: {
  packageDigest: string;
  approvedBy: string;
  approvedAt: string;
  reservedAt: string;
  acceptedRisks: string[];
  acceptedDependencyException: string;
}): AttemptLedger {
  return {
    scope: ATTEMPT_LEDGER_SCOPE,
    package_digest: packageDigest,
    approved_by: approvedBy,
    approved_at: approvedAt,
    reserved_at: reservedAt,
    accepted_risks: [...acceptedRisks],
    accepted_dependency_exception: acceptedDependencyException,
  };
}
