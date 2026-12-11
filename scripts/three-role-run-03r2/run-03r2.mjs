#!/usr/bin/env node
/**
 * The command line of the run-03r2 execution.
 *
 * The runner has two modes:
 *
 * - `--mode plan` prints the plan of the run, the verdict of the package
 *   check, the digest of the materials and the fixed scope. It starts no
 *   process, opens no socket, reads no credential and writes no file. This
 *   mode may run at any time.
 * - `--mode execute` performs the run. It needs the approval record of the
 *   owner (`--approval <file>`) and refuses to start anything without one.
 *
 * The runner never signs an approval itself and never invents one.
 */

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { RUN03R2_EXIT } from "./lib/contract-03r2.mjs";
import {
  executeRun,
  exitCodeOf,
  planRun,
  resolveRunPaths,
} from "./lib/run-03r2-runner.mjs";
import { safeReason } from "../three-role-run-02/lib/run-02-runner.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..");

function parseArgs(argv) {
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const name = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[name] = "true";
      continue;
    }
    flags[name] = next;
    index += 1;
  }
  return flags;
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  const mode = flags.mode ?? "plan";
  if (mode !== "plan" && mode !== "execute") {
    process.stderr.write("the mode must be plan or execute\n");
    return RUN03R2_EXIT.refused;
  }
  const paths = resolveRunPaths(flags.repo ? resolve(flags.repo) : REPO_ROOT);

  if (mode === "plan") {
    const plan = planRun(paths);
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return plan.ok ? RUN03R2_EXIT.ok : RUN03R2_EXIT.failed;
  }

  const result = await executeRun({
    paths,
    env: process.env,
    approvalFile: flags.approval ? resolve(flags.approval) : undefined,
  });
  // The runner removes every secret from every value that it returns, so
  // that the payload that is printed here carries none.
  const payload = {
    ok: result.ok,
    refused: result.refused === true,
    reason: result.reason ?? null,
    steps: result.steps ?? [],
    evidence: result.evidence ?? null,
    file: result.file ?? null,
  };
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  return exitCodeOf(result);
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    // The message of the exception is not repeated: it may carry a fragment
    // of an untrusted input. The fixed code of the problem and the step are
    // enough to find the place.
    const reason = safeReason(error, "the command line of the run");
    process.stderr.write(`the runner failed: ${reason}\n`);
    process.exitCode = RUN03R2_EXIT.failed;
  });
