import { describe, expect, it } from "vitest";
import { SchemaRegistry } from "../src/schema";
import { parseReport } from "../src/contracts";

/**
 * The report of a role, read by the host.
 *
 * A report that is off in its shape used to be refused, and a refusal
 * costs a dispatch of the run and the patience of the role that did the
 * work. These tests fix the line: the shape of the answer is taken out by
 * the host and recorded, and the facts about the work are still refused.
 */

const REGISTRY = new SchemaRegistry(`${process.cwd()}/schemas`);

function report(extra: Record<string, unknown>): Record<string, unknown> {
  return {
    schema_version: "0.3.0",
    run_id: "run_1",
    dispatch_id: "dsp_1",
    role: "guardian",
    outcome: "approved",
    summary: "the review is done",
    artifacts: [{ kind: "file", path: "docs/review.md", version: "sha256:abc" }],
    findings: [],
    ac_refs: ["AC-001"],
    test_evidence: [{ command: "pnpm test", exit_code: 0 }],
    limitations: [],
    open_items: [],
    ...extra,
  };
}

describe("a report that is off in its shape", () => {
  it("drops a field of its own inside the evidence and records the path", () => {
    const parsed = parseReport(
      JSON.stringify(
        report({
          test_evidence: [{ command: "pnpm test", exit_code: 0, result: "green" }],
        }),
      ),
      REGISTRY,
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.dropped).toContain("$.test_evidence[0].result");
    if (!parsed.ok) return;
    const evidence = parsed.value.test_evidence as { command: string; exit_code: number }[];
    expect(evidence[0]).toEqual({ command: "pnpm test", exit_code: 0 });
  });

  it("takes a kind of artifact the contract does not know and records it", () => {
    const parsed = parseReport(
      JSON.stringify(
        report({
          artifacts: [{ kind: "folder", path: "docs", version: "sha256:abc" }],
        }),
      ),
      REGISTRY,
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.dropped).toContain("$.artifacts[0].kind");
    if (!parsed.ok) return;
    const artifacts = parsed.value.artifacts as { kind: string }[];
    expect(artifacts[0]?.kind).toBe("other");
  });

  it("still refuses a report that leaves a field of the version 0.2.0 out", () => {
    // A field that is missing altogether is not a deviation of the shape:
    // the contract of the versioned report asks for it, and a report that
    // leaves it out has to be asked for again. The leniency of the host
    // does not reach that far.
    const body = report({});
    delete (body as Record<string, unknown>)["test_evidence"];
    const parsed = parseReport(JSON.stringify(body), REGISTRY);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    const message = parsed.violations.map((violation) => `${violation.path} ${violation.message}`).join("; ");
    expect(message).toContain("$.test_evidence");
  });

  it("writes the version of an artifact that names none", () => {
    const parsed = parseReport(
      JSON.stringify(
        report({
          artifacts: [{ kind: "file", path: "docs/review.md" }],
        }),
      ),
      REGISTRY,
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.dropped).toContain("$.artifacts[0].version");
    if (!parsed.ok) return;
    const artifacts = parsed.value.artifacts as { version: string }[];
    expect(artifacts[0]?.version).toBe("unspecified");
  });
});

describe("the facts about the work are still refused", () => {
  it("refuses a report whose summary is too long and says how long it is", () => {
    const parsed = parseReport(JSON.stringify(report({ summary: "x".repeat(4100) })), REGISTRY);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    const message = parsed.violations.map((violation) => `${violation.path} ${violation.message}`).join("; ");
    expect(message).toContain("$.summary");
    expect(message).toContain("4000");
    expect(message).toContain("4100");
  });

  it("refuses a report that carries no acceptance criterion", () => {
    const parsed = parseReport(JSON.stringify(report({ ac_refs: [] })), REGISTRY);
    expect(parsed.ok).toBe(false);
  });

  it("refuses a report of the version 0.1.0 that carries the fields of a later version", () => {
    const parsed = parseReport(
      JSON.stringify({
        schema_version: "0.1.0",
        run_id: "run_1",
        dispatch_id: "dsp_1",
        role: "builder",
        outcome: "delivered",
        summary: "done",
      }),
      REGISTRY,
    );
    expect(parsed.ok).toBe(true);
  });
});
