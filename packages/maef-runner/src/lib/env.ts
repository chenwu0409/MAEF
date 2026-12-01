/**
 * The environment of the children of the run.
 *
 * 提升自 `scripts/three-role-run-02/lib/env.mjs`，原件留档未改。
 *
 * The children of the run must not see the daily configuration, the daily
 * credential or the session of the user. The environment of a child is
 * therefore built from scratch: a short list of plain system entries is
 * inherited, everything else is dropped, and the explicit entries of the run
 * are applied last.
 *
 * The audit is a second, independent check of the same rule. It refuses an
 * environment that carries a credential shaped entry that the run did not
 * set itself.
 */

import { resolve } from "node:path";
import { CREDENTIAL_KEY_PATTERN, INHERITED_ENV_ALLOWLIST } from "./contract.js";

/**
 * The native entry points that must not reach a child of the run.
 *
 * They are the entry points that would give the isolated instance access to
 * the configuration, the models or the credentials of the user.
 */
export const FORBIDDEN_CHILD_ENV_KEYS = [
  "OPENCODE_API_KEY",
  "OPENCODE_SERVER_PASSWORD",
  "OPENCODE_SESSION_ID",
  "OPENCODE_CONFIG",
  "OPENCODE_CONFIG_CONTENT",
  "OPENCODE_CLI_CONFIG_CONTENT",
  "OPENCODE_MODELS_PATH",
  "OPENCODE_MODELS_URL",
  "OPENCODE_FLAGS",
  "OPENCODE_TEST_HOME",
  "OPENCODE_CLIENT",
  "OPENCODE_GITLAB_AUTH_CLIENT_ID",
  "OPENCODE_SSH_ASKPASS_TOKEN",
  "OPENCODE_ZED_DB",
  "OPENCODE_DISABLE_CHANNEL_DB",
];

/**
 * The environment entries that name the home directory of the user.
 *
 * The runtime of OpenCode 2.3.0 looks for the configuration, the plugins
 * and the skills of the user in several places, and some of those places
 * are relative to the home directory of the user: `HOME`, `USERPROFILE`,
 * `HOMEDRIVE` and `HOMEPATH` are the entries that say where that home
 * is. A child of the run that inherits them reaches the daily
 * environment of the user, and the daily environment is not approved by
 * the run.
 *
 * The entries are therefore **set** by the run and never inherited: they
 * point at the isolated root of the run.
 */
export const HOME_ENV_KEYS = ["HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH"];

/**
 * The entries of the environment that name the isolated home of the run.
 *
 * The home is a directory of the run, and the entries name it in the way
 * that the runtime of the platform reads it: `HOME` and `USERPROFILE`
 * name the directory itself, and `HOMEDRIVE` and `HOMEPATH` name its
 * volume and the path on that volume.
 */
export function isolatedHomeEnv(homeDir: string): Record<string, string> {
  const resolved = resolve(homeDir);
  const parts = splitHome(resolved);
  return {
    HOME: resolved,
    USERPROFILE: resolved,
    ...(parts === null ? {} : { HOMEDRIVE: parts.drive, HOMEPATH: parts.tail }),
  };
}

/**
 * The volume and the path of a home directory, or null when the path has
 * no volume of its own.
 */
function splitHome(resolved: string): { drive: string; tail: string } | null {
  const match = /^([A-Za-z]:)([\\/].*)$/.exec(resolved);
  if (match === null) return null;
  return { drive: match[1] as string, tail: match[2] as string };
}

/**
 * The problems of the home of a child environment.
 *
 * A child that names a home outside the isolated root of the run reaches
 * the daily environment of the user, and the run refuses it.
 */
export function auditHomeIsolation(
  env: Record<string, string | undefined> = {},
  homeDir = "",
): string[] {
  const problems: string[] = [];
  const root = homeDir.trim() === "" ? "" : resolve(homeDir);
  const parsed = root === "" ? null : splitHome(root);
  const drive = parsed === null ? "" : parsed.drive;
  const tail = parsed === null ? "" : parsed.tail;
  const entries = new Map<string, string>();
  for (const [name, value] of Object.entries(env ?? {})) {
    entries.set(name.toLowerCase(), String(value ?? ""));
  }
  const check = (key: string, expected: string): void => {
    const value = entries.get(key.toLowerCase());
    if (value === undefined) return;
    if (root === "" || value.toLowerCase() !== String(expected).toLowerCase()) {
      problems.push(`the home entry ${key} of the child is not the isolated root of the run`);
    }
  };
  check("HOME", root);
  check("USERPROFILE", root);
  check("HOMEDRIVE", drive);
  check("HOMEPATH", tail);
  return problems;
}

/**
 * Build the environment of a child.
 *
 * Only the allowlisted system entries are inherited. The overrides are
 * applied last and win; a value of `undefined` removes an entry.
 */
export function buildRunEnv(
  baseEnv: Record<string, string | undefined> = {},
  overrides: Record<string, string | undefined> = {},
): Record<string, string> {
  const allowlist = new Set(INHERITED_ENV_ALLOWLIST.map((key) => key.toLowerCase()));
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(baseEnv ?? {})) {
    if (typeof value !== "string" || value === "") continue;
    if (!allowlist.has(key.toLowerCase())) continue;
    if (CREDENTIAL_KEY_PATTERN.test(key)) continue;
    result[key] = value;
  }
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === undefined || value === null) {
      delete result[key];
      continue;
    }
    result[key] = String(value);
  }
  return result;
}

/**
 * The problems of a child environment.
 *
 * `allowedSecretKeys` are the entries that the run sets itself: the random
 * password of the instance and the one approved credential.
 */
export function auditRunEnv(
  env: Record<string, string | undefined> = {},
  allowedSecretKeys: string[] = [],
): string[] {
  const allowed = new Set(allowedSecretKeys.map((key) => key.toLowerCase()));
  const problems: string[] = [];
  for (const key of Object.keys(env ?? {})) {
    const lower = key.toLowerCase();
    if (allowed.has(lower)) continue;
    if (CREDENTIAL_KEY_PATTERN.test(key)) {
      problems.push(`a credential shaped environment entry is present: ${key}`);
    }
  }
  for (const key of FORBIDDEN_CHILD_ENV_KEYS) {
    if (Object.keys(env ?? {}).some((entry) => entry.toLowerCase() === key.toLowerCase())) {
      problems.push(`a native entry point of the user is present: ${key}`);
    }
  }
  return problems;
}
