import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_ENVELOPE_LENGTH, MAX_RUN_ENVELOPE_LENGTH } from "../src/protocol";
import { MAX_TASK_INPUT_LENGTH, MAX_TASK_SENTENCE_LENGTH } from "../src/task-contract";

/**
 * The drift of the interface.
 *
 * The interface of MAEF lives in two places: the contracts of the root
 * (`schemas/`) and the code. The rules of the interface are written **once**
 * there. A prompt that repeats a rule of the interface is a **second source
 * of the truth**, and the second source is the one that goes stale: nobody
 * reads it when the contract changes, and the role that receives it acts on
 * the old number.
 *
 * Two directions are checked here.
 *
 * 1. **No prompt repeats a limit of the interface.** The files below are
 *    the texts that reach a model: the templates of a round, the norms of
 *    the roles, the grant of a round, and the code that renders a message
 *    to a role (the note of a repair, the reading of the stage). A limit
 *    that lives in the interface belongs to the contract and to the code
 *    that reads it; a prompt may only **name** it.
 *
 * 2. **The readable book of the interface knows every interface.** The
 *    routes of the control API, the public methods of the core, of the
 *    service, of the port and of the adapter, and every contract of the
 *    root: each of them has to be named in `docs/interfaces.md`. A new
 *    interface that nobody wrote down is an interface nobody can call.
 *
 * The check reads the code of the repository, so it does not go stale by
 * itself: it fails on the next change, not on the next review.
 */

/** The readable book of the interface. */
const BOOK = "docs/interfaces.md";

/** The readable book of the plan: the stages of the framework. */
const ROADMAP = "docs/roadmap.md";

/**
 * The limits of the interface, and the number each of them has.
 *
 * The numbers are the ones the code uses. A prompt that writes one of them
 * down has a second source of the truth, and that is what this list
 * forbids. The limits are written as they are written in the code, so
 * that the strings and the constants agree.
 */
const LIMITS: readonly { readonly name: string; readonly values: readonly string[] }[] = [
  { name: "the target of the length of an instruction", values: ["4000"] },
  { name: "the maximum of the length of an instruction", values: ["5200"] },
  { name: "the maximum of the task input", values: ["20000"] },
  { name: "the maximum of one message of the host", values: ["80638"] },
  { name: "the maximum of one round of the host", values: ["508009"] },
];

/**
 * The texts that reach a model.
 *
 * The `.ts` files are the code that renders a message to a role: only the
 * **string literals** of those files are read, because a comment is not
 * delivered to anybody.
 */
const PROMPT_SOURCES: readonly string[] = [
  "templates/rounds/morgan-led-instructions.md",
  "templates/rounds/morgan-led-task.md",
  "templates/rounds/standing-grants.json",
  "templates/rounds/standing-grants-maef.json",
  "policies/coding-team.json",
  "policies/build-assistant.md",
  "packages/maef-orchestrator/src/service.ts",
  "packages/maef-orchestrator/src/task-contract.ts",
  "packages/maef-orchestrator/src/stage-reading.ts",
  "packages/maef-orchestrator/src/protocol.ts",
  "packages/maef-orchestrator/src/dispatch-scope.ts",
  "packages/maef-orchestrator/src/contracts.ts",
  "packages/maef-orchestrator/src/baseline.ts",
  "packages/maef-orchestrator/src/answer-shape.ts",
  "packages/maef-orchestrator/src/authorization-files.ts",
];

/** The string literals of a source file, without the comments. */
function literalsOf(path: string): string {
  const source = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const literal = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
  return [...source.matchAll(literal)].map((match) => match[0]).join("\n");
}

/** The text of a source: the whole file for a text, the literals for the code. */
function deliveredTextOf(path: string): string {
  return path.endsWith(".ts") ? literalsOf(path) : readFileSync(path, "utf8");
}

describe("the interface does not drift", () => {
  it("no prompt repeats a limit of the interface", () => {
    const offenders: string[] = [];
    for (const source of PROMPT_SOURCES) {
      const text = deliveredTextOf(source);
      for (const limit of LIMITS) {
        for (const value of limit.values) {
          if (!text.includes(value)) continue;
          offenders.push(
            `${source} writes ${limit.name} (${value}) down instead of naming the contract`,
          );
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the book of the interface names every route of the control API", () => {
    const book = readFileSync(BOOK, "utf8");
    const source = readFileSync("packages/maef-core/src/http.ts", "utf8");
    const routes = [...source.matchAll(/this\.fastify\.(get|post|put|delete)\(\s*"([^"]+)"/g)].map(
      (match) => `${(match[1] ?? "").toUpperCase()} ${(match[2] ?? "").replace(/:([A-Za-z]+)/g, "{$1}")}`,
    );
    expect(routes.length).toBeGreaterThanOrEqual(9);
    const missing = routes.filter((route) => !book.includes(route));
    expect(missing).toEqual([]);
  });

  it("the book of the interface names every public method of the core", () => {
    const book = readFileSync(BOOK, "utf8");
    const source = readFileSync("packages/maef-core/src/core.ts", "utf8");
    const body = source.slice(source.indexOf("export class Core"));
    const methods = [...body.matchAll(/^  (?:async )?([a-zA-Z]\w*)\(/gm)].map((match) => match[1] ?? "");
    expect(methods.length).toBeGreaterThanOrEqual(10);
    const missing = methods.filter((method) => method !== "constructor" && !book.includes(method));
    expect(missing).toEqual([]);
  });

  it("the book of the interface names every public method of the service", () => {
    const book = readFileSync(BOOK, "utf8");
    const source = readFileSync("packages/maef-orchestrator/src/service.ts", "utf8");
    const body = source.slice(source.indexOf("export class WorkLoopService"));
    const methods = [...body.matchAll(/^  (?:async )?([a-zA-Z]\w*)\(/gm)].map((match) => match[1] ?? "");
    expect(methods.length).toBeGreaterThanOrEqual(10);
    const missing = methods.filter((method) => !book.includes(method));
    expect(missing).toEqual([]);
  });

  it("the book of the interface names every method of the port and of the adapter", () => {
    const book = readFileSync(BOOK, "utf8");
    const port = readFileSync("packages/maef-orchestrator/src/port.ts", "utf8");
    const portBody = port.slice(port.indexOf("export interface WorkLoopPort"));
    const portMethods = [...portBody.matchAll(/^  (?:readonly )?([a-zA-Z]\w*)\(/gm)].map(
      (match) => match[1],
    );
    expect(portMethods.length).toBeGreaterThanOrEqual(4);
    const types = readFileSync("packages/maef-core/src/types.ts", "utf8");
    const adapterBody = types.slice(types.indexOf("export interface SessionAdapter"));
    const adapterMethods = [...adapterBody.matchAll(/^  (?:readonly )?([a-zA-Z]\w*)\(/gm)].map(
      (match) => match[1],
    );
    expect(adapterMethods.length).toBeGreaterThanOrEqual(4);
    const missing = [...portMethods, ...adapterMethods].filter(
      (method) => !book.includes(method ?? ""),
    );
    expect(missing).toEqual([]);
  });

  it("the book of the interface names every contract of the root", () => {
    const book = readFileSync(BOOK, "utf8");
    const contracts = readdirSync("schemas")
      .filter((name) => name.endsWith(".schema.json"))
      .map((name) => name.replace(/\.schema\.json$/, ""));
    expect(contracts.length).toBeGreaterThanOrEqual(17);
    const missing = contracts.filter((name) => !book.includes(name));
    expect(missing).toEqual([]);
  });

  it("the book of the interface quotes the limits the code uses", () => {
    const book = readFileSync(BOOK, "utf8");
    const group = (value: number): string => value.toLocaleString("en-US");
    expect(book).toContain(group(MAX_TASK_INPUT_LENGTH));
    expect(book).toContain(String(MAX_TASK_SENTENCE_LENGTH));
    expect(book).toContain(group(MAX_ENVELOPE_LENGTH));
    expect(book).toContain(group(MAX_RUN_ENVELOPE_LENGTH));
    const intent = JSON.parse(
      readFileSync("schemas/work-loop-intent.schema.json", "utf8"),
    ) as { properties: { instruction: { maxLength: number } } };
    expect(book).toContain(String(intent.properties.instruction.maxLength));
  });

  it("the book of the plan knows every card of the ledger", () => {
    const book = readFileSync(ROADMAP, "utf8");
    const ledger = JSON.parse(readFileSync(".sop/tasks.json", "utf8")) as {
      tasks: { id: string }[];
    };
    expect(ledger.tasks.length).toBeGreaterThanOrEqual(101);
    const missing = ledger.tasks.map((task) => task.id).filter((id) => !book.includes(id));
    expect(missing).toEqual([]);
  });
});
