import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  packageRound,
  type StandingGrantProfile,
} from "../src/round-materials.js";

/**
 * The gate of the calls that reach the vendor.
 *
 * The standing grant of the owner says which commands reach the vendor and
 * how many times each of them may run in one round. The round states the
 * target of the round: how many of those calls it wants.
 *
 * A target of zero is a fact that the machine can hold: the counted
 * commands are taken out of the command list of the role, so that the
 * runtime may not call the vendor at all.
 *
 * A target above zero is held by the counting wrapper: the role runs the
 * wrapper, the wrapper counts the call and refuses the one that is above
 * the number the grant allows. The command that really reaches the vendor
 * is in no command list of the round, so a call cannot be made without
 * being counted.
 *
 * The tests below say both: what the round does to the command list, and
 * what it says in the facts of the package.
 */

const providerId = "minimax-cn-coding-plan-go";
const RAW_PARSE = "cmd /c node C:/Users/Public/maef-trial/run-59/chain-probe.mjs parse";
const RAW_REPORT = "cmd /c node C:/Users/Public/maef-trial/run-59/chain-probe.mjs report";
const COUNTED_PARSE =
  "cmd /c F:/projects/MAEF/templates/rounds/helpers/vendor-call.cmd --grant F:/projects/MAEF/templates/rounds/standing-grants.json --role builder --key chain-probe.parse";
const COUNTED_REPORT =
  "cmd /c F:/projects/MAEF/templates/rounds/helpers/vendor-call.cmd --grant F:/projects/MAEF/templates/rounds/standing-grants.json --role builder --key chain-probe.report";

function profileWithVendor(): StandingGrantProfile {
  const empty = { read: [], write: [], commands: [], network: [] };
  return {
    profile_id: "synthetic-vendor",
    ceiling: {
      files: ["src/**"],
      // The raw commands are in the ceiling of the synthetic profile on
      // purpose: the gate has to take them out on its own.
      commands: [RAW_PARSE, RAW_REPORT, COUNTED_PARSE, COUNTED_REPORT],
      network: [],
    },
    roles: {
      orchestrator: { ...empty },
      builder: {
        ...empty,
        write: ["src/**"],
        commands: [RAW_PARSE, RAW_REPORT, COUNTED_PARSE, COUNTED_REPORT, "cmd /c verify.cmd"],
        vendor_bearing_commands: [
          {
            command: COUNTED_PARSE,
            key: "chain-probe.parse",
            vendor_command: RAW_PARSE,
            max_calls_per_round: 1,
            note: "one vendor parse",
          },
          {
            command: COUNTED_REPORT,
            key: "chain-probe.report",
            vendor_command: RAW_REPORT,
            max_calls_per_round: 1,
            note: "one vendor report",
          },
        ],
      },
      guardian: { ...empty },
    },
  };
}

function syntheticRound(profile: StandingGrantProfile = profileWithVendor()): {
  root: string; project: string; installRoot: string; runtimeRoot: string;
  profileFile: string; packageRoot: string;
} {
  const root = mkdtempSync(join(tmpdir(), "maef-vendor-gate-"));
  const project = join(root, "project");
  const installRoot = join(root, "install");
  const runtimeRoot = join(root, "runtime");
  mkdirSync(join(project, "src"), { recursive: true });
  mkdirSync(installRoot, { recursive: true });
  mkdirSync(runtimeRoot, { recursive: true });
  writeFileSync(join(project, "src", "kept.ts"), "export const kept = 1;\n", "utf8");
  const profileFile = join(root, "profile.json");
  writeFileSync(profileFile, JSON.stringify(profile), "utf8");
  const binary = join(root, "synthetic-binary");
  const instruction = join(root, "synthetic-instruction");
  writeFileSync(binary, "not executable", "utf8");
  writeFileSync(instruction, "synthetic", "utf8");
  return {
    root,
    project,
    installRoot,
    runtimeRoot,
    profileFile,
    packageRoot: join(runtimeRoot, "projects", "synthetic", "runs", "synthetic-round", "materials"),
  };
}

function prepare(
  round: ReturnType<typeof syntheticRound>,
  vendorCallTargets: { role: "orchestrator" | "builder" | "guardian"; calls: number }[],
): ReturnType<typeof packageRound> {
  return packageRound({
    profileFile: round.profileFile,
    runId: "synthetic-round",
    projectDir: round.project,
    installRoot: round.installRoot,
    runtimeRoot: round.runtimeRoot,
    projectRef: "synthetic",
    packageRoot: round.packageRoot,
    instancePort: 52290,
    corePort: 52390,
    budget: 1,
    providerId,
    modelId: "synthetic",
    nativeBinaryPath: join(round.root, "synthetic-binary"),
    instructionFilePath: join(round.root, "synthetic-instruction"),
    baselineRoots: ["src"],
    acceptedRisks: ["R-FIX-01"],
    acceptedDependencyException: "R-FIX-04",
    taskRef: "SYNTH-001",
    vendorCallTargets,
  });
}

interface GateFacts {
  vendor_call_gate: Record<string, {
    target: number;
    granted_max: number;
    removed_commands: string[];
    enforcement: string;
    counted_commands: { command: string; key: string; vendor_command: string; max_calls_per_round: number }[];
  }>;
  excluded_commands: string[];
  vendor_bearing_commands: Record<string, {
    command: string; key: string; vendor_command: string; max_calls_per_round: number; note: string;
  }[]>;
}

describe("the gate of the calls that reach the vendor", () => {
  it("takes the counted commands out of the round when the target is zero", () => {
    const round = syntheticRound();
    const result = prepare(round, [{ role: "builder", calls: 0 }]);
    expect(result.ok).toBe(true);

    // The command list of the role does not hold the counted commands any
    // more: the runtime may not call the vendor at all.
    const spec = JSON.parse(readFileSync(String(result.specFile), "utf8")) as {
      roles: Record<string, { commands: string[] }>;
    };
    expect(spec.roles["builder"]!.commands).toEqual(["cmd /c verify.cmd"]);

    // The configuration of the round is the one that the runtime reads.
    const config = JSON.parse(readFileSync(String(result.configFile), "utf8")) as {
      policy: { commands: string[]; roles: Record<string, { commands: string[] }> };
    };
    expect(config.policy.roles["builder"]!.commands).toEqual(["cmd /c verify.cmd"]);
    expect(config.policy.commands).not.toContain(COUNTED_PARSE);
    expect(config.policy.commands).not.toContain(COUNTED_REPORT);
  });

  it("says in the facts what the target was and which commands it took out", () => {
    const round = syntheticRound();
    const result = prepare(round, [{ role: "builder", calls: 0 }]);
    expect(result.ok).toBe(true);
    const facts = JSON.parse(readFileSync(String(result.factsFile), "utf8")) as GateFacts;
    expect(facts.vendor_call_gate["builder"]).toEqual({
      target: 0,
      granted_max: 2,
      removed_commands: [COUNTED_PARSE, COUNTED_REPORT],
      enforcement: "removed_from_command_list",
      counted_commands: [],
    });
    expect(facts.excluded_commands).toContain(COUNTED_PARSE);
    expect(facts.excluded_commands).toContain(COUNTED_REPORT);
  });

  it("keeps the counted commands when the target is above zero, and says that they are counted", () => {
    const round = syntheticRound();
    const result = prepare(round, [{ role: "builder", calls: 1 }]);
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(String(result.specFile), "utf8")) as {
      roles: Record<string, { commands: string[] }>;
    };
    expect(spec.roles["builder"]!.commands).toContain(COUNTED_PARSE);
    expect(spec.roles["builder"]!.commands).toContain(COUNTED_REPORT);
    const facts = JSON.parse(readFileSync(String(result.factsFile), "utf8")) as GateFacts;
    expect(facts.vendor_call_gate["builder"]!.target).toBe(1);
    expect(facts.vendor_call_gate["builder"]!.removed_commands).toEqual([]);
    // The count is held by the wrapper: the program says so instead of
    // claiming a number of calls it does not hold itself.
    expect(facts.vendor_call_gate["builder"]!.enforcement).toBe("counted_by_wrapper");
    expect(facts.vendor_call_gate["builder"]!.counted_commands).toEqual([
      {
        command: COUNTED_PARSE,
        key: "chain-probe.parse",
        vendor_command: RAW_PARSE,
        max_calls_per_round: 1,
      },
      {
        command: COUNTED_REPORT,
        key: "chain-probe.report",
        vendor_command: RAW_REPORT,
        max_calls_per_round: 1,
      },
    ]);
  });

  it("takes the command of the vendor out of every command list, so that a call cannot be made without a count", () => {
    const round = syntheticRound();
    const result = prepare(round, [{ role: "builder", calls: 1 }]);
    expect(result.ok).toBe(true);
    const config = JSON.parse(readFileSync(String(result.configFile), "utf8")) as {
      policy: { commands: string[]; roles: Record<string, { commands: string[] }> };
    };
    for (const command of config.policy.commands) {
      expect(command).not.toBe(RAW_PARSE);
      expect(command).not.toBe(RAW_REPORT);
    }
    for (const role of Object.keys(config.policy.roles)) {
      for (const command of config.policy.roles[role]!.commands) {
        expect(command).not.toBe(RAW_PARSE);
        expect(command).not.toBe(RAW_REPORT);
      }
    }
    const facts = JSON.parse(readFileSync(String(result.factsFile), "utf8")) as GateFacts;
    expect(facts.excluded_commands).toContain(RAW_PARSE);
    expect(facts.excluded_commands).toContain(RAW_REPORT);
  });

  it("refuses a target that is above the number of calls the grant of the owner allows", () => {
    const round = syntheticRound();
    const result = prepare(round, [{ role: "builder", calls: 3 }]);
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("allows 2");
  });

  it("refuses a round whose counted command is not in the command list of the role", () => {
    const profile = profileWithVendor();
    const withoutCounted = profile.roles.builder.commands.filter(
      (command) => command !== COUNTED_PARSE && command !== COUNTED_REPORT,
    );
    const weakened: StandingGrantProfile = {
      ...profile,
      roles: { ...profile.roles, builder: { ...profile.roles.builder, commands: withoutCounted } },
    };
    const round = syntheticRound(weakened);
    const result = prepare(round, [{ role: "builder", calls: 1 }]);
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("without a count");
  });

  it("refuses a target that is not a number of calls", () => {
    const round = syntheticRound();
    const result = packageRound({
      profileFile: round.profileFile,
      runId: "synthetic-round",
      projectDir: round.project,
      installRoot: round.installRoot,
      runtimeRoot: round.runtimeRoot,
      projectRef: "synthetic",
      packageRoot: round.packageRoot,
      instancePort: 52290,
      corePort: 52390,
      budget: 1,
      providerId,
      modelId: "synthetic",
      nativeBinaryPath: join(round.root, "synthetic-binary"),
      instructionFilePath: join(round.root, "synthetic-instruction"),
      baselineRoots: ["src"],
      taskRef: "SYNTH-001",
      vendorCallTargets: [{ role: "builder", calls: -1 }],
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("not a number of calls");
  });

  it("refuses a target of a role that the grant of the owner does not name", () => {
    const round = syntheticRound();
    const result = packageRound({
      profileFile: round.profileFile,
      runId: "synthetic-round",
      projectDir: round.project,
      installRoot: round.installRoot,
      runtimeRoot: round.runtimeRoot,
      projectRef: "synthetic",
      packageRoot: round.packageRoot,
      instancePort: 52290,
      corePort: 52390,
      budget: 1,
      providerId,
      modelId: "synthetic",
      nativeBinaryPath: join(round.root, "synthetic-binary"),
      instructionFilePath: join(round.root, "synthetic-instruction"),
      baselineRoots: ["src"],
      taskRef: "SYNTH-001",
      vendorCallTargets: [{ role: "reviewer" as "builder", calls: 0 }],
    });
    expect(result.ok).toBe(false);
  });
});