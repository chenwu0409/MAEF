/**
 * The static gate of the repository (SAST).
 *
 * The gate answers one question: would this tree be refused by the security
 * rules of the project, and would it be refused because of something that a
 * machine can see? It runs the same rules everywhere:
 *
 *   1. the dependency audit (the same verdict as `scripts/security-gate.mjs`);
 *   2. the secret scan over the tracked files, with the exceptions of the
 *      owner that are written down in `security-baseline.json`;
 *   3. the static rules of the product source: no `eval`, no shell string
 *      execution, and no personal account name inside a local path.
 *
 * The third rule is the guard of the redaction: a path that carries the name
 * of an account of a machine is a leak of that machine, and it is refused
 * here, not in a review.
 *
 *   node scripts/ci/sast.mjs
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { auditVerdict, BASELINE_FILE, baselineVerdict, readBaseline, secretFindings } from "../security-gate.mjs";

const ROOT = process.cwd();

/** The folders that hold the product source. */
const SOURCE_ROOTS = ["packages", "plugins", "tools"];

/** One rule that found something. */
const findings = [];

function add(rule, file, line, detail) {
  findings.push({ rule, file, line, detail });
}

/** The files that are in the repository: the gate reads what is committed. */
function trackedFiles() {
  const out = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out.split("\0").filter((line) => line !== "");
}

/** Whether a path is a product source file. */
function isProductSource(file) {
  return SOURCE_ROOTS.some((root) => file.startsWith(`${root}/`)) && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(file);
}

/** The account segment of a local user path, if the path carries one. */
function accountSegment(text) {
  const match = /[Cc]:\\+[Uu]sers\\+([^\\"' <)\r\n]+)/.exec(text);
  return match ? match[1] : null;
}

function runDependencyAudit() {
  const verdict = (() => {
    try {
      const output = execFileSync(process.platform === "win32" ? "cmd.exe" : "pnpm",
        process.platform === "win32" ? ["/d", "/s", "/c", "pnpm audit --json"] : ["audit", "--json"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 120_000,
        windowsHide: true,
      });
      return auditVerdict(output);
    } catch (error) {
      return auditVerdict(String(error.stdout ?? ""));
    }
  })();
  console.log(`dependency audit: ${verdict}`);
  if (verdict !== "passed") add("dependency-audit", "pnpm-lock.yaml", 0, `the audit says ${verdict}`);
}

function runSecretScan(files) {
  const baseline = readBaseline(join(ROOT, BASELINE_FILE));
  let accepted = 0;
  for (const file of files) {
    let text;
    try {
      text = readFileSync(join(ROOT, file), "utf8");
    } catch {
      continue;
    }
    const isFixture = /(?:^|\/)(?:tests|examples)\//.test(file);
    for (const finding of secretFindings(text, isFixture)) {
      const verdict = baselineVerdict(baseline, file, finding.value);
      if (verdict === "accepted") {
        accepted += 1;
        continue;
      }
      add("secret-literal", file, finding.line, "a literal that looks like a credential");
    }
  }
  console.log(
    accepted > 0
      ? `secret scan: no finding (${accepted} accepted exception(s) in force)`
      : "secret scan: no finding",
  );
}

function runStaticRules(files) {
  for (const file of files) {
    let text;
    try {
      text = readFileSync(join(ROOT, file), "utf8");
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      const segment = accountSegment(line);
      if (segment !== null && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(segment)) {
        add("personal-path", file, index + 1, "a local path carries the name of an account");
      }
      if (!isProductSource(file)) continue;
      if (/(?<![\w.])eval\s*\(/.test(line)) {
        add("dynamic-eval", file, index + 1, "the product source evaluates code at run time");
      }
      if (/new\s+Function\s*\(/.test(line)) {
        add("dynamic-eval", file, index + 1, "the product source builds code at run time");
      }
      if (/(?<![\w.])exec(Sync)?\s*\(/.test(line)) {
        add("shell-string", file, index + 1, "the product source runs a shell string");
      }
    }
  }
  console.log("static rules: the product source was read");
}

function main() {
  const files = trackedFiles();
  console.log(`the gate reads ${files.length} tracked file(s)`);
  runDependencyAudit();
  runSecretScan(files);
  runStaticRules(files);
  if (findings.length > 0) {
    for (const finding of findings) {
      console.error(`static gate: ${finding.rule} at ${finding.file}:${finding.line} (${finding.detail})`);
    }
    console.error(`static gate: ${findings.length} finding(s)`);
    return 1;
  }
  console.log("static gate: no finding");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main();
}
