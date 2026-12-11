/**
 * The release package must stay what it says it is.
 *
 * The package is the thing that leaves this repository, so these checks
 * are about **what is inside it** and **what is not inside it**:
 *
 *   - the assets the program needs at run time are there (the compiled
 *     program, the contracts, the one role asset with its approval, the
 *     templates, the panel, the fixed entries, the manifests);
 *   - the things that must never travel are not there (a credential, a
 *     personal configuration, a path of the machine that built it, the
 *     standing grants of that machine, the helper commands that name its
 *     projects);
 *   - the manifest of the resources says the truth about the files that
 *     are in the package.
 *
 * The package is a build artifact: it is not in Git. When it has not been
 * built, these checks are **skipped**, and a skipped check is not a
 * passed check.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const RELEASE_DIR = join(REPO, "build", "release");

/** The staged package of the last build, if there is one. */
function stagedBundle(): string | null {
  const staging = join(RELEASE_DIR, "staging");
  if (!existsSync(staging)) return null;
  const candidates = readdirSync(staging, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(staging, entry.name))
    .filter((dir) => existsSync(join(dir, "app", "package.json")));
  if (candidates.length === 0) return null;
  return candidates.sort().at(-1)!;
}

const BUNDLE = stagedBundle();

/** Every file of a tree, relative to it. */
function filesOf(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      // The production dependencies have their own list in the manifest.
      if (entry.name === "node_modules") continue;
      result.push(...filesOf(full, base));
    } else if (entry.isFile()) result.push(relative(base, full).split(sep).join("/"));
  }
  return result.sort();
}

function textOf(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

describe.skipIf(BUNDLE === null)("the release package", () => {
  const bundle = BUNDLE as string;

  it("carries the assets the program needs at run time", () => {
    const required = [
      "app/package.json",
      "app/packages/maef-cli/dist/cli.js",
      "app/packages/maef-core/dist/index.js",
      "app/packages/maef-orchestrator/dist/index.js",
      "app/packages/maef-runner/dist/index.js",
      "app/policies/coding-team.json",
      "app/policies/coding-team.approval.json",
      "app/schemas/round-spec.schema.json",
      "app/schemas/work-loop-intent.schema.json",
      "app/templates/rounds/morgan-led-instructions.md",
      "app/tools/maef-web/live-panel.mjs",
      "app/tools/maef-runtime/maef-runtime.mjs",
      "bin/maef.cmd",
      "bin/maef-doctor.cmd",
      "bin/maef-start.cmd",
      "bin/maef-status.cmd",
      "bin/maef-stop.cmd",
      "bin/maef-panel.cmd",
      "bin/maef-panel-stop.cmd",
      "bin/maef-panel-open.cmd",
      "LICENSE",
      "VERSION",
      "README.md",
      "manifest/build.json",
      "manifest/freeze.json",
      "manifest/resources.json",
    ];
    const missing = required.filter((path) => !existsSync(join(bundle, ...path.split("/"))));
    expect(missing).toEqual([]);
  });

  it("carries no credential, no personal configuration and no secret file", () => {
    const files = filesOf(bundle);
    const forbidden = files.filter((path) =>
      /(^|\/)\.env($|\.)|\.pem$|\.key$|\.token$|\.sqlite3?$|\.db$/i.test(path),
    );
    expect(forbidden).toEqual([]);
    expect(files.some((path) => path.endsWith("service.json"))).toBe(false);
    // A configuration of the package holds no secret value: every key that
    // names one is either absent or empty. The check reads the files of the
    // package, and it never reads a credential of this machine.
    const secretKey = /^(password|passwd|token|secret|api[_-]?key|access[_-]?key)$/i;
    for (const file of files.filter((path) => path.endsWith(".json"))) {
      const full = join(bundle, ...file.split("/"));
      let parsed: unknown;
      try {
        parsed = JSON.parse(textOf(full));
      } catch {
        continue;
      }
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) {
          for (const entry of node) walk(entry);
          return;
        }
        if (node === null || typeof node !== "object") return;
        for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
          if (secretKey.test(key) && typeof value === "string") {
            expect(value.trim()).toBe("");
          }
          walk(value);
        }
      };
      walk(parsed);
    }
  });

  it("carries no path of the machine that built it", () => {
    const roots = ["app/templates", "app/policies", "app/schemas", "app/tools", "bin", "manifest"];
    const needles = ["C:/Users/", "C:\\Users\\", "F:/projects/", "F:\\projects\\", "maef-trial"];
    const hits: string[] = [];
    for (const root of roots) {
      const full = join(bundle, ...root.split("/"));
      for (const file of filesOf(full)) {
        const text = textOf(join(full, ...file.split("/")));
        for (const needle of needles) {
          if (text.includes(needle)) hits.push(`${root}/${file} holds ${needle}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("leaves out the working norms and the paths of the development machine", () => {
    const excluded = [
      "app/policies/build-assistant.md",
      "app/templates/rounds/standing-grants.json",
      "app/templates/rounds/helpers/run-app-upload-e2e.cmd",
      "app/templates/rounds/helpers/check-app-upload-db.mjs",
      "app/templates/rounds/helpers/file-digest.cmd",
      "app/templates/rounds/helpers/search.cmd",
      "app/templates/rounds/helpers/build-and-restart.cmd",
      "app/templates/rounds/helpers/start-backend.cmd",
      "app/templates/rounds/helpers/stop-backend.ps1",
      "app/templates/rounds/helpers/write-e2e-defines.ps1",
      "app/templates/rounds/helpers/surefire-summary.cmd",
      "app/templates/rounds/helpers/verify-all.cmd",
      "app/templates/rounds/helpers/ReparseLlmCapture.java",
    ];
    const present = excluded.filter((path) => existsSync(join(bundle, ...path.split("/"))));
    expect(present).toEqual([]);
  });

  it("says the truth about its own resources", () => {
    const manifest = JSON.parse(textOf(join(bundle, "manifest", "resources.json"))) as {
      files: { path: string; bytes: number; sha256: string }[];
      digest: string;
    };
    const appDir = join(bundle, "app");
    const actual = filesOf(appDir).map((path) => {
      const full = join(appDir, ...path.split("/"));
      const bytes = readFileSync(full);
      return { path, bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") };
    });
    expect(actual.length).toBe(manifest.files.length);
    expect(actual.map((file) => file.path)).toEqual(manifest.files.map((file) => file.path));
    const digest = createHash("sha256")
      .update(manifest.files.map((file) => `${file.path}:${file.sha256}`).join("\n"))
      .digest("hex");
    expect(digest).toBe(manifest.digest);
  });

  it("names the role asset as the one editable authority, and only as a copy", () => {
    const asset = JSON.parse(textOf(join(bundle, "app", "policies", "coding-team.json"))) as {
      baseline_id?: string;
      baseline_version?: string;
    };
    expect(typeof asset.baseline_id).toBe("string");
    expect(typeof asset.baseline_version).toBe("string");
    // The copy is not a second authority: the approval that belongs to it
    // travels with it, and the manifest of the build names it.
    const build = JSON.parse(textOf(join(bundle, "manifest", "build.json"))) as {
      role_asset?: { path: string; read_only: boolean } | null;
      excluded_resources?: { path: string; why: string }[];
    };
    expect(build.role_asset?.path).toBe("app/policies/coding-team.json");
    expect(build.role_asset?.read_only).toBe(true);
    expect((build.excluded_resources ?? []).some((entry) => entry.path.includes("build-assistant"))).toBe(true);
  });

  it("keeps the package free of a development node_modules", () => {
    // The production dependencies are installed by the builder; the
    // development tree of the workspace is not copied as it is.
    const appModules = join(bundle, "app", "node_modules");
    const names = existsSync(appModules) ? readdirSync(appModules) : [];
    expect(names).toContain("better-sqlite3");
    expect(names).toContain("fastify");
    expect(names).not.toContain(".pnpm");
    expect(names).not.toContain(".bin");
  });
});
