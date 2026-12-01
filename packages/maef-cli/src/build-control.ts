/**
 * The thin control entry of the Build assistant.
 *
 * The Build assistant gets two capabilities and no more: it may read the
 * narrowed state of one round, and it may ask the runner to continue the
 * SAME round. There is no shell, no path, no argv, no retry, no release,
 * no policy change and no investigation of the sources of the project.
 *
 * The adapters are wired by the application, never by the caller of the
 * control: the caller of `handle` may only name an operation and, for a
 * continue, the reference of a decision. The target (the run and the
 * package digest) is bound when the control is created, so a request can
 * never point at another round.
 *
 * This module is the TypeScript port of the staged capability boundary in
 * `packages/maef-build-control-preview/control.mjs`. The behaviour is the
 * same, and the port adds the consumption lock of a decision: a decision
 * may be spent once, across processes. The lock follows the CONTENT of the
 * decision, not the name of its file: a copy or a rename of an approval is
 * the same permission, and it is spent once.
 */

import { createHash } from "node:crypto";
import { APPROVAL_MAX_AGE_MS, MACHINE_ANSWER_SOURCES } from "../../maef-runner/dist/index.js";

/**
 * A decision of the owner that continues the round that is bound.
 *
 * The decision is an **approval record** of the owner for the materials of
 * the round: it carries the same fields that the runner reads, and it is
 * verified with the same reader. A decision that only says `approved` and
 * names a source of its own is not a decision: the fields of the owner
 * (`approved_by`, `approved_at`, `answer_source`, `expires_at`) and the
 * binding of the materials (`scope`, `package_digest`, `scope_facts`,
 * `accepted_risks`, `accepted_dependency_exception`) have to be there.
 */
export interface ContinueDecision {
  readonly status: string;
  readonly action: string;
  readonly scope: string;
  readonly run_id: string;
  readonly package_digest: string;
  readonly observation_fingerprint: string;
  readonly approved_by: string;
  readonly approved_at: string;
  readonly expires_at: string;
  readonly answer_source: string;
  readonly note: string;
  readonly scope_facts: Record<string, unknown>;
  readonly accepted_risks: readonly string[];
  readonly accepted_dependency_exception: string;
}

/** The run and the materials that the control is bound to. */
export interface ControlTarget {
  readonly run_id: string;
  readonly package_digest: string;
}

/** The answer of a refused operation. */
export interface ControlRefusal {
  readonly ok: false;
  readonly code: string;
  readonly next: string;
  /** The reason of the refusal, when the adapter can name one. */
  readonly detail?: string;
}

/** The narrowed state of the round. */
export interface ControlView {
  readonly ok: true;
  readonly run_id: string;
  readonly state: string;
  readonly dispatches: number;
  readonly unresolved: number;
  readonly reports: number;
  readonly budget: { readonly total: number; readonly consumed: number; readonly reserved: number };
  readonly next: string;
  readonly fingerprint: string;
  readonly unchanged?: boolean;
}

/** What a report of the runner looks like to the control. */
export interface ControlReportLike {
  readonly ok: boolean;
  readonly run_id: string | null;
  readonly state: string;
  readonly dispatches: { readonly total: number; readonly unresolved: number };
  readonly budget: { readonly total: number; readonly consumed: number; readonly reserved: number };
  readonly reports: { readonly total: number };
  readonly recovery: { readonly kind: string; readonly pause_code: string | null };
}

/** The adapters the application wires. */
export interface BuildControlAdapters {
  /** The run and the materials the control speaks for. */
  readonly target: ControlTarget;
  /** Reads the report of the round. Read only, never a re-count script. */
  readonly readReport: (binding: ControlTarget) => Promise<unknown>;
  /** Resolves a continue decision from a trusted approval source. */
  readonly readDecision: (decisionId: string) => Promise<unknown>;
  /**
   * Spends the decision, exactly once, across processes.
   *
   * The adapter writes an exclusive marker and refuses when the marker is
   * already there. A refusal must not be retried: the decision is spent.
   */
  readonly consumeDecision?: (decision: ContinueDecision, binding: ControlTarget, decisionId: string) => Promise<{ readonly ok: boolean; readonly code?: string }>;
  /** Continues the round through the standard runner. */
  readonly resume: (input: { readonly run_id: string; readonly package_digest: string; readonly note: string; readonly decision_source: string }) => Promise<void>;
  /** The clock, in milliseconds. */
  readonly now?: () => number;
}

/** The request the Build assistant may send. */
export interface ControlRequest {
  readonly operation: "report" | "resume";
  readonly decision_id?: string;
  readonly previous_fingerprint?: string;
}

const safeId = (value: unknown): value is string =>
  typeof value === "string" && /^[\w.:-]{1,160}$/.test(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object"
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));

const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

const correctionKinds = new Set(["correct_dispatch_scope", "correct_output", "owner_decision"]);

/**
 * The keys a continue decision may carry. Nothing else.
 *
 * The keys are the fields of the approval record of the owner plus the
 * three fields of the continue itself (`action`, `observation_fingerprint`
 * and `note`). A decision that carries anything else - a granted budget, a
 * path, a permission - is not a continue decision.
 */
const decisionKeys = [
  "status", "action", "scope", "run_id", "package_digest", "observation_fingerprint",
  "approved_by", "approved_at", "expires_at", "answer_source", "note",
  "scope_facts", "accepted_risks", "accepted_dependency_exception",
];

/**
 * The fields that make two records the SAME decision of the owner.
 *
 * The name of the file is not one of them: an alias is not a second
 * permission. The words of the note are not one of them either: they are
 * the words of the owner, not the identity of the permission.
 */
const identityFields = [
  "scope", "package_digest", "approved_by", "approved_at", "expires_at", "answer_source",
  "accepted_risks", "accepted_dependency_exception", "scope_facts", "action",
  "observation_fingerprint",
] as const;

/** A stable text of a value: the same value always gives the same text. */
function stableText(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((entry) => stableText(entry)).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableText(record[key])}`).join(",")}}`;
}

/**
 * The identity of a decision, derived from what it approves.
 *
 * Two records that approve the same thing have the same identity, whatever
 * their files are called: a copy or a rename of an approval is the same
 * permission, and it may be spent once.
 */
export function decisionIdentity(decision: ContinueDecision): string {
  const record = decision as unknown as Record<string, unknown>;
  const parts = identityFields.map((field) => `${field}=${stableText(record[field])}`);
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}

/**
 * The narrow view of a report of the round.
 *
 * Neither a report body nor an arbitrary diagnostic text leaves here: only
 * fixed enums, counts and safe ids.
 */
export function observe(report: unknown): ControlView | ControlRefusal {
  if (!isRecord(report) || report.ok !== true || !safeId(report.run_id)
    || !["active", "paused", "completed", "failed"].includes(String(report.state))
    || !isRecord(report.dispatches) || !isRecord(report.budget) || !isRecord(report.reports)
    || !isRecord(report.recovery)
    || ![report.dispatches.total, report.dispatches.unresolved, report.budget.total,
      report.budget.consumed, report.budget.reserved, report.reports.total].every(count)
    || (report.dispatches.unresolved as number) > (report.dispatches.total as number)
    || (report.budget.consumed as number) + (report.budget.reserved as number) > (report.budget.total as number)) {
    return { ok: false, code: "CONTROL_REPORT_UNAVAILABLE", next: "escalate" };
  }
  const view = {
    ok: true as const,
    run_id: report.run_id as string,
    state: String(report.state),
    dispatches: report.dispatches.total as number,
    unresolved: report.dispatches.unresolved as number,
    reports: report.reports.total as number,
    budget: {
      total: report.budget.total as number,
      consumed: report.budget.consumed as number,
      reserved: report.budget.reserved as number,
    },
  };
  const kind = String(report.recovery.kind);
  const next = view.state === "completed" ? "present_reports"
    : view.state === "failed" ? "escalate"
      : view.state === "active" ? "wait_or_report_liveness_exception"
        : view.unresolved > 0 ? "resolve_original_outcome"
          : kind === "request_budget_or_time" || view.budget.consumed + view.budget.reserved >= view.budget.total
            ? "request_budget_or_time"
            : correctionKinds.has(kind) ? "request_continue_decision" : "escalate";
  const result = { ...view, next };
  return {
    ...result,
    // Fixed enums, not raw error strings. Distinct known pause reasons must
    // invalidate an earlier continue decision even when counts are unchanged.
    fingerprint: createHash("sha256").update(JSON.stringify({
      ...result,
      reason: ["policy_violation", "invalid_intent", "invalid_report", "knowledge_reference_invalid", "orchestrator_pause"]
        .includes(String(report.recovery.pause_code)) ? report.recovery.pause_code : "other",
    })).digest("hex"),
  };
}

/**
 * Whether a value is a continue decision of the owner for this round.
 *
 * The decision is an approval record of the owner: it says who approved
 * it, when, where the answer came from, until when it is valid, and it
 * binds itself to the materials and to the scope of the round. A record
 * that says `approved` and names a source of its own is NOT a decision:
 * the fields of the owner have to be there, and the answer of the owner
 * has to be an answer of a human.
 *
 * The decision may not carry anything else: a decision that also grants
 * permissions or budget is not a continue decision.
 */
export function validDecision(decision: unknown, binding: ControlTarget, fingerprint: string, now: number): decision is ContinueDecision {
  if (!isRecord(decision)) return false;
  if (!Object.keys(decision).every((key) => decisionKeys.includes(key))) return false;
  if (decision.status !== "approved") return false;
  if (decision.action !== "continue_existing") return false;
  if (decision.run_id !== binding.run_id) return false;
  if (decision.package_digest !== binding.package_digest) return false;
  if (decision.observation_fingerprint !== fingerprint) return false;
  if (typeof decision.scope !== "string" || decision.scope.trim() === "") return false;
  if (typeof decision.approved_by !== "string" || decision.approved_by.trim() === "") return false;
  if (typeof decision.approved_at !== "string" || !Number.isFinite(Date.parse(decision.approved_at))) return false;
  const approvedAt = Date.parse(decision.approved_at);
  if (approvedAt > now + 60_000) return false;
  // An approval of the owner is not older than a day: the same rule that
  // the runner uses for the approval of the round.
  if (now - approvedAt > APPROVAL_MAX_AGE_MS) return false;
  if (typeof decision.answer_source !== "string" || decision.answer_source.trim() === "") return false;
  if (MACHINE_ANSWER_SOURCES.includes(decision.answer_source.trim().toLowerCase())) return false;
  if (typeof decision.expires_at !== "string" || !Number.isFinite(Date.parse(decision.expires_at))) return false;
  if (Date.parse(decision.expires_at) <= now) return false;
  if (typeof decision.note !== "string" || decision.note.trim() === "" || decision.note.length > 1000) return false;
  if (!isRecord(decision.scope_facts)) return false;
  if (!Array.isArray(decision.accepted_risks)) return false;
  if (!decision.accepted_risks.every((entry) => typeof entry === "string")) return false;
  if (typeof decision.accepted_dependency_exception !== "string") return false;
  return true;
}

/**
 * The thin control of the Build assistant.
 *
 * Only report and continue-existing-run are capabilities here. The
 * adapters are trusted; the request is not.
 */
export function createBuildControl(adapters: BuildControlAdapters): {
  handle(request: unknown): Promise<ControlView | ControlRefusal>;
} {
  const { target } = adapters;
  if (!isRecord(target) || !safeId(target.run_id) || !/^[a-f0-9]{64}$/.test(target.package_digest)
    || typeof adapters.readReport !== "function" || typeof adapters.readDecision !== "function"
    || typeof adapters.resume !== "function") {
    throw new Error("CONTROL_INVALID_BINDING");
  }
  const now = adapters.now ?? Date.now;
  const binding = Object.freeze({ run_id: target.run_id, package_digest: target.package_digest });
  let busy = false;
  return {
    async handle(request: unknown): Promise<ControlView | ControlRefusal> {
      if (!isRecord(request) || !["report", "resume"].includes(String(request.operation))
        || Object.keys(request).some((key) => !["operation", "decision_id", "previous_fingerprint"].includes(key))
        || (request.previous_fingerprint !== undefined && !/^[a-f0-9]{64}$/.test(String(request.previous_fingerprint)))
        || (request.operation === "report" && request.decision_id !== undefined)
        || (request.operation === "resume" && !safeId(request.decision_id))) {
        return { ok: false, code: "CONTROL_INVALID_REQUEST", next: "escalate" };
      }
      if (busy) return { ok: false, code: "CONTROL_BUSY", next: "wait" };
      busy = true;
      try {
        const view = observe(await adapters.readReport(binding));
        if (!view.ok) return view;
        if (view.run_id !== binding.run_id) {
          return { ok: false, code: "CONTROL_RUN_MISMATCH", next: "escalate" };
        }
        if (request.operation === "report") {
          return { ...view, unchanged: request.previous_fingerprint === view.fingerprint };
        }
        if (view.next !== "request_continue_decision") {
          return { ok: false, code: "CONTROL_CONTINUE_REFUSED", next: view.next };
        }
        let decision: unknown;
        try {
          decision = await adapters.readDecision(String(request.decision_id));
        } catch (error) {
          // The decision exists but does not verify against the round: the
          // adapter says why, and the round is not touched.
          const detail = error !== null && typeof error === "object"
            && typeof (error as { message?: unknown }).message === "string"
            ? (error as { message: string }).message : "";
          return {
            ok: false,
            code: "CONTROL_DECISION_UNVERIFIED",
            next: "request_continue_decision",
            ...(detail === "" ? {} : { detail }),
          };
        }
        if (!validDecision(decision, binding, view.fingerprint, now())) {
          return { ok: false, code: "CONTROL_DECISION_REQUIRED", next: "request_continue_decision" };
        }
        const approvedNote = decision.note;
        const decisionSource = decision.answer_source;
        const expiresAt = Date.parse(decision.expires_at);
        // The resolution of an approval may take time. The report is read
        // again before the execution boundary is crossed.
        const fresh = observe(await adapters.readReport(binding));
        if (!fresh.ok || fresh.fingerprint !== view.fingerprint || expiresAt <= now()) {
          return { ok: false, code: "CONTROL_STATE_CHANGED", next: "read_report" };
        }
        // The decision is spent once, across processes: a second process
        // that holds the same decision is refused here.
        if (adapters.consumeDecision) {
          const spent = await adapters.consumeDecision(decision, binding, String(request.decision_id));
          if (!spent.ok) {
            return { ok: false, code: spent.code ?? "CONTROL_DECISION_CONSUMED", next: "read_report" };
          }
        }
        await adapters.resume({ ...binding, note: approvedNote, decision_source: decisionSource });
        // The transport reuses the standard runner. The state is observed
        // again instead of relaying the output of the adapter or claiming
        // that a human accepted the work.
        const result = observe(await adapters.readReport(binding));
        if (!result.ok) return result;
        return result.run_id === binding.run_id
          ? result
          : { ok: false, code: "CONTROL_RUN_MISMATCH", next: "escalate" };
      } catch (error) {
        // A failed resume may have been accepted; it is never retried here.
        const code = error !== null && typeof error === "object"
          && typeof (error as { code?: unknown }).code === "string"
          ? (error as { code: string }).code : "";
        if (/^CONTROL_[A-Z_]+$/.test(code)) {
          return { ok: false, code, next: "check_original_outcome_no_retry" };
        }
        return { ok: false, code: "CONTROL_ADAPTER_FAILURE", next: "check_original_outcome_no_retry" };
      } finally { busy = false; }
    },
  };
}
