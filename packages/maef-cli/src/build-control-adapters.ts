/**
 * The real adapters of the thin control of the Build assistant.
 *
 * The adapters are the wiring, not the boundary: they read the standard
 * report of the runner, resolve a continue decision in the real approval
 * source of the owner, and continue the round through the standard runner.
 * No adapter is supplied by the caller of the control, and none of them
 * widens the scope of the round.
 *
 * Four things are checked here that a stub cannot check:
 *
 * - the run of the report is the run that the control is bound to;
 * - the approval source is the trusted one of the host, and it is never
 *   named by the request: the request may name a decision, never a place
 *   where a decision may be read from;
 * - a decision is an approval record of the owner, and it is verified
 *   with the SAME reader that the runner uses for the approval of the
 *   round: the digest of the materials, the facts of the scope, the
 *   accepted risks, the age of the record and the human source of the
 *   answer are checked by that reader, not by this file;
 * - a decision is spent once, across processes, by an exclusive marker
 *   that follows the CONTENT of the decision and not the name of its file.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  packageDigest,
  readApproval,
  readRoundReport,
  readRoundSpec,
  repositoryRoot,
  resolveRoundPaths,
  scopeFactsOf,
} from "../../maef-runner/dist/index.js";
import { isInsideScope, parsePathRule } from "@maef/orchestrator";
import { resumeRoundCommand } from "./round-commands.js";
import {
  createBuildControl,
  decisionIdentity,
  observe,
  type ControlTarget,
  type ContinueDecision,
} from "./build-control.js";

/** The wiring of the thin control. */
export interface BuildControlWiring {
  /** The frozen spec of the round (the prepared one). */
  readonly specFile: string;
  /**
   * The approval record of the round that a continue reuses.
   *
   * It is the record that the round already has: a continue does not
   * approve anything new.
   */
  readonly approvalFile?: string;
  /**
   * The trusted directory of the approval records of the owner.
   *
   * This is the wiring of the host, not a field of a request: the caller
   * of the control names a decision, never the place where decisions are
   * read from. The default is the directory of the trusted root.
   */
  readonly approvalsDir?: string;
  /** The environment of the runner (the credential is read by the runner). */
  readonly env?: Record<string, string | undefined>;
  /** The clock of the control. */
  readonly now?: () => number;
}

/**
 * The binding of the decisions of one round.
 *
 * Every decision of the round has to bind itself to the same run, to the
 * same materials and to the same scope. These are the facts that the
 * reader of the approval of the runner checks.
 */
export interface DecisionBinding {
  readonly run_id: string;
  readonly package_digest: string;
  readonly scope_facts: Record<string, unknown>;
  readonly required_risks: readonly string[];
  readonly required_dependency_exception: string;
}

/** The run and the materials that the control is bound to. */
export function controlTargetOf(specFile: string): ControlTarget {
  const spec = readRoundSpec(specFile);
  const report = readRoundReport({ specFile });
  if (!report.run_id) {
    throw new Error("CONTROL_RUN_UNAVAILABLE");
  }
  return Object.freeze({
    run_id: report.run_id,
    package_digest: packageDigest(spec, specFile),
  });
}

/** The binding that the decisions of the round have to carry. */
export function controlBindingOf(specFile: string): DecisionBinding {
  const spec = readRoundSpec(specFile);
  const target = controlTargetOf(specFile);
  return {
    // The run of the binding is the run of the ledger: it is the run that
    // a continue touches, and it is the run that the decision names.
    run_id: target.run_id,
    package_digest: target.package_digest,
    scope_facts: scopeFactsOf(spec, resolveRoundPaths(spec)),
    required_risks: [...spec.accepted_risks],
    required_dependency_exception: spec.accepted_dependency_exception,
  };
}

/** The directory in which the spent decisions of a round are marked. */
export function decisionLockDir(specFile: string): string {
  const spec = readRoundSpec(specFile);
  return join(spec.temp_root, "decision-consumption");
}

/**
 * The trusted directory of the approval records of the owner.
 *
 * It is derived from the trusted root of the framework and it is never
 * taken from a request: a request may name a decision, not a place where
 * decisions are read from.
 */
export function trustedApprovalsDir(root: string = repositoryRoot()): string {
  return join(root, "docs", "approvals");
}

/**
 * The file of one decision inside the trusted approval directory.
 *
 * The name of the decision is checked, and the file has to live in the
 * directory itself: a record that an assistant wrote somewhere else is
 * not an approval, and one that is not in the directory is not read.
 */
export function approvalFileOf(approvalsDir: string, decisionId: string): string | null {
  if (!/^[A-Za-z0-9._-]{1,160}$/.test(decisionId) || decisionId === "." || decisionId === "..") {
    return null;
  }
  const dir = resolve(approvalsDir);
  const file = join(dir, `${decisionId}.json`);
  if (dirname(file) !== dir || !existsSync(file)) return null;
  return file;
}

/**
 * Reads a continue decision out of the real approval source.
 *
 * The decision is an approval record of the owner, and it is verified
 * with the reader of the runner: the record has to be an approval of a
 * human, it has to be bound to the materials and to the scope of this
 * round, it has to accept the risks of this round, and it has to be
 * inside its own expiry. A record that only says `approved` and names a
 * source of its own is refused here.
 *
 * A record that is not there is `null`. A record that is there and does
 * not verify is an error: the two are not the same thing, and the caller
 * has to say which one it is.
 */
export function readApprovalDecision(
  approvalsDir: string,
  decisionId: string,
  binding?: DecisionBinding,
  now: () => number = Date.now,
): unknown {
  const file = approvalFileOf(approvalsDir, decisionId);
  if (!file) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    throw Object.assign(new Error("the decision of the owner is not valid JSON"), { code: "CONTROL_DECISION_UNVERIFIED" });
  }
  if (binding) {
    try {
      // The same reader that the runner uses for the approval of the
      // round: the age, the expiry, the human source of the answer, the
      // digest of the materials, the facts of the scope and the accepted
      // risks are checked there and not here.
      readApproval(file, {
        now,
        scopeFacts: binding.scope_facts,
        packageDigest: binding.package_digest,
        requiredRisks: [...binding.required_risks],
        requiredDependencyException: binding.required_dependency_exception,
      });
    } catch (error) {
      const message = error !== null && typeof error === "object"
        && typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message : "the decision of the owner does not verify";
      throw Object.assign(new Error(message), { code: "CONTROL_DECISION_UNVERIFIED" });
    }
    const record = parsed as { scope?: unknown };
    if (record.scope !== binding.run_id) {
      throw Object.assign(
        new Error("the decision of the owner approves another round"),
        { code: "CONTROL_DECISION_UNVERIFIED" },
      );
    }
  }
  return parsed;
}

/**
 * Finds the approval record that the round already has.
 *
 * The record is the one whose scope is the round and whose digest is the
 * digest of the materials of the round. A record that does not match is
 * not used: a continue never runs against another round.
 */
export function findRoundApproval(approvalsDir: string, roundId: string, digest: string): string | null {
  const dir = resolve(approvalsDir);
  let names: string[];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith(".json"));
  } catch {
    return null;
  }
  for (const name of names.sort()) {
    let record: { scope?: unknown; run_id?: unknown; status?: unknown; package_digest?: unknown };
    try {
      record = JSON.parse(readFileSync(join(dir, name), "utf8")) as typeof record;
    } catch {
      continue;
    }
    const scope = String(record.scope ?? record.run_id ?? "");
    if (scope === roundId && record.status === "approved" && record.package_digest === digest) {
      return join(dir, name);
    }
  }
  return null;
}

/**
 * Spends a decision once, across processes.
 *
 * The marker is named after the CONTENT of the decision: a copy of the
 * approval under another name has the same identity, and it is spent once.
 * The marker is created exclusively, so that of two processes that try at
 * the same moment exactly one wins. The marker is not removed, so a
 * decision can never be spent twice, not even after a crash.
 */
export function consumeDecisionOnce(
  lockDir: string,
  decisionId: string,
  decision: ContinueDecision,
  binding: ControlTarget,
  now: () => number = Date.now,
): { ok: boolean; code?: string } {
  const identity = decisionIdentity(decision);
  const marker = join(lockDir, `${identity}.json`);
  try {
    mkdirSync(lockDir, { recursive: true });
    writeFileSync(marker, `${JSON.stringify({
      decision_identity: identity,
      decision_id: decisionId,
      run_id: binding.run_id,
      package_digest: binding.package_digest,
      approved_by: decision.approved_by,
      approved_at: decision.approved_at,
      answer_source: decision.answer_source,
      consumed_at: new Date(now()).toISOString(),
    }, null, 2)}\n`, { flag: "wx", encoding: "utf8" });
    return { ok: true };
  } catch (error) {
    const code = error !== null && typeof error === "object"
      && (error as { code?: unknown }).code === "EEXIST" ? "EEXIST" : "ERROR";
    return { ok: false, code: code === "EEXIST" ? "CONTROL_DECISION_CONSUMED" : "CONTROL_DECISION_LOCK_FAILED" };
  }
}

/**
 * The draft of a continue decision.
 *
 * The draft is not an approval: its status is `draft` and its fields of
 * the owner are empty. It carries the binding of the round and the
 * fingerprint of the observation, so that nobody has to type them.
 */
export function decisionDraft(specFile: string, fingerprint?: string): Record<string, unknown> {
  const target = controlTargetOf(specFile);
  const binding = controlBindingOf(specFile);
  const observed = observe(readRoundReport({ specFile, runId: target.run_id }));
  const observedFingerprint = observed.ok ? observed.fingerprint : "";
  return {
    status: "draft",
    action: "continue_existing",
    scope: binding.run_id,
    run_id: target.run_id,
    package_digest: target.package_digest,
    observation_fingerprint: fingerprint ?? observedFingerprint,
    approved_by: "",
    approved_at: "",
    expires_at: "",
    answer_source: "",
    note: "",
    scope_facts: binding.scope_facts,
    accepted_risks: [...binding.required_risks],
    accepted_dependency_exception: binding.required_dependency_exception,
  };
}

/**
 * Whether the trusted approval source lies inside the write face of the
 * round.
 *
 * The approvals of the owner are read from the repository of the
 * framework. A round that may write there may write its own approval:
 * the source of the trust is not trusted then, and the control refuses
 * to continue. This check does not close the boundary on its own - the
 * storage of the approvals is still inside the repository - but it keeps
 * the round from holding the key to its own lock.
 */
export function approvalSourceInsideWriteFace(specFile: string, approvalsDir: string): boolean {
  const spec = readRoundSpec(specFile);
  const projectRoot = resolve(spec.project_dir);
  const rel = relative(projectRoot, resolve(approvalsDir)).split("\\").join("/");
  if (rel === "" || rel.startsWith("..") || rel.startsWith("../")) return false;
  const rules: string[] = [];
  for (const role of ["orchestrator", "builder", "guardian"] as const) {
    for (const rule of spec.roles[role]?.write ?? []) rules.push(rule);
  }
  return rules.some((rule) => parsePathRule(rule) !== null && isInsideScope("files", rel, rule));
}

/**
 * The real thin control of the Build assistant.
 *
 * The report is the standard read-only report of the runner, the decision
 * comes from the real approval source of the owner, and the continue is
 * the standard resume of the runner with the original approval.
 */
export function createRealBuildControl(wiring: BuildControlWiring): ReturnType<typeof createBuildControl> {
  const target = controlTargetOf(wiring.specFile);
  const binding = controlBindingOf(wiring.specFile);
  const lockDir = decisionLockDir(wiring.specFile);
  const approvalsDir = wiring.approvalsDir ?? trustedApprovalsDir();
  const now = wiring.now ?? Date.now;
  if (approvalSourceInsideWriteFace(wiring.specFile, approvalsDir)) {
    throw Object.assign(
      new Error("the approval source of the owner lies inside the write face of the round"),
      { code: "CONTROL_APPROVAL_SOURCE_UNSAFE" },
    );
  }
  const control = createBuildControl({
    target,
    now,
    readReport: async () => readRoundReport({ specFile: wiring.specFile, runId: target.run_id }),
    readDecision: async (decisionId) => readApprovalDecision(approvalsDir, decisionId, binding, now),
    consumeDecision: async (decision, targetBinding, decisionId) =>
      consumeDecisionOnce(lockDir, decisionId, decision, targetBinding, now),
    resume: async ({ note }) => {
      const approvalFile = wiring.approvalFile
        ?? findRoundApproval(approvalsDir, binding.run_id, target.package_digest);
      if (!approvalFile) {
        throw Object.assign(new Error("no approval of the round"), { code: "CONTROL_APPROVAL_MISSING" });
      }
      const result = await resumeRoundCommand({
        specFile: wiring.specFile,
        approvalFile,
        note,
        ...(wiring.env ? { env: wiring.env } : {}),
      });
      if (result.exitCode === 3) {
        throw Object.assign(new Error("the runner refused the continue"), { code: "CONTROL_RESUME_REFUSED" });
      }
    },
  });
  return control;
}
