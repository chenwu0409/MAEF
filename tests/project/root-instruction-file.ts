import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * The root instruction file of the repository, and the three states it can
 * be in.
 *
 * While a round runs, the runner holds the root instruction file of the
 * repository away: it copies it into the materials of the round and removes
 * it from the repository, and it puts it back when the round ends. A check
 * that reads the file has to be able to tell that state from a repository
 * that has no instruction file at all, and it has to be able to say which
 * of the two it is. Otherwise the check dies with a missing-file error and
 * the reader is told nothing.
 */
export type RootInstructionFileVerdict =
  | {
      /** The file is in the repository. */
      readonly state: "present";
      /** The text of the file. */
      readonly text: string;
      /** What the check can say about it. */
      readonly note: string;
    }
  | {
      /**
       * The file is not in the repository, and a round is holding it.
       *
       * The text is the text of the held copy: the check can read it.
       */
      readonly state: "held_for_a_round";
      readonly text: string;
      readonly note: string;
    }
  | {
      /** The file is nowhere: the repository has no root instruction file. */
      readonly state: "absent";
      readonly text: null;
      readonly note: string;
    };

/** The name of the root instruction file of a repository. */
const INSTRUCTION_FILE = "AGENTS.md";

/** Where a round keeps the instruction file while it holds it. */
const HELD_RELATIVE = ["materials", "held-instruction-file", INSTRUCTION_FILE];

/**
 * The places where the runtime data of the rounds may live.
 *
 * The runtime root is a property of the machine, not of the repository. The
 * environment names it when it is set; the two usual places are tried when
 * it is not. A wrong guess costs nothing: it only means that a file that
 * is held is reported as absent.
 */
export function runtimeRootsOf(repoRoot: string): string[] {
  const roots: string[] = [];
  const fromEnvironment = process.env["MAEF_RUNTIME_ROOT"];
  if (fromEnvironment && fromEnvironment.trim() !== "") roots.push(resolve(fromEnvironment.trim()));
  const base = resolve(repoRoot);
  roots.push(join(base, "..", "maef-runtime"));
  roots.push(join(base, "..", "..", "maef-runtime"));
  return [...new Set(roots)];
}

/** Every held copy of the instruction file that the runtime roots hold. */
function heldCopies(runtimeRoot: string): string[] {
  const projects = join(runtimeRoot, "projects");
  if (!existsSync(projects)) return [];
  const found: string[] = [];
  for (const project of safeEntries(projects)) {
    const runs = join(projects, project, "runs");
    if (!existsSync(runs)) continue;
    for (const run of safeEntries(runs)) {
      const held = join(runs, run, ...HELD_RELATIVE);
      if (existsSync(held) && statSync(held).isFile()) found.push(held);
    }
  }
  return found;
}

function safeEntries(directory: string): string[] {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/**
 * Read the root instruction file of a repository and say which of the
 * three states it is in.
 */
export function readRootInstructionFile(
  repoRoot: string,
  runtimeRoots: readonly string[] = runtimeRootsOf(repoRoot),
): RootInstructionFileVerdict {
  const source = join(resolve(repoRoot), INSTRUCTION_FILE);
  if (existsSync(source)) {
    return {
      state: "present",
      text: readFileSync(source, "utf8"),
      note: "the root instruction file is in the repository",
    };
  }
  for (const runtimeRoot of runtimeRoots) {
    for (const held of heldCopies(runtimeRoot)) {
      return {
        state: "held_for_a_round",
        text: readFileSync(held, "utf8"),
        note: `the root instruction file is held for a running round (${held}); the check reads the held copy`,
      };
    }
  }
  return {
    state: "absent",
    text: null,
    note: "the repository holds no root instruction file, and no running round holds one",
  };
}
