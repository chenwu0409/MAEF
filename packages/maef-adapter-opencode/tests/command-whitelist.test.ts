import { describe, expect, it } from "vitest";
import {
  ALLOWED_COMMAND_CHARACTERS,
  checkCommandAgainstWhitelist,
  denyResourcesForCharacters,
  forbiddenCommandCharacters,
  forbiddenOptionOf,
  FORBIDDEN_OPTIONS,
  GIT_READ_ONLY_SUBCOMMANDS,
  READ_ONLY_COMMAND_PROGRAMS,
  SHELL_CHAIN_DENY_RESOURCES,
  SHELL_OPTION_DENY_RESOURCES,
} from "../src/command-whitelist";
import { checkCommandPattern } from "../src/role-permissions";

/**
 * The refusal layer of the runtime used to be an enumeration of the
 * dangerous shapes, and a shape that was not on the list was not refused
 * (`R-FIX-186`). The layer is now derived from a whitelist of the characters
 * a command may carry, and these cases are the ones that keep the
 * derivation honest.
 */
describe("the whitelist of the commands", () => {
  it("refuses every character that the whitelist does not allow", () => {
    const allowed = new Set(ALLOWED_COMMAND_CHARACTERS);
    const forbidden = forbiddenCommandCharacters();
    expect(forbidden.length).toBeGreaterThan(0);
    for (const character of forbidden) {
      expect(allowed.has(character)).toBe(false);
      expect(SHELL_CHAIN_DENY_RESOURCES).toContain(`*${character}*`);
    }
  });

  it("refuses the characters that chain a command or expand into one", () => {
    for (const character of ["&", "|", ";", "<", ">", "$", "`", "%", "^", "!", "~", "\n", "\r"]) {
      expect(forbiddenCommandCharacters()).toContain(character);
      expect(SHELL_CHAIN_DENY_RESOURCES).toContain(`*${character}*`);
    }
  });

  it("keeps the characters that a command that only reads needs", () => {
    for (const character of ["a", "Z", "0", " ", ".", "/", "\\", ":", "=", "-", "_", "*", "?"]) {
      expect(forbiddenCommandCharacters()).not.toContain(character);
    }
  });

  it("derives the refusal rules mechanically", () => {
    expect(denyResourcesForCharacters(["&", "%"])).toEqual(["*&*", "*%*"]);
  });

  it("names the program with the option that runs something else", () => {
    expect(SHELL_OPTION_DENY_RESOURCES).toContain("*rg --pre*");
    expect(SHELL_OPTION_DENY_RESOURCES).toContain("*git -c*");
    expect(forbiddenOptionOf("rg", "--pre")).toBe("--pre");
    expect(forbiddenOptionOf("rg", "--pre=cmd")).toBe("--pre");
    expect(forbiddenOptionOf("rg", "-n")).toBeNull();
  });

  it("names only the programs that only read", () => {
    expect(READ_ONLY_COMMAND_PROGRAMS).toContain("rg");
    expect(READ_ONLY_COMMAND_PROGRAMS).not.toContain("rm");
    expect(GIT_READ_ONLY_SUBCOMMANDS).toContain("status");
    expect(GIT_READ_ONLY_SUBCOMMANDS).not.toContain("push");
    expect(Object.keys(FORBIDDEN_OPTIONS).every((program) => READ_ONLY_COMMAND_PROGRAMS.includes(program))).toBe(
      true,
    );
  });
});

/**
 * The judgement of the host about a command it can read.
 *
 * The host never sees the command that a role really runs: the runtime
 * matches the whole command string. The judgement below is therefore the
 * check of the host about the commands it *can* read, and the refusal layer
 * of the runtime is the check about the rest.
 */
describe("the judgement of one command", () => {
  it("accepts a command that only reads inside the project", () => {
    const verdict = checkCommandAgainstWhitelist("rg -n foo src", "rg*");
    expect(verdict.accepted).toBe(true);
    expect(verdict.program).toBe("rg");
  });

  it("refuses a program that is not one of the programs that only read", () => {
    const verdict = checkCommandAgainstWhitelist("rm -rf src", "rg*");
    expect(verdict.accepted).toBe(false);
    expect(verdict.reason).toContain("rm");
  });

  it("refuses a subcommand of git that writes the version control", () => {
    expect(checkCommandAgainstWhitelist("git push origin main", "git*").accepted).toBe(false);
    expect(checkCommandAgainstWhitelist("git status --short", "git*").accepted).toBe(true);
  });

  it("refuses a command that chains another command", () => {
    const verdict = checkCommandAgainstWhitelist("echo hi & del x", "echo*");
    expect(verdict.accepted).toBe(false);
    expect(verdict.reason).toContain("&");
  });

  it("refuses a command that expands into another command", () => {
    expect(checkCommandAgainstWhitelist("echo %PATH%", "echo*").accepted).toBe(false);
    expect(checkCommandAgainstWhitelist("echo ^& del x", "echo*").accepted).toBe(false);
  });

  it("refuses a program that only reads but carries an option that runs something else", () => {
    const verdict = checkCommandAgainstWhitelist("rg --pre del x .", "rg*");
    expect(verdict.accepted).toBe(false);
    expect(verdict.reason).toContain("--pre");
  });

  it("refuses an argument that names a path that leaves the project", () => {
    expect(checkCommandAgainstWhitelist("cat ../secret", "cat*").accepted).toBe(false);
    expect(checkCommandAgainstWhitelist("cat /etc/passwd", "cat*").accepted).toBe(false);
  });

  it("refuses a command of another program than the pattern", () => {
    expect(checkCommandAgainstWhitelist("echo hi", "rg*").accepted).toBe(false);
  });
});

/**
 * The reader of a pattern.
 *
 * A pattern is a family of commands, and the host reads it before it writes
 * the rule. The reader refuses a pattern that carries a character the shell
 * would read as more than one command, and a pattern that names an option
 * that runs something else.
 */
describe("the reader of a pattern", () => {
  it("refuses a pattern that carries a character that chains a command", () => {
    expect(checkCommandPattern("echo*").accepted).toBe(true);
    expect(checkCommandPattern("echo* & del x").accepted).toBe(false);
    expect(checkCommandPattern("echo %PATH%*").accepted).toBe(false);
  });

  it("refuses a pattern that names an option that runs something else", () => {
    const verdict = checkCommandPattern("rg --pre*");
    expect(verdict.accepted).toBe(false);
    expect(verdict.reason).toContain("--pre");
  });
});
