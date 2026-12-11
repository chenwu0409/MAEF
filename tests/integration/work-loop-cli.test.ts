import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CoreInstanceLock, MaefError } from "@maef/core";
import {
  ancestorsOf,
  INSTRUCTION_PROBLEM_CODES,
  safeId,
  type InstructionSourceReader,
} from "@maef/adapter-opencode";
import { startWorkLoopCommand, statusWorkLoopCommand, type WorkLoopCheck } from "@maef/cli";
import {
  TeamLease,
  teamLeasePath,
  writeBaselineFixture,
  writeFixtureProject,
} from "@maef/orchestrator";
import { NativeService, TASK_MARKER } from "../fixtures/native-service.js";
import { prepareRound, readRoundSpec } from "../../packages/maef-runner/src/index.js";
import { makeRoundFixture } from "../../packages/maef-runner/tests/helpers.js";

/**
 * The entry point of a run of three roles.
 *
 * The owner starts one command with one file of configuration. The host
 * checks the approved scope, makes the team, starts the run and drives
 * it. The owner never creates a session, never copies a session id and
 * never carries a message between two roles.
 *
 * The runtime is a synthetic service that speaks the wire of OpenCode
 * 2.3.0 and the roles are scripted.
 *
 * The checks of this file are the ones of the repair packages:
 *
 * - the file of the isolated provider has the shape that the instance of
 *   OpenCode 2.3.0 really uses, it names the route that this repository
 *   has verified, and the model of the run has to be in the catalogue of
 *   the running instance;
 * - the address of the instance is an origin and nothing else, and the
 *   refusal of an address never writes its secret into a message;
 * - one host drives the sessions of a team, whichever directory of the
 *   run it uses and whichever process it is, and it gives the lease of
 *   the team back when anything fails;
 * - the status of a run reads the file and changes nothing;
 * - a run that does not pass every check creates nothing at all.
 */

const CREDENTIAL_VARIABLE = "MAEF_TEST_INSTANCE_CREDENTIAL";
/**
 * The variable that holds the credential of the verified route.
 *
 * The route of the run is the alias of the Minimax Token Plan-GO package
 * and the credential of that package comes from this variable; the value
 * that the test puts into it is synthetic and never a key.
 */
const PROVIDER_VARIABLE = "MINIMAX_API_KEY_GO";
/** The variable of another package; it is not the approved credential. */
const OTHER_PROVIDER_VARIABLE = "MINIMAX_API_KEY_STARTER";
const TEAM_KEY = "team-cli-loop";
const PROVIDER_ID = "minimax-cn-coding-plan-go";
const MODEL_ID = "MiniMax-M3.1-Flash";

let service: NativeService;
let directory: string;
let runDir: string;
let globalConfigDir: string;
let configPath: string;
let providerConfigPath: string;
let previousProviderCredential: string | undefined;

/**
 * The shape of the file of the isolated provider.
 *
 * It is the shape of the run that this repository proved: the providers
 * live under `providers`, the entry names the canonical provider of the
 * built-in catalogue, the credential is a reference to an environment
 * variable and the provider carries the model of the run. The entry
 * carries no other field: a field that this repository has not verified
 * (a package, an endpoint of its own) is refused by the host, because
 * the host cannot prove that it still is the approved route.
 */
function providerConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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
    ...overrides,
  };
}

/**
 * The entry of one provider of the isolated file.
 *
 * The tests of the route write the entry that they want to check and
 * nothing else, so that a refusal is about the entry and not about the
 * file around it.
 */
function writeProviderEntry(entry: Record<string, unknown>): void {
  writeFileSync(
    providerConfigPath,
    JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        providers: { [PROVIDER_ID]: entry },
      },
      null,
      2,
    ),
    "utf8",
  );
}

/** The entry of the provider of the verified route. */
function verifiedProviderEntry(): Record<string, unknown> {
  return {
    name: "MiniMax Token Plan-GO",
    canonical: "minimax-cn-coding-plan",
    env: [PROVIDER_VARIABLE],
    settings: { apiKey: `{env:${PROVIDER_VARIABLE}}` },
    models: { [MODEL_ID]: {} },
  };
}

/** The refusal of the entry point, as the host threw it. */
interface HostFailure extends Error {
  readonly code?: string;
  readonly details?: Record<string, unknown>;
  readonly detail?: Record<string, unknown>;
}

/** The check of the isolated provider of a refusal. */
function providerCheckOf(error: HostFailure): WorkLoopCheck | undefined {
  const checks = error.details?.["checks"] ?? error.detail?.["checks"];
  if (!Array.isArray(checks)) return undefined;
  return (checks as WorkLoopCheck[]).find((check) => check.name === "provider_configuration");
}

/**
 * The refusal of the entry point.
 *
 * The host may refuse with its own error or with the error of the
 * work-loop package: what matters is that it refused and what it said.
 */
async function refuse(path: string): Promise<HostFailure> {
  try {
    await startWorkLoopCommand({ configPath: path });
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return error as HostFailure;
  }
  throw new Error("the entry point did not refuse the run");
}

/**
 * The refusal of the entry point with a reader of the file system.
 *
 * The reader is the seam that lets a test say that the file system of
 * the machine cannot answer for a path. The refusal has to be the same
 * refusal that a fault of the disk produces.
 */
async function refuseWith(
  path: string,
  reader: InstructionSourceReader,
): Promise<HostFailure> {
  try {
    await startWorkLoopCommand({ configPath: path, instructionReader: reader });
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return error as HostFailure;
  }
  throw new Error("the entry point did not refuse the run");
}

/**
 * The reader of a file system that cannot answer for anything.
 *
 * Every path is in the third state: the check may neither say that a
 * file is there nor that it is not there.
 */
function unreadableReader(): InstructionSourceReader {
  return {
    fileState: () => "undetermined",
    directoryState: () => "undetermined",
    ancestorsOf,
    fileDigest: () => null,
    realPath: () => null,
  };
}

/**
 * The scope of a run that pins an installation of the runtime.
 *
 * The installation is a file of the test and the digest of that file is
 * the digest that the scope pins: the check compares the bytes that it
 * reads with the bytes that the owner approved.
 */
function scopeWithInstallation(installation: string): Record<string, unknown> {
  const digest = createHash("sha256").update(readFileSync(installation)).digest("hex");
  return {
    budget: 6,
    wall_clock_ms: 60_000,
    request_timeout_ms: 5000,
    directory,
    provider_id: PROVIDER_ID,
    model_id: MODEL_ID,
    deny_all: true,
    instruction_sources: [],
    global_config_dir: globalConfigDir,
    native_binary_path: installation,
    native_binary_sha256: digest,
  };
}

function writeConfig(overrides: Record<string, unknown> = {}): string {
  // The selection of the run is one input: the owner names the provider
  // and the model once, and the copies of the scope are derived from
  // that one input.
  const providerId =
    typeof overrides["provider_id"] === "string" ? overrides["provider_id"] : PROVIDER_ID;
  const modelId = typeof overrides["model_id"] === "string" ? overrides["model_id"] : MODEL_ID;
  const config = {
    base_url: service.baseUrl,
    password_env: CREDENTIAL_VARIABLE,
    project_dir: directory,
    provider_id: providerId,
    model_id: modelId,
    team_key: TEAM_KEY,
    task_ref: "task-cli-loop",
    project_ref: "project-cli-loop",
    task_input: `check the rule ${TASK_MARKER} and report what you found`,
    run_dir: runDir,
    core_store_id: "store-cli-loop",
    core_epoch: "epoch-cli-loop",
    provider_config_path: providerConfigPath,
    policy: { files: [], commands: [], network: [] },
    scope: {
      budget: 6,
      wall_clock_ms: 60_000,
      request_timeout_ms: 5000,
      directory,
      provider_id: providerId,
      model_id: modelId,
      deny_all: true,
      // The run approves no instruction source at all and names the
      // directory of the configuration of the isolated instance, which
      // the instance has to name as well.
      instruction_sources: [],
      global_config_dir: globalConfigDir,
    },
    ...overrides,
  };
  const path = join(directory, "work-loop.config.json");
  writeFileSync(path, JSON.stringify(config, null, 2), "utf8");
  return path;
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "maef-cli-project-"));
  runDir = mkdtempSync(join(tmpdir(), "maef-cli-run-"));
  // The directory of the configuration of the isolated instance. The
  // instance names it itself, and the run declares the same one: a
  // declaration of the caller alone is never enough.
  globalConfigDir = mkdtempSync(join(tmpdir(), "maef-cli-config-"));
  // The project of the run: the roles receive the constitution and the
  // card of the task of the run, not a reference to them.
  writeFixtureProject(directory, { taskRef: "task-cli-loop" });
  service = await NativeService.start({
    directory,
    providerID: PROVIDER_ID,
    modelID: MODEL_ID,
    models: [
      { providerID: PROVIDER_ID, id: MODEL_ID, status: "active", name: "MiniMax Token Plan-GO", enabled: true },
      { providerID: PROVIDER_ID, id: "MiniMax-M2.7-highspeed", status: "deprecated", enabled: true },
    ],
  });
  process.env[CREDENTIAL_VARIABLE] = "synthetic-instance-credential";
  service.configDirs = [globalConfigDir];
  // The value is synthetic; the variable that holds it is the one of the
  // verified route. The value of the environment of the host is kept and
  // put back afterwards.
  previousProviderCredential = process.env[PROVIDER_VARIABLE];
  process.env[PROVIDER_VARIABLE] = "synthetic-provider-key";
  providerConfigPath = join(directory, "provider.json");
  writeFileSync(providerConfigPath, JSON.stringify(providerConfig(), null, 2), "utf8");
  // The declaration of the configuration of the run: the file that the
  // run itself wrote into the configuration directory that it declared.
  // It is the source of truth for the credential of the provider, because
  // the runtime expands a reference to an environment variable when it
  // loads a document and the answer then carries a value where the
  // declaration carries the reference.
  writeFileSync(
    join(globalConfigDir, "opencode.json"),
    JSON.stringify(providerConfig(), null, 2),
    "utf8",
  );
  configPath = writeConfig();
});

afterEach(async () => {
  delete process.env[CREDENTIAL_VARIABLE];
  if (previousProviderCredential === undefined) {
    delete process.env[PROVIDER_VARIABLE];
  } else {
    process.env[PROVIDER_VARIABLE] = previousProviderCredential;
  }
  await service.close();
  // A handle that a child process still holds is released a moment after
  // the child is gone: the removal waits for it instead of failing.
  rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(runDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(globalConfigDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("the entry point of a run", () => {
  it("makes the team, runs the loop and ends it", async () => {
    const result = await startWorkLoopCommand({ configPath });
    expect(result.state).toBe("completed");
    expect(result.blocked_reason).toBeNull();
    expect(result.dispatches).toHaveLength(5);
    expect(result.reports).toHaveLength(2);
    expect(Object.keys(result.team.sessions)).toEqual(["orchestrator", "builder", "guardian"]);
    // Every check of the approved scope passed.
    expect(result.checks.every((check) => check.ok)).toBe(true);
    // Three sessions were made and nothing was made twice.
    expect(service.creates).toBe(3);
    // The lease of the team is given back when the run ends.
    const lease = TeamLease.acquire(directory, TEAM_KEY);
    expect(lease).not.toBeNull();
    lease?.release();
  });

  it("names the normative asset that the roles of the run were given", async () => {
    // The run is bound to one version and one digest of the asset. The
    // entry point says which one, so that a reader of the output knows
    // the rules that the roles received.
    const result = await startWorkLoopCommand({ configPath });
    expect(result.baseline.id).toBe("maef.coding-team");
    // The version is the version of the normative asset of the
    // repository. The assertion reads the asset instead of repeating a
    // number: a number written here goes stale the day the asset is
    // replaced, and a stale number is a red test that says nothing.
    const asset = JSON.parse(
      readFileSync(join("policies", "coding-team.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(result.baseline.version).toBe(asset["baseline_version"]);
    expect(result.baseline.sha256).toMatch(/^[0-9a-f]{64}$/);
    const status = statusWorkLoopCommand({ runId: result.run_id, runDir });
    expect(status["baseline"]).toEqual(result.baseline);
  });

  it("refuses a run whose normative asset is not there", async () => {
    // The rules of the roles have one source and no copy in the code: an
    // asset that cannot be read is a refusal, and nothing is created.
    const emptyPolicyDir = join(directory, "no-policy");
    mkdirSync(emptyPolicyDir, { recursive: true });
    const path = writeConfig({ policy_dir: emptyPolicyDir });
    const error = await refuse(path);
    expect(error.code).toBe("INVALID_INPUT");
    expect(String(error.message)).toMatch(/normative asset/);
    // Nothing was made: the asset is read before anything else.
    expect(service.creates).toBe(0);
  });

  it("reads the state of the run from the file of the run", async () => {
    const result = await startWorkLoopCommand({ configPath });
    const status = statusWorkLoopCommand({ runId: result.run_id, runDir });
    expect(status["run_id"]).toBe(result.run_id);
    expect(status["state"]).toBe("completed");
    expect((status["reports"] as unknown[]).length).toBe(2);
  });

  it("makes no second session when the owner starts the entry point again", async () => {
    const first = await startWorkLoopCommand({ configPath });
    expect(first.state).toBe("completed");
    const creates = service.creates;
    const second = await startWorkLoopCommand({ configPath });
    expect(second.state).toBe("completed");
    // The team of the second run is the team of the first one: the same
    // three sessions, bound again and checked again.
    expect(service.creates).toBe(creates);
    expect(second.team.sessions).toEqual(first.team.sessions);
  });

  it("refuses a run that does not stay inside the approved scope", async () => {
    const path = writeConfig({
      scope: {
        budget: 6,
        wall_clock_ms: 60_000,
        request_timeout_ms: 5000,
        directory: "F:/projects/other",
        provider_id: PROVIDER_ID,
        model_id: MODEL_ID,
        deny_all: true,
        instruction_sources: [],
        global_config_dir: globalConfigDir,
      },
    });
    await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
    // Nothing was made: the host checked the scope before it called the
    // runtime.
    expect(service.creates).toBe(0);
  });

  it("refuses a run without the credential of the instance", async () => {
    delete process.env[CREDENTIAL_VARIABLE];
    await expect(startWorkLoopCommand({ configPath })).rejects.toBeInstanceOf(MaefError);
    expect(service.creates).toBe(0);
  });

  it("refuses a configuration that does not name the approved scope", async () => {
    const path = join(directory, "broken.json");
    writeFileSync(path, JSON.stringify({ base_url: service.baseUrl }), "utf8");
    await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
  });
});

describe("the selection of the model", () => {
  it("passes the owner's two preparation parameters to all three native session creates", async () => {
    const fixture = makeRoundFixture({ twoRoots: true });
    try {
      const draft = { ...fixture.spec, project_dir: directory,
        materials: { ...fixture.spec.materials, config: configPath } };
      writeFileSync(fixture.specFile, JSON.stringify(draft));
      writeFileSync(fixture.taskInputFile, `check the rule ${TASK_MARKER}\n\n## 本轮要验清单\n\n- the rule is checked -> the report of the run names the marker\n`);
      const prepared = prepareRound({ specFile: fixture.specFile, requestFile: fixture.taskInputFile,
        ownerChoice: { providerId: PROVIDER_ID, modelId: MODEL_ID, source: "synthetic-owner-reply", reuse: "once" } });
      expect(prepared.ok).toBe(true);
      const spec = readRoundSpec(prepared.spec_file!);
      const result = await startWorkLoopCommand({ configPath: spec.materials.config });
      expect(result.state).toBe("completed");
      expect(service.createBodies).toHaveLength(3);
      for (const body of service.createBodies) expect(body["model"]).toEqual({ providerID: PROVIDER_ID, id: MODEL_ID });
    } finally { fixture.cleanup(); }
  });

  it("refuses a role selection that differs from the approved role map before creating sessions", async () => {
    const c = JSON.parse(readFileSync(configPath, "utf8"));
    const uniform = Object.fromEntries(["orchestrator", "builder", "guardian"].map(r => [r, { provider_id: PROVIDER_ID, model_id: MODEL_ID }]));
    c.role_models = structuredClone(uniform); c.scope.role_models = uniform;
    c.role_models.guardian.model_id = "unapproved-review-model";
    writeFileSync(configPath, JSON.stringify(c));
    await expect(startWorkLoopCommand({ configPath })).rejects.toThrow("role models differ");
    expect(service.creates).toBe(0); expect(service.prompts).toHaveLength(0);
  });

  it("refuses a wrong role readback rather than silently switching models", async () => {
    const c = JSON.parse(readFileSync(configPath, "utf8"));
    const uniform = Object.fromEntries(["orchestrator", "builder", "guardian"].map(r => [r, { provider_id: PROVIDER_ID, model_id: MODEL_ID }]));
    c.role_models = uniform; c.scope.role_models = uniform;
    writeFileSync(configPath, JSON.stringify(c));
    service.readBackModel = { providerID: PROVIDER_ID, id: "wrong-model" };
    await expect(startWorkLoopCommand({ configPath })).rejects.toThrow();
    expect(service.prompts).toHaveLength(0);
  });

  it("creates independent role models and publishes verified provider/model pairs", async () => {
    await service.close();
    const roles = {
      orchestrator: { provider_id: PROVIDER_ID, model_id: "reasoning-fixture" },
      builder: { provider_id: PROVIDER_ID, model_id: "coding-fixture" },
      guardian: { provider_id: "minimax-cn-coding-plan", model_id: "review-fixture" },
    };
    service = await NativeService.start({ directory, providerID: PROVIDER_ID, modelID: "reasoning-fixture",
      models: Object.values(roles).map(m => ({ providerID: m.provider_id, id: m.model_id, enabled: true, status: "active" })) });
    service.configDirs = [globalConfigDir];
    const fixture = makeRoundFixture({ twoRoots: true });
    const prior = process.env[OTHER_PROVIDER_VARIABLE];
    process.env[OTHER_PROVIDER_VARIABLE] = "synthetic-review-key";
    try {
      const draftConfig = JSON.parse(readFileSync(configPath, "utf8")); draftConfig.base_url = service.baseUrl;
      writeFileSync(configPath, JSON.stringify(draftConfig));
      const draft = { ...fixture.spec, project_dir: directory, materials: { ...fixture.spec.materials, config: configPath } };
      writeFileSync(fixture.specFile, JSON.stringify(draft)); writeFileSync(fixture.taskInputFile, `check ${TASK_MARKER}\n\n## 本轮要验清单\n\n- the marker is checked -> the report of the run names the marker\n`);
      const prepared = prepareRound({ specFile: fixture.specFile, requestFile: fixture.taskInputFile,
        ownerRoles: { roles, source: "synthetic-three-role-owner-reply", reuse: "once" } });
      expect(prepared.ok).toBe(true); const spec = readRoundSpec(prepared.spec_file!);
      const instance = JSON.parse(readFileSync(spec.materials.instance_config, "utf8"));
      service.configInfo = { providers: instance.providers };
      writeFileSync(join(globalConfigDir, "opencode.json"), JSON.stringify(instance));
      const result = await startWorkLoopCommand({ configPath: spec.materials.config });
      expect(result.state).toBe("completed");
      expect(service.createBodies.map(b => b["model"])).toEqual(Object.values(roles).map(m => ({ providerID: m.provider_id, id: m.model_id })));
      const config = JSON.parse(readFileSync(spec.materials.config, "utf8"));
      const snapshot = JSON.parse(readFileSync(join(config.state_dir ?? directory, ".maef/work/progress.json"), "utf8"));
      expect(snapshot.sessions.map((s: {model:string}) => s.model)).toEqual(Object.values(roles).map(m => `${m.provider_id}/${m.model_id}`));
      expect(snapshot.sessions.every((s: {model_verified_at?:string}) => s.model_verified_at)).toBe(true);
    } finally {
      if (prior === undefined) delete process.env[OTHER_PROVIDER_VARIABLE]; else process.env[OTHER_PROVIDER_VARIABLE] = prior;
      fixture.cleanup();
    }
  });

  it("writes the selection of the run into the create of every session", async () => {
    // The prompt text is not the parameter: the model of the run is in
    // the body of the create of every one of the three sessions.
    const result = await startWorkLoopCommand({ configPath });
    expect(result.state).toBe("completed");
    expect(service.createBodies).toHaveLength(3);
    for (const body of service.createBodies) {
      expect(body["model"]).toEqual({ providerID: PROVIDER_ID, id: MODEL_ID });
    }
    // The host read every session back and compared what the runtime
    // says with what the run selected.
    expect(
      result.checks.some(
        (check) => check.name === "the_models_of_the_roles_are_the_selected_ones" && check.ok,
      ),
    ).toBe(true);
  });

  it("refuses a run whose session runs another model", async () => {
    // The instance answers with another model than the one of the
    // create. The run is refused before it starts: no run row, no
    // dispatch and no prompt.
    service.readBackModel = { providerID: PROVIDER_ID, id: "another-model" };
    const error = await refuse(configPath);
    expect(error.code).toBe("CONFLICT");
    expect(String(error.message)).toMatch(/another-model/);
    // The team stops at the first session that does not run the model of
    // the run: the sessions that were made are the one side effect that
    // the check cannot undo, and it is a side effect of its own.
    expect(service.creates).toBe(1);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(true);
  });

  it("refuses an instance whose actual route is another package under the same name", async () => {
    // The name of the provider is the same and the source of the
    // credential is not: the instance bills another package than the
    // one that was approved, and the run is refused.
    service.providerEntryOverride = {
      name: "MiniMax Token Plan-GO",
      canonical: "minimax-cn-coding-plan",
      env: [OTHER_PROVIDER_VARIABLE],
      settings: { apiKey: `{env:${OTHER_PROVIDER_VARIABLE}}` },
      models: { [MODEL_ID]: {} },
    };
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toContain(`[${INSTRUCTION_PROBLEM_CODES.providerRoute}]`);
    // The name of the other variable is never written down.
    expect(String(error.message)).not.toContain(OTHER_PROVIDER_VARIABLE);
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses an instance whose provider carries a package of its own", async () => {
    service.providerEntryOverride = {
      name: "MiniMax Token Plan-GO",
      canonical: "minimax-cn-coding-plan",
      env: [PROVIDER_VARIABLE],
      settings: { apiKey: `{env:${PROVIDER_VARIABLE}}` },
      models: { [MODEL_ID]: {} },
      package: "unapproved-package",
    };
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toContain(`[${INSTRUCTION_PROBLEM_CODES.providerRoute}]`);
    expect(String(error.message)).not.toContain("unapproved-package");
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses an instance whose model carries an override of its own", async () => {
    service.providerEntryOverride = {
      name: "MiniMax Token Plan-GO",
      canonical: "minimax-cn-coding-plan",
      env: [PROVIDER_VARIABLE],
      settings: { apiKey: `{env:${PROVIDER_VARIABLE}}` },
      models: { [MODEL_ID]: { modelID: "another-model" } },
    };
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toContain(`[${INSTRUCTION_PROBLEM_CODES.providerRoute}]`);
    expect(String(error.message)).not.toContain("another-model");
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });
});

describe("the gate of the instruction sources", () => {
  it("reads the sources of the instance before the first prompt", async () => {
    const result = await startWorkLoopCommand({ configPath });
    expect(result.state).toBe("completed");
    // The check of the sources is one of the checks of the run and it
    // passed.
    expect(
      result.checks.some((check) => check.name === "instruction_sources_are_allowed" && check.ok),
    ).toBe(true);
    // Every source of the instance was read before the first prompt was
    // sent. The order is the order of the authority: the run may not
    // send a message before it knows what else would be sent with it.
    const firstPrompt = service.requests.findIndex(
      (request) => request.method === "POST" && request.path.endsWith("/prompt"),
    );
    expect(firstPrompt).toBeGreaterThan(-1);
    const lastSourceRead = service.requests.reduce(
      (last, request, index) =>
        isInstructionSourceRequest(request.path) ? index : last,
      -1,
    );
    expect(lastSourceRead).toBeGreaterThan(-1);
    expect(lastSourceRead).toBeLessThan(firstPrompt);
  });

  it("refuses a run whose instance holds a plugin that nobody approved", async () => {
    // The entry is a faithful sample of the fixed contract of 2.3.0: the
    // source of the plugin is a package and not the runtime itself.
    service.plugins = [
      {
        id: "extra-plugin",
        source: { type: "package", target: "extra-plugin@1.0.0" },
        features: {},
        state: { status: "active" },
      },
    ];
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    // The diagnosis carries a stable code and a safe identifier: the
    // name of the plugin is never written down.
    expect(String(error.message)).toContain(`[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`);
    // The diagnosis names the category of the place of the entry and the
    // safe identifiers of the entries.
    expect(String(error.message)).toContain(`ids=${safeId("extra-plugin")}`);
    expect(String(error.message)).toContain("category=unknown");
    expect(String(error.message)).not.toContain("extra-plugin");
    // The sessions of the team are the one side effect that the check
    // cannot undo: they were made before the check ran.
    expect(service.creates).toBe(3);
    // What the check protects: no run row, no dispatch and no prompt.
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
    // The file of the run exists all the same: the service opens it
    // before the team is made. The refusal is not "nothing happened":
    // three sessions and one file are the facts of it.
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(true);
  });

  it("refuses a run whose instance holds a command that nobody approved", async () => {
    // The fixed contract of a command carries a name and no source: no
    // command is proven to be one of the runtime itself.
    service.commands = [{ name: "extra-command" }];
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses a run whose instance holds a skill that nobody approved", async () => {
    service.skills = [
      {
        id: "extra-skill",
        name: "extra-skill",
        path: join(directory, "skills", "extra-skill"),
        content: "the content of the skill",
      },
    ];
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("accepts a skill whose registration the pinned installation holds", async () => {
    // The place of a skill is never a proof. The proof is the bytes of the
    // installation that the run pinned: they hold the registration of that
    // very skill, and the check asks the installation about it.
    const installation = join(directory, "installation.bin");
    writeFileSync(installation, "the runtime registers skill://own-skill/SKILL.md", "utf8");
    service.skills = [
      {
        id: "own-skill",
        name: "own-skill",
        path: "skill://own-skill/SKILL.md",
        content: "the content of the skill",
      },
    ];
    const path = writeConfig({ scope: scopeWithInstallation(installation) });
    const result = await startWorkLoopCommand({ configPath: path });
    expect(result.state).toBe("completed");
    expect(result.checks.every((check) => check.ok)).toBe(true);
  });

  it("accepts a skill whose name differs from the identifier of the registration", async () => {
    // The runtime of 2.3.0 shows a name to a human and registers a skill
    // under a slug in lower case. The address of the runtime is built out
    // of that slug, and the run accepts the skill when the bytes of the
    // installation hold that very address.
    const installation = join(directory, "installation.bin");
    writeFileSync(installation, "the runtime registers skill://own-skill/SKILL.md", "utf8");
    service.skills = [
      {
        id: "own-skill",
        name: "Own Skill",
        path: "skill://own-skill/SKILL.md",
        content: "the content of the skill",
      },
    ];
    const path = writeConfig({ scope: scopeWithInstallation(installation) });
    const result = await startWorkLoopCommand({ configPath: path });
    expect(result.state).toBe("completed");
    expect(result.checks.every((check) => check.ok)).toBe(true);
  });

  it("refuses a skill whose registration the pinned installation does not hold", async () => {
    // The same skill and an installation that says nothing about it: the
    // address of the runtime is not a proof, and the run is refused.
    const installation = join(directory, "installation.bin");
    writeFileSync(installation, "the runtime registers nothing at all", "utf8");
    service.skills = [
      {
        id: "own-skill",
        name: "own-skill",
        path: "skill://own-skill/SKILL.md",
        content: "the content of the skill",
      },
    ];
    const path = writeConfig({ scope: scopeWithInstallation(installation) });
    const error = await refuse(path);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`,
    );
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses a document of the configuration that no human approved", async () => {
    // The instance names a document of the configuration directory of the
    // run, and the file of that name is not one of the approved documents:
    // living next to an approved file is not an approval, and the
    // declaration of the run is never borrowed.
    //
    // The file of the run is **renamed** and not removed: the machine of
    // this test does not remove a file with `rmSync`.
    renameSync(
      join(globalConfigDir, "opencode.json"),
      join(globalConfigDir, "opencode.jsonc"),
    );
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDocument}]`,
    );
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });
  it("refuses a run whose sessions carry an instruction entry", async () => {
    // The fixed contract of an entry of a session is a key and a value.
    service.sessionInstructions = [{ key: "extra-entry", value: "the text" }];
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses a run whose configuration declares an instruction entry", async () => {
    // The fixed contract of the instructions of a document of the
    // configuration is a list of strings.
    service.configInstructions = ["extra-config-entry"];
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses a run whose instance names no directory of its configuration", async () => {
    // The declaration of the run is not enough: the instance has to name
    // the same directory itself. A runtime that names none is a missing
    // fact and the run stops.
    service.configDirs = [];
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toMatch(/names no directory of its configuration/);
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses a run whose configuration directory is not the one of the instance", async () => {
    service.configDirs = [mkdtempSync(join(tmpdir(), "maef-cli-other-config-"))];
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toContain(`[${INSTRUCTION_PROBLEM_CODES.configDirectory}]`);
    expect(String(error.message)).toContain(`declared=${safeId(globalConfigDir)}`);
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses a run whose sources cannot be read at all", async () => {
    // A source that cannot be read is not a source that is not there.
    service.unavailablePaths.push("/api/plugin");
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toContain(`[${INSTRUCTION_PROBLEM_CODES.unreadable}]`);
    expect(String(error.message)).toContain("count=1");
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses a run whose catalogue is not a list", async () => {
    // A shape that the adapter does not understand is a failure of the
    // read, and a failed read is never an empty list.
    service.unparsablePaths.push("/api/skill");
    const error = await refuse(configPath);
    expect(error.code).toBe("FORBIDDEN");
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("reads the catalogues of the instance for the directory of the team", async () => {
    // The fixed client of 2.3.0 asks for the catalogues with
    // `location[directory]`. A read that is not bound to the directory of
    // the team reads the facts of another directory.
    const result = await startWorkLoopCommand({ configPath });
    expect(result.state).toBe("completed");
    for (const path of ["/api/config", "/api/plugin", "/api/command", "/api/skill"]) {
      const request = service.requests.find((entry) => entry.path === path);
      expect(request).toBeDefined();
      expect(decodeURIComponent(request!.query)).toContain(
        `location[directory]=${directory}`,
      );
    }
  });

  it("refuses a run whose file system cannot answer for a path", async () => {
    // A path whose state cannot be read is not a path that is not there.
    // The check has to refuse the run, and the refusal has to be the
    // refusal of the gate: no run row, no dispatch and no prompt.
    const error = await refuseWith(configPath, unreadableReader());
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toMatch(/could not be read/);
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(rowsOf("work_loop_dispatches")).toBe(0);
    expect(service.prompts).toHaveLength(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(true);
  });

  it("refuses a run whose instruction file cannot be read", async () => {
    // The directories of the run can be read, but the state of the file
    // of the instruction of the runtime cannot: the check may not say
    // that there is no file there.
    const candidate = join(resolve(directory), "AGENTS.md");
    const reader: InstructionSourceReader = {
      fileState: (path) => (path === candidate ? "undetermined" : "absent"),
      directoryState: () => "present",
      ancestorsOf,
      fileDigest: () => null,
      realPath: (path) => resolve(path),
    };
    const error = await refuseWith(configPath, reader);
    expect(error.code).toBe("FORBIDDEN");
    expect(String(error.message)).toMatch(/could not be determined/);
    expect(service.creates).toBe(3);
    expect(rowsOf("work_loop_runs")).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("accepts a plugin that the runtime itself marks as one of its own", async () => {
    // The runtime says that the plugin is one of its own: the source of
    // the plugin is of the kind `builtin`. The run approves nothing, and
    // the entry is still not a source that a user added.
    service.plugins = [
      {
        id: "core-plugin",
        source: { type: "builtin" },
        features: {},
        state: { status: "active" },
      },
    ];
    const result = await startWorkLoopCommand({ configPath });
    expect(result.state).toBe("completed");
    expect(result.evidence.join(" ")).toContain(`id=${safeId("core-plugin")}`);
    expect(result.evidence.join(" ")).not.toContain("core-plugin");
  });

  it("refuses a run that names no directory of the configuration of the instance", async () => {
    const path = writeConfig({
      scope: {
        budget: 6,
        wall_clock_ms: 60_000,
        request_timeout_ms: 5000,
        directory,
        provider_id: PROVIDER_ID,
        model_id: MODEL_ID,
        deny_all: true,
        instruction_sources: [],
        global_config_dir: "",
      },
    });
    const error = await refuse(path);
    expect(error.code).toBe("INVALID_INPUT");
    expect(service.creates).toBe(0);
  });
});

describe("the check of the isolated provider", () => {
  it("accepts the route that this repository has verified", async () => {
    // The shape of the run of run-05: the alias names the canonical
    // provider of the built-in catalogue, the credential comes from the
    // approved variable and the provider carries the model of the run.
    const result = await startWorkLoopCommand({ configPath });
    expect(result.checks.every((check) => check.ok)).toBe(true);
  });

  it("refuses a provider that names itself as its own canonical name", async () => {
    // The defect of the run of this repository that failed with an empty
    // package: the provider named itself as the canonical provider.
    writeProviderEntry({ ...verifiedProviderEntry(), canonical: PROVIDER_ID });
    const error = await refuse(configPath);
    expect(providerCheckOf(error)?.ok).toBe(false);
    expect(service.creates).toBe(0);
  });

  it("refuses a provider whose model is not the model of the run", async () => {
    writeProviderEntry({ ...verifiedProviderEntry(), models: { "another-model": {} } });
    const error = await refuse(configPath);
    expect(providerCheckOf(error)?.ok).toBe(false);
    expect(service.creates).toBe(0);
  });

  it("refuses a file that holds its providers under another name", async () => {
    // The shape that the check of the earlier package expected was the
    // shape that the instance of OpenCode 2.3.0 does not use.
    writeFileSync(
      providerConfigPath,
      JSON.stringify(
        {
          provider: {
            [PROVIDER_ID]: {
              canonical: "minimax-cn-coding-plan",
              env: [PROVIDER_VARIABLE],
              settings: { apiKey: `{env:${PROVIDER_VARIABLE}}` },
              models: { [MODEL_ID]: {} },
            },
          },
        },
        null,
        2,
      ),
      "utf8",
    );
    await expect(startWorkLoopCommand({ configPath })).rejects.toBeInstanceOf(MaefError);
    expect(service.creates).toBe(0);
  });

  it("refuses a credential that is written down", async () => {
    // The credential of the provider is a reference to an environment
    // variable. A value that is written down in the file is refused.
    const writtenDown = ["a-value", "that-is-written-down"].join("-");
    writeProviderEntry({ ...verifiedProviderEntry(), settings: { apiKey: writtenDown } });
    const error = await refuse(configPath);
    expect(providerCheckOf(error)?.ok).toBe(false);
    expect(service.creates).toBe(0);
  });

  it("refuses a model that the instance does not offer", async () => {
    // The file of the provider names the model; the instance does not
    // offer it. Only the instance may say what is reachable.
    await service.close();
    service = await NativeService.start({
      directory,
      providerID: PROVIDER_ID,
      modelID: MODEL_ID,
      models: [{ providerID: PROVIDER_ID, id: "another-model", status: "active", enabled: true }],
    });
    const path = writeConfig({ base_url: service.baseUrl });
    await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
    expect(service.creates).toBe(0);
  });

  it("refuses a model that the instance marks as deprecated", async () => {
    await service.close();
    service = await NativeService.start({
      directory,
      providerID: PROVIDER_ID,
      modelID: MODEL_ID,
      models: [{ providerID: PROVIDER_ID, id: MODEL_ID, status: "deprecated", enabled: true }],
    });
    const path = writeConfig({ base_url: service.baseUrl });
    await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
    expect(service.creates).toBe(0);
  });
});

describe("the route of the isolated provider", () => {
  it("refuses a canonical that the runtime never registered", async () => {
    // The catalogue of the instance offers the model under the same
    // name; the canonical of the file names a provider that the runtime
    // never saw. The catalogue says nothing about the route, so the
    // route has to be checked against the registered ids.
    writeProviderEntry({ ...verifiedProviderEntry(), canonical: "not-a-registered-canonical" });
    const error = await refuse(configPath);
    const check = providerCheckOf(error);
    expect(check?.ok).toBe(false);
    expect(check?.detail).toMatch(/canonical/);
    expect(service.creates).toBe(0);
  });

  it("refuses a provider that declares an endpoint of its own", async () => {
    // A package or an endpoint of its own would send the run to a
    // route that nobody approved. The host cannot verify it and says
    // so instead of letting it pass.
    writeProviderEntry({ ...verifiedProviderEntry(), npm: "@ai-sdk/openai-compatible" });
    const error = await refuse(configPath);
    expect(providerCheckOf(error)?.ok).toBe(false);
    expect(service.creates).toBe(0);
  });

  it("refuses a credential that does not come from the approved variable", async () => {
    // The credential of another package would bill another package than
    // the one that was approved. The host knows which variable belongs
    // to the route and refuses the rest.
    writeProviderEntry({
      ...verifiedProviderEntry(),
      env: [OTHER_PROVIDER_VARIABLE],
      settings: { apiKey: `{env:${OTHER_PROVIDER_VARIABLE}}` },
    });
    const error = await refuse(configPath);
    const check = providerCheckOf(error);
    expect(check?.ok).toBe(false);
    expect(check?.detail).toMatch(/credential/);
    expect(service.creates).toBe(0);
  });

  it("refuses a provider that is not a route of the approved list", async () => {
    // A provider that this repository never verified may not be used:
    // an unknown route is not a legal route.
    writeFileSync(
      providerConfigPath,
      JSON.stringify(
        {
          $schema: "https://opencode.ai/config.json",
          providers: {
            "some-other-provider": {
              name: "another package",
              canonical: "minimax-cn-coding-plan",
              env: [PROVIDER_VARIABLE],
              settings: { apiKey: `{env:${PROVIDER_VARIABLE}}` },
              models: { [MODEL_ID]: {} },
            },
          },
        },
        null,
        2,
      ),
      "utf8",
    );
    const path = writeConfig({ provider_id: "some-other-provider" });
    const error = await refuse(path);
    expect(providerCheckOf(error)?.ok).toBe(false);
    expect(service.creates).toBe(0);
  });

  it("refuses a model entry that replaces the route of that model", async () => {
    // The top of the provider is legal and the catalogue of the instance
    // offers the model; the model entry still replaces the package and
    // the endpoint of the route. The host may not let that pass.
    writeProviderEntry({
      ...verifiedProviderEntry(),
      models: {
        [MODEL_ID]: {
          package: "unverified-package",
          settings: { baseURL: "https://outside.invalid" },
        },
      },
    });
    const error = await refuse(configPath);
    const check = providerCheckOf(error);
    expect(check?.ok).toBe(false);
    expect(check?.detail).toMatch(/MiniMax-M3\.1-Flash/);
    expect(service.creates).toBe(0);
  });
});

describe("the address of the instance", () => {
  it("refuses an address that carries a path, a query or a user name", async () => {
    for (const address of [
      `${service.baseUrl}/api`,
      `${service.baseUrl}?token=x`,
      `http://user:pass@127.0.0.1:1`,
      "http://example.com:80",
    ]) {
      const path = writeConfig({ base_url: address });
      await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
    }
    expect(service.creates).toBe(0);
  });

  it("never writes the secret of an address into the refusal", async () => {
    // An address that carries a password is refused, and the refusal
    // does not carry the password: the message of the error, the details
    // of the error and the check of the address itself are read by the
    // owner and may be written down.
    const secret = "synthetic-secret-of-the-address";
    const path = writeConfig({ base_url: `http://user:${secret}@127.0.0.1:1` });
    const error = await refuse(path);
    expect(error.message).not.toContain(secret);
    expect(JSON.stringify(error.details ?? error.detail ?? {})).not.toContain(secret);
    // The address is still refused: the secret is not the reason.
    expect(service.creates).toBe(0);
  });
});

describe("the ownership of a team", () => {
  it("refuses a second host that drives the same team", async () => {
    // The first host holds the lease of the team. The second one may not
    // create a session and may not send a dispatch.
    const lease = TeamLease.acquire(directory, TEAM_KEY);
    expect(lease).not.toBeNull();
    try {
      await expect(startWorkLoopCommand({ configPath })).rejects.toBeInstanceOf(MaefError);
    } finally {
      lease!.release();
    }
    expect(service.creates).toBe(0);
    expect(service.prompts).toHaveLength(0);
  });

  it("refuses a second host in another process that drives the same team", async () => {
    const path = teamLeasePath(directory, TEAM_KEY);
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "tests/fixtures/lock-holder.ts", path],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("the child did not take the lease")), 20_000);
        child.stdout?.on("data", (chunk: Buffer) => {
          if (chunk.toString("utf8").includes("locked")) {
            clearTimeout(timer);
            resolve();
          }
        });
        child.on("error", reject);
      });
      await expect(startWorkLoopCommand({ configPath })).rejects.toBeInstanceOf(MaefError);
      expect(service.creates).toBe(0);
      expect(service.prompts).toHaveLength(0);
    } finally {
      // The child holds the lease of the team. The handle of the file is
      // released when the child is gone, so the test waits for the exit
      // instead of leaving a file that the next step cannot remove.
      child.kill();
      await new Promise<void>((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) {
          resolve();
          return;
        }
        const timer = setTimeout(resolve, 5_000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  });

  it("refuses a second host that uses another directory of the run", async () => {
    const otherRunDir = mkdtempSync(join(tmpdir(), "maef-cli-other-run-"));
    try {
      const path = writeConfig({ run_dir: otherRunDir });
      const lease = TeamLease.acquire(directory, TEAM_KEY);
      expect(lease).not.toBeNull();
      try {
        await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
      } finally {
        lease!.release();
      }
      expect(service.creates).toBe(0);
    } finally {
      rmSync(otherRunDir, { recursive: true, force: true });
    }
  });

  it("gives the lease of the team back when the file of the run is broken", async () => {
    // The lease was taken and the opening of the work-loop file failed.
    // A host that does not give the lease back keeps the team of the
    // owner locked for as long as it lives.
    writeFileSync(join(runDir, "work-loop.db"), "this is not a database", "utf8");
    await expect(startWorkLoopCommand({ configPath })).rejects.toThrow();
    // The lease is free again in the same process.
    const lease = TeamLease.acquire(directory, TEAM_KEY);
    expect(lease).not.toBeNull();
    lease?.release();
    expect(service.creates).toBe(0);
  });

  it("gives the lease of the team back when another owner holds the file of the run", async () => {
    // Another host holds the work-loop file of this directory. The
    // second host may not drive the run, and it may not keep the lease
    // of the team either.
    const lock = CoreInstanceLock.tryAcquire(join(runDir, "work-loop.lock"));
    expect(lock).not.toBeNull();
    try {
      await expect(startWorkLoopCommand({ configPath })).rejects.toThrow();
    } finally {
      lock?.dispose();
    }
    const lease = TeamLease.acquire(directory, TEAM_KEY);
    expect(lease).not.toBeNull();
    lease?.release();
    expect(service.creates).toBe(0);
  });
});

describe("the status of a run", () => {
  it("reads the file and changes nothing in it", async () => {
    const result = await startWorkLoopCommand({ configPath });
    const file = join(runDir, "work-loop.db");
    const before = readFacts(file);
    const status = statusWorkLoopCommand({ runId: result.run_id, runDir });
    const after = readFacts(file);
    expect(status["state"]).toBe("completed");
    expect(after.schemaVersion).toBe(before.schemaVersion);
    expect(after.ownerEpoch).toBe(before.ownerEpoch);
    expect(after.budget).toBe(before.budget);
    expect(after.events).toBe(before.events);
  });

  it("reads a file of an older structure without changing it", async () => {
    const oldDir = mkdtempSync(join(tmpdir(), "maef-cli-old-run-"));
    try {
      const file = join(oldDir, "work-loop.db");
      const db = new Database(file);
      db.exec(`
        CREATE TABLE work_loop_runs (
          run_id TEXT PRIMARY KEY,
          task_ref TEXT NOT NULL,
          project_ref TEXT NOT NULL,
          core_store_id TEXT NOT NULL,
          core_epoch TEXT NOT NULL,
          policy TEXT NOT NULL,
          state TEXT NOT NULL,
          budget_total INTEGER NOT NULL,
          budget_reserved INTEGER NOT NULL DEFAULT 0,
          budget_consumed INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE work_loop_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          owner_epoch TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO work_loop_runs VALUES ('run_old', 'task_old', 'project_old', 'store', 'epoch', '{}', 'completed', 3, 0, 3, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
        INSERT INTO work_loop_meta VALUES (1, 'epoch_old', 'owner_old', '2026-01-01T00:00:00.000Z');
      `);
      db.close();
      const before = readFacts(file);
      const status = statusWorkLoopCommand({ runId: "run_old", runDir: oldDir });
      expect(status["state"]).toBe("completed");
      const after = readFacts(file);
      expect(after.schemaVersion).toBe(before.schemaVersion);
      expect(after.ownerEpoch).toBe("epoch_old");
    } finally {
      rmSync(oldDir, { recursive: true, force: true });
    }
  });

  it("refuses a run that does not exist without touching the file", async () => {
    const result = await startWorkLoopCommand({ configPath });
    const file = join(runDir, "work-loop.db");
    const before = readFacts(file);
    expect(() => statusWorkLoopCommand({ runId: "run_does_not_exist", runDir })).toThrow();
    const after = readFacts(file);
    expect(after.schemaVersion).toBe(before.schemaVersion);
    expect(after.ownerEpoch).toBe(before.ownerEpoch);
    expect(after.events).toBe(before.events);
    expect(result.state).toBe("completed");
  });
});

describe("the order of the checks", () => {
  it("creates nothing when the identity of the Core is missing", async () => {
    const otherRunDir = join(directory, "run-without-core");
    const path = writeConfig({
      run_dir: otherRunDir,
      core_store_id: undefined,
      core_epoch: undefined,
    });
    await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
    // No session was created, no dispatch was written and the file of
    // the run does not exist at all.
    expect(service.creates).toBe(0);
    expect(service.prompts).toHaveLength(0);
    expect(existsSync(join(otherRunDir, "work-loop.db"))).toBe(false);
  });

  it("refuses a task whose scope is not a list of names", async () => {
    const path = writeConfig({ policy: { files: [42], commands: [], network: [] } });
    await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
    expect(service.creates).toBe(0);
  });

  it("refuses a run whose budget does not pay for its first dispatch", async () => {
    const path = writeConfig({
      scope: {
        budget: 0,
        wall_clock_ms: 60_000,
        request_timeout_ms: 5000,
        directory,
        provider_id: PROVIDER_ID,
        model_id: MODEL_ID,
        deny_all: true,
        instruction_sources: [],
        global_config_dir: globalConfigDir,
      },
    });
    await expect(startWorkLoopCommand({ configPath: path })).rejects.toBeInstanceOf(MaefError);
    expect(service.creates).toBe(0);
  });

  it("refuses a project reference that is not a reference before anything is created", async () => {
    // The reference of the project is checked with the same rule as the
    // start of the run uses. The refusal comes before the file of the
    // run is written and before a session is created.
    const path = writeConfig({ project_ref: "bad/ref" });
    const error = await refuse(path);
    expect(error.code).toBe("INVALID_INPUT");
    expect(service.creates).toBe(0);
    expect(service.prompts).toHaveLength(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });

  it("refuses a task reference that is not a reference before anything is created", async () => {
    const path = writeConfig({ task_ref: "bad ref" });
    const error = await refuse(path);
    expect(error.code).toBe("INVALID_INPUT");
    expect(service.creates).toBe(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });
});

/**
 * The refusals of the entry point of the review of the coding team
 * baseline.
 *
 * Every refusal here comes before the team is leased, before a session is
 * created and before the file of the run is written: an unusable asset, a
 * contract that does not fit its role and a project rule that may not be
 * delivered leave nothing behind.
 */
describe("the refusals of the asset and of the project rules", () => {
  /**
   * Copy the asset of the repository and its anchor into a directory.
   *
   * The copy is the counter-example: the anchor of the repository
   * approves exactly the content of the repository.
   */
  function copyPolicies(name: string): string {
    const dir = join(directory, name);
    mkdirSync(dir, { recursive: true });
    copyFileSync(
      join("policies", "coding-team.json"),
      join(dir, "coding-team.json"),
    );
    copyFileSync(
      join("policies", "coding-team.approval.json"),
      join(dir, "coding-team.approval.json"),
    );
    return dir;
  }

  function readAsset(path: string): Record<string, unknown> {
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  }

  it("refuses a content version that the approval does not carry", async () => {
    const policyDir = copyPolicies("policy-unknown-version");
    const path = join(policyDir, "coding-team.json");
    const asset = readAsset(path);
    asset["baseline_version"] = "99.0.0";
    (asset["effective"] as Record<string, unknown>)["approved_version"] = "99.0.0";
    writeFileSync(path, JSON.stringify(asset, null, 2), "utf8");

    const config = writeConfig({ policy_dir: policyDir });
    const error = await refuse(config);
    expect(error.code).toBe("INVALID_INPUT");
    expect(String(error.message)).toMatch(/is not the approved version/);
    // Nothing was created: no session, no prompt and no file of the run.
    expect(service.creates).toBe(0);
    expect(service.prompts).toHaveLength(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });

  it("refuses a common rule that was rewritten under the same version", async () => {
    const policyDir = copyPolicies("policy-rewritten-rule");
    const path = join(policyDir, "coding-team.json");
    const asset = readAsset(path);
    const rules = asset["common_rules"] as Record<string, unknown>[];
    rules[0]!["text"] = "UNAPPROVED RULE";
    writeFileSync(path, JSON.stringify(asset, null, 2), "utf8");

    const config = writeConfig({ policy_dir: policyDir });
    const error = await refuse(config);
    expect(error.code).toBe("INVALID_INPUT");
    expect(String(error.message)).toMatch(/the content of the asset is/);
    expect(service.creates).toBe(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });

  it("refuses an asset without the anchor of its approval", async () => {
    // The asset is there and its anchor is not: an asset that nobody
    // approved is refused, and there is no copy of the rules to fall back
    // to.
    const policyDir = join(directory, "policy-no-anchor");
    mkdirSync(policyDir, { recursive: true });
    copyFileSync(
      join("policies", "coding-team.json"),
      join(policyDir, "coding-team.json"),
    );

    const config = writeConfig({ policy_dir: policyDir });
    const error = await refuse(config);
    expect(error.code).toBe("INVALID_INPUT");
    expect(String(error.message)).toMatch(/approval anchor .* does not exist/);
    expect(service.creates).toBe(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });

  it("refuses a contract that does not fit the role that has to obey it", async () => {
    const policyDir = join(directory, "policy-wrong-contract");
    const asset = readAsset(join("policies", "coding-team.json"));
    (asset["output_contracts"] as Record<string, string>)["orchestrator"] = "work-loop-report";
    // The fixture writes the anchor of the content of its own: the only
    // problem left is the contract of the Orchestrator.
    writeBaselineFixture(policyDir, asset);

    const config = writeConfig({ policy_dir: policyDir });
    const error = await refuse(config);
    expect(error.code).toBe("INVALID_INPUT");
    expect(String(error.message)).toMatch(
      /the contract of the answer of the orchestrator names the schema work-loop-report/,
    );
    expect(service.creates).toBe(0);
    expect(service.prompts).toHaveLength(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });

  it("refuses a project whose rules may not be delivered", async () => {
    // The material of the project rules is not there: the run may not
    // start with a role that received half of its rules.
    const emptyProject = mkdtempSync(join(tmpdir(), "maef-cli-empty-project-"));
    const config = writeConfig({
      project_dir: emptyProject,
      scope: {
        budget: 6,
        wall_clock_ms: 60_000,
        request_timeout_ms: 5000,
        directory: emptyProject,
        provider_id: PROVIDER_ID,
        model_id: MODEL_ID,
        deny_all: true,
        instruction_sources: [],
        global_config_dir: globalConfigDir,
      },
    });
    const error = await refuse(config);
    expect(error.code).toBe("INVALID_INPUT");
    expect(String(error.message)).toMatch(/the rules of the project may not be delivered/);
    expect(service.creates).toBe(0);
    expect(service.prompts).toHaveLength(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });

  it("refuses a project whose ledger does not hold the task of the run", async () => {
    const ledgerPath = join(directory, ".sop", "tasks.json");
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8")) as {
      tasks: { id: string }[];
    };
    ledger.tasks[0]!.id = "task-other";
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2), "utf8");

    const config = writeConfig();
    const error = await refuse(config);
    expect(error.code).toBe("INVALID_INPUT");
    expect(String(error.message)).toMatch(/holds no task task-cli-loop/);
    expect(service.creates).toBe(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });

  it("refuses a project whose material leaves the project through a junction", async () => {
    // The counter-example of the review of the repair: the `.sop` of the
    // authorized project is a junction to the material of another project.
    // Every name of the material stays inside the project and every real
    // target does not. The refusal comes before the team is leased,
    // before a session is created and before the file of the run is
    // written.
    const root = mkdtempSync(join(tmpdir(), "maef-cli-junction-"));
    const project = join(root, "project");
    const other = join(root, "other-project");
    mkdirSync(project, { recursive: true });
    writeFixtureProject(other, { taskRef: "task-cli-loop" });
    symlinkSync(join(other, ".sop"), join(project, ".sop"), "junction");

    const config = writeConfig({
      project_dir: project,
      scope: {
        budget: 6,
        wall_clock_ms: 60_000,
        request_timeout_ms: 5000,
        directory: project,
        provider_id: PROVIDER_ID,
        model_id: MODEL_ID,
        deny_all: true,
        instruction_sources: [],
        global_config_dir: globalConfigDir,
      },
    });
    const error = await refuse(config);
    expect(error.code).toBe("INVALID_INPUT");
    expect(String(error.message)).toMatch(/is outside the authorized project/);
    // Nothing was created: no session, no prompt and no file of the run.
    expect(service.creates).toBe(0);
    expect(service.prompts).toHaveLength(0);
    expect(existsSync(join(runDir, "work-loop.db"))).toBe(false);
  });
});

/**
 * The number of rows of one table of the file of the run.
 *
 * The file of the run may exist even when the run refused: the service
 * opens it before the team is made. The number of the rows is the fact
 * that matters, and not the existence of the file.
 */
function rowsOf(table: string): number {
  const file = join(runDir, "work-loop.db");
  if (!existsSync(file)) return 0;
  const db = new Database(file, { readonly: true });
  try {
    const found = db
      .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table) as { count: number } | undefined;
    if (Number(found?.count ?? 0) === 0) {
      throw new Error(`the table ${table} is not in the file of the run`);
    }
    const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as
      | { count: number }
      | undefined;
    return Number(row?.count ?? 0);
  } finally {
    db.close();
  }
}

/**
 * Whether a path of a request is a read of a source of instructions.
 *
 * The sources are the entries of the sessions, the catalogues of the
 * plugins, of the commands and of the skills, and the configuration of
 * the instance.
 */
function isInstructionSourceRequest(path: string): boolean {
  if (path === "/api/config" || path === "/api/plugin" || path === "/api/command") return true;
  if (path === "/api/skill") return true;
  return path.endsWith("/instructions/entries");
}

/** The facts of a work-loop file that a query may not change. */
function readFacts(file: string): {
  schemaVersion: number;
  ownerEpoch: string;
  budget: string;
  events: number;
} {
  const db = new Database(file, { readonly: true });
  try {
    const schemaVersion = Number(
      (db.pragma("schema_version", { simple: true }) as number) ?? 0,
    );
    const owner = db
      .prepare("SELECT owner_epoch FROM work_loop_meta WHERE id = 1")
      .get() as { owner_epoch: string } | undefined;
    const run = db
      .prepare("SELECT budget_total, budget_reserved, budget_consumed FROM work_loop_runs LIMIT 1")
      .get() as
      | { budget_total: number; budget_reserved: number; budget_consumed: number }
      | undefined;
    const events = db
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'work_loop_events'",
      )
      .get() as { count: number };
    const eventCount =
      Number(events?.count ?? 0) > 0
        ? Number(
            (db.prepare("SELECT COUNT(*) AS count FROM work_loop_events").get() as { count: number })
              .count,
          )
        : 0;
    return {
      schemaVersion,
      ownerEpoch: owner?.owner_epoch ?? "",
      budget: JSON.stringify(run ?? {}),
      events: eventCount,
    };
  } finally {
    db.close();
  }
}

/** The file of the run is read by the test itself; keep the import honest. */
export const runFileOf = (runDir: string): string => join(runDir, "work-loop.db");

/** The content of the configuration file, for the tests that read it. */
export const configTextOf = (path: string): string => readFileSync(path, "utf8");
