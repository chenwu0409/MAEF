import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { createBuildControl, observe, type ControlTarget } from "../src/build-control.js";
import {
  consumeDecisionOnce,
  readApprovalDecision,
  type DecisionBinding,
} from "../src/build-control-adapters.js";

const digest = "a".repeat(64);
const target: ControlTarget = { run_id: "run_fixture", package_digest: digest };
const nowMs = Date.parse("2026-01-01T00:00:00Z");

function report(state = "paused", kind = "correct_dispatch_scope"): unknown {
  return {
    ok: true, run_id: target.run_id, state,
    dispatches: { total: 1, unresolved: 0 }, budget: { total: 9, consumed: 1, reserved: 0 },
    reports: { total: 0 }, recovery: { kind, pause_code: "policy_violation" },
  };
}

/** The decision of the owner: an approval record and the continue itself. */
function ownerDecision(fingerprint: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: "approved",
    action: "continue_existing",
    scope: target.run_id,
    run_id: target.run_id,
    package_digest: target.package_digest,
    observation_fingerprint: fingerprint,
    approved_by: "the owner of the fixture",
    approved_at: "2026-01-01T00:00:00Z",
    expires_at: "2030-01-01T00:00:00Z",
    answer_source: "the written reply of the owner in the fixture",
    note: "Continue within the original grant",
    scope_facts: { fixture: true },
    accepted_risks: ["R-FIX-01"],
    accepted_dependency_exception: "R-FIX-04",
    ...overrides,
  };
}

function fixture(overrides: { decision?: Record<string, unknown> } = {}) {
  let current = report();
  const calls: unknown[] = [];
  const fingerprint = (observe(current) as { fingerprint: string }).fingerprint;
  const decision = ownerDecision(fingerprint, overrides.decision ?? {});
  const adapters = {
    target,
    now: () => nowMs,
    readReport: async () => current,
    readDecision: async () => decision,
    resume: async (input: unknown) => { calls.push(input); current = report("completed"); },
  };
  return { adapters, calls, decision, fingerprint, setState: (next: unknown) => { current = next; } };
}

describe("the thin control of the Build assistant", () => {
  it("reports a narrowed state and repeats it as unchanged for the same fingerprint", async () => {
    const f = fixture();
    const control = createBuildControl(f.adapters);
    const first = await control.handle({ operation: "report" });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state).toBe("paused");
    expect(first.next).toBe("request_continue_decision");
    expect(first.dispatches).toBe(1);
    const second = await control.handle({ operation: "report", previous_fingerprint: first.fingerprint });
    expect(second.ok && second.unchanged).toBe(true);
  });

  it("refuses a request that names an operation that does not exist or a field that does not exist", async () => {
    const f = fixture();
    const control = createBuildControl(f.adapters);
    for (const request of [
      { operation: "shell" },
      { operation: "report", path: "C:/Windows" },
      { operation: "report", decision_id: "d1" },
      { operation: "resume" },
      { operation: "resume", decision_id: "d1", previous_fingerprint: "not-a-digest" },
    ]) {
      const answer = await control.handle(request);
      expect(answer.ok).toBe(false);
      if (!answer.ok) expect(answer.code).toBe("CONTROL_INVALID_REQUEST");
    }
    expect(f.calls.length).toBe(0);
  });

  it("continues the bound round with the decision of the owner and reports the state afterwards", async () => {
    const f = fixture();
    const control = createBuildControl(f.adapters);
    const answer = await control.handle({ operation: "resume", decision_id: "d1" });
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.state).toBe("completed");
    expect(f.calls.length).toBe(1);
    expect(f.calls[0]).toMatchObject({ run_id: target.run_id, package_digest: digest });
  });

  it("refuses a decision that belongs to another round, another package, an earlier state or an expired moment", async () => {
    for (const override of [
      { run_id: "run_other" },
      { package_digest: "b".repeat(64) },
      { observation_fingerprint: "c".repeat(64) },
      { expires_at: "2020-01-01T00:00:00Z" },
      { answer_source: "   " },
      { note: "" },
      { status: "draft" },
      { action: "start_new" },
    ]) {
      const f = fixture({ decision: override });
      const control = createBuildControl(f.adapters);
      const answer = await control.handle({ operation: "resume", decision_id: "d1" });
      expect(answer.ok).toBe(false);
      if (!answer.ok) expect(answer.code).toBe("CONTROL_DECISION_REQUIRED");
      expect(f.calls.length).toBe(0);
    }
  });

  it("refuses a decision that is not the approval record of a human", async () => {
    for (const override of [
      // The shape of the counterexample of the review: `approved` and a
      // source of its own is not an approval of anybody.
      { approved_by: "", answer_source: "not-a-real-owner-reply" },
      { answer_source: "runner" },
      { answer_source: "agent" },
      { answer_source: "auto" },
      { approved_at: "2020-01-01T00:00:00Z" },
      { approved_at: "not-a-date" },
      { scope: "" },
      { scope_facts: "not-an-object" },
      { accepted_risks: "R-FIX-01" },
    ]) {
      const f = fixture({ decision: override });
      const control = createBuildControl(f.adapters);
      const answer = await control.handle({ operation: "resume", decision_id: "d1" });
      expect(answer.ok).toBe(false);
      if (!answer.ok) expect(answer.code).toBe("CONTROL_DECISION_REQUIRED");
      expect(f.calls.length).toBe(0);
    }
  });

  it("refuses a decision that carries a change of permissions or of budget", async () => {
    const f = fixture({ decision: { granted_budget: 32 } });
    const control = createBuildControl(f.adapters);
    const answer = await control.handle({ operation: "resume", decision_id: "d1" });
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.code).toBe("CONTROL_DECISION_REQUIRED");
    expect(f.calls.length).toBe(0);
  });

  it("refuses a continue when the state of the round changed between the two readings", async () => {
    const f = fixture();
    let reads = 0;
    const control = createBuildControl({
      ...f.adapters,
      readReport: async () => {
        reads += 1;
        if (reads === 2) return { ...(report() as Record<string, unknown>), recovery: { kind: "correct_output", pause_code: "invalid_report" } };
        return report();
      },
    });
    const answer = await control.handle({ operation: "resume", decision_id: "d1" });
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.code).toBe("CONTROL_STATE_CHANGED");
    expect(f.calls.length).toBe(0);
  });

  it("refuses a continue when the round does not ask for one", async () => {
    const f = fixture();
    const control = createBuildControl({ ...f.adapters, readReport: async () => report("active") });
    const answer = await control.handle({ operation: "resume", decision_id: "d1" });
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.code).toBe("CONTROL_CONTINUE_REFUSED");
    expect(f.calls.length).toBe(0);
  });

  it("never retries a failed continue and says that the original outcome has to be checked", async () => {
    const f = fixture();
    const control = createBuildControl({
      ...f.adapters,
      resume: async () => { throw new Error("the connection is gone"); },
    });
    const answer = await control.handle({ operation: "resume", decision_id: "d1" });
    expect(answer.ok).toBe(false);
    if (!answer.ok) {
      expect(answer.code).toBe("CONTROL_ADAPTER_FAILURE");
      expect(answer.next).toBe("check_original_outcome_no_retry");
    }
  });

  it("spends a decision once, across processes, and refuses the second use", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-decision-"));
    const f = fixture();
    const decision = f.decision as unknown as Parameters<typeof consumeDecisionOnce>[2];
    const first = consumeDecisionOnce(dir, "d1", decision, target, () => 0);
    expect(first.ok).toBe(true);
    const second = consumeDecisionOnce(dir, "d1", decision, target, () => 0);
    expect(second.ok).toBe(false);
    expect(second.code).toBe("CONTROL_DECISION_CONSUMED");
  });

  it("spends a decision once even when the file of the approval is copied under another name", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-decision-alias-"));
    const f = fixture();
    const decision = f.decision as unknown as Parameters<typeof consumeDecisionOnce>[2];
    // The very same record, under two names: an alias is not a second
    // permission.
    expect(consumeDecisionOnce(dir, "d1", decision, target, () => 0).ok).toBe(true);
    const replay = consumeDecisionOnce(dir, "d2", decision, target, () => 0);
    expect(replay.ok).toBe(false);
    expect(replay.code).toBe("CONTROL_DECISION_CONSUMED");
  });

  it("refuses the continue of a decision that was already spent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-decision-"));
    const f = fixture();
    // The state of the round does not change: the second attempt reaches
    // the lock of the decision instead of the end of the round.
    const resumes: unknown[] = [];
    const control = createBuildControl({
      ...f.adapters,
      resume: async (input: unknown) => { resumes.push(input); /* the round stays paused */ },
      consumeDecision: async (decision, binding, decisionId) =>
        consumeDecisionOnce(dir, decisionId, decision, binding, () => 0),
    });
    expect((await control.handle({ operation: "resume", decision_id: "d1" })).ok).toBe(true);
    const again = await control.handle({ operation: "resume", decision_id: "d1" });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe("CONTROL_DECISION_CONSUMED");
    expect(resumes.length).toBe(1);
  });

  it("lets exactly one of two processes spend the same decision", async () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-decision-race-"));
    const f = fixture();
    const decisionFile = join(dir, "decision.json");
    writeFileSync(decisionFile, JSON.stringify(f.decision), "utf8");
    const moduleUrl = pathToFileURL(resolve("packages/maef-cli/dist/build-control-adapters.js")).href;
    const script = `
      import { readFileSync } from "node:fs";
      import { consumeDecisionOnce } from ${JSON.stringify(moduleUrl)};
      const decision = JSON.parse(readFileSync(process.argv[1], "utf8"));
      const result = consumeDecisionOnce(process.argv[2], process.argv[3], decision,
        { run_id: decision.run_id, package_digest: decision.package_digest }, () => 0);
      process.stdout.write(JSON.stringify(result));
    `;
    const run = (id: string): Promise<{ ok: boolean; code?: string }> => new Promise((done) => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", script, decisionFile, dir, id], { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      child.stdout.on("data", (chunk) => { out += String(chunk); });
      child.on("close", () => {
        try { done(JSON.parse(out) as { ok: boolean; code?: string }); }
        catch { done({ ok: false, code: "NO_ANSWER" }); }
      });
    });
    const answers = await Promise.all([run("d1"), run("d2")]);
    const won = answers.filter((answer) => answer.ok).length;
    const lost = answers.filter((answer) => answer.code === "CONTROL_DECISION_CONSUMED").length;
    expect(won).toBe(1);
    expect(lost).toBe(1);
  });

  it("reads a decision out of the real approval source and nothing else", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-approvals-"));
    writeFileSync(join(dir, "d1.json"), JSON.stringify({ status: "approved" }), "utf8");
    expect(readApprovalDecision(dir, "d1")).toMatchObject({ status: "approved" });
    expect(readApprovalDecision(dir, "d2")).toBeNull();
    expect(readApprovalDecision(dir, "../d1")).toBeNull();
    expect(readApprovalDecision(dir, "..")).toBeNull();
  });

  it("does not read a decision that lives outside the approval directory", () => {
    const parent = mkdtempSync(join(tmpdir(), "maef-approvals-"));
    const dir = join(parent, "inside");
    mkdirSync(dir);
    writeFileSync(join(parent, "outside.json"), JSON.stringify({ status: "approved" }), "utf8");
    expect(readApprovalDecision(dir, "outside")).toBeNull();
  });

  it("refuses a record that only says approved and names a source of its own", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-approvals-"));
    writeFileSync(join(dir, "synthetic.json"), JSON.stringify({
      status: "approved", source: "not-a-real-owner-reply",
    }), "utf8");
    const binding: DecisionBinding = {
      run_id: target.run_id,
      package_digest: target.package_digest,
      scope_facts: { fixture: true },
      required_risks: ["R-FIX-01"],
      required_dependency_exception: "R-FIX-04",
    };
    expect(() => readApprovalDecision(dir, "synthetic", binding, () => nowMs)).toThrow();
  });

  it("accepts a record of the owner that verifies against the round", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-approvals-"));
    const binding: DecisionBinding = {
      run_id: target.run_id,
      package_digest: target.package_digest,
      scope_facts: { fixture: true },
      required_risks: ["R-FIX-01"],
      required_dependency_exception: "R-FIX-04",
    };
    const record = {
      scope: target.run_id,
      status: "approved",
      approved_by: "the owner of the fixture",
      approved_at: "2026-01-01T00:00:00Z",
      expires_at: "2026-01-01T01:00:00Z",
      answer_source: "the written reply of the owner",
      package_digest: target.package_digest,
      scope_facts: { fixture: true },
      accepted_risks: ["R-FIX-01"],
      accepted_dependency_exception: "R-FIX-04",
    };
    writeFileSync(join(dir, "real.json"), JSON.stringify(record), "utf8");
    expect(readApprovalDecision(dir, "real", binding, () => nowMs)).toMatchObject({ status: "approved" });
  });

  it("refuses a record that is bound to other materials, to another scope or to a machine answer", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-approvals-"));
    const binding: DecisionBinding = {
      run_id: target.run_id,
      package_digest: target.package_digest,
      scope_facts: { fixture: true },
      required_risks: ["R-FIX-01"],
      required_dependency_exception: "R-FIX-04",
    };
    const base = {
      scope: target.run_id,
      status: "approved",
      approved_by: "the owner of the fixture",
      approved_at: "2026-01-01T00:00:00Z",
      expires_at: "2026-01-01T01:00:00Z",
      answer_source: "the written reply of the owner",
      package_digest: target.package_digest,
      scope_facts: { fixture: true },
      accepted_risks: ["R-FIX-01"],
      accepted_dependency_exception: "R-FIX-04",
    };
    const cases: Record<string, unknown> = {
      otherDigest: { ...base, package_digest: "b".repeat(64) },
      otherScope: { ...base, scope: "run_other" },
      otherFacts: { ...base, scope_facts: { fixture: false } },
      machine: { ...base, answer_source: "runner" },
      expired: { ...base, expires_at: "2025-12-31T00:00:00Z" },
      old: { ...base, approved_at: "2025-12-01T00:00:00Z" },
      noRisks: { ...base, accepted_risks: [] },
      otherRisk: { ...base, accepted_risks: ["R-FIX-99"] },
      draft: { ...base, status: "draft" },
    };
    for (const [name, record] of Object.entries(cases)) {
      writeFileSync(join(dir, `${name}.json`), JSON.stringify(record), "utf8");
      expect(() => readApprovalDecision(dir, name, binding, () => nowMs), name).toThrow();
    }
  });

  it("does not let a decision of another round be read through the decision of this one", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-approvals-"));
    writeFileSync(join(dir, "d1.json"), JSON.stringify(ownerDecision("f")), "utf8");
    const binding: DecisionBinding = {
      run_id: "run_other",
      package_digest: "b".repeat(64),
      scope_facts: { fixture: true },
      required_risks: ["R-FIX-01"],
      required_dependency_exception: "R-FIX-04",
    };
    expect(() => readApprovalDecision(dir, "d1", binding, () => nowMs)).toThrow();
    // The file itself is still readable as a record: the refusal is about
    // the binding, not about the file.
    expect(readApprovalDecision(dir, "d1")).toMatchObject({ status: "approved" });
  });
});
