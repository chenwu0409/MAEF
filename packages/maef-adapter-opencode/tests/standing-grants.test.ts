import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildRolePermissions, checkGuardianWorkspace } from "@maef/adapter-opencode";

/**
 * The standing grant profile of the rounds.
 *
 * The profile is the answer to a measured problem: the round of run-61
 * spent 92 minutes in one builder turn, because the full test suite ran 21
 * times, the backend restarted 19 times, and the evidence of the failure
 * (the log of the backend, the script of the database, the report of the
 * test) was not in the read face of the role.
 *
 * The tests below hold three lines:
 *
 * 1. every grant of the profile is one the runtime can express exactly, so
 *    the profile is not a wish but a working scope;
 * 2. the profile grants no vendor call except the one that is counted, and
 *    grants the guardian none at all;
 * 3. the rhythm of the round is written in the templates that the runner
 *    injects, so a round cannot be launched without it.
 */

interface StandingProfile {
  profile_id: string;
  status: string;
  ceiling: { files: string[]; commands: string[]; network: string[] };
  roles: Record<string, {
    read: string[];
    write: string[];
    commands: string[];
    network: string[];
    vendor_bearing_commands?: { command: string; key?: string; vendor_command?: string; max_calls_per_round: number }[];
    verification_root?: string;
    verification_commands?: { command: string; output_paths: string[]; note?: string }[];
  }>;
  verification_rhythm: Record<string, string>;
}

const PROFILE_PATH = resolve("templates/rounds/standing-grants.json");
const PROJECT_DIR = "F:/projects/meetusmvp/meet-us";
const profile = JSON.parse(readFileSync(PROFILE_PATH, "utf8")) as StandingProfile;

const VENDOR_PATTERN = /upload|interview|asr|\btags\b|analyze|\breport\b/i;

describe("the standing grant profile of the rounds", () => {
  it("names one profile and carries the rhythm it was made for", () => {
    expect(profile.profile_id).toBe("meetus-verify-rhythm-v1");
    expect(profile.verification_rhythm.during_change).toContain("verify-target.cmd");
    expect(profile.verification_rhythm.once_at_the_end).toContain("verify-all.cmd");
    expect(profile.verification_rhythm.restart).toContain("build-and-restart.cmd");
    expect(profile.verification_rhythm.evidence_first).toContain("surefire-reports");
  });

  it("expresses every grant of the profile exactly", () => {
    const built = buildRolePermissions(profile.roles, profile.ceiling);
    expect(built.problems).toEqual([]);
  });

  it("keeps the evidence of the failure inside the read face of the roles", () => {
    const builder = profile.roles.builder.read;
    const guardian = profile.roles.guardian.read;
    for (const face of [builder, guardian]) {
      expect(face).toContain("SQL/**");
      expect(face).toContain("Java/meetus-api/target/surefire-reports/**");
      expect(face).toContain("Java/meetus-api/target/classes/**");
    }
  });

  it("grants no vendor call except the ones that are counted, and none to the guardian", () => {
    const counted = profile.roles.builder.vendor_bearing_commands ?? [];
    expect(counted).toHaveLength(2);
    expect(counted.map((entry) => entry.command)).toEqual([
      "cmd /c F:/projects/MAEF/templates/rounds/helpers/vendor-call.cmd --grant F:/projects/MAEF/templates/rounds/standing-grants.json --role builder --key chain-probe.parse",
      "cmd /c F:/projects/MAEF/templates/rounds/helpers/vendor-call.cmd --grant F:/projects/MAEF/templates/rounds/standing-grants.json --role builder --key chain-probe.report",
    ]);
    for (const entry of counted) {
      expect(entry.max_calls_per_round).toBe(1);
    }
    const countedCommands = counted.map((entry) => entry.command);
    for (const role of Object.keys(profile.roles)) {
      for (const command of profile.roles[role].commands) {
        // A counted command is the one the human approved and the runtime
        // counts; every other command must not reach a vendor at all.
        if (countedCommands.includes(command)) continue;
        expect(VENDOR_PATTERN.test(command)).toBe(false);
      }
    }
    // The counted commands are the parse and the report of the probe; the
    // guardian has none of them.
    expect(profile.roles.builder.commands.filter((c) => c.endsWith("parse"))).toHaveLength(1);
    expect(profile.roles.builder.commands.filter((c) => c.endsWith("report"))).toHaveLength(1);
    expect(profile.roles.guardian.commands.filter((c) => c.endsWith("parse"))).toHaveLength(0);
    expect(profile.roles.guardian.commands.filter((c) => c.endsWith("report"))).toHaveLength(0);
  });

  it("reaches the vendor only through the counting wrapper, and keeps the raw command out of every list", () => {
    const counted = profile.roles.builder.vendor_bearing_commands ?? [];
    // Every counted command names the key of the call and the command that
    // really reaches the vendor: the wrapper runs it and counts it.
    expect(counted.map((entry) => entry.key)).toEqual(["chain-probe.parse", "chain-probe.report"]);
    const rawCommands = counted.map((entry) => entry.vendor_command);
    expect(rawCommands).toEqual([
      "cmd /c node C:/Users/Public/maef-trial/run-59/chain-probe.mjs parse",
      "cmd /c node C:/Users/Public/maef-trial/run-59/chain-probe.mjs report",
    ]);
    // The raw command of the vendor is in no command list of the round:
    // a call cannot be made without passing the count.
    for (const raw of rawCommands) {
      expect(profile.ceiling.commands).not.toContain(raw);
      for (const role of Object.keys(profile.roles)) {
        expect(profile.roles[role].commands).not.toContain(raw);
      }
    }
    // The counted command is in the list of the builder and in the ceiling.
    for (const entry of counted) {
      expect(profile.roles.builder.commands).toContain(entry.command);
      expect(profile.ceiling.commands).toContain(entry.command);
    }
  });

  it("gives the offline re-parse of the captured responses to both roles", () => {
    const reparse = "cmd /c F:/projects/MAEF/templates/rounds/helpers/reparse-llm-capture.cmd";
    expect(profile.roles.builder.commands).toContain(reparse);
    expect(profile.roles.guardian.commands).toContain(reparse);
    // The command re-reads the responses the vendor already gave: it calls no
    // vendor, so it is not a counted command.
    for (const role of Object.keys(profile.roles)) {
      const counted = profile.roles[role].vendor_bearing_commands ?? [];
      expect(counted.map((entry) => entry.command)).not.toContain(reparse);
    }
  });

  it("lets the builder reach the tests it must write and the ones it must locate", () => {
    const builder = profile.roles.builder;
    expect(builder.read).toContain("Java/meetus-api/src/test/java/com/meetus/**");
    expect(builder.write).toContain("Java/meetus-api/src/test/java/com/meetus/service/**");
    // The owner withdrew the expectation of changing a test that pins the
    // top-level status on 2026-11-25: the write face for that one test is
    // gone with it.
    expect(builder.write).not.toContain(
      "Java/meetus-api/src/test/java/com/meetus/config/InternalDetailLeakGuardTest.java",
    );
  });

  it("keeps the orchestrator at zero write and zero command", () => {
    expect(profile.roles.orchestrator.write).toEqual([]);
    expect(profile.roles.orchestrator.commands).toEqual([]);
  });

  it("gives the guardian its own verification directory and no source write", () => {
    expect(profile.roles.guardian.write).toEqual(["Java/meetus-api/src/test/java/com/meetus/guardian/**"]);
    expect(profile.roles.builder.write).not.toContain("Java/meetus-api/src/test/java/com/meetus/guardian/**");
  });

  it("holds the write surface of the reviewer apart and keeps its commands on the approved list", () => {
    // The decision of the owner on 2026-11-25 (D1 and D4): the reviewer
    // keeps the right to design its own route of verification, it writes
    // into its own root only, and it runs the commands of the approved
    // list. The check below is the one that the run of a round makes.
    const guardian = profile.roles.guardian;
    const root = guardian.verification_root;
    expect(root).toBe("Java/meetus-api/src/test/java/com/meetus/guardian");
    const approved = (guardian.verification_commands ?? []).map((entry) => entry.command);
    for (const command of guardian.commands) {
      expect(approved).toContain(command);
    }
    const project = existsSync(PROJECT_DIR) ? PROJECT_DIR : mkdtempSync(join(tmpdir(), "maef-grant-project-"));
    const problems = checkGuardianWorkspace(project, root, profile.roles, guardian.verification_commands ?? []);
    expect(problems).toEqual([]);
  });
});

describe("the rhythm of the round is written in the templates", () => {
  const instructions = readFileSync(resolve("templates/rounds/morgan-led-instructions.md"), "utf8");
  const taskTemplate = readFileSync(resolve("templates/rounds/morgan-led-task.md"), "utf8");

  it("tells the round to test targeted first and the whole suite once", () => {
    expect(instructions).toContain("只跑定向用例");
    expect(instructions).toContain("全量测试只在最后跑一次");
    expect(instructions).toContain("只重启一次被测服务");
  });

  it("tells the round to read the evidence before it infers", () => {
    expect(instructions).toContain("判定失败前先读证据");
    expect(instructions).toContain("测试报告");
  });

  it("asks the round for the read face of the evidence and for the rhythm", () => {
    expect(taskTemplate).toContain("根因证据读面");
    expect(taskTemplate).toContain("验证节奏");
    expect(taskTemplate).toContain("常设授权引用");
  });
});
