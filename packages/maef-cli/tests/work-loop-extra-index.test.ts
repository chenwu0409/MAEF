import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readWorkLoopConfig, taskPolicyOf } from "../src/work-loop-commands.js";

/**
 * The extra bodies of the index of the task input.
 *
 * The task of a run may name bodies that the rules of the project do not
 * carry: the host writes every one of them into the run directory and
 * puts a row for it into the index of the task input of every message of
 * the run.
 *
 * The way in is the command line: the configuration of the run carries a
 * top level `extra_index_bodies`, a list of paths relative to the project
 * directory. The read surface of the roles comes with it: the grants of
 * the roles say which paths each role may read, and the host refuses a
 * body that one of the roles of the run may not read.
 *
 * These tests watch three things:
 *
 * - the configuration is read and the list of bodies is handed on;
 * - a list of bodies in a shape the host does not understand is refused
 *   before a session exists;
 * - the read grants of the roles reach the policy of the task, so that
 *   the host can check a body against them.
 */

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SCHEMA_DIR = join(REPO_ROOT, "schemas");
const POLICY_DIR = join(REPO_ROOT, "policies");

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-extra-index-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

/**
 * The configuration of a run, with the fields of the extra bodies.
 *
 * The fields of the extra bodies are added to the configuration of a run
 * that has everything else, so that the test watches the one field it
 * means to watch.
 */
function writeConfigOf(extra: Record<string, unknown>): string {
  const configPath = join(workspace, "work-loop.config.json");
  writeFileSync(
    configPath,
    `${JSON.stringify(
      {
        base_url: "http://127.0.0.1:59999",
        password_env: "MAEF_EXTRA_INDEX_TEST_PASSWORD",
        project_dir: workspace,
        provider_id: "test-provider",
        model_id: "test-model",
        team_key: "team_extra_index_test",
        task_ref: "task_extra_index",
        project_ref: "project_extra_index",
        task_input: "Deliver the agreed change inside the granted scope and review it.",
        run_dir: workspace,
        schema_dir: SCHEMA_DIR,
        policy_dir: POLICY_DIR,
        provider_config_path: join(workspace, "provider.json"),
        policy: {
          files: ["packages/maef-orchestrator/src"],
          commands: ["pnpm run test"],
          network: [],
          roles: {
            orchestrator: {
              read: ["docs/**"],
              write: [],
              commands: [],
              network: [],
            },
            builder: {
              read: ["docs/**", "packages/maef-orchestrator/src/**"],
              write: ["packages/maef-orchestrator/src/**"],
              commands: ["pnpm run test"],
              network: [],
            },
            guardian: {
              read: ["docs/**"],
              write: [],
              commands: [],
              network: [],
            },
          },
        },
        scope: {
          budget: 12,
          wall_clock_ms: 900_000,
          request_timeout_ms: 5_000,
          directory: workspace,
          provider_id: "test-provider",
          model_id: "test-model",
          deny_all: false,
          allowed_instruction_sources: "empty",
          instruction_sources: [],
          global_config_dir: join(workspace, "instance-config"),
        },
        ...extra,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  return configPath;
}

describe("the extra bodies of the index of the task input", () => {
  it("reads the list of bodies of the configuration and hands it on", () => {
    const configPath = writeConfigOf({
      extra_index_bodies: ["docs/extra-body.md", "docs/second-body.md"],
    });
    const config = readWorkLoopConfig(configPath);
    expect(config.extra_index_bodies).toEqual([
      "docs/extra-body.md",
      "docs/second-body.md",
    ]);
  });

  it("reads a configuration that names no body at all", () => {
    const configPath = writeConfigOf({});
    const config = readWorkLoopConfig(configPath);
    // No body is not a refusal: a run that names nothing has the index
    // of the task book and of the facts, and nothing else.
    expect(config.extra_index_bodies).toEqual([]);
  });

  it("refuses a list of bodies that is not a list of paths", () => {
    const configPath = writeConfigOf({ extra_index_bodies: "docs/extra-body.md" });
    expect(() => readWorkLoopConfig(configPath)).toThrow(
      /does not carry a list of extra_index_bodies/,
    );
  });

  it("refuses a list of bodies that carries something else than paths", () => {
    const configPath = writeConfigOf({ extra_index_bodies: ["docs/extra-body.md", 42] });
    expect(() => readWorkLoopConfig(configPath)).toThrow(
      /does not carry a list of extra_index_bodies/,
    );
  });

  it("carries the read grants of the roles into the policy of the task", () => {
    const configPath = writeConfigOf({ extra_index_bodies: ["docs/extra-body.md"] });
    const config = readWorkLoopConfig(configPath);
    const policy = taskPolicyOf(config);
    // The host checks every body against the read surface of every role
    // of the run: the grants have to reach the policy.
    expect(policy.read?.orchestrator).toEqual(["docs/**"]);
    expect(policy.read?.builder).toEqual(["docs/**", "packages/maef-orchestrator/src/**"]);
    expect(policy.read?.guardian).toEqual(["docs/**"]);
    // The rest of the policy is the policy of the task as it always was.
    expect(policy.files).toEqual(["packages/maef-orchestrator/src"]);
    expect(policy.commands).toEqual(["pnpm run test"]);
    expect(policy.network).toEqual([]);
    expect(policy.budget).toBe(12);
  });

  it("grants a role nothing that it did not get", () => {
    const configPath = writeConfigOf({
      extra_index_bodies: ["docs/extra-body.md"],
      policy: {
        files: ["packages/maef-orchestrator/src"],
        commands: ["pnpm run test"],
        network: [],
        roles: {
          orchestrator: { read: [], write: [], commands: [], network: [] },
          builder: { read: ["docs/**"], write: [], commands: [], network: [] },
          guardian: { read: ["docs/**"], write: [], commands: [], network: [] },
        },
      },
    });
    const config = readWorkLoopConfig(configPath);
    const policy = taskPolicyOf(config);
    // A role with an empty read grant is a role that may read nothing:
    // the absence of a grant is a refusal and not an empty permission.
    expect(policy.read?.orchestrator).toBeUndefined();
    expect(policy.read?.builder).toEqual(["docs/**"]);
    expect(policy.read?.guardian).toEqual(["docs/**"]);
  });
});
