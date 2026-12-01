/**
 * The problems of the instruction sources of a round, read before the
 * round starts.
 *
 * The work loop refuses a run whose project directory, or one of its
 * ancestors, holds the instruction file of the runtime and no human
 * approved it. That refusal happens at the start of the run, when the
 * isolated instance and the Core are already running: a whole attempt
 * and a whole package of materials are spent on it.
 *
 * The plan of a round reads the same rule and says the same thing
 * **before** an attempt of the round is spent. The check reads files
 * only: it starts no process, opens no socket and writes nothing.
 *
 * The rules are the ones of the start, not a second set of rules: the
 * same function of the adapter of the host decides, so the plan and
 * the start cannot disagree about the instruction sources of the round.
 *
 * The three questions that the plan answers:
 *
 * 1. does the project directory, or one of its ancestors, hold the
 *    instruction file of the runtime, and is that file one that a
 *    human approved (and did its content change since)?
 * 2. is the instruction file of the round the **same file** as a
 *    material of the rules of the project? The round holds that file
 *    away for its duration, and a material that is held away cannot be
 *    delivered to the roles.
 * 3. does the scope of the round allow the external sources it
 *    declares?
 */

import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import {
  checkInstructionSourcesOfDirectory,
  nodeInstructionSourceReader,
} from "@maef/adapter-opencode";
import { loadCodingTeamBaseline } from "@maef/orchestrator";
import { readRoundSpec, resolveRoundPaths, type RoundSpec } from "../../maef-runner/dist/round-spec.js";
import { allowedInstructionSourcesProfile, instructionSourcesOf } from "./work-loop-commands.js";

/**
 * The problems of the instruction sources of the round of a frozen spec.
 *
 * A spec that cannot be read is not judged here: the plan reports
 * that, and this check does not repeat a problem that belongs to the
 * reading of the file.
 */
export function instructionConfigProblemsOf(specFile: string): string[] {
  let spec: RoundSpec;
  try {
    spec = readRoundSpec(specFile);
  } catch {
    return [];
  }
  const paths = resolveRoundPaths(spec);
  const config = readConfigRecord(paths.configFile);
  const problems: string[] = [];

  // The scope of the round is read with the parser of the start: the
  // plan and the start read the same list in the same way.
  const scopeRecord = (
    config !== null && typeof config["scope"] === "object" && config["scope"] !== null
      ? (config["scope"] as Record<string, unknown>)
      : {}
  );
  const projectDir = readProjectDir(config, spec);
  const sources = instructionSourcesOf(scopeRecord, problems, projectDir);
  const profile = allowedInstructionSourcesProfile(scopeRecord, problems);
  if (profile === "empty" && sources.length > 0) {
    problems.push(
      `the approved scope allows no external instruction source, but the run declares ${sources.length}`,
    );
  }

  if (projectDir !== "") {
    // The first question: the instruction file of the runtime in the
    // directory of the project and in its ancestors, and the files that
    // a human approved. The judgment is the one of the start.
    //
    // The instruction file of the round is held away for the duration
    // of the round: the plan sees the tree as the start of the run sees
    // it, and the file that leaves is not a source any more.
    const held = spec.instruction_file?.path ?? "";
    const verdict = checkInstructionSourcesOfDirectory(
      projectDir,
      sources,
      nodeInstructionSourceReader,
      held.trim() === "" ? [] : [held],
    );
    problems.push(...verdict.problems);
  }

  // The second question: the instruction file of the round against the
  // materials of the rules of the project.
  problems.push(...ruleMaterialProblems(spec, config, projectDir));

  return problems;
}

/**
 * The directory of the project of the round.
 *
 * The configuration of the run names it, and the spec of the round
 * names it too: the configuration is the one that the start reads.
 */
function readProjectDir(config: Record<string, unknown> | null, spec: RoundSpec): string {
  const named = config !== null && typeof config["project_dir"] === "string" ? config["project_dir"].trim() : "";
  if (named !== "") return resolve(named);
  return resolve(spec.project_dir);
}

/** The configuration of the run, as a record, or null when it cannot be read. */
function readConfigRecord(configFile: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(configFile, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * The problems of the instruction file of the round against the
 * materials of the rules of the project.
 *
 * The round holds the instruction file of the round away for its
 * duration and puts it back in the end. A material of the rules of
 * the project that is the very same file cannot be delivered to the
 * roles while it is away: the rules of the project are read before
 * the dispatch, and the file is not there any more.
 */
function ruleMaterialProblems(
  spec: RoundSpec,
  config: Record<string, unknown> | null,
  projectDir: string,
): string[] {
  if (projectDir === "") return [];
  const instruction = spec.instruction_file;
  if (typeof instruction?.path !== "string" || instruction.path.trim() === "") return [];
  const instructionPath = isAbsolute(instruction.path)
    ? resolve(instruction.path)
    : resolve(projectDir, instruction.path);

  const rules = projectRulesOf(config);
  if (rules === null) return [];
  const problems: string[] = [];
  for (const rule of rules) {
    const reference = rule.reference.trim();
    if (reference === "") continue;
    if (isAbsolute(reference)) continue;
    const material = resolve(projectDir, reference);
    if (!samePath(material, instructionPath)) continue;
    problems.push(
      `the instruction file of the round is the material ${reference} of the project rule ${rule.id}: the round holds that file away for its duration, so the rules of the project cannot be delivered to the roles; the instruction file of the round has to be another file`,
    );
  }
  return problems;
}

/**
 * The project rules of the normative asset, or null when the asset
 * cannot be read.
 *
 * The asset that cannot be read is a problem of the start and not of
 * the plan: the plan does not repeat it here.
 */
function projectRulesOf(
  config: Record<string, unknown> | null,
): readonly { id: string; reference: string }[] | null {
  const policyDir = config !== null && typeof config["policy_dir"] === "string" ? config["policy_dir"].trim() : "";
  const schemaDir = config !== null && typeof config["schema_dir"] === "string" ? config["schema_dir"].trim() : "";
  try {
    const baseline = loadCodingTeamBaseline({
      ...(policyDir === "" ? {} : { policyDir }),
      ...(schemaDir === "" ? {} : { schemaDir }),
    });
    return baseline.projectRules.map((rule) => ({ id: rule.id, reference: rule.reference }));
  } catch {
    return null;
  }
}

/** Whether two paths name the same place. */
function samePath(left: string, right: string): boolean {
  const a = resolve(left).replace(/[\\/]+$/, "");
  const b = resolve(right).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
