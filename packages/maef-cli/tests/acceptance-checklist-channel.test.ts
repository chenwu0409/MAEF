/**
 * The checklist of the round in the configuration of a run.
 *
 * The channel of the read face of the roles has a cell for the checklist
 * of the round: the checklist is the body the round is judged by, and a
 * role that may not open it has to find it in the message. The cell was
 * empty because the host never wrote a file for the checklist: the list
 * lived in the task book only.
 *
 * The configuration of a run names the file, and the host writes the
 * name into the channel. The field is optional: a configuration of an
 * older round carries none of it, and the channel of such a round keeps
 * saying that there is no checklist file.
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readWorkLoopConfig } from "@maef/cli";

/** Write one configuration of a run into a directory of its own. */
function writeConfiguration(top: Record<string, unknown>): string {
  const projectDir = mkdtempSync(join(tmpdir(), "maef-checklist-project-"));
  const directory = mkdtempSync(join(tmpdir(), "maef-checklist-config-"));
  const path = join(directory, "work-loop.json");
  writeFileSync(
    path,
    JSON.stringify({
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
      policy: { files: [], commands: [], network: [] },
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
    }),
    "utf8",
  );
  return path;
}

describe("the checklist of the round in the configuration of a run", () => {
  it("reads the path of the checklist that the preparation wrote", () => {
    const path = writeConfiguration({
      acceptance_checklist_path: "F:/runs/maef-1/materials/managed/acceptance-checklist.md",
    });
    const config = readWorkLoopConfig(path);
    expect(config.acceptance_checklist_path).toBe(
      "F:/runs/maef-1/materials/managed/acceptance-checklist.md",
    );
  });

  it("keeps an old configuration that names no checklist, and never invents one", () => {
    const path = writeConfiguration({});
    const config = readWorkLoopConfig(path);
    expect(config.acceptance_checklist_path).toBeUndefined();
  });

  it("refuses a checklist path that is not a path", () => {
    const path = writeConfiguration({ acceptance_checklist_path: 42 });
    expect(() => readWorkLoopConfig(path)).toThrow();
  });
});
