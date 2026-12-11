/**
 * The materials of the round of run-02r2, on a machine that never ran it.
 *
 * The round `run-02r2` prepared a package of materials (the configuration of
 * the run, the synthetic fixture, the minimal provider configuration, the
 * task text and the plan) and kept it in the working directory of the
 * machine that prepared it. That directory is not part of the repository:
 * the materials carried the absolute paths of that machine, so they could
 * not be read on another machine.
 *
 * The copies in `materials/` are the same materials with the paths of the
 * machine replaced by placeholders. The materializer below lays them down on
 * the machine that runs the tests, so that the executor of the round is
 * verified against the same materials everywhere.
 *
 * Two rules hold:
 *
 * - A file that is already there is never written again: the materials of
 *   the round of the owner are evidence and are not touched.
 * - The path of a machine is derived from the contract of the round, not
 *   from a text that a person wrote: the temporary root and the
 *   installation of the runtime come from `contract.mjs`.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  APPROVED_TEMP_ROOT,
  NATIVE_BINARY,
  RUN_ID,
} from "../../scripts/three-role-run-02/lib/contract.mjs";
import { resolveRunPaths } from "../../scripts/three-role-run-02/lib/run-02-runner.mjs";

/** The directory of the copies of the materials of the round. */
const MATERIALS = join(dirname(fileURLToPath(import.meta.url)), "materials");

/**
 * The files of the materials and the place they take in the package.
 *
 * The configuration is written from its own text, so it is not in this
 * list: its bytes have to be the bytes of the file of the round.
 */
const COPIED_FILES: ReadonlyArray<readonly [string, string]> = [
  ["fixture/.sop/docs/constitution.md", "fixture/.sop/docs/constitution.md"],
  ["fixture/.sop/tasks.json", "fixture/.sop/tasks.json"],
  ["instance-config/opencode.json", "instance-config/opencode.json"],
  ["tasks/task-input.md", "tasks/task-input.md"],
  ["plan/run-02r2-execution-plan.md", `plan/${RUN_ID}-execution-plan.md`],
];

/** The value of every placeholder of the materials on this machine. */
export function substitutions(repoRoot: string): Record<string, string> {
  const root = resolve(repoRoot);
  return {
    "{{REPO_ROOT}}": root.replace(/\\/g, "/"),
    "{{REPO_ROOT_WIN}}": root.replace(/\//g, "\\"),
    "{{HOME_WIN}}": homedir(),
    "{{TEMP_ROOT}}": APPROVED_TEMP_ROOT.replace(/\\/g, "/"),
    "{{NATIVE_BINARY}}": NATIVE_BINARY.replace(/\\/g, "/"),
  };
}

/** Replace every placeholder of a text with the value of this machine. */
function applySubstitutions(text: string, values: Record<string, string>): string {
  let result = text;
  for (const [placeholder, value] of Object.entries(values)) {
    result = result.split(placeholder).join(value);
  }
  return result;
}

/** Write a file through a temporary name, so that a reader never sees half of it. */
function writeAtomic(target: string, content: string): void {
  mkdirSync(dirname(target), { recursive: true });
  const temporary = `${target}.tmp-${process.pid}`;
  try {
    writeFileSync(temporary, content, "utf8");
    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/**
 * Lay the materials of the round down on this machine.
 *
 * The package of the round keeps its place: the files that are already
 * there are left alone, and only the files that are missing are written.
 */
export function ensureRunPackage(repoRoot: string): void {
  const paths = resolveRunPaths(repoRoot);
  const values = substitutions(repoRoot);
  mkdirSync(paths.packageRoot, { recursive: true });

  if (!existsSync(paths.configFile)) {
    const template = readFileSync(join(MATERIALS, "config/work-loop.config.json"), "utf8");
    const config = JSON.parse(applySubstitutions(template, values));
    writeAtomic(paths.configFile, `${JSON.stringify(config, null, 2)}\n`);
  }

  for (const [from, to] of COPIED_FILES) {
    const target = join(paths.packageRoot, to);
    if (existsSync(target)) continue;
    const source = join(MATERIALS, from);
    const content = applySubstitutions(readFileSync(source, "utf8"), values);
    writeAtomic(target, content);
  }
}

/**
 * The paths of the package of the round, after the materials are in place.
 */
export function runPathsWithMaterials(repoRoot: string) {
  ensureRunPackage(repoRoot);
  return resolveRunPaths(repoRoot);
}
