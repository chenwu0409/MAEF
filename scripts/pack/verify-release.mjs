#!/usr/bin/env node
/**
 * The verification of the relocation of the MAEF release package.
 *
 * The package is taken out of the directory in which it was built, put into
 * a directory with spaces and Chinese characters in its path, and started
 * there. The verification reads what really happens:
 *
 *   1. the archive is unpacked into a path that is not the path of the
 *      repository;
 *   2. an **isolated** OpenCode backend is started (its own data, its own
 *      configuration, its own port and its own password): the daily service
 *      of the person who built the package is only observed, never touched;
 *   3. the diagnosis of the package runs and has to load the role asset and
 *      the contracts **from the package itself**;
 *   4. the Core of the package starts, the status answers, the data lands in
 *      the data directory and **not one byte** lands in the package;
 *   5. the package is searched for any path of the repository or of the old
 *      laboratory directories: there must be none;
 *   6. the Core stops, and nothing of the package is left behind;
 *   7. the isolated backend stops and its port is free again.
 *
 *   node scripts/pack/verify-release.mjs [--zip <file>] [--target <dir>]
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");

function parseArgs(argv) {
  const args = { zip: null, target: null, keep: true };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === "--zip") args.zip = resolve(argv[++i]);
    else if (value === "--target") args.target = resolve(argv[++i]);
    else if (value === "--clean") args.keep = false;
    else throw new Error(`unknown option: ${value}`);
  }
  return args;
}

const checks = [];
function check(id, title, ok, detail, evidence = null) {
  checks.push({ id, title, ok, detail, evidence });
  process.stdout.write(`${ok ? "OK  " : "FAIL"} ${id} ${title}\n       ${detail}\n`);
  return ok;
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/** Every file of a tree, relative to it, with its digest. */
function inventory(dir, base = dir) {
  const files = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...inventory(full, base));
    else if (entry.isFile()) files.push({ path: full.slice(base.length + 1), sha256: sha256(readFileSync(full)) });
  }
  return files;
}

function freePort() {
  return new Promise((done, failed) => {
    const server = net.createServer();
    server.once("error", failed);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

async function waitFor(predicate, timeoutMs, stepMs = 250) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    sleep(stepMs);
  }
  return false;
}

function run(command, args, options = {}) {
  const result =
    typeof args === "string"
      ? spawnSync(command, args, { encoding: "utf8", windowsHide: true, ...options })
      : spawnSync(command, args, { encoding: "utf8", windowsHide: true, ...options });
  return {
    code: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

/** The program of OpenCode on this machine. */
function opencodeBinary() {
  const candidates = [];
  for (const dir of (process.env.PATH ?? "").split(";")) {
    if (dir === "") continue;
    candidates.push(join(dir, "opencode.exe"));
  }
  // The global installation of npm keeps the program below its own root.
  const appData = process.env.APPDATA;
  if (appData) {
    candidates.push(join(appData, "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe"));
  }
  const npmRoot = run("cmd.exe", ["/d", "/c", "npm", "root", "-g"], { timeout: 60_000 }).stdout.trim();
  if (npmRoot !== "") {
    candidates.push(join(npmRoot, "@opencode", "cli", "bin", "opencode.exe"));
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return "opencode";
}

/** The node processes of this machine, with their command lines. */
function nodeProcesses() {
  const result = run(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress",
    ],
    { timeout: 30_000 },
  );
  try {
    const parsed = JSON.parse(result.stdout || "[]");
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

/** The processes that listen on a port of the loopback interface. */
function listeners(port) {
  const result = run(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess`,
    ],
    { timeout: 30_000 },
  );
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^\d+$/.test(line))
    .map((line) => Number(line));
}

/**
 * A copy of a tree, file by file.
 *
 * The copy is made by hand rather than with the copy of the platform: on
 * this machine the copy of the platform fails on a directory whose path
 * holds Chinese characters, and a verification that cannot copy is a
 * verification that cannot say anything.
 */
function copyTree(from, to) {
  if (!statSync(from).isDirectory()) {
    writeFileSync(to, readFileSync(from));
    return;
  }
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      copyTree(source, target);
      continue;
    }
    writeFileSync(target, readFileSync(source));
  }
}

/** The text files of a tree that hold a string. */
function filesHolding(root, needle, limit = 20) {
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue;
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (/\.(png|jpg|jpeg|gif|ico|zip|node|exe|dll)$/i.test(entry.name)) continue;
      if (statSync(full).size > 4 * 1024 * 1024) continue;
      let text;
      try {
        text = readFileSync(full, "utf8");
      } catch {
        continue;
      }
      if (text.includes(needle)) hits.push(full);
      if (hits.length >= limit) return;
    }
  };
  walk(root);
  return hits;
}

/**
 * The runs of the laboratory directory that the live service of this
 * machine owns.
 *
 * A run of the laboratory directory is **live** when the log of an OpenCode
 * instance inside it is being written right now. The daily service of the
 * machine writes there with or without the package, so that run is left out
 * of the comparison. Every other run of the laboratory directory is still
 * watched: a run that the package creates there is still seen.
 */
function liveRunRoots(labDirectory) {
  const live = new Set();
  if (!existsSync(labDirectory)) return live;
  const walk = (dir, top) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, top);
        continue;
      }
      if (!entry.isFile()) continue;
      if (entry.name !== "opencode.log") continue;
      const age = Date.now() - statSync(full).mtimeMs;
      if (age < 600_000) live.add(top);
    }
  };
  for (const entry of readdirSync(labDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    walk(join(labDirectory, entry.name), entry.name);
  }
  return live;
}

/**
 * A short description of the state of a directory tree.
 *
 * The tree is described by the **content** of its files, not by their
 * timestamps. A program of the machine that keeps a database open changes
 * the timestamp of the shared memory of that database every minute, and
 * that is not a write of the package. The shared memory files of SQLite
 * (`*.db-shm`) hold no content of the run at all, and they are left out.
 *
 * Every other file counts with its size and its digest: a file that is
 * added, a file that is removed and a file whose content changes are all
 * differences that the check below sees.
 */
function snapshot(dir, excluded = new Set()) {
  if (!existsSync(dir)) return { exists: false, files: 0, digest: null, contents: new Map() };
  const contents = new Map();
  const walk = (current, base) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        if (base === dir && excluded.has(entry.name)) continue;
        walk(full, base);
        continue;
      }
      if (!entry.isFile()) continue;
      if (entry.name.endsWith(".db-shm")) continue;
      contents.set(full.slice(base.length + 1), { bytes: statSync(full).size, sha256: sha256(readFileSync(full)) });
    }
  };
  walk(dir, dir);
  const parts = [...contents.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, info]) => `${path}:${info.bytes}:${info.sha256}`);
  return { exists: true, files: contents.size, digest: sha256(Buffer.from(parts.join("\n"), "utf8")), contents };
}

/** The files that two states of a tree do not agree about. */
function snapshotDifference(before, after) {
  const added = [];
  const removed = [];
  const changed = [];
  for (const [path, info] of after.contents) {
    const old = before.contents.get(path);
    if (!old) added.push(path);
    else if (old.sha256 !== info.sha256 || old.bytes !== info.bytes) changed.push(path);
  }
  for (const path of before.contents.keys()) {
    if (!after.contents.has(path)) removed.push(path);
  }
  return { added, removed, changed };
}

/** Whether a process of this machine is alive. */
function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/**
 * A process of this machine that is **not** a process of the package.
 *
 * The checks of the stale records need a process that the operating system
 * could give the number of an old record to: a process that lives long
 * enough and that runs nothing of this package.
 */
function startSentinel() {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return child;
}

/**
 * The moment a process started, as the operating system writes it.
 *
 * The runtime of the package compares the start moment of a process with
 * the moment it recorded, in the spelling of the operating system. The
 * counter-examples below have to hand the runtime a moment that is the real
 * one: otherwise the refusal would come from a difference of spelling
 * instead of from the rule that is being checked.
 */
function startTokenOf(pid) {
  const result = run(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ` +
        `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue; ` +
        `if ($p) { $p.CreationDate.ToUniversalTime().ToString('o') }`,
    ],
    { timeout: 30_000 },
  );
  const value = (result.stdout ?? "").trim();
  return value === "" ? null : value;
}

/**
 * A process of this machine that is not a process of the package, and that
 * mentions the path of the package **only in its arguments**.
 *
 * The path of the program of the package appears in the command line of
 * this process, but it is not the program that runs. A stop that reads the
 * whole command line as a text would end this process; the runtime of the
 * package asks for the entry of the command line instead.
 */
function startSentinelMentioning(text) {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", text], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return {
    pid: child.pid,
    kill: () => {
      try {
        process.kill(child.pid);
      } catch {
        // The process may already be gone.
      }
    },
  };
}

/**
 * A plain HTTP service of this machine that counts the requests it gets.
 *
 * The service is built by this script and belongs to this script: it is
 * not an OpenCode backend, it holds a port of the loopback interface, and
 * it writes one line per request into a file of the verification. The
 * count is how the verification says that a program of the package did
 * not ask it anything.
 *
 * With `redirectTo` the service answers with a redirect instead of an
 * answer. A read-only diagnosis of the package has to refuse such an
 * answer, and the place the redirect points at must never be asked.
 */
async function startCountingService(port, options = {}) {
  const logFile = options.logFile ?? join(options.dir, `service-${port}.log`);
  const answer = options.redirectTo
    ? `response.writeHead(302, { location: ${JSON.stringify(options.redirectTo)} }); response.end();`
    : `response.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); response.end("ok\\n");`;
  const script = `
    const http = require("node:http");
    const fs = require("node:fs");
    const server = http.createServer((request, response) => {
      fs.appendFileSync(${JSON.stringify(logFile)}, request.method + " " + request.url + "\\n");
      ${answer}
    });
    server.listen(${port}, "127.0.0.1");
  `;
  const child = spawn(process.execPath, ["-e", script], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
  const up = await waitFor(async () => listeners(port).length > 0, 30_000);
  if (!up) throw new Error(`the HTTP service of the verification did not come up on the port ${port}`);
  return {
    port,
    logFile,
    requests: () =>
      existsSync(logFile)
        ? readFileSync(logFile, "utf8")
            .split("\n")
            .filter((line) => line.trim() !== "").length
        : 0,
    close: () => {
      try {
        process.kill(child.pid);
      } catch {
        // The service may already be gone.
      }
    },
  };
}

/**
 * A plain HTTP service of this machine.
 *
 * It answers on a port of the loopback interface, and it is **not** an
 * OpenCode backend: it has no API of OpenCode and it says nothing about
 * OpenCode. The diagnosis of the package has to tell the two apart.
 *
 * The service runs in a process of its own: a service of this script would
 * stop answering the moment the script waits for another process, and the
 * diagnosis would then see a timeout instead of the answer of the service.
 */
async function startPlainHttpService() {
  const port = await freePort();
  const script = `
    const http = require("node:http");
    const server = http.createServer((request, response) => {
      response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      response.end("this service is not an OpenCode backend\\n");
    });
    server.listen(${port}, "127.0.0.1");
  `;
  const child = spawn(process.execPath, ["-e", script], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
  const up = await waitFor(async () => listeners(port).length > 0, 30_000);
  if (!up) throw new Error("the plain HTTP service of the verification did not come up");
  return {
    port,
    close: () => {
      try {
        process.kill(child.pid);
      } catch {
        // The service may already be gone.
      }
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const releaseDir = join(REPO, "build", "release");
  const zip =
    args.zip ??
    (() => {
      const found = readdirSync(releaseDir).filter((name) => name.endsWith("-win-x64.zip"));
      if (found.length === 0) throw new Error("there is no archive of the package in build/release");
      return join(releaseDir, found.sort().at(-1));
    })();

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  // The path has spaces and Chinese characters on purpose: the package has to
  // work where it is unpacked, not only where it was built.
  const targetRoot = args.target ?? join(process.env.LOCALAPPDATA ?? process.env.TEMP, "MAEF 内测 搬迁验证");
  const extractDir = join(targetRoot, `MAEF 内测 ${stamp}`);
  const dataHome = join(targetRoot, `MAEF 数据 ${stamp}`);
  const workspace = join(targetRoot, `MAEF 工作区 ${stamp}`);

  check("V01", "the archive of the package exists", existsSync(zip), zip, { bytes: statSync(zip).size, sha256: sha256(readFileSync(zip)) });

  rmSync(extractDir, { recursive: true, force: true });
  mkdirSync(extractDir, { recursive: true });
  const unpack = run("tar", ["-xf", zip, "-C", extractDir], { timeout: 300_000 });
  const bundleDir = join(extractDir, zip.split(/[\\/]/).pop().replace(/\.zip$/, ""));
  check(
    "V02",
    "the archive is unpacked into a path with spaces and Chinese characters",
    unpack.code === 0 && existsSync(bundleDir),
    `${extractDir} (exit ${unpack.code})`,
    { bundle: bundleDir, path_has_space: extractDir.includes(" "), path_has_chinese: /[\u4e00-\u9fff]/.test(extractDir) },
  );

  const before = inventory(bundleDir);
  const packageHash = sha256(Buffer.from(before.map((f) => `${f.path}:${f.sha256}`).join("\n"), "utf8"));

  // The state of the machine before the package runs: the laboratory
  // directory of the development team and the daily OpenCode service.
  const labDirectory = "C:/Users/Public/maef-trial";
  // The laboratory directory of the development machine holds the run that
  // the daily OpenCode service of this machine is serving **right now**:
  // that service writes its own log and its own state there, all the time,
  // with or without the package. A comparison of that whole tree would
  // therefore blame the package for the work of the machine.
  //
  // The run that the live service owns is left out of the comparison: it is
  // found by its own log, and it is left out by name, so that any **other**
  // run that appears in the laboratory directory during the verification is
  // still seen.
  const liveRuns = liveRunRoots(labDirectory);
  const labBefore = snapshot(labDirectory, liveRuns);
  const dailyPort = 4096;
  const dailyBefore = listeners(dailyPort);

  // ---- the isolated OpenCode backend -------------------------------------
  const port = await freePort();
  const instanceDir = join(dataHome, "opencode-instance");
  const password = randomBytes(24).toString("hex");
  const instanceEnv = {
    PATH: process.env.PATH ?? "",
    SystemRoot: process.env.SystemRoot ?? "",
    TEMP: process.env.TEMP ?? "",
    TMP: process.env.TMP ?? "",
    USERPROFILE: process.env.USERPROFILE ?? "",
    APPDATA: process.env.APPDATA ?? "",
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? "",
    HOME: process.env.HOME ?? process.env.USERPROFILE ?? "",
    XDG_DATA_HOME: join(instanceDir, "data"),
    XDG_CONFIG_HOME: join(instanceDir, "config"),
    XDG_STATE_HOME: join(instanceDir, "state"),
    XDG_CACHE_HOME: join(instanceDir, "cache"),
    OPENCODE_CONFIG_DIR: join(instanceDir, "config", "opencode"),
    OPENCODE_PASSWORD: password,
  };
  for (const dir of [instanceEnv.XDG_DATA_HOME, instanceEnv.XDG_CONFIG_HOME, instanceEnv.XDG_STATE_HOME, instanceEnv.XDG_CACHE_HOME, instanceEnv.OPENCODE_CONFIG_DIR]) {
    mkdirSync(dir, { recursive: true });
  }
  const instanceLog = join(targetRoot, `opencode-instance-${stamp}.log`);
  const instanceLogFd = openSync(instanceLog, "a");
  const instance = spawn(opencodeBinary(), ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
    env: instanceEnv,
    detached: true,
    stdio: ["ignore", instanceLogFd, instanceLogFd],
    windowsHide: true,
  });
  instance.unref();
  const instanceUp = await waitFor(async () => listeners(port).length > 0, 60_000);
  check("V03", "an isolated OpenCode backend answers on its own port", instanceUp, `http://127.0.0.1:${port} (pid ${instance.pid})`, { port, pid: instance.pid, log: instanceLog });

  // The port of the web panel of the package. It is a port of this
  // verification, not a port of the person who is sitting in front of the
  // machine: the service of the machine keeps its own port.
  const panelPort = await freePort();

  const env = {
    ...process.env,
    MAEF_HOME: dataHome,
    MAEF_WORKSPACE: workspace,
    MAEF_OPENCODE_URL: `http://127.0.0.1:${port}`,
    MAEF_OPENCODE_PASSWORD: password,
    MAEF_PANEL_PORT: String(panelPort),
    // The verification is an automated run: it never takes over the screen
    // of the person.
    MAEF_NO_BROWSER: "1",
  };
  // The variables that would point the program back at the repository are
  // removed on purpose: the package has to find its resources on its own.
  delete env.MAEF_REPO_ROOT;
  delete env.MAEF_SCHEMA_DIR;
  delete env.MAEF_POLICY_DIR;
  delete env.OPENCODE_CONFIG_DIR;

  const cmd = (name) => join(bundleDir, "bin", name);
  /**
   * A fixed entry of the package is a `.cmd` file, so it runs through the
   * command interpreter. The command line is passed verbatim: the path has
   * spaces and Chinese characters in it, and the interpreter of Windows
   * would read the escaped quotes of a normal argument as a part of the
   * name of the file.
   */
  const runEntry = (name, options = {}) =>
    run("cmd.exe", ["/d", "/c", `call "${cmd(name)}"`], { env, windowsVerbatimArguments: true, ...options });

  // ---- the diagnosis ------------------------------------------------------
  const doctor = runEntry("maef-doctor.cmd", { timeout: 120_000 });
  let doctorJson = null;
  try {
    doctorJson = JSON.parse(doctor.stdout);
  } catch {
    doctorJson = null;
  }
  check(
    "V04",
    "the diagnosis of the package is green",
    doctor.code === 0 && doctorJson?.ok === true,
    `exit ${doctor.code}: ${(doctorJson?.problems ?? [doctor.stderr.trim()]).join("; ")}`,
    { problems: doctorJson?.problems ?? null, notes: doctorJson?.notes ?? null },
  );
  check(
    "V05",
    "the role asset and the contracts load from the package itself",
    doctorJson?.role_asset?.ok === true,
    doctorJson?.role_asset?.detail ?? "the role asset was not read",
    { role_asset: doctorJson?.role_asset ?? null },
  );

  // ---- the start ----------------------------------------------------------
  const started = runEntry("maef-start.cmd", { timeout: 120_000 });
  let startJson = null;
  try {
    startJson = JSON.parse(started.stdout);
  } catch {
    startJson = null;
  }
  const discoveryFile = join(dataHome, "core", "run", "core.json");
  check(
    "V06",
    "the Core of the package starts",
    startJson?.core?.status === "running" && startJson?.started === true,
    `exit ${started.code}: ${started.stdout.trim() || started.stderr.trim()}`,
    { start: startJson, discovery: discoveryFile },
  );
  check(
    "V31",
    "the unified start brings the web panel up as well, and says where it is",
    started.code === 0 &&
      startJson?.complete === true &&
      startJson?.partial === false &&
      startJson?.panel?.status === "running" &&
      startJson?.panel?.url === `http://127.0.0.1:${panelPort}` &&
      typeof startJson?.panel?.log === "string" &&
      startJson.panel.log !== "",
    `exit ${started.code}: the Core says ${startJson?.core?.status ?? "-"}, the panel says ${startJson?.panel?.status ?? "-"} at ${startJson?.panel?.url ?? "-"}; the log of the panel: ${startJson?.panel?.log ?? "-"}`,
    { panel: startJson?.panel ?? null },
  );
  check(
    "V07",
    "the discovery record of the Core lands in the data directory",
    existsSync(discoveryFile),
    discoveryFile,
    { data_home: dataHome },
  );

  // ---- the status ---------------------------------------------------------
  const status = runEntry("maef-status.cmd", { timeout: 60_000 });
  let statusJson = null;
  try {
    statusJson = JSON.parse(status.stdout);
  } catch {
    statusJson = null;
  }
  check(
    "V08",
    "the status of the Core answers and says it runs",
    status.code === 0 && statusJson?.core?.running === true,
    `exit ${status.code}: ${status.stdout.trim() || status.stderr.trim()}`,
    { status: statusJson },
  );
  check(
    "V32",
    "the status shows the Core and the web panel together",
    statusJson?.core?.running === true &&
      statusJson?.panel?.running === true &&
      statusJson?.panel?.url === `http://127.0.0.1:${panelPort}`,
    `the Core runs: ${statusJson?.core?.running === true}; the panel runs: ${statusJson?.panel?.running === true} at ${statusJson?.panel?.url ?? "-"}`,
    { status: statusJson },
  );

  // ---- a second start reuses what is already running -----------------------
  const startedAgain = runEntry("maef-start.cmd", { timeout: 120_000 });
  let startAgainJson = null;
  try {
    startAgainJson = JSON.parse(startedAgain.stdout);
  } catch {
    startAgainJson = null;
  }
  check(
    "V33",
    "a second unified start reuses the instances that are already running",
    startedAgain.code === 0 &&
      startAgainJson?.core?.reused === true &&
      startAgainJson?.panel?.reused === true &&
      startAgainJson?.core?.pid === startJson?.core?.pid &&
      startAgainJson?.panel?.pid === startJson?.panel?.pid,
    `exit ${startedAgain.code}: the Core was reused: ${startAgainJson?.core?.reused === true}; the panel was reused: ${startAgainJson?.panel?.reused === true}`,
    { first: startJson, second: startAgainJson },
  );

  // ---- the entry that opens the panel for the person -----------------------
  const panelOpened = runEntry("maef-panel-open.cmd", { timeout: 60_000 });
  let panelOpenedJson = null;
  try {
    panelOpenedJson = JSON.parse(panelOpened.stdout);
  } catch {
    panelOpenedJson = null;
  }
  check(
    "V34",
    "the entry that opens the panel gives the address, and an automated run takes over no screen",
    panelOpened.code === 0 &&
      panelOpenedJson?.opened === false &&
      panelOpenedJson?.url === `http://127.0.0.1:${panelPort}`,
    `exit ${panelOpened.code}: the browser was opened: ${panelOpenedJson?.opened === true}; the address: ${panelOpenedJson?.url ?? "-"}`,
    { panel_open: panelOpenedJson },
  );

  // ---- the data lands in the data directory, not in the package -----------
  const after = inventory(bundleDir);
  const added = after.filter((file) => !before.some((old) => old.path === file.path));
  const changed = after.filter(
    (file) => before.some((old) => old.path === file.path && old.sha256 !== file.sha256),
  );
  check(
    "V09",
    "the package writes nothing into itself while it runs",
    added.length === 0 && changed.length === 0,
    `${added.length} new files, ${changed.length} changed files inside the package`,
    { added: added.map((f) => f.path).slice(0, 10), changed: changed.map((f) => f.path).slice(0, 10) },
  );
  const dataFiles = existsSync(join(dataHome, "core", "data")) ? readdirSync(join(dataHome, "core", "data")) : [];
  check(
    "V10",
    "the database of the Core lands in the data directory",
    dataFiles.some((name) => name.endsWith(".db")),
    `data directory: ${join(dataHome, "core", "data")}`,
    { files: dataFiles },
  );

  // ---- the isolation of the paths ----------------------------------------
  const repoHits = [
    ...filesHolding(bundleDir, REPO),
    ...filesHolding(bundleDir, REPO.split("\\").join("/")),
  ];
  check(
    "V11",
    "no file of the package names the repository it was built in",
    repoHits.length === 0,
    repoHits.length === 0 ? "no hit" : repoHits.slice(0, 5).join(", "),
    { repository: REPO, hits: [...new Set(repoHits)].slice(0, 10) },
  );
  const labHits = [];
  const resourceRoots = ["app/templates", "app/policies", "app/schemas", "app/tools", "bin"];
  for (const root of resourceRoots) {
    const full = join(bundleDir, ...root.split("/"));
    if (!existsSync(full)) continue;
    for (const needle of ["C:/Users/", "C:\\Users\\", "F:/projects/", "F:\\projects\\", "maef-trial"]) {
      for (const hit of filesHolding(full, needle)) labHits.push(hit);
    }
  }
  check(
    "V12",
    "no resource of the package names a directory of a user or of the laboratory",
    labHits.length === 0,
    labHits.length === 0 ? "no hit" : labHits.slice(0, 5).join(", "),
    { hits: [...new Set(labHits)].slice(0, 10) },
  );
  check(
    "V13",
    "the resources of the program resolve inside the package",
    doctorJson?.paths?.data_dir?.startsWith(dataHome) === true,
    `data: ${doctorJson?.paths?.data_dir}; workspace: ${doctorJson?.paths?.workspace}`,
    { paths: doctorJson?.paths ?? null },
  );

  // ---- the boundaries the owner asked for ----------------------------------
  // Everything below runs **without a model**: no role is started, no vendor
  // is called, and the daily service of the machine is only observed. The
  // checks read what really happens on the machine.

  const runEntryAs = (name, extraEnv = {}, options = {}) =>
    run("cmd.exe", ["/d", "/c", `call "${cmd(name)}"`], {
      env: { ...env, ...extraEnv },
      windowsVerbatimArguments: true,
      ...options,
    });
  const quoteArg = (value) => (/[\s"&|<>^]/.test(value) ? `"${value}"` : value);
  // The verification is the framework itself: it prepares the materials
  // of a round with the low-level entries, which refuse a caller from
  // the outside. The entry that says who is speaking is set here.
  const runCli = (args, extraEnv = {}, options = {}) =>
    run("cmd.exe", ["/d", "/c", `call "${cmd("maef.cmd")}" ${args.map(quoteArg).join(" ")}`], {
      env: { ...env, MAEF_FRAMEWORK_INTERNAL: "1", ...extraEnv },
      windowsVerbatimArguments: true,
      ...options,
    });

  // ---- the web panel on its own, and the failures of its start ------------
  // The panel of the package was brought up by the unified start above. The
  // checks below read what really happens: the panel that is stopped and
  // started again on its own (the troubleshooting needs it), the port that
  // another program holds, the panel that goes out before it is ready, and
  // the panel that never becomes ready.
  const panelStoppedAlone = runEntry("maef-panel-stop.cmd", { timeout: 120_000 });
  const panelFreedAlone = await waitFor(async () => listeners(panelPort).length === 0, 30_000);
  const panelStartedAlone = runEntry("maef-panel.cmd", { timeout: 120_000 });
  const panelAnsweredAlone = await waitFor(async () => listeners(panelPort).length > 0, 30_000);
  let panelAloneJson = null;
  try {
    panelAloneJson = JSON.parse(panelStartedAlone.stdout);
  } catch {
    panelAloneJson = null;
  }
  check(
    "V21",
    "the web panel of the package stops and starts again on its own",
    panelStoppedAlone.code === 0 &&
      panelFreedAlone &&
      panelStartedAlone.code === 0 &&
      panelAnsweredAlone &&
      panelAloneJson?.status === "running" &&
      panelAloneJson?.pid !== startJson?.panel?.pid,
    `stop exit ${panelStoppedAlone.code}; the port ${panelPort} was free: ${panelFreedAlone}; start exit ${panelStartedAlone.code}; the port answered: ${panelAnsweredAlone}; the new process: ${panelAloneJson?.pid ?? "-"} (the first one was ${startJson?.panel?.pid ?? "-"})`,
    { panel_port: panelPort, stop: panelStoppedAlone.stdout.trim(), start: panelStartedAlone.stdout.trim() },
  );
  const statusAfterPanelAlone = runEntry("maef-status.cmd", { timeout: 60_000 });
  let statusAfterPanelAloneJson = null;
  try {
    statusAfterPanelAloneJson = JSON.parse(statusAfterPanelAlone.stdout);
  } catch {
    statusAfterPanelAloneJson = null;
  }
  check(
    "V35",
    "the panel alone does not touch the Core",
    statusAfterPanelAloneJson?.core?.running === true && statusAfterPanelAloneJson?.panel?.running === true,
    `the Core runs: ${statusAfterPanelAloneJson?.core?.running === true}; the panel runs: ${statusAfterPanelAloneJson?.panel?.running === true}`,
    { status: statusAfterPanelAloneJson },
  );

  // ---- a port that another program holds ----------------------------------
  // The program that holds the port is a service of this verification. It
  // must not be adopted as the panel of the package, it must not be asked
  // whether it is ready, and it must not be ended.
  runEntry("maef-panel-stop.cmd", { timeout: 120_000 });
  await waitFor(async () => listeners(panelPort).length === 0, 30_000);
  const holder = await startCountingService(panelPort, { dir: targetRoot });
  let conflictJson = null;
  let conflictRun = null;
  try {
    conflictRun = runEntry("maef-start.cmd", { timeout: 180_000 });
    try {
      conflictJson = JSON.parse(conflictRun.stdout);
    } catch {
      conflictJson = null;
    }
  } finally {
    holder.close();
  }
  const holderRequests = holder.requests();
  check(
    "V36",
    "a port that another program holds is refused, and that program is left alone",
    conflictRun?.code === 4 &&
      conflictJson?.started === true &&
      conflictJson?.complete === false &&
      conflictJson?.partial === true &&
      conflictJson?.core?.status === "running" &&
      conflictJson?.panel?.status === "failed" &&
      String(conflictJson?.panel?.reason ?? "").includes("already in use") &&
      holderRequests === 0,
    `exit ${conflictRun?.code}: the Core says ${conflictJson?.core?.status ?? "-"}, the panel says ${conflictJson?.panel?.status ?? "-"} (${conflictJson?.panel?.reason ?? "-"}); the program that holds the port got ${holderRequests} requests`,
    { start: conflictJson, requests_to_the_other_program: holderRequests },
  );

  // ---- a panel that goes out before it is ready, and one that never does --
  // The panel of these two cases is a **copy** of the package with a stub
  // in place of the panel: the copy is the package, and the stub is a
  // program of this verification that behaves the way the owner described
  // (it goes out at once, or it never answers). The copy has a data root of
  // its own, so the records of the package that is running are not touched.
  const copyRoot = join(targetRoot, `MAEF 假看板 ${stamp}`);
  const copyBundle = join(copyRoot, "MAEF 假看板");
  const copyHome = join(copyRoot, "MAEF 假数据");
  const copyPanelPort = await freePort();
  copyTree(bundleDir, copyBundle);
  mkdirSync(copyHome, { recursive: true });
  writeFileSync(
    join(copyBundle, "app", "tools", "maef-web", "live-panel.mjs"),
    `
import http from "node:http";
const port = Number(process.argv[2]);
const mode = process.env.MAEF_STUB_PANEL_MODE || "ready";
if (mode === "exit") {
  process.exit(7);
}
if (mode === "hang") {
  setInterval(() => {}, 1000);
} else {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ panel: "maef-live-panel", instance: process.env.MAEF_PANEL_INSTANCE ?? null, pid: process.pid, port }));
  });
  server.listen(port, "127.0.0.1");
}
`,
    "utf8",
  );
  const runCopyEntry = (name, extraEnv = {}, options = {}) =>
    run("cmd.exe", ["/d", "/c", `call "${join(copyBundle, "bin", name)}"`], {
      env: {
        ...env,
        MAEF_HOME: copyHome,
        MAEF_PANEL_PORT: String(copyPanelPort),
        MAEF_WORKSPACE: join(copyRoot, "MAEF 假工作区"),
        ...extraEnv,
      },
      windowsVerbatimArguments: true,
      ...options,
    });

  const earlyExit = runCopyEntry("maef-panel.cmd", { MAEF_STUB_PANEL_MODE: "exit" }, { timeout: 120_000 });
  let earlyExitJson = null;
  try {
    earlyExitJson = JSON.parse(earlyExit.stdout);
  } catch {
    earlyExitJson = null;
  }
  const copyPanelRecord = join(copyHome, "core", "run", "maef-panel.pid");
  check(
    "V37",
    "a panel that goes out before it is ready is reported with the place of its log, and its record is cleaned up",
    earlyExit.code === 3 &&
      earlyExitJson?.status === "failed" &&
      String(earlyExitJson?.reason ?? "").includes("exited before it was ready") &&
      String(earlyExitJson?.reason ?? "").includes("panel.log") &&
      !existsSync(copyPanelRecord),
    `exit ${earlyExit.code}: ${earlyExitJson?.reason ?? earlyExit.stderr.trim()}; the record of the package is still there: ${existsSync(copyPanelRecord)}`,
    { panel: earlyExitJson, record_kept: existsSync(copyPanelRecord) },
  );

  const neverReady = runCopyEntry(
    "maef-panel.cmd",
    { MAEF_STUB_PANEL_MODE: "hang", MAEF_PANEL_START_TIMEOUT_MS: "3000" },
    { timeout: 120_000 },
  );
  let neverReadyJson = null;
  try {
    neverReadyJson = JSON.parse(neverReady.stdout);
  } catch {
    neverReadyJson = null;
  }
  check(
    "V38",
    "a panel that never becomes ready is reported with the place of its log, and its record is cleaned up",
    neverReady.code === 3 &&
      neverReadyJson?.status === "failed" &&
      String(neverReadyJson?.reason ?? "").includes("did not become ready") &&
      String(neverReadyJson?.reason ?? "").includes("panel.log") &&
      !existsSync(copyPanelRecord),
    `exit ${neverReady.code}: ${neverReadyJson?.reason ?? neverReady.stderr.trim()}; the record of the package is still there: ${existsSync(copyPanelRecord)}`,
    { panel: neverReadyJson, record_kept: existsSync(copyPanelRecord) },
  );
  // The panel of the copy is still running in the "never ready" case: it is
  // ended here, and only that one.
  try {
    process.kill(neverReadyJson?.pid);
  } catch {
    // The process may already be gone.
  }

  // ---- the full command line finds the Core of the package ------------------
  const discovery = JSON.parse(readFileSync(discoveryFile, "utf8"));
  const infoRun = runCli(["info"], {}, { timeout: 60_000 });
  let infoJson = null;
  try {
    infoJson = JSON.parse(infoRun.stdout);
  } catch {
    infoJson = null;
  }
  check(
    "V22",
    "the full command line of the package finds the same Core as its fixed entries",
    infoRun.code === 0 &&
      infoJson?.storeId === discovery.storeId &&
      infoJson?.executionEpoch === discovery.executionEpoch,
    `exit ${infoRun.code}: the command line says store ${infoJson?.storeId ?? "-"}, epoch ${infoJson?.executionEpoch ?? "-"}; the record of the Core says store ${discovery.storeId}, epoch ${discovery.executionEpoch}`,
    { info: infoJson },
  );

  // ---- the old place of the machine is not read any more -------------------
  const foreignHome = join(targetRoot, `MAEF 别的家目录 ${stamp}`);
  mkdirSync(join(foreignHome, ".maef", "run"), { recursive: true });
  writeFileSync(
    join(foreignHome, ".maef", "run", "core.json"),
    `${JSON.stringify(
      {
        storeId: "a-store-of-another-session",
        executionEpoch: "an-epoch-of-another-session",
        host: "127.0.0.1",
        port: 1,
        pid: 999999,
        startedAt: new Date().toISOString(),
        tokenFile: join(foreignHome, ".maef", "run", "core.token"),
        schemaVersion: 1,
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(join(foreignHome, ".maef", "run", "core.token"), "a-token-of-another-session\n");
  const infoForeign = runCli(["info"], { USERPROFILE: foreignHome, HOME: foreignHome }, { timeout: 60_000 });
  let infoForeignJson = null;
  try {
    infoForeignJson = JSON.parse(infoForeign.stdout);
  } catch {
    infoForeignJson = null;
  }
  check(
    "V23",
    "the full command line finds the Core of the package even when the old place of the machine holds the record of another session",
    infoForeign.code === 0 &&
      infoForeignJson?.storeId === discovery.storeId &&
      infoForeignJson?.executionEpoch === discovery.executionEpoch,
    `exit ${infoForeign.code}: the command line says store ${infoForeignJson?.storeId ?? "-"}, epoch ${infoForeignJson?.executionEpoch ?? "-"}; the record of the Core says store ${discovery.storeId}, epoch ${discovery.executionEpoch}`,
    { user_profile: foreignHome, info: infoForeignJson },
  );

  // ---- the materials of a round, without a model ---------------------------
  const projectDir = join(targetRoot, `MAEF 验证项目 ${stamp}`);
  mkdirSync(join(projectDir, ".sop"), { recursive: true });
  mkdirSync(join(projectDir, "src", "main"), { recursive: true });
  mkdirSync(join(projectDir, "src", "verify"), { recursive: true });
  writeFileSync(join(projectDir, "src", "main", "app.txt"), "the code of the verification project\n");
  writeFileSync(join(projectDir, "AGENTS.md"), "# the instructions of the verification project\n");
  writeFileSync(
    join(projectDir, ".sop", "tasks.json"),
    `${JSON.stringify(
      {
        version: "1.0.0",
        tasks: [
          {
            id: "VERIFY-001",
            title: "the round of the verification",
            status: "in_progress",
            ac_ids: ["AC-VERIFY-1", "AC-VERIFY-2"],
            round_acceptance_ac_ids: ["AC-VERIFY-1"],
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  const grantFile = join(targetRoot, `MAEF 验证授权 ${stamp}.json`);
  writeFileSync(
    grantFile,
    `${JSON.stringify(
      {
        profile_id: "verification-profile",
        schema_version: "0.1.0",
        title: "the standing grant of the verification",
        status: "approved",
        ceiling: {
          files: [".sop/tasks.json", "src/**"],
          commands: ["cmd /c echo build", "cmd /c echo verify"],
          network: [],
        },
        roles: {
          orchestrator: {
            read: [".sop/tasks.json"],
            write: [],
            commands: [],
            network: [],
          },
          builder: {
            read: ["src/**"],
            write: ["src/main/**"],
            commands: ["cmd /c echo build"],
            network: [],
          },
          guardian: {
            read: ["src/**"],
            write: ["src/verify/**"],
            commands: ["cmd /c echo verify"],
            network: [],
            verification_root: "src/verify",
            verification_commands: [
              {
                command: "cmd /c echo verify",
                output_paths: ["src/verify"],
                note: "a command of the verification that writes nothing",
              },
            ],
          },
        },
      },
      null,
      2,
    )}\n`,
  );
  // The three places of the round are three different places:
  //
  //   - the **installation** is the program of the package itself. It is
  //     read only: the round writes nothing into it, and a new release may
  //     replace it as a whole;
  //   - the **project** is the business the round works on;
  //   - the **runtime data root** is the place of the machine where the
  //     round lives: the materials, the ledger of the run, the data of the
  //     isolated instance, the evidence and the snapshots.
  //
  // The installation is the program of the package, so the round reads the
  // contract, the role assets and the templates from the package itself and
  // writes everything of the round into the runtime data root.
  const installRoot = join(bundleDir, "app");
  const runtimeRoot = dataHome;
  const projectRef = "verify";
  const runId = `verify-${stamp}`;
  const roundRoot = join(runtimeRoot, "projects", projectRef, "runs", runId);
  const packageRoot = join(roundRoot, "materials");
  const installBefore = inventory(installRoot);
  const instancePort = await freePort();
  const roundCorePort = await freePort();
  const packageArgs = [
    "work-loop",
    "package",
    "--profile",
    grantFile,
    "--run-id",
    runId,
    "--project-dir",
    projectDir,
    "--runtime-root",
    runtimeRoot,
    "--install-root",
    installRoot,
    "--project-ref",
    projectRef,
    "--instance-port",
    String(instancePort),
    "--core-port",
    String(roundCorePort),
    "--provider",
    "minimax-cn-coding-plan-go",
    "--model",
    "MiniMax-M2.7-highspeed",
    "--native-binary",
    opencodeBinary(),
    "--instruction-file",
    join(projectDir, "AGENTS.md"),
    "--task-ref",
    "VERIFY-001",
    "--accepted-dependency-exception",
    "the verification prepares the materials of a round and runs no round: no dependency exception is claimed",
  ];
  const packageRun = runCli(packageArgs, {}, { timeout: 180_000 });
  let packageJson = null;
  try {
    packageJson = JSON.parse(packageRun.stdout);
  } catch {
    packageJson = null;
  }
  const draftSpecFile = join(packageRoot, "spec", "round-spec.json");
  let draftSpec = null;
  try {
    draftSpec = JSON.parse(readFileSync(draftSpecFile, "utf8"));
  } catch {
    draftSpec = null;
  }
  const requestFile = join(targetRoot, `MAEF 验证请求 ${stamp}.md`);
  writeFileSync(
    requestFile,
    [
      "the verification prepares the materials of a round and starts no role",
      "",
      "## 要验清单",
      "",
      "- the materials of the round are written into the runtime data root of the machine, and the draft and the frozen spec are both there",
      "- the frozen spec names the card of the round and the acceptance entries of that card",
      "- the approval record of the owner is not created by the preparation alone",
    ].join("\n") + "\n",
  );
  const prepareRun = runCli(
    [
      "work-loop",
      "prepare",
      "--spec",
      draftSpecFile,
      "--request",
      requestFile,
      "--provider",
      "minimax-cn-coding-plan-go",
      "--model",
      "MiniMax-M2.7-highspeed",
      "--choice-source",
      "the verification of the release package",
    ],
    {},
    { timeout: 180_000 },
  );
  let prepareJson = null;
  try {
    prepareJson = JSON.parse(prepareRun.stdout);
  } catch {
    prepareJson = null;
  }
  const frozenSpecFile = join(packageRoot, "managed", "round-spec.json");
  const frozenConfigFile = join(packageRoot, "managed", "work-loop.config.json");
  let frozenSpec = null;
  let frozenConfig = null;
  try {
    frozenSpec = JSON.parse(readFileSync(frozenSpecFile, "utf8"));
  } catch {
    frozenSpec = null;
  }
  try {
    frozenConfig = JSON.parse(readFileSync(frozenConfigFile, "utf8"));
  } catch {
    frozenConfig = null;
  }
  const insideDataHome = (value) =>
    typeof value === "string" &&
    resolve(value).toLowerCase().startsWith(`${resolve(dataHome).toLowerCase()}\\`);
  check(
    "V24",
    "the materials of a round are prepared without a model, and the whole life of the round lands in the runtime data root of the machine",
    packageRun.code === 0 &&
      packageJson?.ok === true &&
      prepareRun.code === 0 &&
      prepareJson?.ok === true &&
      insideDataHome(draftSpec?.temp_root) &&
      insideDataHome(frozenSpec?.temp_root) &&
      frozenConfig?.task_card?.id === "VERIFY-001",
    `package exit ${packageRun.code}, prepare exit ${prepareRun.code}; the temporary directory of the draft is ${draftSpec?.temp_root ?? "-"}, of the frozen one ${frozenSpec?.temp_root ?? "-"}; the card of the round is ${frozenConfig?.task_card?.id ?? "-"}`,
    {
      package: packageJson?.ok ?? false,
      prepare: prepareJson?.ok ?? false,
      temp_root: draftSpec?.temp_root ?? null,
      card: frozenConfig?.task_card ?? null,
      acceptance: frozenConfig?.acceptance_ac_ids ?? null,
    },
  );

  // ---- the materials of a round are usable as they are written ---------------
  // Three things went wrong in the real rounds that used the released
  // package, and all three are checked here on the package itself:
  //
  //   - the package wrote an empty dependency exception, and the
  //     preparation then refused the round the package had just written;
  //   - the preparation refused without naming the field that was wrong;
  //   - the execution plan is one of the materials the digest covers, and
  //     the plan of a round whose plan is missing has to say so.
  const plainRunId = `${runId}-plain`;
  const plainRun = runCli(
    [
      "work-loop",
      "package",
      "--profile",
      grantFile,
      "--run-id",
      plainRunId,
      "--project-dir",
      projectDir,
      "--runtime-root",
      runtimeRoot,
      "--install-root",
      installRoot,
      "--project-ref",
      projectRef,
      "--instance-port",
      String(instancePort),
      "--core-port",
      String(roundCorePort),
      "--provider",
      "minimax-cn-coding-plan-go",
      "--model",
      "MiniMax-M2.7-highspeed",
      "--native-binary",
      opencodeBinary(),
      "--instruction-file",
      join(projectDir, "AGENTS.md"),
      "--task-ref",
      "VERIFY-001",
    ],
    {},
    { timeout: 180_000 },
  );
  let plainJson = null;
  try {
    plainJson = JSON.parse(plainRun.stdout);
  } catch {
    plainJson = null;
  }
  const plainSpecFile = join(runtimeRoot, "projects", projectRef, "runs", plainRunId, "materials", "spec", "round-spec.json");
  let plainSpec = null;
  try {
    plainSpec = JSON.parse(readFileSync(plainSpecFile, "utf8"));
  } catch {
    plainSpec = null;
  }
  const plainPrepare = runCli(
    [
      "work-loop",
      "prepare",
      "--spec",
      plainSpecFile,
      "--request",
      requestFile,
      "--provider",
      "minimax-cn-coding-plan-go",
      "--model",
      "MiniMax-M2.7-highspeed",
      "--choice-source",
      "the verification of the release package",
    ],
    {},
    { timeout: 180_000 },
  );
  let plainPrepareJson = null;
  try {
    plainPrepareJson = JSON.parse(plainPrepare.stdout);
  } catch {
    plainPrepareJson = null;
  }
  check(
    "V47",
    "the package writes a dependency exception that the contract of the round accepts, and the preparation of that round succeeds",
    plainRun.code === 0 &&
      plainJson?.ok === true &&
      typeof plainSpec?.accepted_dependency_exception === "string" &&
      plainSpec.accepted_dependency_exception.length > 0 &&
      plainPrepare.code === 0 &&
      plainPrepareJson?.ok === true,
    `package exit ${plainRun.code}, prepare exit ${plainPrepare.code}; the dependency exception of the round is "${plainSpec?.accepted_dependency_exception ?? "-"}"`,
    {
      package: plainJson?.ok ?? false,
      prepare: plainPrepareJson?.ok ?? false,
      accepted_dependency_exception: plainSpec?.accepted_dependency_exception ?? null,
    },
  );

  const brokenSpecFile = join(targetRoot, `MAEF 验证规格 ${stamp}.json`);
  writeFileSync(
    brokenSpecFile,
    JSON.stringify({ ...(plainSpec ?? {}), accepted_dependency_exception: "" }, null, 2),
    "utf8",
  );
  const brokenPrepare = runCli(
    [
      "work-loop",
      "prepare",
      "--spec",
      brokenSpecFile,
      "--request",
      requestFile,
      "--provider",
      "minimax-cn-coding-plan-go",
      "--model",
      "MiniMax-M2.7-highspeed",
      "--choice-source",
      "the verification of the release package",
    ],
    {},
    { timeout: 180_000 },
  );
  let brokenPrepareJson = null;
  try {
    brokenPrepareJson = JSON.parse(brokenPrepare.stdout);
  } catch {
    brokenPrepareJson = null;
  }
  check(
    "V48",
    "a preparation that is refused names the field of the round that has to be fixed",
    brokenPrepare.code === 3 &&
      brokenPrepareJson?.ok === false &&
      typeof brokenPrepareJson?.reason === "string" &&
      brokenPrepareJson.reason.includes("accepted_dependency_exception"),
    `prepare exit ${brokenPrepare.code}; the reason is "${brokenPrepareJson?.reason ?? "-"}"`,
    { reason: brokenPrepareJson?.reason ?? null },
  );

  const planWithoutPlan = runCli(
    ["work-loop", "plan", "--spec", draftSpecFile, "--approval", join(targetRoot, "no-approval.json")],
    {},
    { timeout: 180_000 },
  );
  let planWithoutPlanJson = null;
  try {
    planWithoutPlanJson = JSON.parse(planWithoutPlan.stdout);
  } catch {
    planWithoutPlanJson = null;
  }
  const planProblems = Array.isArray(planWithoutPlanJson?.problems) ? planWithoutPlanJson.problems.join("; ") : "";
  check(
    "V49",
    "the plan of a round whose execution plan is not written yet says which file is missing",
    planWithoutPlan.code === 3 &&
      planProblems.includes("the materials of the round are missing") &&
      planProblems.includes(`${runId}-execution-plan.md`),
    `plan exit ${planWithoutPlan.code}; the problems are "${planProblems.slice(0, 200)}"`,
    { missing_materials: planWithoutPlanJson?.missing_materials ?? null },
  );

  // ---- the plan says what the start would refuse, before the start --------
  // The configuration of a round is read by the work loop when the round
  // starts. A configuration that names a verification command with an
  // output path inside the project as an absolute path is refused there —
  // after the isolated instance and the Core are already running. The plan
  // has to say the same thing before an attempt of the round is spent.
  const reviewerGrantFile = join(targetRoot, `MAEF 验证授权越界 ${stamp}.json`);
  const reviewerProfile = JSON.parse(readFileSync(grantFile, "utf8"));
  reviewerProfile.roles.guardian.verification_commands = [
    {
      command: "cmd /c echo verify",
      output_paths: [join(projectDir, "src", "verify", "verify.log").split("\\").join("/")],
      note: "a command of the verification that writes an absolute path inside the project",
    },
  ];
  writeFileSync(reviewerGrantFile, `${JSON.stringify(reviewerProfile, null, 2)}\n`, "utf8");
  const reviewerRunId = `${runId}-broken-reviewer`;
  const reviewerPackage = runCli(
    [
      "work-loop",
      "package",
      "--profile",
      reviewerGrantFile,
      "--run-id",
      reviewerRunId,
      "--project-dir",
      projectDir,
      "--runtime-root",
      runtimeRoot,
      "--install-root",
      installRoot,
      "--project-ref",
      projectRef,
      "--instance-port",
      String(instancePort),
      "--core-port",
      String(roundCorePort),
      "--provider",
      "minimax-cn-coding-plan-go",
      "--model",
      "MiniMax-M2.7-highspeed",
      "--native-binary",
      opencodeBinary(),
      "--instruction-file",
      join(projectDir, "AGENTS.md"),
      "--task-ref",
      "VERIFY-001",
      "--accepted-dependency-exception",
      "the verification prepares the materials of a round and runs no round: no dependency exception is claimed",
    ],
    {},
    { timeout: 180_000 },
  );
  const reviewerRoot = join(runtimeRoot, "projects", projectRef, "runs", reviewerRunId, "materials");
  const reviewerPrepare = runCli(
    [
      "work-loop",
      "prepare",
      "--spec",
      join(reviewerRoot, "spec", "round-spec.json"),
      "--request",
      requestFile,
      "--provider",
      "minimax-cn-coding-plan-go",
      "--model",
      "MiniMax-M2.7-highspeed",
      "--choice-source",
      "the verification of the release package",
    ],
    {},
    { timeout: 180_000 },
  );
  const reviewerPlan = runCli(
    [
      "work-loop",
      "plan",
      "--spec",
      join(reviewerRoot, "managed", "round-spec.json"),
      "--approval",
      join(targetRoot, "no-approval.json"),
    ],
    {},
    { timeout: 180_000 },
  );
  let reviewerPlanJson = null;
  try {
    reviewerPlanJson = JSON.parse(reviewerPlan.stdout);
  } catch {
    reviewerPlanJson = null;
  }
  const reviewerProblems = Array.isArray(reviewerPlanJson?.problems) ? reviewerPlanJson.problems.join("; ") : "";
  check(
    "V50",
    "the plan refuses a configuration whose reviewer writes an absolute path into the project, before an attempt of the round is spent",
    reviewerPackage.code === 0 &&
      reviewerPrepare.code === 0 &&
      reviewerPlan.code === 3 &&
      reviewerProblems.includes("output path inside the project as an absolute path") &&
      reviewerProblems.includes("verify.log"),
    `package exit ${reviewerPackage.code}, prepare exit ${reviewerPrepare.code}, plan exit ${reviewerPlan.code}; the problems are "${reviewerProblems.slice(0, 200)}"`,
    { problems: reviewerPlanJson?.problems ?? null },
  );

  // ---- the installation is read only -----------------------------------------
  // The program of MAEF is the installation. A round reads the contract, the
  // role assets and the templates from it, and writes nothing into it: the
  // installation of one release may be replaced as a whole by the next one.
  const installAfter = inventory(installRoot);
  const installChanged = [];
  const installBeforeByPath = new Map(installBefore.map((file) => [file.path, file.sha256]));
  for (const file of installAfter) {
    const before = installBeforeByPath.get(file.path);
    if (before === undefined) installChanged.push(`added ${file.path}`);
    else if (before !== file.sha256) installChanged.push(`changed ${file.path}`);
    installBeforeByPath.delete(file.path);
  }
  for (const path of installBeforeByPath.keys()) installChanged.push(`removed ${path}`);
  check(
    "V44",
    "the installation directory does not change while the round is prepared: the program of MAEF is read only",
    installChanged.length === 0,
    installChanged.length === 0
      ? `the installation holds ${installAfter.length} files, and every one of them is the one it was`
      : installChanged.slice(0, 5).join(", "),
    { files_before: installBefore.length, files_after: installAfter.length, changed: installChanged.slice(0, 10) },
  );

  // ---- every artifact of the round is in the runtime data root --------------
  const artifactPaths = {
    temp_root: frozenSpec?.temp_root,
    evidence_dir: frozenSpec?.evidence_dir,
    instance_data_dir: frozenSpec?.instance_data_dir,
    attempt_ledger: frozenSpec?.attempt_ledger,
    config: frozenSpec?.materials?.config,
    plan: frozenSpec?.materials?.plan,
    task_input: frozenSpec?.materials?.task_input,
  };
  const artifactsOutside = Object.entries(artifactPaths)
    .filter(([, value]) => !insideDataHome(value))
    .map(([name, value]) => `${name}=${value}`);
  const artifactsInProject = Object.entries(artifactPaths)
    .filter(([, value]) =>
      typeof value === "string" &&
      resolve(value).toLowerCase().startsWith(`${resolve(projectDir).toLowerCase()}\\`))
    .map(([name, value]) => `${name}=${value}`);
  const artifactsInInstall = Object.entries(artifactPaths)
    .filter(([, value]) =>
      typeof value === "string" &&
      resolve(value).toLowerCase().startsWith(`${resolve(installRoot).toLowerCase()}\\`))
    .map(([name, value]) => `${name}=${value}`);
  check(
    "V45",
    "every artifact of the round lands in the runtime data root, and not one byte of it lands in the project of the business or in the installation",
    artifactsOutside.length === 0 && artifactsInProject.length === 0 && artifactsInInstall.length === 0,
    artifactsOutside.length + artifactsInProject.length + artifactsInInstall.length === 0
      ? `the materials, the ledger, the evidence and the instance of the round are all under ${runtimeRoot}`
      : [...artifactsOutside, ...artifactsInProject, ...artifactsInInstall].slice(0, 5).join(", "),
    {
      runtime_root: runtimeRoot,
      artifacts: artifactPaths,
      outside: artifactsOutside,
      in_project: artifactsInProject,
      in_installation: artifactsInInstall,
    },
  );

  // ---- the id of the round is in the path of the round exactly once ----------
  const relativeRound = resolve(roundRoot).slice(resolve(runtimeRoot).length + 1).split(/[\\/]/);
  const namedOnce = relativeRound.filter((part) => part === runId).length === 1;
  const relativeTemp = typeof frozenSpec?.temp_root === "string"
    ? resolve(frozenSpec.temp_root).slice(resolve(runtimeRoot).length + 1).split(/[\\/]/)
    : [];
  const tempNamedOnce = relativeTemp.filter((part) => part === runId).length === 1;
  check(
    "V46",
    "the id of the round is written into the path of the round exactly once",
    namedOnce && tempNamedOnce,
    `the path of the round is ${relativeRound.join("/")}; the id of the round appears ${relativeRound.filter((part) => part === runId).length} time(s) in it and ${relativeTemp.filter((part) => part === runId).length} time(s) in the path of the round as the spec names it`,
    { round_root: roundRoot, relative: relativeRound.join("/"), temp_root: frozenSpec?.temp_root ?? null },
  );

  // ---- a runtime data root that already names the round --------------------
  // The id of the round is written into the path of the round exactly once.
  // A base directory that already carries the id is refused instead of
  // being appended a second time: the path of a round is read by a human.
  const refusedId = `${runId}-twice`;
  const refusedRoot = join(runtimeRoot, "projects", projectRef, "runs", refusedId);
  const refusedRun = run(
    process.execPath,
    [
      join(bundleDir, "app", "packages", "maef-cli", "dist", "cli.js"),
      "work-loop",
      "package",
      "--profile",
      grantFile,
      "--run-id",
      refusedId,
      "--project-dir",
      projectDir,
      "--runtime-root",
      join(runtimeRoot, refusedId),
      "--install-root",
      installRoot,
      "--project-ref",
      projectRef,
      "--instance-port",
      String(instancePort),
      "--core-port",
      String(roundCorePort),
      "--provider",
      "minimax-cn-coding-plan-go",
      "--model",
      "MiniMax-M2.7-highspeed",
      "--native-binary",
      opencodeBinary(),
      "--instruction-file",
      join(projectDir, "AGENTS.md"),
      "--task-ref",
      "VERIFY-001",
      "--accepted-dependency-exception",
      "the verification refuses the round and writes nothing",
    ],
    { timeout: 180_000, env: { ...process.env, MAEF_FRAMEWORK_INTERNAL: "1" } },
  );
  let refusedJson = null;
  try {
    refusedJson = JSON.parse(refusedRun.stdout);
  } catch {
    refusedJson = null;
  }
  check(
    "V25",
    "a runtime data root that already names the round is refused before anything is written",
    refusedRun.code === 3 &&
      refusedJson?.ok === false &&
      String(refusedJson?.problem ?? "").includes("already names the round") &&
      !existsSync(refusedRoot),
    `exit ${refusedRun.code}: ${refusedJson?.problem ?? refusedRun.stderr.trim()}; the directory of the round exists: ${existsSync(refusedRoot)}`,
    { problem: refusedJson?.problem ?? null, directory_created: existsSync(refusedRoot) },
  );

  // ---- the compiled program names no directory of a user -------------------
  const compiledRoot = join(bundleDir, "app", "packages");
  const compiledHits = [];
  for (const needle of ["C:/Users/", "C:\\Users\\", "F:/projects/", "F:\\projects\\", "maef-trial"]) {
    for (const hit of filesHolding(compiledRoot, needle)) compiledHits.push(hit);
  }
  check(
    "V26",
    "the compiled program of the package names no directory of a user and no directory of the laboratory",
    compiledHits.length === 0,
    compiledHits.length === 0 ? "no hit" : compiledHits.slice(0, 5).join(", "),
    { hits: [...new Set(compiledHits)].slice(0, 10).map((hit) => hit.slice(bundleDir.length + 1)) },
  );

  // ---- the diagnosis tells a plain service from an OpenCode backend -------
  const plainService = await startPlainHttpService();
  const doctorPlain = runEntryAs("maef-doctor.cmd", { MAEF_OPENCODE_URL: `http://127.0.0.1:${plainService.port}` }, { timeout: 120_000 });
  let doctorPlainJson = null;
  try {
    doctorPlainJson = JSON.parse(doctorPlain.stdout);
  } catch {
    doctorPlainJson = null;
  }
  await plainService.close();
  check(
    "V27",
    "the diagnosis refuses a service that is not an OpenCode backend",
    doctorPlain.code === 3 &&
      doctorPlainJson?.ok === false &&
      doctorPlainJson?.opencode?.ok === false &&
      // The service answered, and the answer was refused on its content:
      // the diagnosis must tell a service that is not an OpenCode backend
      // apart from a service that does not answer at all.
      doctorPlainJson?.opencode?.reachable === true,
    `exit ${doctorPlain.code}: ${(doctorPlainJson?.problems ?? [doctorPlain.stderr.trim()]).join("; ")}; the service answered: ${doctorPlainJson?.opencode?.reachable === true}; the reason: ${doctorPlainJson?.opencode?.reason ?? "-"}`,
    { opencode: doctorPlainJson?.opencode ?? null, problems: doctorPlainJson?.problems ?? null },
  );

  // ---- the diagnosis refuses a redirect, and never asks where it leads -----
  // The two services below belong to this verification. The first one
  // answers with a redirect; the second one is the place the redirect points
  // at. The read-only diagnosis of the package has to refuse the redirect,
  // and the second service must not be asked anything at all: the check of
  // the address of the machine holds for the address that was asked, and a
  // redirect would take it somewhere else.
  const redirectTargetPort = await freePort();
  const redirectTarget = await startCountingService(redirectTargetPort, { dir: targetRoot });
  const redirectorPort = await freePort();
  const redirector = await startCountingService(redirectorPort, {
    dir: targetRoot,
    redirectTo: `http://127.0.0.1:${redirectTargetPort}/`,
  });
  const doctorRedirect = runEntryAs(
    "maef-doctor.cmd",
    { MAEF_OPENCODE_URL: `http://127.0.0.1:${redirectorPort}` },
    { timeout: 120_000 },
  );
  let doctorRedirectJson = null;
  try {
    doctorRedirectJson = JSON.parse(doctorRedirect.stdout);
  } catch {
    doctorRedirectJson = null;
  }
  redirector.close();
  redirectTarget.close();
  const redirectTargetRequests = redirectTarget.requests();
  check(
    "V43",
    "the diagnosis refuses a service that redirects, and the place of the redirect is never asked",
    doctorRedirect.code === 3 &&
      doctorRedirectJson?.ok === false &&
      doctorRedirectJson?.opencode?.ok === false &&
      doctorRedirectJson?.opencode?.reachable === true &&
      String(doctorRedirectJson?.opencode?.reason ?? "").includes("redirect") &&
      redirectTargetRequests === 0,
    `exit ${doctorRedirect.code}: ${(doctorRedirectJson?.problems ?? [doctorRedirect.stderr.trim()]).join("; ")}; the reason: ${doctorRedirectJson?.opencode?.reason ?? "-"}; the service behind the redirect got ${redirectTargetRequests} requests`,
    {
      opencode: doctorRedirectJson?.opencode ?? null,
      requests_to_the_service_behind_the_redirect: redirectTargetRequests,
    },
  );

  // ---- the daily service of the machine is untouched ----------------------
  // (its state was read before the package ran; it is read again below)

  // ---- the stop -----------------------------------------------------------
  const stopped = runEntry("maef-stop.cmd", { timeout: 120_000 });
  let stoppedJson = null;
  try {
    stoppedJson = JSON.parse(stopped.stdout);
  } catch {
    stoppedJson = null;
  }
  check(
    "V14",
    "the Core of the package stops",
    stopped.code === 0 && stoppedJson?.core?.stopped === true,
    `exit ${stopped.code}: ${stopped.stdout.trim() || stopped.stderr.trim()}`,
    { stop: stoppedJson },
  );
  check(
    "V39",
    "the unified stop stops the Core and the web panel together",
    stopped.code === 0 &&
      stoppedJson?.stopped === true &&
      stoppedJson?.core?.stopped === true &&
      stoppedJson?.panel?.stopped === true,
    `exit ${stopped.code}: the Core stopped: ${stoppedJson?.core?.stopped === true}; the panel stopped: ${stoppedJson?.panel?.stopped === true}`,
    { stop: stoppedJson },
  );

  const corePid = startJson?.core?.pid ?? null;
  const coreAlive = corePid ? (() => {
    try {
      process.kill(corePid, 0);
      return true;
    } catch {
      return false;
    }
  })() : false;
  check("V15", "no process of the package is left behind", !coreAlive, coreAlive ? `the process ${corePid} is still alive` : "the Core is gone");

  const leftovers = nodeProcesses().filter((entry) => String(entry.CommandLine ?? "").includes(bundleDir));
  check(
    "V16",
    "no node process of the package is left behind",
    leftovers.length === 0,
    leftovers.length === 0 ? "no process of the package" : JSON.stringify(leftovers.slice(0, 5)),
    { leftovers: leftovers.slice(0, 10) },
  );
  check(
    "V17",
    "the discovery record of the stopped Core is gone",
    // The Core removes its own record while it goes out; the check waits
    // for that, because a record that is still there a moment later is
    // not the same as a record that stays.
    await waitFor(async () => !existsSync(discoveryFile), 15_000),
    discoveryFile,
  );

  // ---- a stale record must not end an unrelated process -------------------
  // The operating system gives the number of a process that is gone to
  // another process later. A record of the package that is older than the
  // process it names therefore names a process of somebody else, and a stop
  // that believes the record would end that other process.
  //
  // The records below are **complete**: they name the program of the
  // package, its arguments, and the real start moment of the stranger. The
  // only thing that is wrong with them is the process they name, so the
  // refusal has to come from the rule that reads the command line of the
  // process, and not from a gap in the record.
  const sentinel = startSentinel();
  await waitFor(async () => processAlive(sentinel.pid), 15_000);
  const sentinelToken = startTokenOf(sentinel.pid);
  const staleCorePidFile = join(dataHome, "core", "run", "maef-core.pid");
  writeFileSync(
    staleCorePidFile,
    `${JSON.stringify(
      {
        pid: sentinel.pid,
        started_at: sentinelToken ?? new Date(Date.now() - 7_200_000).toISOString(),
        start_token: sentinelToken ?? `ticks:${Date.now()}`,
        entry: join(bundleDir, "app", "packages", "maef-cli", "dist", "cli.js"),
        args: ["core", "start", "--data-dir", join(dataHome, "core", "data"), "--run-dir", join(dataHome, "core", "run")],
        log: "the record of an earlier session",
      },
      null,
      2,
    )}\n`,
  );
  const staleStop = runEntry("maef-stop.cmd", { timeout: 180_000 });
  let staleStopJson = null;
  try {
    staleStopJson = JSON.parse(staleStop.stdout);
  } catch {
    staleStopJson = null;
  }
  const sentinelAfterStop = processAlive(sentinel.pid);
  check(
    "V28",
    "a stale record of the Core does not end an unrelated process",
    typeof staleStopJson?.core?.refused === "string" &&
      staleStopJson.core.refused !== "" &&
      sentinelAfterStop,
    `exit ${staleStop.code}: ${staleStopJson?.core?.refused ?? staleStop.stdout.trim()}; the unrelated process ${sentinel.pid} is alive: ${sentinelAfterStop}`,
    {
      refused: staleStopJson?.core?.refused ?? null,
      unrelated_process: sentinel.pid,
      alive: sentinelAfterStop,
    },
  );
  rmSync(staleCorePidFile, { force: true });

  const stalePanelPidFile = join(dataHome, "core", "run", "maef-panel.pid");
  writeFileSync(
    stalePanelPidFile,
    `${JSON.stringify(
      {
        pid: sentinel.pid,
        started_at: sentinelToken ?? new Date(Date.now() - 7_200_000).toISOString(),
        start_token: sentinelToken ?? `ticks:${Date.now()}`,
        entry: join(bundleDir, "app", "tools", "maef-web", "live-panel.mjs"),
        args: [String(panelPort)],
        url: `http://127.0.0.1:${panelPort}`,
        log: "the record of an earlier session",
      },
      null,
      2,
    )}\n`,
  );
  const stalePanelStop = runEntry("maef-panel-stop.cmd", { timeout: 120_000 });
  let stalePanelJson = null;
  try {
    stalePanelJson = JSON.parse(stalePanelStop.stdout);
  } catch {
    stalePanelJson = null;
  }
  const sentinelAfterPanelStop = processAlive(sentinel.pid);
  check(
    "V29",
    "a stale record of the panel does not end an unrelated process, and the record is kept",
    typeof stalePanelJson?.refused === "string" &&
      stalePanelJson.refused !== "" &&
      sentinelAfterPanelStop &&
      existsSync(stalePanelPidFile),
    `exit ${stalePanelStop.code}: ${stalePanelJson?.refused ?? stalePanelStop.stdout.trim()}; the unrelated process ${sentinel.pid} is alive: ${sentinelAfterPanelStop}; the record is still there: ${existsSync(stalePanelPidFile)}`,
    {
      refused: stalePanelJson?.refused ?? null,
      unrelated_process: sentinel.pid,
      alive: sentinelAfterPanelStop,
      record_kept: existsSync(stalePanelPidFile),
    },
  );
  rmSync(stalePanelPidFile, { force: true });

  // ---- the other counter-examples of the ownership ------------------------
  // The three cases below are the ones the owner named. Every one of them
  // has to be a **refusal**: the process of somebody else stays alive, and
  // the record is kept.
  //
  //   - another instance of the same program: the same program, the same
  //     arguments, but another run of it. The operating system says when
  //     that one started, and the moment is not the recorded one;
  //   - a path that appears only in the arguments of another program: the
  //     path of the program of the package is mentioned by a program that
  //     runs something else;
  //   - a record without a start time: a record that proves nothing.
  const copyPanelStarted = runCopyEntry("maef-panel.cmd", { MAEF_STUB_PANEL_MODE: "ready" }, { timeout: 120_000 });
  let copyPanelJson = null;
  try {
    copyPanelJson = JSON.parse(copyPanelStarted.stdout);
  } catch {
    copyPanelJson = null;
  }
  const copyPanelEntry = join(copyBundle, "app", "tools", "maef-web", "live-panel.mjs");
  let copyRecord = null;
  try {
    copyRecord = JSON.parse(readFileSync(copyPanelRecord, "utf8"));
  } catch {
    copyRecord = null;
  }
  const otherInstanceToken = copyRecord?.started_at
    ? new Date(Date.parse(copyRecord.started_at) + 3_600_000).toISOString()
    : "a-moment-of-another-run";
  writeFileSync(
    copyPanelRecord,
    `${JSON.stringify({ ...(copyRecord ?? {}), start_token: otherInstanceToken }, null, 2)}\n`,
    "utf8",
  );
  const otherInstanceStop = runCopyEntry("maef-panel-stop.cmd", {}, { timeout: 120_000 });
  let otherInstanceJson = null;
  try {
    otherInstanceJson = JSON.parse(otherInstanceStop.stdout);
  } catch {
    otherInstanceJson = null;
  }
  const otherInstanceAlive = copyPanelJson?.pid ? processAlive(copyPanelJson.pid) : false;
  check(
    "V40",
    "another instance of the same program is not ended, and the record is kept",
    otherInstanceStop.code === 3 &&
      typeof otherInstanceJson?.refused === "string" &&
      otherInstanceJson.refused !== "" &&
      otherInstanceAlive &&
      existsSync(copyPanelRecord),
    `exit ${otherInstanceStop.code}: ${otherInstanceJson?.refused ?? otherInstanceStop.stdout.trim()}; the panel of the package is alive: ${otherInstanceAlive}; the record is still there: ${existsSync(copyPanelRecord)}`,
    {
      refused: otherInstanceJson?.refused ?? null,
      the_panel_is_alive: otherInstanceAlive,
      record_kept: existsSync(copyPanelRecord),
    },
  );

  // A stranger that mentions the path of the program of the package only in
  // its arguments.
  const mentioner = startSentinelMentioning(copyPanelEntry);
  await waitFor(async () => processAlive(mentioner.pid), 15_000);
  const mentionerToken = startTokenOf(mentioner.pid);
  writeFileSync(
    copyPanelRecord,
    `${JSON.stringify(
      {
        pid: mentioner.pid,
        started_at: mentionerToken ?? new Date().toISOString(),
        start_token: mentionerToken ?? `ticks:${Date.now()}`,
        entry: copyPanelEntry,
        args: [String(copyPanelPort)],
        log: "a record of a session that is gone",
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  const mentionerStop = runCopyEntry("maef-panel-stop.cmd", {}, { timeout: 120_000 });
  let mentionerJson = null;
  try {
    mentionerJson = JSON.parse(mentionerStop.stdout);
  } catch {
    mentionerJson = null;
  }
  const mentionerAlive = processAlive(mentioner.pid);
  check(
    "V41",
    "a path that appears only in the arguments of another program does not make that program ours",
    mentionerStop.code === 3 &&
      typeof mentionerJson?.refused === "string" &&
      mentionerJson.refused !== "" &&
      mentionerAlive,
    `exit ${mentionerStop.code}: ${mentionerJson?.refused ?? mentionerStop.stdout.trim()}; the other program ${mentioner.pid} is alive: ${mentionerAlive}`,
    { refused: mentionerJson?.refused ?? null, unrelated_process: mentioner.pid, alive: mentionerAlive },
  );

  // A record without a start time proves nothing.
  writeFileSync(
    copyPanelRecord,
    `${JSON.stringify(
      {
        pid: mentioner.pid,
        start_token: mentionerToken ?? `ticks:${Date.now()}`,
        entry: copyPanelEntry,
        args: [String(copyPanelPort)],
        log: "a record without a start time",
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  const noTimeStop = runCopyEntry("maef-panel-stop.cmd", {}, { timeout: 120_000 });
  let noTimeJson = null;
  try {
    noTimeJson = JSON.parse(noTimeStop.stdout);
  } catch {
    noTimeJson = null;
  }
  const noTimeAlive = processAlive(mentioner.pid);
  check(
    "V42",
    "a record without a start time ends nothing, and is kept",
    noTimeStop.code === 3 &&
      typeof noTimeJson?.refused === "string" &&
      noTimeJson.refused !== "" &&
      noTimeAlive &&
      existsSync(copyPanelRecord),
    `exit ${noTimeStop.code}: ${noTimeJson?.refused ?? noTimeStop.stdout.trim()}; the other program ${mentioner.pid} is alive: ${noTimeAlive}; the record is still there: ${existsSync(copyPanelRecord)}`,
    {
      refused: noTimeJson?.refused ?? null,
      unrelated_process: mentioner.pid,
      alive: noTimeAlive,
      record_kept: existsSync(copyPanelRecord),
    },
  );
  // The panel of the copy is ended here, and only that one.
  try {
    process.kill(copyPanelJson?.pid);
  } catch {
    // The process may already be gone.
  }
  try {
    process.kill(sentinel.pid);
  } catch {
    // The sentinel may already be gone.
  }

  // ---- the isolated backend stops ----------------------------------------
  try {
    process.kill(instance.pid);
  } catch {
    // The instance may already be gone.
  }
  const instanceDown = await waitFor(async () => listeners(port).length === 0, 30_000);
  check("V18", "the isolated OpenCode backend stops and frees its port", instanceDown, `port ${port}`);

  const dailyAfter = listeners(dailyPort);
  check(
    "V19",
    "the daily OpenCode service of the machine was not touched",
    JSON.stringify(dailyBefore) === JSON.stringify(dailyAfter),
    `port ${dailyPort}: before ${JSON.stringify(dailyBefore)}, after ${JSON.stringify(dailyAfter)}`,
  );

  const labAfter = snapshot(labDirectory, liveRuns);
  const labDifference = snapshotDifference(labBefore, labAfter);
  const labUntouched =
    labBefore.exists === labAfter.exists &&
    labBefore.files === labAfter.files &&
    labBefore.digest === labAfter.digest;
  check(
    "V20",
    "the laboratory directory of the development machine was not touched",
    labUntouched,
    `${labDirectory}: before ${labBefore.files} files, after ${labAfter.files} files; added ${labDifference.added.length}, removed ${labDifference.removed.length}, changed ${labDifference.changed.length}; the runs of the live service of the machine that are left out: ${[...liveRuns].join(", ") || "none"}`,
    {
      live_runs_left_out: [...liveRuns],
      added: labDifference.added.slice(0, 10),
      removed: labDifference.removed.slice(0, 10),
      changed: labDifference.changed.slice(0, 10),
    },
  );

  // ---- the package holds nothing new and nothing changed ------------------
  const finalInventory = inventory(bundleDir);
  const finalAdded = finalInventory.filter((file) => !before.some((old) => old.path === file.path));
  const finalChanged = finalInventory.filter(
    (file) => before.some((old) => old.path === file.path && old.sha256 !== file.sha256),
  );
  check(
    "V30",
    "the package directory holds nothing new and nothing changed after the whole run",
    finalAdded.length === 0 && finalChanged.length === 0,
    `${finalAdded.length} new files, ${finalChanged.length} changed files inside the package`,
    {
      added: finalAdded.map((f) => f.path).slice(0, 10),
      changed: finalChanged.map((f) => f.path).slice(0, 10),
    },
  );

  const failed = checks.filter((entry) => !entry.ok);
  const report = {
    package: zip,
    package_sha256: sha256(readFileSync(zip)),
    package_content_digest: packageHash,
    extracted_to: extractDir,
    data_home: dataHome,
    workspace,
    checks,
    passed: checks.length - failed.length,
    failed: failed.length,
    result: failed.length === 0 ? "pass" : "fail",
    verified_at: new Date().toISOString(),
  };
  const reportFile = join(releaseDir, `verification-${stamp}.json`);
  mkdirSync(dirname(reportFile), { recursive: true });
  writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  if (!args.keep) {
    rmSync(extractDir, { recursive: true, force: true });
  }

  process.stdout.write(`\n${report.result.toUpperCase()}: ${report.passed}/${checks.length} checks passed\n`);
  process.stdout.write(`the report: ${reportFile}\n`);
  process.stdout.write(`the unpacked package: ${extractDir}\n`);
  return report.result === "pass" ? 0 : 3;
}

function writeFileSyncSafeRemoved() {
  // (the helper of an earlier draft is gone; the report is written directly)
}

main().catch((error) => {
  process.stderr.write(`the verification failed: ${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
