import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readWorkLoopConfig } from "@maef/cli";
import {
  APPROVED_CREDENTIAL_ENV,
  APPROVAL_SCOPE,
  ATTEMPT_LEDGER_NAME,
  CORE_PORT,
  MODEL_ID,
  NATIVE_BINARY_SHA256,
  PROVIDER_ID,
  REQUIRED_ACCEPTED_RISKS,
  REQUIRED_DEPENDENCY_EXCEPTION,
} from "../../scripts/three-role-run-02/lib/contract.mjs";
import { auditRunEnv, buildRunEnv } from "../../scripts/three-role-run-02/lib/env.mjs";
import {
  catalogueHasTarget,
  modelCatalogueUrl,
  waitForModelReadiness,
} from "../../scripts/three-role-run-02/lib/readiness.mjs";
import { leaks, redact, redactDeep } from "../../scripts/three-role-run-02/lib/redact.mjs";
import {
  executeRun,
  fixedScopeFacts,
  packageDigest,
  planRun,
  readApproval,
  validatePackage,
} from "../../scripts/three-role-run-02/lib/run-02-runner.mjs";
import {
  prepareWorkspace,
  reserveAttempt,
  verifyRemovalTarget,
  verifyRootChain,
  verifyWritableTarget,
  writeEvidenceFile,
} from "../../scripts/three-role-run-02/lib/workspace.mjs";
import { runPathsWithMaterials } from "./materialize.js";

const REPO_ROOT = resolve(__dirname, "..", "..");
const RUN_PATHS = runPathsWithMaterials(REPO_ROOT);
const PACKAGE_CONFIG = JSON.parse(readFileSync(RUN_PATHS.configFile, "utf8"));
const PACKAGE_DIGEST = packageDigest(RUN_PATHS);
const SCOPE_FACTS = fixedScopeFacts(RUN_PATHS, PACKAGE_CONFIG);

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-run-02-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

/** A stand-in for a child process. */
class FakeChild extends EventEmitter {
  pid: number;
  stdout = new PassThrough();
  stderr = new PassThrough();

  constructor(pid: number) {
    super();
    this.pid = pid;
  }
}

/**
 * The stand-in of the processes of the run.
 *
 * The stand-in keeps the birth time of every process it starts, so that
 * the identity check of the runner can be exercised, and it records every
 * kill, so that a kill of a process that already exited is visible.
 */
function fakeSpawnPlan(options: {
  runDir: string;
  workLoopExit?: number;
  workLoopStdout?: string;
  spawnError?: string;
  workLoopNeverExits?: boolean;
}) {
  const calls: Array<{ command: string; args: string[]; env: Record<string, string> }> = [];
  const kills: number[] = [];
  const alive = new Set<number>();
  const birthTimes = new Map<number, string>();
  let nextPid = 4100;
  const spawnImpl = (command: string, args: string[], options2: { env: Record<string, string> }) => {
    calls.push({ command, args: [...args], env: options2?.env ?? {} });
    const child = new FakeChild(nextPid);
    nextPid += 1;
    alive.add(child.pid);
    birthTimes.set(child.pid, `2026-11-18T00:00:00.${String(child.pid).padStart(3, "0")}Z`);
    if (args.includes("core")) {
      // The Core writes its discovery record when it starts.
      mkdirSync(options.runDir, { recursive: true });
      writeFileSync(
        join(options.runDir, "core.json"),
        JSON.stringify({
          storeId: "store-test",
          executionEpoch: "epoch-test",
          host: "127.0.0.1",
          port: CORE_PORT,
          pid: child.pid,
          startedAt: new Date().toISOString(),
          tokenFile: join(options.runDir, "core.token"),
          schemaVersion: 1,
        }),
        "utf8",
      );
    }
    if (args.includes("work-loop")) {
      if (options.workLoopStdout !== undefined) child.stdout.write(options.workLoopStdout);
      if (options.workLoopNeverExits === true) {
        // The child stays alive: the timeout of the runner has to end it.
      } else if (options.spawnError !== undefined) {
        setTimeout(() => child.emit("error", new Error(options.spawnError as string)), 5);
      } else {
        setTimeout(() => {
          alive.delete(child.pid);
          child.emit("exit", options.workLoopExit ?? 0, null);
        }, 5);
      }
    }
    return child;
  };
  const aliveImpl = (pid: number) => {
    if (!alive.has(pid)) {
      const error = new Error("no such process");
      (error as unknown as { code: string }).code = "ESRCH";
      throw error;
    }
  };
  const killImpl = (pid: number) => {
    kills.push(pid);
    alive.delete(pid);
  };
  const birthTimeImpl = (pid: number) => birthTimes.get(pid) ?? null;
  return { calls, kills, alive, birthTimes, spawnImpl, aliveImpl, killImpl, birthTimeImpl };
}

/** An approval record that is complete. */
function approvalRecord(overrides: Record<string, unknown> = {}, now = Date.now()) {
  return {
    scope: APPROVAL_SCOPE,
    status: "approved",
    approved_by: "owner-of-the-run",
    approved_at: new Date(now - 60_000).toISOString(),
    expires_at: new Date(now + 3_600_000).toISOString(),
    answer_source: "the written answer of the owner in the review of this run",
    package_digest: PACKAGE_DIGEST,
    scope_facts: SCOPE_FACTS,
    accepted_risks: [...REQUIRED_ACCEPTED_RISKS],
    accepted_dependency_exception: REQUIRED_DEPENDENCY_EXCEPTION,
    ...overrides,
  };
}

function writeApproval(overrides: Record<string, unknown> = {}, now = Date.now()): string {
  const file = join(workspace, "approval.json");
  writeFileSync(file, JSON.stringify(approvalRecord(overrides, now), null, 2), "utf8");
  return file;
}

/**
 * The dependencies of a run with stand-ins.
 *
 * The installation of the runtime is stood in for as well: the runner
 * reads the bytes of the binary before the first write and before the
 * first process, and a machine that does not have that binary (a build
 * machine, a runner) cannot show it. The stand-in says that the
 * installation is there and that its bytes have the digest that the
 * contract fixes, which is what the runner verifies. The cases that
 * exercise a missing, an unreadable or a different installation replace
 * this stand-in themselves.
 */
function standInDeps(fake: ReturnType<typeof fakeSpawnPlan>, extra: Record<string, unknown> = {}) {
  return {
    spawnImpl: fake.spawnImpl as never,
    aliveImpl: fake.aliveImpl,
    killImpl: fake.killImpl,
    birthTimeImpl: fake.birthTimeImpl,
    statImpl: (() => ({ isFile: () => true })) as never,
    digestImpl: (() => NATIVE_BINARY_SHA256) as never,
    fetchImpl: (async () => ({
      status: 200,
      json: async () => ({ data: [{ providerID: PROVIDER_ID, id: MODEL_ID, status: "active", enabled: true }] }),
    })) as never,
    execFileImpl: (async () => ({ stdout: "" })) as never,
    portFree: async () => true,
    waitPortReleased: async () => ({ released: true }),
    now: () => Date.now(),
    workspaceRoot: workspace,
    projectDir: join(workspace, "project"),
    instanceDataDir: join(workspace, "instance-data"),
    ledgerDir: join(workspace, "attempt-ledger"),
    ...extra,
  };
}

/** The paths of a run that writes into the temporary directory of the test. */
function standInPaths() {
  return {
    ...RUN_PATHS,
    runDir: join(workspace, "run"),
    evidenceDir: join(workspace, "evidence"),
    coreDataDir: join(workspace, "core-data"),
  };
}

describe("the run package of run-02", () => {
  it("matches the contract of the run", () => {
    const verdict = validatePackage(RUN_PATHS);
    expect(verdict.problems).toEqual([]);
    expect(verdict.ok).toBe(true);
  });

  it("is read by the real configuration reader of the host", () => {
    const config = readWorkLoopConfig(RUN_PATHS.configFile);
    expect(config.provider_id).toBe(PROVIDER_ID);
    expect(config.model_id).toBe(MODEL_ID);
    expect(config.scope?.allowed_instruction_sources).toBe("empty");
    expect(config.scope?.instruction_sources).toEqual([]);
    expect(config.core_store_id).toBeUndefined();
    expect(config.core_epoch).toBeUndefined();
  });

  it("carries no identity of the Core that was written by hand", () => {
    const raw = JSON.parse(readFileSync(RUN_PATHS.configFile, "utf8"));
    expect(raw.core_store_id).toBeUndefined();
    expect(raw.core_epoch).toBeUndefined();
  });

  it("plans the run without starting anything", () => {
    const plan = planRun(RUN_PATHS);
    expect(plan.ok).toBe(true);
    const names = plan.steps.map((step: { name: string }) => step.name);
    expect(names).toContain("readiness_gate");
    expect(names).toContain("stop_and_verify");
    expect(names).toContain("write_evidence");
    expect(names).toContain("reserve_attempt");
    expect(plan.package_digest).toBe(PACKAGE_DIGEST);
    expect(plan.scope_facts.budget).toBe(9);
  });

  it("refuses a package whose budget was changed", () => {
    const config = { ...PACKAGE_CONFIG, scope: { ...PACKAGE_CONFIG.scope, budget: 99 } };
    const file = join(workspace, "work-loop.config.json");
    writeFileSync(file, JSON.stringify(config), "utf8");
    const verdict = validatePackage({ ...RUN_PATHS, configFile: file });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toMatch(/budget/);
  });

  it("refuses a package whose permissions were widened", () => {
    const config = { ...PACKAGE_CONFIG, scope: { ...PACKAGE_CONFIG.scope, deny_all: false } };
    const file = join(workspace, "work-loop.config.json");
    writeFileSync(file, JSON.stringify(config), "utf8");
    const verdict = validatePackage({ ...RUN_PATHS, configFile: file });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toMatch(/deny every action/);
  });

  it("refuses a package whose timeouts were changed", () => {
    const config = {
      ...PACKAGE_CONFIG,
      scope: { ...PACKAGE_CONFIG.scope, wall_clock_ms: 3600000, request_timeout_ms: 1000 },
    };
    const file = join(workspace, "work-loop.config.json");
    writeFileSync(file, JSON.stringify(config), "utf8");
    const verdict = validatePackage({ ...RUN_PATHS, configFile: file });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toMatch(/wall clock/);
    expect(verdict.problems.join(" ")).toMatch(/request timeout/);
  });
});

describe("the readiness gate of the instance", () => {
  it("asks with the deep object query and the Basic credential", async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchImpl = async (url: string, init: { headers: Record<string, string> }) => {
      seen.push({ url, headers: init.headers });
      return {
        status: 200,
        json: async () => ({ data: [{ providerID: PROVIDER_ID, id: MODEL_ID, status: "active", enabled: true }] }),
      };
    };
    const result = await waitForModelReadiness({
      baseUrl: "http://127.0.0.1:52021",
      password: "synthetic-password",
      directory: "C:\\temp\\project",
      providerId: PROVIDER_ID,
      modelId: MODEL_ID,
      timeoutMs: 1000,
      pollMs: 1,
      fetchImpl: fetchImpl as never,
    });
    expect(result.ok).toBe(true);
    expect(seen[0].url).toContain("location[directory]=");
    expect(seen[0].url).toContain(encodeURIComponent("C:\\temp\\project"));
    expect(seen[0].headers.authorization).toBe(
      `Basic ${Buffer.from("opencode:synthetic-password").toString("base64")}`,
    );
  });

  it("never lets a redirect be followed", async () => {
    const seen: Array<{ redirect?: string }> = [];
    const fetchImpl = async (_url: string, init: { redirect?: string }) => {
      seen.push(init);
      return { status: 302, json: async () => ({}) };
    };
    await expect(
      waitForModelReadiness({
        baseUrl: "http://127.0.0.1:52021",
        password: "synthetic-password",
        directory: "C:\\temp\\project",
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
        timeoutMs: 1000,
        pollMs: 1,
        fetchImpl: fetchImpl as never,
      }),
    ).rejects.toThrow(/redirect/);
    expect(seen[0].redirect).toBe("manual");
  });

  it("fails when the response head hangs", async () => {
    const fetchImpl = (_url: string, init: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await expect(
      waitForModelReadiness({
        baseUrl: "http://127.0.0.1:52021",
        password: "synthetic-password",
        directory: "C:\\temp\\project",
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
        timeoutMs: 60,
        pollMs: 10,
        fetchImpl: fetchImpl as never,
      }),
    ).rejects.toThrow(/deadline/);
  });

  it("fails when the response body hangs", async () => {
    const fetchImpl = (_url: string, init: { signal?: AbortSignal }) => {
      const body = new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
      return Promise.resolve({ status: 200, json: () => body });
    };
    await expect(
      waitForModelReadiness({
        baseUrl: "http://127.0.0.1:52021",
        password: "synthetic-password",
        directory: "C:\\temp\\project",
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
        timeoutMs: 60,
        pollMs: 10,
        fetchImpl: fetchImpl as never,
      }),
    ).rejects.toThrow(/deadline/);
  });

  it("fails when the answer arrives after the deadline", async () => {
    const fetchImpl = async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return {
        status: 200,
        json: async () => ({ data: [{ providerID: PROVIDER_ID, id: MODEL_ID, status: "active", enabled: true }] }),
      };
    };
    await expect(
      waitForModelReadiness({
        baseUrl: "http://127.0.0.1:52021",
        password: "synthetic-password",
        directory: "C:\\temp\\project",
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
        timeoutMs: 40,
        pollMs: 10,
        fetchImpl: fetchImpl as never,
      }),
    ).rejects.toThrow(/after the deadline/);
  });

  it("fails when the deadline passes", async () => {
    const fetchImpl = async () => ({ status: 503, json: async () => ({}) });
    let clock = 0;
    await expect(
      waitForModelReadiness({
        baseUrl: "http://127.0.0.1:52021",
        password: "synthetic-password",
        directory: "C:\\temp\\project",
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
        timeoutMs: 100,
        pollMs: 10,
        fetchImpl: fetchImpl as never,
        now: () => {
          clock += 60;
          return clock;
        },
        sleep: async () => {},
      }),
    ).rejects.toThrow(/deadline/);
  });

  it("fails when the instance does not offer the approved model", async () => {
    const fetchImpl = async () => ({
      status: 200,
      json: async () => ({ data: [{ providerID: PROVIDER_ID, id: MODEL_ID, status: "error", enabled: true }] }),
    });
    let clock = 0;
    await expect(
      waitForModelReadiness({
        baseUrl: "http://127.0.0.1:52021",
        password: "synthetic-password",
        directory: "C:\\temp\\project",
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
        timeoutMs: 100,
        pollMs: 10,
        fetchImpl: fetchImpl as never,
        now: () => {
          clock += 60;
          return clock;
        },
        sleep: async () => {},
      }),
    ).rejects.toThrow(/deadline/);
  });

  it("does not accept a model that is not active", () => {
    expect(
      catalogueHasTarget([{ providerID: PROVIDER_ID, id: MODEL_ID, status: "active", enabled: true }], {
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
      }),
    ).toBe(true);
    expect(
      catalogueHasTarget([{ providerID: PROVIDER_ID, id: MODEL_ID, status: "", enabled: true }], {
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
      }),
    ).toBe(false);
    expect(catalogueHasTarget(undefined, { providerId: PROVIDER_ID, modelId: MODEL_ID })).toBe(false);
  });

  it("does not accept a model that the runtime does not enable", () => {
    expect(
      catalogueHasTarget([{ providerID: PROVIDER_ID, id: MODEL_ID, status: "active", enabled: false }], {
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
      }),
    ).toBe(false);
    expect(
      catalogueHasTarget([{ providerID: PROVIDER_ID, id: MODEL_ID, status: "active" }], {
        providerId: PROVIDER_ID,
        modelId: MODEL_ID,
      }),
    ).toBe(false);
  });

  it("builds the URL of the fixed client", () => {
    expect(modelCatalogueUrl("http://127.0.0.1:52021", "C:\\a b")).toBe(
      "http://127.0.0.1:52021/api/model?location[directory]=C%3A%5Ca%20b",
    );
  });
});

describe("the path policy of the workspace", () => {
  it("refuses a target outside the approved root", () => {
    const verdict = verifyRemovalTarget({
      root: workspace,
      target: join(workspace, "..", "elsewhere"),
    });
    expect(verdict.ok).toBe(false);
  });

  it("refuses a link inside the approved root", () => {
    const root = join(workspace, "root");
    const real = join(root, "real");
    mkdirSync(real, { recursive: true });
    const link = join(root, "link");
    try {
      symlinkSync(real, link, "junction");
    } catch {
      return; // a link cannot be created on this machine; the other cases cover the rule
    }
    const verdict = verifyRemovalTarget({ root, target: link });
    expect(verdict.ok).toBe(false);
  });

  it("refuses an approved root that is a link", () => {
    const real = join(workspace, "real-root");
    mkdirSync(real, { recursive: true });
    const root = join(workspace, "linked-root");
    try {
      symlinkSync(real, root, "junction");
    } catch {
      return; // a link cannot be created on this machine
    }
    const verdict = verifyRootChain(root);
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/link/);
  });

  it("refuses an output target that is a link", () => {
    const real = join(workspace, "real-out");
    mkdirSync(real, { recursive: true });
    const target = join(workspace, "linked-out");
    try {
      symlinkSync(real, target, "junction");
    } catch {
      return; // a link cannot be created on this machine
    }
    const verdict = verifyWritableTarget(target, { label: "the output target" });
    expect(verdict.ok).toBe(false);
  });

  it("permits a directory inside the approved root", () => {
    const root = join(workspace, "root");
    const projectDir = join(root, "project");
    mkdirSync(projectDir, { recursive: true });
    const verdict = verifyRemovalTarget({ root, target: projectDir });
    expect(verdict.ok).toBe(true);
  });

  it("copies the fixture into a fresh workspace", () => {
    const root = join(workspace, "root");
    const projectDir = join(root, "project");
    const fixtureDir = join(workspace, "fixture");
    mkdirSync(fixtureDir, { recursive: true });
    writeFileSync(join(fixtureDir, "new.txt"), "new", "utf8");
    prepareWorkspace({
      root,
      projectDir,
      instanceDataDir: join(root, "instance-data"),
      fixtureDir,
      providerConfigSource: join(fixtureDir, "new.txt"),
    });
    expect(readFileSync(join(projectDir, "new.txt"), "utf8")).toBe("new");
    expect(existsSync(join(root, "instance-data", "config", "opencode", "opencode.json"))).toBe(true);
  });

  it("never removes a directory of an earlier round", () => {
    const root = join(workspace, "root");
    const projectDir = join(root, "project");
    const fixtureDir = join(workspace, "fixture");
    mkdirSync(fixtureDir, { recursive: true });
    writeFileSync(join(fixtureDir, "new.txt"), "new", "utf8");
    mkdirSync(projectDir, { recursive: true });
    writeFileSync(join(projectDir, "old.txt"), "old evidence", "utf8");
    expect(() =>
      prepareWorkspace({
        root,
        projectDir,
        instanceDataDir: join(root, "instance-data"),
        fixtureDir,
        providerConfigSource: join(fixtureDir, "new.txt"),
      }),
    ).toThrow(/already exists/);
    expect(readFileSync(join(projectDir, "old.txt"), "utf8")).toBe("old evidence");
  });

  it("refuses a workspace that is outside the approved root", () => {
    const root = join(workspace, "root");
    const fixtureDir = join(workspace, "fixture");
    mkdirSync(fixtureDir, { recursive: true });
    writeFileSync(join(fixtureDir, "new.txt"), "new", "utf8");
    expect(() =>
      prepareWorkspace({
        root,
        projectDir: join(workspace, "outside"),
        instanceDataDir: join(root, "instance-data"),
        fixtureDir,
        providerConfigSource: join(fixtureDir, "new.txt"),
      }),
    ).toThrow(/not inside the approved temporary root/);
  });

  it("never overwrites an evidence file", () => {
    const dir = join(workspace, "evidence");
    writeEvidenceFile({ dir, name: "run.json", payload: { a: 1 } });
    expect(() => writeEvidenceFile({ dir, name: "run.json", payload: { a: 2 } })).toThrow(
      /never overwritten/,
    );
    expect(JSON.parse(readFileSync(join(dir, "run.json"), "utf8")).a).toBe(1);
  });

  it("reserves the one attempt of the run only once", () => {
    const dir = join(workspace, "attempt-ledger");
    const root = workspace;
    reserveAttempt({
      root,
      dir,
      name: ATTEMPT_LEDGER_NAME,
      payload: { scope: APPROVAL_SCOPE },
    });
    expect(() =>
      reserveAttempt({
        root,
        dir,
        name: ATTEMPT_LEDGER_NAME,
        payload: { scope: APPROVAL_SCOPE },
      }),
    ).toThrow(/already reserved/);
  });
});

describe("the environment of the children of the run", () => {
  it("drops the credential of the user and keeps the approved one", () => {
    const env = buildRunEnv(
      {
        PATH: "C:\\Windows",
        OPENCODE_API_KEY: "user-secret",
        OPENCODE_SERVER_PASSWORD: "synthetic-user-password",
      },
      { OPENCODE_PASSWORD: "synthetic", [APPROVED_CREDENTIAL_ENV]: "approved" },
    );
    expect(env.PATH).toBe("C:\\Windows");
    expect(env.OPENCODE_API_KEY).toBeUndefined();
    expect(env.OPENCODE_SERVER_PASSWORD).toBeUndefined();
    expect(env.OPENCODE_PASSWORD).toBe("synthetic");
    const problems = auditRunEnv(env, ["OPENCODE_PASSWORD", APPROVED_CREDENTIAL_ENV]);
    expect(problems).toEqual([]);
  });

  it("refuses an environment that carries an entry point of the user", () => {
    const env = buildRunEnv({}, { OPENCODE_CONFIG: "content" });
    const problems = auditRunEnv(env, ["OPENCODE_PASSWORD"]);
    expect(problems.join(" ")).toMatch(/native entry point/);
  });
});

describe("the redaction of the evidence", () => {
  it("removes a secret and reports a leak", () => {
    const text = "the password is synthetic-value here";
    expect(redact(text, ["synthetic-value"])).toBe("the password is [REDACTED] here");
    expect(leaks(text, ["synthetic-value"])).toBe(true);
    expect(leaks(redact(text, ["synthetic-value"]), ["synthetic-value"])).toBe(false);
  });

  it("removes a secret at every depth of a payload", () => {
    const payload = { a: ["synthetic-value", { b: "synthetic-value" }], c: { "synthetic-value": 1 } };
    const redacted = redactDeep(payload, ["synthetic-value"]);
    expect(JSON.stringify(redacted)).not.toContain("synthetic-value");
  });

  it("reports a secret that survived the replacement in another shape", () => {
    expect(leaks("the token is SYNTHETIC-VALUE", ["synthetic-value"])).toBe(true);
  });
});

describe("the approval of the run", () => {
  it("accepts a complete approval of a human", () => {
    const file = writeApproval();
    const approval = readApproval(file, {
      scopeFacts: SCOPE_FACTS,
      packageDigest: PACKAGE_DIGEST,
    });
    expect(approval.approved_by).toBe("owner-of-the-run");
  });

  it("refuses a missing, a wrong or an expired approval", () => {
    expect(() => readApproval(undefined)).toThrow(/approval/);
    const file = join(workspace, "approval.json");
    writeFileSync(file, JSON.stringify({ ...approvalRecord(), scope: "other" }), "utf8");
    expect(() => readApproval(file)).toThrow(new RegExp(`scope of ${APPROVAL_SCOPE}`));
    writeFileSync(file, JSON.stringify({ ...approvalRecord(), approved_by: "" }), "utf8");
    expect(() => readApproval(file)).toThrow(/person/);
    writeFileSync(file, JSON.stringify({ ...approvalRecord(), expires_at: "2000-01-01T00:00:00Z" }), "utf8");
    expect(() => readApproval(file)).toThrow(/expired/);
  });

  it("refuses a denial and a pending answer", () => {
    const file = join(workspace, "approval.json");
    writeFileSync(file, JSON.stringify(approvalRecord({ status: "denied" })), "utf8");
    expect(() => readApproval(file)).toThrow(/not an approval/);
    writeFileSync(file, JSON.stringify(approvalRecord({ status: "pending" })), "utf8");
    expect(() => readApproval(file)).toThrow(/not an approval/);
    writeFileSync(file, JSON.stringify(approvalRecord({ status: undefined })), "utf8");
    expect(() => readApproval(file)).toThrow(/not an approval/);
  });

  it("refuses an approval that was written for other materials", () => {
    const file = writeApproval({ package_digest: "0".repeat(64) });
    expect(() => readApproval(file, { packageDigest: PACKAGE_DIGEST })).toThrow(/other materials/);
  });

  it("refuses an approval whose scope is not the fixed scope", () => {
    const file = writeApproval({ scope_facts: { ...SCOPE_FACTS, budget: 99 } });
    expect(() => readApproval(file, { scopeFacts: SCOPE_FACTS })).toThrow(/fixed scope/);
  });

  it("refuses an approval that does not accept the risks of the run", () => {
    const file = writeApproval({ accepted_risks: [REQUIRED_ACCEPTED_RISKS[0]] });
    expect(() => readApproval(file)).toThrow(/risk/);
    const other = writeApproval({ accepted_risks: [...REQUIRED_ACCEPTED_RISKS, "R-OTHER-01"] });
    expect(() => readApproval(other)).toThrow(/risk/);
  });

  it("refuses an answer that did not come from a human", () => {
    const file = writeApproval({ answer_source: "auto" });
    expect(() => readApproval(file)).toThrow(/human/);
  });

  it("refuses an approval of the future and an approval of the past", () => {
    const now = Date.now();
    const future = writeApproval({ approved_at: new Date(now + 3_600_000).toISOString() }, now);
    expect(() => readApproval(future, { now: () => now })).toThrow(/future/);
    const old = writeApproval({ approved_at: new Date(now - 48 * 3_600_000).toISOString() }, now);
    expect(() => readApproval(old, { now: () => now })).toThrow(/older than a day/);
  });
});

describe("the execution of the run with stand-ins", () => {
  it("refuses to start without an approval", async () => {
    const result = await executeRun({ paths: RUN_PATHS, env: {} });
    expect(result.refused).toBe(true);
    expect(result.steps.some((step: { name: string }) => step.name === "read_approval")).toBe(true);
  });

  it("starts the instance before the Core, stops both and verifies the ports", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    const names = result.steps.map((step: { name: string }) => step.name);
    expect(names.indexOf("start_instance")).toBeLessThan(names.indexOf("start_core"));
    expect(names).toContain("stop_core");
    expect(names).toContain("stop_instance");
    expect(names).toContain("stop_work_loop");
    expect(names).toContain("verify_core_port");
    expect(names).toContain("verify_instance_port");
    expect(result.ok).toBe(true);
    expect(result.evidence?.discovery?.store_id).toBe("store-test");
    expect(result.evidence?.started_at).not.toBe(result.evidence?.ended_at);
    const text = JSON.stringify(result.evidence);
    expect(text).not.toContain("approved-secret-value");
    expect(leaks(text, ["approved-secret-value"])).toBe(false);
  });

  it("gives the work loop the approved credential and no other route", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    await executeRun({
      paths: standInPaths(),
      env: {
        [APPROVED_CREDENTIAL_ENV]: "approved-secret-value",
        MINIMAX_API_KEY: "synthetic-other-route",
        MINIMAX_API_KEY_STARTER: "synthetic-other-route",
      },
      approvalFile,
      deps: standInDeps(fake),
    });
    const workLoop = fake.calls.find((call) => call.args.includes("work-loop"));
    expect(workLoop).toBeDefined();
    expect(workLoop?.env[APPROVED_CREDENTIAL_ENV]).toBe("approved-secret-value");
    expect(workLoop?.env.MINIMAX_API_KEY).toBeUndefined();
    expect(workLoop?.env.MINIMAX_API_KEY_STARTER).toBeUndefined();
    expect(workLoop?.env.OPENCODE_API_KEY).toBeUndefined();
    const core = fake.calls.find((call) => call.args.includes("core"));
    expect(core?.env[APPROVED_CREDENTIAL_ENV]).toBe("approved-secret-value");
  });

  it("refuses to start a second time with the same approval", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const first = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(first.ok).toBe(true);
    const second = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(second.refused).toBe(true);
    expect(second.reason).toMatch(/already reserved/);
  });

  it("reserves the one attempt only once when two runs race", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const [left, right] = await Promise.all([
      executeRun({
        paths: standInPaths(),
        env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
        approvalFile,
        deps: standInDeps(fake),
      }),
      executeRun({
        paths: standInPaths(),
        env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
        approvalFile,
        deps: standInDeps(fake),
      }),
    ]);
    const reserved = [left, right].filter((result) =>
      result.steps.some((step: { name: string; ok: boolean }) => step.name === "reserve_attempt" && step.ok),
    );
    expect(reserved.length).toBe(1);
  });

  it("writes nothing when a port of the run is taken", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, { portFree: async () => false }),
    });
    expect(result.refused).toBe(true);
    expect(result.reason).toMatch(/already taken/);
    expect(existsSync(join(workspace, "attempt-ledger", ATTEMPT_LEDGER_NAME))).toBe(false);
    expect(existsSync(join(workspace, "evidence"))).toBe(false);
    expect(fake.calls.length).toBe(0);
  });

  it("refuses to start when an earlier run owns the targets", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    mkdirSync(join(workspace, "run"), { recursive: true });
    writeFileSync(join(workspace, "run", "work-loop.db"), "old ledger", "utf8");
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.refused).toBe(true);
    expect(result.reason).toMatch(/earlier round/);
    expect(readFileSync(join(workspace, "run", "work-loop.db"), "utf8")).toBe("old ledger");
    expect(existsSync(join(workspace, "attempt-ledger", ATTEMPT_LEDGER_NAME))).toBe(false);
  });

  it("keeps the evidence of an earlier round and writes a new file", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    mkdirSync(join(workspace, "evidence"), { recursive: true });
    writeFileSync(join(workspace, "evidence", "run-02-old.json"), "old evidence", "utf8");
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.ok).toBe(true);
    expect(readFileSync(join(workspace, "evidence", "run-02-old.json"), "utf8")).toBe("old evidence");
    expect(result.file).not.toBeNull();
    expect(result.file).not.toContain("run-02-old.json");
  });

  it("stops the instance and writes no run when the readiness gate fails", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, {
        readinessTimeoutMs: 60,
        readinessPollMs: 10,
        fetchImpl: (async () => ({ status: 503, json: async () => ({}) })) as never,
      }),
    });
    const names = result.steps.map((step: { name: string }) => step.name);
    expect(names).toContain("stop_instance");
    expect(names).not.toContain("start_core");
    expect(result.ok).toBe(false);
    expect(fake.calls.every((call) => !call.args.includes("work-loop"))).toBe(true);
  });

  it("never ends a process that already exited", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    // The work loop exited on its own; no kill may name its process id.
    expect(fake.kills.length).toBe(2);
    expect(fake.kills).not.toContain(4102);
    expect(fake.kills).toContain(4100);
    expect(fake.kills).toContain(4101);
  });

  it("ends a child that outlives the wall clock and waits for its exit", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run"), workLoopNeverExits: true });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, { wallClockMs: 60, exitWaitMs: 200 }),
    });
    expect(result.ok).toBe(false);
    expect(fake.kills).toContain(4102);
    const workLoopStep = result.steps.find((step: { name: string }) => step.name === "run_work_loop");
    expect(workLoopStep?.detail).toMatch(/timeout/);
    expect(result.evidence?.work_loop?.timed_out).toBe(true);
  });

  it("refuses to end a process whose identity cannot be confirmed", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, { birthTimeImpl: () => null }),
    });
    expect(result.ok).toBe(false);
    expect(fake.kills.length).toBe(0);
    const stopSteps = result.steps.filter((step: { name: string }) => step.name.startsWith("stop_"));
    expect(stopSteps.length).toBe(3);
    // The work loop had already exited; the two living children are not
    // ended, because their identity cannot be confirmed.
    const byName = new Map(stopSteps.map((step: { name: string }) => [step.name, step]));
    expect(byName.get("stop_instance")?.ok).toBe(false);
    expect(byName.get("stop_core")?.ok).toBe(false);
    expect(byName.get("stop_work_loop")?.ok).toBe(true);
    expect(JSON.stringify(result.steps)).toMatch(/identity/);
  });

  it("refuses to end a process whose id was reused", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    const original = fake.birthTimeImpl;
    const seen = new Set<number>();
    // The process id of the instance is taken by another process after the
    // start: the birth time of the operating system changes.
    const birthTimeImpl = (pid: number) => {
      if (!seen.has(pid)) {
        seen.add(pid);
        return original(pid);
      }
      return "2020-01-01T00:00:00.000Z";
    };
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, { birthTimeImpl }),
    });
    expect(result.ok).toBe(false);
    expect(fake.kills).not.toContain(4100);
    expect(JSON.stringify(result.steps)).toMatch(/another process/);
  });

  it("records a failure of the spawn of the work loop with a fixed code", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run"), spawnError: "synthetic spawn failure" });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.ok).toBe(false);
    // The message of the failure is not repeated: the fixed code of the
    // problem is in the evidence and the text of the failure is not.
    const text = JSON.stringify(result.evidence);
    expect(text).toContain("RUN02-SPN-005");
    expect(text).not.toContain("synthetic spawn failure");
  });

  it("keeps the cleanup of the other processes when one cleanup fails", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({ runDir: join(workspace, "run") });
    let firstKill = true;
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "approved-secret-value" },
      approvalFile,
      deps: standInDeps(fake, {
        killImpl: (pid: number) => {
          if (firstKill) {
            firstKill = false;
            throw new Error("synthetic cleanup failure");
          }
          fake.killImpl(pid);
        },
      }),
    });
    expect(result.ok).toBe(false);
    const names = result.steps.map((step: { name: string }) => step.name);
    expect(names).toContain("stop_instance");
    expect(names).toContain("stop_core");
    expect(result.file).not.toBeNull();
  });

  it("refuses to write an evidence that carries a secret and returns no payload", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({
      runDir: join(workspace, "run"),
      workLoopStdout: "the token is SYNTHETIC-CREDENTIAL-VALUE\n",
    });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "synthetic-Credential-Value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.ok).toBe(false);
    expect(result.refused).toBe(true);
    expect(result.evidence).toBeNull();
    expect(result.file).toBeNull();
    const text = JSON.stringify(result);
    expect(text.toLowerCase()).not.toContain("synthetic-credential-value");
  });

  it("removes the secret of the output of the work loop from the evidence", async () => {
    const approvalFile = writeApproval();
    const fake = fakeSpawnPlan({
      runDir: join(workspace, "run"),
      workLoopStdout: "the token is synthetic-credential-value\n",
    });
    const result = await executeRun({
      paths: standInPaths(),
      env: { [APPROVED_CREDENTIAL_ENV]: "synthetic-credential-value" },
      approvalFile,
      deps: standInDeps(fake),
    });
    expect(result.ok).toBe(true);
    const text = JSON.stringify(result.evidence);
    expect(text).not.toContain("synthetic-credential-value");
    expect(text).toContain("[REDACTED]");
  });
});
