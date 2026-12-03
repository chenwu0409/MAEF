/**
 * The low-level entries refuse a caller that reaches for them from the
 * outside.
 *
 * The request side has exactly one entry: `maef work-loop round-start`.
 * The four entries underneath it used to answer a host that picked one of
 * them with a pointer on the standard error, and the host kept the old
 * command and the old values. So the entries refuse now: the exit code is
 * the code of a refusal (3), and the answer names the entry of the request
 * side and the command that serves the whole contract.
 *
 * The framework itself still uses the four entries. It says so with one
 * environment entry (`MAEF_FRAMEWORK_INTERNAL=1`) that it sets on the
 * child it starts. This check watches both sides of that line: a caller
 * from the outside is refused, and the framework is not.
 */

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const cli = resolve("packages/maef-cli/dist/cli.js");

const LOW_LEVEL: readonly string[][] = [
  ["work-loop", "package"],
  ["work-loop", "prepare"],
  ["work-loop", "start", "--config", "F:/nonexistent/work-loop.config.json"],
  ["work-loop", "resume-run", "--config", "F:/nonexistent/work-loop.config.json"],
];

describe("the low-level entries of the harness", () => {
  for (const args of LOW_LEVEL) {
    it(`refuses \`maef ${args.join(" ")}\` with the code of a refusal`, () => {
      const result = spawnSync(process.execPath, [cli, ...args], {
        encoding: "utf8",
        timeout: 30_000,
      });
      expect(result.status).toBe(3);
      // The answer names the entry of the request side and the command
      // that serves the whole contract.
      expect(result.stderr).toContain("maef work-loop round-start");
      expect(result.stderr).toContain("maef harness contract");
      // A refusal writes nothing on the standard output.
      expect(result.stdout).toBe("");
    });
  }

  it("does not refuse the framework itself", () => {
    const result = spawnSync(process.execPath, [cli, "work-loop", "prepare"], {
      encoding: "utf8",
      timeout: 30_000,
      env: { ...process.env, MAEF_FRAMEWORK_INTERNAL: "1" },
    });
    // The framework gets past the guard: the failure it sees is the
    // missing material of the round, not the refusal of the entry.
    expect(result.stderr).not.toContain("maef harness contract");
    expect(result.status).not.toBe(3);
  });
});
