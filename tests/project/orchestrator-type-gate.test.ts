import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The type gate of the orchestrator package covers its tests.
 *
 * The type gate of the package used to read the sources of the package
 * only: a type error in a test of the package was therefore not a failure
 * of anything, and a test that no longer fitted its own contract still
 * passed. The gate reads the tests now, under a configuration of its own
 * that writes nothing into the build output.
 *
 * Three things are checked here, and they are the three halves of the
 * promise of the gate:
 *
 * 1. the configuration of the gate reads the tests and writes nothing;
 * 2. the compiler reports a type error of the tests tree, so that the gate
 *    is a gate and not a formality (the sample carries the kind of error
 *    that the runs of run-43 and of run-44 found);
 * 3. the tree of the package as it stands passes the gate.
 */

const PACKAGE = "packages/maef-orchestrator";
const GATE = `${PACKAGE}/tsconfig.tests.json`;
const SAMPLE = `${PACKAGE}/fixtures/type-error-sample/tsconfig.json`;
const DIST = `${PACKAGE}/dist`;

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

function compilerOptions(): Record<string, unknown> {
  const config = readJson(GATE);
  return (config["compilerOptions"] ?? {}) as Record<string, unknown>;
}

function listingOf(directory: string): string[] {
  const entries: string[] = [];
  const walk = (path: string, prefix: string): void => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name);
      const name = `${prefix}${entry.name}`;
      if (entry.isDirectory()) walk(child, `${name}/`);
      else entries.push(`${name}:${statSync(child).size}`);
    }
  };
  walk(directory, "");
  return entries.sort();
}

function runCompiler(project: string): { readonly code: number; readonly output: string } {
  const require = createRequire(import.meta.url);
  try {
    const output = execFileSync(
      process.execPath,
      [require.resolve("typescript/bin/tsc"), "-p", project, "--noEmit"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    return { code: 0, output };
  } catch (error) {
    const failure = error as { readonly status?: number; readonly stdout?: string; readonly stderr?: string };
    return {
      code: failure.status ?? 1,
      output: `${failure.stdout ?? ""}${failure.stderr ?? ""}`,
    };
  }
}

describe("the type gate of the orchestrator package", () => {
  it("reads the tests of the package and writes nothing into the build output", () => {
    const config = readJson(GATE);
    const include = (config["include"] ?? []) as readonly string[];
    expect(include.some((entry) => entry.startsWith("tests/"))).toBe(true);

    const options = compilerOptions();
    expect(options["noEmit"]).toBe(true);
    expect(options["composite"]).toBe(false);
    expect(options["outDir"]).toBeUndefined();
    expect(options["declaration"]).toBe(false);
  });

  it("reports a type error of the tests tree", () => {
    // The sample carries one error of the kind that the tests of the
    // package carried before the gate read them. The gate has to report it:
    // a gate that stays silent is not a gate.
    const result = runCompiler(SAMPLE);
    expect(result.code).not.toBe(0);
    expect(result.output).toContain("TS2345");
    expect(result.output).toContain("sample.ts");
  });

  it("passes the tree of the package as it stands, and writes nothing", () => {
    const before = listingOf(DIST);
    const result = runCompiler(GATE);
    expect(result.output).toBe("");
    expect(result.code).toBe(0);
    expect(listingOf(DIST)).toEqual(before);
  });
});
