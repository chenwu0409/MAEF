/**
 * The problems of the write surface of the reviewer, read from the
 * configuration of a round.
 *
 * The plan of a round answers the question "can this round start". The
 * configuration of the round is read by the work loop when the round
 * starts, and a configuration that names a verification command with an
 * output path inside the project is refused there. That refusal costs a
 * whole start: the isolated instance and the Core are already running when
 * the work loop reads the configuration.
 *
 * The plan reads the same rules and says the same thing **before** an
 * attempt of the round is spent. The check reads files only: it starts no
 * process, opens no socket and writes nothing.
 *
 * The rules are the ones of the start, not a second set of rules: the same
 * function of the adapter of the host decides, so the plan and the start
 * cannot disagree about the write surface of the reviewer.
 */

import { readFileSync } from "node:fs";
import { checkGuardianWorkspace } from "@maef/adapter-opencode";
import { guardianVerificationCommandsOf, roleGrantsOf } from "./work-loop-commands.js";

/**
 * The problems of the configuration of the round that concern the write
 * surface of the reviewer.
 *
 * A configuration that cannot be read at all is not judged here: the start
 * reports that, and the plan does not repeat a problem that belongs to the
 * reading of the file.
 */
export function guardianConfigProblemsOf(configFile: string): string[] {
  let record: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(readFileSync(configFile, "utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    record = parsed as Record<string, unknown>;
  } catch {
    return [];
  }
  const problems: string[] = [];
  const projectDir = typeof record["project_dir"] === "string" ? record["project_dir"].trim() : "";
  const root = record["guardian_verification_root"];
  // A round that names no verification root has no surface of the reviewer
  // to judge: the start refuses that on its own terms.
  if (projectDir === "" || typeof root !== "string" || root.trim() === "") return [];
  const policyRaw = record["policy"];
  const policyRecord =
    policyRaw !== null && typeof policyRaw === "object" && !Array.isArray(policyRaw)
      ? (policyRaw as Record<string, unknown>)
      : {};
  const grants = roleGrantsOf(policyRecord, problems);
  const commands = guardianVerificationCommandsOf(record, problems);
  for (const problem of checkGuardianWorkspace(projectDir, root, grants ?? {}, commands)) {
    problems.push(problem);
  }
  return problems;
}
