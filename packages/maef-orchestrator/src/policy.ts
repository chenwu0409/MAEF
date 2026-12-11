/**
 * The policy of one task.
 *
 * A human writes the policy. Every scope a role asks for has to be a part
 * of it: files, commands and network. A role that asks for something
 * outside the policy does not get a smaller scope, it gets nothing: the
 * whole decision is refused.
 *
 * Two rules matter and are easy to get wrong:
 *
 * 1. A request is checked on its own shape first. A request that is not a
 *    safe relative path, or that chains commands, is refused even when it
 *    starts with a granted string. Only a request that survives its own
 *    check is compared with the granted scope.
 * 2. The comparison is on components, not on characters. "packages/x" does
 *    not grant "packages/x-private", and "packages/x/../../outside" is not
 *    inside "packages/x".
 *
 * The granted file scope has three explicit forms, so that a directory and
 * a file are never confused:
 *
 *   "packages/x/**"   the directory and everything below it
 *   "packages/x/*"    the direct children of the directory
 *   "packages/x/y.ts" exactly this path
 *
 * This is a control-layer check on strings. It is not a file system
 * isolation: it does not stop a role from touching a file it was not
 * given, it only stops the host from handing out a scope that says so.
 */

import type { TaskPolicy } from "./types.js";

export interface PolicyViolation {
  readonly field: "files" | "commands" | "network" | "budget" | "wall_clock";
  readonly value: string;
  readonly reason: string;
}

/** The characters that turn one command into a chain of commands. */
const COMMAND_METACHARACTERS = /[;&|`$><\n\r]/;
const WINDOWS_DRIVE = /^[A-Za-z]:/;
const RESERVED_DEVICE_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/** How the granted path covers the paths below it. */
export type PathRuleKind = "exact" | "children" | "subtree";

export interface ParsedPathRule {
  readonly kind: PathRuleKind;
  /** The components of the rule without its wildcard. */
  readonly base: readonly string[];
}

/** Normalise a path for the comparison: the separators of one platform. */
export function normalisePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
}

/** The components of a path, without "." and without empty parts. */
export function pathComponents(path: string): string[] {
  return normalisePath(path)
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

/**
 * Whether a path is relative and stays inside the project.
 *
 * The check refuses the shapes that have more than one meaning: an
 * absolute path, a Windows drive, a UNC share, a home directory, a
 * traversal, an alternate data stream, a component that ends in a dot or
 * a space and a reserved device name.
 */
export function isSafeRelativePath(path: string): boolean {
  if (typeof path !== "string") return false;
  if (path.trim() === "") return false;
  if (CONTROL_CHARACTERS.test(path)) return false;
  if (path.startsWith("/") || path.startsWith("\\")) return false;
  if (WINDOWS_DRIVE.test(path)) return false;
  if (path.startsWith("~")) return false;
  if (path.includes("\\\\")) return false;
  const parts = pathComponents(path);
  if (parts.length === 0) return false;
  for (const part of parts) {
    if (part === "..") return false;
    if (part.includes(":")) return false;
    if (part.endsWith(" ") || part.endsWith(".")) return false;
    if (RESERVED_DEVICE_NAMES.test(part)) return false;
  }
  return true;
}

/** Whether a command is one command and no chain of commands. */
export function isSafeCommand(command: string): boolean {
  if (typeof command !== "string") return false;
  if (command.trim() === "") return false;
  if (CONTROL_CHARACTERS.test(command)) return false;
  if (COMMAND_METACHARACTERS.test(command)) return false;
  return true;
}

/**
 * The suffix of a granted command that carries its arguments.
 *
 * A command is granted as the whole string, so a command that takes an
 * argument would need one grant line per argument. The one form that is
 * written down here is the standing helper that reads its own arguments:
 * the grant ends with this marker, and the helper itself refuses an
 * argument that it cannot use.
 *
 * The marker is a wildcard for the runtime, so the rules of the runtime
 * are not widened here: the arguments are checked on their own shape (no
 * chain, no redirection, no path that leaves the project) before they are
 * accepted.
 */
export const COMMAND_ARGUMENTS_MARKER = " *";

/** The two forms of a granted command: the command itself, or the command with its arguments. */
export interface ParsedCommandRule {
  readonly kind: "exact" | "with_arguments";
  /** The command without the marker. */
  readonly base: string;
}

/**
 * Parse one granted command.
 *
 * The rule says what it covers: a command without the marker is that
 * command, a command with the marker is that command with its arguments.
 * A command that carries another wildcard is refused: a pattern is not a
 * command.
 */
export function parseCommandRule(rule: string): ParsedCommandRule | null {
  if (typeof rule !== "string") return null;
  const trimmed = rule.trim();
  if (trimmed === "") return null;
  if (trimmed.endsWith(COMMAND_ARGUMENTS_MARKER)) {
    const base = trimmed.slice(0, -COMMAND_ARGUMENTS_MARKER.length);
    if (base === "") return null;
    if (base.includes("*") || base.includes("?")) return null;
    if (!isSafeCommand(base)) return null;
    return { kind: "with_arguments", base };
  }
  if (trimmed.includes("*") || trimmed.includes("?")) return null;
  if (!isSafeCommand(trimmed)) return null;
  return { kind: "exact", base: trimmed };
}

/**
 * The interpreters a **script wildcard** may name.
 *
 * A script wildcard is the one form of a grant that carries a wildcard and
 * is still a grant: it says "the scripts of this directory that carry this
 * name", and the program that runs them has to be one of these. The list is
 * the one that the adapter uses for a grant that carries the marker of the
 * arguments, so that a helper and a script of a name are read the same way.
 */
export const SCRIPT_WILDCARD_INTERPRETERS: readonly string[] = Object.freeze([
  "bash",
  "cmd",
  "node",
  "powershell",
  "pwsh",
  "python",
  "sh",
]);

/**
 * The extensions a script wildcard may name.
 *
 * The extension is **fixed**: the wildcard is in the name of the file and
 * not in the extension, so that the grant names one kind of script and not
 * every file of the directory.
 */
export const SCRIPT_WILDCARD_EXTENSIONS: readonly string[] = Object.freeze([
  ".bat",
  ".cmd",
  ".exe",
  ".js",
  ".mjs",
  ".ps1",
  ".py",
  ".sh",
]);

/**
 * The name of the file of a script wildcard.
 *
 * The name carries at least one `*` and nothing but the characters that a
 * file name may carry. The `?` is not one of them: the wildcard of the
 * runtime crosses the separators, and a `?` that crosses a separator is a
 * file that lies deeper than the directory of the grant.
 */
const SCRIPT_WILDCARD_NAME = /^[A-Za-z0-9_-]*(?:\*[A-Za-z0-9_-]*)+$/;

/** One granted script wildcard, read. */
export interface ParsedScriptWildcard {
  readonly kind: "script_wildcard";
  /** The program that runs the script. */
  readonly interpreter: string;
  /** The directory of the script, relative to the project and literal. */
  readonly directory: string;
  /** The pattern of the name of the script, without its extension. */
  readonly name: string;
  /** The fixed extension of the script. */
  readonly extension: string;
}

/**
 * Parse one granted script wildcard.
 *
 * The form is `<interpreter> <directory>/<name>.<extension>`, in two parts
 * and no more: the program that runs the script, and one path. The rules
 * are the narrow ones, because a grant that carries a wildcard is a grant
 * of a family:
 *
 * 1. the program is one of the interpreters, and there is no other
 *    argument: a grant that names more than the program and the script is
 *    a grant of a command line and not of a script;
 * 2. the path is relative to the project: no drive, no absolute path, no
 *    `..`, and every directory of it is literal;
 * 3. the wildcard is in the name of the file and in no directory of it, and
 *    the directory is named: a grant without a directory would be a grant
 *    of every script of the project;
 * 4. the extension is fixed and is one of the extensions of a script.
 *
 * The rule covers **the scripts of the directory and of the directories
 * below it**: the wildcard of the runtime crosses the separators, so
 * `node build/scripts/*.mjs` is a grant of every `.mjs` file whose name
 * matches below `build/scripts`, and not only of the files that lie
 * directly in it. The host does not narrow that: the grant and the runtime
 * read the same wildcard, and a grant that the runtime reads wider than the
 * host reads is a grant that is written down wrongly.
 */
export function parseScriptWildcard(rule: string): ParsedScriptWildcard | null {
  return readScriptWildcard(rule).parsed;
}

/**
 * Why one grant is not a script wildcard, when it tries to be one.
 *
 * The function answers the question of the host: a grant that names a
 * script of an interpreter and is not written in the form of the script
 * wildcard is refused, and the reason says which of the rules of the form
 * it breaks. A grant that does not try to be a script wildcard has no
 * problem here, and the reason is empty.
 */
export function scriptWildcardProblem(rule: string): string | null {
  const trimmed = typeof rule === "string" ? rule.trim() : "";
  if (trimmed === "") return null;
  if (trimmed.endsWith(COMMAND_ARGUMENTS_MARKER)) return null;
  if (!trimmed.includes("*")) return null;
  const program = trimmed.split(/\s+/)[0] ?? "";
  if (!SCRIPT_WILDCARD_INTERPRETERS.includes(program)) return null;
  return readScriptWildcard(trimmed).reason;
}

/** What one reading of a grant says. */
interface ScriptWildcardReading {
  /** The grant, when it is a script wildcard. */
  readonly parsed: ParsedScriptWildcard | null;
  /** Why the grant is not a script wildcard. */
  readonly reason: string | null;
}

/** Read one grant once, and say what it is. */
function readScriptWildcard(rule: string): ScriptWildcardReading {
  const refuse = (reason: string): ScriptWildcardReading => ({ parsed: null, reason });
  const trimmed = typeof rule === "string" ? rule.trim() : "";
  if (trimmed === "") return refuse("the grant is empty");
  const tokens = trimmed.split(/\s+/);
  const program = tokens[0] ?? "";
  if (!SCRIPT_WILDCARD_INTERPRETERS.includes(program)) {
    return refuse(`the program ${program} is not one of the interpreters that may run a script`);
  }
  if (!trimmed.includes("*")) {
    return refuse("the grant names no script of a pattern");
  }
  if (tokens.length !== 2) {
    return refuse(
      `the grant has ${tokens.length} parts, and a script wildcard has two: the interpreter and the path of the script`,
    );
  }
  const path = (tokens[1] ?? "").replaceAll("\\", "/");
  if (path === "") return refuse("the grant names no path");
  if (path.includes(":")) return refuse("the path of the script names a drive");
  if (path.startsWith("/")) return refuse("the path of the script is absolute");
  const parts = path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    return refuse("the path of the script is not a plain relative path");
  }
  const directory = parts.slice(0, -1);
  if (directory.length === 0) {
    return refuse("the grant names no directory, so it would be a grant of every script of the project");
  }
  if (directory.some((part) => part.includes("*"))) {
    return refuse("the wildcard may only be in the name of the file and not in a directory");
  }
  const name = parts[parts.length - 1] ?? "";
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return refuse("the name of the script carries no extension");
  const extension = name.slice(dot);
  if (!SCRIPT_WILDCARD_EXTENSIONS.includes(extension.toLowerCase())) {
    return refuse(`the extension ${extension} is not one of the extensions of a script`);
  }
  const stem = name.slice(0, dot);
  if (!SCRIPT_WILDCARD_NAME.test(stem)) {
    return refuse("the name of the script carries a wildcard of a shape that is not allowed");
  }
  return {
    parsed: {
      kind: "script_wildcard",
      interpreter: program,
      directory: directory.join("/"),
      name: stem,
      extension,
    },
    reason: null,
  };
}

/**
 * Whether one concrete command lies inside one script wildcard.
 *
 * The comparison is the comparison of the runtime: the wildcard of the
 * runtime crosses the separators, so the wildcard of the grant does too.
 * The command has to be the interpreter and one path, the path has to lie
 * below the directory of the grant, and the name of the file has to match
 * the name of the grant and carry its extension.
 */
export function isInsideScriptWildcard(value: string, rule: ParsedScriptWildcard): boolean {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (trimmed === "") return false;
  const own = parseScriptWildcard(trimmed);
  if (own !== null) {
    // A grant that is a script wildcard is inside itself and inside
    // nothing else: the ceiling names the family, word for word.
    return (
      own.interpreter === rule.interpreter &&
      own.directory === rule.directory &&
      own.name === rule.name &&
      own.extension.toLowerCase() === rule.extension.toLowerCase()
    );
  }
  const tokens = trimmed.split(/\s+/);
  if (tokens.length !== 2) return false;
  if (tokens[0] !== rule.interpreter) return false;
  const path = (tokens[1] ?? "").replaceAll("\\", "/");
  if (path === "" || path.includes(":") || path.startsWith("/")) return false;
  const parts = path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return false;
  const prefix = `${rule.directory}/`;
  if (!path.toLowerCase().startsWith(prefix.toLowerCase())) return false;
  const rest = path.slice(prefix.length);
  if (!rest.toLowerCase().endsWith(rule.extension.toLowerCase())) return false;
  const stem = rest.slice(0, rest.length - rule.extension.length);
  return scriptNameMatches(stem, rule.name);
}

/**
 * Whether one name of a file matches the name of a script wildcard.
 *
 * The wildcard of the name crosses the separators, because the wildcard of
 * the runtime does: the grant covers the scripts of the directories below
 * the directory of the grant as well.
 */
function scriptNameMatches(name: string, pattern: string): boolean {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "i").test(name);
}

/**
 * The characters that a quoted argument may not carry.
 *
 * A quoted argument is a literal: it may hold spaces and punctuation, but
 * it may not chain a command, redirect, expand a variable or write a file
 * on its own. The chain characters are already refused for the whole
 * command; they are refused here as well so that the rule of one argument
 * does not depend on where the argument sits.
 */
const QUOTED_ARGUMENT_FORBIDDEN = /[;&|`$><\n\r]/;

/** One argument of a granted command, as the host reads it. */
export interface ParsedCommandArgument {
  /** The argument without its quotes. */
  readonly value: string;
  /** Whether the argument was written in quotes. */
  readonly quoted: boolean;
}

/**
 * Read the arguments of a granted command.
 *
 * The arguments are read as they are written, and a quoted argument keeps
 * its spaces: `grep -n "two words" src` is three arguments and not five.
 * An argument that opens a quote and never closes it is not an argument:
 * the reading fails and the command is refused.
 *
 * The function is pure: it reads a text and it writes nothing.
 */
export function parseCommandArguments(text: string): readonly ParsedCommandArgument[] | null {
  if (typeof text !== "string") return null;
  const args: ParsedCommandArgument[] = [];
  let value = "";
  let quoted = false;
  let open: '"' | "'" | null = null;
  for (const character of text) {
    if (open !== null) {
      if (character === open) {
        open = null;
        continue;
      }
      value += character;
      continue;
    }
    if (character === '"' || character === "'") {
      open = character;
      quoted = true;
      continue;
    }
    if (/\s/.test(character)) {
      if (value !== "" || quoted) {
        args.push({ value, quoted });
        value = "";
        quoted = false;
      }
      continue;
    }
    value += character;
  }
  if (open !== null) return null;
  if (value !== "" || quoted) args.push({ value, quoted });
  return args;
}

/**
 * Whether one argument names a path that stays inside the project.
 *
 * An argument that names no path at all is inside the project: a flag is
 * a flag. An argument that names a path has to stay inside the project, so
 * that the helper never reads a file it may not read.
 */
function argumentPathIsInside(value: string): boolean {
  if (value.startsWith("/") || value.startsWith("\\")) return false;
  if (WINDOWS_DRIVE.test(value)) return false;
  return !value.split(/[\\/]/).some((part) => part === "..");
}

/**
 * Whether the arguments of a granted command are safe on their own.
 *
 * The arguments may not chain another command, redirect, expand a
 * variable or name a path outside the project. A token that names a path
 * has to stay inside the project, so that the helper never reads a file
 * it may not read.
 *
 * Two forms were opened to the arguments, and both of them are the reason
 * a grant of one line can stand for a family of uses:
 *
 * 1. A **quoted literal**: `"two words"` is one argument, and the literal
 *    may not chain a command or write a file on its own. A search that
 *    needs a phrase does not need a grant of its own for every phrase.
 * 2. A **path pattern**: a path that carries a wildcard, such as the
 *    Java sources below one directory, is a pattern of paths inside the
 *    project. The wildcard may not reach outside: an argument that names
 *    an absolute path or a path that walks up is still refused, with the
 *    wildcard in it or not. The marker of the arguments on its own is not
 *    a pattern of paths: it is the shape of a grant, and a request that
 *    carries it is refused.
 *
 * The function is pure: it reads a text and it writes nothing.
 */
export function isSafeCommandArguments(text: string): boolean {
  if (typeof text !== "string") return false;
  if (text.trim() === "") return false;
  if (CONTROL_CHARACTERS.test(text)) return false;
  if (COMMAND_METACHARACTERS.test(text)) return false;
  const args = parseCommandArguments(text);
  if (args === null) return false;
  if (args.length === 0) return false;
  for (const arg of args) {
    if (arg.value === "") return false;
    if (arg.quoted) {
      if (QUOTED_ARGUMENT_FORBIDDEN.test(arg.value)) return false;
      if (!argumentPathIsInside(arg.value)) return false;
      continue;
    }
    if (arg.value.includes("*") || arg.value.includes("?")) {
      // The marker of the arguments is the shape of a **grant**, not the
      // shape of a request: a request that carries the marker asks for a
      // pattern, and the runtime refuses it. The pattern of a path is
      // another thing: it names the files below one directory of the
      // project, it may not reach outside, and the check of the path below
      // is the same for a pattern and for a plain path.
      if (arg.value === "*" || arg.value === "?") return false;
      if (!argumentPathIsInside(arg.value)) return false;
      continue;
    }
    if (!argumentPathIsInside(arg.value)) return false;
  }
  return true;
}

/**
 * The relation of two paths, compared on their components.
 *
 * The comparison is the one of the scope: a path that lies below another
 * one is inside it, and a path that only shares a prefix with another one
 * is not. The relation is computed on the components and not on the
 * characters, so that `packages/x` does not cover `packages/x-private`.
 *
 * The comparison may ignore the case. A file system of Windows does not
 * hold two files whose names differ only in their case, so a path that
 * differs only in its case names the same place there. The relation with
 * the case ignored is therefore a relation of the **places**, and a
 * conflict of the write surfaces has to be looked for with it.
 */
export type PathRelation = "equal" | "ancestor" | "descendant" | "none";

export function comparePathRelation(
  left: string,
  right: string,
  options: { readonly caseInsensitive?: boolean } = {},
): PathRelation {
  const a = pathComponents(left);
  const b = pathComponents(right);
  if (a.length === 0 || b.length === 0) return "none";
  const same = (x: string, y: string): boolean =>
    options.caseInsensitive === true ? x.toLowerCase() === y.toLowerCase() : x === y;
  const aInB = a.length <= b.length && a.every((part, index) => same(part, b[index] ?? ""));
  const bInA = b.length <= a.length && b.every((part, index) => same(part, a[index] ?? ""));
  if (aInB && bInA) return "equal";
  if (aInB) return "ancestor";
  if (bInA) return "descendant";
  return "none";
}

/** Whether a network entry is a host and not a URL. */
export function isSafeHost(host: string): boolean {
  if (typeof host !== "string") return false;
  if (host.trim() === "") return false;
  if (host.includes("/") || host.includes("@") || host.includes(":")) return false;
  if (CONTROL_CHARACTERS.test(host)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(host);
}

/**
 * Parse one granted path rule.
 *
 * The rule says what it covers: "**" is the directory and everything
 * below it, "*" is the direct children, no wildcard is the path itself.
 * A rule that is not a safe relative path is refused.
 */
export function parsePathRule(rule: string): ParsedPathRule | null {
  if (typeof rule !== "string") return null;
  const trimmed = rule.trim();
  if (trimmed === "") return null;
  if (trimmed.endsWith("/**")) {
    const base = trimmed.slice(0, -3);
    if (!isSafeRelativePath(base) && base !== "") return null;
    return { kind: "subtree", base: pathComponents(base) };
  }
  if (trimmed.endsWith("/*")) {
    const base = trimmed.slice(0, -2);
    if (!isSafeRelativePath(base)) return null;
    return { kind: "children", base: pathComponents(base) };
  }
  if (!isSafeRelativePath(trimmed)) return null;
  return { kind: "exact", base: pathComponents(trimmed) };
}

/**
 * Check the policy a human wrote.
 *
 * A policy that names an absolute path or a command chain is refused: the
 * policy is the ceiling of the run, and a ceiling with a hole in it is not
 * a ceiling.
 */
export function validateTaskPolicy(policy: TaskPolicy): PolicyViolation[] {
  const violations: PolicyViolation[] = [];
  for (const path of policy.files) {
    if (parsePathRule(path) === null) {
      violations.push({
        field: "files",
        value: path,
        reason: "the path rule is not a relative path inside the project",
      });
    }
  }
  for (const command of policy.commands) {
    if (!isSafeCommand(command)) {
      violations.push({ field: "commands", value: command, reason: "the command chains other commands" });
      continue;
    }
    // The script wildcard is a grant of its own: it names the scripts of a
    // directory, and it is read by the rules of its own form.
    if (parseScriptWildcard(command) !== null) continue;
    if (parseCommandRule(command) === null) {
      const problem = scriptWildcardProblem(command);
      violations.push({
        field: "commands",
        value: command,
        reason:
          problem === null
            ? "the command is not a command: a wildcard other than the marker of the arguments is a pattern"
            : `the command is not a command: ${problem}`,
      });
    }
  }
  for (const host of policy.network) {
    if (!isSafeHost(host)) {
      violations.push({ field: "network", value: host, reason: "the entry is not a host name" });
    }
  }
  for (const [role, paths] of Object.entries(policy.roleWrites ?? {})) {
    if (!["orchestrator", "builder", "guardian"].includes(role) || !Array.isArray(paths)) violations.push({field:"files",value:role,reason:"invalid role write ceiling"});
    else violations.push(...checkScopeSubset("files", paths, policy.files));
  }
  for (const [role, commands] of Object.entries(policy.roleCommands ?? {})) {
    if (!["orchestrator", "builder", "guardian"].includes(role) || !Array.isArray(commands)) violations.push({field:"commands",value:role,reason:"invalid role command ceiling"});
    else {
      // A grant of a role is compared with the ceiling of the task as a
      // grant and not as a request: a line that carries the marker of the
      // arguments is a line the human wrote down, and the line itself is
      // inside a ceiling that carries the same line. The check of a request
      // reads the marker as a request for a pattern and refuses it, which
      // is right for a request and wrong for a grant.
      const outside = checkScopeSubset("commands", commands, policy.commands)
        .filter((violation) => !policy.commands.includes(violation.value));
      violations.push(...outside);
    }
  }
  if (!Number.isInteger(policy.budget) || policy.budget < 0) {
    violations.push({ field: "budget", value: String(policy.budget), reason: "the budget is not a number of dispatches" });
  }
  if (!Number.isInteger(policy.wallClockMs) || policy.wallClockMs <= 0) {
    violations.push({
      field: "wall_clock",
      value: String(policy.wallClockMs),
      reason: "the wall clock budget is not a number of milliseconds",
    });
  }
  if (!Number.isInteger(policy.requestTimeoutMs) || policy.requestTimeoutMs <= 0) {
    violations.push({
      field: "wall_clock",
      value: String(policy.requestTimeoutMs),
      reason: "the deadline of one request is not a number of milliseconds",
    });
  }
  return violations;
}

/**
 * Check that every requested entry is inside the granted scope.
 *
 * Every request is checked on its own shape first. Only a request that
 * survives that check is compared with the granted scope, and the
 * comparison is exact: a command is the granted command, a host is the
 * granted host, and a path is the granted path or lies below a granted
 * directory rule.
 */
export function checkScopeSubset(
  field: "files" | "commands" | "network",
  requested: readonly string[],
  granted: readonly string[],
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];
  for (const value of requested) {
    const shape = ownShapeProblem(field, value);
    if (shape !== null) {
      violations.push({ field, value, reason: shape });
      continue;
    }
    if (!granted.some((allowed) => isInsideScope(field, value, allowed))) {
      violations.push({
        field,
        value,
        reason: `the request is outside the scope the human granted for ${field}`,
      });
    }
  }
  return violations;
}

/** Why a request is unsafe on its own, before the granted scope is read. */
export function ownShapeProblem(
  field: "files" | "commands" | "network",
  value: string,
): string | null {
  if (field === "files") {
    if (!isSafeRelativePath(value)) {
      return "the request is not a relative path inside the project";
    }
    return null;
  }
  if (field === "commands") {
    if (!isSafeCommand(value)) {
      return "the request chains other commands";
    }
    return null;
  }
  if (!isSafeHost(value)) {
    return "the request is not a host name";
  }
  return null;
}

/**
 * Whether one request lies inside one granted entry.
 *
 * A command is inside a granted command when it is exactly that command:
 * an extra argument has to be granted in full, unless the grant carries
 * the marker of the arguments, and then the arguments are read as the
 * arguments of that one command. A command is inside a granted **script
 * wildcard** when it is one of the scripts of the directory that the
 * wildcard names. A host is inside a granted
 * host when it is exactly that host, or when the granted host was written
 * with the explicit wildcard prefix. A path is inside a granted rule when
 * the rule covers it.
 */
export function isInsideScope(field: "files" | "commands" | "network", value: string, allowed: string): boolean {
  if (field === "files") {
    const rule = parsePathRule(allowed);
    if (rule === null) return false;
    const parts = pathComponents(value);
    if (parts.length === 0) return false;
    if (rule.kind === "exact") {
      return parts.length === rule.base.length && parts.every((part, index) => part === rule.base[index]);
    }
    if (rule.kind === "children") {
      return parts.length === rule.base.length + 1 && startsWithComponents(parts, rule.base);
    }
    return startsWithComponents(parts, rule.base);
  }
  if (field === "commands") {
    // A script wildcard is a family of commands: the request is one script
    // of the directory, and the comparison is the comparison of the
    // runtime.
    const script = parseScriptWildcard(allowed);
    if (script !== null) return isInsideScriptWildcard(value, script);
    const rule = parseCommandRule(allowed);
    if (rule === null) return false;
    if (rule.kind === "exact") return value === rule.base;
    // A grant that carries its arguments covers the command with those
    // arguments, and nothing else: the arguments are checked on their own
    // shape before they are accepted.
    if (!value.startsWith(`${rule.base} `)) return false;
    return isSafeCommandArguments(value.slice(rule.base.length + 1));
  }
  const host = value.toLowerCase();
  const root = allowed.toLowerCase();
  if (root.startsWith("*.")) {
    const base = root.slice(2);
    return host.endsWith(`.${base}`) && host !== base;
  }
  return host === root;
}

function startsWithComponents(parts: readonly string[], base: readonly string[]): boolean {
  if (base.length === 0) return true;
  if (parts.length < base.length) return false;
  return base.every((part, index) => parts[index] === part);
}
