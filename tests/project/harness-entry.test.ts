import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { harnessContract } from "../../packages/maef-cli/src/harness-contract.js";

/**
 * The entry of the harness, guarded.
 *
 * The harness has one entry for the request side: `maef work-loop
 * round-start`. Everything that a later agent reads before it starts the
 * harness — the entry of the repository, the entry document, the task book
 * template — has to **name** that entry and the command that serves the
 * whole contract (`maef harness contract`).
 *
 * The rule this check enforces is the one the repository already holds for
 * every other interface rule: the rule lives in the code, and the
 * documents and the prompts only point at it. A surface that stops naming
 * the contract is a surface that sends the next agent back to guessing.
 */
const SURFACES: readonly string[] = [
  "AGENTS.md",
  "docs/START-HERE.md",
  "templates/rounds/morgan-led-task.md",
];

describe("the entry of the harness", () => {
  it("has exactly one entry on the request side", () => {
    const contract = harnessContract();
    expect(contract.entry).toBe("maef work-loop round-start");
    // The steps of a round are named by the contract, and the first one
    // that opens a round is the entry.
    expect(contract.steps.find((step) => step.order === 1)!.command).toContain(
      contract.entry,
    );
  });

  it("serves the contract from the program, with the four things only the owner can give", () => {
    const contract = harnessContract();
    expect(contract.owner_only.length).toBe(4);
    expect(contract.version.length).toBeGreaterThan(0);
  });

  for (const surface of SURFACES) {
    it(`${surface} names the entry and the command that serves the contract`, () => {
      const text = readFileSync(surface, "utf8");
      expect(text).toContain("maef work-loop round-start");
      expect(text).toContain("maef harness contract");
    });
  }

  it("refuses the low-level entries, in the program itself", () => {
    const source = readFileSync("packages/maef-cli/src/cli.ts", "utf8");
    // The refusal exists, and it is called on every low-level branch.
    expect(source).toContain("refuseLowLevelEntry");
    const calls = source.match(/if \(refuseLowLevelEntry\(/g) ?? [];
    expect(calls.length).toBeGreaterThanOrEqual(4);
    // A refusal is a refusal: the exit code is 3, not a pointer on stderr.
    const refusals = source.match(/if \(refuseLowLevelEntry\([^)]*\)\) return 3;/g) ?? [];
    expect(refusals.length).toBeGreaterThanOrEqual(4);
    expect(source).toContain("maef harness contract");
  });

  it("names the entry in the usage of the program, and marks the low-level entries", () => {
    const source = readFileSync("packages/maef-cli/src/cli.ts", "utf8");
    expect(source).toContain("maef harness contract [--format text|json]");
    expect(source).toContain("a low-level entry: a caller from the outside is refused with the code 3");
  });

  it("writes the entry into the reading of the machine, so a host that checks learns it", () => {
    const source = readFileSync("packages/maef-cli/src/doctor.ts", "utf8");
    expect(source).toContain("maef work-loop round-start");
    expect(source).toContain("maef harness contract");
  });
});
