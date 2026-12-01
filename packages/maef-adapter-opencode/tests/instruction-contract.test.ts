/**
 * The reads of the instruction sources, as the fixed contract of 2.3.0 states them.
 *
 * The tests below feed the gateway with answers that are shaped like the
 * answers of the fixed client of OpenCode 2.3.0 and they read what the
 * gateway makes of them. The fetch is an answer in memory: no socket is
 * opened, no instance is started and no model is called.
 *
 * The point of the tests is the contract itself:
 *
 * - an answer that the fixed contract allows has to be read;
 * - an answer that the fixed contract does not allow has to be refused,
 *   and a shape that the adapter made up itself has to be refused as well;
 * - every new read has to be bound to the directory of the team.
 */

import { afterEach, describe, expect, it } from "vitest";
import { NativeTeamGateway } from "@maef/adapter-opencode";

/** The address of the instance; it is never called. */
const BASE_URL = "http://127.0.0.1:4096";

/** The directory of the team. */
const DIRECTORY = "F:/projects/team";

/** The real fetch, restored after every test. */
const realFetch = globalThis.fetch;

/** The answers of the instance, by the path of the request. */
type Answers = Readonly<Record<string, unknown>>;

/**
 * The fetch that answers in memory.
 *
 * Every request is written down, so that a test can read the query that
 * the adapter carried.
 */
function fetchOf(answers: Answers, seen: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === "string" ? input : input.toString();
    seen.push(url);
    const path = new URL(url).pathname;
    const body = answers[path];
    if (body === undefined) {
      return new Response(JSON.stringify({ error: { message: "no such endpoint" } }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

/** The gateway that talks to the answers in memory. */
function gatewayOf(answers: Answers, seen: string[] = []): NativeTeamGateway {
  globalThis.fetch = fetchOf(answers, seen);
  return new NativeTeamGateway({ baseUrl: BASE_URL });
}

/** The plugin of the fixed contract, built in the shape of the contract. */
function pluginOf(
  id: string | undefined,
  source: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...(id === undefined ? {} : { id }),
    source,
    features: {},
    state: { status: "active" },
  };
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("the configuration of the instance", () => {
  it("reads the entries of the configuration of the fixed contract", async () => {
    // The fixed contract answers the configuration with the list of the
    // entries of the configuration itself.
    const seen: string[] = [];
    const gateway = gatewayOf(
      {
        "/api/config": [
          { type: "directory", path: "F:/config" },
          {
            type: "document",
            path: "F:/config/opencode.json",
            info: { instructions: ["F:/config/notes.md"] },
          },
        ],
      },
      seen,
    );
    const config = await gateway.config(DIRECTORY);
    expect(config.configDirs).toEqual(["F:/config"]);
    expect(config.instructionEntries).toEqual(["F:/config/notes.md"]);
    expect(config.kinds).toEqual(["directory", "document"]);
    // The read is bound to the directory of the team.
    expect(seen[0]).toContain("location[directory]=");
    expect(decodeURIComponent(seen[0]!)).toContain(
      `location[directory]=${DIRECTORY}`,
    );
  });

  it("refuses the shape that the adapter made up itself", async () => {
    // The answer of the previous implementation was an object with a
    // field `configDir` in it. The contract has no such field and the
    // answer is not an object at all.
    const gateway = gatewayOf({
      "/api/config": { data: { configDir: "F:/config", instructions: [] } },
    });
    await expect(gateway.config(DIRECTORY)).rejects.toThrow(/not a list of entries/);
  });

  it("refuses a directory entry of the configuration that names no path", async () => {
    const gateway = gatewayOf({ "/api/config": [{ type: "directory" }] });
    await expect(gateway.config(DIRECTORY)).rejects.toThrow(/names no path/);
  });

  it("refuses an entry of the configuration of a kind that it does not know", async () => {
    const gateway = gatewayOf({ "/api/config": [{ type: "section", path: "F:/x" }] });
    await expect(gateway.config(DIRECTORY)).rejects.toThrow(/of a kind that this adapter does not understand/);
  });

  it("refuses an instruction of the configuration that names nothing", async () => {
    const gateway = gatewayOf({
      "/api/config": [{ type: "document", info: { instructions: [""] } }],
    });
    await expect(gateway.config(DIRECTORY)).rejects.toThrow(/names nothing/);
  });
});

describe("the plugins of the instance", () => {
  it("reads a plugin of the fixed contract and knows the one of the runtime itself", async () => {
    const gateway = gatewayOf({
      "/api/plugin": {
        location: { directory: DIRECTORY },
        data: [
          pluginOf("core-plugin", { type: "builtin" }),
          pluginOf("extra-plugin", { type: "package", target: "extra-plugin@1.0.0" }),
        ],
      },
    });
    const plugins = await gateway.plugins(DIRECTORY);
    expect(plugins).toEqual([
      { name: "core-plugin", builtin: true },
      { name: "extra-plugin", builtin: false },
    ]);
  });

  it("refuses a plugin whose source names nothing", async () => {
    const gateway = gatewayOf({
      "/api/plugin": {
        location: { directory: DIRECTORY },
        data: [{ id: "extra-plugin", features: {}, state: { status: "active" } }],
      },
    });
    await expect(gateway.plugins(DIRECTORY)).rejects.toThrow(/names no source/);
  });

  it("refuses a plugin whose source is of a kind that the contract does not name", async () => {
    const gateway = gatewayOf({
      "/api/plugin": {
        location: { directory: DIRECTORY },
        data: [pluginOf("extra-plugin", { type: "unknown" })],
      },
    });
    await expect(gateway.plugins(DIRECTORY)).rejects.toThrow(/of a kind that this adapter does not understand/);
  });

  it("refuses the answer of a catalogue that is about another directory", async () => {
    const gateway = gatewayOf({
      "/api/plugin": {
        location: { directory: "F:/somewhere/else" },
        data: [],
      },
    });
    await expect(gateway.plugins(DIRECTORY)).rejects.toThrow(/not about the directory/);
  });

  it("refuses the answer of a catalogue that carries no location", async () => {
    const gateway = gatewayOf({ "/api/plugin": { data: [] } });
    await expect(gateway.plugins(DIRECTORY)).rejects.toThrow(/names no location/);
  });
});

describe("the commands and the skills of the instance", () => {
  it("reads the commands of the fixed contract", async () => {
    const gateway = gatewayOf({
      "/api/command": {
        location: { directory: DIRECTORY },
        data: [{ name: "review" }, { name: "ship", description: "ship it" }],
      },
    });
    // The contract of a command carries no source: no command is
    // proven to be one of the runtime itself. The description is part
    // of the contract and it is kept, because the fixed description of
    // a command is what tells one native command from another command
    // that carries the same name.
    expect(await gateway.commands(DIRECTORY)).toEqual([
      { name: "review", builtin: false },
      { name: "ship", builtin: false, description: "ship it" },
    ]);
  });

  it("refuses a command whose description is not a text", async () => {
    const gateway = gatewayOf({
      "/api/command": {
        location: { directory: DIRECTORY },
        data: [{ name: "review", description: 42 }],
      },
    });
    await expect(gateway.commands(DIRECTORY)).rejects.toThrow(/description is not a text/);
  });

  it("refuses a command that names nothing", async () => {
    const gateway = gatewayOf({
      "/api/command": { location: { directory: DIRECTORY }, data: [{ description: "x" }] },
    });
    await expect(gateway.commands(DIRECTORY)).rejects.toThrow(/names nothing/);
  });

  it("reads the skills of the fixed contract", async () => {
    const gateway = gatewayOf({
      "/api/skill": {
        location: { directory: DIRECTORY },
        data: [
          {
            id: "skill-review",
            name: "review",
            path: "F:/skills/review",
            content: "the content of the skill",
          },
        ],
      },
    });
    // The path of the skill is kept: it is the only metadata that the
    // contract of 2.3.0 gives for the source of a skill, and the check
    // has to be able to tell the skills of the installation of the
    // runtime from the skills of the daily environment of the user.
    //
    // The id is kept as well: the runtime builds the address of a skill
    // of itself out of that id and not out of the name.
    expect(await gateway.skills(DIRECTORY)).toEqual([
      { id: "skill-review", name: "review", builtin: false, path: "F:/skills/review" },
    ]);
  });

  it("refuses a skill that names no id", async () => {
    const gateway = gatewayOf({
      "/api/skill": {
        location: { directory: DIRECTORY },
        data: [{ name: "review", path: "F:/skills/review", content: "x" }],
      },
    });
    await expect(gateway.skills(DIRECTORY)).rejects.toThrow(/names no id/);
  });
});

describe("the instruction entries of a session", () => {
  it("reads the keys of the entries of the fixed contract", async () => {
    const gateway = gatewayOf({
      "/api/experimental/session/ses_1/instructions/entries": {
        data: [{ key: "first", value: "the text of the instruction" }],
      },
    });
    expect(await gateway.sessionInstructionEntries("ses_1")).toEqual(["first"]);
  });

  it("refuses the shape that the adapter made up itself", async () => {
    // The previous implementation asked every entry for a field `name`.
    // The contract of the entry is a key and a value.
    const gateway = gatewayOf({
      "/api/experimental/session/ses_1/instructions/entries": {
        data: [{ name: "first" }],
      },
    });
    await expect(gateway.sessionInstructionEntries("ses_1")).rejects.toThrow(/names nothing/);
  });
});
