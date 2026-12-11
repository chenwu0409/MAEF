import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MaefError } from "@maef/core";
import { startWorkLoopCommand } from "@maef/cli";
import { writeFixtureProject } from "@maef/orchestrator";
import { NativeService } from "../fixtures/native-service.js";

/**
 * The grants of the roles reach the sessions of the team.
 *
 * The synthetic service records the body of every create. The test below
 * reads those bodies and holds two things:
 *
 * - a run that grants the roles something puts the rules of that grant
 *   into the create of the session of the role, and the roles stay apart
 *   from each other;
 * - a grant that the runtime cannot express exactly, or one that lies
 *   outside the scope the human approved, stops the run before any
 *   session exists.
 */

const CREDENTIAL_VARIABLE = "MAEF_TEST_INSTANCE_CREDENTIAL";
const PROVIDER_VARIABLE = "MINIMAX_API_KEY_GO";
const TEAM_KEY = "team-role-permissions";
const PROVIDER_ID = "minimax-cn-coding-plan-go";
const MODEL_ID = "MiniMax-M3.1-Flash";

let service: NativeService;
let directory: string;
let runDir: string;
let globalConfigDir: string;
let providerConfigPath: string;
let previousProviderCredential: string | undefined;

function providerConfig(): Record<string, unknown> {
  return {
    $schema: "https://opencode.ai/config.json",
    providers: {
      [PROVIDER_ID]: {
        name: "MiniMax Token Plan-GO",
        canonical: "minimax-cn-coding-plan",
        env: [PROVIDER_VARIABLE],
        settings: { apiKey: `{env:${PROVIDER_VARIABLE}}` },
        models: { [MODEL_ID]: {} },
      },
    },
  };
}

function writeConfig(
  policy: Record<string, unknown>,
  scope: Record<string, unknown>,
  top: Record<string, unknown> = {},
): string {
  const config = {
    base_url: service.baseUrl,
    password_env: CREDENTIAL_VARIABLE,
    project_dir: directory,
    provider_id: PROVIDER_ID,
    model_id: MODEL_ID,
    team_key: TEAM_KEY,
    task_ref: "task-role-permissions",
    project_ref: "project-role-permissions",
    task_input: "read the rule and report what you found",
    run_dir: runDir,
    core_store_id: "store-role-permissions",
    core_epoch: "epoch-role-permissions",
    provider_config_path: providerConfigPath,
    policy,
    scope: {
      budget: 6,
      wall_clock_ms: 60_000,
      request_timeout_ms: 5000,
      directory,
      provider_id: PROVIDER_ID,
      model_id: MODEL_ID,
      deny_all: false,
      instruction_sources: [],
      global_config_dir: globalConfigDir,
      ...scope,
    },
    ...top,
  };
  const path = join(directory, "work-loop.config.json");
  writeFileSync(path, JSON.stringify(config, null, 2), "utf8");
  return path;
}

/** The rules that the create of one session carried. */
function rulesOf(index: number): { action: string; resource: string; effect: string }[] {
  const body = service.createBodies[index] as { permissions?: unknown } | undefined;
  return Array.isArray(body?.permissions)
    ? (body?.permissions as { action: string; resource: string; effect: string }[])
    : [];
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "maef-role-project-"));
  runDir = mkdtempSync(join(tmpdir(), "maef-role-run-"));
  globalConfigDir = mkdtempSync(join(tmpdir(), "maef-role-config-"));
  writeFixtureProject(directory, { taskRef: "task-role-permissions" });
  service = await NativeService.start({
    directory,
    providerID: PROVIDER_ID,
    modelID: MODEL_ID,
    models: [
      {
        providerID: PROVIDER_ID,
        id: MODEL_ID,
        status: "active",
        name: "MiniMax Token Plan-GO",
        enabled: true,
      },
    ],
  });
  process.env[CREDENTIAL_VARIABLE] = "synthetic-instance-credential";
  service.configDirs = [globalConfigDir];
  previousProviderCredential = process.env[PROVIDER_VARIABLE];
  process.env[PROVIDER_VARIABLE] = "synthetic-provider-key";
  providerConfigPath = join(directory, "provider.json");
  writeFileSync(providerConfigPath, JSON.stringify(providerConfig(), null, 2), "utf8");
  writeFileSync(
    join(globalConfigDir, "opencode.json"),
    JSON.stringify(providerConfig(), null, 2),
    "utf8",
  );
});

afterEach(async () => {
  delete process.env[CREDENTIAL_VARIABLE];
  if (previousProviderCredential === undefined) {
    delete process.env[PROVIDER_VARIABLE];
  } else {
    process.env[PROVIDER_VARIABLE] = previousProviderCredential;
  }
  await service.close();
  rmSync(directory, { recursive: true, force: true });
  rmSync(runDir, { recursive: true, force: true });
  rmSync(globalConfigDir, { recursive: true, force: true });
});

describe("the grants of the roles", () => {
  it("puts the rules of every role into the create of its own session", async () => {
    const configPath = writeConfig(
      {
        files: ["docs/**", "packages/app/**", "out/reports/**"],
        commands: ["pnpm exec vitest run"],
        network: [],
        roles: {
          orchestrator: { read: ["docs/**"] },
          builder: {
            read: ["docs/**", "packages/app/**"],
            write: ["packages/app/**"],
            commands: ["pnpm exec vitest run"],
          },
          guardian: {
            read: ["docs/**", "packages/app/**"],
            write: ["out/reports/**"],
            commands: ["pnpm exec vitest run"],
            network: [],
          },
        },
      },
      {},
      // A reviewer that writes names the root of its own write surface
      // and the list of the commands it may run (the rule of the owner on
      // 2026-11-25). A configuration that leaves the root unnamed is
      // refused, and that refusal is the point of the check.
      {
        guardian_verification_root: "out/reports",
        guardian_verification_commands: [
          { command: "pnpm exec vitest run", output_paths: ["packages/app/dist"] },
        ],
      },
    );
    await startWorkLoopCommand({ configPath });
    expect(service.creates).toBe(3);
    const orchestrator = rulesOf(0);
    const builder = rulesOf(1);
    const guardian = rulesOf(2);
    // Every session starts with the complete deny.
    expect(orchestrator[0]).toEqual({ action: "*", resource: "*", effect: "deny" });
    // The Orchestrator reads and does not write and does not run.
    expect(orchestrator.some((rule) => rule.action === "read")).toBe(true);
    expect(orchestrator.some((rule) => rule.action === "edit")).toBe(false);
    expect(orchestrator.some((rule) => rule.action === "shell")).toBe(false);
    // The Builder writes the files of the task and runs the command.
    expect(builder.some((rule) => rule.action === "edit")).toBe(true);
    expect(builder).toContainEqual({
      action: "shell",
      resource: "pnpm exec vitest run",
      effect: "allow",
    });
    // The Guardian runs and writes its report, and does not write the code.
    expect(guardian).toContainEqual({
      action: "shell",
      resource: "pnpm exec vitest run",
      effect: "allow",
    });
    expect(guardian.some((rule) => rule.action === "edit" && rule.resource === "out/reports/*")).toBe(true);
    expect(guardian.some((rule) => rule.action === "edit" && rule.resource === "packages/app/*")).toBe(false);
  });

  it("refuses a grant that lies outside the scope of the task", async () => {
    const configPath = writeConfig(
      {
        files: ["docs/**"],
        commands: [],
        network: [],
        roles: { builder: { write: ["packages/app/**"] } },
      },
      {},
    );
    const failure = await startWorkLoopCommand({ configPath }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MaefError);
    expect((failure as MaefError).code).toBe("INVALID_INPUT");
    expect(service.creates).toBe(0);
  });

  it("refuses a grant that the runtime cannot express exactly", async () => {
    const configPath = writeConfig(
      {
        files: ["packages/*"],
        commands: [],
        network: [],
        roles: { builder: { read: ["packages/*"] } },
      },
      {},
    );
    const failure = await startWorkLoopCommand({ configPath }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MaefError);
    expect((failure as MaefError).code).toBe("INVALID_INPUT");
    expect(service.creates).toBe(0);
  });

  it("refuses a run that grants the roles something while the scope denies everything", async () => {
    const configPath = writeConfig(
      {
        files: [],
        commands: [],
        network: [],
        roles: { builder: { read: ["docs/**"] } },
      },
      { deny_all: true },
    );
    const failure = await startWorkLoopCommand({ configPath }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MaefError);
    expect((failure as MaefError).code).toBe("INVALID_INPUT");
    expect(service.creates).toBe(0);
  });

  it("refuses a run whose scope denies everything while its task grants something", async () => {
    const configPath = writeConfig(
      {
        files: ["docs/**"],
        commands: [],
        network: [],
        roles: { builder: { read: ["docs/**"] } },
      },
      { deny_all: true },
    );
    const failure = await startWorkLoopCommand({ configPath }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MaefError);
    expect((failure as MaefError).code).toBe("FORBIDDEN");
    expect(service.creates).toBe(0);
  });
});
