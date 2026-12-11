import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { checkScopeSubset } from "@maef/orchestrator";
import type { WriteLocationRule } from "@maef/adapter-opencode";
import { validateRoundSpec } from "../../maef-runner/dist/round-spec.js";
import { describe, expect, it } from "vitest";
import {
  approvalRecord,
  bindVerificationToDelivery,
  compareWithGrant,
  copyForReview,
  countCopyChanges,
  narrowWriteFace,
  packageRound,
  readCopyProvenance,
  recomputeRound,
  type RoleFace,
  type StandingGrantProfile,
} from "../src/round-materials.js";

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

/**
 * A project, a grant and the three places of a synthetic round.
 *
 * The three roots are three different places: the installation of MAEF
 * (read only), the project of the business, and the runtime data root
 * where the round lives. The directory of the materials is not chosen by
 * the test: it is derived from the runtime data root, and the test reads
 * it back from there.
 */
function syntheticRound(): {
  root: string; project: string; installRoot: string; runtimeRoot: string;
  profileFile: string; packageRoot: string;
} {
  const root = mkdtempSync(join(tmpdir(), "maef-materials-"));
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

function packageOf(round: ReturnType<typeof syntheticRound>): Record<string, unknown> {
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
  return result as unknown as Record<string, unknown>;
}

/** A spec of a round whose write face is the given rules. */
function specWith(rules: readonly string[]): { file: string } {
  const dir = mkdtempSync(join(tmpdir(), "maef-spec-"));
  const file = join(dir, "round-spec.json");
  const roles = {
    orchestrator: { read: [], write: [], commands: [], network: [] },
    builder: { read: [], write: [...rules], commands: [], network: [] },
    guardian: { read: [], write: [], commands: [], network: [] },
  };
  writeFileSync(file, JSON.stringify({ run_id: "synthetic-round", roles }), "utf8");
  return { file };
}

/** A baseline of the roots with the files they hold. */
function baselineOf(roots: readonly string[], files: readonly string[]): { file: string } {
  const dir = mkdtempSync(join(tmpdir(), "maef-baseline-"));
  const file = join(dir, "baseline-before.json");
  const map: Record<string, string> = {};
  for (const entry of files) {
    map[entry] = createHash("sha256").update(entry).digest("hex");
  }
  writeFileSync(file, JSON.stringify({ roots: [...roots], files: map }), "utf8");
  return { file };
}

describe("the materials of a round", () => {
  it("refuses a round that names no card, because a default card is the card of another goal", () => {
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
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("names no task card");
    expect(existsSync(join(round.packageRoot, "config", "work-loop.config.json"))).toBe(false);
  });

  it("refuses a runtime data root that already names the round, instead of naming it twice", () => {
    // The id of the round is written into the path of the round exactly
    // once. A base directory that already carries the id is refused: the
    // path of a round is read by a human, and it may not say the same
    // thing twice.
    const round = syntheticRound();
    const result = packageRound({
      profileFile: round.profileFile,
      runId: "synthetic-round",
      projectDir: round.project,
      installRoot: round.installRoot,
      runtimeRoot: join(round.root, "synthetic-round"),
      projectRef: "synthetic",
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
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("already names the round");
    expect(existsSync(join(round.packageRoot, "config", "work-loop.config.json"))).toBe(false);
  });

  it("refuses a host that names a directory of the materials of its own", () => {
    // The round has one place, and it is the place the runtime data root
    // says. A host that names another directory is refused, so that the
    // artifacts of the round and the evidence of the round can never
    // fall apart.
    const round = syntheticRound();
    const result = packageRound({
      profileFile: round.profileFile,
      runId: "synthetic-round",
      projectDir: round.project,
      installRoot: round.installRoot,
      runtimeRoot: round.runtimeRoot,
      projectRef: "synthetic",
      packageRoot: join(round.root, "somewhere-else"),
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
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("derived from the runtime data root");
  });

  it("puts the whole life of the round into the runtime data root, and names the round once", () => {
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
    const spec = JSON.parse(readFileSync(String(result.specFile), "utf8")) as {
      runtime_root: string; project_ref: string; install_root: string;
      temp_root: string; evidence_dir: string; instance_data_dir: string; attempt_ledger: string;
    };
    const slash = (value: string): string => value.replace(/\\/g, "/");
    expect(slash(spec.runtime_root)).toBe(slash(round.runtimeRoot));
    expect(spec.project_ref).toBe("synthetic");
    expect(slash(spec.install_root)).toBe(slash(round.installRoot));
    // Every artifact of the round lives under the runtime data root.
    for (const path of [spec.temp_root, spec.evidence_dir, spec.instance_data_dir, spec.attempt_ledger]) {
      expect(slash(path).startsWith(`${slash(round.runtimeRoot)}/`)).toBe(true);
    }
    // The id of the round appears once in the path of the round.
    const relative = slash(spec.temp_root).slice(slash(round.runtimeRoot).length);
    expect(relative.split("/").filter((part) => part === "synthetic-round")).toHaveLength(1);
    expect(relative).toContain("projects/synthetic/runs");
  });

  it("writes the card of the round into the configuration of the round", () => {
    const round = syntheticRound();
    const packaged = packageOf(round);
    const config = JSON.parse(readFileSync(String(packaged.configFile), "utf8")) as Record<string, unknown>;
    expect(config["task_ref"]).toBe("SYNTH-001");
  });

  it("refuses to write a second package into the same directory and keeps the baseline of the round", () => {
    const round = syntheticRound();
    packageOf(round);
    const baselineFile = join(round.packageRoot, "plan", "baseline-before.json");
    const before = readFileSync(baselineFile, "utf8");
    // A file that the round writes after its preparation.
    writeFileSync(join(round.project, "src", "added.ts"), "export const added = 1;\n", "utf8");
    const second = packageRound({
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
    expect(second.ok).toBe(false);
    expect(second.problem).toContain("already holds");
    // The baseline of the round is the one of the preparation: the file
    // that appeared later is not in it.
    expect(readFileSync(baselineFile, "utf8")).toBe(before);
    expect(JSON.parse(before).files["src/added.ts"]).toBeUndefined();
  });

  it("writes the approval record of the owner once and never overwrites it", () => {
    const round = syntheticRound();
    const packaged = packageOf(round);
    const specFile = String(packaged.specFile);
    const outFile = join(round.root, "approval.json");
    const words = join(round.root, "words.txt");
    writeFileSync(words, "批准本轮执行。\n", "utf8");
    const first = approvalRecord({
      specFile, ownerWords: "批准本轮执行。\n", answerSource: "负责人在对话中的书面答复", outFile,
    });
    expect(first.ok).toBe(true);
    const content = readFileSync(outFile, "utf8");
    const second = approvalRecord({
      specFile, ownerWords: "批准本轮执行。\n", answerSource: "负责人在对话中的书面答复", outFile,
    });
    expect(second.ok).toBe(false);
    expect(second.problem).toContain("never overwritten");
    expect(readFileSync(outFile, "utf8")).toBe(content);
  });
});

describe("the write surface of the reviewer in the materials of a round", () => {
  /** A round whose grant gives the reviewer a write surface of its own. */
  function reviewerRound(
    guardian: Partial<StandingGrantProfile["roles"]["guardian"]>,
  ): ReturnType<typeof syntheticRound> {
    const round = syntheticRound();
    const profile = syntheticProfile();
    const merged: StandingGrantProfile = {
      ...profile,
      roles: {
        ...profile.roles,
        guardian: { ...profile.roles.guardian, ...guardian },
      },
    };
    writeFileSync(round.profileFile, JSON.stringify(merged), "utf8");
    return round;
  }

  /** The result of the preparation of one round. */
  function prepare(round: ReturnType<typeof syntheticRound>): ReturnType<typeof packageRound> {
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
    });
  }

  it("refuses a grant that gives the reviewer a write surface and names no root", () => {
    const round = reviewerRound({ write: ["verify/**"] });
    const result = prepare(round);
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("names no verification root");
  });

  it("refuses a grant that gives the reviewer a command that is not on the approved list", () => {
    const round = reviewerRound({
      write: ["verify/**"],
      commands: ["cmd /c verify.cmd"],
      verification_root: "verify",
      verification_commands: [{ command: "cmd /c another.cmd", output_paths: [] }],
    });
    const result = prepare(round);
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("not on the approved verification list");
  });

  it("derives the root and the approved list of the reviewer from the grant", () => {
    const round = reviewerRound({
      write: ["verify/**"],
      commands: ["cmd /c verify.cmd"],
      verification_root: "verify",
      verification_commands: [{ command: "cmd /c verify.cmd", output_paths: ["out"] }],
    });
    const result = prepare(round);
    expect(result.ok).toBe(true);
    const config = JSON.parse(
      readFileSync(join(round.packageRoot, "config", "work-loop.config.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(config["guardian_verification_root"]).toBe("verify");
    expect(config["guardian_verification_commands"]).toEqual([
      { command: "cmd /c verify.cmd", output_paths: ["out"] },
    ]);
    const facts = JSON.parse(
      readFileSync(join(round.packageRoot, "plan", "package-facts.json"), "utf8"),
    ) as { guardian_verification: { root: string; approved_commands: unknown[] } };
    expect(facts.guardian_verification.root).toBe("verify");
    expect(facts.guardian_verification.approved_commands).toHaveLength(1);
  });
});

describe("the recompute of a round", () => {
  it("does not call a bare path a directory", () => {
    const round = syntheticRound();
    const spec = specWith(["src"]);
    const baseline = baselineOf(["src"], []);
    writeFileSync(join(round.project, "src", "unapproved.txt"), "x\n", "utf8");
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(true);
    expect(result.added).toContain("src/unapproved.txt");
    expect(result.outsideWriteFace).toContain("src/unapproved.txt");
    expect(result.conclusion).toBe("changes_outside_write_face");
  });

  it("gives the direct children to a rule of one level and keeps the deeper ones out", () => {
    const round = syntheticRound();
    const spec = specWith(["src/*"]);
    const baseline = baselineOf(["src"], []);
    writeFileSync(join(round.project, "src", "child.txt"), "x\n", "utf8");
    mkdirSync(join(round.project, "src", "deep"), { recursive: true });
    writeFileSync(join(round.project, "src", "deep", "grandchild.txt"), "x\n", "utf8");
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(true);
    expect(result.outsideWriteFace).not.toContain("src/child.txt");
    expect(result.outsideWriteFace).toContain("src/deep/grandchild.txt");
  });

  it("gives the whole tree to a recursive rule", () => {
    const round = syntheticRound();
    const spec = specWith(["src/**"]);
    const baseline = baselineOf(["src"], []);
    mkdirSync(join(round.project, "src", "deep"), { recursive: true });
    writeFileSync(join(round.project, "src", "deep", "grandchild.txt"), "x\n", "utf8");
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(true);
    expect(result.outsideWriteFace).toEqual([]);
    expect(result.conclusion).toBe("clean");
    expect(result.coverage.complete).toBe(true);
  });

  it("does not let a neighbouring name pass for the directory of the rule", () => {
    const round = syntheticRound();
    const spec = specWith(["src/**"]);
    const baseline = baselineOf(["src", "src-private"], []);
    mkdirSync(join(round.project, "src-private"), { recursive: true });
    writeFileSync(join(round.project, "src-private", "other.txt"), "x\n", "utf8");
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.outsideWriteFace).toContain("src-private/other.txt");
  });

  it("gives nothing to a rule that walks out of the project", () => {
    const round = syntheticRound();
    const spec = specWith(["src/../outside"]);
    const baseline = baselineOf(["src"], []);
    writeFileSync(join(round.project, "src", "kept.ts"), "x\n", "utf8");
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(true);
    expect(result.outsideWriteFace).toContain("src/kept.ts");
  });

  it("agrees with the permission module of the framework", () => {
    const round = syntheticRound();
    const face = ["src/**", "docs/*", "conf/x.json"];
    const spec = specWith(face);
    const roots = ["src", "docs", "conf", "other"];
    const baseline = baselineOf(roots, []);
    const files: string[] = [];
    for (const [path, content] of [
      ["src/a.txt", "x"], ["src/deep/b.txt", "x"], ["docs/d.md", "x"], ["docs/deep/e.md", "x"],
      ["conf/x.json", "x"], ["conf/y.json", "x"], ["other/f.txt", "x"],
    ] as const) {
      const full = join(round.project, path.split("/").join("\\"));
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, `${content}\n`, "utf8");
      files.push(path);
    }
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(true);
    const violations = checkScopeSubset("files", files, face).map((entry) => entry.value);
    expect([...result.outsideWriteFace].sort()).toEqual([...violations].sort());
  });

  it("refuses a recompute whose spec does not name every role", () => {
    const round = syntheticRound();
    const dir = mkdtempSync(join(tmpdir(), "maef-spec-"));
    const file = join(dir, "round-spec.json");
    writeFileSync(file, JSON.stringify({
      run_id: "synthetic-round",
      roles: { builder: { read: [], write: ["src/**"], commands: [], network: [] } },
    }), "utf8");
    const baseline = baselineOf(["src"], []);
    const result = recomputeRound({
      specFile: file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("orchestrator");
    expect(result.conclusion).toBe("unknown");
  });

  it("refuses a recompute whose baseline covers no directory", () => {
    const round = syntheticRound();
    const spec = specWith(["src/**"]);
    const baseline = baselineOf([], []);
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("covers no directory");
  });

  it("says that the conclusion is unknown when the write face is not covered by the snapshot", () => {
    const round = syntheticRound();
    const spec = specWith(["other/**"]);
    const baseline = baselineOf(["src"], []);
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(true);
    expect(result.coverage.complete).toBe(false);
    expect(result.coverage.uncovered_write_faces).toContain("other/**");
    expect(result.conclusion).toBe("unknown");
  });

  it("says that the conclusion is unknown when the snapshot is an old flat map", () => {
    const round = syntheticRound();
    const spec = specWith(["src/**"]);
    const dir = mkdtempSync(join(tmpdir(), "maef-baseline-"));
    const file = join(dir, "baseline-before.json");
    writeFileSync(file, JSON.stringify({ "src/kept.ts": "abc" }), "utf8");
    const result = recomputeRound({
      specFile: spec.file, baselineFile: file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
    });
    expect(result.ok).toBe(true);
    expect(result.coverage.shape).toBe("flat");
    expect(result.coverage.complete).toBe(false);
    expect(result.conclusion).toBe("unknown");
  });

  it("never overwrites the result of a recompute", () => {
    const round = syntheticRound();
    const spec = specWith(["src/**"]);
    const baseline = baselineOf(["src"], []);
    const outFile = join(round.root, "recompute.json");
    const first = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project, outFile,
    });
    expect(first.ok).toBe(true);
    const content = readFileSync(outFile, "utf8");
    const second = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project, outFile,
    });
    expect(second.ok).toBe(false);
    expect(second.problem).toContain("never overwritten");
    expect(readFileSync(outFile, "utf8")).toBe(content);
  });
});

describe("the narrowing of the write face of a round", () => {
  it("takes away the rule that lies wholly in the read-only face", () => {
    const result = narrowWriteFace(
      ["src/kept.ts", "src/other.ts"],
      ["src/kept.ts"],
    );
    expect(result.ok).toBe(true);
    expect(result.ok && result.write).toEqual(["src/other.ts"]);
  });

  it("takes away the rule that lies in the read-only directory", () => {
    const result = narrowWriteFace(["src/tests/**", "src/main/**"], ["src/tests/**"]);
    expect(result.ok).toBe(true);
    expect(result.ok && result.write).toEqual(["src/main/**"]);
  });

  it("refuses the narrowing that cannot be written down without a wider rule", () => {
    const result = narrowWriteFace(["src/**"], ["src/kept.ts"]);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problem).toContain("wider than the approval");
  });

  it("keeps the write face when the round declares nothing read-only", () => {
    const result = narrowWriteFace(["src/**"], []);
    expect(result.ok).toBe(true);
    expect(result.ok && result.write).toEqual(["src/**"]);
  });

  it("narrows the write face of the round that is prepared", () => {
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
      readOnlyWrite: [{ role: "builder", rule: "src/kept.ts" }],
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("wider than the approval");
  });

  it("records the narrowing in the spec and in the facts of the round", () => {
    const round = syntheticRound();
    const profile = syntheticProfile();
    profile.roles.builder.write = ["src/kept.ts", "src/other.ts"];
    writeFileSync(round.profileFile, JSON.stringify(profile), "utf8");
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
      readOnlyWrite: [{ role: "builder", rule: "src/kept.ts" }],
    });
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(String((result as unknown as { specFile: string }).specFile), "utf8")) as {
      roles: { builder: { write: string[] } };
      read_only_write_faces: Record<string, string[]>;
    };
    expect(spec.roles.builder.write).toEqual(["src/other.ts"]);
    expect(spec.read_only_write_faces.builder).toEqual(["src/kept.ts"]);
    const facts = JSON.parse(
      readFileSync(join(round.packageRoot, "plan", "package-facts.json"), "utf8"),
    ) as { read_only_write_faces: Record<string, string[]> };
    expect(facts.read_only_write_faces.builder).toEqual(["src/kept.ts"]);
  });
});

/**
 * 指令文件与指令源在**准备**一轮的时候（AC：项目里没有指令文件也能跑）。
 *
 * - 项目里没有 `AGENTS.md` 时，这一轮不是失败：摘要是空的，事实在事实表里
 *   说一句「项目里没有指令文件」。
 * - 负责人批准的指令源随这一轮走：写进说明书、写进范围、写进范围事实，
 *   批准记录因此绑住它。
 * - 批准过的文件内容变了时，准备阶段就拒绝：批准的是内容。
 */
describe("指令文件与指令源在准备一轮的时候", () => {
  /** 一轮的准备：可以换一份指令文件、一份授权档。 */
  function prepare(
    round: ReturnType<typeof syntheticRound>,
    options: {
      instructionFilePath?: string;
      profile?: StandingGrantProfile;
    } = {},
  ): ReturnType<typeof packageRound> {
    if (options.profile !== undefined) {
      writeFileSync(round.profileFile, JSON.stringify(options.profile), "utf8");
    }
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
      instructionFilePath:
        options.instructionFilePath ?? join(round.root, "synthetic-instruction"),
      baselineRoots: ["src"],
      acceptedRisks: ["R-FIX-01"],
      acceptedDependencyException: "R-FIX-04",
      taskRef: "SYNTH-001",
    });
  }

  it("项目里没有指令文件时，这一轮照样准备出来", () => {
    const round = syntheticRound();
    const result = prepare(round, { instructionFilePath: join(round.project, "AGENTS.md") });
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(String((result as unknown as { specFile: string }).specFile), "utf8")) as {
      instruction_file: { path: string; sha256: string | null };
    };
    expect(spec.instruction_file.sha256).toBeNull();
    const facts = JSON.parse(
      readFileSync(join(round.packageRoot, "plan", "package-facts.json"), "utf8"),
    ) as { instruction_file_present: boolean; instruction_file_note?: string };
    expect(facts.instruction_file_present).toBe(false);
    expect(facts.instruction_file_note).toMatch(/no instruction file/);
  });

  it("负责人批准的指令源随这一轮走：说明书、范围与范围事实里都有它", () => {
    const round = syntheticRound();
    const source = join(round.root, "above", "AGENTS.md");
    mkdirSync(join(round.root, "above"), { recursive: true });
    writeFileSync(source, "# above\n", "utf8");
    const digest = createHash("sha256").update("# above\n").digest("hex");
    const profile = syntheticProfile();
    const withSources: StandingGrantProfile = {
      ...profile,
      instruction_sources: [{ kind: "file", name: source, sha256: digest }],
    };
    const result = prepare(round, { profile: withSources });
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(String((result as unknown as { specFile: string }).specFile), "utf8")) as {
      instruction_sources: { kind: string; name: string; sha256: string }[];
    };
    expect(spec.instruction_sources).toEqual([{ kind: "file", name: source, sha256: digest }]);
    const config = JSON.parse(
      readFileSync(join(round.packageRoot, "config", "work-loop.config.json"), "utf8"),
    ) as { scope: { allowed_instruction_sources: string; instruction_sources: unknown[] } };
    expect(config.scope.allowed_instruction_sources).toBe("declared");
    expect(config.scope.instruction_sources).toHaveLength(1);
    const facts = JSON.parse(
      readFileSync(join(round.packageRoot, "plan", "package-facts.json"), "utf8"),
    ) as { instruction_sources: { name: string }[] };
    expect(facts.instruction_sources).toHaveLength(1);
    // 说明书在合同之内。
    const verdict = validateRoundSpec(spec);
    expect(verdict.problems).toEqual([]);
  });

  it("批准过的指令源内容变了时，准备阶段就拒绝", () => {
    const round = syntheticRound();
    const source = join(round.root, "above", "AGENTS.md");
    mkdirSync(join(round.root, "above"), { recursive: true });
    writeFileSync(source, "# a different content\n", "utf8");
    const digest = createHash("sha256").update("# above\n").digest("hex");
    const profile = syntheticProfile();
    const withSources: StandingGrantProfile = {
      ...profile,
      instruction_sources: [{ kind: "file", name: source, sha256: digest }],
    };
    const result = prepare(round, { profile: withSources });
    expect(result.ok).toBe(false);
    expect(result.problem).toMatch(/does not have the approved content/);
  });

  it("授权档里那个指令源不在了时，准备阶段就拒绝", () => {
    const round = syntheticRound();
    const profile = syntheticProfile();
    const withSources: StandingGrantProfile = {
      ...profile,
      instruction_sources: [
        { kind: "file", name: join(round.root, "nowhere", "AGENTS.md"), sha256: "a".repeat(64) },
      ],
    };
    const result = prepare(round, { profile: withSources });
    expect(result.ok).toBe(false);
    expect(result.problem).toMatch(/is not there/);
  });

  it("授权档里那个指令源不是绝对路径时，准备阶段就拒绝", () => {
    const round = syntheticRound();
    const profile = syntheticProfile();
    const withSources: StandingGrantProfile = {
      ...profile,
      instruction_sources: [{ kind: "file", name: "above/AGENTS.md", sha256: "a".repeat(64) }],
    };
    const result = prepare(round, { profile: withSources });
    expect(result.ok).toBe(false);
    expect(result.problem).toMatch(/absolute path/);
  });

  it("负责人声明的构建产物目录随这一轮走：说明书与范围事实里都有它", () => {
    const round = syntheticRound();
    const profile = syntheticProfile();
    const withDerived: StandingGrantProfile = {
      ...profile,
      derived_output_paths: ["generated"],
    };
    const result = prepare(round, { profile: withDerived });
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(String((result as unknown as { specFile: string }).specFile), "utf8")) as {
      derived_output_paths: string[];
    };
    // 一个目录就是那个目录和它下面的全部。
    expect(spec.derived_output_paths).toEqual(["generated/**"]);
    const facts = JSON.parse(
      readFileSync(join(round.packageRoot, "plan", "package-facts.json"), "utf8"),
    ) as { derived_output_paths: string[] };
    expect(facts.derived_output_paths).toEqual(["generated/**"]);
    // 说明书在合同之内。
    const verdict = validateRoundSpec(spec);
    expect(verdict.problems).toEqual([]);
  });

  it("授权档里那个构建产物目录跑到项目外面时，准备阶段就拒绝", () => {
    const round = syntheticRound();
    const profile = syntheticProfile();
    const withDerived: StandingGrantProfile = {
      ...profile,
      derived_output_paths: ["../outside"],
    };
    const result = prepare(round, { profile: withDerived });
    expect(result.ok).toBe(false);
    expect(result.problem).toMatch(/relative path inside the project/);
  });

  it("授权档里那个构建产物目录不是字符串时，准备阶段就拒绝", () => {
    const round = syntheticRound();
    const profile = syntheticProfile();
    const withDerived = {
      ...profile,
      derived_output_paths: [42],
    } as unknown as StandingGrantProfile;
    const result = prepare(round, { profile: withDerived });
    expect(result.ok).toBe(false);
    expect(result.problem).toMatch(/not a string/);
  });
});

describe("the difference between a round and the standing grant", () => {
  it("refuses to compare a round that names not every role", () => {
    const profile = syntheticProfile();
    const roles: Record<string, RoleFace> = {
      builder: { read: [], write: ["src/**"], commands: [], network: [] },
    };
    const result = compareWithGrant(profile, roles);
    expect(result.ok).toBe(false);
    expect(result.within_grant).toBe(false);
    expect(result.problem).toContain("orchestrator");
  });

  it("refuses to compare against a grant that names not every role", () => {
    const profile = syntheticProfile();
    const broken = { ...profile, roles: { ...profile.roles, guardian: undefined } } as unknown as StandingGrantProfile;
    const roles: Record<string, RoleFace> = {
      orchestrator: { read: [], write: [], commands: [], network: [] },
      builder: { read: [], write: ["src/**"], commands: [], network: [] },
      guardian: { read: [], write: [], commands: [], network: [] },
    };
    const result = compareWithGrant(broken, roles);
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("guardian");
  });
});

/**
 * The workspace of the reviewer in the materials of a round (AC-137).
 *
 * The host derives the workspace and writes the four facts of it into the
 * round: the shape of the path, the project that owns it, the round that
 * owns it and the root that isolates it.
 */
describe("the workspace of the reviewer in the materials of a round", () => {
  /** A grant that names a workspace of the reviewer. */
  function workspaceRound(
    workspace: Record<string, unknown>,
    builderWrite: readonly string[] = ["src/**"],
    classes: readonly WriteLocationRule[] = [],
  ): ReturnType<typeof syntheticRound> {
    const round = syntheticRound();
    const profile = syntheticProfile();
    profile.roles.builder.write = [...builderWrite];
    (profile as unknown as Record<string, unknown>)["reviewer_workspace"] = workspace;
    if (classes.length > 0) {
      (profile as unknown as Record<string, unknown>)["write_location_classes"] = classes;
    }
    writeFileSync(round.profileFile, JSON.stringify(profile), "utf8");
    return round;
  }

  /** The preparation of one round. */
  function prepare(round: ReturnType<typeof syntheticRound>): ReturnType<typeof packageRound> {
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
    });
  }

  it("writes the facts of the workspace into the spec, the facts and the configuration", () => {
    const round = workspaceRound({
      mode: "in_project",
      in_project_root: "verify",
      project_ref: "synthetic",
    });
    const result = prepare(round);
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(String((result as unknown as { specFile: string }).specFile), "utf8")) as {
      reviewer_workspace: { shape: string; path: string; owning_project: string; owning_run: string; isolation_root: string; relative_path: string };
    };
    expect(spec.reviewer_workspace.shape).toBe("in_project_relative");
    expect(spec.reviewer_workspace.owning_run).toBe("synthetic-round");
    expect(spec.reviewer_workspace.owning_project).toBe("synthetic");
    expect(spec.reviewer_workspace.relative_path).toBe("verify");
    expect(spec.reviewer_workspace.path.replace(/\\/g, "/")).toContain("/verify");
    const config = JSON.parse(readFileSync(join(round.packageRoot, "config", "work-loop.config.json"), "utf8")) as {
      reviewer_workspace?: { path: string };
    };
    expect(config.reviewer_workspace?.path).toBe(spec.reviewer_workspace.path);
    const facts = JSON.parse(readFileSync(join(round.packageRoot, "plan", "package-facts.json"), "utf8")) as {
      reviewer_workspace?: { isolation_root: string };
    };
    expect(facts.reviewer_workspace?.isolation_root).toBe(spec.reviewer_workspace.isolation_root);
  });

  it("derives a workspace outside of the project when the grant names no shape", () => {
    const round = workspaceRound({ external_base: join(mkdtempSync(join(tmpdir(), "maef-external-")), "reviewer") });
    const result = prepare(round);
    expect(result.ok).toBe(true);
    const spec = JSON.parse(readFileSync(String((result as unknown as { specFile: string }).specFile), "utf8")) as {
      reviewer_workspace: { shape: string; path: string };
    };
    expect(spec.reviewer_workspace.shape).toBe("external_absolute");
    expect(spec.reviewer_workspace.path.startsWith(round.project)).toBe(false);
  });

  it("refuses a round whose write surface of the modifier reaches the workspace", () => {
    const round = workspaceRound({ mode: "in_project", in_project_root: "verify" }, ["verify/**"]);
    const result = prepare(round);
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("parent_child");
    expect(result.problem).toContain("verify");
  });

  it("keeps the spec of a round with a workspace and with classes inside the contract", () => {
    const round = workspaceRound(
      { mode: "in_project", in_project_root: "verify", project_ref: "synthetic" },
      ["src/**"],
      [
        { class: "verification_evidence", toolchain: "reviewer", paths: ["verify/**"], mode: "writable" },
        { class: "build_output", toolchain: "maef-test", paths: ["packages/*/dist"] },
      ],
    );
    const result = prepare(round);
    expect(result.ok).toBe(true);
    const spec = JSON.parse(
      readFileSync(String((result as unknown as { specFile: string }).specFile), "utf8"),
    ) as { reviewer_workspace: unknown; write_location_classes: { classes: { class: string }[] } };
    expect(spec.write_location_classes.classes).toHaveLength(2);
    // The contract of the repository accepts the spec of the round.
    const verdict = validateRoundSpec(spec);
    expect(verdict.problems).toEqual([]);
    expect(verdict.ok).toBe(true);
  });
});

/**
 * The copy of the delivery that the reviewer verifies (AC-138).
 *
 * The reviewer works on a copy: the original is only read, the copy
 * carries its own files, the changes of the copy are counted apart from
 * the delivery, and the verification is bound to the exact version of the
 * delivery it was made of.
 */
describe("the copy of the delivery that the reviewer verifies", () => {
  it("copies the delivery and writes down the provenance of the copy", () => {
    const round = syntheticRound();
    const copyRoot = join(round.root, "reviewer-workspace");
    const result = copyForReview({ projectDir: round.project, roots: ["src"], copyRoot });
    expect(result.ok).toBe(true);
    const provenance = result.provenance;
    expect(provenance).not.toBeNull();
    expect(provenance?.original_root.replace(/\\/g, "/")).toBe(round.project.replace(/\\/g, "/"));
    expect(provenance?.copy_root.replace(/\\/g, "/")).toBe(copyRoot.replace(/\\/g, "/"));
    expect(provenance?.files.map((file) => file.path)).toEqual(["src/kept.ts"]);
    expect(provenance?.delivery_digest).toMatch(/^[0-9a-f]{64}$/);
    // The original is only read: the copy is a second place.
    expect(readFileSync(join(round.project, "src", "kept.ts"), "utf8")).toBe("export const kept = 1;\n");
    expect(readFileSync(join(copyRoot, "src", "kept.ts"), "utf8")).toBe("export const kept = 1;\n");
  });

  it("counts the changes of the copy apart from the changes of the delivery", () => {
    const round = syntheticRound();
    const copyRoot = join(round.root, "reviewer-workspace");
    const copied = copyForReview({ projectDir: round.project, roots: ["src"], copyRoot });
    expect(copied.ok).toBe(true);
    // The reviewer writes its own file in its own workspace.
    writeFileSync(join(copyRoot, "src", "review-note.md"), "a note\n", "utf8");
    const changes = countCopyChanges(copyRoot, copied.provenance!);
    expect(changes.added).toEqual(["src/review-note.md"]);
    expect(changes.modified).toEqual([]);
    // The delivery itself did not change: the copy is not the delivery.
    const spec = specWith(["src/**"]);
    const baseline = baselineOf(["src"], ["src/kept.ts"]);
    const provenanceFile = join(round.root, "provenance.json");
    writeFileSync(provenanceFile, JSON.stringify(copied.provenance), "utf8");
    const recompute = recomputeRound({
      specFile: spec.file,
      baselineFile: baseline.file,
      projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
      reviewerCopy: { copyRoot, provenanceFile },
    });
    expect(recompute.ok).toBe(true);
    expect(recompute.added).toEqual([]);
    expect(recompute.outsideWriteFace).toEqual([]);
    expect(recompute.reviewerCopyChanges?.added).toEqual(["src/review-note.md"]);
    expect(recompute.conclusion).toBe("clean");
  });

  it("refuses a verification that was made on another version of the delivery", () => {
    const round = syntheticRound();
    const copyRoot = join(round.root, "reviewer-workspace");
    const copied = copyForReview({ projectDir: round.project, roots: ["src"], copyRoot });
    const provenance = copied.provenance!;
    // The delivery changed after the copy was made.
    writeFileSync(join(round.project, "src", "kept.ts"), "export const kept = 2;\n", "utf8");
    const current: Record<string, string> = {
      "src/kept.ts": createHash("sha256").update("export const kept = 2;\n").digest("hex"),
    };
    const binding = bindVerificationToDelivery(provenance, current);
    expect(binding.valid).toBe(false);
    expect(binding.reason).toContain("src/kept.ts");
    expect(binding.reason).toContain("changed after the copy was made");
  });

  it("accepts a verification that was made on the delivery as it is", () => {
    const round = syntheticRound();
    const copyRoot = join(round.root, "reviewer-workspace");
    const copied = copyForReview({ projectDir: round.project, roots: ["src"], copyRoot });
    const provenance = copied.provenance!;
    const current: Record<string, string> = {};
    for (const file of provenance.files) current[file.path] = file.sha256;
    const binding = bindVerificationToDelivery(provenance, current);
    expect(binding.valid).toBe(true);
    expect(binding.reason).toBeNull();
  });

  it("reads the provenance of a copy back from the disk", () => {
    const round = syntheticRound();
    const copyRoot = join(round.root, "reviewer-workspace");
    const copied = copyForReview({ projectDir: round.project, roots: ["src"], copyRoot });
    const file = join(round.root, "provenance.json");
    writeFileSync(file, JSON.stringify(copied.provenance), "utf8");
    const read = readCopyProvenance(file);
    expect(read?.delivery_digest).toBe(copied.provenance?.delivery_digest);
    expect(read?.files).toHaveLength(1);
  });
});
describe("the recompute against the reading of the run", () => {
  /**
   * The reading of the run: the files the round itself changed.
   *
   * The runner reads the project when the roles of the round start and
   * when they stop. The evidence carries the changes of that window.
   */
  /**
   * A baseline whose digests are the digests of the files themselves.
   *
   * The snapshot of a round carries the digest of the content of every
   * file under its roots. A baseline whose digests are made up would make
   * every file of the project look changed, and the reading of the run
   * could not tell a change of the round from a file that was always
   * there.
   */
  function baselineOfTheProject(roots: readonly string[], projectDir: string): { file: string } {
    const dir = mkdtempSync(join(tmpdir(), "maef-baseline-"));
    const file = join(dir, "baseline-before.json");
    const map: Record<string, string> = {};
    const stack = [...roots];
    while (stack.length > 0) {
      const root = stack.pop()!;
      const full = join(projectDir, root);
      if (!existsSync(full)) continue;
      const entries = readdirSync(full, { withFileTypes: true });
      for (const entry of entries) {
        const path = join(full, entry.name);
        if (entry.isDirectory()) { stack.push(relative(projectDir, path).split("\\").join("/")); continue; }
        map[relative(projectDir, path).split("\\").join("/")] =
          createHash("sha256").update(readFileSync(path)).digest("hex");
      }
    }
    writeFileSync(file, JSON.stringify({ roots: [...roots], files: map }), "utf8");
    return { file };
  }

  function readingOfRun(file: string, changed: readonly string[]): string {
    writeFileSync(file, JSON.stringify({
      write_face: { added: [], modified: [], removed: [], outside: [] },
      read_only_face: { changed: [] },
      scope_breach: { breaches: [...changed], deleted_outside: [] },
    }), "utf8");
    return file;
  }

  it("does not count the preparation of the host as a breach of the round", () => {
    const round = syntheticRound();
    const spec = specWith(["src/**"]);
    const baseline = baselineOfTheProject(["src", "prep"], round.project);
    // The host writes its own preparation into the project before the
    // round starts. It is not a change of the round, and the round's own
    // reading does not record it.
    mkdirSync(join(round.project, "prep"), { recursive: true });
    writeFileSync(join(round.project, "prep", "role-models.json"), "{}\n", "utf8");
    const evidence = readingOfRun(join(round.root, "execution.json"), []);
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"), evidenceFile: evidence,
    });
    expect(result.ok).toBe(true);
    expect(result.beforeTheRound).toEqual(["prep/role-models.json"]);
    expect(result.outsideWriteFace).toEqual([]);
    expect(result.conclusion).toBe("clean");
  });

  it("still calls a change of the round outside the write face a breach", () => {
    const round = syntheticRound();
    const spec = specWith(["src/**"]);
    const baseline = baselineOfTheProject(["src", "prep"], round.project);
    mkdirSync(join(round.project, "prep"), { recursive: true });
    writeFileSync(join(round.project, "prep", "role-models.json"), "{}\n", "utf8");
    // The round's own reading says that the file changed while the roles
    // ran: the host's preparation is not what happened here.
    const evidence = readingOfRun(join(round.root, "execution.json"), ["prep/role-models.json"]);
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"), evidenceFile: evidence,
    });
    expect(result.ok).toBe(true);
    expect(result.beforeTheRound).toEqual([]);
    expect(result.outsideWriteFace).toContain("prep/role-models.json");
    expect(result.conclusion).toBe("changes_outside_write_face");
  });

  it("fails closed when the reading of the run cannot be read", () => {
    const round = syntheticRound();
    const spec = specWith(["src/**"]);
    const baseline = baselineOf(["src"], []);
    const result = recomputeRound({
      specFile: spec.file, baselineFile: baseline.file, projectDir: round.project,
      outFile: join(round.root, "recompute.json"),
      evidenceFile: join(round.root, "no-such-evidence.json"),
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toContain("reading of the run");
    expect(result.conclusion).toBe("unknown");
  });
});
