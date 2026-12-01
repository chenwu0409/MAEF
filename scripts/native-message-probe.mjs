#!/usr/bin/env node
/**
 * The native message probe of MAEF.
 *
 * The tool has two modes:
 *
 * - the dry run (the default) reads a local manifest and prints the
 *   plan: the steps a real run would take, the files it would write,
 *   the requests it would send, the budget it would reserve and the
 *   values a human still has to decide. The dry run starts no process,
 *   opens no socket, reads no credential and touches no file.
 * - the real run (`--mode execute`) talks to an isolated instance that
 *   the caller started. It needs an approval that names a human and
 *   binds the manifest with a digest, it refuses every manifest that
 *   still carries a slot, it reserves its budget before the first
 *   request and it writes the message key and the body into the
 *   journal before it sends the message.
 *
 * The tool never starts and never stops an instance: the lifecycle of
 * the process belongs to the caller, which knows which process is its
 * own.
 *
 * The target of the run is not given on the command line. The address,
 * the ledger, the run root and the evidence all come from the manifest
 * and from the project root, so that an argument cannot change what an
 * approval covers.
 *
 * The exit codes are the ones of the lab: 0 ok, 1 a failed check, 2 an
 * invalid manifest, 3 a refused run.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  PROBE_EXIT,
  ProbeError,
  manifestDigest,
  parseManifest,
} from "./lib/native-message-probe/manifest.mjs";
import { ProbeBudgetError } from "./lib/native-message-probe/budget.mjs";
import { buildPlan } from "./lib/native-message-probe/plan.mjs";
import { runProbe } from "./lib/native-message-probe/run.mjs";
import { resolveRunPaths } from "./lib/native-message-probe/paths.mjs";
import { redactValue } from "./lib/native-message-probe/redact.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const DEFAULT_MANIFEST = join(HERE, "lib", "native-message-probe", "example-manifest.json");

/** The arguments that are not bound to the approval and are refused. */
const REJECTED_OVERRIDES = ["--base-url", "--ledger", "--run-root", "--evidence"];

function parseArguments(argv) {
  const options = {
    manifest: DEFAULT_MANIFEST,
    mode: "dry-run",
    approvedBy: undefined,
    projectRoot: ROOT,
    timeoutMs: undefined,
    json: false,
    printDigest: false,
    rejected: [],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const next = () => {
      index += 1;
      return argv[index];
    };
    if (argument === "--manifest") options.manifest = resolve(next() ?? "");
    else if (argument === "--mode") options.mode = String(next() ?? "");
    else if (argument === "--approved-by") options.approvedBy = next();
    else if (argument === "--project-root") options.projectRoot = resolve(next() ?? "");
    else if (argument === "--timeout-ms") options.timeoutMs = Number(next() ?? "");
    else if (argument === "--json") options.json = true;
    else if (argument === "--print-digest") options.printDigest = true;
    else if (REJECTED_OVERRIDES.includes(argument)) {
      options.rejected.push(argument);
      next();
    } else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new ProbeError("invalid_argument", `the argument ${argument} is not known`, [argument]);
  }
  return options;
}

function printPlan(plan) {
  const lines = [];
  lines.push(`run: ${plan.runId}`);
  lines.push(`stage: ${plan.stageId}`);
  lines.push(`mode: ${plan.mode}`);
  lines.push(`approved: ${plan.approved ? "yes" : "no"}`);
  lines.push(`digest: ${plan.digest}`);
  lines.push("");
  lines.push("steps:");
  for (const step of plan.steps) {
    lines.push(`  - ${step.id}: ${step.title}`);
    if (step.command) lines.push(`      command: ${step.command.join(" ")}`);
    if (step.writes.length > 0) lines.push(`      writes: ${step.writes.join(", ")}`);
    if (step.network) lines.push(`      network: ${step.network}`);
    if (step.owner) lines.push(`      owner: ${step.owner}`);
    if (step.note) lines.push(`      note: ${step.note}`);
  }
  lines.push("");
  lines.push("candidate:");
  lines.push(
    `  resources: ${plan.candidate.resources.sessions} session(s), ${plan.candidate.resources.prompts} prompt(s), ${plan.candidate.resources.wallClockMs} ms of wall clock`,
  );
  lines.push(`  ceiling: ${JSON.stringify(plan.candidate.resources.ceiling)}`);
  lines.push(
    `  instance: ${plan.candidate.instance.executable} ${plan.candidate.instance.version} (port ${plan.candidate.instance.port})`,
  );
  lines.push(`  run root: ${plan.candidate.instance.runRoot}`);
  lines.push(`  session: ${plan.candidate.session.sessionId} in ${plan.candidate.session.directory}`);
  lines.push(`  provider: ${plan.candidate.provider.providerId} / ${plan.candidate.provider.modelId}`);
  lines.push(`  permissions: ${JSON.stringify(plan.candidate.permissions.ruleset)}`);
  lines.push(`  network: ${plan.candidate.network.baseUrl}`);
  lines.push(`  ledger: ${plan.candidate.budgetLedger.path}`);
  lines.push("  stop and cleanup:");
  for (const step of plan.candidate.stopAndCleanup) lines.push(`    - ${step}`);
  lines.push("");
  lines.push("still open:");
  for (const decision of plan.openDecisions) lines.push(`  - ${decision}`);
  lines.push("");
  lines.push("not done in this run:");
  for (const item of plan.notDone) lines.push(`  - ${item}`);
  return lines.join("\n");
}

async function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${String(error?.message ?? error)}\n`);
    return PROBE_EXIT.invalid;
  }
  if (options.help) {
    process.stdout.write(
      [
        "usage: node scripts/native-message-probe.mjs [--manifest <path>] [--mode dry-run|execute]",
        "       [--approved-by <name>] [--project-root <path>] [--timeout-ms <ms>] [--json]",
        "       [--print-digest]",
        "",
        "the default mode is the dry run: it prints the plan and touches nothing.",
        "",
        "--print-digest prints the digest that binds a manifest; it approves nothing.",
        "--base-url, --ledger, --run-root and --evidence are refused: the target of a",
        "run comes from the manifest and from the project root, never from an argument.",
        "",
        "the approval binds one absolute project root. The --project-root of a real",
        "run has to be that root: another root is refused before any request and",
        "before any write, because it would carry another ledger.",
        "",
      ].join("\n"),
    );
    return PROBE_EXIT.ok;
  }

  if (options.mode !== "dry-run" && options.mode !== "execute") {
    process.stderr.write(`the mode ${options.mode} is not known; use dry-run or execute\n`);
    return PROBE_EXIT.invalid;
  }

  if (options.rejected.length > 0) {
    const message =
      options.mode === "execute"
        ? `the run is refused, the argument ${options.rejected[0]} is not bound to the approval and may not change the target of the run`
        : `the argument ${options.rejected[0]} is not known; the target of a run comes from the manifest`;
    process.stderr.write(`${message}\n`);
    for (const argument of options.rejected) {
      process.stderr.write(`  - the argument ${argument} is refused\n`);
    }
    process.stderr.write("no request was sent and no file was written\n");
    return options.mode === "execute" ? PROBE_EXIT.refused : PROBE_EXIT.invalid;
  }

  let raw;
  try {
    raw = readFileSync(options.manifest, "utf8");
  } catch (error) {
    process.stderr.write(`the manifest could not be read: ${String(error?.message ?? error)}\n`);
    return PROBE_EXIT.invalid;
  }

  if (options.printDigest) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      process.stderr.write(`the manifest is not valid JSON: ${String(error?.message ?? error)}\n`);
      return PROBE_EXIT.invalid;
    }
    process.stdout.write(`${manifestDigest(parsed)}\n`);
    return PROBE_EXIT.ok;
  }

  let manifest;
  try {
    manifest = parseManifest(raw);
  } catch (error) {
    if (error instanceof ProbeError) {
      process.stderr.write(`${error.message}\n`);
      for (const problem of error.problems) process.stderr.write(`  - ${problem}\n`);
      return PROBE_EXIT.invalid;
    }
    process.stderr.write(`the manifest could not be read: ${String(error?.message ?? error)}\n`);
    return PROBE_EXIT.invalid;
  }

  if (options.mode === "dry-run") {
    const plan = buildPlan(manifest);
    process.stdout.write(options.json ? `${JSON.stringify(plan, null, 2)}\n` : `${printPlan(plan)}\n`);
    return PROBE_EXIT.ok;
  }

  // The real run needs the approval and the name of the approver.
  if (typeof options.approvedBy !== "string" || options.approvedBy === "") {
    process.stderr.write("the run is refused, the approval names no caller: pass --approved-by with the name of the approver\n");
    process.stderr.write("no request was sent and no file was written\n");
    return PROBE_EXIT.refused;
  }

  try {
    const { evidence, exitCode } = await runProbe({
      manifest,
      projectRoot: options.projectRoot,
      approvedBy: options.approvedBy,
      requestTimeoutMs: options.timeoutMs,
    });
    const paths = resolveRunPaths({ projectRoot: options.projectRoot, runId: manifest.runId });
    const redacted = redactValue(evidence);
    mkdirSync(dirname(paths.evidencePath), { recursive: true });
    writeFileSync(paths.evidencePath, `${JSON.stringify(redacted, null, 2)}\n`, "utf8");
    if (options.json) {
      process.stdout.write(`${JSON.stringify(redacted, null, 2)}\n`);
    } else {
      process.stdout.write(`run: ${redacted.run_id}\n`);
      process.stdout.write(`outcome: ${redacted.outcome}\n`);
      process.stdout.write(`session created: ${String(redacted.session.created)}\n`);
      process.stdout.write(`messages: ${redacted.prompts.length}\n`);
      for (const record of redacted.prompts) {
        process.stdout.write(`message ${record.message_key}: ${record.status}\n`);
      }
      for (const conclusion of redacted.conclusions) {
        process.stdout.write(`conclusion ${conclusion.id}: ${conclusion.level}\n`);
      }
      for (const item of redacted.unknown) process.stdout.write(`unknown: ${item}\n`);
      for (const item of redacted.refusals) process.stdout.write(`refusal: ${item}\n`);
    }
    process.stdout.write(`evidence: ${paths.evidencePath}\n`);
    return exitCode;
  } catch (error) {
    if (error instanceof ProbeBudgetError) {
      process.stderr.write(`the run is refused: ${error.message}\n`);
      return PROBE_EXIT.refused;
    }
    if (error instanceof ProbeError) {
      process.stderr.write(`${error.message}\n`);
      for (const problem of error.problems) process.stderr.write(`  - ${problem}\n`);
      return PROBE_EXIT.refused;
    }
    process.stderr.write(`the run failed: ${String(error?.message ?? error)}\n`);
    return PROBE_EXIT.failed;
  }
}

process.exitCode = await main();
