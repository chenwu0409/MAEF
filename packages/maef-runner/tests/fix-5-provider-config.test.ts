/**
 * 必修五: the configuration of the provider is installed in the
 * configuration of the isolated instance before the instance starts.
 *
 * The gap of run-14 was that the runner resolved
 * `spec.materials.instance_config` and never used it: the configuration
 * directory of the isolated instance stayed empty, the instance knew no
 * provider and the readiness gate waited for the approved model until the
 * deadline of the round was over.
 *
 * The copy is exclusive: a configuration that is already in place with
 * another content is a refusal and is never overwritten, and a
 * configuration that is already in place with the same content is accepted.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { installProviderConfig, PathPolicyError } from "../src/lib/workspace.js";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

/** The file of the configuration of the provider inside the isolated instance. */
function instanceConfigOf(instanceDataDir: string): string {
  return join(instanceDataDir, "config", "opencode", "opencode.json");
}

/**
 * The dependencies of a round whose production phase runs but starts no
 * process: the spawn of the fixture fails on purpose, **after** the
 * configuration of the provider was installed.
 */
function productionDeps(): Record<string, unknown> {
  return {
    runPhases: undefined,
    spawnImpl: () => {
      throw new Error("the fixture of this test starts no process");
    },
  };
}

describe("必修五 the configuration of the provider", () => {
  it("installs the configuration in the isolated instance on the production path", async () => {
    const fixture = makeRoundFixture();
    try {
      const target = instanceConfigOf(fixture.paths.instanceDataDir);
      expect(existsSync(target)).toBe(false);

      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps(productionDeps()) as never,
      });

      const step = outcome.steps.find((entry) => entry.name === "install_provider_config");
      expect(step?.ok).toBe(true);
      expect(step?.detail).toContain(
        "the configuration of the provider is installed in the configuration of the isolated instance",
      );
      expect(existsSync(target)).toBe(true);
      // The file is the material of the round, byte for byte.
      expect(Buffer.compare(readFileSync(target), readFileSync(fixture.paths.providerConfigSource))).toBe(0);
      expect(readFileSync(target, "utf8")).toBe(readFileSync(fixture.instanceConfigFile, "utf8"));
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses to overwrite a configuration of the isolated instance with another content", async () => {
    const fixture = makeRoundFixture();
    try {
      const target = instanceConfigOf(fixture.paths.instanceDataDir);
      mkdirSync(join(fixture.paths.instanceDataDir, "config", "opencode"), { recursive: true });
      writeFileSync(target, "{\n  \"provider\": \"another one\"\n}\n", { encoding: "utf8" });

      expect(() =>
        installProviderConfig({
          instanceDataDir: fixture.paths.instanceDataDir,
          providerConfigSource: fixture.paths.providerConfigSource,
          tempRoot: fixture.paths.tempRoot,
        }),
      ).toThrow(PathPolicyError);
      // The file that was there is still there, with its own content.
      expect(readFileSync(target, "utf8")).toBe("{\n  \"provider\": \"another one\"\n}\n");

      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps(productionDeps()) as never,
      });
      const step = outcome.steps.find((entry) => entry.name === "install_provider_config");
      expect(step?.ok).toBe(false);
      expect(readFileSync(target, "utf8")).toBe("{\n  \"provider\": \"another one\"\n}\n");
    } finally {
      fixture.cleanup();
    }
  });

  it("accepts a configuration of the isolated instance that is already in place", async () => {
    const fixture = makeRoundFixture();
    try {
      const target = instanceConfigOf(fixture.paths.instanceDataDir);
      mkdirSync(join(fixture.paths.instanceDataDir, "config", "opencode"), { recursive: true });
      const source = readFileSync(fixture.paths.providerConfigSource);
      writeFileSync(target, source);

      const installed = installProviderConfig({
        instanceDataDir: fixture.paths.instanceDataDir,
        providerConfigSource: fixture.paths.providerConfigSource,
        tempRoot: fixture.paths.tempRoot,
      });
      expect(installed.installed).toBe(false);
      expect(Buffer.compare(readFileSync(target), source)).toBe(0);

      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps(productionDeps()) as never,
      });
      const step = outcome.steps.find((entry) => entry.name === "install_provider_config");
      expect(step?.ok).toBe(true);
      expect(Buffer.compare(readFileSync(target), source)).toBe(0);
    } finally {
      fixture.cleanup();
    }
  });
});
