/**
 * The self check of the read face of a round, before the round starts.
 *
 * The real round `meetus-004-r8` of the 2nd of December 2026 hit **ten
 * read refusals** (seven of the Builder, three of the Orchestrator), and
 * the reason was in the materials of the round and not in the roles: the
 * read face of the roles held `target/surefire-reports/**` and
 * `target/classes/**`, and it did not hold the **targeted list**
 * `target/maef-targeted-tests.txt`, the **request directory**
 * `target/maef-requests/**` and the `maef-tools/**` scripts, while the
 * command whitelist of the round asked the roles to run exactly those
 * scripts and to read exactly those lists.
 *
 * The rule the framework takes out of it:
 *
 * > every script and every list that the command whitelist of a role
 * > names has to be inside the read face of that role.
 *
 * The check runs **before** the round is dispatched, and it does not
 * leave the gap to the role to discover:
 *
 * - a path that the ceiling of the standing grant of the owner covers is
 *   **added** to the read face of the role, and the addition is written
 *   into the facts of the round;
 * - a path that the ceiling does not cover is a **refusal of the
 *   materials**: the round does not start, and the refusal names the
 *   role, the command and the path, so that the owner can grant it.
 *
 * The check reads the helper scripts that the commands name, because
 * that is where the lists live: the command of the round is
 * `verify-target.cmd`, and the list it reads is named inside it.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { parsePathRule } from "@maef/orchestrator";

/** The face of one role, as the check needs it. */
export interface CheckableFace {
  /** The paths the role may read, as rules. */
  readonly read: readonly string[];
  /** The commands the role may run, each one the whole command. */
  readonly commands: readonly string[];
}

/** One gap of the read face of one role. */
export interface ReadFaceGap {
  /** The role whose read face is too narrow. */
  readonly role: string;
  /** The command that names the path. */
  readonly command: string;
  /** The path that the role may not read. */
  readonly path: string;
  /** Why the path was found: `command` or `helper`. */
  readonly found_in: "command" | "helper";
}

/** The verdict of the check of one role. */
export interface ReadFaceVerdict {
  /** The role. */
  readonly role: string;
  /** The paths that were added to the read face of the role. */
  readonly added: readonly string[];
  /** The gaps that the ceiling of the owner does not cover. */
  readonly refused: readonly ReadFaceGap[];
}

/** The result of the check of the read faces of a round. */
export interface ReadFaceCheck {
  /** The verdict of every role. */
  readonly roles: readonly ReadFaceVerdict[];
  /** Every gap that was found, in the order the roles were checked. */
  readonly gaps: readonly ReadFaceGap[];
}

/** The extensions of the files that are read as data. */
const DATA_EXTENSIONS = [".txt", ".json", ".csv", ".xml", ".md", ".yml", ".yaml", ".log"];

/** The extensions of the files that are run. */
const SCRIPT_EXTENSIONS = [".cmd", ".bat", ".ps1", ".sh", ".bash", ".py", ".mjs", ".cjs", ".js"];

/**
 * The extensions of the helper scripts.
 *
 * A helper script is a shell script that the command of the round runs:
 * the list that the round runs is named inside it. A script of the
 * runtime (`node something.mjs`) is the tool of the role and not a
 * helper, so its inside is not read.
 */
const HELPER_EXTENSIONS = [".cmd", ".bat", ".ps1", ".sh", ".bash"];

/** The programs that run another file: the file after them is not read. */
const INTERPRETERS = new Set([
  "node",
  "python",
  "python3",
  "py",
  "bash",
  "sh",
  "cmd",
  "call",
  "mvn",
  "mvnw",
  "java",
  "gradle",
  "gradlew",
  "pnpm",
  "npx",
  "npm",
  "yarn",
  "dotnet",
  "go",
  "cargo",
  "ruby",
  "perl",
  "pwsh",
  "powershell",
]);

/** The largest helper script the check reads. */
const MAX_HELPER_CHARS = 64 * 1024;

/**
 * Split a command into its tokens.
 *
 * The split knows about the double quotes of a Windows command line,
 * because a path with a space in it is one token and not two.
 */
export function tokensOf(command: string): readonly string[] {
  const tokens: string[] = [];
  let current = "";
  let quoted = false;
  for (const char of command) {
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && /\s/.test(char)) {
      if (current !== "") tokens.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current !== "") tokens.push(current);
  return tokens;
}

/** The extension of a path, in lower case. */
function extensionOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

/**
 * The path of a token, relative to the project, when it names one.
 *
 * A token that names nothing, that names something outside the project,
 * that is a flag or that is a wildcard is not a path of the project.
 */
function projectPathOf(
  token: string,
  projectDir: string,
  variables: ReadonlyMap<string, string> = new Map(),
): string | null {
  if (token === "" || token === "*" || token.includes("*")) return null;
  if (token.startsWith("-") || token.startsWith("/")) return null;
  if (token.includes("://")) return null;
  // `~` at the start of a token is the home of the user (`~/x`): it is
  // not a path of the project. A `~` inside a name is not that: Windows
  // writes the short name of a directory with a `~` in it
  // (`C:\Users\RUNNER~1\...`), and that is an ordinary path.
  if (token === "~" || token.startsWith("~/") || token.startsWith("~\\")) return null;
  if (token.includes("=")) {
    // An assignment is not a path by itself, but the value of it may
    // be one: `set "LIST=%MEETUS_PROJECT_ROOT%\target\list.txt"` names
    // the list of the round. The name of the variable is not a path.
    const at = token.indexOf("=");
    const name = token.slice(0, at);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null;
    return projectPathOf(token.slice(at + 1), projectDir, variables);
  }
  if (token.includes("%")) {
    // A path that starts with the name of an environment variable is
    // the path behind it: `%MEETUS_PROJECT_ROOT%\Java\...\list.txt`
    // names the file `Java/.../list.txt` of the project. When the
    // value of the variable is known, the path is resolved and it only
    // counts when it is inside the project: the root of the trial
    // directory is outside the project and is not a body of it.
    const match = /^%([A-Za-z_][A-Za-z0-9_]*)%([\\/].*)?$/.exec(token);
    if (match !== null) {
      const name = match[1]!;
      const rest = (match[2] ?? "").replace(/^[\\/]+/, "");
      const value = expandVariable(variables.get(name) ?? process.env[name], variables);
      if (value !== undefined && value !== "") {
        const absolute = resolve(projectDir, value, rest);
        return relativePathOf(absolute, projectDir);
      }
      if (rest === "") return null;
      return projectPathOf(rest, projectDir, variables);
    }
    const parts = token.split("%");
    const tail = (parts[parts.length - 1] ?? "").replace(/^[\\/]+/, "");
    if (tail === "") return null;
    return projectPathOf(tail, projectDir, variables);
  }
  // A path of the project is a path with a directory in it: a bare file
  // name is a word of the command line (`verify.cmd` is the name of a
  // program of the working directory), not a body of the project that
  // the role has to be able to read.
  if (!token.includes("/") && !token.includes("\\")) return null;
  if (isAbsolute(token)) return relativePathOf(resolve(token), projectDir);
  const normalized = token.split("\\").join("/");
  if (normalized.startsWith("../")) return null;
  return normalized;
}

/**
 * The path of an absolute path, relative to the project, when it is
 * inside the project.
 */
function relativePathOf(absolute: string, projectDir: string): string | null {
  const rel = relative(resolve(projectDir), resolve(absolute));
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return null;
  return rel.split("\\").join("/");
}

/** Whether a rule of the read face covers a path of the project. */
export function ruleCoversPath(rule: string, path: string): boolean {
  const outer = parsePathRule(rule);
  const inner = parsePathRule(path);
  if (outer === null || inner === null) return false;
  const inside = (base: readonly string[], other: readonly string[]): boolean =>
    base.length <= other.length && base.every((part, index) => other[index] === part);
  if (outer.kind === "subtree") return inside(outer.base, inner.base);
  if (outer.kind === "children") {
    if (inner.kind === "exact") return inner.base.length === outer.base.length + 1 && inside(outer.base, inner.base);
    if (inner.kind === "children") return outer.base.length === inner.base.length && inside(outer.base, inner.base);
    return false;
  }
  return inner.kind === "exact" && outer.base.length === inner.base.length && inside(outer.base, inner.base);
}

/**
 * The variables that a helper script sets, and what it sets them to.
 *
 * A helper script of the owner begins with the roots it works with:
 *
 * ```text
 * if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=<the root of the project>"
 * ```
 *
 * Without this map a path that begins with a variable name would be
 * taken for a path of the project, and the root of the trial directory
 * (which is outside the project) would look like a body of the project.
 */
export function variablesOfHelper(text: string): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /set\s+"([A-Za-z_][A-Za-z0-9_]*)=(.*?)"?\s*$/i.exec(line.trim());
    if (match === null) continue;
    map.set(match[1]!, match[2]!.trim());
  }
  return map;
}

/**
 * The value of a variable, with the other variables of the helper
 * expanded inside it.
 *
 * A helper sets a root and then builds its paths from it:
 *
 * ```text
 * set "MAEF_TRIAL_DIR=<the trial directory>"
 * set "LOGDIR=%MAEF_TRIAL_DIR%\logs"
 * ```
 *
 * The value of `LOGDIR` is only known when the value of `MAEF_TRIAL_DIR`
 * is put inside it. A value that still holds a variable that nobody set
 * (`%~dp0`, the directory of the helper itself) is not a path that can be
 * read: it is unknown, and the caller falls back to the plain tail.
 */
export function expandVariable(
  value: string | undefined,
  variables: ReadonlyMap<string, string>,
  depth = 0,
): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (depth > 8) return undefined;
  if (!value.includes("%")) return value;
  const expanded = value.replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (whole, name: string) => {
    const inner = variables.get(name) ?? process.env[name];
    if (inner === undefined) return whole;
    return expandVariable(inner, variables, depth + 1) ?? whole;
  });
  if (expanded.includes("%")) return undefined;
  return expanded;
}

/**
 * The paths that a helper script names, and that a role has to be able
 * to read.
 *
 * A **list** (a file of data) is always named: the role is told to read
 * it. A **script** is named only when the helper does not run it as a
 * command: a script that the helper runs is the helper's business, and
 * the role does not have to open it.
 *
 * A name that only a **comment** carries is prose unless its first
 * segment is a place of the project. The helper of the business project
 * says in a comment that the whole `target` is not touched, "and in
 * particular not `target\maef-targeted-tests.txt`"; there is no `target`
 * at the root of that project, and the list the helper really reads is
 * `Java/meetus-api/target/maef-targeted-tests.txt`, which the ceiling
 * covers. A name whose first segment **is** a place of the project is
 * kept even when the file does not exist yet: the round writes it.
 */
export function pathsNamedByHelper(
  file: string,
  projectDir: string,
): readonly { path: string; isData: boolean }[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  if (text.length > MAX_HELPER_CHARS) text = text.slice(0, MAX_HELPER_CHARS);
  const variables = variablesOfHelper(text);
  const found = new Map<string, { readonly isData: boolean; readonly onlyInComment: boolean }>();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const isComment = /^(rem|::)\b/i.test(trimmed) || trimmed.startsWith("#") || trimmed.startsWith("//");
    const tokens = tokensOf(trimmed.replace(/^[^\s]*\s+/, ""));
    let previous = "";
    for (const token of tokens) {
      const path = projectPathOf(token, projectDir, variables);
      const isData = DATA_EXTENSIONS.includes(extensionOf(token));
      const isScript = SCRIPT_EXTENSIONS.includes(extensionOf(token));
      if (path !== null && (isData || (isScript && !isComment && !INTERPRETERS.has(previous.toLowerCase())))) {
        const seen = found.get(path);
        if (seen === undefined) {
          found.set(path, { isData, onlyInComment: isComment });
        } else if (!isComment) {
          found.set(path, { isData: seen.isData || isData, onlyInComment: false });
        }
      }
      previous = token;
    }
  }
  return [...found.entries()]
    .filter(([path, entry]) => !(entry.onlyInComment && !firstSegmentIsPlaceOfProject(projectDir, path)))
    .map(([path, entry]) => ({ path, isData: entry.isData }));
}

/**
 * Whether the first segment of a path is a place of the project.
 *
 * The answer says whether a name is a body of the project at all. A name
 * whose first segment is a directory of the project is one, even when the
 * file itself is not there yet: the round writes it. A name whose first
 * segment is not a directory of the project is prose.
 */
function firstSegmentIsPlaceOfProject(projectDir: string, path: string): boolean {
  const first = path.split("/")[0] ?? "";
  if (first === "") return false;
  try {
    return statSync(join(projectDir, first)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The paths that a command of a role names.
 */
export function pathsNamedByCommand(
  command: string,
  projectDir: string,
): readonly string[] {
  const found = new Set<string>();
  for (const token of tokensOf(command)) {
    const path = projectPathOf(token, projectDir);
    if (path !== null) found.add(path);
  }
  return [...found];
}

/**
 * The helper scripts that a command names, wherever they live.
 *
 * The helpers of the framework live outside the business project (they
 * are the standing helper commands of the owner), so they are not paths
 * of the project and no read face has to hold them. Their **inside** is
 * what matters: the list that a helper reads is named inside it, and
 * that list is a body of the project.
 */
export function helperScriptsOf(command: string, projectDir: string): readonly string[] {
  const found = new Set<string>();
  for (const token of tokensOf(command)) {
    if (!HELPER_EXTENSIONS.includes(extensionOf(token))) continue;
    const file = isAbsolute(token) ? token : resolve(projectDir, token);
    if (!existsSync(file)) continue;
    found.add(resolve(file));
  }
  return [...found];
}

/**
 * Check the read faces of the roles of a round.
 *
 * The check adds the paths that the ceiling of the owner covers to the
 * read face of the role, and it reports the paths that the ceiling does
 * not cover.
 */
export function checkReadFaces(options: {
  readonly roles: Readonly<Record<string, CheckableFace>>;
  readonly ceilingFiles: readonly string[];
  readonly projectDir: string;
}): ReadFaceCheck {
  const projectDir = resolve(options.projectDir);
  const roles: ReadFaceVerdict[] = [];
  const gaps: ReadFaceGap[] = [];
  for (const [role, face] of Object.entries(options.roles)) {
    const added: string[] = [];
    const refused: ReadFaceGap[] = [];
    const seen = new Set<string>();
    const consider = (path: string, command: string, foundIn: "command" | "helper"): void => {
      if (seen.has(path)) return;
      seen.add(path);
      if (face.read.some((rule) => ruleCoversPath(rule, path))) return;
      if (options.ceilingFiles.some((rule) => ruleCoversPath(rule, path))) {
        added.push(path);
        return;
      }
      refused.push({ role, command, path, found_in: foundIn });
    };
    for (const command of face.commands) {
      for (const path of pathsNamedByCommand(command, projectDir)) {
        consider(path, command, "command");
      }
      for (const script of helperScriptsOf(command, projectDir)) {
        for (const named of pathsNamedByHelper(script, projectDir)) {
          consider(named.path, command, "helper");
        }
      }
    }
    roles.push({ role, added, refused });
    gaps.push(...refused);
  }
  return { roles, gaps };
}
