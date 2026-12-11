/**
 * The gate that a round has to pass before it starts.
 *
 * These tests run on a round **fixture**: the fixture lives in the
 * temporary directory of the operating system, not in the repository,
 * and it touches no file of the repository. The approval record of the
 * fixture is written by the test itself and is not the approval record
 * of the owner.
 *
 * The boundary under test:
 *
 * - a round whose machine, quota, knowledge, read faces, instruction
 *   sources, reviewer write surface and stage-five list are all in
 *   order starts;
 * - a plan that has no room left is refused with the code of the quota
 *   (`MAEFGATE-QUOTA-001`);
 * - facts that changed under the manifest, and a read face that is too
 *   narrow for the commands of the round, are refused;
 * - a reading that could not be taken (no credential) is **not** a
 *   refusal: the round goes on and the reason travels with it;
 * - a round that the gate refuses never starts: the ledger of the
 *   attempt is not written.
 *
 * These tests talk to no provider: the transport of the quota probe is
 * given by the test.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PRE_RUN_GATE_CODE,
  PRE_RUN_GATE_QUOTA_CODE,
  renderPreRunGate,
  runPreRunGate,
  type PreRunGateItem,
} from "../src/pre-run-gate.js";
import { runRoundCommand } from "../src/round-commands.js";
import {
  composeManagedTask,
  packageDigest,
  resolveRoundPaths,
  scopeFactsOf,
  type RoundSpec,
} from "../../maef-runner/dist/index.js";

/** One fixture of a round. */
interface GateFixture {
  /** The temporary root. */
  readonly root: string;
  /** The directory of the project of the round. */
  readonly projectDir: string;
  /** The file of the spec of the round. */
  readonly specFile: string;
  /** The file of the approval record. */
  readonly approvalFile: string;
  /** The file of the ledger of the attempt. */
  readonly ledgerFile: string;
  /** The file of the configuration of the round. */
  readonly configFile: string;
  /** Take the fixture off the disk. */
  readonly cleanup: () => void;
}

/** Write a file, and make the directory when it is not there. */
function writeFile(file: string, text: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, { encoding: "utf8" });
  return file;
}

/** The sha256 of a text. */
function sha256Of(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * A round fixture in the temporary directory.
 *
 * The four materials, the spec, the approval record and the files of the
 * installation are all in the temporary directory. The ledger of the
 * attempt is **not** there: no attempt has been reserved yet.
 */
function makeFixture(options: { builderCommands?: readonly string[] } = {}): GateFixture {
  const root = mkdtempSync(join(tmpdir(), "maef-cli-gate-test-"));
  const projectDir = join(root, "project");
  const runId = "run-gate-test-01";
  const task = composeManagedTask("# the task of the fixture\n\none small step at a time.\n");

  const configFile = writeFile(
    join(projectDir, "materials", "config", "work-loop.config.json"),
    `${JSON.stringify({ run_id: runId, task_input: task }, null, 2)}\n`,
  );
  const instanceConfigFile = writeFile(
    join(projectDir, "materials", "instance-config", "opencode.json"),
    `${JSON.stringify({ provider: "fixture" }, null, 2)}\n`,
  );
  const taskInputFile = writeFile(join(projectDir, "materials", "tasks", "task-input.md"), task);
  const planFile = writeFile(
    join(projectDir, "materials", "plan", "plan.md"),
    "# the plan of the fixture\n\none small step at a time.\n",
  );
  const nativeBinary = writeFile(join(root, "opencode-fixture.exe"), "fixture-binary-bytes");
  const instructionFile = writeFile(join(projectDir, "AGENTS.md"), "# the instruction file of the fixture\n");
  const evidenceDir = join(projectDir, "evidence");
  const writeDir = join(projectDir, "packages", "maef-fixture");
  const readDir = join(projectDir, "docs");
  mkdirSync(writeDir, { recursive: true });
  mkdirSync(readDir, { recursive: true });

  const spec: RoundSpec = {
    schema_version: "0.1.0",
    run_id: runId,
    project_dir: projectDir,
    instance_port: 52291,
    core_port: 52391,
    provider: {
      id: "fixture-provider",
      model: "fixture-model",
      credential_env: "MAEF_FIXTURE_CREDENTIAL",
      config_path: instanceConfigFile,
      native_binary: { path: nativeBinary, sha256: sha256Of("fixture-binary-bytes") },
    },
    limits: { budget: 3, wall_clock_ms: 600000, request_timeout_ms: 30000 },
    materials: {
      config: configFile,
      instance_config: instanceConfigFile,
      task_input: taskInputFile,
      plan: planFile,
    },
    roles: {
      orchestrator: {
        read: [readDir],
        write: [writeDir],
        commands: ["git status --short"],
        network: [],
      },
      builder: {
        read: [readDir],
        write: [writeDir],
        commands: [...(options.builderCommands ?? ["git status --short"])],
        network: [],
      },
      guardian: {
        read: [readDir],
        write: [writeDir],
        commands: ["git status --short"],
        network: [],
      },
    },
    evidence_dir: evidenceDir,
    temp_root: root,
    instance_data_dir: join(root, "instance-data"),
    attempt_ledger: join(root, "attempt-ledger", `${runId}-attempt.json`),
    instruction_file: {
      path: instructionFile,
      sha256: sha256Of("# the instruction file of the fixture\n"),
    },
    hold_instruction_file: { path: join(root, "held", "AGENTS.md") },
    accepted_risks: ["R-FIX-01"],
    accepted_dependency_exception: "R-FIX-04",
  };

  const specFile = join(root, "round-spec.json");
  writeFile(specFile, `${JSON.stringify(spec, null, 2)}\n`);

  const paths = resolveRoundPaths(spec);
  const now = Date.now();
  const approvalFile = join(root, "approval.json");
  writeFile(
    approvalFile,
    `${JSON.stringify(
      {
        scope: "the round of the fixture",
        status: "approved",
        approved_by: "the owner of the fixture",
        approved_at: new Date(now - 60_000).toISOString(),
        expires_at: new Date(now + 60 * 60_000).toISOString(),
        answer_source: "owner",
        package_digest: packageDigest(spec, specFile),
        scope_facts: scopeFactsOf(spec, paths),
        accepted_risks: [...spec.accepted_risks],
        accepted_dependency_exception: spec.accepted_dependency_exception,
      },
      null,
      2,
    )}\n`,
  );

  return {
    root,
    projectDir,
    specFile,
    approvalFile,
    ledgerFile: spec.attempt_ledger,
    configFile,
    cleanup: () => {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // The temporary directory is left to the operating system.
      }
    },
  };
}

/** The transport of a provider that says that the plan has no room left. */
function exhaustedQuotaFetch(): typeof fetch {
  const stub = async (): Promise<Response> =>
    new Response('{"error":{"message":"insufficient_quota"}}', { status: 429 });
  return stub as unknown as typeof fetch;
}

/** The item of the gate, by its id. */
function itemOf(items: readonly PreRunGateItem[], id: PreRunGateItem["id"]): PreRunGateItem {
  const found = items.find((item) => item.id === id);
  if (found === undefined) throw new Error(`the gate has no item ${id}`);
  return found;
}

describe("the gate that a round passes before it starts", () => {
  it("lets a round that is ready start", async () => {
    const fixture = makeFixture();
    try {
      const result = await runPreRunGate({ specFile: fixture.specFile, env: {} });
      expect(result.ok).toBe(true);
      expect(result.code).toBeNull();
      expect(result.problems).toEqual([]);
      expect(result.items.map((item) => item.id)).toEqual([
        "doctor",
        "quota",
        "knowledge",
        "read_face",
        "instruction",
        "reviewer_write_face",
        "stage_five",
      ]);
      expect(itemOf(result.items, "quota").ok).toBe(true);
      // The round that names no list of self decisions says so plainly.
      expect(itemOf(result.items, "stage_five").detail).toContain("本轮没有配置阶段五自决清单");
      expect(renderPreRunGate(result)).toContain("七项全绿");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a round whose plan has no room left", async () => {
    const fixture = makeFixture();
    try {
      const result = await runPreRunGate({
        specFile: fixture.specFile,
        env: {
          MAEF_QUOTA_ENDPOINT: "https://quota.example.invalid/v1/chat/completions",
          MAEF_FIXTURE_CREDENTIAL: "the-credential-of-the-fixture",
        },
        fetchImpl: exhaustedQuotaFetch(),
      });
      expect(result.ok).toBe(false);
      expect(result.code).toBe(PRE_RUN_GATE_QUOTA_CODE);
      expect(result.problems.join(" ")).toContain("触顶");
      expect(itemOf(result.items, "quota").blocking).toBe(true);
      // The other items are in order: only the quota is missing.
      expect(itemOf(result.items, "doctor").ok).toBe(true);
      expect(itemOf(result.items, "knowledge").ok).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a round whose facts changed under the manifest", async () => {
    const fixture = makeFixture();
    try {
      const source = writeFile(join(fixture.projectDir, "docs", "one.md"), "# the fact of the fixture\n");
      writeFile(
        join(fixture.projectDir, "docs", "facts.json"),
        `${JSON.stringify(
          {
            facts: [
              {
                id: "F-1",
                source: source.slice(fixture.projectDir.length + 1).split("\\").join("/"),
                sha256: "0".repeat(64),
              },
            ],
          },
          null,
          2,
        )}\n`,
      );
      const result = await runPreRunGate({ specFile: fixture.specFile, env: {} });
      expect(result.ok).toBe(false);
      expect(result.code).toBe(PRE_RUN_GATE_CODE);
      expect(itemOf(result.items, "knowledge").blocking).toBe(true);
      expect(result.problems.join(" ")).toContain("项目知识");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a round whose read face is too narrow for its commands", async () => {
    const fixture = makeFixture();
    try {
      // The command of the builder names a script of the project that the
      // read face of the role does not hold.
      writeFile(join(fixture.projectDir, "scripts", "verify.cmd"), "@echo off\n");
      const narrow = makeFixture({ builderCommands: ["cmd /c scripts/verify.cmd"] });
      try {
        const result = await runPreRunGate({ specFile: narrow.specFile, env: {} });
        expect(result.ok).toBe(false);
        expect(result.code).toBe(PRE_RUN_GATE_CODE);
        expect(itemOf(result.items, "read_face").blocking).toBe(true);
        expect(result.problems.join(" ")).toContain("scripts/verify.cmd");
      } finally {
        narrow.cleanup();
      }
    } finally {
      fixture.cleanup();
    }
  });

  it("keeps the round going when the credential of the provider is missing", async () => {
    const fixture = makeFixture();
    try {
      const result = await runPreRunGate({
        specFile: fixture.specFile,
        env: { MAEF_QUOTA_ENDPOINT: "https://quota.example.invalid/v1/chat/completions" },
      });
      // A missing reading is not a refusal.
      expect(result.ok).toBe(true);
      const quota = itemOf(result.items, "quota");
      expect(quota.ok).toBe(true);
      expect(quota.blocking).toBe(false);
      // The reason of the missing reading travels with the answer.
      expect(quota.detail).toContain("MAEF_FIXTURE_CREDENTIAL");
    } finally {
      fixture.cleanup();
    }
  });
});

describe("the gate inside the run command", () => {
  it("refuses the run before the round starts", async () => {
    const fixture = makeFixture();
    try {
      // The facts of the project changed under the manifest: the gate
      // refuses the round, and the round never spends an attempt.
      writeFile(
        join(fixture.projectDir, "docs", "facts.json"),
        `${JSON.stringify(
          { facts: [{ id: "F-1", source: "docs/one.md", sha256: "0".repeat(64) }] },
          null,
          2,
        )}\n`,
      );
      writeFile(join(fixture.projectDir, "docs", "one.md"), "# the fact of the fixture\n");
      const result = await runRoundCommand({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: {},
      });
      expect(result.exitCode).toBe(3);
      expect(result.answer.ok).toBe(false);
      expect(result.answer.refused).toBe(true);
      expect(result.answer.code).toBe(PRE_RUN_GATE_CODE);
      expect(result.answer.reason).toContain("项目知识");
      expect(result.answer.pre_run_gate?.ok).toBe(false);
      // The round did not start: no attempt was reserved.
      expect(existsSync(fixture.ledgerFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the run with the code of the quota when the plan has no room left", async () => {
    const fixture = makeFixture();
    try {
      const result = await runRoundCommand({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: {
          MAEF_QUOTA_ENDPOINT: "https://quota.example.invalid/v1/chat/completions",
          MAEF_FIXTURE_CREDENTIAL: "the-credential-of-the-fixture",
        },
        fetchImpl: exhaustedQuotaFetch(),
      });
      expect(result.exitCode).toBe(4);
      expect(result.answer.ok).toBe(false);
      expect(result.answer.refused).toBe(true);
      expect(result.answer.code).toBe(PRE_RUN_GATE_QUOTA_CODE);
      expect(result.answer.reason).toContain("触顶");
      // The round did not start: no attempt was reserved.
      expect(existsSync(fixture.ledgerFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });
});
