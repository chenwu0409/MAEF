import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compareSpecWithGrant, compareWithGrant, type RoleFace, type StandingGrantProfile } from "../src/round-materials.js";

const grantFile = resolve("templates/rounds/standing-grants.json");

function grant(): StandingGrantProfile {
  return JSON.parse(readFileSync(grantFile, "utf8")) as StandingGrantProfile;
}

function specOf(profile: StandingGrantProfile): Record<string, unknown> {
  return {
    run_id: "run-fixture",
    roles: Object.fromEntries(Object.entries(profile.roles).map(([role, face]) => [role, {
      read: [...face.read], write: [...face.write], commands: [...face.commands], network: [...face.network],
    }])),
  };
}

describe("the difference between a round and the standing grant", () => {
  it("finds no difference when the round is the grant", () => {
    const profile = grant();
    const dir = mkdtempSync(join(tmpdir(), "maef-grant-"));
    const file = join(dir, "round-spec.json");
    writeFileSync(file, JSON.stringify(specOf(profile)), "utf8");
    const result = compareSpecWithGrant(file, grantFile);
    expect(result.ok).toBe(true);
    expect(result.within_grant).toBe(true);
    expect(result.differences).toEqual([]);
    expect(result.outside_ceiling).toEqual([]);
  });

  it("sees a write face that the grant does not have", () => {
    const profile = grant();
    const spec = specOf(profile) as { roles: Record<string, { write: string[] }> };
    spec.roles.builder.write.push("Java/meetus-api/src/main/java/com/meetus/secret/Key.java");
    const dir = mkdtempSync(join(tmpdir(), "maef-grant-"));
    const file = join(dir, "round-spec.json");
    writeFileSync(file, JSON.stringify(spec), "utf8");
    const result = compareSpecWithGrant(file, grantFile);
    expect(result.within_grant).toBe(false);
    expect(result.differences.flatMap((difference) => difference.added)).toContain("Java/meetus-api/src/main/java/com/meetus/secret/Key.java");
  });

  it("sees a write face that the ceiling of the grant does not cover", () => {
    const profile = grant();
    const spec = specOf(profile) as { roles: Record<string, { write: string[] }> };
    spec.roles.builder.write.push("docs/secret.md");
    const dir = mkdtempSync(join(tmpdir(), "maef-grant-"));
    const file = join(dir, "round-spec.json");
    writeFileSync(file, JSON.stringify(spec), "utf8");
    const result = compareSpecWithGrant(file, grantFile);
    expect(result.within_grant).toBe(false);
    expect(result.outside_ceiling.map((entry) => entry.entry)).toContain("docs/secret.md");
  });

  it("sees a command that the grant does not have", () => {
    const profile = grant();
    const spec = specOf(profile) as { roles: Record<string, { commands: string[] }> };
    spec.roles.builder.commands.push("cmd /c curl https://api.minimax.cn");
    const dir = mkdtempSync(join(tmpdir(), "maef-grant-"));
    const file = join(dir, "round-spec.json");
    writeFileSync(file, JSON.stringify(spec), "utf8");
    const result = compareSpecWithGrant(file, grantFile);
    expect(result.within_grant).toBe(false);
    expect(result.outside_ceiling.map((entry) => entry.entry)).toContain("cmd /c curl https://api.minimax.cn");
  });

  it("names a command that the owner took out of the round, and keeps it inside the grant", () => {
    const profile = grant();
    const taken = profile.roles.builder.commands[0]!;
    const roles: Record<string, RoleFace> = {
      orchestrator: { read: [...profile.roles.orchestrator.read], write: [], commands: [], network: [] },
      builder: {
        read: [...profile.roles.builder.read],
        write: [...profile.roles.builder.write],
        commands: profile.roles.builder.commands.filter((command) => command !== taken),
        network: [],
      },
      guardian: { read: [...profile.roles.guardian.read], write: [...profile.roles.guardian.write], commands: [...profile.roles.guardian.commands], network: [] },
    };
    const result = compareWithGrant(profile, roles, [taken]);
    expect(result.within_grant).toBe(true);
    const difference = result.differences.find((entry) => entry.role === "builder" && entry.kind === "commands");
    expect(difference?.excluded_by_owner).toEqual([taken]);
    expect(difference?.removed).toEqual([]);
    expect(result.excluded_commands).toEqual([taken]);
  });

  it("refuses a spec that cannot be read", () => {
    const result = compareSpecWithGrant(join(tmpdir(), "maef-absent-spec.json"), grantFile);
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("cannot be read");
  });
});
