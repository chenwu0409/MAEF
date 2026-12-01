/**
 * The approval record of the round.
 *
 * The record is written by the owner and read by the runner. It is refused
 * when it is missing, when it is not an approval, when it does not name a
 * human answer source, when it is older than a day or already expired, when
 * it was written for other materials of the round, when its scope is not
 * the scope of the spec, when it does not accept exactly the risks that the
 * spec names, or when it does not name the limited dependency risk of the
 * round.
 */

import { existsSync, readFileSync } from "node:fs";
import { APPROVAL_MAX_AGE_MS, MACHINE_ANSWER_SOURCES, SAFETY_CODES } from "./lib/contract.js";
import { RunRefused } from "./errors.js";

/** The approval record of a round. */
export interface ApprovalRecord {
  scope: string;
  status: string;
  approved_by: string;
  approved_at: string;
  expires_at?: string;
  answer_source: string;
  package_digest: string;
  scope_facts?: Record<string, unknown>;
  accepted_risks: string[];
  accepted_dependency_exception: string;
  [key: string]: unknown;
}

/** True when two values are the same, field by field. */
export function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    return left.every((entry, index) => deepEqual(entry, right[index]));
  }
  if (left === null || right === null) return false;
  if (typeof left !== "object" || typeof right !== "object") return false;
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  if (!leftKeys.every((key, index) => key === rightKeys[index])) return false;
  return leftKeys.every((key) => deepEqual(leftRecord[key], rightRecord[key]));
}

/**
 * Read the approval record of the owner and bind it to the round.
 *
 * The function never writes a record and never signs one.
 */
export function readApproval(
  file: string,
  {
    now = () => Date.now(),
    scopeFacts = null,
    packageDigest: expectedDigest = null,
    requiredRisks = [] as string[],
    requiredDependencyException = null as string | null,
  }: {
    now?: () => number;
    scopeFacts?: Record<string, unknown> | null;
    packageDigest?: string | null;
    requiredRisks?: string[];
    requiredDependencyException?: string | null;
  } = {},
): ApprovalRecord {
  const refuse = (message: string, code: string = SAFETY_CODES.approval_incomplete): RunRefused =>
    new RunRefused(`${message} (${code})`, { code, safe: true });

  if (typeof file !== "string" || file === "") {
    throw new RunRefused(
      `the run has no approval record; the owner has to approve it in writing first (${SAFETY_CODES.approval_missing})`,
      { code: SAFETY_CODES.approval_missing, safe: true },
    );
  }
  if (!existsSync(file)) {
    throw new RunRefused(
      `the approval record of the run does not exist (${SAFETY_CODES.approval_missing})`,
      { code: SAFETY_CODES.approval_missing, safe: true },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new RunRefused(
      `the approval record of the run is not valid JSON (${SAFETY_CODES.approval_invalid_json})`,
      { code: SAFETY_CODES.approval_invalid_json, safe: true },
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw refuse("the approval record of the run is not an object");
  }
  const record = parsed as ApprovalRecord;
  if (typeof record.scope !== "string" || record.scope.trim() === "") {
    throw refuse("the approval record does not name the scope of the run");
  }
  if (record.status !== "approved") {
    throw refuse("the approval record of the run is not an approval");
  }
  if (typeof record.approved_by !== "string" || record.approved_by.trim() === "") {
    throw refuse("the approval record does not name the person who approved the run");
  }
  if (typeof record.approved_at !== "string" || record.approved_at.trim() === "") {
    throw refuse("the approval record does not carry the time of the approval");
  }
  const approvedAt = Date.parse(record.approved_at);
  if (!Number.isFinite(approvedAt)) {
    throw refuse("the time of the approval is not a date");
  }
  const current = now();
  if (approvedAt > current + 60_000) {
    throw refuse("the time of the approval lies in the future");
  }
  if (current - approvedAt > APPROVAL_MAX_AGE_MS) {
    throw refuse("the approval record of the run is older than a day");
  }
  if (typeof record.expires_at !== "string" || record.expires_at.trim() === "") {
    throw refuse("the approval record does not carry an expiry");
  }
  const expiry = Date.parse(record.expires_at);
  if (!Number.isFinite(expiry)) {
    throw refuse("the expiry of the approval record is not a date");
  }
  if (expiry <= current) {
    throw refuse("the approval record of the run has expired");
  }
  if (typeof record.answer_source !== "string" || record.answer_source.trim() === "") {
    throw refuse("the approval record does not name the source of the answer of the owner");
  }
  if (MACHINE_ANSWER_SOURCES.includes(record.answer_source.trim().toLowerCase())) {
    throw refuse(
      "the approval record does not carry an answer of a human; the source of the answer is a machine",
    );
  }
  if (typeof record.package_digest !== "string" || record.package_digest.trim() === "") {
    throw refuse("the approval record does not carry the digest of the materials of the run");
  }
  if (typeof expectedDigest === "string" && expectedDigest !== "") {
    if (record.package_digest.trim().toLowerCase() !== expectedDigest.trim().toLowerCase()) {
      throw refuse(
        "the approval record was written for other materials of the run; it does not approve these materials",
      );
    }
  }
  if (scopeFacts !== null) {
    if (record.scope_facts === undefined || record.scope_facts === null) {
      throw refuse("the approval record does not carry the scope of the run");
    }
    if (!deepEqual(record.scope_facts, scopeFacts)) {
      throw refuse("the scope of the approval record is not the scope of this round");
    }
  }
  if (!Array.isArray(record.accepted_risks) || record.accepted_risks.length === 0) {
    throw refuse("the approval record does not carry the risks that the owner accepts");
  }
  const accepted = record.accepted_risks.filter((entry) => typeof entry === "string");
  if (accepted.length !== record.accepted_risks.length) {
    throw refuse("the approval record carries a risk that is not named by a name");
  }
  const unknown = accepted.filter((entry) => !requiredRisks.includes(entry));
  if (unknown.length > 0) {
    throw refuse("the approval record accepts a risk that this round does not name");
  }
  const missing = requiredRisks.filter((entry) => !accepted.includes(entry));
  if (missing.length > 0) {
    throw refuse(`the approval record does not accept the risk ${missing.join(", ")} of this round`);
  }
  if (requiredDependencyException !== null) {
    if (record.accepted_dependency_exception !== requiredDependencyException) {
      throw refuse(
        `the approval record does not accept the limited dependency risk ${requiredDependencyException} of this round`,
      );
    }
  }
  return record;
}
