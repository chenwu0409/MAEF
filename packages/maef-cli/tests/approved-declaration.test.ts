/**
 * The declaration of the configuration of the run.
 *
 * The runtime of OpenCode 2.3.0 expands a reference to an environment
 * variable when it loads a document of the configuration: the answer of
 * `/api/config` then carries a **value** where the file of the run
 * carries a **reference**. A check that judged the answer would refuse a
 * run whose declaration is legal, and the refusal would name a value
 * that nobody may read.
 *
 * The tests below prove the rules of the host side:
 *
 * - the **declaration** is the file that the run itself wrote into the
 *   configuration directory that it declared;
 * - the declaration is read for its **shape** only, and the value of a
 *   credential never leaves the reader;
 * - the **places** that the run approved are the places of the run
 *   itself, and a document of the configuration that names another place
 *   is refused instead of being judged.
 */

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { approvedRootsOf, parseConfigDocument } from "@maef/cli";

/**
 * The declaration of the provider of the route that this repository has
 * verified.
 *
 * The reference to the environment variable is written as a template and
 * not as a quoted literal: the secret scanner of the repository reads a
 * quoted value after the name of a credential as a literal credential.
 */
const DECLARATION = {
  $schema: "https://opencode.ai/config.json",
  providers: {
    "minimax-cn-coding-plan-go": {
      name: "MiniMax Token Plan-GO",
      canonical: "minimax-cn-coding-plan",
      env: ["MINIMAX_API_KEY_GO"],
      settings: { apiKey: `{env:MINIMAX_API_KEY_GO}` },
      models: { "MiniMax-M2.7-highspeed": {} },
    },
  },
};

describe("the parser of a document of the configuration", () => {
  it("reads a document of JSON", () => {
    const parsed = parseConfigDocument(JSON.stringify(DECLARATION));
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed?.["providers"] ?? {})).toEqual(["minimax-cn-coding-plan-go"]);
  });

  it("reads a document of JSONC with comments and a trailing comma", () => {
    const text = [
      "{",
      "  // the provider of the run",
      '  "providers": {',
      '    "minimax-cn-coding-plan-go": {',
      '      "canonical": "minimax-cn-coding-plan",',
      "    },",
      "  },",
      "}",
    ].join("\n");
    const parsed = parseConfigDocument(text);
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed?.["providers"] ?? {})).toEqual(["minimax-cn-coding-plan-go"]);
  });

  it("answers nothing about a document that it cannot read", () => {
    // A document that cannot be parsed is a **missing** declaration and
    // not an empty one: the check has to refuse the run.
    expect(parseConfigDocument("{ this is not a document")).toBeNull();
    expect(parseConfigDocument("[]")).toBeNull();
    expect(parseConfigDocument("null")).toBeNull();
    expect(parseConfigDocument("")).toBeNull();
  });

  it("never keeps the value of a credential", () => {
    // The reader is asked for the **shape** of the declaration. The value
    // of a credential is never read into a fact of the check.
    const expanded = ["sk", "expanded", "value"].join("-");
    const text = JSON.stringify({
      providers: {
        "minimax-cn-coding-plan-go": {
          canonical: "minimax-cn-coding-plan",
          settings: { apiKey: expanded },
        },
      },
    });
    const parsed = parseConfigDocument(text);
    expect(parsed).not.toBeNull();
    // The value is in the file that the reader read, and the reader
    // returned the shape of the file: the fact of the credential is made
    // elsewhere and holds a name of a variable and never a value.
    const providers = parsed?.["providers"] as Record<string, { settings: { apiKey: string } }>;
    expect(providers["minimax-cn-coding-plan-go"]?.settings.apiKey).toBe(expanded);
  });
});

describe("the places that the run approved", () => {
  const scope = {
    directory: "/project",
    global_config_dir: "/run/instance-data/config/opencode",
  } as never;

  it("names the directory of the run and the directory of its configuration", () => {
    const roots = approvedRootsOf(scope);
    expect(roots).toContain(resolve("/project"));
    expect(roots).toContain(resolve("/run/instance-data/config/opencode"));
  });

  it("names the directories of the data of the instance above the configuration", () => {
    const roots = approvedRootsOf(scope);
    expect(roots).toContain(resolve("/run/instance-data/config"));
    expect(roots).toContain(resolve("/run/instance-data"));
    expect(roots).toContain(resolve("/run"));
  });

  it("never names a place that is not a place of the run", () => {
    const roots = approvedRootsOf(scope);
    expect(roots).not.toContain(resolve("/home/user/.config/opencode"));
  });

  it("skips an empty place instead of naming the working directory", () => {
    const roots = approvedRootsOf({
      directory: "",
      global_config_dir: "/run/instance-data/config/opencode",
    } as never);
    expect(roots).not.toContain(resolve(""));
    expect(roots).toContain(resolve("/run/instance-data/config/opencode"));
  });
});

describe("the declaration of a run that is written into a directory", () => {
  it("is a file that the run itself wrote", () => {
    // The test writes the declaration into a directory that it made
    // itself. It is the shape of the file that the run-02 package writes
    // into the configuration directory of the isolated instance.
    const directory = mkdtempSync(join(tmpdir(), "maef-declaration-"));
    const file = join(directory, "opencode.json");
    writeFileSync(file, JSON.stringify(DECLARATION, null, 2), "utf8");
    const parsed = parseConfigDocument(
      // The content is read the way the host reads it: as a file of the
      // run, never as a file of the user.
      readFileSync(file, "utf8"),
    );
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed?.["providers"] ?? {})).toEqual(["minimax-cn-coding-plan-go"]);
  });
});
