/**
 * The permission rules of the three roles of a team.
 *
 * The runtime of OpenCode 2.3.0 decides with a list of rules of the shape
 * `{ action, resource, effect }`. The rules of a session are the rules of
 * its agent followed by the rules of the session, and the **last** rule
 * that matches decides. A rule of the session therefore overrides the rule
 * of the agent, and a grant that comes after the complete deny wins over
 * it. The source of the pinned commit
 * `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7` proves it:
 *
 * - `packages/core/src/permission.ts` merges the rules of the agent and the
 *   rules of the session and evaluates them with `findLast`;
 * - `packages/core/src/util/wildcard.ts` turns `*` into `.*` and anchors
 *   the pattern, so a wildcard of the runtime crosses the directories;
 * - `packages/core/src/tool/tool.ts` removes a tool from the catalogue of a
 *   session when the **last** rule of its action denies the resource `*`.
 *   A role that has no grant for an action therefore does not even see the
 *   tool of that action.
 *
 * What the runtime matches, as the same source proves:
 *
 * - `read` the resource is the path of the file, relative to the directory
 *   of the session;
 * - `edit` the resource is the path of the file that is written, relative
 *   to the directory of the session;
 * - `shell` the resource is the **whole command**, not a prefix of it.
 *
 * Two limits of the runtime are honoured here instead of being papered
 * over:
 *
 * 1. A rule of the task that the runtime cannot express exactly is
 *    refused. The direct children of a directory (`a/*` in the vocabulary
 *    of the task) cannot be expressed: the wildcard of the runtime covers
 *    the whole subtree below it. A grant is never widened to make it fit.
 * 2. A command is granted as the whole string. A command that carries a
 *    wildcard is a pattern for the runtime and not a command, and it is
 *    refused **unless** it is one of the three forms that are written down
 *    here.
 *
 * A grant of a command has three forms now:
 *
 * 1. **the whole command**, written down as one string
 *    (`git status --short`). The runtime matches it literally.
 * 2. **the whole command with its arguments**, written down with the
 *    marker of the arguments (`cmd /c F:/tools/search.cmd *`). The
 *    arguments are read as arguments and not as a pattern, and they are
 *    checked on their own shape before they are accepted.
 * 3. **a pattern**: a family of commands that only read, written down with
 *    a wildcard (`git status*`, `rg*`). This is the form that lets a role
 *    use the shell inside the project, and it is the form that carries the
 *    most risk, so it is the form with the most conditions:
 *
 *    - MAEF reads the pattern with its own reader **before** it writes any
 *      rule: the program has to be one of the programs that only read, the
 *      arguments may not carry a character that the shell would read as
 *      more than one command, and the pattern may not name a path that
 *      leaves the project. A pattern that does not pass is refused and
 *      written down in the problems, never widened to make it fit.
 *    - the pattern has to be written down in the ceiling of the task, word
 *      for word.
 *
 * Because a grant with a wildcard is a pattern for the runtime, the rules
 * of this module end with two layers of denial:
 *
 * - the layer of the **shape** of the command, which denies the commands
 *   that delete, that write the version control, that carry a piece of code
 *   of their own, that call out of the machine and that name a path that
 *   leaves the project;
 * - the layer of the **chain**, which denies the commands that carry a
 *   chain, a redirection or an expansion.
 *
 * The layer of the shape comes **before** the whole commands: a command
 * that a human wrote down as one string is that string, and it is not
 * widened or narrowed by the layers. The layer of the chain comes **last**:
 * a chain is refused even when the command it starts with is granted.
 */

import {
  COMMAND_ARGUMENTS_MARKER,
  comparePathRelation,
  parseCommandRule,
  parsePathRule,
  parseScriptWildcard,
  scriptWildcardProblem,
  WORK_LOOP_ROLES,
  type PermissionRule,
  type WorkLoopRole,
} from "@maef/orchestrator";
import { authorizationFileDenyResources } from "@maef/orchestrator";
import { resolve } from "node:path";
import { DEFAULT_DENY_POLICY } from "./team-gateway.js";
import {
  checkArgumentShape,
  forbiddenOptionOf,
  forbiddenPatternArgumentCharacters,
  GIT_READ_ONLY_SUBCOMMANDS,
  READ_ONLY_COMMAND_PROGRAMS,
  SHELL_CHAIN_DENY_RESOURCES,
  SHELL_OPTION_DENY_RESOURCES,
} from "./command-whitelist.js";

/**
 * The commands that the runtime refuses for every role.
 *
 * A grant that carries the marker of the arguments is a pattern for the
 * runtime, so the shell of the role could carry a chain (`&`, `|`, `;`),
 * a redirection (`>`, `<`) or an expansion (`$`, a backtick) behind the
 * granted command. These rules come after the grants, and the runtime
 * takes the **last** rule that matches, so a command that carries one of
 * these characters is denied even when the command itself is granted.
 *
 * The list is **derived** from the whitelist of the characters of a command
 * (`command-whitelist.ts`): it refuses every character that the whitelist
 * does not allow. The derivation is mechanical, so a character that nobody
 * thought of is refused as well (`R-FIX-186`).
 */
export { SHELL_CHAIN_DENY_RESOURCES } from "./command-whitelist.js";

/**
 * The shapes of a command that the runtime refuses for every role.
 *
 * These rules come **before** the whole commands and **after** the
 * patterns, so that a pattern may never carry one of these shapes, and a
 * command that a human wrote down as one string stays that string.
 *
 * The layer holds the **path** rules only. The programs that delete, that
 * write the version control, that carry a piece of code of their own and
 * that call out of the machine are not listed here any more: a pattern may
 * only name a program of the whitelist of the programs that only read, so
 * the enumeration of the dangerous programs was a second copy of a list that
 * the host now keeps in one place (`command-whitelist.ts`).
 *
 * The runtime reads the whole command as the resource and normalises the
 * separators of the path, so `*?:/*` covers `C:\Windows` as well as
 * `C:/Windows`, and `*..*` covers every path that steps out of the
 * project.
 */
export const SHELL_SHAPE_DENY_RESOURCES: readonly string[] = Object.freeze([
  // a path that leaves the project
  "*..*",
  "*?:/*",
]);

/**
 * The programs whose pattern grants may be given to a role, and the
 * subcommands of `git` that only read.
 *
 * They live in the whitelist module, because they are one list with one
 * meaning: the programs a role may run and the arguments it may pass them.
 */
export {
  GIT_READ_ONLY_SUBCOMMANDS,
  READ_ONLY_COMMAND_PROGRAMS,
} from "./command-whitelist.js";

/**
 * The programs that run another program, and the files that tell a helper
 * from a shell.
 *
 * A grant that carries the marker of the arguments says "this command with
 * its arguments". When the command is a program that runs other programs
 * (`cmd`, `powershell`, `sh`), the grant has to name the file that it
 * runs: a grant of `cmd /c *` would be a grant of every command of the
 * machine.
 */
const INTERPRETER_PROGRAMS: readonly string[] = Object.freeze([
  "bash",
  "cmd",
  "node",
  "powershell",
  "pwsh",
  "python",
  "sh",
]);

/** A file that a program runs: a helper, not a shell. */
const PROGRAM_FILE = /\.(?:bat|cmd|exe|js|mjs|ps1|py|sh)$/i;

/** What one read of a pattern says. */
export interface CommandPatternCheck {
  /** Whether the pattern may be granted at all. */
  readonly accepted: boolean;
  /** The program the pattern names, when it is accepted. */
  readonly program: string | null;
  /** Why the pattern was refused. */
  readonly reason: string | null;
}

/** What one role may do, as a human wrote it down. */
export interface RoleGrant {
  /** The paths the role may read, relative to the project. */
  readonly read: readonly string[];
  /** The paths the role may write, relative to the project. */
  readonly write: readonly string[];
  /** The commands the role may run, each one the whole command. */
  readonly commands: readonly string[];
  /** The hosts the role may reach. */
  readonly network: readonly string[];
}

/** The grant of a role that may do nothing at all. */
export const EMPTY_ROLE_GRANT: RoleGrant = Object.freeze({
  read: Object.freeze([] as readonly string[]),
  write: Object.freeze([] as readonly string[]),
  commands: Object.freeze([] as readonly string[]),
  network: Object.freeze([] as readonly string[]),
});

/** The grant of every role of a team. */
export type RoleGrants = Readonly<Record<WorkLoopRole, RoleGrant>>;

/** The grant of a role that the configuration of the run does not name. */
export function emptyRoleGrants(): RoleGrants {
  return Object.freeze({
    orchestrator: EMPTY_ROLE_GRANT,
    builder: EMPTY_ROLE_GRANT,
    guardian: EMPTY_ROLE_GRANT,
  });
}

/** The scope that a human approved for the task; the ceiling of every role. */
export interface TaskCeiling {
  /** The paths the task may touch, relative to the project. */
  readonly files: readonly string[];
  /** The commands the task may run. */
  readonly commands: readonly string[];
  /** The hosts the task may reach. */
  readonly network: readonly string[];
}

/** Why one grant of one role could not be honoured. */
export interface RoleGrantProblem {
  readonly role: WorkLoopRole;
  readonly field: "read" | "write" | "commands" | "network";
  readonly value: string;
  readonly reason: string;
}

/** The rules of every role and the grants that could not be honoured. */
export interface RolePermissions {
  /** The rules of every role, in the order the runtime evaluates them. */
  readonly rules: Readonly<Record<WorkLoopRole, readonly PermissionRule[]>>;
  /** Every grant that was refused. An empty list means every grant counts. */
  readonly problems: readonly RoleGrantProblem[];
}

/**
 * Read one pattern of a command with the reader of MAEF.
 *
 * The reader is MAEF's own: it does not run a shell and it does not
 * evaluate anything. It splits the pattern into the program and its
 * arguments, and it refuses the pattern when the program is not one of the
 * programs that only read, when an argument carries a character that the
 * shell would read as more than one command, or when the pattern names a
 * path that leaves the project.
 *
 * The function is pure: it reads a pattern and it writes nothing.
 */
export function checkCommandPattern(pattern: string): CommandPatternCheck {
  const refuse = (reason: string): CommandPatternCheck => ({
    accepted: false,
    program: null,
    reason,
  });
  if (typeof pattern !== "string") return refuse("a pattern is a string");
  const trimmed = pattern.trim();
  if (trimmed === "") return refuse("a pattern is not empty");
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return refuse("a pattern carries a control character");
  }
  const forbidden = forbiddenPatternArgumentCharacters();
  for (const character of trimmed) {
    if (character === " ") continue;
    if (forbidden.includes(character)) {
      return refuse(
        "a pattern carries a character that the shell would read as more than one command",
      );
    }
  }
  if (!trimmed.includes("*") && !trimmed.includes("?")) {
    return refuse("a pattern carries a wildcard");
  }
  if (trimmed.endsWith(COMMAND_ARGUMENTS_MARKER)) {
    return refuse("the marker of the arguments is not a pattern");
  }

  const tokens = trimmed.split(/\s+/);
  const programToken = tokens[0] ?? "";
  const programMatch = /^([A-Za-z][A-Za-z0-9._-]*)(\*)?$/.exec(programToken);
  if (programMatch === null) {
    return refuse("the program of the pattern is not a plain program name");
  }
  const program = programMatch[1] ?? "";
  if (!READ_ONLY_COMMAND_PROGRAMS.includes(program)) {
    return refuse(
      `the program ${program} is not one of the programs that only read, so its pattern is refused`,
    );
  }

  if (program === "git") {
    if (programMatch[2] === "*") {
      return refuse("the pattern git* is wider than the subcommands of git that only read");
    }
    const subcommand = tokens[1];
    if (subcommand === undefined) {
      return refuse("the pattern of git names no subcommand");
    }
    const base = subcommand.replace(/[?*]+$/, "");
    if (!GIT_READ_ONLY_SUBCOMMANDS.includes(base)) {
      return refuse(`the subcommand ${base} of git is not one of the subcommands that only read`);
    }
  }

  for (const token of tokens.slice(1)) {
    const forbiddenOption = forbiddenOptionOf(program, token);
    if (forbiddenOption !== null) {
      return refuse(
        `the option ${forbiddenOption} of ${program} runs something else, so its pattern is refused`,
      );
    }
    const problem = checkPatternArgument(token);
    if (problem !== null) return refuse(problem);
  }

  return { accepted: true, program, reason: null };
}

/**
 * Why one argument of a pattern is refused.
 *
 * An argument may not carry a character that the shell would read as more
 * than one command, and it may not name a path that leaves the project: a
 * pattern that reaches outside the project is a pattern that reads outside
 * the project.
 *
 * The characters are the ones of the whitelist of the arguments of a
 * pattern (`command-whitelist.ts`): the list is the source of truth, so the
 * refusal of the host and the refusal of the runtime cannot drift apart.
 */
function checkPatternArgument(token: string): string | null {
  return checkArgumentShape(token);
}

/**
 * Read one grant that carries the marker of the arguments.
 *
 * The grant says "this command with its arguments". When the command runs
 * another program, the grant has to name the file that it runs: a grant of
 * `cmd /c *` would be a grant of every command of the machine. A grant of
 * a program that only read is accepted as it is.
 */
export function checkCommandArgumentsGrant(base: string): CommandPatternCheck {
  const refuse = (reason: string): CommandPatternCheck => ({
    accepted: false,
    program: null,
    reason,
  });
  const trimmed = base.trim();
  if (trimmed === "") return refuse("the command of the grant is empty");
  const tokens = trimmed.split(/\s+/);
  const program = tokens[0] ?? "";
  if (INTERPRETER_PROGRAMS.includes(program)) {
    const namesAFile = tokens.slice(1).some((token) => PROGRAM_FILE.test(token));
    if (!namesAFile) {
      return refuse(
        `the grant of ${program} does not name the file that it runs, so it would be a grant of every command`,
      );
    }
    return { accepted: true, program, reason: null };
  }
  if (!READ_ONLY_COMMAND_PROGRAMS.includes(program)) {
    return refuse(
      `the program ${program} is not one of the programs that only read, so its arguments are refused`,
    );
  }
  return { accepted: true, program, reason: null };
}

/**
 * The form of a script wildcard, in the words of the host.
 *
 * A script wildcard is the one grant that carries a wildcard and is still
 * a grant: it names the scripts of a directory by the pattern of their
 * name.
 */
export const SCRIPT_WILDCARD_FORM = "<interpreter> <directory>/<name>.<extension>";

/**
 * Read one grant that names the scripts of a directory by a pattern.
 *
 * The grant is the **script wildcard**: `<interpreter> <directory>/<name>.<extension>`.
 * The rules of the form live in the orchestrator (`parseScriptWildcard`),
 * so that the host and the runtime read one form and not two: the
 * interpreter is one of the interpreters, the path is relative to the
 * project, the wildcard is in the name of the file and in no directory of
 * it, and the extension is fixed.
 *
 * The function refuses a grant that tries to be a script wildcard and is
 * not one, and it says which of the rules of the form it breaks.
 */
export function checkScriptWildcardGrant(rule: string): CommandPatternCheck {
  const parsed = parseScriptWildcard(rule);
  if (parsed !== null) {
    return { accepted: true, program: parsed.interpreter, reason: null };
  }
  const problem = scriptWildcardProblem(rule);
  return {
    accepted: false,
    program: null,
    reason:
      problem === null
        ? "the grant is not a script wildcard"
        : `${problem}, so it has to be written as the script wildcard: ${SCRIPT_WILDCARD_FORM}`,
  };
}

/**
 * Build the rules of the three roles out of the grants and the ceiling.
 *
 * The rules of a role are the complete deny of the runtime followed by the
 * grants of the role: the deny comes first, so that everything that was not
 * granted is refused, and the grants come last, so that they win over it.
 *
 * The order of the shell rules is the order of the decision of the runtime:
 *
 * 1. the patterns, so that a pattern may reach a family of commands;
 * 2. the layer of the shape, so that a pattern may not carry a deletion, a
 *    write, a piece of code, a call out of the machine or a path that
 *    leaves the project;
 * 3. the whole commands, so that a command that a human wrote down as one
 *    string stays that string;
 * 4. the layer of the chain, so that a chain is refused even when the
 *    command it starts with is granted.
 *
 * A role with a refused grant gets the complete deny and nothing else: a
 * role that is granted half of what was written down is a role that works
 * with a scope that nobody approved.
 */
export function buildRolePermissions(
  grants: Readonly<Partial<RoleGrants>>,
  ceiling: TaskCeiling,
): RolePermissions {
  const problems: RoleGrantProblem[] = [];
  const rules = {} as Record<WorkLoopRole, readonly PermissionRule[]>;

  for (const role of WORK_LOOP_ROLES) {
    const grant = grants[role] ?? EMPTY_ROLE_GRANT;
    const collected: PermissionRule[] = [];
    const patterns: PermissionRule[] = [];
    const refused: RoleGrantProblem[] = [];

    const paths: readonly { field: "read" | "write"; action: "read" | "edit"; values: readonly string[] }[] = [
      { field: "read", action: "read", values: grant.read },
      { field: "write", action: "edit", values: grant.write },
    ];
    for (const entry of paths) {
      for (const value of entry.values) {
        if (!ceiling.files.some((allowed) => ruleCovers(allowed, value))) {
          refused.push({
            role,
            field: entry.field,
            value,
            reason: "the path is outside the files that the human approved for the task",
          });
          continue;
        }
        const resources = nativeResources(value, entry.action);
        if (resources === null) {
          refused.push({ role, field: entry.field, value, reason: inexpressibleReason(value) });
          continue;
        }
        for (const resource of resources) {
          collected.push({ action: entry.action, resource, effect: "allow" });
        }
      }
    }

    for (const command of grant.commands) {
      const script = checkScriptWildcardGrant(command);
      if (script.accepted) {
        // A script wildcard is a grant of a family of commands, and it is
        // a pattern for the runtime: the ceiling has to carry it word for
        // word, and the rule that is written is the wildcard itself. The
        // wildcard of the runtime crosses the separators, so the grant
        // covers the scripts of the directories below the directory of the
        // grant as well.
        if (!scriptWildcardCovered(ceiling.commands, command)) {
          refused.push({
            role,
            field: "commands",
            value: command,
            reason: "the script wildcard is not one of the commands that the human approved for the task",
          });
          continue;
        }
        patterns.push({ action: "shell", resource: command.trim(), effect: "allow" });
        continue;
      }
      const tier = commandTier(command);
      if (tier === "pattern") {
        // A pattern is read by MAEF before any rule is written: the
        // program has to be one of the programs that only read, and the
        // arguments may not carry a character that the shell would read as
        // more than one command.
        const check = checkCommandPattern(command);
        if (!check.accepted) {
          // A grant that names a script of an interpreter and is not
          // written in the form of the script wildcard is refused with the
          // form it has to take, so that the role does not have to guess
          // it.
          const problem = scriptWildcardProblem(command);
          refused.push({
            role,
            field: "commands",
            value: command,
            reason:
              problem === null
                ? `a command that carries a wildcard is a pattern for the runtime: ${check.reason}`
                : `a command that carries a wildcard is a pattern for the runtime: ${problem}, so it has to be written as the script wildcard: ${SCRIPT_WILDCARD_FORM}`,
          });
          continue;
        }
        if (!patternRuleCovered(ceiling.commands, command)) {
          refused.push({
            role,
            field: "commands",
            value: command,
            reason: "the pattern is not one of the commands that the human approved for the task",
          });
          continue;
        }
        patterns.push({ action: "shell", resource: command.trim(), effect: "allow" });
        continue;
      }
      // A command that carries a wildcard that is not the marker of the
      // arguments is a pattern: it is refused first, because a pattern is
      // not a command, and no approval can make it a command.
      if (parseCommandRule(command) === null) {
        refused.push({
          role,
          field: "commands",
          value: command,
          reason: "a command that carries a wildcard is a pattern for the runtime and not a command",
        });
        continue;
      }
      const parsed = parseCommandRule(command);
      if (parsed?.kind === "with_arguments") {
        const check = checkCommandArgumentsGrant(parsed.base);
        if (!check.accepted) {
          refused.push({
            role,
            field: "commands",
            value: command,
            reason: `a grant that carries the marker of the arguments is a pattern for the runtime: ${check.reason}`,
          });
          continue;
        }
      }
      if (!ceiling.commands.some((allowed) => commandRuleCovers(allowed, command))) {
        refused.push({
          role,
          field: "commands",
          value: command,
          reason: "the command is not one of the commands that the human approved for the task",
        });
        continue;
      }
      collected.push({ action: "shell", resource: command, effect: "allow" });
    }

    for (const host of grant.network) {
      refused.push({
        role,
        field: "network",
        value: host,
        reason:
          "the network is not granted by this version: the runtime grants an address and the host of the task is not one",
      });
    }

    problems.push(...refused);
    // The layers of denial only exist for a role that was granted a
    // command: a role without a grant keeps the complete deny alone, so
    // that the runtime still takes the shell tool out of its catalogue.
    const hasShellGrant =
      patterns.length > 0 || collected.some((rule) => rule.action === "shell");
    const shapeDenials: PermissionRule[] = hasShellGrant
      ? SHELL_SHAPE_DENY_RESOURCES.map((resource) => ({
          action: "shell" as const,
          resource,
          effect: "deny" as const,
        }))
      : [];
    const chainDenials: PermissionRule[] = hasShellGrant
      ? [...SHELL_CHAIN_DENY_RESOURCES, ...SHELL_OPTION_DENY_RESOURCES].map((resource) => ({
          action: "shell" as const,
          resource,
          effect: "deny" as const,
        }))
      : [];
    // The files that write down the boundary of the round are denied to
    // every role that may write at all, and the denial comes **after**
    // the grants: the runtime takes the last rule that matches, so a grant
    // that covers one of these files does not carry it. The grant of a role
    // may name a whole directory, and the boundary of the round is inside
    // it.
    //
    // A role that may not write at all keeps the complete deny alone: it
    // cannot write the files of the boundary either, and a rule that says
    // so would only repeat the complete deny in another form.
    const mayWrite = collected.some((rule) => rule.action === "edit");
    const authorizationDenials: PermissionRule[] = mayWrite
      ? authorizationFileDenyResources().map((resource) => ({
          action: "edit" as const,
          resource,
          effect: "deny" as const,
        }))
      : [];
    rules[role] = Object.freeze(
      refused.length > 0
        ? [...DEFAULT_DENY_POLICY]
        : [
            ...DEFAULT_DENY_POLICY,
            ...patterns,
            ...shapeDenials,
            ...collected,
            ...authorizationDenials,
            ...chainDenials,
          ],
    );
  }

  return { rules, problems };
}

/**
 * The separation between the write surface of the reviewer and the write
 * surface of the modifier.
 *
 * The facts of the separation:
 *
 * - the write surface of the reviewer lies **inside** the workspace of the
 *   reviewer, and the workspace is the only place the reviewer writes;
 * - the write surface of the modifier does **not** reach the workspace of
 *   the reviewer, in neither direction: a rule that covers the workspace
 *   and a rule that lies below it are both conflicts;
 * - the reviewer is never granted the whole project. The authorization of
 *   the whole project comes from the grant of the task alone, and the host
 *   never widens it.
 */
export interface RoleWriteSeparationOptions {
  /** The directory of the code of the product. */
  readonly projectDir: string;
  /** The absolute path of the workspace of the reviewer. */
  readonly reviewerWorkspaceRoot: string;
}

/**
 * Check that the write surfaces of the reviewer and of the modifier are
 * apart.
 *
 * The problems are returned and not thrown: the caller collects them with
 * the other problems of the configuration and refuses the run once.
 */
export function checkRoleWriteSeparation(
  grants: Readonly<Partial<RoleGrants>>,
  options: RoleWriteSeparationOptions,
): readonly RoleGrantProblem[] {
  const problems: RoleGrantProblem[] = [];
  const project = resolve(options.projectDir);
  const workspace = resolve(options.reviewerWorkspaceRoot);
  const guardianRules = grants.guardian?.write ?? [];
  const builderRules = grants.builder?.write ?? [];
  for (const rule of guardianRules) {
    if (rule === "**" || rule === "*" || rule === "**/*" || rule === "*/**") {
      problems.push({
        role: "guardian",
        field: "write",
        value: rule,
        reason:
          "the write surface of the reviewer covers the whole project: the authorization of the whole project comes from the grant of the task and is never widened by the host",
      });
      continue;
    }
    const absolute = resolve(project, baseOfRule(rule));
    if (comparePathRelation(absolute, workspace) === "none") {
      problems.push({
        role: "guardian",
        field: "write",
        value: rule,
        reason: `the write surface of the reviewer (${absolute}) is not inside its verification workspace (${workspace})`,
      });
    }
  }
  for (const rule of builderRules) {
    const absolute = resolve(project, baseOfRule(rule));
    if (comparePathRelation(absolute, workspace) !== "none") {
      problems.push({
        role: "builder",
        field: "write",
        value: rule,
        reason: `the write surface of the modifier (${absolute}) reaches the verification workspace of the reviewer (${workspace})`,
      });
    }
  }
  for (const rule of guardianRules) {
    const absolute = resolve(project, baseOfRule(rule));
    for (const other of builderRules) {
      const otherAbsolute = resolve(project, baseOfRule(other));
      if (comparePathRelation(absolute, otherAbsolute) === "none") continue;
      problems.push({
        role: "guardian",
        field: "write",
        value: rule,
        reason: `the write surface of the reviewer (${absolute}) and the write surface of the modifier (${otherAbsolute}) overlap`,
      });
    }
  }
  return problems;
}

/** The base of a path rule: the path the rule speaks about. */
function baseOfRule(rule: string): string {
  if (rule.endsWith("/**")) return rule.slice(0, -3);
  if (rule.endsWith("/*")) return rule.slice(0, -2);
  return rule;
}

/**
 * The form of one granted command.
 *
 * A command that carries the marker of the arguments is the command with
 * its arguments, and a command that carries another wildcard is a pattern.
 */
function commandTier(command: string): "pattern" | "whole" {
  const trimmed = command.trim();
  if (trimmed.endsWith(COMMAND_ARGUMENTS_MARKER)) return "whole";
  if (trimmed.includes("*") || trimmed.includes("?")) return "pattern";
  return "whole";
}

/**
 * Whether the rule of the ceiling covers the granted command.
 *
 * A grant that carries the marker of the arguments needs a ceiling that
 * carries it too: a ceiling of the plain command does not grant the
 * arguments. A grant of the plain command is covered by a ceiling that
 * carries the marker, because the arguments are the arguments of that one
 * command.
 */
function commandRuleCovers(ceiling: string, granted: string): boolean {
  const top = parseCommandRule(ceiling);
  const want = parseCommandRule(granted);
  if (top === null || want === null) return false;
  if (want.kind === "exact") {
    if (top.kind === "exact") return top.base === want.base;
    return want.base.startsWith(`${top.base} `);
  }
  return top.kind === "with_arguments" && top.base === want.base;
}

/**
 * Whether the rule of the ceiling covers the granted pattern.
 *
 * A pattern is covered only by the same pattern, word for word: the
 * wildcard of the runtime crosses the directories and the separators, so a
 * wider pattern in the ceiling would widen the grant of the role, and a
 * grant is never widened to make it fit.
 */
function patternRuleCovered(ceiling: readonly string[], granted: string): boolean {
  const want = granted.trim();
  return ceiling.some((allowed) => {
    const entry = allowed.trim();
    if (entry !== want) return false;
    return entry.includes("*") || entry.includes("?");
  });
}

/**
 * Whether the rule of the ceiling covers the granted script wildcard.
 *
 * A script wildcard is covered only by the same script wildcard, word for
 * word: the ceiling names the family of the scripts, and a grant is never
 * widened to make it fit. A ceiling that carries the wildcard of another
 * family covers nothing.
 */
function scriptWildcardCovered(ceiling: readonly string[], granted: string): boolean {
  const want = granted.trim();
  return ceiling.some((allowed) => {
    const entry = allowed.trim();
    if (entry !== want) return false;
    return parseScriptWildcard(entry) !== null;
  });
}

/**
 * The resources of the runtime that express one rule of the task.
 *
 * The rule `a/b.ts` is the file itself. The rule `a/**` is the directory
 * and everything below it, and the runtime expresses it with the pattern
 * `a/*`, whose wildcard crosses the directories. The rule `a/*` is the
 * direct children of the directory, and the runtime cannot express it: its
 * pattern would cover the whole subtree below the directory.
 */
function nativeResources(rule: string, action: "read" | "edit"): readonly string[] | null {
  const parsed = parsePathRule(rule);
  if (parsed === null) return null;
  if (parsed.kind === "exact") return [parsed.base.join("/")];
  if (parsed.kind === "children") return null;
  const base = parsed.base.join("/");
  if (base === "") return null;
  // The directory itself is read, but it is never written: a write names a
  // file, and a file that carries the name of the directory lies outside
  // the rule.
  return action === "read" ? [base, `${base}/*`] : [`${base}/*`];
}

/** Why a rule of the task cannot be expressed by the runtime. */
function inexpressibleReason(rule: string): string {
  const parsed = parsePathRule(rule);
  if (parsed === null) {
    return "the rule is not a relative path inside the project";
  }
  if (parsed.kind === "children") {
    return "the direct children of a directory cannot be expressed: the wildcard of the runtime crosses the directories, so the grant would be wider than the approval";
  }
  return "the rule covers the whole project and the runtime cannot express it as a rule of the project";
}

/**
 * Whether the rule of the ceiling covers the rule of a role.
 *
 * The comparison is on the components of the paths, so that
 * `packages/x` does not cover `packages/x-private`. A rule of the ceiling
 * that covers less than the rule of the role is not a cover: the direct
 * children of a directory are not covered by the directory itself.
 */
function ruleCovers(ceiling: string, role: string): boolean {
  const top = parsePathRule(ceiling);
  const want = parsePathRule(role);
  if (top === null || want === null) return false;
  if (want.kind === "exact") {
    if (top.kind === "exact") return sameComponents(top.base, want.base);
    if (top.kind === "children") {
      return want.base.length === top.base.length + 1 && startsWith(want.base, top.base);
    }
    return want.base.length >= top.base.length && startsWith(want.base, top.base);
  }
  if (want.kind === "children") {
    if (top.kind === "exact") return false;
    if (top.kind === "children") return sameComponents(top.base, want.base);
    return want.base.length >= top.base.length && startsWith(want.base, top.base);
  }
  return top.kind === "subtree" && startsWith(want.base, top.base);
}

function sameComponents(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((part, index) => part === right[index]);
}

function startsWith(parts: readonly string[], base: readonly string[]): boolean {
  if (base.length === 0) return true;
  if (parts.length < base.length) return false;
  return base.every((part, index) => parts[index] === base[index]);
}
