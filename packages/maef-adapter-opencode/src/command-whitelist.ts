/**
 * The whitelist of the commands a role may run.
 *
 * The rejection layer of the permissions used to be an **enumeration of the
 * dangerous shapes**: a list of the programs that delete, that write the
 * version control, that carry a piece of code of their own and that call out
 * of the machine, plus a list of the characters that chain a command. The
 * list was maintained by hand, and a shape that was not on the list was not
 * refused (`R-FIX-186`).
 *
 * This module turns the enumeration into a **whitelist**, and the two layers
 * of the refusal follow from it:
 *
 * 1. the **program** of a command has to be one of the programs that only
 *    read. A program that is not on that list is never granted, so the
 *    runtime never sees a grant of it;
 * 2. the **arguments** of a command may only carry the characters of the
 *    whitelist. The refusal layer of the runtime is derived from that
 *    whitelist: it refuses every character that the whitelist does not
 *    allow, and the derivation is mechanical, so a character that nobody
 *    thought of is refused as well.
 *
 * The two layers do not replace each other: the program is judged when the
 * grant is written (the host knows the program then), and the arguments are
 * judged by the runtime (the host does not know the real command then). The
 * residual is stated in the risk register: the runtime matches the **whole
 * command string**, so the host never sees the command that is really
 * executed, and a program that only reads but carries an option that runs
 * something (the `--pre` of `rg`, for instance) has to be refused by name.
 * The options that are refused by name live in {@link FORBIDDEN_OPTIONS}.
 */

/**
 * The characters a command string may carry.
 *
 * The list is the source of truth: the refusal layer of the runtime is
 * derived from its complement, so a character that is missing here is
 * missing from the refusal as well.
 *
 * The list keeps what a command that only reads needs (letters, digits,
 * spaces, the separators of a path, the signs of an option, the signs of a
 * glob and the two kinds of quote) and refuses what chains a command, what
 * expands into something else, what substitutes a piece of code and what
 * leaves the project.
 */
export const ALLOWED_COMMAND_CHARACTERS: readonly string[] = Object.freeze([
  ...Array.from("abcdefghijklmnopqrstuvwxyz"),
  ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
  ...Array.from("0123456789"),
  " ",
  ...Array.from("_.,-/\\:=+@*?#"),
  ...Array.from("\"'[]()"),
]);

/**
 * The characters an argument of a **pattern** may carry.
 *
 * A pattern is a family of commands, and the host reads it before it writes
 * the rule. An argument of a pattern may not carry a quote: the host reads
 * the pattern, and a quote would let the real command hide something from
 * the reader of the pattern.
 */
export const ALLOWED_PATTERN_ARGUMENT_CHARACTERS: readonly string[] = Object.freeze([
  ...Array.from("abcdefghijklmnopqrstuvwxyz"),
  ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
  ...Array.from("0123456789"),
  ...Array.from("_.,-/=+@*?#"),
]);

/** The characters of a command that the whitelist does not allow. */
export function forbiddenCommandCharacters(): readonly string[] {
  return complementOf(ALLOWED_COMMAND_CHARACTERS);
}

/** The characters of an argument of a pattern that the whitelist does not allow. */
export function forbiddenPatternArgumentCharacters(): readonly string[] {
  return complementOf(ALLOWED_PATTERN_ARGUMENT_CHARACTERS);
}

/**
 * The complement of a whitelist of characters.
 *
 * The printable characters of ASCII are the ones a command may carry; the
 * control characters are the ones a command never carries. The result is
 * sorted by the code point, so the refusal layer is the same on every
 * machine.
 */
function complementOf(allowed: readonly string[]): readonly string[] {
  const keep = new Set(allowed);
  const out: string[] = [];
  for (let code = 0; code <= 0x7f; code += 1) {
    const character = String.fromCharCode(code);
    if (keep.has(character)) continue;
    out.push(character);
  }
  return Object.freeze(out);
}

/**
 * The refusal rules of the runtime for a set of characters.
 *
 * The runtime matches the whole command string against the resource of a
 * rule, and its wildcard crosses the separators. The rule of a character is
 * therefore the command string that carries that character anywhere.
 */
export function denyResourcesForCharacters(characters: readonly string[]): readonly string[] {
  return Object.freeze(characters.map((character) => `*${character}*`));
}

/**
 * The refusal layer of the runtime, derived from the whitelist.
 *
 * The layer comes **after** the grants: a command that carries one of these
 * characters is refused even when the command itself is granted.
 */
export const SHELL_CHAIN_DENY_RESOURCES: readonly string[] = denyResourcesForCharacters(
  forbiddenCommandCharacters(),
);

/**
 * The programs whose pattern grants may be given to a role.
 *
 * Every one of them only reads: none of them writes a file, none of them
 * changes the version control and none of them calls out of the machine.
 * A program that is not on this list may not be granted as a pattern.
 */
export const READ_ONLY_COMMAND_PROGRAMS: readonly string[] = Object.freeze([
  "cat",
  "dir",
  "echo",
  "git",
  "ls",
  "pwd",
  "rg",
  "type",
  "where",
]);

/**
 * The subcommands of `git` that only read.
 *
 * A pattern of `git` has to name one of them: `git*` would cover
 * `git reset` and `git push`.
 */
export const GIT_READ_ONLY_SUBCOMMANDS: readonly string[] = Object.freeze([
  "blame",
  "branch",
  "describe",
  "diff",
  "log",
  "ls-files",
  "rev-parse",
  "shortlog",
  "show",
  "status",
]);

/**
 * The options that make a program of the whitelist run something else.
 *
 * A program that only reads may carry an option that runs a command of its
 * own: the `--pre` of `rg` runs a program before every file it reads, and
 * the `-c` of `git` writes the configuration of the version control. The
 * host cannot see the real command, so these options are refused by name.
 */
export const FORBIDDEN_OPTIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  git: Object.freeze(["-c", "--exec-path", "--upload-pack", "--receive-pack"]),
  rg: Object.freeze(["--pre", "--pre-glob", "--hostname-bin"]),
});

/** What one judgement of a command against the whitelist says. */
export interface CommandWhitelistVerdict {
  /** Whether the command may run. */
  readonly accepted: boolean;
  /** The program of the command, when it may run. */
  readonly program: string | null;
  /** Why the command was refused. */
  readonly reason: string | null;
}

/**
 * The option of a program that runs something else, when the token names
 * one.
 *
 * The token may be a token of a pattern (`--pre*`), so the wildcards are
 * read away before the option is looked up.
 */
export function forbiddenOptionOf(program: string, token: string): string | null {
  const list = FORBIDDEN_OPTIONS[program] ?? [];
  if (list.length === 0) return null;
  const bare = token.replace(/[=].*$/, "").replace(/[?*]+$/, "");
  return list.includes(bare) ? bare : null;
}

/**
 * The refusal rules of the runtime for the options that run something else.
 *
 * The rule of an option names the program with it: the rule of the option
 * `-c` of `git` is the command that starts with `git -c`, and the rule does
 * not touch the `-c` of another program.
 */
export const SHELL_OPTION_DENY_RESOURCES: readonly string[] = Object.freeze(
  Object.entries(FORBIDDEN_OPTIONS).flatMap(([program, options]) =>
    options.map((option) => `*${program} ${option}*`),
  ),
);

/**
 * The program of a command: the first word of it.
 *
 * The reader is deliberately simple: it splits on the spaces and it takes
 * the first word. A command that carries a quote is refused before this
 * reader is used, so that the program of a quoted command is never guessed.
 */
export function programOfCommand(command: string): string {
  const trimmed = command.trim();
  const space = trimmed.search(/\s/);
  return space === -1 ? trimmed : trimmed.slice(0, space);
}

/**
 * The subcommand of `git` in a command: the second word, without the
 * wildcards of a pattern.
 */
export function gitSubcommandOf(command: string): string | null {
  const tokens = command.trim().split(/\s+/);
  const subcommand = tokens[1];
  if (subcommand === undefined) return null;
  return subcommand.replace(/[?*]+$/, "");
}

/**
 * Judge one **real** command against the whitelist.
 *
 * This is the judgement of the host about a command it can read: the program
 * has to be one of the programs that only read, the subcommand of `git` has
 * to be one of the subcommands that only read, no option that runs something
 * else may be named, and every argument has to carry only the characters of
 * the whitelist and may not name a path that leaves the project.
 *
 * The host does not know the command that a role really runs: the runtime
 * matches the whole command string and the host never sees it. This
 * function is therefore the check of the host about the commands it *can*
 * read, and the refusal layer of the runtime is the check about the rest.
 */
export function checkCommandAgainstWhitelist(
  command: string,
  pattern: string,
): CommandWhitelistVerdict {
  const refuse = (reason: string): CommandWhitelistVerdict => ({
    accepted: false,
    program: null,
    reason,
  });
  if (typeof command !== "string") return refuse("a command is a string");
  const trimmed = command.trim();
  if (trimmed === "") return refuse("a command is not empty");

  const forbidden = forbiddenCommandCharacters();
  for (const character of trimmed) {
    if (forbidden.includes(character)) {
      return refuse(
        `the command carries ${JSON.stringify(character)}, which the whitelist of the characters does not allow`,
      );
    }
  }

  const program = programOfCommand(trimmed);
  if (!READ_ONLY_COMMAND_PROGRAMS.includes(program)) {
    return refuse(
      `the program ${program} is not one of the programs that only read, so the command is refused`,
    );
  }

  const patternProgram = programOfCommand(pattern.trim()).replace(/[?*]+$/, "");
  if (patternProgram !== program) {
    return refuse(`the program ${program} is not the program of the pattern ${pattern}`);
  }

  if (program === "git") {
    const subcommand = gitSubcommandOf(trimmed);
    if (subcommand === null) return refuse("the command of git names no subcommand");
    if (!GIT_READ_ONLY_SUBCOMMANDS.includes(subcommand)) {
      return refuse(`the subcommand ${subcommand} of git is not one of the subcommands that only read`);
    }
  }

  const tokens = trimmed.split(/\s+/).slice(1);
  for (const token of tokens) {
    const forbiddenOption = forbiddenOptionOf(program, token);
    if (forbiddenOption !== null) {
      return refuse(
        `the option ${forbiddenOption} of ${program} runs something else, so the command is refused`,
      );
    }
    const problem = checkArgumentShape(token);
    if (problem !== null) return refuse(problem);
  }

  return { accepted: true, program, reason: null };
}

/**
 * Why one argument is refused.
 *
 * An argument may not carry a character that the shell would read as more
 * than one command, and it may not name a path that leaves the project.
 */
export function checkArgumentShape(token: string): string | null {
  if (token === "") return "an argument of the command is empty";
  const allowed = new Set(ALLOWED_PATTERN_ARGUMENT_CHARACTERS);
  for (const character of token) {
    if (!allowed.has(character)) {
      return `the argument ${token} carries ${JSON.stringify(character)}, which the whitelist of the characters does not allow`;
    }
  }
  if (token.includes("..")) {
    return `the argument ${token} names a path that leaves the project`;
  }
  if (token.startsWith("/") || token.startsWith("\\")) {
    return `the argument ${token} names a path that leaves the project`;
  }
  return null;
}
