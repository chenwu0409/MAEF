/**
 * 指令源在开跑**之前**的预检。
 *
 * 工作循环在派工之前会拒绝一轮：项目目录本身，或者它的某一级上级目录里，
 * 放着一份没有人批准的 `AGENTS.md`。那份拒绝发生在隔离实例与核心已经
 * 起来之后——一整个尝试与一整份材料就那样花掉了。
 *
 * 计划读的是同一套规矩，在**尝试被花掉之前**把同一句话说出来。这几个用例
 * 证明的是：
 *
 * - 上级目录里的 `AGENTS.md` 没有人批准时，计划阶段就报出来（退出码 3）；
 * - 报告里带**级别**（是第几级上级目录），负责人不用自己去反推路径；
 * - 负责人批准了那份文件（含摘要）时，计划放行；
 * - 这一轮自己**搬走**的那份指令文件不算数：跑的时候它已经不在了；
 * - 指令文件与项目规则材料**同指一个文件**时，计划阶段就报出来。
 *
 * 这些用例只读文件：不起进程、不开端口、不写东西。
 */

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { instructionConfigProblemsOf } from "../src/instruction-config-problems.js";
import { repositoryRoot } from "../../maef-runner/dist/round-spec.js";

/** 一段文字的 sha256。 */
function sha256Of(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** 一轮夹具：项目目录、上级目录、指令文件与配置文件。 */
interface Fixture {
  readonly root: string;
  readonly projectDir: string;
  readonly specFile: string;
  readonly configFile: string;
  readonly ancestorFile: string;
  readonly projectFile: string;
}

function makeFixture(options: {
  /** 上级目录里有没有 AGENTS.md。 */
  readonly ancestorFile?: boolean;
  /** 项目目录里有没有 AGENTS.md。 */
  readonly projectFile?: boolean;
  /** 这一轮搬走的是哪一份指令文件。 */
  readonly heldAway?: "project" | "ancestor" | "none";
  /** 批准给这一轮的指令源。 */
  readonly approved?: readonly { kind: string; name: string; sha256: string }[];
  /** 范围里允许的外部指令源档案。 */
  readonly profile?: "empty" | "declared";
}): Fixture {
  const root = mkdtempSync(join(tmpdir(), "maef-instruction-config-"));
  const projectDir = join(root, "project");
  mkdirSync(projectDir, { recursive: true });
  const ancestorFile = join(root, "AGENTS.md");
  const projectFile = join(projectDir, "AGENTS.md");
  if (options.ancestorFile === true) {
    writeFileSync(ancestorFile, "# the instruction file of the directory above\n", { encoding: "utf8" });
  }
  if (options.projectFile === true) {
    writeFileSync(projectFile, "# the instruction file of the project\n", { encoding: "utf8" });
  }

  const materials = join(root, "materials");
  const configFile = join(materials, "config", "work-loop.config.json");
  const instanceConfigFile = join(materials, "instance-config", "opencode.json");
  const taskInputFile = join(materials, "tasks", "task-input.md");
  const planFile = join(materials, "plan", "plan.md");
  for (const file of [configFile, instanceConfigFile, taskInputFile, planFile]) {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, "{}\n", { encoding: "utf8" });
  }

  const held =
    options.heldAway === "ancestor" ? ancestorFile : options.heldAway === "project" ? projectFile : "";
  writeFileSync(
    configFile,
    `${JSON.stringify(
      {
        project_dir: projectDir,
        policy_dir: join(repositoryRoot(), "policies"),
        schema_dir: join(repositoryRoot(), "schemas"),
        scope: {
          budget: 3,
          wall_clock_ms: 600000,
          request_timeout_ms: 30000,
          directory: projectDir,
          provider_id: "fixture-provider",
          model_id: "fixture-model",
          deny_all: false,
          global_config_dir: join(root, "instance", "config", "opencode"),
          allowed_instruction_sources: options.profile ?? "declared",
          instruction_sources: [...(options.approved ?? [])],
        },
      },
      null,
      2,
    )}\n`,
    { encoding: "utf8" },
  );

  const spec = {
    schema_version: "0.1.0",
    run_id: "run-instruction-config-01",
    project_dir: projectDir,
    runtime_root: root,
    instance_port: 52291,
    core_port: 52391,
    provider: {
      id: "fixture-provider",
      model: "fixture-model",
      credential_env: "MAEF_FIXTURE_CREDENTIAL",
      config_path: instanceConfigFile,
      native_binary: { path: join(root, "opencode-fixture.exe"), sha256: "a".repeat(64) },
    },
    limits: { budget: 3, wall_clock_ms: 600000, request_timeout_ms: 30000 },
    materials: {
      config: configFile,
      instance_config: instanceConfigFile,
      task_input: taskInputFile,
      plan: planFile,
    },
    roles: {
      orchestrator: { read: [], write: [], commands: [], network: [] },
      builder: { read: [], write: [], commands: [], network: [] },
      guardian: { read: [], write: [], commands: [], network: [] },
    },
    evidence_dir: join(root, "evidence"),
    temp_root: join(root, "trial"),
    instance_data_dir: join(root, "trial", "instance"),
    attempt_ledger: join(root, "trial", "attempt-ledger", "attempt.json"),
    instruction_file: {
      path: held === "" ? join(projectDir, "AGENTS.md") : held,
      sha256: held === "" ? null : sha256Of("# the instruction file\n"),
    },
    hold_instruction_file: { path: join(materials, "held-instruction-file", "AGENTS.md") },
    accepted_risks: ["R-FIX-01"],
    accepted_dependency_exception: "none",
  };
  const specFile = join(root, "round-spec.json");
  writeFileSync(specFile, `${JSON.stringify(spec, null, 2)}\n`, { encoding: "utf8" });

  return { root, projectDir, specFile, configFile, ancestorFile, projectFile };
}

describe("开跑之前对指令源的预检", () => {
  it("上级目录里的指令文件没有人批准时，计划阶段就报出来，并说得出是第几级", () => {
    const fixture = makeFixture({ ancestorFile: true });
    try {
      const problems = instructionConfigProblemsOf(fixture.specFile);
      expect(problems.length).toBeGreaterThan(0);
      expect(problems.join(" ")).toMatch(/IS-12/);
      // 级别：项目目录本身是 0，它的上一级是 1。
      expect(problems.join(" ")).toMatch(/level=1/);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it("负责人批准了那份文件（含摘要）时，计划放行", () => {
    const fixture = makeFixture({ ancestorFile: true });
    try {
      const digest = sha256Of("# the instruction file of the directory above\n");
      const problems = instructionConfigProblemsOf(fixture.specFile);
      expect(problems.join(" ")).toMatch(/IS-12/);
      // 批准之后：把批准写进配置，再问一次。
      const config = JSON.parse(
        readFileSync(fixture.configFile, "utf8"),
      ) as Record<string, unknown>;
      const scope = config["scope"] as Record<string, unknown>;
      scope["instruction_sources"] = [
        { kind: "file", name: fixture.ancestorFile, sha256: digest },
      ];
      scope["allowed_instruction_sources"] = "declared";
      writeFileSync(fixture.configFile, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8" });
      expect(instructionConfigProblemsOf(fixture.specFile)).toEqual([]);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it("这一轮自己搬走的那份指令文件不算数：跑的时候它已经不在了", () => {
    const fixture = makeFixture({ projectFile: true, heldAway: "project" });
    try {
      expect(instructionConfigProblemsOf(fixture.specFile)).toEqual([]);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it("指令文件与项目规则材料同指一个文件时，计划阶段就报出来", () => {
    const fixture = makeFixture({ heldAway: "none" });
    try {
      // 把这一轮的指令文件指向项目规则材料（.sop/docs/constitution.md）。
      const spec = JSON.parse(
        readFileSync(fixture.specFile, "utf8"),
      ) as Record<string, unknown>;
      const instruction = spec["instruction_file"] as Record<string, unknown>;
      instruction["path"] = join(fixture.projectDir, ".sop", "docs", "constitution.md");
      writeFileSync(fixture.specFile, `${JSON.stringify(spec, null, 2)}\n`, { encoding: "utf8" });
      const problems = instructionConfigProblemsOf(fixture.specFile);
      expect(problems.join(" ")).toMatch(/project rule/);
      expect(problems.join(" ")).toMatch(/constitution\.md/);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it("范围说不许任何外部指令源，却列了一个时，计划阶段就报出来", () => {
    const fixture = makeFixture({
      ancestorFile: true,
      profile: "empty",
      approved: [{ kind: "file", name: "C:\\nowhere\\AGENTS.md", sha256: "a".repeat(64) }],
    });
    try {
      const problems = instructionConfigProblemsOf(fixture.specFile);
      expect(problems.join(" ")).toMatch(/allows no external instruction source/);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it("项目里没有指令文件时，计划阶段不报任何东西", () => {
    const fixture = makeFixture({});
    try {
      expect(instructionConfigProblemsOf(fixture.specFile)).toEqual([]);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});
