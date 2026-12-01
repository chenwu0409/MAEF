/**
 * The sources of the instructions of the roles, as the host judges them.
 *
 * The tests below prove the rule of the run that approves nothing outside
 * the prompt of the host: a source that no human approved is a reason to
 * refuse, a fact that could not be read is a reason to refuse, and the
 * instruction file of the runtime is never approved by a run.
 *
 * The tests are pure: they say which files exist and which lists the
 * runtime answers with, and they read the verdict of the check. No
 * instance of the runtime is needed and none is started.
 *
 * Two contracts changed in the run-02 package and the tests below follow
 * the new ones:
 *
 * - **the diagnosis carries a code and not a source.** A problem names a
 *   stable code, a kind and a count, and a source is named by its safe
 *   identifier. The tests therefore look for the code and never for the
 *   name of a file, of a plugin or of a session;
 * - **the allowed set holds files only.** The five other kinds name
 *   things whose content the host cannot read and compare, so the
 *   configuration layer refuses them instead of accepting a digest that
 *   it would never consume.
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ancestorsOf,
  checkBuiltInContextKeys,
  checkInstructionSources,
  INSTRUCTION_PROBLEM_CODES,
  PROPOSED_BUILTIN_CONTEXT_KEYS,
  safeId,
  type InstructionSourceFacts,
  type InstructionSourceReader,
  type InstructionSourceState,
} from "@maef/adapter-opencode";
import { instructionSourcesOf, readWorkLoopConfig } from "@maef/cli";

/**
 * The reader that says what the machine holds.
 *
 * A path that is in the list of the files is there, a path that is in
 * the list of the directories is a directory, and a path that is in the
 * list of the undetermined ones could not be read at all.
 *
 * The `aliases` are the names that stand for another place: the reader
 * answers with the real path, and the check has to notice that the name
 * and the place are not one.
 */
function readerOf(
  files: readonly string[],
  directories: readonly string[],
  digests: Readonly<Record<string, string>> = {},
  undetermined: readonly string[] = [],
  aliases: Readonly<Record<string, string>> = {},
  withoutRealPath: readonly string[] = [],
): InstructionSourceReader {
  const state = (path: string, present: boolean): InstructionSourceState => {
    if (undetermined.includes(path)) return "undetermined";
    return present ? "present" : "absent";
  };
  const resolvedFiles = new Set(files.map((path) => resolve(path)));
  const resolvedDirectories = new Set(directories.map((path) => resolve(path)));
  return {
    fileState: (path) => state(path, files.includes(path)),
    directoryState: (path) => state(path, directories.includes(path)),
    ancestorsOf,
    fileDigest: (path) => digests[path] ?? null,
    realPath: (path) => {
      const resolved = resolve(path);
      if (withoutRealPath.includes(path) || withoutRealPath.includes(resolved)) return null;
      const alias = aliases[path] ?? aliases[resolved];
      if (alias !== undefined) return alias;
      const known =
        files.includes(path) ||
        directories.includes(path) ||
        resolvedFiles.has(resolved) ||
        resolvedDirectories.has(resolved);
      return known ? resolved : null;
    },
  };
}

/** The facts of a run that holds nothing that nobody approved. */
function cleanFacts(): InstructionSourceFacts {
  return {
    sessions: [{ sessionId: "ses_builder", role: "builder", directory: "/project" }],
    declaredGlobalConfigDir: "/config",
    plugins: [],
    commands: [],
    skills: [],
    sessionEntries: [{ sessionId: "ses_builder", entries: [] }],
    config: { configDirs: ["/config"], instructionEntries: [], kinds: ["directory"] },
    unreadable: [],
  };
}

/** The configuration of a run that names everything the host needs. */
function configurationOf(scope: Record<string, unknown>): Record<string, unknown> {
  return {
    base_url: "http://127.0.0.1:4096",
    password_env: "MAEF_TEST_CREDENTIAL",
    project_dir: "/project",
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
      directory: "/project",
      provider_id: "synthetic",
      model_id: "synthetic-model",
      deny_all: true,
      ...scope,
    },
  };
}

/** Write one configuration of a run into a directory of its own. */
function writeConfiguration(
  scope: Record<string, unknown>,
  top: Record<string, unknown> = {},
): string {
  const directory = mkdtempSync(join(tmpdir(), "maef-instruction-sources-"));
  const path = join(directory, "work-loop.json");
  writeFileSync(path, JSON.stringify({ ...configurationOf(scope), ...top }), "utf8");
  return path;
}

describe("the sources of the instructions of the roles", () => {
  it("accepts a run whose instance holds nothing that nobody approved", () => {
    const verdict = checkInstructionSources(
      cleanFacts(),
      [],
      readerOf([], ["/project", "/config"]),
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.problems).toEqual([]);
  });

  it("refuses a plugin that no human approved", () => {
    const facts = { ...cleanFacts(), plugins: [{ name: "extra-plugin", builtin: false }] };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`,
    );
    // The diagnosis names the **category** of the place of the entry and
    // the safe identifiers of the entries, and it never names the path.
    expect(verdict.problems.join(" ")).toContain(`ids=${safeId("extra-plugin")}`);
    expect(verdict.problems.join(" ")).toContain("category=unknown");
  });

  it("never writes the name of a source into a diagnosis", () => {
    // A source that a human invents may hold a secret in its name. The
    // diagnosis names it by its safe identifier and never by its name.
    const facts = {
      ...cleanFacts(),
      plugins: [{ name: "extra-plugin?token=sk-secret-value", builtin: false }],
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).not.toContain("sk-secret-value");
    expect(verdict.problems.join(" ")).toContain(`ids=${safeId("extra-plugin?token=sk-secret-value")}`);
  });

  it("accepts a plugin that the runtime itself marks as one of its own", () => {
    const facts = { ...cleanFacts(), plugins: [{ name: "core-plugin", builtin: true }] };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain(`id=${safeId("core-plugin")}`);
  });

  it("refuses a command and a skill that no human approved", () => {
    const facts = {
      ...cleanFacts(),
      commands: [{ name: "extra-command", builtin: false }],
      skills: [{ name: "extra-skill", builtin: false }],
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    // The command is judged by the rule of the fixed candidates and is
    // named by its safe identifier; the skill is a catalogue entry and
    // is counted by the category of its place.
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}] the instance holds an additional command that no human approved (id=${safeId("extra-command")})`,
    );
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}] the instance holds 1 additional skill(s) of a source that no human approved (category=unknown, reason=the place of the entry is not the address that the runtime gives to a skill of itself, and no installation registers it, ids=${safeId("extra-skill")})`,
    );
  });

  it("refuses an instruction entry of a session that no human approved", () => {
    const facts = {
      ...cleanFacts(),
      sessionEntries: [{ sessionId: "ses_builder", entries: ["extra-entry"] }],
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.sessionEntry}]`,
    );
  });

  it("refuses an instruction entry that the configuration of the instance declares", () => {
    const facts = {
      ...cleanFacts(),
      config: {
        configDirs: ["/config"],
        instructionEntries: ["extra-config"],
        kinds: ["directory", "document"],
      },
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configInstruction}]`,
    );
  });

  it("never writes the address of an instruction into a diagnosis", () => {
    // The instruction of a configuration may be an address that carries a
    // secret in its query. The diagnosis names it by its safe identifier.
    const facts = {
      ...cleanFacts(),
      config: {
        configDirs: ["/config"],
        instructionEntries: ["https://example.invalid/x?token=sk-secret-value"],
        kinds: ["directory", "document"],
      },
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).not.toContain("sk-secret-value");
  });

  it("refuses a fact that could not be read instead of calling it empty", () => {
    const facts = { ...cleanFacts(), unreadable: ["the catalogue of the plugins"] };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.unreadable}]`,
    );
    expect(verdict.problems.join(" ")).toContain("count=1");
  });

  it("refuses a declaration of the configuration directory that the instance does not confirm", () => {
    const facts = {
      ...cleanFacts(),
      config: { configDirs: ["/elsewhere"], instructionEntries: [], kinds: ["directory"] },
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDirectory}]`,
    );
  });

  it("accepts a declaration that the instance confirms among the directories it names", () => {
    // The instance may name more than one directory of its configuration.
    // The run has to name one of them.
    const facts = {
      ...cleanFacts(),
      config: {
        configDirs: ["/elsewhere", "/config"],
        instructionEntries: [],
        kinds: ["directory", "directory"],
      },
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain(
      `the instance uses the configuration directory that the run declares (id=${safeId("/config")})`,
    );
  });

  it("refuses a run whose instance names no configuration directory", () => {
    const facts = {
      ...cleanFacts(),
      config: { configDirs: [], instructionEntries: [], kinds: ["document"] },
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDirectory}] the instance names no directory`,
    );
  });

  it("refuses a run that names no configuration directory at all", () => {
    const facts = { ...cleanFacts(), declaredGlobalConfigDir: "" };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDirectory}] the run names no directory`,
    );
  });

  it("refuses the instruction file of the runtime in the directory of a session", () => {
    const facts = cleanFacts();
    const candidate = join(resolve("/project"), "AGENTS.md");
    const reader = readerOf([candidate], ["/project", "/config"]);
    const verdict = checkInstructionSources(facts, [], reader);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}]`,
    );
    expect(verdict.problems.join(" ")).toContain("AGENTS.md");
  });

  it("refuses the instruction file of the runtime in an ancestor of the session", () => {
    const facts = cleanFacts();
    const chain = ancestorsOf(resolve("/project"));
    const candidate = join(chain[chain.length - 1]!, "AGENTS.md");
    const reader = readerOf([candidate], ["/project", "/config"]);
    const verdict = checkInstructionSources(facts, [], reader);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}]`,
    );
  });

  it("refuses the instruction file of the runtime in a second directory of the configuration", () => {
    // Every directory that the instance names is a candidate, not only the
    // one that the run declared.
    const second = resolve("/second-config");
    const facts = {
      ...cleanFacts(),
      config: {
        configDirs: ["/config", second],
        instructionEntries: [],
        kinds: ["directory", "directory"],
      },
    };
    const candidate = join(second, "AGENTS.md");
    const verdict = checkInstructionSources(
      facts,
      [],
      readerOf([candidate], ["/project", "/config", second]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}]`,
    );
  });

  it("accepts an approved file whose content is the approved content", () => {
    const facts = cleanFacts();
    const digest = "a".repeat(64);
    const reader = readerOf(["/project/notes.md"], ["/project", "/config"], {
      "/project/notes.md": digest,
    });
    const verdict = checkInstructionSources(
      facts,
      [{ kind: "file", name: "/project/notes.md", sha256: digest }],
      reader,
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain(
      `an approved file holds the approved content (id=${safeId("/project/notes.md")})`,
    );
  });

  it("refuses an approved file whose content changed", () => {
    const facts = cleanFacts();
    const reader = readerOf(["/project/notes.md"], ["/project", "/config"], {
      "/project/notes.md": "b".repeat(64),
    });
    const verdict = checkInstructionSources(
      facts,
      [{ kind: "file", name: "/project/notes.md", sha256: "a".repeat(64) }],
      reader,
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.approvedFile}] an approved file does not have the approved content`,
    );
  });

  it("refuses an approved file that is not there", () => {
    const facts = cleanFacts();
    const reader = readerOf([], ["/project", "/config"]);
    const verdict = checkInstructionSources(
      facts,
      [{ kind: "file", name: "/project/notes.md", sha256: "a".repeat(64) }],
      reader,
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.approvedFile}] an approved file is not there`,
    );
  });

  it("never reads the content of a file that no human approved", () => {
    const facts = cleanFacts();
    const candidate = join(resolve("/project"), "AGENTS.md");
    // The reader is asked about the existence of the file and about the
    // digest of the approved files only: the digest of a file that no
    // human approved is never asked for.
    const asked: string[] = [];
    const reader: InstructionSourceReader = {
      fileState: (path) => (path === candidate ? "present" : "absent"),
      directoryState: (path) =>
        path === "/project" || path === "/config" ? "present" : "absent",
      ancestorsOf,
      fileDigest: (path) => {
        asked.push(path);
        return "a".repeat(64);
      },
      realPath: (path) => path,
    };
    const verdict = checkInstructionSources(facts, [], reader);
    expect(verdict.ok).toBe(false);
    expect(asked).toEqual([]);
  });

  it("accepts an instruction file that was approved below the configuration layer", () => {
    // The configuration of a run refuses to name AGENTS.md at all. The
    // check itself is honest about the layering: it accepts an approval
    // that it was given, and the layer above never gives one.
    const facts = cleanFacts();
    const digest = "a".repeat(64);
    const reader = readerOf(["/project/AGENTS.md"], ["/project", "/config"], {
      "/project/AGENTS.md": digest,
    });
    const verdict = checkInstructionSources(
      facts,
      [{ kind: "file", name: "/project/AGENTS.md", sha256: digest }],
      reader,
    );
    expect(verdict.ok).toBe(true);
  });

  it("refuses a session whose directory does not exist", () => {
    const facts = cleanFacts();
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.sessionDirectory}]`,
    );
  });

  it("refuses a session whose directory cannot be read", () => {
    // A directory that the file system refuses to answer for is not a
    // directory that is not there: the sources of the session cannot be
    // checked and the run is refused.
    const facts = cleanFacts();
    const verdict = checkInstructionSources(
      facts,
      [],
      readerOf([], ["/config"], {}, ["/project"]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.sessionDirectory}]`,
    );
  });

  it("refuses a configuration directory whose state cannot be determined", () => {
    const facts = cleanFacts();
    const verdict = checkInstructionSources(
      facts,
      [],
      readerOf([], ["/project"], {}, ["/config"]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDirectory}]`,
    );
  });

  it("refuses an instruction file whose existence cannot be determined", () => {
    // The candidate of the instruction file of the runtime cannot be
    // read: the check may not say that there is no file there.
    const facts = cleanFacts();
    const candidate = join(resolve("/project"), "AGENTS.md");
    const verdict = checkInstructionSources(
      facts,
      [],
      readerOf([], ["/project", "/config"], {}, [candidate]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}] the existence of the instruction file`,
    );
  });

  it("refuses an approved file whose existence cannot be determined", () => {
    const facts = cleanFacts();
    const verdict = checkInstructionSources(
      facts,
      [{ kind: "file", name: "/project/notes.md", sha256: "a".repeat(64) }],
      readerOf([], ["/project", "/config"], {}, ["/project/notes.md"]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.approvedFile}] the existence of an approved file`,
    );
  });

  it("refuses an approved instruction file whose content cannot be read", () => {
    // The file is there and a human approved it, but the content cannot
    // be read: the approval is a digest and the digest is not there.
    const facts = cleanFacts();
    const candidate = join(resolve("/project"), "AGENTS.md");
    const verdict = checkInstructionSources(
      facts,
      [{ kind: "file", name: candidate, sha256: "a".repeat(64) }],
      readerOf([candidate], ["/project", "/config"]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}] the content of the instruction file`,
    );
  });
});

describe("the directory of a session and the directory that the run approved", () => {
  it("refuses a session that works in another directory than the approved one", () => {
    // A clean list of one directory is not a guarantee for a session that
    // works in another one.
    const facts = {
      ...cleanFacts(),
      sessions: [{ sessionId: "ses_builder", role: "builder", directory: "/elsewhere" }],
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config", "/elsewhere"]), {
      approvedDirectory: "/project",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.sessionDirectory}] the directory of a session is not the directory that the run approved`,
    );
  });

  it("accepts a session that works in the approved directory", () => {
    const verdict = checkInstructionSources(cleanFacts(), [], readerOf([], ["/project", "/config"]), {
      approvedDirectory: "/project",
    });
    expect(verdict.ok).toBe(true);
  });

  it("refuses a session whose directory is a relative name", () => {
    const facts = {
      ...cleanFacts(),
      sessions: [{ sessionId: "ses_builder", role: "builder", directory: "project" }],
    };
    const verdict = checkInstructionSources(facts, [], readerOf([], ["project", "/config"]), {
      approvedDirectory: "/project",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.pathPolicy}]`,
    );
    expect(verdict.problems.join(" ")).toContain("it is not an absolute path");
  });

  it("refuses a session whose directory is an alias of the approved directory", () => {
    // The real path of the directory is not the path that was named: the
    // discovery of the runtime follows the real path and the check cannot
    // prove what the real path finds.
    const facts = cleanFacts();
    const verdict = checkInstructionSources(facts, [], readerOf([], ["/project", "/config"], {}, [], {
      [resolve("/project")]: "/somewhere/else/project",
    }), {
      approvedDirectory: "/project",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.pathPolicy}]`,
    );
    expect(verdict.problems.join(" ")).toContain("its real path is not the path that was named");
  });

  it("refuses a session whose real path cannot be determined", () => {
    const facts = cleanFacts();
    const verdict = checkInstructionSources(
      facts,
      [],
      readerOf([], ["/project", "/config"], {}, [], {}, [resolve("/project")]),
      { approvedDirectory: "/project" },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.pathPolicy}]`,
    );
    expect(verdict.problems.join(" ")).toContain("its real path could not be determined");
  });
});

describe("the built-in keys of the context", () => {
  it("accepts the keys that the plan proposes and refuses every other one", () => {
    const verdict = checkBuiltInContextKeys(PROPOSED_BUILTIN_CONTEXT_KEYS);
    expect(verdict.ok).toBe(true);
  });

  it("refuses a key that no human approved", () => {
    const verdict = checkBuiltInContextKeys(["core/date", "core/mystery"]);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toMatch(/core\/mystery/);
  });

  it("refuses an empty set of keys instead of calling it clean", () => {
    const verdict = checkBuiltInContextKeys([]);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toMatch(/no key at all/);
  });

  it("does not allow the key of the instructions that the runtime found", () => {
    expect(PROPOSED_BUILTIN_CONTEXT_KEYS).not.toContain("core/instructions");
  });
});

describe("the configuration of the run", () => {
  it("approves no source at all by default", () => {
    const path = writeConfiguration({ global_config_dir: "/config" });
    const config = readWorkLoopConfig(path);
    expect(config.scope.instruction_sources).toEqual([]);
    expect(config.scope.global_config_dir).toBe("/config");
  });

  it("refuses a run that names no directory of the configuration of the instance", () => {
    const path = writeConfiguration({});
    expect(() => readWorkLoopConfig(path)).toThrow(/global_config_dir|configuration of the isolated instance/);
  });

  it("refuses a source of a kind that is not one of the six fixed kinds", () => {
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      { instruction_sources: [{ kind: "prompt", name: "x" }] },
      problems,
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/six fixed kinds/);
  });

  it("refuses a file source that carries no digest", () => {
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      { instruction_sources: [{ kind: "file", name: "/project/notes.md" }] },
      problems,
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/digest/);
  });

  it("refuses a file source that carries a digest that is not a digest", () => {
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      { instruction_sources: [{ kind: "file", name: "/project/notes.md", sha256: "not-a-digest" }] },
      problems,
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/64 hexadecimal digits/);
  });

  it("refuses a file source that is named AGENTS.md", () => {
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      {
        instruction_sources: [
          { kind: "file", name: "/project/AGENTS.md", sha256: "a".repeat(64) },
        ],
      },
      problems,
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/AGENTS\.md/);
  });

  it("refuses the instruction file of the runtime that lies inside the project", () => {
    // The round holds that file away for its duration: approving it
    // would say the opposite of what the round does.
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      {
        instruction_sources: [
          { kind: "file", name: "/project/AGENTS.md", sha256: "a".repeat(64) },
        ],
      },
      problems,
      "/project",
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/AGENTS\.md/);
  });

  it("accepts the instruction file of the runtime that lies outside the project", () => {
    // The owner of the project approves the file of the directory above
    // it, with its digest, and the run may then go on.
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      {
        instruction_sources: [
          { kind: "file", name: "/above/AGENTS.md", sha256: "a".repeat(64) },
        ],
      },
      problems,
      "/project",
    );
    expect(problems).toEqual([]);
    expect(sources).toHaveLength(1);
    expect(sources[0]?.name).toBe("/above/AGENTS.md");
  });

  it("refuses the instruction file of the runtime whatever the kind of the source is", () => {
    // The ban of the instruction file of the runtime does not depend on
    // the kind: an entry of the configuration that names the very same
    // path is the very same file.
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      {
        instruction_sources: [
          { kind: "config_entry", name: "/project/AGENTS.md", sha256: "a".repeat(64) },
        ],
      },
      problems,
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/AGENTS\.md/);
  });

  it("refuses a source that carries a field that the host does not know", () => {
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      { instruction_sources: [{ kind: "plugin", name: "x", approved_by: "somebody" }] },
      problems,
    );
    expect(sources).toEqual([]);
    // The name of the unknown field comes from a file that nobody read:
    // it is written down as a safe identifier and never as a name.
    expect(problems.join(" ")).toMatch(/unknown field/);
    expect(problems.join(" ")).toContain(`id=${safeId("approved_by")}`);
    expect(problems.join(" ")).not.toContain("approved_by");
  });

  it("refuses a source of a kind whose content cannot be verified", () => {
    // The kinds of a plugin, of a command, of a skill, of an entry of a
    // session and of an entry of the configuration name things whose
    // content the host cannot read and compare. The shape is refused and
    // not accepted and ignored.
    for (const kind of ["plugin", "command", "skill", "session_entry", "config_entry"]) {
      const problems: string[] = [];
      const sources = instructionSourcesOf(
        { instruction_sources: [{ kind, name: "review", sha256: "a".repeat(64) }] },
        problems,
      );
      expect(sources).toEqual([]);
      expect(problems.join(" ")).toMatch(/is not supported/);
    }
  });

  it("refuses a source of a kind whose content cannot be verified even without a digest", () => {
    // A digest that the host would not consume may not be written down.
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      { instruction_sources: [{ kind: "skill", name: "review" }] },
      problems,
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/is not supported/);
  });

  it("accepts a file source of the one kind that it can verify", () => {
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      { instruction_sources: [{ kind: "file", name: "/project/notes.md", sha256: "a".repeat(64) }] },
      problems,
    );
    expect(problems).toEqual([]);
    expect(sources).toEqual([{ kind: "file", name: "/project/notes.md", sha256: "a".repeat(64) }]);
  });

  it("refuses a file source that is not named by an absolute path", () => {
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      { instruction_sources: [{ kind: "file", name: "notes.md", sha256: "a".repeat(64) }] },
      problems,
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/absolute path/);
  });

  it("refuses a file source that is named by an address", () => {
    const problems: string[] = [];
    const sources = instructionSourcesOf(
      {
        instruction_sources: [
          { kind: "file", name: "https://example.invalid/notes.md", sha256: "a".repeat(64) },
        ],
      },
      problems,
    );
    expect(sources).toEqual([]);
    expect(problems.join(" ")).toMatch(/address/);
  });

  it("refuses a run that names the installation of the runtime by a relative path", () => {
    const path = writeConfiguration({
      global_config_dir: "/config",
      native_binary_path: "opencode.exe",
    });
    expect(() => readWorkLoopConfig(path)).toThrow(/absolute path/);
  });

  it("derives the copies of the selection from the one input of the owner", () => {
    // The owner names the provider and the model once. The copies of the
    // scope are derived from that one input.
    const path = writeConfiguration({
      global_config_dir: "/config",
      provider_id: undefined,
      model_id: undefined,
    });
    const config = readWorkLoopConfig(path);
    expect(config.provider_id).toBe("synthetic");
    expect(config.model_id).toBe("synthetic-model");
    expect(config.scope.provider_id).toBe("synthetic");
    expect(config.scope.model_id).toBe("synthetic-model");
  });

  it("refuses a copy of the selection that conflicts with the input of the owner", () => {
    // A copy that names another provider is a conflict, and the copy
    // never silently replaces the approval of the owner.
    const path = writeConfiguration({
      global_config_dir: "/config",
      provider_id: "another-provider",
    });
    expect(() => readWorkLoopConfig(path)).toThrow(/not the one of the run/);
  });

  it("refuses a model that conflicts with the input of the owner", () => {
    const path = writeConfiguration({
      global_config_dir: "/config",
      model_id: "another-model",
    });
    expect(() => readWorkLoopConfig(path)).toThrow(/not the one of the run/);
  });

  it("refuses a provider or a model that is not a name of the right shape", () => {
    for (const [name, pattern] of [
      ["provider_id", /is not a provider id/],
      ["model_id", /is not a model id/],
    ]) {
      const path = writeConfiguration(
        { global_config_dir: "/config" },
        { [name]: "a name with spaces" },
      );
      expect(() => readWorkLoopConfig(path)).toThrow(pattern);
    }
  });

  it("refuses a run that declares an external source under the empty profile", () => {
    // The profile of the run-02 exercise approves no external source at
    // all: a file with a digest is not an approved source of that run.
    const path = writeConfiguration({
      global_config_dir: "/config",
      allowed_instruction_sources: "empty",
      instruction_sources: [
        { kind: "file", name: "/project/notes.md", sha256: "a".repeat(64) },
      ],
    });
    expect(() => readWorkLoopConfig(path)).toThrow(/allows no external instruction source/);
  });

  it("accepts the empty profile when the run declares no external source", () => {
    const path = writeConfiguration({
      global_config_dir: "/config",
      allowed_instruction_sources: "empty",
    });
    const config = readWorkLoopConfig(path);
    expect(config.scope.allowed_instruction_sources).toBe("empty");
    expect(config.scope.instruction_sources).toEqual([]);
  });

  it("refuses a profile of external sources that the host does not know", () => {
    const path = writeConfiguration({
      global_config_dir: "/config",
      allowed_instruction_sources: "some",
    });
    expect(() => readWorkLoopConfig(path)).toThrow(/known profile/);
  });

  it("refuses a run that pins a digest of an installation that it does not name", () => {
    const path = writeConfiguration({
      global_config_dir: "/config",
      native_binary_sha256: "a".repeat(64),
    });
    expect(() => readWorkLoopConfig(path)).toThrow(/names no installation/);
  });

  it("accepts a run that names the installation of the runtime", () => {
    const path = writeConfiguration({
      global_config_dir: "/config",
      native_binary_path: "/opt/opencode/bin/opencode.exe",
      native_binary_sha256: "a".repeat(64),
    });
    const config = readWorkLoopConfig(path);
    expect(config.scope.native_binary_path).toBe("/opt/opencode/bin/opencode.exe");
    expect(config.scope.native_binary_sha256).toBe("a".repeat(64));
  });
});
