import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkGuardianWorkspace,
  classifyWriteLocation,
  deriveReviewerWorkspace,
  detectPathConflicts,
  writeLocationGapMessage,
  writeLocationRegistryOf,
  type GuardianVerificationCommand,
  type ReviewerWorkspace,
  type RoleGrant,
  type WriteLocationRegistry,
} from "@maef/adapter-opencode";

/**
 * The write surface of the reviewer and the commands it may run.
 *
 * The decision of the owner on 2026-11-25 (D1) gave the reviewer a
 * limited shell: it keeps the right to design its own route of
 * verification, and it may only walk the approved list. The tests below
 * hold the three facts apart that the program can check, and they name
 * the one that it cannot: the write footprint of a script is the
 * declaration of the owner, not a measurement of the program.
 */

const ROOT = "Java/meetus-api/src/test/java/com/meetus/guardian";
const VERIFY = "cmd /c F:/projects/MAEF/templates/rounds/helpers/verify-target.cmd";

/** One project of its own, so that the check of the paths has a root. */
function projectOf(): string {
  return mkdtempSync(join(tmpdir(), "maef-guardian-workspace-"));
}

/** The grant of the reviewer: its own write root and one command. */
function guardianOf(overrides: Partial<RoleGrant> = {}): RoleGrant {
  return {
    read: [],
    write: [`${ROOT}/**`],
    commands: [VERIFY],
    network: [],
    ...overrides,
  };
}

/** The grant of the builder: the source of the product, nowhere near. */
function builderOf(overrides: Partial<RoleGrant> = {}): RoleGrant {
  return {
    read: [],
    write: ["Java/meetus-api/src/main/java/**"],
    commands: [],
    network: [],
    ...overrides,
  };
}

/** The approved list of the verification commands. */
function approvedOf(
  entries: Partial<GuardianVerificationCommand>[] = [{}],
): readonly GuardianVerificationCommand[] {
  return entries.map((entry) => ({
    command: entry.command ?? VERIFY,
    output_paths: entry.output_paths ?? ["Java/meetus-api/target"],
  }));
}

describe("the write surface of the reviewer and its limited shell", () => {
  it("accepts a reviewer whose command is on the approved list", () => {
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      approvedOf(),
    );
    expect(problems).toEqual([]);
  });

  it("refuses a reviewer whose command is not on the approved list", () => {
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      [],
    );
    expect(problems.join("; ")).toMatch(/not on the approved verification list/);
  });

  it("names the way out when it refuses a command that is not on the list", () => {
    // The refusal is not a dead end: the reviewer asks for the command in
    // the channel of the requests, and the host records the request for
    // the owner without running it.
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      [],
    );
    expect(problems.join("; ")).toContain("command_requests");
    expect(problems.join("; ")).toMatch(/records the request for the owner without running it/);
  });

  it("refuses a reviewer that reaches a host", () => {
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf({ network: ["example.com"] }), builder: builderOf() },
      approvedOf(),
    );
    expect(problems.join("; ")).toMatch(/guardian network is not granted/);
  });

  it("refuses a reviewer that writes outside its verification root", () => {
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf({ write: ["Java/meetus-api/src/main/java/**"] }), builder: builderOf() },
      approvedOf(),
    );
    expect(problems.join("; ")).toMatch(/writes outside its verification root/);
  });

  it("refuses a write surface of the builder that overlaps the root of the reviewer", () => {
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      {
        guardian: guardianOf(),
        builder: builderOf({ write: [`${ROOT}/**`] }),
      },
      approvedOf(),
    );
    expect(problems.join("; ")).toMatch(/builder and guardian write surfaces overlap/);
  });

  it("refuses a verification command that writes the evidence of its own verification", () => {
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      approvedOf([{ output_paths: [`${ROOT}/logs/run.txt`] }]),
    );
    expect(problems.join("; ")).toMatch(/writes into the verification root of the guardian/);
  });

  it("accepts a verification command that writes the shared build output", () => {
    // The shared build directory is the write footprint of the verification
    // commands. It is declared, so it is auditable; the program does not
    // claim to have verified it.
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      approvedOf([{ output_paths: ["Java/meetus-api/target"] }]),
    );
    expect(problems).toEqual([]);
  });

  it("accepts an output path outside the project and refuses one inside it in the wrong shape", () => {
    const outside = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      approvedOf([{ output_paths: ["C:/Users/Public/maef-trial/logs/verify-target.log"] }]),
    );
    expect(outside).toEqual([]);
    const project = projectOf();
    const inside = checkGuardianWorkspace(
      project,
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      approvedOf([{ output_paths: [`${project}/target`] }]),
    );
    expect(inside.join("; ")).toMatch(/inside the project as an absolute path/);
  });

  it("refuses a reviewer without a write surface of its own", () => {
    const problems = checkGuardianWorkspace(
      projectOf(),
      ROOT,
      { guardian: guardianOf({ write: [] }), builder: builderOf() },
      approvedOf(),
    );
    expect(problems.join("; ")).toMatch(/no dedicated verification write surface/);
  });
});

/**
 * The workspace of the reviewer (AC-137).
 *
 * The workspace need not be inside the project: the default of the
 * framework is a workspace **outside** of it, and the host isolates it by
 * project and by round. The four facts of the workspace (the shape of the
 * path, the project that owns it, the round that owns it and the root
 * that isolates it) are facts of the round.
 */
describe("the workspace of the reviewer", () => {
  it("derives a workspace outside of the project by default", () => {
    const project = projectOf();
    const workspace = deriveReviewerWorkspace({
      projectDir: project,
      runId: "run-70",
      projectRef: "maef",
      externalBase: join(project, "..", "external"),
    });
    expect(workspace.shape).toBe("external_absolute");
    expect(workspace.relative_path).toBeNull();
    expect(workspace.owning_project).toBe("maef");
    expect(workspace.owning_run).toBe("run-70");
    // The workspace is outside of the project, and the isolation root
    // holds every round of the project and nothing else.
    expect(workspace.path.startsWith(workspace.isolation_root)).toBe(true);
    expect(workspace.path.startsWith(project)).toBe(false);
    expect(workspace.isolation_root.endsWith("/maef")).toBe(true);
  });

  it("isolates the workspace by project and by round", () => {
    const project = projectOf();
    const base = join(project, "..", "external");
    const first = deriveReviewerWorkspace({ projectDir: project, runId: "run-70", projectRef: "maef", externalBase: base });
    const second = deriveReviewerWorkspace({ projectDir: project, runId: "run-71", projectRef: "maef", externalBase: base });
    const other = deriveReviewerWorkspace({ projectDir: project, runId: "run-70", projectRef: "other", externalBase: base });
    expect(first.path).not.toBe(second.path);
    expect(first.isolation_root).toBe(second.isolation_root);
    expect(other.isolation_root).not.toBe(first.isolation_root);
    expect(other.path).not.toBe(first.path);
  });

  it("derives a workspace inside the project when the round says so", () => {
    const project = projectOf();
    const workspace = deriveReviewerWorkspace({
      projectDir: project,
      runId: "run-70",
      projectRef: "maef",
      mode: "in_project",
      inProjectRoot: "build/verification/maef-reviewer",
    });
    expect(workspace.shape).toBe("in_project_relative");
    expect(workspace.relative_path).toBe("build/verification/maef-reviewer");
    expect(workspace.path.replace(/\\/g, "/")).toBe(
      `${project.replace(/\\/g, "/")}/build/verification/maef-reviewer`,
    );
  });

  it("takes the base of the external workspace from the data root of the machine", () => {
    const project = projectOf();
    const workspace = deriveReviewerWorkspace({
      projectDir: project,
      runId: "run-70",
      projectRef: "maef",
      environment: { MAEF_HOME: join(project, "..", "data") },
    });
    expect(workspace.external_base).not.toBeNull();
    expect(workspace.path.startsWith(workspace.isolation_root)).toBe(true);
  });
});

/**
 * The five classes of the write locations (AC-139).
 *
 * Every class is a configured boundary for one toolchain. A write
 * location that no class covers is a gap: the message names the class,
 * the toolchain and the declaration that is missing.
 */
describe("the five classes of the write locations", () => {
  const REGISTRY: WriteLocationRegistry = {
    classes: [
      { class: "install_dependencies", toolchain: "pnpm", paths: ["node_modules"] },
      { class: "shared_read_only_cache", toolchain: "vitest", paths: ["node_modules/.vitest"], mode: "read_only" },
      { class: "build_output", toolchain: "maef-test", paths: ["packages/maef-core/dist"] },
      { class: "verification_evidence", toolchain: "reviewer", paths: ["build/verification/maef-reviewer"] },
      { class: "role_specific_writable_cache", toolchain: "maef-builder", paths: ["build/scratch/maef-builder"] },
    ],
  };

  it("finds the class of a registered write location", () => {
    const match = classifyWriteLocation(REGISTRY, "maef-test", "packages/maef-core/dist");
    expect(match.class).toBe("build_output");
    expect(match.writable).toBe(true);
  });

  it("gives no class to a write location that no boundary covers", () => {
    expect(classifyWriteLocation(REGISTRY, "maef-test", "packages/maef-cli/dist").class).toBeNull();
    // The toolchain decides: a path of one toolchain is not a path of
    // another one.
    expect(classifyWriteLocation(REGISTRY, "pnpm", "packages/maef-core/dist").class).toBeNull();
  });

  it("names the class, the toolchain and the missing declaration", () => {
    const message = writeLocationGapMessage("maef-test", "packages/maef-cli/dist", "cmd /c maef-test.cmd *");
    expect(message).toContain("packages/maef-cli/dist");
    expect(message).toContain("maef-test");
    expect(message).toContain("output_paths");
    expect(message).toContain("install_dependencies");
    expect(message).toContain("verification_evidence");
    expect(message).toMatch(/not opened up/);
  });

  it("reports the gap of a command whose output path is not registered", () => {
    const project = projectOf();
    const problems = checkGuardianWorkspace(
      project,
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      approvedOf([{ output_paths: ["Java/meetus-api/target"] }]),
      { writeLocations: REGISTRY },
    );
    expect(problems.join("; ")).toMatch(/not registered in any of the five write-location classes/);
    expect(problems.join("; ")).toContain("verify-target");
  });

  it("accepts a command whose output path is registered", () => {
    const project = projectOf();
    const problems = checkGuardianWorkspace(
      project,
      ROOT,
      { guardian: guardianOf(), builder: builderOf() },
      approvedOf([{ output_paths: ["Java/meetus-api/target"] }]),
      {
        writeLocations: {
          classes: [
            ...REGISTRY.classes,
            { class: "build_output", toolchain: "verify-target", paths: ["Java/meetus-api/target"] },
            { class: "verification_evidence", toolchain: "reviewer", paths: [ROOT] },
          ],
        },
      },
    );
    expect(problems).toEqual([]);
  });

  it("reads a registry of a configuration strictly", () => {
    expect(writeLocationRegistryOf({ classes: [{ class: "not_a_class", toolchain: "x", paths: ["a"] }] })).toBeNull();
    expect(writeLocationRegistryOf({ classes: [{ class: "build_output", toolchain: "x" }] })).toBeNull();
    expect(writeLocationRegistryOf({ classes: [] })).not.toBeNull();
  });
});

/**
 * The path protection between the write surface of the modifier and the
 * workspace of the reviewer (AC-140).
 *
 * Every class of the conflict has its own counterexample below: the
 * conflict is named, both paths are named, and the conflict is found
 * before a session exists.
 */
describe("the path protection between the two write surfaces", () => {
  /** A project with the workspace of the reviewer inside it. */
  function projectWithWorkspace(): { project: string; workspace: string } {
    const project = projectOf();
    const workspace = join(project, "build", "verification", "maef-reviewer");
    mkdirSync(workspace, { recursive: true });
    return { project, workspace };
  }

  it("finds the conflict of a parent that covers the workspace", () => {
    const { project, workspace } = projectWithWorkspace();
    const conflicts = detectPathConflicts(project, ["build/verification/**"], workspace);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.class).toBe("parent_child");
    expect(conflicts[0]?.modifier_path).toContain("build/verification");
    expect(conflicts[0]?.protected_path).toContain("maef-reviewer");
  });

  it("finds the conflict of a path that differs only in its case", () => {
    const { project, workspace } = projectWithWorkspace();
    const conflicts = detectPathConflicts(
      project,
      ["BUILD/VERIFICATION/MAEF-REVIEWER/**"],
      workspace,
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.class).toBe("case_difference");
  });

  it("finds the conflict of a workspace that is reached through a link", () => {
    // The workspace is reached through a link: the strings are apart, and
    // the places are the same place.
    const root = mkdtempSync(join(tmpdir(), "maef-reviewer-link-"));
    const real = join(root, "real");
    mkdirSync(join(real, "reviewer"), { recursive: true });
    const link = join(root, "link");
    symlinkSync(real, link, process.platform === "win32" ? "junction" : "dir");
    const conflicts = detectPathConflicts(real, ["reviewer/notes.md"], join(link, "reviewer"));
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.class).toBe("realpath_link");
  });

  it("finds the conflict of a write surface that reaches the workspace through a link", () => {
    const { project, workspace } = projectWithWorkspace();
    const link = join(project, "link");
    symlinkSync(workspace, link, process.platform === "win32" ? "junction" : "dir");
    const conflicts = detectPathConflicts(project, ["link/notes.md"], workspace);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.class).toBe("link_bypass");
  });

  it("finds no conflict between two write surfaces that are apart", () => {
    const { project, workspace } = projectWithWorkspace();
    expect(detectPathConflicts(project, ["packages/maef-cli/src/**"], workspace)).toEqual([]);
  });

  it("reports the conflict of the configuration before a session exists", () => {
    const { project, workspace } = projectWithWorkspace();
    const problems = checkGuardianWorkspace(
      project,
      "build/verification/maef-reviewer",
      { guardian: guardianOf({ write: ["build/verification/maef-reviewer/**"] }), builder: builderOf({ write: ["build/verification/**"] }) },
      approvedOf(),
      {
        workspace: {
          path: workspace.replace(/\\/g, "/"),
          shape: "in_project_relative",
          owning_project: "synthetic",
          owning_run: "synthetic-round",
          isolation_root: project.replace(/\\/g, "/"),
          relative_path: "build/verification/maef-reviewer",
          external_base: null,
        } satisfies ReviewerWorkspace,
      },
    );
    expect(problems.join("; ")).toMatch(/parent_child/);
    expect(problems.join("; ")).toContain("maef-reviewer");
  });
});
