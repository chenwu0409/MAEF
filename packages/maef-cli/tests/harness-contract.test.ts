/**
 * The contract of the entry of the harness: the request side has one
 * entry, the order of the steps is written down, and the four things that
 * only the owner can give are named.
 */

import { describe, expect, it } from "vitest";
import { harnessContract, renderHarnessContract, HARNESS_CONTRACT_VERSION } from "../src/harness-contract.js";

describe("the contract of the entry of the harness", () => {
  it("names one entry, and the steps of a round in order", () => {
    const contract = harnessContract();
    expect(contract.entry).toBe("maef work-loop round-start");
    expect(contract.version).toBe(HARNESS_CONTRACT_VERSION);
    const orders = contract.steps.map((step) => step.order);
    expect(orders).toEqual([0, 1, 2, 3, 4]);
    const commands = contract.steps.map((step) => step.command);
    expect(commands[0]).toContain("maef doctor");
    expect(commands[1]).toContain("maef work-loop round-start");
    expect(commands[2]).toContain("maef work-loop approval");
    expect(commands[3]).toContain("maef work-loop run");
    expect(commands[4]).toContain("maef work-loop closeout");
  });

  it("names the four things that only the owner can give", () => {
    const contract = harnessContract();
    expect(contract.owner_only.length).toBe(4);
    const joined = contract.owner_only.join(" ");
    expect(joined).toContain("要证明什么");
    expect(joined).toContain("模型");
    expect(joined).toContain("风险");
    expect(joined).toContain("批准");
  });

  it("points the low-level entries back at the entry, and says that they refuse", () => {
    const contract = harnessContract();
    const commands = contract.low_level.map((entry) => entry.command);
    expect(commands).toContain("maef work-loop package");
    expect(commands).toContain("maef work-loop prepare");
    for (const entry of contract.low_level) {
      expect(entry.why).toContain("maef work-loop round-start");
      // A low-level entry does not only point at the entry: it refuses a
      // caller that reaches for it from the outside.
      expect(entry.why).toContain("会被拒绝");
    }
  });

  it("says in the text that the order lives in the program, not in a prompt", () => {
    const text = renderHarnessContract();
    expect(text).toContain("maef work-loop round-start");
    expect(text).toContain("maef harness contract");
    expect(text).toContain("只有负责人能给的四样");
    expect(text).toContain("底层入口");
  });

  it("gives every step its refusals and its repeat semantics", () => {
    const contract = harnessContract();
    for (const step of contract.steps) {
      expect(step.required.length).toBeGreaterThan(0);
      expect(step.produces.length).toBeGreaterThan(0);
      expect(step.idempotency.length).toBeGreaterThan(0);
    }
    const start = contract.steps.find((step) => step.order === 1)!;
    const refusals = start.refusals.join(" ");
    expect(refusals).toContain("verification_checklist_missing");
    expect(refusals).toContain("execution_plan_missing");
    expect(refusals).toContain("knowledge_source_mismatch");
  });
});
