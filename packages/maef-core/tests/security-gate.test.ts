import { expect, it } from "vitest";
import { auditVerdict, secretLines } from "../../../scripts/security-gate.mjs";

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
