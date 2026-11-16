import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function auditVerdict(output) {
  let report;
  try { report = JSON.parse(output); } catch { return "unavailable"; }
  const counts = report?.metadata?.vulnerabilities;
  if (report.error || !counts || !["high", "critical", "moderate", "low"].every(
    (key) => Number.isInteger(counts[key]) && counts[key] >= 0,
  )) return "unavailable";
  return counts.high + counts.critical > 0 ? "blocked" : "passed";
}

export function secretLines(text, fixture = false) {
  const found = [];
  const assignment = /["']?(?:password|api[_-]?key|secret|token)["']?\s*[:=]\s*["']([^"'\r\n]{12,})["']/gi;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    for (const match of line.matchAll(assignment)) {
      const value = match[1];
      if (/^(?:\[REDACTED\]|<[^>]+>|\$\{[^}]+\})$/.test(value)) continue;
      if (fixture && /^(?:test-|fake-|integration-|synthetic-)/.test(value)) continue;
      found.push(index + 1);
    }
    if (/\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/.test(line)) found.push(index + 1);
  }
  return [...new Set(found)];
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
let findings = 0;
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
      for (const line of secretLines(text, /(?:^|\/)(?:tests|examples)\//.test(name))) {
        console.error(`potential credential literal at ${name}:${line}`);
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
  console.log("security gate: no obvious secret findings");
}

return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main();
