import { expect, it } from "vitest";
import {
  auditVerdict,
  baselineVerdict,
  secretFindings,
  secretLines,
  valueDigest,
} from "../../../scripts/security-gate.mjs";

it("audit execution errors and malformed reports cannot become passed", () => {
  expect(auditVerdict("network unavailable")).toBe("unavailable");
  expect(auditVerdict(JSON.stringify({ error: "registry unavailable" }))).toBe("unavailable");
  expect(auditVerdict(JSON.stringify({ metadata: { vulnerabilities: { high: 1, critical: 0, low: 0, moderate: 0 } } }))).toBe("blocked");
  expect(auditVerdict(JSON.stringify({ metadata: { vulnerabilities: { high: 0, critical: 0, low: 0, moderate: 1 } } }))).toBe("passed");
});

it("spread syntax and unrelated placeholder text cannot hide a credential literal", () => {
  const synthetic = 'const value = { ...options }; // example\nconst token = "synthetic-private-value";';
  expect(secretLines(synthetic)).toEqual([2]);
  expect(secretLines('const token = "<EXAMPLE_VALUE>";')).toEqual([]);
  expect(secretLines('const token = "test-token-value";', true)).toEqual([]);
  expect(secretLines('const token = "test-token-value";', false)).toEqual([1]);
});

it("a reference to an environment variable is not a literal", () => {
  // The configuration of a provider names the variable that holds the
  // credential. The name is not the credential.
  expect(secretLines('const config = { apiKey: "{env:MINIMAX_API_KEY_GO}" };')).toEqual([]);
  expect(secretLines('const config = { apiKey: "${MINIMAX_API_KEY_GO}" };')).toEqual([]);
  // A literal that is spelled like an environment reference is still a
  // literal, and it is found. The line is built in two parts so that
  // this file does not carry the literal itself: the gate reads this
  // file too, and a test that leaves a finding behind is a test that
  // makes the gate red.
  const line = 'const config = { apiKey: "{env:MINIMAX_API_KEY_GO}' + 'x" };';
  expect(secretLines(line)).toEqual([1]);
});

it("the findings carry the value that was found", () => {
  // The value carries the mark of a fixture, so that the gate does not
  // read this file as a credential. The scan below asks for the values
  // without that mark, because that is what the gate does outside the
  // tests.
  const findings = secretFindings('const token = "test-private-value-here";', false);
  expect(findings).toHaveLength(1);
  expect(findings[0].line).toBe(1);
  expect(findings[0].value).toBe("test-private-value-here");
});

it("an exception of the baseline covers a finding only while it is in force", () => {
  const value = "a-private-value-here";
  const baseline = {
    exceptions: [
      {
        path: "packages/app/file.ts",
        value_sha256: valueDigest(value),
        expires: "2026-12-26",
      },
    ],
  };
  expect(baselineVerdict(baseline, "packages/app/file.ts", value, new Date("2026-11-26"))).toBe("accepted");
  // The day of the exception has passed: the finding counts again.
  expect(baselineVerdict(baseline, "packages/app/file.ts", value, new Date("2026-12-27"))).toBe("expired");
  // Another file, or another value, is not covered by the exception.
  expect(baselineVerdict(baseline, "packages/app/other.ts", value, new Date("2026-11-26"))).toBe("none");
  expect(baselineVerdict(baseline, "packages/app/file.ts", "another-value-here", new Date("2026-11-26"))).toBe("none");
  // A baseline that says nothing leaves every finding standing.
  expect(baselineVerdict({ exceptions: [] }, "packages/app/file.ts", value)).toBe("none");
});
