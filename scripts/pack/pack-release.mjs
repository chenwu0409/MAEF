#!/usr/bin/env node
/**
 * The builder of the MAEF release package (Windows x64, internal test).
 *
 * The builder does three things, in this order, and refuses to do them in
 * another order:
 *
 *   1. it **freezes the inputs of the build**: the version, the commit, the
 *      state of the working tree (the uncommitted changes count as part of
 *      the identity of the build), the digest of every file that goes into
 *      the package, the versions of Node and of OpenCode, and the closed
 *      list of the production dependencies;
 *   2. it **assembles the package**: the compiled program, the production
 *      dependencies, the contracts, the one role asset with its approval,
 *      the templates, the fixed helper commands, the web panel, the licence
 *      and the manifests. It copies no credential, no personal
 *      configuration, no historical approval, no business data, no test and
 *      no evidence of an earlier round;
 *   3. it **writes the archive** and the manifests of the build.
 *
 * The builder never starts a team, never reads a credential, never writes
 * into the repository outside `build/` and never touches Git.
 *
 *   node scripts/pack/pack-release.mjs [--out <dir>] [--tag <tag>] [--no-archive]
 */

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const BUILD = join(REPO, "build", "release");

/** The packages of the workspace that the program consists of. */
export const WORKSPACE_PACKAGES = [
  { dir: "maef-core", name: "@maef/core" },
  { dir: "maef-adapter-opencode", name: "@maef/adapter-opencode" },
  { dir: "maef-gui", name: "@maef/gui" },
  { dir: "maef-orchestrator", name: "@maef/orchestrator" },
  { dir: "maef-runner", name: "@maef/runner" },
  { dir: "maef-cli", name: "@maef/cli" },
];

/** The resources that the program needs at run time. */
const RESOURCE_TREES = [
  { from: "schemas", to: "schemas", why: "the contracts of the round and of the answers of the roles" },
  { from: "policies", to: "policies", why: "the one role asset and the anchor of its approval" },
  { from: "templates", to: "templates", why: "the instructions of a round and the fixed helper commands" },
  { from: "tools/maef-web", to: "tools/maef-web", why: "the read only web panel" },
  { from: "assets/team-avatars/cartoon-v1/panel", to: "assets/team-avatars/cartoon-v1/panel", why: "the faces of the panel" },
  {
    from: "docs/next-generation",
    to: "docs/next-generation",
    why: "the list of the decisions the owner confirmed the machine may make for itself; the runtime reads this file and keeps no copy of it, so a package that does not carry it has no list to read",
  },
];

/**
 * The files of the resources that do not go into the package.
 *
 * Every one of them names a path of the machine of the person who built the
 * package or a project of that machine, or it is a working norm of the
 * development team that the package does not need. The package has to run on
 * another machine, so a file that writes such a path down is left out and
 * named in the manifest of the build.
 */
const RESOURCE_EXCLUSIONS = [
  {
    path: "policies/build-assistant.md",
    why: "the working norm of the Build assistant of the development team; it names a directory of the machine of its author and the package does not need it",
  },
  {
    path: "templates/rounds/standing-grants.json",
    why: "the standing grants of the development machine, with its project paths and its laboratory directories",
  },
  {
    path: "templates/rounds/standing-grants-maef.json",
    why: "the standing grants of the development machine for this repository, with its project paths and its laboratory directories",
  },
  { path: "templates/rounds/helpers/run-app-upload-e2e.cmd", why: "the App side upload run of a business project, with the paths of that machine" },
  { path: "templates/rounds/helpers/check-app-upload-db.mjs", why: "the database check of a business project, with the paths of that machine and of its database program" },
  { path: "templates/rounds/helpers/file-digest.cmd", why: "the wrapper of the file digest command, with the project root of a business project of that machine" },
  { path: "templates/rounds/helpers/search.cmd", why: "the search command, with the project root of a business project of that machine and the path of the repository that built the package" },
  { path: "templates/rounds/helpers/build-and-restart.cmd", why: "the build and the restart of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/check-backend-env.cmd", why: "the preflight of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/start-backend.cmd", why: "the start of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/start-backend-detached.ps1", why: "the start of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/stop-backend.ps1", why: "the stop of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/tail-backend-log.cmd", why: "the evidence of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/surefire-summary.cmd", why: "the test reports of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/surefire-summary.mjs", why: "the test reports of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/verify-all.cmd", why: "the suite of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/verify-target.cmd", why: "the suite of a business backend, with the paths of that machine" },
  { path: "templates/rounds/helpers/write-e2e-defines.ps1", why: "the secrets file of the machine of the author" },
  { path: "templates/rounds/helpers/reparse-llm-capture.cmd", why: "the capture files of a business project of that machine" },
  { path: "templates/rounds/helpers/ReparseLlmCapture.java", why: "the capture files of a business project of that machine" },
];

function parseArgs(argv) {
  const args = { out: BUILD, tag: null, archive: true, skipFreezeCheck: false };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === "--out") args.out = resolve(argv[++i]);
    else if (value === "--tag") args.tag = argv[++i];
    else if (value === "--no-archive") args.archive = false;
    else if (value === "--skip-staleness-check") args.skipFreezeCheck = true;
    else throw new Error(`unknown option: ${value}`);
  }
  return args;
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function sha256File(file) {
  return sha256(readFileSync(file));
}

function git(args) {
  const result = spawnSync("git", args, { cwd: REPO, encoding: "utf8", windowsHide: true });
  if (result.status !== 0) {
    return { ok: false, stdout: "", stderr: result.stderr ?? "", code: result.status };
  }
  return { ok: true, stdout: (result.stdout ?? "").trim(), stderr: (result.stderr ?? "").trim() };
}

/** The newest mtime of the files of a directory tree. */
function newestMtime(dir) {
  let newest = 0;
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const mtime = statSync(full).mtimeMs;
        if (mtime > newest) newest = mtime;
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return newest;
}

/** The files of a directory tree, relative to it. */
function listFiles(dir, base = dir) {
  const files = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full, base));
    else if (entry.isFile()) files.push(relative(base, full).split(sep).join("/"));
  }
  return files;
}

/**
 * The inputs of the build, by content.
 *
 * The identity of a build says **which** files went into it. The commit and
 * the list of the paths say it by name; this list says it by content: every
 * source file, every contract, every template and every entry point of the
 * program, with the digest of its content as it was at the moment of the
 * build.
 *
 * The compiled output (`dist`), the installed dependencies (`node_modules`)
 * and the stamps of the compiler are **not** inputs: they are the result of
 * the build, and they are covered by the manifest of the resources of the
 * package.
 */
const BUILD_INPUT_TREES = [
  // The program of every package: the sources that are compiled into the
  // package. The compiled output and the tests are not inputs of the
  // release package.
  ...WORKSPACE_PACKAGES.map((pkg) => ({ from: `packages/${pkg.dir}/src`, to: `packages/${pkg.dir}/src`, kind: "source" })),
  { from: "schemas", to: "schemas", kind: "contract" },
  { from: "policies", to: "policies", kind: "asset" },
  { from: "templates", to: "templates", kind: "asset" },
  { from: "scripts/pack", to: "scripts/pack", kind: "builder" },
  { from: "tools/maef-web", to: "tools/maef-web", kind: "asset" },
  { from: "docs/next-generation", to: "docs/next-generation", kind: "asset" },
];

const BUILD_INPUT_FILES = [
  { path: "package.json", kind: "manifest" },
  { path: "pnpm-lock.yaml", kind: "lock" },
  { path: "pnpm-workspace.yaml", kind: "manifest" },
  { path: "tsconfig.json", kind: "build config" },
  { path: "tsconfig.build.json", kind: "build config" },
  ...WORKSPACE_PACKAGES.flatMap((pkg) => [
    { path: `packages/${pkg.dir}/package.json`, kind: "manifest" },
    { path: `packages/${pkg.dir}/tsconfig.json`, kind: "build config" },
  ]),
];

/** The files of the inputs of the build, with the digest of their content. */
export function buildInputFiles() {
  const excluded = new Set(RESOURCE_EXCLUSIONS.map((entry) => entry.path));
  const files = [];
  const add = (file) => {
    const full = join(REPO, ...file.path.split("/"));
    if (!existsSync(full) || !statSync(full).isFile()) return;
    files.push({
      path: file.path,
      kind: file.kind,
      excluded: excluded.has(file.path),
      bytes: statSync(full).size,
      sha256: sha256File(full),
    });
  };
  for (const file of BUILD_INPUT_FILES) add(file);
  for (const tree of BUILD_INPUT_TREES) {
    const from = join(REPO, ...tree.from.split("/"));
    if (!existsSync(from)) continue;
    const walk = (dir, prefix) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === "dist" || entry.name.endsWith(".tsbuildinfo")) continue;
        const full = join(dir, entry.name);
        const path = `${prefix}/${entry.name}`;
        if (entry.isDirectory()) {
          walk(full, path);
          continue;
        }
        if (!entry.isFile()) continue;
        files.push({ path, kind: tree.kind, excluded: excluded.has(path), bytes: statSync(full).size, sha256: sha256File(full) });
      }
    };
    walk(from, tree.from);
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return files;
}

/**
 * The identity of the build: what was built, from what.
 *
 * The uncommitted changes are part of it. A package that is built from a
 * working tree that differs from the commit says so, and says which files
 * differ.
 */
function inputKinds(inputs) {
  const kinds = {};
  for (const file of inputs) {
    const bucket = (kinds[file.kind] ??= { count: 0, bytes: 0 });
    bucket.count += 1;
    bucket.bytes += file.bytes;
  }
  return kinds;
}

function freezeInputs(tag) {
  const rootPackage = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  const head = git(["rev-parse", "HEAD"]);
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  const status = git(["status", "--porcelain=v1"]);
  const diff = git(["diff", "HEAD"]);
  const statusLines = status.ok ? status.stdout.split("\n").filter((line) => line.trim() !== "") : [];
  const modified = statusLines.filter((line) => !line.startsWith("??"));
  const untracked = statusLines.filter((line) => line.startsWith("??")).map((line) => line.slice(3).trim());

  const opencode = spawnSync("opencode --version", { encoding: "utf8", windowsHide: true, shell: true });
  const inputs = buildInputFiles();
  const inputDigest = sha256(Buffer.from(inputs.map((file) => `${file.path}:${file.sha256}`).join("\n"), "utf8"));

  return {
    tag,
    version: rootPackage.version,
    package_name: rootPackage.name,
    built_at: new Date().toISOString(),
    git: {
      head: head.ok ? head.stdout : null,
      head_error: head.ok ? null : head.stderr,
      branch: branch.ok ? branch.stdout : null,
      working_tree_dirty: modified.length > 0 || untracked.length > 0,
      modified_tracked_count: modified.length,
      untracked_count: untracked.length,
      modified_tracked: modified,
      untracked,
      diff_head_sha256: diff.ok && diff.stdout !== "" ? sha256(Buffer.from(diff.stdout, "utf8")) : null,
      note: "the uncommitted changes are part of the identity of this package; the build did not commit and did not clean anything",
    },
    build_inputs: {
      note:
        "the content of every source file of the program, of every contract, of every template and of every entry point " +
        "that this package was built from; the compiled output and the installed dependencies are not inputs, they are " +
        "the result of the build; the files marked excluded are named in excluded_resources and do not go into the package",
      count: inputs.length,
      bytes: inputs.reduce((sum, file) => sum + file.bytes, 0),
      digest: inputDigest,
      kinds: inputKinds(inputs),
      excluded_count: inputs.filter((file) => file.excluded).length,
      files: inputs,
    },
    coverage: {
      "build_inputs (this file)":
        "the content of every source file of the program, of every contract, of every template and of every entry point of the build",
      "manifest/build.json:build_inputs.excluded":
        "the files of the repository that are named in excluded_resources: they were read as inputs of the build, and they do not go into the package",
      "manifest/resources.json": "every file of the assembled package, with its size and its digest",
      "manifest/resources.json:dependencies": "the production dependencies of the program, with their versions and their licences",
      "the digest of the archive": "the ZIP itself, byte for byte",
      "git": "the commit, the branch and the state of the working tree; the paths of the changed files, not their content",
    },
    toolchain: {
      node: process.version,
      node_abi: process.versions.modules,
      platform: `${process.platform}-${process.arch}`,
      opencode: opencode.status === 0 ? (opencode.stdout ?? "").trim() : null,
      opencode_error: opencode.status === 0 ? null : "the opencode command was not found in the PATH of the build",
    },
  };
}

/** The closed list of the production dependencies of the program. */
function productionDependencies() {
  const rootPackage = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  const names = Object.keys(rootPackage.dependencies ?? {});
  const result = [];
  for (const name of names) {
    const manifestPath = join(REPO, "node_modules", ...name.split("/"), "package.json");
    if (!existsSync(manifestPath)) {
      result.push({ name, version: null, license: null, installed: false });
      continue;
    }
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    result.push({
      name,
      version: manifest.version ?? null,
      license: manifest.license ?? null,
      installed: true,
    });
  }
  return result;
}

/** Copy a directory tree without its `node_modules` and without its build stamps. */
function copyPackage(dir, target) {
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    // The stamp of the compiler changes on every build. It is not part of
    // the program, and shipping it would make two builds of the same
    // sources differ.
    if (entry.isFile() && entry.name.startsWith(".tsbuildinfo")) continue;
    const from = join(dir, entry.name);
    const to = join(target, entry.name);
    if (entry.isDirectory()) copyPackage(from, to);
    else if (entry.isFile()) copyFileSync(from, to);
  }
}

/**
 * The production dependencies of the program, closed over their own
 * dependencies and flattened into one `node_modules`.
 *
 * A dependency whose version differs from the one that is already there is
 * installed inside the package that needs it, so that two versions of one
 * package never share one directory.
 */
function installProductionDependencies(appDir, log) {
  const rootPackage = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  const roots = Object.keys(rootPackage.dependencies ?? {});
  const installed = new Map(); // name -> { version, dir }
  const queue = [];

  const resolveFrom = (name, fromDir) => {
    // pnpm keeps the dependencies of a package beside it, in the
    // `node_modules` directory that holds the package itself.
    let current = fromDir;
    for (let depth = 0; depth < 6; depth += 1) {
      const candidate = join(current, ...name.split("/"));
      if (existsSync(candidate)) return realpathSync(candidate);
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
    return null;
  };

  for (const name of roots) {
    const dir = resolveFrom(name, join(REPO, "node_modules"));
    if (!dir) throw new Error(`the production dependency ${name} is not installed`);
    queue.push({ name, dir, parentDir: null });
  }

  const placed = [];
  while (queue.length > 0) {
    const item = queue.shift();
    const manifestPath = join(item.dir, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const version = manifest.version ?? "0.0.0";
    const known = installed.get(item.name);
    let target;
    if (!known) {
      target = join(appDir, "node_modules", ...item.name.split("/"));
      installed.set(item.name, { version, dir: target });
    } else if (known.version === version) {
      continue; // the same version is already there
    } else {
      // Two versions: the second one lives inside the package that needs it.
      target = join(item.parentDir ?? join(appDir, "node_modules"), "node_modules", ...item.name.split("/"));
      mkdirSync(dirnameSafe(target), { recursive: true });
    }
    mkdirSync(dirnameSafe(target), { recursive: true });
    copyPackage(item.dir, target);
    placed.push({ name: item.name, version, nested: target !== join(appDir, "node_modules", ...item.name.split("/")) });

    const deps = { ...(manifest.dependencies ?? {}) };
    for (const depName of Object.keys(deps)) {
      const depDir = resolveFrom(depName, item.dir);
      if (!depDir) {
        log(`the dependency ${depName} of ${item.name}@${version} is not installed; it is left out`);
        continue;
      }
      queue.push({ name: depName, dir: depDir, parentDir: target });
    }
  }
  return placed;
}

function dirnameSafe(path) {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return index <= 0 ? path : path.slice(0, index);
}

/** The packages of the workspace, with their compiled output. */
function installWorkspacePackages(appDir, log) {
  const result = [];
  for (const pkg of WORKSPACE_PACKAGES) {
    const src = join(REPO, "packages", pkg.dir);
    const dist = join(src, "dist");
    if (!existsSync(dist)) {
      throw new Error(`the package ${pkg.dir} is not built; run "pnpm run build" first`);
    }
    const target = join(appDir, "packages", pkg.dir);
    mkdirSync(target, { recursive: true });
    copyFileSync(join(src, "package.json"), join(target, "package.json"));
    copyPackage(dist, join(target, "dist"));
    // The stub in `node_modules` points at the package: the program keeps the
    // layout of the workspace, so the relative imports between the packages
    // keep working and every package is present exactly once.
    const stubDir = join(appDir, "node_modules", ...pkg.name.split("/"));
    mkdirSync(stubDir, { recursive: true });
    writeFileSync(
      join(stubDir, "package.json"),
      `${JSON.stringify(
        {
          name: pkg.name,
          version: "0.1.0",
          private: true,
          type: "module",
          main: `../../../packages/${pkg.dir}/dist/index.js`,
          comment: "the entry of the package of the release; the program itself is in app/packages",
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
    result.push({ name: pkg.name, dir: pkg.dir, files: listFiles(dist).length });
    log(`the package ${pkg.name} is in the package`);
  }
  return result;
}

/** The resources of the program. */
function installResources(appDir, log) {
  const installed = [];
  const excluded = [];
  for (const tree of RESOURCE_TREES) {
    const from = join(REPO, ...tree.from.split("/"));
    if (!existsSync(from)) {
      log(`the resource ${tree.from} is not in the repository; it is left out`);
      continue;
    }
    const to = join(appDir, ...tree.to.split("/"));
    cpSync(from, to, { recursive: true });
    const files = listFiles(from);
    installed.push({ path: tree.to, files: files.length, why: tree.why });
  }
  // The exclusions of the resources.
  for (const item of RESOURCE_EXCLUSIONS) {
    const file = join(appDir, ...item.path.split("/"));
    if (existsSync(file)) {
      rmSync(file, { force: true });
      excluded.push({ path: item.path, why: item.why });
    }
  }
  // The count of a resource is the count of what is **in** the package: a
  // file that was excluded is not part of it, and a manifest that counts
  // it would say something that is not true.
  for (const entry of installed) {
    const target = join(appDir, ...entry.path.split("/"));
    entry.files = listFiles(target).length;
    entry.excluded = excluded.filter((item) => item.path.startsWith(`${entry.path}/`)).length;
    log(`the resource ${entry.path} is in the package (${entry.files} files)`);
  }
  return { installed, excluded };
}

/** The role asset is read only: a copy of it is not a second authority. */
function lockRoleAsset(appDir) {
  const file = join(appDir, "policies", "coding-team.json");
  if (!existsSync(file)) return null;
  try {
    chmodSync(file, 0o444);
  } catch {
    // A file system that has no read only bit is reported in the manifest.
  }
  return file;
}

/** The manifest of the resources of the package. */
function resourceManifest(appDir) {
  const files = [];
  const walk = (dir, base) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        // The production dependencies have their own list in the manifest.
        if (entry.name === "node_modules") continue;
        walk(full, base);
      } else if (entry.isFile()) {
        files.push({
          path: relative(base, full).split(sep).join("/"),
          bytes: statSync(full).size,
          sha256: sha256File(full),
        });
      }
    }
  };
  walk(appDir, appDir);
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  const digest = sha256(Buffer.from(files.map((f) => `${f.path}:${f.sha256}`).join("\n"), "utf8"));
  return { files, digest, count: files.length, bytes: files.reduce((sum, f) => sum + f.bytes, 0) };
}

/** The list of the production dependencies that are really in the package. */
function dependencyManifest(appDir) {
  const modulesDir = join(appDir, "node_modules");
  const result = [];
  const walk = (dir, prefix) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = join(dir, entry.name);
      if (entry.name.startsWith("@") && prefix === "") {
        walk(full, `${entry.name}/`);
        continue;
      }
      const manifestPath = join(full, "package.json");
      if (existsSync(manifestPath)) {
        const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
        result.push({
          name: `${prefix}${entry.name}`,
          version: manifest.version ?? null,
          license: manifest.license ?? null,
          bytes: listFiles(full).reduce((sum, file) => sum + statSync(join(full, file)).size, 0),
          manifest_sha256: sha256File(manifestPath),
        });
      }
      const nested = join(full, "node_modules");
      if (existsSync(nested)) walk(nested, "");
    }
  };
  walk(modulesDir, "");
  result.sort((a, b) => (a.name < b.name ? -1 : 1));
  return result;
}

function opencodeVersion() {
  const result = spawnSync("opencode --version", { encoding: "utf8", windowsHide: true, shell: true });
  return result.status === 0 ? (result.stdout ?? "").trim() : null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const log = (message) => process.stdout.write(`${message}\n`);
  const tag = args.tag ?? `${JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version}-f28-beta.1`;
  const bundleName = `maef-${tag}-win-x64`;
  const staging = join(args.out, "staging", bundleName);

  log(`the package: ${bundleName}`);
  const freeze = freezeInputs(tag);
  log(`the commit: ${freeze.git.head ?? "(none)"}; the working tree is ${freeze.git.working_tree_dirty ? "dirty" : "clean"}`);

  // The compiled program has to be newer than its sources.
  if (!args.skipFreezeCheck) {
    for (const pkg of WORKSPACE_PACKAGES) {
      const src = join(REPO, "packages", pkg.dir, "src");
      const dist = join(REPO, "packages", pkg.dir, "dist");
      const newestSource = newestMtime(src);
      // The build stamp of the compiler: it is written when the build ends.
      const stamp = join(dist, ".tsbuildinfo");
      const builtAt = existsSync(stamp) ? statSync(stamp).mtimeMs : newestMtime(dist);
      if (newestSource > builtAt) {
        throw new Error(
          `the package ${pkg.dir} is not built from the current sources; run "pnpm run build" before packing`,
        );
      }
    }
  }

  rmSync(staging, { recursive: true, force: true });
  const appDir = join(staging, "app");
  mkdirSync(appDir, { recursive: true });

  writeFileSync(
    join(appDir, "package.json"),
    `${JSON.stringify(
      {
        name: "maef-release",
        version: freeze.version,
        private: true,
        type: "module",
        description: "the program of the MAEF release package",
        dependencies: Object.fromEntries(productionDependencies().map((d) => [d.name, d.version])),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  const packages = installWorkspacePackages(appDir, log);
  const dependencies = installProductionDependencies(appDir, log);
  const resources = installResources(appDir, log);
  const roleAsset = lockRoleAsset(appDir);

  // The fixed entries of the package.
  const entryDir = join(HERE, "entry");
  const runtimeDir = join(appDir, "tools", "maef-runtime");
  mkdirSync(runtimeDir, { recursive: true });
  copyFileSync(join(entryDir, "maef-runtime.mjs"), join(runtimeDir, "maef-runtime.mjs"));
  const binDir = join(staging, "bin");
  mkdirSync(binDir, { recursive: true });
  for (const file of readdirSync(entryDir)) {
    if (file.endsWith(".cmd")) copyFileSync(join(entryDir, file), join(binDir, file));
  }

  // The licence and the version of the package.
  copyFileSync(join(REPO, "LICENSE"), join(staging, "LICENSE"));
  writeFileSync(
    join(staging, "VERSION"),
    `${JSON.stringify({ tag, version: freeze.version, built_at: freeze.built_at, commit: freeze.git.head }, null, 2)}\n`,
    "utf8",
  );
  const readme = join(REPO, "docs", "releases", "2026-11-27-f28-windows-x64-beta", "RUNBOOK.md");
  if (existsSync(readme)) copyFileSync(readme, join(staging, "README.md"));

  const manifest = resourceManifest(appDir);
  const dependenciesInPackage = dependencyManifest(appDir);
  const manifestDir = join(staging, "manifest");
  mkdirSync(manifestDir, { recursive: true });
  writeFileSync(
    join(manifestDir, "resources.json"),
    `${JSON.stringify({ ...manifest, production_dependencies: dependenciesInPackage }, null, 2)}\n`,
    "utf8",
  );

  const buildManifest = {
    ...freeze,
    opencode_version: opencodeVersion(),
    production_dependencies: productionDependencies(),
    packages,
    resources: resources.installed,
    excluded_resources: resources.excluded,
    role_asset: roleAsset ? { path: "app/policies/coding-team.json", read_only: true } : null,
    package: {
      name: bundleName,
      platform: "windows-x64",
      node_required: ">=24.13.0",
      opencode: "external, version 2.3.0 was the tested one",
      files: manifest.count,
      bytes: manifest.bytes,
      content_digest: manifest.digest,
      production_dependency_count: dependenciesInPackage.length,
      production_dependency_bytes: dependenciesInPackage.reduce((sum, d) => sum + d.bytes, 0),
    },
    installed_dependencies: dependencies,
  };
  writeFileSync(join(manifestDir, "build.json"), `${JSON.stringify(buildManifest, null, 2)}\n`, "utf8");
  writeFileSync(
    join(manifestDir, "freeze.json"),
    `${JSON.stringify(
      {
        tag,
        version: freeze.version,
        commit: freeze.git.head,
        branch: freeze.git.branch,
        working_tree_dirty: freeze.git.working_tree_dirty,
        modified_tracked_count: freeze.git.modified_tracked_count,
        untracked_count: freeze.git.untracked_count,
        diff_head_sha256: freeze.git.diff_head_sha256,
        node: freeze.toolchain.node,
        opencode: buildManifest.opencode_version,
        content_digest: manifest.digest,
        built_at: freeze.built_at,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  let archive = null;
  if (args.archive) {
    archive = join(args.out, `${bundleName}.zip`);
    rmSync(archive, { force: true });
    const result = spawnSync(
      "tar",
      ["-a", "-c", "-f", archive, "-C", join(args.out, "staging"), bundleName],
      { encoding: "utf8", windowsHide: true },
    );
    if (result.status !== 0) {
      throw new Error(`the archive could not be written: ${result.stderr ?? "unknown error"}`);
    }
    log(`the archive: ${archive} (${statSync(archive).size} bytes, sha256 ${sha256File(archive)})`);
  }

  writeFileSync(
    join(args.out, "build-manifest.json"),
    `${JSON.stringify({ ...buildManifest, archive: archive ? { path: archive, sha256: sha256File(archive), bytes: statSync(archive).size } : null }, null, 2)}\n`,
    "utf8",
  );
  log("the build is done");
}

// The builder runs when it is called as a command. When it is imported (a
// check of the list of the inputs of the build, for instance), it only
// offers what it knows.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`the build failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
