/** Staged capability boundary. Not imported by the live runner or OpenCode.
 * Adapters are wired by the application, never supplied in an Agent request.
 * Role prose remains in policies/: this module only gates control operations.
 */
import { createHash } from "node:crypto";

const safeId = value => typeof value === "string" && /^[\w.:-]{1,160}$/.test(value);
const record = value => value !== null && typeof value === "object"
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const count = value => Number.isSafeInteger(value) && value >= 0;
const correctionKinds = new Set(["correct_dispatch_scope", "correct_output", "owner_decision"]);

/** Narrow view: neither raw report bodies nor arbitrary diagnostic text escape. */
export function observe(report) {
  if (!record(report) || report.ok !== true || !safeId(report.run_id)
    || !["active", "paused", "completed", "failed"].includes(report.state)
    || !record(report.dispatches) || !record(report.budget) || !record(report.reports)
    || !record(report.recovery)
    || ![report.dispatches.total, report.dispatches.unresolved, report.budget.total,
      report.budget.consumed, report.budget.reserved, report.reports.total].every(count)
    || report.dispatches.unresolved > report.dispatches.total
    || report.budget.consumed + report.budget.reserved > report.budget.total) {
    return { ok: false, code: "CONTROL_REPORT_UNAVAILABLE", next: "escalate" };
  }
  const view = { ok: true, run_id: report.run_id, state: report.state,
    dispatches: report.dispatches.total, unresolved: report.dispatches.unresolved,
    reports: report.reports.total, budget: { total: report.budget.total,
      consumed: report.budget.consumed, reserved: report.budget.reserved } };
  const kind = report.recovery.kind;
  const next = report.state === "completed" ? "present_reports"
    : report.state === "failed" ? "escalate"
      : report.state === "active" ? "wait_or_report_liveness_exception"
        : view.unresolved > 0 ? "resolve_original_outcome"
          : kind === "request_budget_or_time" || view.budget.consumed + view.budget.reserved >= view.budget.total
            ? "request_budget_or_time"
            : correctionKinds.has(kind) ? "request_continue_decision" : "escalate";
  const result = { ...view, next };
  return { ...result, fingerprint: createHash("sha256").update(JSON.stringify({ ...result,
    // Fixed enums, not raw error strings. Distinct known pause reasons must
    // invalidate an earlier continue decision even when counts are unchanged.
    reason: ["policy_violation", "invalid_intent", "invalid_report", "knowledge_reference_invalid", "orchestrator_pause"].includes(report.recovery.pause_code)
      ? report.recovery.pause_code : "other",
  })).digest("hex") };
}

/**
 * Only report and continue-existing-run are capabilities here. No shell,
 * paths, arbitrary argv, policy changes, release/retry, or source investigation.
 * readDecision must resolve an actual trusted approval record, not trust a
 * caller-authored note. Existing runner approval checks remain mandatory.
 */
export function createBuildControl({ target, readReport, readDecision, resume, now = Date.now }) {
  if (!record(target) || !safeId(target.run_id) || !/^[a-f0-9]{64}$/.test(target.package_digest)
    || ![readReport, readDecision, resume, now].every(fn => typeof fn === "function")) {
    throw new Error("CONTROL_INVALID_BINDING");
  }
  const binding = Object.freeze({ run_id: target.run_id, package_digest: target.package_digest });
  let busy = false;
  return {
    async handle(request) {
      if (!record(request) || !["report", "resume"].includes(request.operation)
        || Object.keys(request).some(k => !["operation", "decision_id", "previous_fingerprint"].includes(k))
        || (request.previous_fingerprint !== undefined && !/^[a-f0-9]{64}$/.test(request.previous_fingerprint))
        || (request.operation === "report" && request.decision_id !== undefined)
        || (request.operation === "resume" && !safeId(request.decision_id))) {
        return { ok: false, code: "CONTROL_INVALID_REQUEST", next: "escalate" };
      }
      if (busy) return { ok: false, code: "CONTROL_BUSY", next: "wait" };
      busy = true;
      try {
        const view = observe(await readReport(binding));
        if (!view.ok) return view;
        if (view.run_id !== binding.run_id) return { ok: false, code: "CONTROL_RUN_MISMATCH", next: "escalate" };
        if (request.operation === "report") {
          return { ...view, unchanged: request.previous_fingerprint === view.fingerprint };
        }
        if (view.next !== "request_continue_decision") {
          return { ok: false, code: "CONTROL_CONTINUE_REFUSED", next: view.next };
        }
        const decision = await readDecision(request.decision_id);
        if (!record(decision) || decision.status !== "approved" || decision.action !== "continue_existing"
          || decision.run_id !== binding.run_id || decision.package_digest !== binding.package_digest
          || decision.observation_fingerprint !== view.fingerprint
          || typeof decision.source !== "string" || decision.source.trim() === ""
          || typeof decision.note !== "string" || decision.note.trim() === "" || decision.note.length > 1000
          || !Number.isFinite(Date.parse(decision.expires_at)) || Date.parse(decision.expires_at) <= now()
          || Object.keys(decision).some(k => !["status", "action", "run_id", "package_digest", "observation_fingerprint", "source", "note", "expires_at"].includes(k))) {
          return { ok: false, code: "CONTROL_DECISION_REQUIRED", next: "request_continue_decision" };
        }
        const approvedNote = decision.note;
        const decisionSource = decision.source;
        const expiresAt = Date.parse(decision.expires_at);
        // Approval resolution can take time. Re-read before crossing the
        // execution boundary. The runner must still revalidate/lock atomically.
        const fresh = observe(await readReport(binding));
        if (!fresh.ok || fresh.fingerprint !== view.fingerprint || expiresAt <= now()) {
          return { ok: false, code: "CONTROL_STATE_CHANGED", next: "read_report" };
        }
        await resume({ ...binding, note: approvedNote, decision_source: decisionSource });
        // The transport reuses the standard runner. Re-observe instead of
        // relaying unrestricted adapter output or declaring human acceptance.
        const result = observe(await readReport(binding));
        if (!result.ok) return result;
        return result.run_id === binding.run_id ? result
          : { ok: false, code: "CONTROL_RUN_MISMATCH", next: "escalate" };
      } catch {
        // A failed resume might have been accepted; never auto retry it.
        return { ok: false, code: "CONTROL_ADAPTER_FAILURE", next: "check_original_outcome_no_retry" };
      } finally { busy = false; }
    },
  };
}
