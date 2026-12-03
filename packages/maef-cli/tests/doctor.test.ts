/**
 * The self-check of the machine: what is missing before a round starts.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readDoctor, renderDoctor } from "../src/doctor.js";

function machine(): { root: string; installRoot: string; runtimeRoot: string; binary: string } {
  const root = mkdtempSync(join(tmpdir(), "maef-doctor-"));
  const installRoot = join(root, "install");
  const runtimeRoot = join(root, "runtime");
  mkdirSync(join(installRoot, "templates", "rounds"), { recursive: true });
  mkdirSync(join(installRoot, "policies"), { recursive: true });
  mkdirSync(join(installRoot, "schemas"), { recursive: true });
  mkdirSync(runtimeRoot, { recursive: true });
  writeFileSync(join(installRoot, "templates", "rounds", "morgan-led-instructions.md"), "# instructions\n");
  writeFileSync(join(installRoot, "templates", "rounds", "morgan-led-task.md"), "# task\n");
  writeFileSync(join(installRoot, "policies", "coding-team.json"), "{}\n");
  writeFileSync(join(installRoot, "schemas", "work-loop-intent.schema.json"), "{}\n");
  const binary = join(root, "opencode-fixture.exe");
  writeFileSync(binary, "fixture-binary-bytes");
  return { root, installRoot, runtimeRoot, binary };
}

describe("the self-check of the machine", () => {
  it("says what is missing and what is there", () => {
    const m = machine();
    const reading = readDoctor({
      installRoot: m.installRoot,
      runtimeRoot: m.runtimeRoot,
      env: { MAEF_OPENCODE_BINARY: m.binary },
    });
    const ids = reading.checks.map((check) => check.id);
    expect(ids).toContain("native_binary");
    expect(ids).toContain("install:templates/rounds/morgan-led-task.md");
    const binary = reading.checks.find((check) => check.id === "native_binary");
    expect(binary?.ok).toBe(true);
    expect(binary?.detail).toBe(m.binary);
  });

  it("names the variables of the credentials and never reads their values", () => {
    const m = machine();
    const reading = readDoctor({
      installRoot: m.installRoot,
      runtimeRoot: m.runtimeRoot,
      env: { MAEF_OPENCODE_BINARY: m.binary, MINIMAX_API_KEY_GO: "secret-value" },
    });
    // The name of the variable is reported.
    expect(reading.credential_env_names).toContain("MINIMAX_API_KEY_GO");
    const check = reading.checks.find((entry) => entry.id === "credential:MINIMAX_API_KEY_GO");
    expect(check?.ok).toBe(true);
    // The value of the variable is nowhere in the reading.
    expect(JSON.stringify(reading)).not.toContain("secret-value");
    expect(renderDoctor(reading)).not.toContain("secret-value");
  });

  it("says that a credential that is not set is missing", () => {
    const m = machine();
    const reading = readDoctor({
      installRoot: m.installRoot,
      runtimeRoot: m.runtimeRoot,
      env: { MAEF_OPENCODE_BINARY: m.binary },
    });
    const check = reading.checks.find((entry) => entry.id === "credential:MINIMAX_API_KEY_GO");
    expect(check?.ok).toBe(false);
    expect(check?.detail).toContain("not set");
    expect(reading.ok).toBe(false);
  });

  it("says that the installation of the runtime is missing", () => {
    const m = machine();
    const reading = readDoctor({
      installRoot: m.installRoot,
      runtimeRoot: m.runtimeRoot,
      env: { PATH: "" },
    });
    const check = reading.checks.find((entry) => entry.id === "native_binary");
    expect(check?.ok).toBe(false);
    expect(check?.detail).toContain("MAEF_OPENCODE_BINARY");
  });

  it("looks for the ledger and the grant of the project when a project is named", () => {
    const m = machine();
    const project = join(m.root, "project");
    mkdirSync(join(project, ".sop"), { recursive: true });
    mkdirSync(join(project, "maef"), { recursive: true });
    const reading = readDoctor({
      installRoot: m.installRoot,
      runtimeRoot: m.runtimeRoot,
      projectDir: project,
      env: { MAEF_OPENCODE_BINARY: m.binary },
    });
    const ledger = reading.checks.find((check) => check.id === "task_ledger");
    expect(ledger?.ok).toBe(false);
    const grant = reading.checks.find((check) => check.id === "standing_grant");
    expect(grant?.ok).toBe(false);
    expect(grant?.detail).toContain("--profile");
  });
});
