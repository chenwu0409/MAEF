#!/usr/bin/env node
/**
 * The command line of the run-13 execution.
 *
 * The runner has three modes:
 *
 * - `--mode plan` prints the plan of the run, the verdict of the package
 *   check, the digest of the materials and the fixed scope. It starts no
 *   process, opens no socket, reads no credential and writes no file. This
 *   mode may run at any time.
 * - `--mode run` performs the run. It needs the approval record of the
 *   owner (`--approval <file>`) and refuses to start anything without one.
 *   The run is one attempt: the ledger of the attempt is reserved before
 *   the first write and it is never reserved twice.
 * - `--mode resume` mounts the **same** session store and the **same**
 *   ledger of the run again, with the **same** run id, and hands the words
 *   of the owner back to the Orchestrator as a `note` (`--note <words>` or
 *   `--note-file <file>`). A resume never runs a finished step a second
 *   time and never consumes the attempt of the round a second time.
 *
 * The runner never signs an approval itself and never invents one. It never
 * decides the order of the roles either: the order of the round is forced
 * by the gates of the protocol.
 */

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { RUN13_EXIT } from "./lib/contract-13.mjs";
import {
  executeRun,
  exitCodeOf,
  planRun,
  resolveRunPaths,
  resumeRun,
} from "./lib/run-13-runner.mjs";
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

/** The words of the owner that a resume hands back to the Orchestrator. */
function noteOf(flags) {
  if (typeof flags.note === "string" && flags.note.trim() !== "") return flags.note;
  if (typeof flags["note-file"] === "string" && flags["note-file"].trim() !== "") {
    return readFileSync(resolve(flags["note-file"]), "utf8");
  }
  return "";
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  const mode = flags.mode ?? "plan";
  if (mode !== "plan" && mode !== "run" && mode !== "resume") {
    process.stderr.write("the mode must be plan, run or resume\n");
    return RUN13_EXIT.refused;
  }
  const paths = resolveRunPaths(flags.repo ? resolve(flags.repo) : REPO_ROOT);

  if (mode === "plan") {
    const plan = planRun(paths);
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return plan.ok ? RUN13_EXIT.ok : RUN13_EXIT.refused;
  }

  const result =
    mode === "run"
      ? await executeRun({
          paths,
          env: process.env,
          approvalFile: flags.approval ? resolve(flags.approval) : undefined,
        })
      : await resumeRun({
          paths,
          env: process.env,
          approvalFile: flags.approval ? resolve(flags.approval) : undefined,
          note: noteOf(flags),
        });
  // The runner removes every secret from every value that it returns, so
  // that the payload that is printed here carries none.
  const payload = {
    ok: result.ok,
    refused: result.refused === true,
    reason: result.reason ?? null,
    code: result.code ?? null,
    steps: result.steps ?? [],
    dumps: result.dumps ?? [],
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
    process.exitCode = RUN13_EXIT.failed;
  });
