/**
 * The instruction file of the runtime that the round holds for its duration.
 *
 * 提升自 `scripts/three-role-run-13/lib/run-13-runner.mjs`
 * （`holdInstructionFile` 与 `restoreInstructionFile`），原件留档未改。
 *
 * The check of the instruction sources of MAEF refuses every run whose
 * project directory holds the instruction file of the runtime. The owner of
 * a round approves the **hold** of that file: the file leaves the
 * repository for the duration of the round and comes back byte for byte in
 * the `finally` of the round.
 *
 * The digest of the file is taken when it is held and it is compared
 * before the file is put back: a file that was changed while it was held is
 * reported instead of being overwritten.
 */

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { dirname } from "node:path";

/** The digest of the content of a file. */
export function digestOfFile(file: string): string {
  // The digest is computed without a cache: the file is read twice per round
  // and the cost is the point of the check.
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** The result of the hold of the instruction file. */
export interface HoldResult {
  held: boolean;
  source: string;
  target: string;
  digest: string | null;
  reason: string;
}

/**
 * Move the instruction file of the repository out of the way.
 *
 * The repository and the temporary root of the round are often on two
 * volumes, and the system refuses a rename across volumes. The file is
 * therefore **copied**, the copy is compared with the original, and only a
 * copy that has the content of the original is allowed to replace it.
 */
export function holdInstructionFile({
  source,
  target,
}: {
  source: string;
  target: string;
}): HoldResult {
  if (!existsSync(source)) {
    return {
      held: false,
      source,
      target,
      digest: null,
      reason: "the repository holds no instruction file",
    };
  }
  const digest = digestOfFile(source);
  mkdirSync(dirname(target), { recursive: true });
  if (existsSync(target)) {
    return {
      held: true,
      source,
      target,
      digest,
      reason: "the instruction file was already held by this round",
    };
  }
  copyFileSync(source, target);
  const copied = digestOfFile(target);
  if (copied !== digest) {
    // The copy is not the file: the original stays where it is and the copy
    // is removed. Nothing is lost and the round refuses to continue.
    try {
      unlinkSync(target);
    } catch {
      // The copy is left where it is; it is a file of the temporary root.
    }
    return {
      held: false,
      source,
      target,
      digest,
      reason:
        "the copy of the instruction file does not have its content; the original was not touched",
    };
  }
  unlinkSync(source);
  return { held: true, source, target, digest, reason: "the instruction file was held for the round" };
}

/** The result of the restore of the instruction file. */
export interface RestoreResult {
  restored: boolean;
  source: string;
  reason: string;
}

/**
 * Put the instruction file of the repository back.
 *
 * The file is put back only when it was taken by this round and only when
 * it is not there any more. The digest is compared before and after, so
 * that a file that was changed while it was held is reported instead of
 * being overwritten.
 */
export function restoreInstructionFile({
  source,
  target,
  digest,
}: {
  source: string;
  target: string;
  digest: string | null;
}): RestoreResult {
  if (!existsSync(target)) {
    return { restored: false, source, reason: "no instruction file was held" };
  }
  if (existsSync(source)) {
    return {
      restored: false,
      source,
      reason: "the repository holds an instruction file again; the held one was not put back",
    };
  }
  if (digest !== null && digest !== undefined) {
    const current = digestOfFile(target);
    if (current !== digest) {
      return {
        restored: false,
        source,
        reason:
          "the held instruction file does not have the content it had; it was not put back",
      };
    }
  }
  copyFileSync(target, source);
  const restored = digestOfFile(source);
  if (restored !== digestOfFile(target)) {
    return {
      restored: false,
      source,
      reason: "the restored instruction file does not have the content of the held one",
    };
  }
  try {
    unlinkSync(target);
  } catch {
    // The copy stays in the temporary root; the repository holds the file
    // again and the round says so.
  }
  return { restored: true, source, reason: "the instruction file is back" };
}
