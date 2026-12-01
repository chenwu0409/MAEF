/**
 * The digest of the materials of a round.
 *
 * The algorithm is the algorithm of run-13, word for word: the digest of
 * every material, prefixed by its label, one material per line, and the
 * sha256 of the lines that are joined by a newline. The binding object of
 * the round has grown by one entry: the spec itself is a material now, so
 * that an approval covers the round and not only its four files.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { RoundSpec } from "./round-spec.js";

/** One material of the round: its label and the path of its file. */
export interface MaterialEntry {
  label: string;
  file: string;
}

/** The digest of one file. */
export function fileDigest(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * The materials of the round, in the order of the digest.
 *
 * The order is fixed: the configuration, the configuration of the provider,
 * the task book, the plan and the spec of the round.
 */
export function materialEntries(spec: RoundSpec, specFile: string): MaterialEntry[] {
  return [
    { label: "materials/config", file: spec.materials.config },
    { label: "materials/instance_config", file: spec.materials.instance_config },
    { label: "materials/task_input", file: spec.materials.task_input },
    { label: "materials/plan", file: spec.materials.plan },
    { label: "round-spec", file: specFile },
    ...(spec.materials.budget_grant ? [{ label: "materials/budget_grant", file: spec.materials.budget_grant }] : []),
  ];
}

/** The lines of the digest of the materials. */
export function digestLines(entries: MaterialEntry[]): string[] {
  const lines: string[] = [];
  for (const entry of entries) {
    if (!existsSync(entry.file)) continue;
    lines.push(`${entry.label} ${fileDigest(entry.file)}`);
  }
  return lines;
}

/**
 * The digest of the materials of the round.
 *
 * A material that is missing is left out of the digest, exactly as in
 * run-13: the digest covers the materials that exist, and the missing ones
 * are a problem that the plan reports.
 */
export function packageDigest(spec: RoundSpec, specFile: string): string {
  const lines = digestLines(materialEntries(spec, specFile));
  return createHash("sha256").update(lines.join("\n"), "utf8").digest("hex");
}

/** The materials of the round that are missing on the disk. */
export function missingMaterials(spec: RoundSpec, specFile: string): string[] {
  return materialEntries(spec, specFile)
    .filter((entry) => !existsSync(entry.file))
    .map((entry) => entry.file);
}
