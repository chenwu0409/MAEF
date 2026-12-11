/**
 * The dependency exception of a round is a field that may not be empty.
 *
 * The contract of the repository says so, and the round that was prepared
 * by the released package wrote an empty string into that field: the
 * preparation then refused the round it had just written, and the refusal
 * named no field. These tests hold the two ends of that: the package never
 * writes an empty exception, and the record of the approval carries the
 * exception of the frozen round.
 */

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateRoundSpec } from "../../maef-runner/dist/round-spec.js";
import { approvalRecord, packageRound, type StandingGrantProfile } from "../src/round-materials.js";

const providerId = "minimax-cn-coding-plan-go";

function syntheticProfile(): StandingGrantProfile {
  const empty = { read: [], write: [], commands: [], network: [] };
  return {
    profile_id: "synthetic",
    ceiling: { files: ["src/**"], commands: [], network: [] },
    roles: {
      orchestrator: { ...empty },
      builder: { ...empty, write: ["src/**"] },
      guardian: { ...empty },
    },
  };
}

function syntheticRound(): {
  root: string; project: string; installRoot: string; runtimeRoot: string;
  profileFile: string; packageRoot: string;
} {
  const root = mkdtempSync(join(tmpdir(), "maef-exception-"));
  const project = join(root, "project");
  const installRoot = join(root, "install");
  const runtimeRoot = join(root, "runtime");
  mkdirSync(join(project, "src"), { recursive: true });
  mkdirSync(installRoot, { recursive: true });
  mkdirSync(runtimeRoot, { recursive: true });
  writeFileSync(join(project, "src", "kept.ts"), "export const kept = 1;\n", "utf8");
  const profileFile = join(root, "profile.json");
  writeFileSync(profileFile, JSON.stringify(syntheticProfile()), "utf8");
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

describe("the package of a round names a dependency exception", () => {
  it("writes a value that obeys the contract when the owner names none", () => {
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
      acceptedRisks: ["R-FIX-01"],
      taskRef: "SYNTH-001",
    });
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(result.specFile!, "utf8")) as Record<string, unknown>;
    expect(String(spec["accepted_dependency_exception"]).length).toBeGreaterThan(0);
    // The spec the package wrote is a spec the contract accepts.
    expect(validateRoundSpec(spec).ok).toBe(true);
    // The place of the execution plan is told to the person who runs it.
    expect(result.planFile).toBe(String((spec["materials"] as Record<string, unknown>)["plan"]));
  });

  it("keeps the exception of the owner when there is one", () => {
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
      acceptedRisks: ["R-FIX-01"],
      acceptedDependencyException: "R-FIX-04",
      taskRef: "SYNTH-001",
    });
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(result.specFile!, "utf8")) as Record<string, unknown>;
    expect(spec["accepted_dependency_exception"]).toBe("R-FIX-04");
  });
});

describe("the record of the approval carries the exception of the frozen round", () => {
  it("takes it from the frozen spec when the record names none", () => {
    const round = syntheticRound();
    const packaged = packageRound({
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
    });
    expect(packaged.ok).toBe(true);
    const words = join(round.root, "owner-words.txt");
    writeFileSync(words, "批准这一轮。\n", "utf8");
    const out = join(round.root, "approval.json");
    const record = approvalRecord({
      specFile: packaged.specFile!,
      ownerWords: readFileSync(words, "utf8"),
      answerSource: "the words of the owner",
      outFile: out,
      acceptedRisks: ["R-FIX-01"],
    });
    expect(record.ok).toBe(true);
    const written = JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>;
    expect(written["accepted_dependency_exception"]).toBe("R-FIX-04");
  });

  it("refuses a record that claims another exception than the frozen round", () => {
    const round = syntheticRound();
    const packaged = packageRound({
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
    });
    expect(packaged.ok).toBe(true);
    const words = join(round.root, "owner-words.txt");
    writeFileSync(words, "批准这一轮。\n", "utf8");
    const out = join(round.root, "approval-other.json");
    const record = approvalRecord({
      specFile: packaged.specFile!,
      ownerWords: readFileSync(words, "utf8"),
      answerSource: "the words of the owner",
      outFile: out,
      acceptedRisks: ["R-FIX-01"],
      acceptedDependencyException: "R-FIX-99",
    });
    expect(record.ok).toBe(false);
    expect(record.problem).toContain("R-FIX-99");
    expect(record.problem).toContain("R-FIX-04");
  });
});
