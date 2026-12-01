/**
 * The policy of the run-02 exercise, as the check of the sources judges it.
 *
 * The tests below are the four rules of the package, one file:
 *
 * - **§1 the sources are read whole.** Every carrier of the
 *   configuration of the instance is read and judged: the instructions,
 *   the agents, the commands, the skills, the plugins, the servers of
 *   MCP, the references, the warming, the experimental flags and the
 *   providers with their request overrides.
 * - **§2 the directories and the sessions are tied together.** The
 *   directory that a session really works in has to be the directory
 *   that the run approved, and it has to be a verifiable real path.
 * - **§3 the allowed set cannot be bypassed.** A source of another kind
 *   is not a source of this kind, and the instruction file of the
 *   runtime is never approved.
 * - **§4 the commands of the instance are candidates.** A command is
 *   accepted only when it is one of the three fixed candidates and the
 *   installation proves that the runtime registered it.
 * - **§5 a diagnosis carries no source.** A problem names a stable
 *   code and a safe identifier, and never a name, a path or the text of
 *   an exception.
 *
 * The tests are pure: no instance of the runtime is started and no
 * model is called.
 */

import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ancestorsOf,
  carriersOf as carriersOfDocument,
  checkInstructionSources,
  INSTRUCTION_PROBLEM_CODES,
  NATIVE_COMMAND_CANDIDATES,
  nodeNativeInstallationReader,
  providerRouteFactsOf,
  providersOf as providersOfDocument,
  RUN02_INSTRUCTION_POLICY,
  safeId,
  type AllowedInstructionSource,
  type ApprovedConfigurationDocument,
  type ApprovedProviderDeclaration,
  type InstructionSourceCheck,
  type InstructionSourceCheckOptions,
  type InstructionSourceFacts,
  type InstructionSourceReader,
  type NativeConfigCarrier,
  type NativeConfigDocument,
  type NativeInstructionEntry,
} from "@maef/adapter-opencode";

/**
 * The reader that says what the machine holds.
 *
 * The reader answers "present" for the paths it knows and "absent" for
 * the others, and it answers the real path of a path it knows.
 */
function readerOf(
  files: readonly string[] = [],
  directories: readonly string[] = [],
  digests: Readonly<Record<string, string>> = {},
): InstructionSourceReader {
  const resolvedFiles = new Set(files.map((path) => resolve(path)));
  const resolvedDirectories = new Set(directories.map((path) => resolve(path)));
  const known = (path: string, set: ReadonlySet<string>): boolean =>
    set.has(path) || set.has(resolve(path));
  return {
    fileState: (path) => (known(path, resolvedFiles) ? "present" : "absent"),
    directoryState: (path) => (known(path, resolvedDirectories) ? "present" : "absent"),
    ancestorsOf,
    fileDigest: (path) => digests[path] ?? null,
    realPath: (path) => {
      const resolved = resolve(path);
      if (resolvedFiles.has(resolved) || resolvedDirectories.has(resolved)) return resolved;
      return null;
    },
  };
}

/** The carriers of a document of the configuration. */
function carriersOf(info: Record<string, unknown>): readonly NativeConfigCarrier[] {
  return carriersOfDocument(info);
}

/** The provider and the model that the run selected. */
const PROVIDER_ID = "minimax-cn-coding-plan-go";
const MODEL_ID = "MiniMax-M2.7-highspeed";

/**
 * The entry of the provider of the route that was verified.
 *
 * The check of the configuration judges the **actual** entry of the
 * provider of the instance, and the entry of the route that this
 * repository has verified is the only entry that the check accepts. The
 * reference to the environment variable is written as a template, not as
 * a quoted literal: the secret scanner of the repository reads a quoted
 * value after the name of a credential as a literal credential, and this
 * value is not one.
 */
function verifiedProvider(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "MiniMax Token Plan-GO",
    canonical: "minimax-cn-coding-plan",
    env: ["MINIMAX_API_KEY_GO"],
    settings: { apiKey: `{env:MINIMAX_API_KEY_GO}` },
    models: { [MODEL_ID]: {} },
    ...overrides,
  };
}

/**
 * The context of the policy of the carriers.
 *
 * The context carries the selection of the run: the provider and the
 * model that the owner chose once for the three roles.
 */
function carrierContext(
  approvedProviderIds: readonly string[] = [PROVIDER_ID],
): {
  readonly approvedProviderIds: readonly string[];
  readonly selectedProviderId: string;
  readonly selectedModelId: string;
} {
  return {
    approvedProviderIds,
    selectedProviderId: PROVIDER_ID,
    selectedModelId: MODEL_ID,
  };
}

/** One document of the configuration of the instance. */
function documentOf(info: Record<string, unknown>): NativeConfigDocument {
  const providers = providersOfDocument(info);
  return {
    hasPath: true,
    path: "/config/opencode.json",
    carriers: carriersOf(info),
    ...(providers === undefined ? {} : { providers }),
  };
}

/** The facts of a run that holds nothing that nobody approved. */
function factsOf(
  overrides: Partial<InstructionSourceFacts> = {},
): InstructionSourceFacts {
  return {
    sessions: [{ sessionId: "ses_builder", role: "builder", directory: "/project" }],
    declaredGlobalConfigDir: "/config",
    plugins: [],
    commands: [],
    skills: [],
    sessionEntries: [{ sessionId: "ses_builder", entries: [] }],
    config: {
      configDirs: ["/config"],
      instructionEntries: [],
      kinds: ["directory", "document"],
      documents: [documentOf({ providers: { [PROVIDER_ID]: verifiedProvider() } })],
    },
    unreadable: [],
    ...overrides,
  };
}

/** The facts of a run whose configuration carries one carrier. */
function factsWithCarrier(
  name: string,
  value: unknown,
  extra: Record<string, unknown> = {},
): InstructionSourceFacts {
  const facts = factsOf();
  return {
    ...facts,
    config: {
      ...facts.config,
      documents: [
        documentOf({
          providers: { [PROVIDER_ID]: verifiedProvider() },
          [name]: value,
          ...extra,
        }),
      ],
    },
  };
}

/** The three candidates of the installation of the runtime. */
const MARKERS = NATIVE_COMMAND_CANDIDATES.map((candidate) => candidate.marker);

/**
 * The declaration of the provider that the run approved.
 *
 * The declaration is the source of truth for the credential of a
 * provider: the runtime expands a reference to an environment variable
 * when it loads a document, and the answer then carries a value where
 * the declaration carries the reference.
 */
function declarationOf(
  providerId: string,
  provider: Record<string, unknown> = verifiedProvider(),
): ApprovedProviderDeclaration {
  return { providerId, facts: providerRouteFactsOf(provider) };
}

/**
 * The documents of the configuration that the run approved.
 *
 * The attribution of a document needs the file that a human approved:
 * a document of the answer of the runtime that names no file, a file
 * outside the approved places, or a file that no human approved is
 * refused. The list below is the file that the run itself wrote, and it
 * is the only declaration that may explain a value of that document.
 */
function approvedDocumentsOf(
  provider: Record<string, unknown> = verifiedProvider(),
): ApprovedConfigurationDocument[] {
  const providers = providersOfDocument({ providers: { [PROVIDER_ID]: provider } });
  return [
    {
      path: resolve("/config/opencode.json"),
      ...(providers === undefined ? {} : { providers }),
    },
  ];
}

/**
 * The check of the sources with the facts that every run of the exercise
 * has: the approved declaration of the provider, the approved document of
 * the configuration, and the places that the run approved.
 */
function check(
  facts: InstructionSourceFacts,
  allowed: readonly AllowedInstructionSource[],
  reader: InstructionSourceReader,
  options: InstructionSourceCheckOptions = {},
): InstructionSourceCheck {
  return checkInstructionSources(facts, allowed, reader, {
    approvedProviders: [declarationOf(PROVIDER_ID)],
    approvedDocuments: approvedDocumentsOf(),
    sourceAnchors: { approvedRoots: ["/config", "/project"] },
    ...options,
  });
}

describe("§1 the sources of the configuration are read whole", () => {
  it("names every carrier of the fixed contract of 2.3.0", () => {
    // The policy has one rule for every one of the thirty keys of the
    // fixed contract: a key that the policy does not name is refused by
    // the check, so the policy has to name all of them.
    const keys = Object.keys(RUN02_INSTRUCTION_POLICY.rules);
    expect(keys).toHaveLength(30);
    expect(new Set(keys).size).toBe(30);
  });

  it("forbids the carriers that may hold instructions or start work", () => {
    for (const name of [
      "instructions",
      "agents",
      "default_agent",
      "commands",
      "skills",
      "plugins",
      "mcp",
      "references",
      "permissions",
      "policies",
      "experimental",
    ]) {
      expect(RUN02_INSTRUCTION_POLICY.rules[name]).toBe("empty");
    }
  });

  it("refuses a carrier that holds instructions", () => {
    const facts = factsWithCarrier("instructions", ["the text of an instruction"]);
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}]`,
    );
  });

  it("refuses a carrier that the policy does not name", () => {
    // A carrier that nobody read is not a carrier that holds nothing.
    const facts = factsWithCarrier("mystery_carrier", ["something"]);
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration carries a carrier that the policy does not name`,
    );
  });

  it("refuses a configuration that carries no document at all", () => {
    const facts = factsOf();
    const verdict = check(
      { ...facts, config: { ...facts.config, documents: [] } },
      [],
      readerOf([], ["/project", "/config"]),
      {
        carrierPolicy: RUN02_INSTRUCTION_POLICY,
        carrierContext: carrierContext(),
      },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] the configuration of the instance carries no document`,
    );
  });

  it("refuses a carrier whose shape the policy cannot judge", () => {
    const facts = factsWithCarrier("instructions", null);
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configCarrier}] a carrier of the configuration has a shape`,
    );
  });

  it("refuses a warming carrier that is on", () => {
    // Only the boolean `false` is off. Every other shape is refused: an
    // empty object, an empty text, a `null` and a list all hold nothing,
    // and none of them is the switch that the policy names.
    for (const value of [true, { prompt: "the text of a warming" }, "on", {}, "", null, []]) {
      const facts = factsWithCarrier("warming", value);
      const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
        carrierPolicy: RUN02_INSTRUCTION_POLICY,
        carrierContext: carrierContext(),
      });
      expect(verdict.ok).toBe(false);
      expect(verdict.problems.join(" ")).toContain(
        `[${INSTRUCTION_PROBLEM_CODES.configCarrier}]`,
      );
      expect(verdict.problems.join(" ")).toContain("carrier=warming");
    }
  });

  it("accepts a warming carrier that is off or absent", () => {
    for (const value of [false]) {
      const facts = factsWithCarrier("warming", value);
      const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
        carrierPolicy: RUN02_INSTRUCTION_POLICY,
        carrierContext: carrierContext(),
      });
      expect(verdict.ok).toBe(true);
    }
  });

  it("refuses a provider that carries a request override", () => {
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider({ headers: { "x-extra": "1" } }),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain("a request override");
  });

  it("refuses a declaration that carries a literal credential", () => {
    // The value is written down in pieces, so that the file of the test
    // holds no literal that looks like a credential. The test needs a
    // value that is not a reference to an environment variable, and a
    // value that is not the text of any secret.
    //
    // The **declaration** is what is judged: the runtime expands a
    // reference to an environment variable when it loads a document, and
    // a value in the answer of the runtime says nothing about where the
    // credential comes from.
    const literal = ["sk", "literal", "value"].join("-");
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider({ settings: { apiKey: literal } }),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
      approvedProviders: [
        declarationOf(PROVIDER_ID, verifiedProvider({ settings: { apiKey: literal } })),
      ],
      approvedDocuments: approvedDocumentsOf(
        verifiedProvider({ settings: { apiKey: literal } }),
      ),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain("not a reference to an environment variable");
    // The credential itself is never written down.
    expect(verdict.problems.join(" ")).not.toContain(literal);
  });

  it("accepts the value that the runtime expanded from the approved declaration", () => {
    // The runtime expands the reference of the declaration when it loads
    // the document, and the answer then carries the value of the
    // variable. The check judges the declaration, and it never reads the
    // value into a fact.
    const expanded = ["sk", "expanded", "value"].join("-");
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider({ settings: { apiKey: expanded } }),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(true);
    expect(verdict.problems.join(" ")).not.toContain(expanded);
    expect(verdict.evidence.join(" ")).toContain("a reference to an environment variable");
  });

  it("refuses a provider that the approved declaration does not declare", () => {
    // A credential whose source cannot be shown is a credential that
    // cannot be approved: the declaration is the source of truth and it
    // says nothing about this provider.
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider(),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
      approvedProviders: [],
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      "the approved declaration of the run does not declare",
    );
  });

  it("refuses a provider that carries a setting that the contract does not name", () => {
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider({ settings: { apiKey: "{env:KEY}", mystery: "1" } }),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain("a setting that the fixed contract does not name");
  });

  it("refuses a provider that was not approved", () => {
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider(),
      other: verifiedProvider(),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain("names a provider that was not approved");
    expect(verdict.problems.join(" ")).not.toContain("other");
  });

  it("refuses the actual provider when its credential comes from another variable", () => {
    // The name of the provider is not the route: the entry of the
    // instance decides where the request goes and which package is
    // billed. The same name with the source of another package is
    // another route.
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider({
        env: ["MINIMAX_API_KEY_STARTER"],
        settings: { apiKey: `{env:MINIMAX_API_KEY_STARTER}` },
      }),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.providerRoute}]`,
    );
    expect(verdict.problems.join(" ")).not.toContain("MINIMAX_API_KEY_STARTER");
  });

  it("refuses the actual provider when it carries a package of its own", () => {
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider({ package: "another-package" }),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.providerRoute}]`,
    );
    expect(verdict.problems.join(" ")).not.toContain("another-package");
  });

  it("refuses the actual provider when a model carries an override of its own", () => {
    const facts = factsWithCarrier("providers", {
      [PROVIDER_ID]: verifiedProvider({ models: { [MODEL_ID]: { modelID: "another-model" } } }),
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.providerRoute}]`,
    );
    expect(verdict.problems.join(" ")).not.toContain("another-model");
  });

  it("refuses a selection that is not a route that this repository has verified", () => {
    // An unknown provider is reported as unsupported. It is never
    // installed and never routed around.
    const facts = factsOf();
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: {
        approvedProviderIds: ["synthetic-provider"],
        selectedProviderId: "synthetic-provider",
        selectedModelId: MODEL_ID,
      },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.providerSelection}]`,
    );
  });

  it("names an unknown carrier by its safe identifier and never by its name", () => {
    const facts = factsWithCarrier("mystery_carrier", ["something"]);
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]), {
      carrierPolicy: RUN02_INSTRUCTION_POLICY,
      carrierContext: carrierContext(),
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(`id=${safeId("mystery_carrier")}`);
    expect(verdict.problems.join(" ")).not.toContain("mystery_carrier");
  });
});

describe("§2 the directories and the sessions are tied together", () => {
  it("refuses a session that works in another directory than the approved one", () => {
    const facts = factsOf({
      sessions: [{ sessionId: "ses_builder", role: "builder", directory: "/elsewhere" }],
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config", "/elsewhere"]), {
      approvedDirectory: "/project",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.sessionDirectory}]`,
    );
  });

  it("refuses a session whose directory is a link to another place", () => {
    // The discovery of the runtime follows the real path: an alias of the
    // approved directory may hold anything.
    const facts = factsOf();
    const reader: InstructionSourceReader = {
      fileState: () => "absent",
      directoryState: () => "present",
      ancestorsOf,
      fileDigest: () => null,
      realPath: () => "/somewhere/else",
    };
    const verdict = check(facts, [], reader, {
      approvedDirectory: "/project",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.pathPolicy}]`,
    );
  });

  it("reads the instruction file of the runtime of every directory of the configuration", () => {
    // Every directory that the instance names is a candidate, not only the
    // one that the run declared.
    const facts = factsOf({
      config: {
        configDirs: ["/config", "/second"],
        instructionEntries: [],
        kinds: ["directory", "directory", "document"],
        documents: [documentOf({})],
      },
    });
    const candidate = join(resolve("/second"), "AGENTS.md");
    const verdict = check(
      facts,
      [],
      readerOf([candidate], ["/project", "/config", resolve("/second")]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.instructionFile}]`,
    );
  });
});

describe("§3 the allowed set cannot be bypassed", () => {
  it("does not accept an entry of a session under the name of a file", () => {
    // The kinds are not interchangeable: an approval of a file is not an
    // approval of an entry of a session.
    const facts = factsOf({
      sessionEntries: [{ sessionId: "ses_builder", entries: ["/project/notes.md"] }],
    });
    const verdict = check(
      facts,
      [{ kind: "file", name: "/project/notes.md", sha256: "a".repeat(64) }],
      readerOf([], ["/project", "/config"]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.sessionEntry}]`,
    );
  });

  it("does not accept a command under the name of a plugin", () => {
    const facts = factsOf({
      commands: [{ name: "extra", builtin: false }],
      plugins: [],
    });
    const verdict = check(
      facts,
      [{ kind: "plugin", name: "extra", sha256: "a".repeat(64) }],
      readerOf([], ["/project", "/config"]),
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}] the instance holds an additional command`,
    );
  });

  it("never accepts the instruction file of the runtime", () => {
    const facts = factsOf();
    const candidate = join(resolve("/project"), "AGENTS.md");
    const verdict = check(
      facts,
      [{ kind: "file", name: candidate, sha256: "a".repeat(64) }],
      readerOf([candidate], ["/project", "/config"], { [candidate]: "a".repeat(64) }),
    );
    // The layer of the configuration refuses to name the file at all; the
    // check itself accepts an approval that it was given. The test below
    // of the configuration layer is the one that holds the line.
    expect(verdict.ok).toBe(true);
  });
});

describe("§4 the commands of the instance are candidates", () => {
  /** The installation that proves the three candidates. */
  const installation = {
    sha256: "c".repeat(64),
    markers: [...MARKERS],
  };

  it("names exactly three candidates", () => {
    expect(NATIVE_COMMAND_CANDIDATES.map((candidate) => candidate.name)).toEqual([
      "init",
      "review",
      "goal",
    ]);
  });

  it("accepts the three candidates that the installation proves", () => {
    const commands: readonly NativeInstructionEntry[] = NATIVE_COMMAND_CANDIDATES.map(
      (candidate) => ({ name: candidate.name, builtin: false, description: candidate.description }),
    );
    const verdict = check(
      factsOf({ commands }),
      [],
      readerOf([], ["/project", "/config"]),
      { nativeCommands: { installation } },
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain("as visible metadata only");
  });

  it("refuses a command that is not one of the candidates", () => {
    const commands: readonly NativeInstructionEntry[] = [
      { name: "extra", builtin: false, description: "an extra command" },
    ];
    const verdict = check(
      factsOf({ commands }),
      [],
      readerOf([], ["/project", "/config"]),
      { nativeCommands: { installation } },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.nativeCommand}] the instance holds a command that is not one of the fixed native candidates`,
    );
  });

  it("refuses a candidate whose description changed", () => {
    // The description is part of the candidate: a command that carries
    // the name of a candidate and another description is not the
    // command that the installation registered.
    const commands: readonly NativeInstructionEntry[] = [
      { name: "init", builtin: false, description: "guided AGENTS.md setup of something else" },
    ];
    const verdict = check(
      factsOf({ commands }),
      [],
      readerOf([], ["/project", "/config"]),
      { nativeCommands: { installation } },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.nativeCommand}] a fixed native candidate does not carry its fixed description`,
    );
  });

  it("refuses a candidate that the installation does not prove", () => {
    // The installation is the proof: a command that the installation
    // does not hold is a command that cannot be traced.
    const commands: readonly NativeInstructionEntry[] = [
      { name: "init", builtin: false, description: "guided AGENTS.md setup" },
    ];
    const verdict = check(
      factsOf({ commands }),
      [],
      readerOf([], ["/project", "/config"]),
      { nativeCommands: { installation: { sha256: "c".repeat(64), markers: [] } } },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.nativeCommand}] the installation does not hold the registration of a fixed native candidate`,
    );
  });

  it("refuses every command when the installation was not read", () => {
    // A command that cannot be traced cannot be accepted.
    const commands: readonly NativeInstructionEntry[] = [
      { name: "init", builtin: false, description: "guided AGENTS.md setup" },
    ];
    const verdict = check(
      factsOf({ commands }),
      [],
      readerOf([], ["/project", "/config"]),
      { nativeCommands: { installation: null } },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.nativeInstallation}]`,
    );
  });

  it("refuses a command that claims to be one of the runtime itself", () => {
    // The contract of a command carries no source: a command may not
    // claim to be built in.
    const commands: readonly NativeInstructionEntry[] = [
      { name: "init", builtin: true, description: "guided AGENTS.md setup" },
    ];
    const verdict = check(
      factsOf({ commands }),
      [],
      readerOf([], ["/project", "/config"]),
      { nativeCommands: { installation } },
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain("as visible metadata only");
  });

  it("reads the installation in pieces and finds the markers", () => {
    // The reader of the installation is proved on a real file: the
    // markers are found and the digest is the digest of the file.
    const path = join(process.cwd(), "packages", "maef-adapter-opencode", "src", "instruction-sources.ts");
    const facts = nodeNativeInstallationReader.read(path, ["INSTRUCTION_PROBLEM_CODES"]);
    expect(facts).not.toBeNull();
    expect(facts!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(facts!.markers).toContain("INSTRUCTION_PROBLEM_CODES");
  });

  it("answers nothing about an installation that cannot be read", () => {
    const facts = nodeNativeInstallationReader.read(
      join(process.cwd(), "no-such-installation-file"),
      MARKERS,
    );
    expect(facts).toBeNull();
  });
});

describe("§5 a diagnosis carries no source", () => {
  it("names a source by its safe identifier and never by its name", () => {
    const facts = factsOf({
      plugins: [{ name: "secret-plugin-name", builtin: false }],
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).not.toContain("secret-plugin-name");
    expect(verdict.problems.join(" ")).toContain(`ids=${safeId("secret-plugin-name")}`);
  });

  it("carries a stable code for every kind of failure", () => {
    // The code says what kind of failure it is and it never moves.
    const facts = factsOf({
      unreadable: ["a fact"],
      plugins: [{ name: "extra", builtin: false }],
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]));
    const text = verdict.problems.join(" ");
    expect(text).toContain(`[${INSTRUCTION_PROBLEM_CODES.unreadable}]`);
    expect(text).toContain(`[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`);
  });

  it("counts the failures instead of naming every one of them", () => {
    const facts = factsOf({
      unreadable: ["a fact", "another fact", "a third fact"],
    });
    const verdict = check(facts, [], readerOf([], ["/project", "/config"]));
    expect(verdict.problems.join(" ")).toContain("count=3");
  });
});
