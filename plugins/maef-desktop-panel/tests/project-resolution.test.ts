import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveProject } from "../src/core-access";
import type { StatusProject } from "../../../packages/maef-gui/src/view-model";

/**
 * The mapping of a directory to the registered project.
 *
 * The test uses synthetic paths and an identity real path, so the rule is
 * checked without reading a real directory tree.
 */

const identity = async (path: string): Promise<string | null> => path;

function project(projectId: string, root: string): StatusProject {
  return { projectId, root, name: projectId } as StatusProject;
}

describe("the project of a directory", () => {
  it("answers with the project whose root is the directory", async () => {
    const result = await resolveProject(
      [project("parent", "F:/synthetic"), project("child", "F:/synthetic/child")],
      "F:/synthetic/child",
      identity,
    );

    expect(result).toEqual({ kind: "resolved", project: expect.objectContaining({ projectId: "child" }) });
  });

  it("answers with the child project when the parent was registered first", async () => {
    const result = await resolveProject(
      [project("parent", "F:/synthetic"), project("child", "F:/synthetic/child")],
      "F:/synthetic/child",
      identity,
    );

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") expect(result.project.projectId).toBe("child");
  });

  it("answers with the child project when the child was registered first", async () => {
    const result = await resolveProject(
      [project("child", "F:/synthetic/child"), project("parent", "F:/synthetic")],
      "F:/synthetic/child",
      identity,
    );

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") expect(result.project.projectId).toBe("child");
  });

  it("answers with the child project for a directory inside the child", async () => {
    const result = await resolveProject(
      [project("parent", "F:/synthetic"), project("child", "F:/synthetic/child")],
      "F:/synthetic/child/src",
      identity,
    );

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") expect(result.project.projectId).toBe("child");
  });

  it("answers with the parent project for a directory only the parent holds", async () => {
    const result = await resolveProject(
      [project("parent", "F:/synthetic"), project("child", "F:/synthetic/child")],
      "F:/synthetic/other",
      identity,
    );

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") expect(result.project.projectId).toBe("parent");
  });

  it("refuses an ambiguous directory instead of guessing", async () => {
    const result = await resolveProject(
      [project("one", "F:/synthetic"), project("two", "F:/synthetic")],
      "F:/synthetic",
      identity,
    );

    expect(result).toEqual({ kind: "ambiguous" });
  });

  it("resolves nothing for a directory that belongs to no project", async () => {
    const result = await resolveProject(
      [project("parent", "F:/synthetic")],
      "F:/elsewhere",
      identity,
    );

    expect(result).toEqual({ kind: "none" });
  });

  it("resolves nothing when the directory does not exist", async () => {
    const result = await resolveProject(
      [project("parent", "F:/synthetic")],
      "F:/synthetic",
      async () => null,
    );

    expect(result).toEqual({ kind: "none" });
  });
});

describe("the project of a directory with a link in it", () => {
  let workspace: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), "maef-resolve-"));
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  /** The real path of a path, like the main process does it. */
  const realpathOf = async (path: string): Promise<string | null> => {
    try {
      return realpathSync(path);
    } catch {
      return null;
    }
  };

  it("resolves a link that points into the project to the project", async () => {
    const root = join(workspace, "project");
    mkdirSync(root, { recursive: true });
    const target = join(root, "src");
    mkdirSync(target, { recursive: true });
    const link = join(workspace, "link");
    symlinkSync(target, link, "junction");

    const result = await resolveProject([project("p", root)], link, realpathOf);

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") expect(result.project.projectId).toBe("p");
  });

  it("resolves a link that points out of the project to nothing", async () => {
    const root = join(workspace, "project");
    mkdirSync(root, { recursive: true });
    const outside = join(workspace, "outside");
    mkdirSync(outside, { recursive: true });
    const link = join(root, "escape");
    symlinkSync(outside, link, "junction");

    const result = await resolveProject([project("p", root)], link, realpathOf);

    expect(result).toEqual({ kind: "none" });
  });

  it("resolves a project whose root is a link to the real project", async () => {
    const root = join(workspace, "project");
    mkdirSync(root, { recursive: true });
    const alias = join(workspace, "alias");
    symlinkSync(root, alias, "junction");

    // The directory is the real root, so the project matches exactly.
    const result = await resolveProject([project("p", alias)], root, realpathOf);

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") expect(result.project.projectId).toBe("p");
  });
});
