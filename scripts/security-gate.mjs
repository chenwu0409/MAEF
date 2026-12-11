import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The file that names the findings the owner has accepted.
 *
 * The gate cannot tell a real credential from a value that only looks like
 * one. A finding that is known to be harmless is therefore written down
 * with the day it stops being accepted: the exception expires and the gate
 * turns red again until the owner looks at it once more.
 */
export const BASELINE_FILE = "security-baseline.json";

/**
 * A value that is a reference and not a literal.
 *
 * `{env:NAME}` is the way a configuration names the environment variable
 * that holds a credential: the literal in the file is the name, never the
 * credential. A placeholder in angle brackets, a redacted value and a
 * shell substitution are the same kind of thing.
 */
const PLACEHOLDER = /^(?:\[REDACTED\]|<[^>]+>|\$\{[^}]+\}|\{env:[^}]+\})$/;

export function auditVerdict(output) {
  let report;
  try { report = JSON.parse(output); } catch { return "unavailable"; }
  const counts = report?.metadata?.vulnerabilities;
  if (report.error || !counts || !["high", "critical", "moderate", "low"].every(
    (key) => Number.isInteger(counts[key]) && counts[key] >= 0,
  )) return "unavailable";
  return counts.high + counts.critical > 0 ? "blocked" : "passed";
}

export function secretFindings(text, fixture = false) {
  const found = [];
  const assignment = /["']?(?:password|api[_-]?key|secret|token)["']?\s*[:=]\s*["']([^"'\r\n]{12,})["']/gi;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    for (const match of line.matchAll(assignment)) {
      const value = match[1];
      if (PLACEHOLDER.test(value)) continue;
      if (fixture && /^(?:test-|fake-|integration-|synthetic-)/.test(value)) continue;
      found.push({ line: index + 1, value });
    }
    if (/\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/.test(line)) found.push({ line: index + 1, value: line.trim() });
  }
  return found;
}

export function secretLines(text, fixture = false) {
  return [...new Set(secretFindings(text, fixture).map((finding) => finding.line))];
}

/** The digest of a value: the baseline stores the digest, never the value. */
export function valueDigest(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Read the baseline of the accepted findings.
 *
 * A baseline that cannot be read is a refusal and not an empty baseline:
 * a gate that silently forgets its exceptions would report a clean run
 * while the exceptions are still in force.
 */
export function readBaseline(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (String(error?.code) === "ENOENT") return { exceptions: [] };
    throw error;
  }
  const raw = JSON.parse(text);
  if (raw === null || typeof raw !== "object" || !Array.isArray(raw.exceptions)) {
    throw new Error(`the baseline of the security gate ${path} does not carry a list of exceptions`);
  }
  return raw;
}

/**
 * Whether a finding is covered by an exception of the baseline.
 *
 * `accepted` means the owner has already looked at this finding and the
 * exception is still in force. `expired` means the exception was there
 * and its day has passed: the finding counts again. `none` means the
 * baseline does not speak of this finding at all.
 */
export function baselineVerdict(baseline, file, value, now = new Date()) {
  const digest = valueDigest(value);
  let verdict = "none";
  for (const entry of baseline?.exceptions ?? []) {
    if (entry === null || typeof entry !== "object") continue;
    if (entry.path !== file) continue;
    if (entry.value_sha256 !== digest) continue;
    const expires = typeof entry.expires === "string" ? entry.expires : "";
    if (expires !== "" && Number.isFinite(Date.parse(expires)) && Date.parse(expires) < now.getTime()) {
      verdict = "expired";
      continue;
    }
    return "accepted";
  }
  return verdict;
}

export function main() {

const root = process.cwd();
let exitCode = 0;

// 1. Dependency audit. Report findings; fail only on high/critical.
try {
  const output = execFileSync(process.platform === "win32" ? "cmd.exe" : "pnpm",
    process.platform === "win32" ? ["/d", "/s", "/c", "pnpm audit --json"] : ["audit", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60_000,
    windowsHide: true,
  });
  const verdict = auditVerdict(output);
  console.log(`dependency audit: ${verdict}`);
  if (verdict !== "passed") exitCode = 1;
} catch (error) {
  const verdict = auditVerdict(String(error.stdout ?? ""));
  console.log(`dependency audit: ${verdict}`);
  if (verdict !== "passed") exitCode = 1;
}

// 2. Secret scan over source (excluding ignored dirs).
const skipDirs = new Set(["node_modules", ".git", "dist", "build", ".maef", ".venv", "__pycache__"]);
let baseline;
try {
  baseline = readBaseline(join(root, BASELINE_FILE));
} catch (error) {
  console.error(`the baseline of the security gate cannot be read: ${String(error?.message ?? error)}`);
  return 1;
}
let findings = 0;
let accepted = 0;
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      walk(join(dir, entry.name));
    } else if (entry.isFile()) {
      const full = join(dir, entry.name);
      let text;
      try {
        text = readFileSync(full, "utf8");
      } catch {
        exitCode = 1;
        continue;
      }
      const name = relative(root, full).replaceAll("\\", "/");
      for (const finding of secretFindings(text, /(?:^|\/)(?:tests|examples)\//.test(name))) {
        const verdict = baselineVerdict(baseline, name, finding.value);
        if (verdict === "accepted") {
          console.log(`accepted exception at ${name}:${finding.line} (baseline, in force)`);
          accepted += 1;
          continue;
        }
        if (verdict === "expired") {
          console.error(`the exception of ${name}:${finding.line} expired: the finding counts again`);
        }
        console.error(`potential credential literal at ${name}:${finding.line}`);
        findings += 1;
      }
    }
  }
}
walk(root);
if (findings > 0) {
  console.error(`security gate: ${findings} potential secret finding(s)`);
  exitCode = 1;
} else {
  console.log(
    accepted > 0
      ? `security gate: no obvious secret findings (${accepted} accepted exception(s) in force)`
      : "security gate: no obvious secret findings",
  );
}

return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main();
