/**
 * 三个命令的测试：plan、run、resume。
 *
 * 这些测试在一轮**夹具**上跑：夹具在操作系统的临时目录里，不在仓库
 * 里，也不碰仓库里的任何文件。夹具的批准记录是测试自己写的，不是
 * 负责人的批准记录。
 *
 * 被测的边界：
 *
 * - `plan` 对一份完整的轮次是 0，对一份绑定不成立的轮次是 3；
 * - `resume` 没有原话时被拒绝（`MAEFRUN-RSM-001`），有原话时原话被
 *   收下，轮次继续走到凭据那道门；
 * - `run` 与 `resume` 在没有凭据时被拒绝（`MAEFRUN-CFG-004`），而
 *   **一次尝试没有被消费**（凭据那道门在预留尝试之前）；
 * - 命令行缺 `--spec` 或缺 `--approval` 是用法错误（退出码 2），而缺
 *   `--note` 不是。
 *
 * 这些测试**不**启动任何进程、不开任何端口、不读任何凭据：没有凭据
 * 的轮次在凭据那道门上就停了，而那道门在启动任何东西之前。
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkRoundCommandLine,
  optionValueOf,
  planRoundCommand,
  readRoundCommandLine,
  resumeRoundCommand,
  runRoundCommand,
} from "../src/round-commands.js";
import {
  packageDigest,
  composeManagedTask,
  resolveRoundPaths,
  scopeFactsOf,
  type RoundSpec,
} from "../../maef-runner/dist/index.js";

/** 一轮夹具的全貌。 */
interface RoundFixture {
  /** 临时根目录。 */
  readonly root: string;
  /** 说明书文件。 */
  readonly specFile: string;
  /** 批准记录文件。 */
  readonly approvalFile: string;
  /** 尝试账本文件。 */
  readonly ledgerFile: string;
  /** 说明书。 */
  readonly spec: RoundSpec;
  /** 把夹具从磁盘上拿走。 */
  readonly cleanup: () => void;
}

/** 写一个文件，目录不够时先建目录。 */
function writeFile(file: string, text: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, { encoding: "utf8" });
  return file;
}

/** 一段文字的 sha256。 */
function sha256Of(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * 一个**真的**不同于原摘要的摘要（R-FIX-104）。
 *
 * 末位十六进制数字被换成另一个数字：末位本来就是 `8` 时换成 `7`，
 * 否则换成 `8`。这样改动永远是改动——用例不会因为「末位刚好是 8」
 * 而变成「没有改动」，于是计划本该被拒绝却通过了。
 */
function brokenDigestOf(digest: string): string {
  const last = digest.slice(-1);
  const replacement = last === "8" ? "7" : "8";
  return `${digest.slice(0, -1)}${replacement}`;
}

/**
 * 在临时目录里造一轮完整的夹具。
 *
 * 四份材料、说明书、批准记录与安装文件都在临时目录里。尝试账本**不**
 * 存在：一次尝试还没有被预留。
 */
function makeRoundFixture(): RoundFixture {
  const root = mkdtempSync(join(tmpdir(), "maef-cli-round-test-"));
  const projectDir = join(root, "project");
  const runId = "run-cli-test-01";

  const configFile = writeFile(
    join(projectDir, "materials", "config", "work-loop.config.json"),
    `${JSON.stringify({ run_id: runId, task_input: composeManagedTask("# the task of the fixture\n\none small step at a time.\n") }, null, 2)}\n`,
  );
  const instanceConfigFile = writeFile(
    join(projectDir, "materials", "instance-config", "opencode.json"),
    `${JSON.stringify({ provider: "fixture" }, null, 2)}\n`,
  );
  const taskInputFile = writeFile(
    join(projectDir, "materials", "tasks", "task-input.md"),
    composeManagedTask("# the task of the fixture\n\none small step at a time.\n"),
  );
  const planFile = writeFile(
    join(projectDir, "materials", "plan", "plan.md"),
    "# the plan of the fixture\n\none small step at a time.\n",
  );
  const nativeBinary = writeFile(join(root, "opencode-fixture.exe"), "fixture-binary-bytes");
  const instructionFile = writeFile(
    join(projectDir, "AGENTS.md"),
    "# the instruction file of the fixture\n",
  );
  const evidenceDir = join(projectDir, "evidence");
  const writeDir = join(projectDir, "packages", "maef-fixture");
  const readDir = join(projectDir, "docs");
  mkdirSync(writeDir, { recursive: true });
  mkdirSync(readDir, { recursive: true });

  const spec: RoundSpec = {
    schema_version: "0.1.0",
    run_id: runId,
    project_dir: projectDir,
    instance_port: 52290,
    core_port: 52390,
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
        commands: ["git status --short"],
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
    accepted_risks: ["R-FIX-01", "R-FIX-08"],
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
    specFile,
    approvalFile,
    ledgerFile: spec.attempt_ledger,
    spec,
    cleanup: () => {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // 临时目录留给操作系统。
      }
    },
  };
}

describe("the three commands of a round", () => {
  it("plans a round that the owner approved without any problem", () => {
    const fixture = makeRoundFixture();
    try {
      const result = planRoundCommand({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
      });
      expect(result.exitCode).toBe(0);
      expect(result.answer.ok).toBe(true);
      expect(result.answer.problems).toEqual([]);
      expect(result.answer.run_id).toBe(fixture.spec.run_id);
      expect(result.answer.package_digest).toMatch(/^[0-9a-f]{64}$/);
      expect(result.answer.attempt_reserved).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a round whose approval was written for other materials", () => {
    const fixture = makeRoundFixture();
    try {
      const record = JSON.parse(readFileSync(fixture.approvalFile, "utf8")) as {
        package_digest: string;
      };
      const broken = `${fixture.approvalFile}.broken`;
      const brokenDigest = brokenDigestOf(record.package_digest);
      // 改动真的改动了摘要：两条摘要不一样。
      expect(brokenDigest).not.toBe(record.package_digest);
      writeFile(
        broken,
        `${JSON.stringify(
          { ...record, package_digest: brokenDigest },
          null,
          2,
        )}\n`,
      );
      const result = planRoundCommand({
        specFile: fixture.specFile,
        approvalFile: broken,
      });
      expect(result.exitCode).toBe(3);
      expect(result.answer.ok).toBe(false);
      expect(result.answer.problems.join(" ")).toContain("other materials");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a resume without the words of the owner", async () => {
    const fixture = makeRoundFixture();
    try {
      const result = await resumeRoundCommand({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        note: "",
        env: {},
      });
      expect(result.exitCode).toBe(3);
      expect(result.answer.refused).toBe(true);
      expect(result.answer.code).toBe("MAEFRUN-RSM-001");
    } finally {
      fixture.cleanup();
    }
  });

  it("takes the words of the owner and stops at the gate of the credential", async () => {
    const fixture = makeRoundFixture();
    try {
      const result = await resumeRoundCommand({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        note: "the words of the owner",
        env: {},
      });
      // 原话被收下了：拒绝的理由不是「没有原话」。
      expect(result.answer.code).not.toBe("MAEFRUN-RSM-001");
      // 没有凭据 ⇒ 拒绝，而一次尝试没有被消费。
      expect(result.exitCode).toBe(3);
      expect(result.answer.code).toBe("MAEFRUN-CFG-004");
      expect(existsSync(fixture.ledgerFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a run without the credential and spends no attempt", async () => {
    const fixture = makeRoundFixture();
    try {
      const result = await runRoundCommand({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: {},
      });
      expect(result.exitCode).toBe(3);
      expect(result.answer.code).toBe("MAEFRUN-CFG-004");
      expect(existsSync(fixture.ledgerFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the plan of a round whose directory above holds an instruction file that nobody approved", () => {
    const fixture = makeRoundFixture();
    try {
      // 项目目录的**上一级**里放着一份 AGENTS.md，没有人批准它。开跑时
      // 框架会拒绝，但那时隔离实例与核心已经起来了；plan 必须在花掉一次
      // 尝试之前就说出同一件事，并且说得出是第几级。
      writeFile(join(fixture.root, "AGENTS.md"), "# the file of the directory above\n");
      const result = planRoundCommand({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
      });
      expect(result.exitCode).toBe(3);
      expect(result.answer.ok).toBe(false);
      expect(result.answer.problems.join(" ")).toContain("IS-12");
      expect(result.answer.problems.join(" ")).toContain("level=1");
      // 一次尝试没有被消费。
      expect(existsSync(fixture.ledgerFile)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses the plan of a round whose reviewer writes an absolute path into the project", () => {
    const fixture = makeRoundFixture();
    try {
      // 配置里写着复核者的验证命令把日志写进项目内的绝对路径：开跑时
      // 框架会拒绝，但那时隔离实例与核心已经起来了。plan 必须在花掉一次
      // 尝试之前就说出同一件事。
      const projectDir = fixture.spec.project_dir;
      const config = {
        run_id: fixture.spec.run_id,
        task_input: "the task of the fixture",
        project_dir: projectDir,
        guardian_verification_root: "verify",
        guardian_verification_commands: [
          {
            command: "cmd /c verify.cmd",
            output_paths: [`${projectDir}/logs/verify.log`],
          },
        ],
        policy: {
          roles: {
            guardian: { read: [], write: ["verify/**"], commands: ["cmd /c verify.cmd"], network: [] },
          },
        },
      };
      writeFile(fixture.spec.materials.config, `${JSON.stringify(config, null, 2)}\n`);
      // 材料变了，批准记录就要重新对上同一份摘要。
      const approval = JSON.parse(readFileSync(fixture.approvalFile, "utf8")) as { package_digest: string };
      approval.package_digest = packageDigest(fixture.spec, fixture.specFile);
      writeFile(fixture.approvalFile, `${JSON.stringify(approval, null, 2)}\n`);

      const result = planRoundCommand({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
      });
      expect(result.exitCode).toBe(3);
      expect(result.answer.ok).toBe(false);
      expect(result.answer.problems.join(" ")).toContain("verify.log");
    } finally {
      fixture.cleanup();
    }
  });
});

describe("the command line of the three commands", () => {
  it("tells an option that carries a value from an option that stands alone", () => {
    expect(optionValueOf(["--spec", "a.json"], "spec")).toBe("a.json");
    expect(optionValueOf(["--spec"], "spec")).toBeNull();
    expect(optionValueOf(["--spec", "--approval", "b.json"], "spec")).toBeNull();
    expect(optionValueOf(["--spec=a.json"], "spec")).toBe("a.json");
    expect(optionValueOf([], "spec")).toBeNull();
  });

  it("reads the command line of the three commands", () => {
    const line = readRoundCommandLine([
      "work-loop",
      "resume",
      "--spec",
      "a.json",
      "--approval",
      "b.json",
      "--note",
      "the words",
    ]);
    expect(line.specFile).toBe("a.json");
    expect(line.approvalFile).toBe("b.json");
    expect(line.note).toBe("the words");
  });

  it("calls a command line without --spec or --approval a usage error", () => {
    const usage = checkRoundCommandLine("plan", readRoundCommandLine(["work-loop", "plan"]));
    expect(usage).not.toBeNull();
    expect(usage?.exitCode).toBe(2);
    expect(usage?.answer.error).toContain("--spec");
    expect(usage?.answer.error).toContain("--approval");
  });

  it("does not call a resume without --note a usage error", () => {
    const usage = checkRoundCommandLine(
      "resume",
      readRoundCommandLine(["work-loop", "resume", "--spec", "a.json", "--approval", "b.json"]),
    );
    expect(usage).toBeNull();
  });
});
