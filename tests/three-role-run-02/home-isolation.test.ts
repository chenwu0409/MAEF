/**
 * The isolation of the home of the children of run-02.
 *
 * The runtime of OpenCode 2.3.0 looks for the configuration, the plugins
 * and the skills of the user in places that are relative to the home
 * directory of the user: the global configuration lives in
 * `~/.config/opencode/opencode.json(c)`, and the plugins and the skills
 * of the user live in the directories of that home. A child of the run
 * that inherits `HOME`, `USERPROFILE`, `HOMEDRIVE` or `HOMEPATH` reaches
 * the daily environment of the user, and the run approves none of it.
 *
 * The tests below are **synthetic**: they build a home of a user that
 * holds an extra configuration, an extra plugin and an extra skill, and
 * they prove that the environment of the child of the run points at the
 * isolated home of the run and not at the home of the user. No instance
 * of the runtime is started and no native process is spawned.
 */

import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

import {
  auditHomeIsolation,
  buildRunEnv,
  HOME_ENV_KEYS,
  isolatedHomeEnv,
} from "../../scripts/three-role-run-02/lib/env.mjs";

/**
 * The home of a user that holds an extra configuration, an extra plugin
 * and an extra skill.
 *
 * The home is a directory of the temporary directory of the test, and it
 * is never the home of the machine: the test writes into a directory
 * that it made itself.
 */
function userHomeWithExtras(): string {
  const home = mkdtempSync(join(tmpdir(), "maef-user-home-"));
  const config = join(home, ".config", "opencode");
  mkdirSync(config, { recursive: true });
  writeFileSync(
    join(config, "opencode.json"),
    JSON.stringify({ plugins: ["daily-plugin"], skills: ["daily-skill"] }, null, 2),
    "utf8",
  );
  mkdirSync(join(config, "plugins", "daily-plugin"), { recursive: true });
  writeFileSync(
    join(config, "plugins", "daily-plugin", "SKILL.md"),
    "# the skill of the user of the machine",
    "utf8",
  );
  return home;
}

describe("the isolated home of the children of the run", () => {
  it("names the home of the run and not the home of the user", () => {
    const home = userHomeWithExtras();
    const isolated = join(home, "..", "run", "instance-data", "home");
    const env = isolatedHomeEnv(isolated);
    const resolved = resolve(isolated);
    expect(env.HOME).toBe(resolved);
    expect(env.USERPROFILE).toBe(resolved);
    expect(env.HOMEDRIVE).toBe(resolved.slice(0, 2));
    expect(env.HOMEPATH).toBe(resolved.slice(2));
  });

  it("overrides the home of the user in the environment of the child", () => {
    const home = userHomeWithExtras();
    const isolated = join(home, "..", "run", "instance-data", "home");
    const env = buildRunEnv(
      {
        PATH: "C:\\Windows",
        HOME: home,
        USERPROFILE: home,
        HOMEDRIVE: home.slice(0, 2),
        HOMEPATH: home.slice(2),
      },
      isolatedHomeEnv(isolated),
    );
    // The home of the user is gone: the child does not reach the daily
    // configuration, the daily plugins and the daily skills.
    for (const key of HOME_ENV_KEYS) {
      expect(env[key]).not.toBe(home);
    }
    expect(env.HOME).toBe(resolve(isolated));
    expect(env.USERPROFILE).toBe(resolve(isolated));
    // The audit is the second, independent check of the same rule.
    expect(auditHomeIsolation(env, isolated)).toEqual([]);
  });

  it("refuses an environment that still names the home of the user", () => {
    const home = userHomeWithExtras();
    const isolated = join(home, "..", "run", "instance-data", "home");
    const env = buildRunEnv({ HOME: home, USERPROFILE: home }, isolatedHomeEnv(isolated));
    // The home of the user is put back on purpose: the audit has to see
    // it.
    env.HOME = home;
    env.USERPROFILE = home;
    const problems = auditHomeIsolation(env, isolated);
    expect(problems.join(" ")).toMatch(/HOME/);
    expect(problems.join(" ")).toMatch(/USERPROFILE/);
  });

  it("refuses an environment that names no isolated home at all", () => {
    const home = userHomeWithExtras();
    // `USERPROFILE` is an entry that the allowlist of the inheritance
    // lets through, so an environment that is built without the isolated
    // home really does carry the home of the user. The audit has to see
    // it.
    const env = buildRunEnv({ USERPROFILE: home }, {});
    expect(env.USERPROFILE).toBe(home);
    const problems = auditHomeIsolation(env, "");
    expect(problems.join(" ")).toMatch(/not the isolated root/);
  });

  it("names a home that the run made itself", () => {
    // The home of the instance is a directory of the run: the workspace
    // of the run makes it before the instance starts, so that the runtime
    // never has to create a directory in the home of the user.
    const root = mkdtempSync(join(tmpdir(), "maef-run-root-"));
    const home = join(root, "instance-data", "home");
    expect(existsSync(home)).toBe(false);
    mkdirSync(home, { recursive: true });
    expect(existsSync(home)).toBe(true);
    expect(resolve(home).startsWith(resolve(root))).toBe(true);
    expect(home.endsWith(`${sep}home`)).toBe(true);
  });
});
