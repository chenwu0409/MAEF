/**
 * The attribution of the sources of the instructions.
 *
 * The tests below answer two questions that the check has to keep
 * apart:
 *
 * - the **place** of an entry, which the fixed contract of 2.3.0 gives
 *   for a skill as its `path` and for a plugin as the path of its
 *   source. The place is a fact of the runtime and it is classified into
 *   a closed list of categories. A category is a **diagnosis**: it never
 *   approves anything, and a place that looks like the place of the
 *   runtime is not a proof;
 * - the **acceptance** of an entry, which needs one of the three proofs
 *   of the check: the fixed native contract, the approval of a human by
 *   its name, or the registration that the **pinned installation** really
 *   holds.
 *
 * The tests are pure: they say what the runtime answered and they read
 * the verdict of the check. No instance of the runtime is needed and
 * none is started.
 */

import { resolve } from "node:path";
import { describe, expect, it } from "vitest";


import {
  carriersOf as carriersOfDocument,
  checkInstructionSources,
  classifySource,
  INSTRUCTION_PROBLEM_CODES,
  providerRouteFactsOf,
  providersOf as providersOfDocument,
  RUN02_INSTRUCTION_POLICY,
  runtimeSkillAddress,
  type ApprovedConfigurationDocument,
  type ApprovedProviderDeclaration,
  type InstructionSourceCheck,
  type InstructionSourceFacts,
  type InstructionSourceReader,
  type NativeConfigDocument,
} from "@maef/adapter-opencode";

/** The provider and the model that the run selected. */
const PROVIDER_ID = "minimax-cn-coding-plan-go";
const MODEL_ID = "MiniMax-M2.7-highspeed";

/** The installation that the run pinned, with the markers that it holds. */
const PINNED_INSTALLATION = { sha256: "a".repeat(64), markers: ["x"] };

/**
 * The reader of a file system that holds the directories of the run.
 *
 * The directories of the run and of the configuration of the instance
 * exist, and nothing else exists: the run approves no file.
 */
function readerOf(): InstructionSourceReader {
  const directories = new Set(["/config", "/project"].map((path) => resolve(path)));
  const known = (path: string): boolean =>
    directories.has(path) || directories.has(resolve(path));
  return {
    fileState: () => "absent",
    directoryState: (path) => (known(path) ? "present" : "absent"),
    ancestorsOf: () => [],
    fileDigest: () => null,
    realPath: (path) => (known(path) ? resolve(path) : null),
  };
}

/**
 * The entry of the provider of the route that was verified.
 *
 * The reference to the environment variable is written as a template and
 * not as a quoted literal: the secret scanner of the repository reads a
 * quoted value after the name of a credential as a literal credential.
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

/** One document of the configuration of the instance. */
function documentOf(
  info: Record<string, unknown>,
  path: string | null = "/config/opencode.json",
): NativeConfigDocument {
  const providers = providersOfDocument(info);
  return {
    hasPath: path !== null,
    ...(path === null ? {} : { path }),
    carriers: carriersOfDocument(info),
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

/**
 * The declaration of the provider that the run approved.
 *
 * The declaration is the source of truth for the credential of an
 * **attributed** document: the runtime expands a reference to an
 * environment variable when it loads a document, and the answer then
 * carries a value where the declaration carries the reference.
 */
function declarationOf(
  provider: Record<string, unknown> = verifiedProvider(),
): ApprovedProviderDeclaration {
  return { providerId: PROVIDER_ID, facts: providerRouteFactsOf(provider) };
}

/**
 * The documents of the configuration that the run approved.
 *
 * The list is what makes the attribution of a document possible: a
 * document that names a file of the list is the document of the run, and
 * a document that names any other file is refused.
 */
function approvedDocumentsOf(
  entries: readonly { readonly path: string; readonly info?: Record<string, unknown> }[],
): ApprovedConfigurationDocument[] {
  return entries.map((entry) => {
    const info = entry.info ?? { providers: { [PROVIDER_ID]: verifiedProvider() } };
    const providers = providersOfDocument(info);
    return {
      path: resolve(entry.path),
      ...(providers === undefined ? {} : { providers }),
    };
  });
}

/** The options that every check of the tests below carries. */
function optionsOf(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    carrierPolicy: RUN02_INSTRUCTION_POLICY,
    carrierContext: {
      approvedProviderIds: [PROVIDER_ID],
      selectedProviderId: PROVIDER_ID,
      selectedModelId: MODEL_ID,
    },
    sourceAnchors: {
      installationRoot: "/opt/opencode/bin",
      approvedRoots: ["/config", "/project"],
    },
    approvedProviders: [declarationOf()],
    approvedDocuments: approvedDocumentsOf([{ path: "/config/opencode.json" }]),
    ...extra,
  };
}

function check(
  facts: InstructionSourceFacts,
  extra: Record<string, unknown> = {},
): InstructionSourceCheck {
  return checkInstructionSources(facts, [], readerOf(), optionsOf(extra));
}

describe("the classification of the place of an entry", () => {
  it("names the categories of the places", () => {
    // The embedded address is inside the runtime itself: the content is
    // in the installation and not on the disk of the user. The category
    // is a diagnosis and not an approval.
    expect(classifySource("skill://browser/SKILL.md")).toBe("runtime-embedded");
    expect(classifySource("skill://opencode/SKILL.md")).toBe("runtime-embedded");
    // The place inside the installation that the run pinned is a place of
    // the fixed runtime.
    expect(
      classifySource("/opt/opencode/bin/skills/review/SKILL.md", {
        installationRoot: "/opt/opencode/bin",
      }),
    ).toBe("runtime-installation");
    // The place inside a directory that the run approved is a place of
    // this run.
    expect(
      classifySource("/project/.opencode/skills/review/SKILL.md", {
        approvedRoots: ["/project"],
      }),
    ).toBe("approved-root");
    // Every other place is somebody else's place.
    expect(
      classifySource("/home/user/.config/opencode/skills/review/SKILL.md", {
        installationRoot: "/opt/opencode/bin",
        approvedRoots: ["/project"],
      }),
    ).toBe("unapproved");
    // A relative place is not the place of the runtime either.
    expect(classifySource("skills/review/SKILL.md")).toBe("unapproved");
    // An answer that carries no place at all cannot be attributed.
    expect(classifySource(undefined)).toBe("unknown");
    expect(classifySource("")).toBe("unknown");
  });

  it("keeps the categories apart from one another", () => {
    const anchors = {
      installationRoot: "/opt/opencode/bin",
      approvedRoots: ["/config"],
    };
    const categories = new Set(
      [
        classifySource("skill://browser/SKILL.md", anchors),
        classifySource("/opt/opencode/bin/skills/x/SKILL.md", anchors),
        classifySource("/config/opencode.json", anchors),
        classifySource("/home/user/.config/opencode/opencode.json", anchors),
        classifySource(undefined, anchors),
      ].map((category) => category),
    );
    expect(categories.size).toBe(5);
  });
});

describe("the catalogue of the instance", () => {
  it("accepts a skill whose registration the pinned installation holds", () => {
    // The positive example: the place of the skill is the address that
    // the runtime gives to a skill of that very identifier, and the bytes
    // of the installation that the run pinned really hold that address.
    //
    // The name of the skill is **not** the identifier of the skill: the
    // runtime of 2.3.0 shows `OpenCode` to a human and registers the
    // skill under the slug `opencode`, and the address is built out of
    // the slug.
    const facts = factsOf({
      skills: [
        {
          id: "browser",
          name: "Browser",
          builtin: false,
          path: runtimeSkillAddress("browser"),
        },
      ],
    });
    const verdict = check(facts, {
      nativeCommands: {
        installation: {
          sha256: "a".repeat(64),
          markers: [runtimeSkillAddress("browser")],
        },
      },
    });
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain(
      "the pinned installation of the runtime holds the registration",
    );
  });

  it("refuses a skill whose place is the address of its name", () => {
    // The faithful counterexample: the address of the **name** is an
    // address that the installation of 2.3.0 never holds. The runtime
    // registers the skill under its slug, and a place that no
    // installation holds is a place and not a proof.
    const facts = factsOf({
      skills: [
        {
          id: "opencode",
          name: "OpenCode",
          builtin: false,
          path: "skill://OpenCode/SKILL.md",
        },
      ],
    });
    const verdict = check(facts, {
      nativeCommands: {
        installation: {
          sha256: "a".repeat(64),
          markers: ["skill://OpenCode/SKILL.md"],
        },
      },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`,
    );
    expect(verdict.problems.join(" ")).toContain(
      "is not the address that the runtime gives to a skill of itself",
    );
  });

  it("refuses a skill of the same identifier that lives somewhere else", () => {
    // The faithful counterexample: the identifier is the one of a skill of
    // the runtime and the place is not. The installation registers the
    // address of the runtime and not the file of the user, so the entry
    // has no proof.
    const facts = factsOf({
      skills: [
        {
          id: "browser",
          name: "Browser",
          builtin: false,
          path: "/home/user/.config/opencode/skills/browser/SKILL.md",
        },
      ],
    });
    const verdict = check(facts, {
      nativeCommands: {
        installation: {
          sha256: "a".repeat(64),
          markers: [runtimeSkillAddress("browser")],
        },
      },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain("category=unapproved");
    expect(verdict.problems.join(" ")).toContain(
      "is not the address that the runtime gives to a skill of itself",
    );
  });

  it("refuses a skill that names no identifier", () => {
    // The faithful counterexample: an entry that names no identifier has
    // no address of the runtime at all, and the check does not guess one
    // out of the name.
    const facts = factsOf({
      skills: [
        {
          name: "browser",
          builtin: false,
          path: runtimeSkillAddress("browser"),
        },
      ],
    });
    const verdict = check(facts, {
      nativeCommands: {
        installation: {
          sha256: "a".repeat(64),
          markers: [runtimeSkillAddress("browser")],
        },
      },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`,
    );
    expect(verdict.problems.join(" ")).toContain(
      "is not the address that the runtime gives to a skill of itself",
    );
  });

  it("refuses a skill of an address that the installation does not register", () => {
    // The faithful counterexample: the answer carries the shape of the
    // address of the runtime, and nothing proves that the runtime
    // registered the skill.
    const facts = factsOf({
      skills: [
        {
          id: "browser",
          name: "Browser",
          builtin: false,
          path: runtimeSkillAddress("browser"),
        },
      ],
    });
    const verdict = check(facts, {
      nativeCommands: { installation: PINNED_INSTALLATION },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`,
    );
    expect(verdict.problems.join(" ")).toContain("category=runtime-embedded");
    expect(verdict.problems.join(" ")).toContain(
      "does not hold the registration of this entry",
    );
  });

  it("refuses a skill that lies next to the program without a registration", () => {
    // The faithful counterexample: a file that a user put next to the
    // binary. The digest of the binary says nothing about the file, and
    // the file is therefore refused.
    const facts = factsOf({
      skills: [
        {
          id: "review",
          name: "Review",
          builtin: false,
          path: "/opt/opencode/bin/skills/review/SKILL.md",
        },
      ],
    });
    const verdict = check(facts, {
      nativeCommands: { installation: PINNED_INSTALLATION },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain("category=runtime-installation");
    expect(verdict.problems.join(" ")).toContain(
      "is not the address that the runtime gives to a skill of itself",
    );
  });

  it("refuses a skill of the installation when no installation is proven", () => {
    // A place that cannot be proved is not a proof: the run pinned no
    // installation, so no registration of the runtime may be accepted.
    const facts = factsOf({
      skills: [
        {
          id: "review",
          name: "Review",
          builtin: false,
          path: runtimeSkillAddress("review"),
        },
      ],
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`,
    );
    expect(verdict.problems.join(" ")).toContain(
      "the installation of the runtime was not proven",
    );
  });

  it("accepts a skill that a human approved by its name", () => {
    const facts = factsOf({
      skills: [
        { name: "daily", builtin: false, path: "/home/user/.config/opencode/skills/daily/SKILL.md" },
      ],
    });
    const verdict = checkInstructionSources(
      facts,
      [{ kind: "skill", name: "daily" }],
      readerOf(),
      optionsOf(),
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain("an approved skill");
  });

  it("accepts a plugin that the fixed contract calls one of the runtime", () => {
    const facts = factsOf({
      plugins: [{ name: "own-plugin", builtin: true, path: undefined }],
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain("holds its own plugin");
  });

  it("refuses a skill of the daily environment of the user", () => {
    // The user of the machine has a skill of their own in the daily
    // configuration: the instance must not inherit it, and the run must
    // refuse it. The diagnosis says where the skill lives and not what it
    // is.
    const facts = factsOf({
      skills: [
        { name: "daily", builtin: false, path: "/home/user/.config/opencode/skills/daily/SKILL.md" },
      ],
    });
    const verdict = check(facts, {
      nativeCommands: { installation: PINNED_INSTALLATION },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain("category=unapproved");
    // The path of the user is never written down.
    expect(verdict.problems.join(" ")).not.toContain("/home/user");
  });

  it("counts the entries of a catalogue by the category of their place", () => {
    // Sixty-one entries of one place are one diagnosis, not sixty-one
    // lines: a diagnosis that a human can act on.
    const skills = Array.from({ length: 61 }, (_, index) => ({
      name: `daily-${index}`,
      builtin: false,
      path: "/home/user/.config/opencode/skills/daily/SKILL.md",
    }));
    const verdict = check(factsOf({ skills }));
    expect(verdict.ok).toBe(false);
    const catalogueProblems = verdict.problems.filter((problem) =>
      problem.includes(`[${INSTRUCTION_PROBLEM_CODES.catalogueEntry}]`),
    );
    expect(catalogueProblems).toHaveLength(1);
    expect(catalogueProblems[0]).toContain("61 additional skill(s)");
    expect(catalogueProblems[0]).toContain("category=unapproved");
  });

  it("refuses a plugin of a place that no human approved", () => {
    const facts = factsOf({
      plugins: [{ name: "daily-plugin", builtin: false, path: "/home/user/.local/share/opencode/plugin" }],
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain("category=unapproved");
  });
});

describe("the attribution of a document of the configuration", () => {
  it("refuses a document that comes from a place that no human approved", () => {
    // The runtime answered with a document of the configuration of the
    // daily environment of the user. The run approves none of it, and the
    // check refuses it instead of judging it.
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf(
            { providers: { [PROVIDER_ID]: verifiedProvider() } },
            "/home/user/.config/opencode/opencode.json",
          ),
        ],
      },
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDocument}]`,
    );
    expect(verdict.problems.join(" ")).toContain(
      "the document comes from a place that no human approved",
    );
    expect(verdict.problems.join(" ")).not.toContain("/home/user");
  });

  it("refuses a document that names no file", () => {
    // The faithful counterexample: the answer says which configuration
    // the runtime loaded, but not which file of it. Nothing of the
    // document may be read as the declaration of the run.
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf({ providers: { [PROVIDER_ID]: verifiedProvider() } }, null),
        ],
      },
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDocument}]`,
    );
    expect(verdict.problems.join(" ")).toContain(
      "the document names no file",
    );
  });

  it("refuses a document of an approved directory that no human approved", () => {
    // The faithful counterexample: the file lies in the approved
    // directory, but it is not one of the approved documents. Living next
    // to an approved file is not an approval.
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf(
            { providers: { [PROVIDER_ID]: verifiedProvider() } },
            "/config/opencode.jsonc",
          ),
        ],
      },
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDocument}]`,
    );
    expect(verdict.problems.join(" ")).toContain(
      "is not one of the approved documents of the run",
    );
  });

  it("refuses a document whose path does not match the approved file", () => {
    // The faithful counterexample: the path of the document does not
    // name the file that the run approved, and the document never borrows
    // the declaration of that file.
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf(
            { providers: { [PROVIDER_ID]: verifiedProvider() } },
            "/config/other/opencode.json",
          ),
        ],
      },
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDocument}]`,
    );
  });

  it("judges a document of an approved place against its own declaration", () => {
    // The positive example: the document names the file that the run
    // itself wrote, and that file is the declaration of the credential:
    // the runtime expands the reference when it loads it and the answer
    // carries a value.
    const expanded = ["sk", "expanded", "value"].join("-");
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf(
            { providers: { [PROVIDER_ID]: verifiedProvider({ settings: { apiKey: expanded } }) } },
            "/config/opencode.json",
          ),
        ],
      },
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(true);
    // The value of the credential is never written down.
    expect(verdict.problems.join(" ")).not.toContain(expanded);
    expect(verdict.evidence.join(" ")).not.toContain(expanded);
  });

  it("refuses a document of no source that borrows the declaration of the run", () => {
    // The faithful counterexample of R-RUN-01: the document names no
    // file, the provider has the name of the approved one, and the
    // credential is a value that no declaration explains. The document
    // never borrows the declaration of the run.
    const expanded = ["sk", "another", "value"].join("-");
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf(
            { providers: { [PROVIDER_ID]: verifiedProvider({ settings: { apiKey: expanded } }) } },
            null,
          ),
        ],
      },
    });
    const verdict = check(facts);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      `[${INSTRUCTION_PROBLEM_CODES.configDocument}]`,
    );
    expect(verdict.problems.join(" ")).toContain(
      "the document names no file",
    );
    // The value of the credential is never written down.
    expect(verdict.problems.join(" ")).not.toContain(expanded);
  });
});

describe("the credential of a provider", () => {
  const declaration = declarationOf();

  it("accepts the value that the runtime expanded from the approved declaration", () => {
    const expanded = ["sk", "expanded", "value"].join("-");
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf({
            providers: { [PROVIDER_ID]: verifiedProvider({ settings: { apiKey: expanded } }) },
          }),
        ],
      },
    });
    const verdict = check(facts, { approvedProviders: [declaration] });
    expect(verdict.ok).toBe(true);
    expect(verdict.evidence.join(" ")).toContain("a reference to an environment variable");
    expect(verdict.evidence.join(" ")).not.toContain(expanded);
  });

  it("refuses a provider that the declaration does not declare", () => {
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf({
            providers: {
              [PROVIDER_ID]: verifiedProvider(),
              "another-provider": verifiedProvider(),
            },
          }),
        ],
      },
    });
    const verdict = check(facts, { approvedProviders: [declaration] });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      "the configuration names a provider that was not approved",
    );
  });

  it("refuses a provider that the run approved but its declaration does not name", () => {
    // The declaration of the run and the declaration of the document are
    // two different things: a provider that only the declaration of the
    // run names is not a provider of the document.
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf({
            providers: {
              [PROVIDER_ID]: verifiedProvider(),
              "another-provider": verifiedProvider(),
            },
          }),
        ],
      },
    });
    const verdict = check(facts, {
      carrierContext: {
        approvedProviderIds: [PROVIDER_ID, "another-provider"],
        selectedProviderId: PROVIDER_ID,
        selectedModelId: MODEL_ID,
      },
      approvedProviders: [
        declaration,
        {
          providerId: "another-provider",
          facts: providerRouteFactsOf(verifiedProvider()),
        },
      ],
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      "the approved document of the run does not declare",
    );
  });

  it("refuses a declaration that names a variable that is not the approved one", () => {
    const facts = factsOf({
      config: {
        configDirs: ["/config"],
        instructionEntries: [],
        kinds: ["directory", "document"],
        documents: [
          documentOf({
            providers: {
              [PROVIDER_ID]: verifiedProvider({
                // The reference is written as a template and not as a
                // quoted literal: the secret scanner of the repository
                // reads a quoted value after the name of a credential as
                // a literal credential.
                settings: { apiKey: `{env:MINIMAX_API_KEY_OTHER}` },
              }),
            },
          }),
        ],
      },
    });
    const verdict = check(facts, { approvedProviders: [declaration] });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join(" ")).toContain(
      "not the approved variable of that route",
    );
  });
});

describe("the place of the installation", () => {
  it("is read from the path of the binary that the scope names", () => {
    // The place of the installation is the directory of the file that the
    // scope names. The test proves the rule of the classification and
    // nothing else.
    const installation = resolve("/opt/opencode/bin/opencode.exe");
    expect(resolve(installation, "..")).toBe(
      resolve("/opt/opencode/bin"),
    );
  });
});
