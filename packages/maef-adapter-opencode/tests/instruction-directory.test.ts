/**
 * 指令源在**开跑之前**的判定：适配器这一层的那一半。
 *
 * 工作循环在派工之前会拒绝一轮：项目目录本身，或者它的某一级上级目录里，
 * 放着一份没有人批准的 `AGENTS.md`。计划读的是同一套规矩，所以这里直接
 * 测这一层的那一半。
 *
 * 这几个用例证明的是：
 *
 * - 上级目录里的指令文件没有人批准时，报出来，并且**说得出是第几级**
 *   （项目目录本身是 0，它的上一级是 1）；
 * - 负责人批准了那份文件（含摘要）时，放行；
 * - 批准过的文件内容变了时，仍然拒绝：批准的是内容，不是那个名字；
 * - 这一轮自己**搬走**的那份指令文件不算数：跑的时候它已经不在了。
 *
 * 这些用例只读文件：不起进程、不开端口、不写东西。
 */

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkInstructionSourcesOfDirectory,
  INSTRUCTION_PROBLEM_CODES,
  nodeInstructionSourceReader,
} from "@maef/adapter-opencode";

/** 一段文字的 sha256。 */
function sha256Of(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

describe("开跑之前对指令源的判定", () => {
  it("上级目录里的指令文件没有人批准时，报出来并说得出是第几级", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-instruction-dir-"));
    try {
      const projectDir = join(root, "project");
      mkdirSync(projectDir, { recursive: true });
      writeFileSync(join(root, "AGENTS.md"), "# above\n", { encoding: "utf8" });

      const verdict = checkInstructionSourcesOfDirectory(projectDir, []);
      expect(verdict.ok).toBe(false);
      expect(verdict.problems.join(" ")).toContain(
        `[${INSTRUCTION_PROBLEM_CODES.instructionFile}]`,
      );
      expect(verdict.problems.join(" ")).toContain("level=1");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("项目目录自己那份指令文件没有人批准时，是第 0 级", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-instruction-dir-"));
    try {
      const projectDir = join(root, "project");
      mkdirSync(projectDir, { recursive: true });
      writeFileSync(join(projectDir, "AGENTS.md"), "# the project\n", { encoding: "utf8" });

      const verdict = checkInstructionSourcesOfDirectory(projectDir, []);
      expect(verdict.ok).toBe(false);
      expect(verdict.problems.join(" ")).toContain("level=0");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("负责人批准了那份文件（含摘要）时，放行", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-instruction-dir-"));
    try {
      const projectDir = join(root, "project");
      mkdirSync(projectDir, { recursive: true });
      const above = join(root, "AGENTS.md");
      writeFileSync(above, "# above\n", { encoding: "utf8" });

      const verdict = checkInstructionSourcesOfDirectory(projectDir, [
        { kind: "file", name: above, sha256: sha256Of("# above\n") },
      ]);
      expect(verdict.ok).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("批准过的文件内容变了时，仍然拒绝：批准的是内容", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-instruction-dir-"));
    try {
      const projectDir = join(root, "project");
      mkdirSync(projectDir, { recursive: true });
      const above = join(root, "AGENTS.md");
      writeFileSync(above, "# a different content\n", { encoding: "utf8" });

      const verdict = checkInstructionSourcesOfDirectory(projectDir, [
        { kind: "file", name: above, sha256: sha256Of("# above\n") },
      ]);
      expect(verdict.ok).toBe(false);
      expect(verdict.problems.join(" ")).toContain(
        `[${INSTRUCTION_PROBLEM_CODES.approvedFile}]`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("这一轮自己搬走的那份指令文件不算数：跑的时候它已经不在了", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-instruction-dir-"));
    try {
      const projectDir = join(root, "project");
      mkdirSync(projectDir, { recursive: true });
      const projectFile = join(projectDir, "AGENTS.md");
      writeFileSync(projectFile, "# the project\n", { encoding: "utf8" });

      const verdict = checkInstructionSourcesOfDirectory(
        projectDir,
        [],
        nodeInstructionSourceReader,
        [projectFile],
      );
      expect(verdict.ok).toBe(true);
      expect(verdict.evidence.join(" ")).toContain("held away");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("项目里没有指令文件时，什么都不报", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-instruction-dir-"));
    try {
      const projectDir = join(root, "project");
      mkdirSync(projectDir, { recursive: true });

      const verdict = checkInstructionSourcesOfDirectory(projectDir, []);
      expect(verdict.ok).toBe(true);
      expect(verdict.problems).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
