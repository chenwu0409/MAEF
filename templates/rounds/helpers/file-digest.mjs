// The digest of the files that are under review, as one standing helper
// command.
//
//   node file-digest.mjs                     # the request file
//   node file-digest.mjs <path> [<path>...]  # the paths on the command line
//
// This command is the probe of an earlier trial round, taken into the
// repository, so that it is versioned and so that the role does not depend
// on a file that lives outside of it. The behaviour is the same: the digest
// of the file, its size and its number of lines, and never the content of
// the file.
//
// The parameters may come from the command line. The grant of this command
// carries the marker of the arguments, so one grant line covers every file
// and not one line per file, and the reviewer of run-66r2 gets the digest
// of the test file it wrote itself.
//
// The parameters may also come from a request file, because the whitelist of
// the round matches a command as a whole string when the grant carries no
// marker at all.
//
//   <project>/Java/meetus-api/target/maef-requests/digest.json
//
//   { "paths": ["Java/meetus-api/src/main/java/com/meetus/service/impl/VoiceServiceImpl.java"] }
//
// A path that resolves outside the project is refused.

import { createHash } from "node:crypto";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pickRequestFile } from "./maef-request.mjs";

const PROJECT_ROOT = resolve(process.env.MAEF_PROJECT_ROOT || process.cwd());
const REQUEST_NAME = "digest.json";
const REQUEST = pickRequestFile(PROJECT_ROOT, REQUEST_NAME);
const REQUEST_FILE = REQUEST.chosen;

function fail(code, message, extra) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: code, message, ...(extra || {}) })}\n`);
  process.exit(2);
}

let paths = [];
const argumentsOfTheCommandLine = process.argv.slice(2).filter((entry) => entry !== "");
if (argumentsOfTheCommandLine.length > 0) {
  paths = argumentsOfTheCommandLine;
} else {
  if (REQUEST_FILE === null) {
    fail(
      "request_file_absent",
      `no request file is there. Write ${REQUEST_NAME} in one of these places, then run this command again.`,
      { request_file_candidates: REQUEST.candidates },
    );
  }
  let request;
  try {
    request = JSON.parse(readFileSync(REQUEST_FILE, "utf8"));
  } catch (error) {
    fail("request_file_unreadable", String(error.message), { request_file: REQUEST_FILE });
  }
  if (!Array.isArray(request.paths) || request.paths.length === 0) {
    fail("request_incomplete", "the request file has no paths", { request_file: REQUEST_FILE });
  }
  paths = request.paths.filter((entry) => typeof entry === "string" && entry.length > 0);
  if (paths.length === 0) {
    fail("request_incomplete", "the request file has no paths", { request_file: REQUEST_FILE });
  }
}

const results = [];
for (const input of paths) {
  const file = resolve(PROJECT_ROOT, input);
  const rel = relative(PROJECT_ROOT, file);
  if (rel.startsWith("..") || rel.startsWith(`..${sep}`) || resolve(PROJECT_ROOT) === file) {
    results.push({ path: input, error: "outside_project" });
    continue;
  }
  if (!existsSync(file)) {
    results.push({ path: input, error: "absent" });
    continue;
  }
  const stat = statSync(file);
  if (!stat.isFile()) {
    results.push({ path: input, error: "not_a_file" });
    continue;
  }
  const bytes = readFileSync(file);
  const text = bytes.toString("utf8");
  results.push({
    path: rel.split(sep).join("/"),
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
    lines: text.split("\n").length,
    modified_at: stat.mtime.toISOString(),
  });
}

const failed = results.filter((entry) => entry.error);
process.stdout.write(
  `${JSON.stringify(
    {
      ok: failed.length === 0,
      project_root: PROJECT_ROOT,
      request_file: argumentsOfTheCommandLine.length > 0 ? null : REQUEST_FILE,
      files: results,
      digested: results.length - failed.length,
      failed: failed.length,
    },
    null,
    2,
  )}\n`,
);
process.exit(failed.length === 0 ? 0 : 3);
