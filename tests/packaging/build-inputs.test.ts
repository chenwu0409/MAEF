/**
 * The list of the inputs of the build must say the truth about the sources.
 *
 * The manifest of the build answers one question: **which files, with which
 * content, was this package built from**. If that list is short of the
 * sources of the program, the question is not answered: the package can be
 * traced to a contract and to a template, but not to the code that runs.
 *
 * These checks do not need the package to have been built: they read the
 * list of the builder itself and the files on the disk. So they are never
 * skipped, and a skipped check is not a passed check.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO = fileURLToPath(new URL("../..", import.meta.url));

interface BuildInput {
  path: string;
  kind: string;
  excluded: boolean;
  bytes: number;
  sha256: string;
}

const packer = (await import("../../scripts/pack/pack-release.mjs")) as unknown as {
  buildInputFiles: () => BuildInput[];
  WORKSPACE_PACKAGES: Array<{ dir: string; name: string }>;
};

const INPUTS = packer.buildInputFiles();
const BY_PATH = new Map(INPUTS.map((file) => [file.path, file]));

/** Every file of a tree, relative to the repository. */
function filesOf(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...filesOf(full));
    else if (entry.isFile()) result.push(relative(REPO, full).split(sep).join("/"));
  }
  return result.sort();
}

function sha256Of(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

describe("the list of the inputs of the build", () => {
  it("names every source file of the program, with its digest", () => {
    const missing: string[] = [];
    const wrong: string[] = [];
    for (const pkg of packer.WORKSPACE_PACKAGES) {
      for (const rel of filesOf(join(REPO, "packages", pkg.dir, "src"))) {
        const entry = BY_PATH.get(rel);
        if (!entry) {
          missing.push(rel);
          continue;
        }
        if (entry.sha256 !== sha256Of(join(REPO, ...rel.split("/"))) || entry.bytes !== statSync(join(REPO, ...rel.split("/"))).size) {
          wrong.push(rel);
        }
      }
    }
    expect(missing, "the sources of the program must all be named as inputs of the build").toEqual([]);
    expect(wrong, "the digest of an input must be the digest of the file on the disk").toEqual([]);
  });

  it("does not name the compiled output, the tests and the dependencies", () => {
    const forbidden = INPUTS.filter((file) =>
      /(^|\/)dist\//.test(file.path) || /(^|\/)node_modules\//.test(file.path) || /(^|\/)tests\//.test(file.path),
    );
    expect(forbidden.map((file) => file.path)).toEqual([]);
  });

  it("names the contracts, the role asset, the templates and the entry points", () => {
    const expected = [
      "schemas/round-spec.schema.json",
      "policies/coding-team.json",
      "policies/coding-team.approval.json",
      "templates/rounds/morgan-led-instructions.md",
      "scripts/pack/entry/maef-runtime.mjs",
      "scripts/pack/entry/maef.cmd",
      "tools/maef-web/live-panel.mjs",
    ];
    for (const path of expected) expect(BY_PATH.has(path), `${path} must be an input of the build`).toBe(true);
  });

  it("says which of its inputs do not go into the package", () => {
    const excluded = INPUTS.filter((file) => file.excluded);
    expect(excluded.length).toBeGreaterThan(0);
    for (const file of excluded) {
      expect(file.path, "the files that the package leaves out are named in excluded_resources").toMatch(
        /^(policies\/build-assistant\.md|templates\/rounds\/standing-grants(-maef)?\.json|templates\/rounds\/helpers\/)/,
      );
    }
    // The sources of the program are in the package, in their compiled form.
    for (const file of INPUTS.filter((entry) => entry.kind === "source")) {
      expect(file.excluded, `${file.path} is compiled into the package`).toBe(false);
    }
  });

  it("gives every input a digest that matches the file on the disk", () => {
    const wrong: string[] = [];
    for (const file of INPUTS) {
      const full = join(REPO, ...file.path.split("/"));
      if (!existsSync(full)) {
        wrong.push(`${file.path} (the file is not there)`);
        continue;
      }
      if (sha256Of(full) !== file.sha256) wrong.push(file.path);
    }
    expect(wrong).toEqual([]);
  });
});
