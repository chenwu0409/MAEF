/**
 * The write surface of the reviewer, read from the configuration of a
 * round.
 *
 * The plan of a round has to answer "can this round start". The
 * configuration of the round is read by the work loop when the round
 * starts, and a configuration that names a verification command with an
 * output path inside the project is refused there — after the isolated
 * instance and the Core are already running. The plan reads the same rules
 * and says the same thing before an attempt of the round is spent.
 */

import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { guardianConfigProblemsOf } from "../src/guardian-config-problems.js";

/** 一段配置：复核者的写面与它被批准的验证命令。 */
function configOf(options: {
  projectDir: string;
  root?: string;
  commands?: readonly { command: string; output_paths: readonly string[] }[];
  guardianCommands?: readonly string[];
  guardianWrite?: readonly string[];
}): Record<string, unknown> {
  return {
    project_dir: options.projectDir,
    ...(options.root === undefined ? {} : { guardian_verification_root: options.root }),
    ...(options.commands === undefined
      ? {}
      : { guardian_verification_commands: options.commands.map((entry) => ({ ...entry })) }),
    policy: {
      roles: {
        guardian: {
          read: [],
          write: options.guardianWrite ?? [],
          commands: options.guardianCommands ?? [],
          network: [],
        },
      },
    },
  };
}

function writeConfig(record: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "maef-guardian-config-"));
  const file = join(root, "work-loop.config.json");
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8" });
  return file;
}

describe("the problems of the write surface of the reviewer in the configuration", () => {
  it("names the output path that is an absolute path inside the project", () => {
    const projectDir = join(tmpdir(), "maef-guardian-project");
    mkdirSync(projectDir, { recursive: true });
    const file = writeConfig(
      configOf({
        projectDir,
        root: "Java/meetus-api/src/test/java/maef/guardian",
        guardianWrite: ["Java/meetus-api/src/test/java/maef/guardian/**"],
        guardianCommands: ["cmd /c verify-target.cmd"],
        commands: [
          {
            command: "cmd /c verify-target.cmd",
            output_paths: ["Java/meetus-api/target", `${projectDir}/maef-data/trial/logs/verify-target.log`],
          },
        ],
      }),
    );
    try {
      const problems = guardianConfigProblemsOf(file);
      expect(problems.length).toBe(1);
      expect(problems[0]).toContain("output path inside the project as an absolute path");
      // 拒绝信息里带着那条路径：负责人要知道自己要改哪一条。
      expect(problems[0]).toContain("verify-target.log");
    } finally {
      rmSync(file, { force: true });
    }
  });

  it("says nothing when every output path is a relative path inside the project", () => {
    const projectDir = join(tmpdir(), "maef-guardian-project-clean");
    mkdirSync(projectDir, { recursive: true });
    const file = writeConfig(
      configOf({
        projectDir,
        root: "Java/meetus-api/src/test/java/maef/guardian",
        guardianWrite: ["Java/meetus-api/src/test/java/maef/guardian/**"],
        guardianCommands: ["cmd /c verify-target.cmd"],
        commands: [{ command: "cmd /c verify-target.cmd", output_paths: ["Java/meetus-api/target"] }],
      }),
    );
    try {
      expect(guardianConfigProblemsOf(file)).toEqual([]);
    } finally {
      rmSync(file, { force: true });
    }
  });

  it("says nothing when the configuration names no verification root", () => {
    const file = writeConfig(configOf({ projectDir: tmpdir() }));
    try {
      expect(guardianConfigProblemsOf(file)).toEqual([]);
    } finally {
      rmSync(file, { force: true });
    }
  });

  it("says nothing when the configuration cannot be read at all", () => {
    expect(guardianConfigProblemsOf(join(tmpdir(), "maef-no-such-config-file.json"))).toEqual([]);
  });
});
