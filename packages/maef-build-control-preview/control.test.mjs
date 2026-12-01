import { test } from "node:test";
import assert from "node:assert/strict";
import { createBuildControl, observe } from "./control.mjs";

const digest = "a".repeat(64);
const target = { run_id: "run_fixture", package_digest: digest };
function report(state = "paused", kind = "correct_dispatch_scope") {
  return { ok: true, run_id: target.run_id, state,
    dispatches: { total: 1, unresolved: 0 }, budget: { total: 9, consumed: 1, reserved: 0 },
    reports: { total: 0 }, recovery: { kind, pause_code: "policy_violation" } };
}
function fixture() {
  let current = report();
  const calls = [];
  const decision = { status: "approved", action: "continue_existing", ...target,
    observation_fingerprint: observe(current).fingerprint, source: "fixture-owner-reply",
    note: "Continue within the original grant", expires_at: "2030-01-01T00:00:00Z" };
  const adapters = { target, now: () => 0, readReport: async () => current,
    readDecision: async () => decision, resume: async input => { calls.push(input); current = report("completed"); } };
  return { adapters, calls, decision, current, set: value => { current = value; } };
}

test("report returns a bounded next step, suppresses raw text and marks unchanged observations", async () => {
  const f = fixture(); f.current.secret = "PRIVATE"; f.current.recovery.detail = "PRIVATE";
  const control = createBuildControl(f.adapters);
  const first = await control.handle({ operation: "report" });
  assert.equal(first.next, "request_continue_decision");
  assert.equal(JSON.stringify(first).includes("PRIVATE"), false);
  const again = await control.handle({ operation: "report", previous_fingerprint: first.fingerprint });
  assert.equal(again.unchanged, true); assert.equal(f.calls.length, 0);
});
for (const request of [null, [], { operation: "shell" }, { operation: "resume", decision_id: "ok", command: "node probe.mjs" },
  { operation: "report", decision_id: "unexpected" }, { operation: "resume" },
  Object.create({ operation: "report" })]) {
  test(`rejects non-capability request ${JSON.stringify(request)}`, async () => {
    const f = fixture(); const result = await createBuildControl(f.adapters).handle(request);
    assert.equal(result.code, "CONTROL_INVALID_REQUEST"); assert.equal(f.calls.length, 0);
  });
}
test("approved continuation calls only the bound existing-run adapter once", async () => {
  const f = fixture(); const result = await createBuildControl(f.adapters).handle({ operation: "resume", decision_id: "decision_1" });
  assert.equal(result.next, "present_reports");
  assert.deepEqual(f.calls, [{ ...target, note: f.decision.note, decision_source: f.decision.source }]);
});
for (const [field, value] of [["status", "pending"], ["action", "release"], ["run_id", "run_other"],
  ["package_digest", "b".repeat(64)], ["observation_fingerprint", "b".repeat(64)], ["source", ""], ["note", ""],
  ["expires_at", "bad date"], ["expires_at", "1970-01-01T00:00:00Z"], ["commands", ["extra command"]]]) {
  test(`rejects approval mismatch ${field}=${JSON.stringify(value)}`, async () => {
    const f = fixture(); f.decision[field] = value;
    const result = await createBuildControl(f.adapters).handle({ operation: "resume", decision_id: "decision_1" });
    assert.equal(result.code, "CONTROL_DECISION_REQUIRED"); assert.equal(f.calls.length, 0);
  });
}
for (const [state, kind, unresolved, next] of [
  ["active", "ledger_active_not_liveness", 1, "wait_or_report_liveness_exception"],
  ["completed", "review_delivery", 0, "present_reports"], ["failed", "owner_decision", 0, "escalate"],
  ["paused", "check_original_keys", 1, "resolve_original_outcome"],
  ["paused", "request_budget_or_time", 0, "request_budget_or_time"],
  ["paused", "unfamiliar", 0, "escalate"],
]) {
  test(`does not resume state ${state}/${kind}`, async () => {
    const f = fixture(); f.set({ ...report(state, kind), dispatches: { total: 1, unresolved } });
    const result = await createBuildControl(f.adapters).handle({ operation: "resume", decision_id: "decision_1" });
    assert.equal(result.next, next); assert.equal(f.calls.length, 0);
  });
}
test("refuses a report for another run and corrupt counts", async () => {
  const f = fixture(); f.set({ ...report(), run_id: "run_other" });
  assert.equal((await createBuildControl(f.adapters).handle({ operation: "report" })).code, "CONTROL_RUN_MISMATCH");
  assert.equal(observe({ ...report(), budget: { total: 1, consumed: 2, reserved: 0 } }).ok, false);
});
test("state change while resolving the decision blocks continuation", async () => {
  const f = fixture(); f.adapters.readDecision = async () => { f.set(report("active")); return f.decision; };
  assert.equal((await createBuildControl(f.adapters).handle({ operation: "resume", decision_id: "decision_1" })).code, "CONTROL_STATE_CHANGED");
  assert.equal(f.calls.length, 0);
});
test("a changed known pause reason changes the observation fingerprint", () => {
  assert.notEqual(observe(report()).fingerprint, observe({ ...report(), recovery: { kind: "correct_output", pause_code: "invalid_report" } }).fingerprint);
});
test("adapter failure never triggers retry and does not disclose its error", async () => {
  const f = fixture(); let attempts = 0;
  f.adapters.resume = async () => { attempts++; throw new Error("PRIVATE"); };
  const result = await createBuildControl(f.adapters).handle({ operation: "resume", decision_id: "decision_1" });
  assert.equal(attempts, 1); assert.equal(result.next, "check_original_outcome_no_retry");
  assert.equal(JSON.stringify(result).includes("PRIVATE"), false);
});
test("parallel calls within one adapter are rejected while it owns the request", async () => {
  const f = fixture(); let unblock; f.adapters.readReport = () => new Promise(resolve => { unblock = resolve; });
  const control = createBuildControl(f.adapters); const first = control.handle({ operation: "report" });
  assert.equal((await control.handle({ operation: "report" })).code, "CONTROL_BUSY");
  unblock(report()); await first;
});
