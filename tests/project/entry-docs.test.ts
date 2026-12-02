import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRootInstructionFile } from "./root-instruction-file.js";

/**
 * The entry of the project, guarded.
 *
 * `docs/START-HERE.md` is the first file anybody (human or agent) reads when
 * taking this repository over. It answers: where the project stands, how each
 * interface is called, what the reader may and may not do, and where a change
 * has to land.
 *
 * A document that nobody reads is not an entry, and an entry that drifts from
 * the repository is worse than no entry at all: the person who follows it
 * works from a stale map. So the map is checked here against the filesystem,
 * and the pointers to it are checked against being overwritten.
 *
 * The numeric limits of the interface are deliberately **not** repeated in
 * the entry. They live in `docs/interfaces.md` and in the code. An entry that
 * copies them becomes a second source of truth, and the second source is the
 * one that goes stale.
 */

const ENTRY = "docs/START-HERE.md";
const PLAN = "docs/roadmap.md";
const BOOK = "docs/interfaces.md";

/** The limits of the interface. The entry must name the contract, not the number. */
const INTERFACE_LIMITS: readonly string[] = ["4000", "5200", "20000", "80638", "508009"];

/** The prefixes that make a backticked token a path in this repository. */
const PATH_PREFIXES: readonly string[] = [
  ".sop/",
  "docs/",
  "schemas",
  "policies/",
  "templates/",
  "packages/",
  "scripts/",
  "tests/",
];

function readText(path: string): string {
  return readFileSync(path, "utf8");
}

/** The body of one section of the entry, by its heading prefix. */
function sectionOf(entry: string, heading: string, nextHeading: string): string {
  const start = entry.indexOf(heading);
  if (start < 0) throw new Error(`the entry has no section "${heading}"`);
  const end = entry.indexOf(nextHeading, start);
  return end < 0 ? entry.slice(start) : entry.slice(start, end);
}

/** The backticked tokens of a text. */
function tokensOf(text: string): string[] {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1].trim());
}

/** The backticked tokens of the entry that name a path in this repository. */
function pathTokensOf(text: string): string[] {
  return tokensOf(text).filter(
    (token) => PATH_PREFIXES.some((prefix) => token === prefix || token.startsWith(prefix)),
  );
}

describe("the entry of the project", () => {
  it("exists and is the first thing it points the reader at", () => {
    expect(existsSync(ENTRY)).toBe(true);
    const entry = readText(ENTRY);
    expect(entry.length).toBeGreaterThan(2000);
    expect(entry).toContain(PLAN);
    expect(entry).toContain(BOOK);
  });

  it("points at the plan and the interface book of the project", () => {
    const entry = readText(ENTRY);
    expect(entry).toContain(PLAN);
    expect(entry).toContain(BOOK);
    expect(existsSync(PLAN)).toBe(true);
    expect(existsSync(BOOK)).toBe(true);
  });

  it("names the guards that keep the entry true", () => {
    const entry = readText(ENTRY);
    expect(entry).toContain("packages/maef-orchestrator/tests/interface-drift.test.ts");
    expect(entry).toContain("tests/project/entry-docs.test.ts");
    expect(existsSync("packages/maef-orchestrator/tests/interface-drift.test.ts")).toBe(true);
    expect(existsSync("tests/project/entry-docs.test.ts")).toBe(true);
  });

  it("every path of the document map exists in the repository", () => {
    const entry = readText(ENTRY);
    const map = sectionOf(entry, "## 二、", "## 三、");
    const paths = pathTokensOf(map);
    expect(paths.length).toBeGreaterThanOrEqual(30);
    const missing = paths.filter((path) => !existsSync(path.replace(/\/+$/, "")));
    expect(missing).toEqual([]);
    const notDirectories = paths
      .filter((path) => path.endsWith("/"))
      .filter((path) => !statSync(path.replace(/\/+$/, "")).isDirectory());
    expect(notDirectories).toEqual([]);
  });

  it("the document map knows every top level document and every directory of docs/", () => {
    const entry = readText(ENTRY);
    const map = sectionOf(entry, "## 二、", "## 三、");
    const entries = readdirSync("docs", { withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    const directories = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${entry.name}/`);
    expect(files.length).toBeGreaterThanOrEqual(20);
    expect(directories.length).toBeGreaterThanOrEqual(10);
    // A document has to be a **row of the map**, not a word somewhere in it.
    const unknownFiles = files.filter((name) => !map.includes(`| \`docs/${name}\` |`));
    const unknownDirectories = directories.filter((name) => !map.includes(`| \`docs/${name}\` |`));
    expect(unknownFiles).toEqual([]);
    expect(unknownDirectories).toEqual([]);
  });

  it("the top level entry points of the repository are not overwritten", () => {
    // While a round runs, the runner holds the root instruction file away.
    // The check reads the held copy in that case, and it says which of the
    // three states it is in: a missing file is not a crash.
    const verdict = readRootInstructionFile(".");
    expect(verdict.state).not.toBe("absent");
    expect(verdict.text).not.toBeNull();
    const agents = verdict.text!;
    const readme = readText("README.md");
    for (const pointer of [ENTRY, PLAN, BOOK]) {
      expect(agents).toContain(pointer);
      expect(readme).toContain(pointer);
    }
  });

  it("tells a held root instruction file apart from a missing one", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-held-"));
    const repo = join(root, "repo");
    const runtime = join(root, "runtime");
    mkdirSync(join(repo, "docs"), { recursive: true });
    // A round is running: the instruction file is held in the materials of
    // the round and it is not in the repository.
    const held = join(runtime, "projects", "synthetic", "runs", "synthetic-round", "materials", "held-instruction-file");
    mkdirSync(held, { recursive: true });
    writeFileSync(join(held, "AGENTS.md"), `# the instruction file\n\n${ENTRY}\n`, "utf8");
    const verdict = readRootInstructionFile(repo, [runtime]);
    expect(verdict.state).toBe("held_for_a_round");
    expect(verdict.text).toContain(ENTRY);
    // A repository that holds no instruction file at all is a different
    // state, and the check says so.
    const empty = readRootInstructionFile(repo, []);
    expect(empty.state).toBe("absent");
    expect(empty.text).toBeNull();
  });

  it("the entry does not repeat a numeric limit of the interface", () => {
    const entry = readText(ENTRY);
    const offenders = INTERFACE_LIMITS.filter((limit) => entry.includes(limit));
    expect(offenders).toEqual([]);
  });

  it("the entry states the three states of a status and the boundary of the reader", () => {
    const entry = readText(ENTRY);
    expect(entry).toContain("已交付并验证");
    expect(entry).toContain("真实轮次读数");
    expect(entry).toContain("人工验收");
    expect(entry).toContain("不代签");
    expect(entry).toContain("不做 Git 写入");
  });
});
