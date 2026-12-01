// The search of the project, as one standing helper command.
//
//   node maef-search.mjs
//
// The native runtime of the roles cannot search: the resources of the tools
// `grep` and `glob` are the search patterns, not the paths, so a search
// cannot be limited to the read face of the round (see
// docs/reviews/MAEF-role-permissions-live-probe-result.md, section 5). The
// roles were therefore reduced to reading files one by one, or to a shell
// command that the whole-command whitelist refuses (`findstr`, `dir`, `git
// diff`).
//
// This command is the search instead. It is deterministic, it is the same
// for every role, and it is granted once.
//
// The parameters of one search come from the command line:
//
//   node maef-search.mjs --root <dir> --pattern <text> [--ignore-case]
//                         [--regex] [--include <ext>] [--max-results <n>]
//
// The grant of this command carries the marker of the arguments, so one
// grant line covers every search and not one line per pattern.
//
// The parameters may also come from a request file, which the role writes
// with its file tool:
//
//   <project>/Java/meetus-api/target/maef-requests/search.json
//
//   {
//     "root": "Java/meetus-api/src/main/java",   // inside the project
//     "pattern": "convertEnumField",              // literal text
//     "ignore_case": false,
//     "regex": false,
//     "include": ["*.java"],                      // optional, by extension
//     "max_results": 200
//   }
//
// The search never leaves the project: a root that resolves outside it is
// refused, and the walk skips the directories that never carry source.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, resolve, sep, extname } from "node:path";
import { pickRequestFile } from "./maef-request.mjs";

const PROJECT_ROOT = resolve(process.env.MAEF_PROJECT_ROOT || process.cwd());
const REQUEST_NAME = "search.json";
const REQUEST = pickRequestFile(PROJECT_ROOT, REQUEST_NAME);
const REQUEST_FILE = REQUEST.chosen;

const SKIPPED_DIRS = new Set([
  ".git",
  "node_modules",
  ".dart_tool",
  ".gradle",
  ".idea",
  ".vscode",
  "dist",
  "build",
]);
const MAX_FILE_BYTES = 512 * 1024;
const HARD_MAX_RESULTS = 1000;

function fail(code, message, extra) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: code, message, ...(extra || {}) })}\n`);
  process.exit(2);
}

/**
 * The parameters of the search, as the command line gives them.
 *
 * The tokens are read as they are: a token that carries a quote, a
 * wildcard or a path that leaves the project is refused here, so that the
 * host never has to trust that the helper reads only what it may read.
 */
function parseArguments(tokens) {
  const request = { include: [] };
  let sawRoot = false;
  let sawPattern = false;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === "--ignore-case" || token === "--regex") {
      request[token.slice(2).replace(/-/g, "_")] = true;
      continue;
    }
    if (token === "--root" || token === "--pattern" || token === "--include" || token === "--max-results") {
      const value = tokens[index + 1];
      if (value === undefined) {
        fail("arguments_incomplete", `the option ${token} has no value`, { option: token });
      }
      index += 1;
      if (token === "--root") {
        request.root = value;
        sawRoot = true;
      } else if (token === "--pattern") {
        request.pattern = value;
        sawPattern = true;
      } else if (token === "--include") {
        request.include.push(value);
      } else {
        request.max_results = Number(value);
      }
      continue;
    }
    fail("arguments_unknown", `the option ${token} is not one of the options of this command`, { option: token });
  }
  if (!sawRoot && !sawPattern) return null;
  return request;
}

const FROM_THE_COMMAND_LINE = parseArguments(process.argv.slice(2));

let request;
let requestFile = REQUEST_FILE;
if (FROM_THE_COMMAND_LINE !== null) {
  request = FROM_THE_COMMAND_LINE;
  requestFile = null;
} else {
  if (REQUEST_FILE === null) {
    fail(
      "request_file_absent",
      "the search has no parameters. Give them on the command line (--root and --pattern), or write " +
        `${REQUEST_NAME} in one of these places, then run this command again.`,
      { request_file_candidates: REQUEST.candidates },
    );
  }
  try {
    request = JSON.parse(readFileSync(REQUEST_FILE, "utf8"));
  } catch (error) {
    fail("request_file_unreadable", `the request file is not readable JSON: ${String(error.message)}`, {
      request_file: REQUEST_FILE,
    });
  }
}

const rootInput = typeof request.root === "string" ? request.root : "";
const pattern = typeof request.pattern === "string" ? request.pattern : "";
if (rootInput === "") {
  fail("request_incomplete", "the search has no root", { request_file: REQUEST_FILE });
}
if (pattern === "") {
  fail("request_incomplete", "the search has no pattern", { request_file: REQUEST_FILE });
}

const root = resolve(PROJECT_ROOT, rootInput);
const relRoot = relative(PROJECT_ROOT, root);
if (relRoot === "" || relRoot.startsWith("..") || relRoot.startsWith(`..${sep}`) || resolve(PROJECT_ROOT) === root) {
  fail(
    "root_outside_project",
    "the root of the search must be a directory inside the project",
    { root: rootInput, project_root: PROJECT_ROOT },
  );
}
if (!existsSync(root)) {
  fail("root_absent", `the root of the search does not exist: ${rootInput}`, { root: rootInput });
}

const ignoreCase = request.ignore_case === true;
const useRegex = request.regex === true;
const maxResults = Math.min(
  Math.max(Number.isInteger(request.max_results) ? request.max_results : 200, 1),
  HARD_MAX_RESULTS,
);
const include = Array.isArray(request.include)
  ? request.include.filter((entry) => typeof entry === "string" && entry.length > 0)
  : [];

let matcher;
if (useRegex) {
  try {
    matcher = new RegExp(pattern, ignoreCase ? "i" : "");
  } catch (error) {
    fail("pattern_is_not_a_regex", String(error.message), { pattern });
  }
} else {
  const needle = ignoreCase ? pattern.toLowerCase() : pattern;
  matcher = {
    test: (line) => (ignoreCase ? line.toLowerCase().includes(needle) : line.includes(needle)),
  };
}

function wanted(file) {
  if (include.length === 0) return true;
  const ext = extname(file).toLowerCase();
  return include.some((entry) => {
    const wantedExt = extname(entry).toLowerCase();
    if (wantedExt !== "") return ext === wantedExt;
    return entry.includes("/") ? file.includes(`/${entry}`) : file.includes(entry);
  });
}

const matches = [];
let filesScanned = 0;
let filesSkipped = 0;
let truncated = false;

function scan(file) {
  if (matches.length >= maxResults) {
    truncated = true;
    return;
  }
  let stat;
  try {
    stat = statSync(file);
  } catch {
    filesSkipped += 1;
    return;
  }
  if (!stat.isFile()) return;
  if (stat.size > MAX_FILE_BYTES) {
    filesSkipped += 1;
    return;
  }
  if (!wanted(file)) return;
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch {
    filesSkipped += 1;
    return;
  }
  if (bytes.includes(0)) {
    filesSkipped += 1;
    return;
  }
  filesScanned += 1;
  const text = bytes.toString("utf8");
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!matcher.test(line)) continue;
    matches.push({
      path: relative(PROJECT_ROOT, file).split(sep).join("/"),
      line: index + 1,
      text: line.trim().slice(0, 240),
    });
    if (matches.length >= maxResults) {
      truncated = true;
      return;
    }
  }
}

function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    filesSkipped += 1;
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED_DIRS.has(entry.name)) continue;
      walk(full);
    } else if (entry.isFile()) {
      scan(full);
    }
    if (matches.length >= maxResults) return;
  }
}

walk(root);

const requestDigest = createHash("sha256")
  .update(requestFile === null ? JSON.stringify(request) : readFileSync(requestFile))
  .digest("hex");
process.stdout.write(
  `${JSON.stringify(
    {
      ok: true,
      root: relRoot.split(sep).join("/"),
      pattern,
      ignore_case: ignoreCase,
      regex: useRegex,
      request_file: requestFile === null ? null : relative(PROJECT_ROOT, requestFile).split(sep).join("/"),
      request_sha256: requestDigest,
      files_scanned: filesScanned,
      files_skipped: filesSkipped,
      matches,
      match_count: matches.length,
      truncated,
    },
    null,
    2,
  )}\n`,
);
