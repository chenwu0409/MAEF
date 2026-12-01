// The summary of the test reports of the round, as one standing helper
// command.
//
//   node surefire-summary.mjs
//
// The reviewer of the round has no way to read the result of a test run
// without a shell command that the whole-command whitelist refuses
// (`findstr`, `type`, `dir`). The reports of the run live in
// Java/meetus-api/target/surefire-reports, which is the read face of both
// roles, so the reading of them is a deterministic job: it belongs to a
// command, not to a role that guesses a shell pipeline.
//
// The command reads the reports that the last run wrote and prints one
// summary: the counts per test class, the totals, and the names of the
// failed cases. It never calls Maven, never calls the vendor and never
// writes anything.
//
// The parameter (which report directory) comes from the environment of the
// wrapper, so the granted command stays one whole string.

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, basename } from "node:path";

const PROJECT_ROOT = process.env.MAEF_PROJECT_ROOT || process.cwd();
const REPORTS_DIR =
  process.env.MAEF_SUREFIRE_DIR || join(PROJECT_ROOT, "Java", "meetus-api", "target", "surefire-reports");

function fail(code, message, extra) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: code, message, ...(extra || {}) })}\n`);
  process.exit(2);
}

if (!existsSync(REPORTS_DIR)) {
  fail("reports_absent", `the report directory does not exist: ${REPORTS_DIR}`, {
    reports_dir: REPORTS_DIR,
  });
}

let files = [];
try {
  files = readdirSync(REPORTS_DIR).filter((name) => name.endsWith(".xml") || name.endsWith(".txt"));
} catch (error) {
  fail("reports_unreadable", String(error.message), { reports_dir: REPORTS_DIR });
}

const classes = new Map();
let skippedReports = 0;

function record(name, counts, failures) {
  const key = name || "(unknown)";
  const current = classes.get(key) || { name: key, tests: 0, failures: 0, errors: 0, skipped: 0, failed_cases: [] };
  current.tests += counts.tests || 0;
  current.failures += counts.failures || 0;
  current.errors += counts.errors || 0;
  current.skipped += counts.skipped || 0;
  for (const failure of failures || []) {
    if (!current.failed_cases.includes(failure)) current.failed_cases.push(failure);
  }
  classes.set(key, current);
}

function attr(xml, name) {
  const match = xml.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`));
  return match ? match[1] : "";
}

function parseXml(name, text) {
  const suite = text.match(/<testsuite\b[^>]*>/);
  if (!suite) return false;
  const tag = suite[0];
  const className = attr(tag, "name") || basename(name).replace(/^TEST-/, "").replace(/\.xml$/, "");
  const failed = [];
  const caseRe = /<testcase\b[^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/testcase>/g;
  let match;
  while ((match = caseRe.exec(text)) !== null) {
    const body = match[2] || "";
    if (/<failure\b/.test(body) || /<error\b/.test(body)) {
      failed.push(`${className}.${match[1]}`);
    }
  }
  record(
    className,
    {
      tests: Number(attr(tag, "tests") || 0),
      failures: Number(attr(tag, "failures") || 0),
      errors: Number(attr(tag, "errors") || 0),
      skipped: Number(attr(tag, "skipped") || 0),
    },
    failed,
  );
  return true;
}

function parseTxt(name, text) {
  const set = text.match(/^Test set:\s*(.+)$/m);
  const className = set ? set[1].trim() : basename(name).replace(/\.txt$/, "");
  const counts = { tests: 0, failures: 0, errors: 0, skipped: 0 };
  const runRe = /Tests run:\s*(\d+),\s*Failures:\s*(\d+),\s*Errors:\s*(\d+),\s*Skipped:\s*(\d+)/g;
  let match;
  while ((match = runRe.exec(text)) !== null) {
    counts.tests = Number(match[1]);
    counts.failures = Number(match[2]);
    counts.errors = Number(match[3]);
    counts.skipped = Number(match[4]);
  }
  const failed = [];
  const failedRe = /^\s{2,}([A-Za-z0-9_$]+\([^)]*\))\s*$/gm;
  while ((match = failedRe.exec(text)) !== null) {
    failed.push(match[1]);
  }
  record(className, counts, failed);
  return true;
}

const xmlFiles = files.filter((name) => name.endsWith(".xml"));
const txtFiles = files.filter((name) => name.endsWith(".txt"));

for (const name of xmlFiles) {
  try {
    parseXml(name, readFileSync(join(REPORTS_DIR, name), "utf8"));
  } catch {
    skippedReports += 1;
  }
}
let textIgnored = 0;
if (classes.size === 0) {
  for (const name of txtFiles) {
    try {
      parseTxt(name, readFileSync(join(REPORTS_DIR, name), "utf8"));
    } catch {
      skippedReports += 1;
    }
  }
} else {
  textIgnored = txtFiles.length;
}

const list = [...classes.values()].sort((left, right) => left.name.localeCompare(right.name));
const totals = list.reduce(
  (acc, entry) => ({
    tests: acc.tests + entry.tests,
    failures: acc.failures + entry.failures,
    errors: acc.errors + entry.errors,
    skipped: acc.skipped + entry.skipped,
  }),
  { tests: 0, failures: 0, errors: 0, skipped: 0 },
);

let newest = null;
try {
  newest = statSync(REPORTS_DIR).mtime.toISOString();
} catch {
  newest = null;
}

process.stdout.write(
  `${JSON.stringify(
    {
      ok: true,
      reports_dir: REPORTS_DIR,
      reports_read: xmlFiles.length > 0 ? xmlFiles.length : txtFiles.length,
      reports_skipped: skippedReports,
      reports_text_ignored: textIgnored,
      classes: list,
      totals,
      failed_cases: list.flatMap((entry) => entry.failed_cases),
      green: totals.failures === 0 && totals.errors === 0 && totals.tests > 0,
      directory_modified_at: newest,
    },
    null,
    2,
  )}\n`,
);
