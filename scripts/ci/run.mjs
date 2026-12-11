/**
 * The CI of MAEF: one set of steps, two places to run them.
 *
 * The steps are the same everywhere. What the switch changes is *where* they
 * run and how the result is reported:
 *
 *   - `local`  (the default): the steps run on this machine, the report is
 *     written to `build/ci/report-local.json`;
 *   - `github`: the same steps run on a GitHub Actions runner, the report is
 *     written to `build/ci/report-github.json` and every finding is also
 *     written as an annotation of the workflow, so that the pull request
 *     shows the finding in place.
 *
 * The switch is read in this order:
 *
 *   1. the flag `--target local|github`;
 *   2. the environment variable `MAEF_CI_TARGET`;
 *   3. the default: `local`.
 *
 *   node scripts/ci/run.mjs                     # local, the default
 *   node scripts/ci/run.mjs --target github     # the same steps, on the runner
 *   node scripts/ci/run.mjs --list              # the steps and their ids
 *   node scripts/ci/run.mjs --only sast,dast    # two steps only
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const REPORT_DIR = join(ROOT, "build", "ci");

/** The two places the steps can run. */
const TARGETS = ["local", "github"];

/** The file that names the failures that are known and still open. */
const KNOWN_FAILURES_FILE = "ci/known-failures.json";

function log(message) {
  process.stdout.write(`${message}\n`);
}

/** An annotation of the GitHub workflow, when the target is the runner. */
function annotate(target, kind, message) {
  if (target !== "github") return;
  process.stdout.write(`::${kind}::${message.replace(/\r?\n/g, "%0A")}\n`);
}

/** Run a command and report whether it succeeded. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: options.quiet ? ["ignore", "pipe", "pipe"] : "inherit",
    timeout: options.timeout ?? 30 * 60 * 1000,
    windowsHide: true,
    shell: false,
  });
  if (result.error) return { ok: false, output: String(result.error.message ?? result.error) };
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  return { ok: result.status === 0, output, status: result.status };
}

/**
 * The command of a tool on this machine.
 *
 * The tools of the repository are started through their own entry point with
 * the runtime of this process, so that the steps do not depend on a shell and
 * so that the same steps run on a machine without a shell of its own.
 */
function tool(entry) {
  return process.execPath;
}

/** The entry point of a tool of the repository. */
const ENTRIES = {
  tsc: "node_modules/typescript/bin/tsc",
  eslint: "node_modules/eslint/bin/eslint.js",
  vitest: "node_modules/vitest/vitest.mjs",
  tsx: "node_modules/tsx/dist/cli.mjs",
};

/**
 * The steps.
 *
 * Every step is a promise of a verdict: it either answers with `ok: true` or
 * with `ok: false` and the reason. A step never decides for the owner what a
 * failure means: it reports what it saw.
 */
const STEPS = [
  {
    id: "environment",
    title: "the machine that runs the steps",
    async run(context) {
      const node = process.version;
      const commit = run("git", ["rev-parse", "--short", "HEAD"], { quiet: true });
      const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { quiet: true });
      const dirty = run("git", ["status", "--porcelain"], { quiet: true });
      const state = dirty.output.trim() === "" ? "clean" : "dirty";
      log(`node ${node}, commit ${commit.output.trim()}, branch ${branch.output.trim()}, working tree ${state}`);
      context.info.commit = commit.output.trim();
      context.info.branch = branch.output.trim();
      context.info.dirty = state === "dirty";
      return { ok: true, detail: `node ${node}, commit ${commit.output.trim()}` };
    },
  },
  {
    id: "typecheck",
    title: "the types of the program compile",
    async run() {
      const result = run(tool(), [join(ROOT, ENTRIES.tsc), "-b", "tsconfig.build.json", "--force"]);
      return { ok: result.ok, detail: result.ok ? "the program compiles" : "the program does not compile" };
    },
  },
  {
    id: "lint",
    title: "the source of the program passes the rules of the repository",
    async run() {
      const result = run(tool(), [join(ROOT, ENTRIES.eslint), "packages", "tests", "--max-warnings", "0"]);
      return { ok: result.ok, detail: result.ok ? "no finding" : "the source has findings" };
    },
  },
  {
    id: "test",
    title: "the cases of the program pass",
    async run(context) {
      mkdirSync(REPORT_DIR, { recursive: true });
      const report = join(REPORT_DIR, "vitest.json");
      const result = run(tool(), [join(ROOT, ENTRIES.vitest), "run", "--reporter=json", `--outputFile=${report}`]);
      let parsed;
      try {
        parsed = JSON.parse(readFileSync(report, "utf8"));
      } catch {
        return { ok: false, detail: "the test run wrote no report" };
      }
      const known = readKnownFailures();
      const failures = [];
      const root = ROOT.replaceAll("\\", "/").replace(/\/$/, "");
      for (const file of parsed.testResults ?? []) {
        const absolute = String(file.name ?? "").replaceAll("\\", "/");
        const relative = absolute.startsWith(`${root}/`) ? absolute.slice(root.length + 1) : absolute;
        for (const assertion of file.assertionResults ?? []) {
          if (assertion.status === "failed") {
            failures.push({
              file: relative,
              name: assertion.fullName ?? assertion.title ?? "",
              message: firstLines(assertion.failureMessages, 12),
            });
          }
        }
      }
      const open = failures.filter((failure) => !isKnown(known, failure));
      for (const failure of failures) {
        const line = `${failure.file} :: ${failure.name}`;
        if (isKnown(known, failure)) {
          log(`known failure (still open): ${line}`);
          annotate(context.target, "notice", `known failure (still open): ${line}`);
        } else {
          annotate(context.target, "error", `new failure: ${line}`);
          // The name of a case says what it wanted; the message says what it
          // got. Without the message a reader of the report has to guess.
          if (failure.message !== "") log(`  ${failure.message}`);
        }
      }
      const total = parsed.numTotalTests ?? 0;
      const passed = parsed.numPassedTests ?? 0;
      log(`cases: ${passed}/${total} passed, ${failures.length} failed, ${open.length} of them new`);
      if (open.length > 0) {
        return { ok: false, detail: `${open.length} new failure(s) that are not in ${KNOWN_FAILURES_FILE}` };
      }
      if (!result.ok && failures.length === 0) {
        return { ok: false, detail: "the test run failed without a failing case" };
      }
      return { ok: true, detail: `${passed}/${total} passed, ${failures.length} known failure(s) still open` };
    },
  },
  {
    id: "sast",
    title: "the static gate of the repository",
    async run() {
      const result = run(process.execPath, ["scripts/ci/sast.mjs"]);
      return { ok: result.ok, detail: result.ok ? "no finding" : "the static gate has findings" };
    },
  },
  {
    id: "dast",
    title: "the dynamic gate of the control API",
    async run() {
      const result = run(tool(), [join(ROOT, ENTRIES.tsx), "scripts/ci/dast.ts"]);
      return { ok: result.ok, detail: result.ok ? "every probe passed" : "a probe did not pass" };
    },
  },
  {
    id: "package",
    title: "the release package is assembled",
    async run(context) {
      const result = run(process.execPath, ["scripts/pack/pack-release.mjs"]);
      if (result.ok) context.info.package = join(ROOT, "build", "release");
      return {
        ok: result.ok,
        detail: result.ok ? "the package is in build/release" : "the package could not be assembled",
      };
    },
  },
];

/** The first lines of a message of a failing case, as one line of text. */
function firstLines(messages, count) {
  const list = Array.isArray(messages) ? messages : [];
  if (list.length === 0) return "";
  const text = list.join(" ").split(/\r?\n/).slice(0, count).join(" | ");
  return text.replace(/\s+/g, " ").trim();
}

/** The failures that are known and still open. */
function readKnownFailures() {
  try {
    const raw = JSON.parse(readFileSync(join(ROOT, KNOWN_FAILURES_FILE), "utf8"));
    return Array.isArray(raw.exceptions) ? raw.exceptions : [];
  } catch {
    return [];
  }
}

/** Whether a failure is one of the known ones. */
function isKnown(known, failure, now = new Date()) {
  return known.some((entry) => {
    if (entry.path !== failure.file) return false;
    if (typeof entry.name === "string" && entry.name !== "") {
      if (entry.name !== failure.name) return false;
    }
    const expires = typeof entry.expires === "string" ? entry.expires : "";
    if (expires !== "" && Number.isFinite(Date.parse(expires)) && Date.parse(expires) < now.getTime()) {
      return false;
    }
    return true;
  });
}

/** Read the switch. */
function readTarget(argv, env) {
  let target = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--target") {
      target = argv[index + 1] ?? null;
      index += 1;
    } else if (arg.startsWith("--target=")) {
      target = arg.slice("--target=".length);
    }
  }
  if (target === null && typeof env.MAEF_CI_TARGET === "string" && env.MAEF_CI_TARGET !== "") {
    target = env.MAEF_CI_TARGET;
  }
  if (target === null) target = "local";
  if (!TARGETS.includes(target)) {
    throw new Error(`the target ${target} is not one of ${TARGETS.join(", ")}`);
  }
  return target;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--list")) {
    for (const step of STEPS) log(`${step.id}: ${step.title}`);
    return 0;
  }
  const target = readTarget(argv, process.env);
  const only = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--only") {
      only.push(...(argv[index + 1] ?? "").split(",").map((name) => name.trim()).filter((name) => name !== ""));
      index += 1;
    }
  }
  const steps = only.length > 0 ? STEPS.filter((step) => only.includes(step.id)) : STEPS;

  log(`the CI of MAEF runs on ${target}`);
  const context = { target, info: {} };
  const report = { target, startedAt: new Date().toISOString(), steps: [] };
  let failed = 0;
  for (const step of steps) {
    const started = Date.now();
    let outcome;
    try {
      outcome = await step.run(context);
    } catch (error) {
      outcome = { ok: false, detail: `the step threw: ${String(error?.message ?? error)}` };
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    report.steps.push({ id: step.id, title: step.title, ok: outcome.ok, detail: outcome.detail, seconds });
    if (!outcome.ok) {
      failed += 1;
      annotate(target, "error", `${step.id}: ${outcome.detail}`);
      log(`FAIL ${step.id}: ${outcome.detail} (${seconds}s)`);
    } else {
      log(`PASS ${step.id}: ${outcome.detail} (${seconds}s)`);
    }
  }
  report.finishedAt = new Date().toISOString();
  report.failed = failed;
  mkdirSync(REPORT_DIR, { recursive: true });
  const reportFile = join(REPORT_DIR, `report-${target}.json`);
  writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  log(`the report of this run: ${reportFile}`);
  if (failed > 0) {
    log(`the CI of MAEF is red: ${failed} step(s) failed`);
    return 1;
  }
  log("the CI of MAEF is green");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
