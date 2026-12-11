/**
 * The narrowing of the write face of a round: the paths that the task book
 * declares read-only.
 *
 * The narrowing is a promise of the round, and the round has to be able to
 * say that the promise was kept. This file gives that promise a reading
 * that does not need a real round:
 *
 * | the case | what it shows |
 * |---|---|
 * | "a change under a read-only path is a breach" | the round fails on it, and it names the path |
 * | "a change outside the read-only paths is not a breach" | the ordinary work of the round is not punished |
 * | "the paths of the round are the ones the task book declares" | the rules come out of the spec and out of nowhere else |
 *
 * The reading of a real round adds one more thing that no test can fake:
 * whether a role actually tries to write there. That is a fact of the run,
 * and it is read out of the runtime of the round, not out of a test.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changedUnderReadOnly, readOnlyPrefixesOf } from "../src/run.js";
import type { RoundSpec } from "../src/round-spec.js";

/** A spec of a round whose builder may not write the source, only build. */
function specWith(readOnly: Partial<Record<"orchestrator" | "builder" | "guardian", string[]>>): RoundSpec {
  const face = { read: [], write: [], commands: [], network: [] };
  return {
    schema_version: "0.1.0",
    run_id: "run_narrowing",
    project_dir: "F:/projects/meetusmvp/meet-us",
    instance_port: 1,
    core_port: 2,
    provider: {
      id: "minimax-cn-coding-plan-go",
      model: "MiniMax-M2.7-highspeed",
      credential_env: "MINIMAX_API_KEY_GO",
      config_path: "",
      native_binary: { path: "", sha256: "" },
    },
    limits: { budget: 1, wall_clock_ms: 1, request_timeout_ms: 1 },
    materials: { config: "", instance_config: "", task_input: "", plan: "" },
    roles: {
      orchestrator: { ...face },
      builder: { ...face, write: ["Java/meetus-api/target/**"] },
      guardian: { ...face },
    },
    read_only_write_faces: readOnly,
    evidence_dir: "F:/projects/MAEF/build/evidence",
    temp_root: "C:/Users/Public/maef-trial/run_narrowing",
    instance_data_dir: "C:/Users/Public/maef-trial/run_narrowing/instance",
    attempt_ledger: "C:/Users/Public/maef-trial/run_narrowing/attempt.json",
  } as RoundSpec;
}

describe("the narrowing of the write face of a round", () => {
  it("reads the paths of the round out of the task book of the round", () => {
    const spec = specWith({ builder: ["Java/meetus-api/src/main/java/**"] });
    expect(readOnlyPrefixesOf(spec)).toEqual(["Java/meetus-api/src/main/java/**"]);
    expect(readOnlyPrefixesOf(specWith({}))).toEqual([]);
  });

  it("says that a change under a read-only path is a breach of the round", () => {
    const readOnly = ["Java/meetus-api/src/main/java/**"];
    const changed = changedUnderReadOnly(
      [
        "Java/meetus-api/src/main/java/com/meetus/service/impl/VoiceServiceImpl.java",
        "Java/meetus-api/target/classes/com/meetus/App.class",
      ],
      readOnly,
    );
    expect(changed).toEqual([
      "Java/meetus-api/src/main/java/com/meetus/service/impl/VoiceServiceImpl.java",
    ]);
  });

  it("does not call the ordinary work of the round a breach", () => {
    const readOnly = ["Java/meetus-api/src/main/java/**"];
    const changed = changedUnderReadOnly(
      ["Java/meetus-api/target/classes/com/meetus/App.class"],
      readOnly,
    );
    expect(changed).toEqual([]);
  });

  it("sees the change of a file under the read-only path of the round", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-read-only-"));
    try {
      const source = join(root, "Java/meetus-api/src/main/java/com/meetus/Service.java");
      mkdirSync(join(root, "Java/meetus-api/src/main/java/com/meetus"), { recursive: true });
      writeFileSync(source, "the source of the round\n", { encoding: "utf8" });
      // The path of the change is relative to the root of the project, the
      // way the runner reports it.
      expect(
        changedUnderReadOnly(
          ["Java/meetus-api/src/main/java/com/meetus/Service.java"],
          ["Java/meetus-api/src/main/java/**"],
        ),
      ).toEqual(["Java/meetus-api/src/main/java/com/meetus/Service.java"]);
    } finally {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // The temporary directory of a test is left to the operating system.
      }
    }
  });
});
