import { describe, expect, it } from "vitest";
import {
  isInsideScope,
  isSafeCommandArguments,
  parseCommandArguments,
  parseCommandRule,
} from "../src/policy";

/**
 * The command surface of a role, read as a family of uses.
 *
 * The grant of one line is the command with its arguments, and the
 * arguments are checked on their own shape. These tests fix the two forms
 * that were opened to the arguments: a quoted literal and a path pattern.
 * A grant of one line has to be able to stand for a real inspection of a
 * project, or every use of it needs a grant of its own.
 */

describe("the arguments of a granted command", () => {
  it("reads a quoted literal as one argument", () => {
    const args = parseCommandArguments('-n "two words" src');
    expect(args).not.toBeNull();
    expect(args?.map((entry) => entry.value)).toEqual(["-n", "two words", "src"]);
    expect(args?.[1]?.quoted).toBe(true);
  });

  it("refuses an argument that opens a quote and never closes it", () => {
    expect(parseCommandArguments('-n "two words')).toBeNull();
    expect(isSafeCommandArguments('-n "two words')).toBe(false);
  });

  it("accepts a quoted literal", () => {
    expect(isSafeCommandArguments('-n "two words"')).toBe(true);
    expect(isSafeCommandArguments('"TODO: fix"')).toBe(true);
  });

  it("refuses a quoted literal that chains a command or redirects", () => {
    expect(isSafeCommandArguments('"a && b"')).toBe(false);
    expect(isSafeCommandArguments('"a > out.txt"')).toBe(false);
    expect(isSafeCommandArguments('"a | b"')).toBe(false);
    expect(isSafeCommandArguments('"a `b`"')).toBe(false);
  });

  it("accepts a path pattern inside the project", () => {
    expect(isSafeCommandArguments("src/main/java/**/*.java")).toBe(true);
    expect(isSafeCommandArguments("--include=*.java")).toBe(true);
  });

  it("refuses a pattern that reaches outside the project", () => {
    expect(isSafeCommandArguments("src/../../outside/*.java")).toBe(false);
    expect(isSafeCommandArguments("/etc/*.conf")).toBe(false);
  });

  it("refuses a path that leaves the project", () => {
    expect(isSafeCommandArguments("/etc/passwd")).toBe(false);
    expect(isSafeCommandArguments("C:/Windows/System32")).toBe(false);
    expect(isSafeCommandArguments("src/../../outside")).toBe(false);
    expect(isSafeCommandArguments('"C:/Windows/System32"')).toBe(false);
  });

  it("refuses a chain of commands in the arguments", () => {
    expect(isSafeCommandArguments("a && b")).toBe(false);
    expect(isSafeCommandArguments("a ; b")).toBe(false);
    expect(isSafeCommandArguments("a > b")).toBe(false);
    expect(isSafeCommandArguments("a $HOME")).toBe(false);
  });
});

describe("one grant of one line, a family of uses", () => {
  it("covers a quoted use and a pattern use of the same command", () => {
    const granted = "grep *";
    expect(parseCommandRule(granted)?.kind).toBe("with_arguments");
    expect(isInsideScope("commands", 'grep -n "two words" src', granted)).toBe(true);
    expect(isInsideScope("commands", "grep -rn --include=*.java TODO src", granted)).toBe(true);
  });

  it("does not cover another command", () => {
    expect(isInsideScope("commands", "git status", "grep *")).toBe(false);
  });

  it("does not cover a chain of the granted command", () => {
    expect(isInsideScope("commands", "grep TODO src && rm -rf .", "grep *")).toBe(false);
  });
});
