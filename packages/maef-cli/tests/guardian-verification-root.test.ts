import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readWorkLoopConfig } from "@maef/cli";
import {
  classifyWriteLocation,
  detectPathConflicts,
  toolchainOfCommand,
  writeLocationGapMessage,
  writeLocationRegistryOf,
} from "@maef/adapter-opencode";

/**
 * The configuration of a run and the write surface of the reviewer.
 *
 * Before the change of 2026-11-25 the check of the write surface of the
 * reviewer only ran when the configuration named the root of that
 * surface. No round of run-14…run-63 named it, so the check never ran:
 * a reviewer with a write surface and a shell that wrote the write
 * surface of the builder was accepted, silently. The configuration is
 * now refused when it gives the reviewer a write surface and does not
 * name the root, and the commands of the reviewer have to be on the
 * approved list that the configuration carries.
 */

const ROOT = "Java/meetus-api/src/test/java/com/meetus/guardian";
const VERIFY = "cmd /c F:/projects/MAEF/templates/rounds/helpers/verify-target.cmd";
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The configuration of a run that names everything the host needs. */
function configurationOf(
  policy: Record<string, unknown>,
  top: Record<string, unknown> = {},
  projectDir = mkdtempSync(join(tmpdir(), "maef-guardian-project-")),
): Record<string, unknown> {
  return {
    base_url: "http://127.0.0.1:4096",
    password_env: "MAEF_TEST_CREDENTIAL",
    project_dir: projectDir,
    provider_id: "synthetic",
    model_id: "synthetic-model",
    team_key: "team-test",
    task_ref: "task-test",
    project_ref: "project-test",
    task_input: "do the task",
    provider_config_path: "/project/provider.json",
    policy: { files: [], commands: [], network: [], ...policy },
    scope: {
      budget: 4,
      wall_clock_ms: 60_000,
      request_timeout_ms: 5_000,
      directory: projectDir,
      provider_id: "synthetic",
      model_id: "synthetic-model",
      deny_all: true,
      global_config_dir: "/config",
    },
    ...top,
  };
}

/** Write one configuration of a run into a directory of its own. */
function writeConfiguration(
  policy: Record<string, unknown>,
  top: Record<string, unknown> = {},
  projectDir = mkdtempSync(join(tmpdir(), "maef-guardian-root-")),
): string {
  const directory = mkdtempSync(join(tmpdir(), "maef-guardian-root-"));
  const path = join(directory, "work-loop.json");
  writeFileSync(path, JSON.stringify(configurationOf(policy, top, projectDir)), "utf8");
  return path;
}

/** The grant of the reviewer: its own write root and one command. */
function guardianPolicy(): Record<string, unknown> {
  return {
    roles: {
      guardian: {
        read: [],
        write: [`${ROOT}/**`],
        commands: [VERIFY],
        network: [],
      },
      builder: {
        read: [],
        write: ["Java/meetus-api/src/main/java/**"],
        commands: [],
        network: [],
      },
    },
  };
}

describe("the write surface of the reviewer in the configuration of a run", () => {
  it("refuses a configuration that gives the reviewer a write surface and names no root", () => {
    const path = writeConfiguration(guardianPolicy());
    expect(() => readWorkLoopConfig(path)).toThrow(/does not name its verification root/);
  });

  it("refuses a configuration whose command of the reviewer is not on the approved list", () => {
    const path = writeConfiguration(guardianPolicy(), {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [
        { command: "cmd /c another.cmd", output_paths: [] },
      ],
    });
    expect(() => readWorkLoopConfig(path)).toThrow(/not on the approved verification list/);
  });

  it("accepts a configuration that names the root and the approved list", () => {
    const path = writeConfiguration(guardianPolicy(), {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [
        { command: VERIFY, output_paths: ["Java/meetus-api/target"] },
      ],
    });
    const config = readWorkLoopConfig(path);
    expect(config.guardian_verification_root).toBe(ROOT);
    expect(config.guardian_verification_commands).toHaveLength(1);
  });

  it("refuses an approved list whose entry does not declare its output paths", () => {
    const path = writeConfiguration(guardianPolicy(), {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [{ command: VERIFY }],
    });
    expect(() => readWorkLoopConfig(path)).toThrow(/does not carry a list of output paths/);
  });

  it("accepts a run whose reviewer has no write surface at all", () => {
    const path = writeConfiguration({
      roles: {
        guardian: { read: [], write: [], commands: [], network: [] },
      },
    });
    const config = readWorkLoopConfig(path);
    expect(config.guardian_verification_root).toBeUndefined();
  });
});

/**
 * The workspace of the reviewer and the five classes of the write
 * locations in the configuration of a run (AC-137, AC-139, AC-140).
 *
 * The configuration is read before a session exists, so every conflict of
 * the write surfaces and every gap of a write location is reported while
 * the configuration is read, and not after a session was created.
 */
describe("the workspace of the reviewer in the configuration of a run", () => {
  /** The path of a directory, as one string. */
  function absoluteOf(path: string): string {
    return path.replace(/\\/g, "/");
  }

  /** The workspace of a round, inside the project. */
  function workspaceOf(projectDir: string): Record<string, unknown> {
    return {
      path: absoluteOf(join(projectDir, ...ROOT.split("/"))),
      shape: "in_project_relative",
      owning_project: "synthetic",
      owning_run: "synthetic-round",
      isolation_root: absoluteOf(projectDir),
      relative_path: ROOT,
      external_base: null,
    };
  }

  it("accepts a configuration whose workspace is the root of the reviewer", () => {
    const projectDir = mkdtempSync(join(tmpdir(), "maef-guardian-project-"));
    const path = writeConfiguration(guardianPolicy(), {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [{ command: VERIFY, output_paths: ["Java/meetus-api/target"] }],
      reviewer_workspace: workspaceOf(projectDir),
    }, projectDir);
    const config = readWorkLoopConfig(path);
    expect(config.reviewer_workspace?.shape).toBe("in_project_relative");
    expect(config.reviewer_workspace?.owning_run).toBe("synthetic-round");
  });

  it("refuses a configuration whose root of the reviewer is not the workspace of the round", () => {
    const projectDir = mkdtempSync(join(tmpdir(), "maef-guardian-project-"));
    const path = writeConfiguration(guardianPolicy(), {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [{ command: VERIFY, output_paths: [] }],
      reviewer_workspace: {
        ...workspaceOf(projectDir),
        path: absoluteOf(join(projectDir, "build", "verification", "other")),
      },    }, projectDir);
    expect(() => readWorkLoopConfig(path)).toThrow(/is not the verification workspace of the round/);
  });

  it("refuses a configuration whose write surface of the modifier reaches the workspace", () => {
    const projectDir = mkdtempSync(join(tmpdir(), "maef-guardian-project-"));
    const path = writeConfiguration({
      roles: {
        guardian: { read: [], write: [`${ROOT}/**`], commands: [VERIFY], network: [] },
        builder: { read: [], write: ["Java/meetus-api/src/test/**"], commands: [], network: [] },
      },
    }, {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [{ command: VERIFY, output_paths: [] }],
      reviewer_workspace: workspaceOf(projectDir),
    }, projectDir);
    expect(() => readWorkLoopConfig(path)).toThrow(/parent_child/);
  });

  it("refuses a configuration whose workspace names no round that owns it", () => {
    const projectDir = mkdtempSync(join(tmpdir(), "maef-guardian-project-"));
    const path = writeConfiguration(guardianPolicy(), {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [{ command: VERIFY, output_paths: [] }],
      reviewer_workspace: { ...workspaceOf(projectDir), owning_run: "" },
    }, projectDir);
    expect(() => readWorkLoopConfig(path)).toThrow(/names no round that owns it/);
  });

  it("reports the gap of a write location that no class covers", () => {
    const projectDir = mkdtempSync(join(tmpdir(), "maef-guardian-project-"));
    const path = writeConfiguration(guardianPolicy(), {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [{ command: VERIFY, output_paths: ["Java/meetus-api/target"] }],
      reviewer_workspace: workspaceOf(projectDir),
      write_location_classes: {
        classes: [
          { class: "build_output", toolchain: "verify-target", paths: ["Java/meetus-api/other"] },
          { class: "verification_evidence", toolchain: "reviewer", paths: [ROOT] },
        ],
      },
    }, projectDir);
    expect(() => readWorkLoopConfig(path)).toThrow(/not registered in any of the five write-location classes/);
  });

  it("accepts a configuration whose write locations are all registered", () => {
    const projectDir = mkdtempSync(join(tmpdir(), "maef-guardian-project-"));
    const path = writeConfiguration(guardianPolicy(), {
      guardian_verification_root: ROOT,
      guardian_verification_commands: [{ command: VERIFY, output_paths: ["Java/meetus-api/target"] }],
      reviewer_workspace: workspaceOf(projectDir),
      write_location_classes: {
        classes: [
          { class: "build_output", toolchain: "verify-target", paths: ["Java/meetus-api/target"] },
          { class: "verification_evidence", toolchain: "reviewer", paths: [ROOT] },
        ],
      },
    }, projectDir);
    const config = readWorkLoopConfig(path);
    expect(config.write_location_classes?.classes).toHaveLength(2);
  });
});

/**
 * The standing grant of the framework repository itself (AC-139, AC-140).
 *
 * The grant of MAEF is read here as it is on the disk: the machine has to
 * be able to read the workspace of the reviewer and the five classes of
 * the write locations out of it, and every write location that the
 * approved commands declare has to be covered by one of the five classes.
 */
describe("the standing grant of the framework repository", () => {
  /** The grant of MAEF, as it is on the disk. */
  function grantOf(): Record<string, unknown> {
    const file = join(REPO_ROOT, "templates", "rounds", "standing-grants-maef.json");
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  }

  it("names the workspace of the reviewer inside the repository", () => {
    const grant = grantOf();
    const workspace = grant["reviewer_workspace"] as Record<string, unknown>;
    expect(workspace["mode"]).toBe("in_project");
    expect(workspace["in_project_root"]).toBe("build/verification/maef-reviewer");
    expect(workspace["project_ref"]).toBe("maef");
    // The verification root of the reviewer is that same directory.
    const roles = grant["roles"] as Record<string, Record<string, unknown>>;
    const guardian = roles["guardian"] as Record<string, unknown>;
    expect(guardian["verification_root"]).toBe(workspace["in_project_root"]);
  });

  it("registers the five classes of the write locations in a machine-readable way", () => {
    const grant = grantOf();
    const classes = grant["write_location_classes"] as { class: string; toolchain: string; paths: string[] }[];
    expect(Array.isArray(classes)).toBe(true);
    const names = new Set(classes.map((entry) => entry.class));
    expect([...names].sort()).toEqual([
      "build_output",
      "install_dependencies",
      "role_specific_writable_cache",
      "shared_read_only_cache",
      "verification_evidence",
    ]);
    for (const entry of classes) {
      expect(entry.toolchain.trim()).not.toBe("");
      expect(entry.paths.length).toBeGreaterThan(0);
    }
  });

  it("covers every write location that the approved commands declare", () => {
    const grant = grantOf();
    const classes = grant["write_location_classes"] as {
      class: string;
      toolchain: string;
      paths: string[];
      mode?: string;
    }[];
    const registry = writeLocationRegistryOf({ classes });
    expect(registry).not.toBeNull();
    const roles = grant["roles"] as Record<string, Record<string, unknown>>;
    const guardian = roles["guardian"] as Record<string, unknown>;
    const commands = guardian["verification_commands"] as {
      command: string;
      output_paths: string[];
    }[];
    const gaps: string[] = [];
    for (const command of commands) {
      const toolchain = toolchainOfCommand(command.command);
      for (const output of command.output_paths) {
        const match = classifyWriteLocation(registry!, toolchain, output);
        if (match.class === null) {
          gaps.push(writeLocationGapMessage(toolchain, output, command.command));
        }
      }
    }
    expect(gaps).toEqual([]);
  });

  it("keeps the write surface of the modifier away from the workspace", () => {
    const grant = grantOf();
    const roles = grant["roles"] as Record<string, Record<string, unknown>>;
    const builder = roles["builder"] as Record<string, unknown>;
    const workspace = join(REPO_ROOT, "build", "verification", "maef-reviewer");
    const conflicts = detectPathConflicts(
      REPO_ROOT,
      builder["write"] as string[],
      workspace,
    );
    expect(conflicts).toEqual([]);
  });
});
