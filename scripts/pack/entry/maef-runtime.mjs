#!/usr/bin/env node
/**
 * The fixed entries of the MAEF release package (Windows x64, internal test).
 *
 * The package has one program, one data directory and one business
 * workspace, and they live in three different places:
 *
 *   - the **program** is the directory of this package. It is read only:
 *     nothing of a run is written into it;
 *   - the **runtime data root** (`MAEF_HOME`, `%LOCALAPPDATA%\MAEF` by
 *     default) is the place of the machine where the rounds live: the
 *     state of the machine under `core/`, and the life of every round
 *     under `projects/<project ref>/runs/<run id>/`;
 *   - the **business workspace** (the projects the roles work on) lives
 *     under `MAEF_WORKSPACE` (`%USERPROFILE%\MAEF-Workspace` by default).
 *
 * Nothing of the machine of the person who built the package is written
 * down here: every path is either derived from the place of this file or
 * from an environment variable of the person who runs the package.
 *
 * The entries:
 *
 *   doctor      the diagnosis: what is there, what is missing, what the
 *               OpenCode backend answers;
 *   status      the state of the Core and of the web panel (read only);
 *   start       the unified start: the Core first, then the web panel,
 *               each one confirmed before the next one begins;
 *   stop        the unified stop: the Core and the web panel of this data
 *               root, and nothing else;
 *   panel       the start of the web panel alone (for troubleshooting);
 *   panel-stop  the stop of the web panel alone (for troubleshooting);
 *   panel-open  the web panel in the browser of the person;
 *   cli         every other command of `maef`, unchanged.
 *
 * The stop never touches a process of the person who runs the package: the
 * Core is stopped through the authenticated stop of the Core itself, and a
 * process is ended by number only when this package can **prove** that the
 * process is its own. A proof has three parts, and all three have to hold:
 *
 *   1. the operating system has to say **when** the process started, and
 *      that moment has to be the moment this package recorded when it
 *      started the process (not a moment that is merely nearby);
 *   2. the command line of the process has to be **the command line this
 *      package used**, argument by argument, and the program of the
 *      package has to be the entry of it (a path that only appears
 *      somewhere in the arguments of another program is not an entry);
 *   3. the record has to be complete and readable: a record without a
 *      start time, with an impossible start time, or without the identity
 *      of the operating system is a refusal, never a kill.
 */

import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const HERE = dirname(fileURLToPath(import.meta.url));
/** The program directory of the package (`app`). */
const APP = resolve(HERE, "..", "..");
/** The root of the package (the install directory). */
const BUNDLE = resolve(APP, "..");
const CLI = join(APP, "packages", "maef-cli", "dist", "cli.js");
const PANEL = join(APP, "tools", "maef-web", "live-panel.mjs");

/**
 * The runtime data root of the machine.
 *
 * `MAEF_HOME` (`%LOCALAPPDATA%\MAEF` by default) is the place where the
 * machine keeps what it produced. It has two parts:
 *
 *   - `core/` is the state of the machine itself: the database and the
 *     configuration of the Core, the leases and the ledgers, and the logs
 *     of the Core and of the web panel;
 *   - `projects/<project ref>/runs/<run id>/` is the life of every round:
 *     the materials, the ledger of the run, the data of the isolated
 *     instance, the evidence, the snapshots and the logs.
 *
 * The rounds are grouped by project and by round, and the id of the round
 * is written into the path exactly once.
 */
const MAEF_HOME = process.env.MAEF_HOME
  ? resolve(process.env.MAEF_HOME)
  : join(process.env.LOCALAPPDATA ?? process.env.USERPROFILE ?? ".", "MAEF");
/** The state of the machine. */
const CORE_DIR = join(MAEF_HOME, "core");
const DATA_DIR = join(CORE_DIR, "data");
const RUN_DIR = join(CORE_DIR, "run");
const LOG_DIR = join(CORE_DIR, "logs");
/** The rounds of the machine, grouped by project and by round. */
const PROJECTS_DIR = join(MAEF_HOME, "projects");
/** The business workspace: the projects the roles work on. */
const WORKSPACE = process.env.MAEF_WORKSPACE
  ? resolve(process.env.MAEF_WORKSPACE)
  : join(process.env.USERPROFILE ?? ".", "MAEF-Workspace");

const CORE_PID_FILE = join(RUN_DIR, "maef-core.pid");
const PANEL_PID_FILE = join(RUN_DIR, "maef-panel.pid");

/** The port of the web panel. */
const PANEL_DEFAULT_PORT = 52700;
/** How long the start waits for the web panel to confirm that it is ready. */
const PANEL_START_TIMEOUT_MS = Number(process.env.MAEF_PANEL_START_TIMEOUT_MS ?? 20_000);
/** How long the start waits for the Core to write its discovery record. */
const CORE_START_TIMEOUT_MS = Number(process.env.MAEF_CORE_START_TIMEOUT_MS ?? 30_000);

function ensureDirs() {
  for (const dir of [DATA_DIR, RUN_DIR, LOG_DIR, PROJECTS_DIR]) mkdirSync(dir, { recursive: true });
}

/** The configuration of the local OpenCode service of the person. */
function opencodeServiceConfig() {
  const dir =
    process.env.OPENCODE_CONFIG_DIR ??
    join(process.env.USERPROFILE ?? process.env.HOME ?? ".", ".config", "opencode");
  try {
    return JSON.parse(readFileSync(join(dir, "service.json"), "utf8"));
  } catch {
    return null;
  }
}

/** The address of the OpenCode backend. Never printed with a secret in it. */
function backendUrl() {
  if (process.env.MAEF_OPENCODE_URL) return process.env.MAEF_OPENCODE_URL;
  const service = opencodeServiceConfig();
  const port = service && Number.isInteger(service.port) ? service.port : 28894;
  return `http://127.0.0.1:${port}`;
}

/**
 * The password of the OpenCode backend.
 *
 * It is read from the environment first and from the configuration of the
 * local OpenCode service second. The value never reaches a file of the
 * package, a log or a message.
 */
function backendPassword() {
  if (process.env.MAEF_OPENCODE_PASSWORD) return process.env.MAEF_OPENCODE_PASSWORD;
  const service = opencodeServiceConfig();
  return typeof service?.password === "string" && service.password !== "" ? service.password : undefined;
}

/** The environment of every child of the package. */
function childEnv() {
  const env = { ...process.env };
  env.MAEF_HOME = MAEF_HOME;
  env.MAEF_WORKSPACE = WORKSPACE;
  env.MAEF_OPENCODE_URL = backendUrl();
  const password = backendPassword();
  if (password) env.MAEF_OPENCODE_PASSWORD = password;
  return env;
}

/** The version of OpenCode that this package was verified with. */
const SUPPORTED_OPENCODE_VERSION = "2.3.0";

/** Whether a version of Node is at least the version this package needs. */
function nodeVersionAtLeast(version, major, minor, patch) {
  const parts = String(version).split(".").map((part) => Number.parseInt(part, 10));
  if (parts.some((part) => !Number.isInteger(part))) return false;
  const [a, b, c] = parts;
  if (a !== major) return a > major;
  if (b !== minor) return b > minor;
  return c >= patch;
}

/**
 * The protocol of the backend: an OpenCode backend answers a bounded
 * request on its own API and tells its version.
 *
 * The request has no model side effect: it reads the information of the
 * server. The answer is never printed (it can hold the configuration of the
 * person), only the version and the verdict are.
 *
 * A redirect is **never followed**. The loopback check of the address
 * holds for the address this package asked; a redirect would send the
 * request somewhere else, and the answer of that place would be taken for
 * the answer of the backend of this machine. A backend that redirects is
 * therefore refused, and the place it redirects to is never asked.
 */
async function probeBackend(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reachable: false, reason: "the address of the backend is not an address" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reachable: false, reason: "the address of the backend is not an http address" };
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") {
    return {
      ok: false,
      reachable: false,
      reason: `the address ${parsed.hostname} is not a loopback address; MAEF talks to a backend of this machine only`,
    };
  }
  const endpoint = new URL("/api/info", parsed);
  const password = backendPassword();
  const headers = { accept: "application/json" };
  if (password) headers.authorization = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: "GET",
      headers,
      // The redirect is not followed: the answer has to come from the
      // address that was checked above, and from nowhere else.
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
  } catch (error) {
    const code = error?.cause?.code ?? error?.name ?? "unknown";
    return { ok: false, reachable: false, reason: `the backend did not answer: ${String(code)}` };
  }
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    return {
      ok: false,
      reachable: true,
      status: response.status,
      reason: `the backend answered with a redirect (${response.status}${
        location ? ` to ${location}` : ""
      }); MAEF never follows a redirect, so the answer of the backend cannot be trusted`,
    };
  }
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      reachable: true,
      reason: "the backend refused the password; check MAEF_OPENCODE_PASSWORD",
      status: response.status,
    };
  }
  if (response.status === 404) {
    return {
      ok: false,
      reachable: true,
      reason: "the service on this address does not answer the OpenCode API (/api/info)",
      status: response.status,
    };
  }
  if (!response.ok) {
    return { ok: false, reachable: true, reason: `the backend answered with the status ${response.status}`, status: response.status };
  }
  let body;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reachable: true, reason: "the answer of the backend is not JSON" };
  }
  const version = typeof body?.version === "string" ? body.version : null;
  if (version === null) {
    return { ok: false, reachable: true, reason: "the answer of the backend carries no version" };
  }
  if (version !== SUPPORTED_OPENCODE_VERSION) {
    return {
      ok: false,
      reachable: true,
      version,
      reason: `the backend is OpenCode ${version}; this package was verified with ${SUPPORTED_OPENCODE_VERSION}`,
    };
  }
  return { ok: true, reachable: true, version, reason: null };
}

// ------------------------------------------------------------ the identity

/**
 * Split a command line of Windows into its arguments.
 *
 * The rules are the rules of the command line of the operating system: a
 * double quote opens and closes a quoted part, and a backslash in front of
 * a quote is an escaped quote. The arguments of a process are what the
 * process was really started with, so a command line can be compared with
 * the arguments this package used, argument by argument.
 */
export function parseCommandLine(commandLine) {
  const text = String(commandLine ?? "");
  const args = [];
  let current = "";
  let started = false;
  let inQuotes = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (!inQuotes && (ch === " " || ch === "\t")) {
      if (started) {
        args.push(current);
        current = "";
        started = false;
      }
      i += 1;
      continue;
    }
    if (ch === "\\") {
      let backslashes = 0;
      while (i < text.length && text[i] === "\\") {
        backslashes += 1;
        i += 1;
      }
      if (text[i] === '"') {
        current += "\\".repeat(Math.floor(backslashes / 2));
        if (backslashes % 2 === 1) current += '"';
        else inQuotes = !inQuotes;
        started = true;
        i += 1;
        continue;
      }
      current += "\\".repeat(backslashes);
      started = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      started = true;
      i += 1;
      continue;
    }
    current += ch;
    started = true;
    i += 1;
  }
  if (started) args.push(current);
  return args;
}

/** A path, in a shape two spellings of the same path can be compared in. */
export function comparablePath(value) {
  return String(value ?? "")
    .replace(/\\/g, "/")
    .replace(/\/+$/, "")
    .toLowerCase();
}

/**
 * Whether the command line of a process is the command line this package
 * used, argument by argument.
 *
 * The program of the package has to be the **entry** of the command line:
 * the first argument after the program that runs it. A path that only
 * appears somewhere in the arguments of another program is not the entry,
 * and a program of another package that merely mentions the path of this
 * one is not this package.
 */
export function commandLineIsOurs(commandLine, entry, args) {
  const argv = parseCommandLine(commandLine);
  if (argv.length < 2) return false;
  if (comparablePath(argv[1]) !== comparablePath(entry)) return false;
  const expected = Array.isArray(args) ? args.map((value) => String(value)) : [];
  if (argv.length < 2 + expected.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (argv[2 + i] !== expected[i]) return false;
  }
  return true;
}

/**
 * Whether the identity of a process is the one this package recorded.
 *
 * The proof has four parts, and every one of them can fail:
 *
 *   - the record has to be complete: a pid, a start time that is a time,
 *     the identity of the operating system, the program of the package and
 *     the arguments it was started with. A record that misses one of them
 *     proves nothing;
 *   - the record has to name the program and the arguments this package
 *     expects for this process (the Core, or the web panel). A record that
 *     names anything else names a program that is not ours, whatever the
 *     file says;
 *   - the operating system has to say that the process started at the very
 *     moment this package recorded. The identity is compared as the
 *     operating system writes it, so the precision of the clock of the
 *     operating system is the precision of the comparison: there is no
 *     window of grace in which a process of somebody else would pass;
 *   - the command line of the process has to be the command line of this
 *     package, argument by argument, with the program of the package as
 *     the **entry** of it.
 *
 * A process that cannot be examined is **not** owned: the answer of a stop
 * that cannot prove ownership is a refusal, never a kill.
 *
 * @param record the record this package wrote when it started the process
 * @param identity what the operating system says about the process now
 * @param expectation the program and the arguments this process has to run
 */
export function decideOwnership(record, identity, expectation) {
  if (!record || typeof record !== "object") {
    return { owned: false, code: "record_invalid", reason: "there is no record of the process" };
  }
  if (!Number.isInteger(record.pid) || record.pid <= 0) {
    return { owned: false, code: "record_invalid", reason: `the record of the process ${record.pid} is not a valid record` };
  }
  if (typeof record.started_at !== "string" || !Number.isFinite(Date.parse(record.started_at))) {
    return {
      owned: false,
      code: "record_invalid",
      reason: `the record of the process ${record.pid} has no valid start time`,
    };
  }
  if (typeof record.start_token !== "string" || record.start_token.trim() === "") {
    return {
      owned: false,
      code: "record_invalid",
      reason: `the record of the process ${record.pid} carries no start identity of the operating system`,
    };
  }
  if (typeof record.entry !== "string" || record.entry.trim() === "") {
    return {
      owned: false,
      code: "record_invalid",
      reason: `the record of the process ${record.pid} names no program of this package`,
    };
  }
  if (!Array.isArray(record.args)) {
    return {
      owned: false,
      code: "record_invalid",
      reason: `the record of the process ${record.pid} carries no arguments of the start`,
    };
  }
  if (!expectation || typeof expectation.entry !== "string") {
    return {
      owned: false,
      code: "record_invalid",
      reason: "there is no program of this package to compare the record with",
    };
  }
  // The record may not name another program than the one this process is
  // supposed to run, and it may not name other arguments.
  if (comparablePath(record.entry) !== comparablePath(expectation.entry)) {
    return {
      owned: false,
      code: "program_mismatch",
      reason: `the record of the process ${record.pid} names a program that is not the one of this package`,
    };
  }
  const expectedArgs = Array.isArray(expectation.args) ? expectation.args.map((value) => String(value)) : [];
  if (record.args.length !== expectedArgs.length || record.args.some((value, index) => value !== expectedArgs[index])) {
    return {
      owned: false,
      code: "program_mismatch",
      reason: `the record of the process ${record.pid} names arguments that are not the ones of this package`,
    };
  }
  if (identity === null || identity === undefined) {
    return {
      owned: false,
      code: "identity_unreadable",
      reason: `the identity of the process ${record.pid} could not be read`,
    };
  }
  if (identity.pid !== record.pid) {
    return {
      owned: false,
      code: "identity_unreadable",
      reason: `the identity that was read is not the identity of the process ${record.pid}`,
    };
  }
  if (typeof identity.startToken !== "string" || identity.startToken.trim() === "") {
    return {
      owned: false,
      code: "identity_unreadable",
      reason: `the operating system did not say when the process ${record.pid} started`,
    };
  }
  if (identity.startToken !== record.start_token) {
    return {
      owned: false,
      code: "instance_mismatch",
      reason: `the process ${record.pid} is not the process this package started; it started at another moment`,
    };
  }
  if (typeof identity.commandLine !== "string") {
    return {
      owned: false,
      code: "identity_unreadable",
      reason: `the command line of the process ${record.pid} could not be read`,
    };
  }
  if (!commandLineIsOurs(identity.commandLine, record.entry, record.args)) {
    return {
      owned: false,
      code: "program_mismatch",
      reason: `the process ${record.pid} does not run the program of this package`,
    };
  }
  return { owned: true, code: null, reason: null };
}

/**
 * The identity of a process on this machine: when it started and what it
 * runs.
 *
 * A pid is not an identity: the operating system reuses a number as soon as
 * the process that had it is gone. The identity of a process is read from
 * the operating system itself.
 *
 * `startToken` is the moment of the start **as the operating system writes
 * it**: the creation time of the process on Windows, the start time of the
 * process in the clock ticks of the machine on Linux. It is a string
 * because it is compared with the string that was read at the start, and
 * the precision of the clock of the operating system is the precision of
 * that comparison.
 */
function processIdentity(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (process.platform === "win32") {
    const result = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        // The output encoding is set to UTF-8 on purpose: the command line
        // of a process can hold a path with Chinese characters, and the
        // default encoding of the console of Windows would mangle it. A
        // mangled path would look like a path of another program, and a
        // process of this package would be refused.
        `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ` +
          `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue; ` +
          `if ($p) { [pscustomobject]@{ pid = $p.ProcessId; started_at = $p.CreationDate.ToUniversalTime().ToString('o'); ` +
          `command_line = $p.CommandLine } | ConvertTo-Json -Compress }`,
      ],
      { encoding: "utf8", windowsHide: true, timeout: 30_000 },
    );
    if (result.status !== 0) return null;
    try {
      const parsed = JSON.parse((result.stdout ?? "").trim());
      if (!parsed || Number(parsed.pid) !== pid) return null;
      const startedAt = typeof parsed.started_at === "string" ? parsed.started_at : null;
      return {
        pid,
        startToken: startedAt ?? null,
        startedAt: startedAt !== null && Number.isFinite(Date.parse(startedAt)) ? Date.parse(startedAt) : null,
        commandLine: typeof parsed.command_line === "string" ? parsed.command_line : null,
      };
    } catch {
      return null;
    }
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    const startTicks = Number(fields[19]);
    const commandLine = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
    const uptimeMs = process.uptime() * 1000;
    return {
      pid,
      startToken: Number.isFinite(startTicks) ? `ticks:${startTicks}` : null,
      startedAt: Number.isFinite(startTicks) ? Date.now() - uptimeMs + (startTicks / 100) * 1000 : null,
      commandLine: commandLine === "" ? null : commandLine,
    };
  } catch {
    return null;
  }
}

/**
 * The identity of a process, read until the operating system answers.
 *
 * A process that was just started is not in the table of the operating
 * system in the same millisecond. The wait is bounded: when the operating
 * system does not answer, the identity is `null` and the record says so.
 */
function readIdentity(pid, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let identity = processIdentity(pid);
  while (identity === null && Date.now() < deadline) {
    sleep(250);
    identity = processIdentity(pid);
  }
  return identity;
}

/**
 * Whether the process of a pid record is really the process this package
 * wrote the record for.
 *
 * The expectation is what this package knows it runs: the Core of this
 * package, or the web panel of this package. A record that names another
 * program is refused even when the operating system agrees with the record.
 */
function ownsProcess(record, expectation) {
  const identity = processIdentity(record?.pid);
  return decideOwnership(record, identity, expectation);
}

/** The program and the arguments the Core of this package runs with. */
function coreExpectation() {
  return { entry: CLI, args: ["core", "start", "--data-dir", DATA_DIR, "--run-dir", RUN_DIR] };
}

/** The program and the arguments the web panel of this package runs with. */
function panelExpectation(port = panelPort()) {
  return { entry: PANEL, args: [String(port)] };
}

/** The state of a process of this package, read from its pid file. */
function readPid(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    if (!Number.isInteger(parsed.pid) || parsed.pid <= 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Whether a process of this package is alive. */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/**
 * Write the record of a process that this package has just started.
 *
 * The record carries the identity of the operating system, so that a later
 * stop can compare the process with the record instead of guessing. When
 * the operating system does not answer, the record says so and no later
 * stop will end the process: a record that cannot prove anything is a
 * refusal, never a kill.
 */
function writePid(file, pid, extra = {}) {
  mkdirSync(dirname(file), { recursive: true });
  const identity = readIdentity(pid);
  const record = {
    pid,
    started_at: identity?.startedAt !== null && identity?.startedAt !== undefined
      ? new Date(identity.startedAt).toISOString()
      : null,
    start_token: identity?.startToken ?? null,
    started_at_source: identity?.startToken ? "operating-system" : "unavailable",
    recorded_at: new Date().toISOString(),
    ...extra,
  };
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return record;
}

function readDiscovery() {
  try {
    return JSON.parse(readFileSync(join(RUN_DIR, "core.json"), "utf8"));
  } catch {
    return null;
  }
}

/**
 * Remove a file of this package.
 *
 * The removal is done with `unlinkSync` and not with `rmSync`: on the
 * Node build of Windows that this package was verified with, `rmSync`
 * leaves a file that stands in a path with a Chinese character in it, and
 * it says nothing about it. A record of this package that is not removed
 * is a record that names a process that is gone: the next start would
 * refuse to start anything because of it.
 */
function removeFile(file) {
  try {
    unlinkSync(file);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return true;
    // A record that cannot be removed is not a reason to break the whole
    // command: the caller says so in its answer.
    return false;
  }
}

// -------------------------------------------------------------- the panel

/** The port of the web panel, or `null` when the setting is not a port. */
function panelPort() {
  const raw = process.env.MAEF_PANEL_PORT ?? String(PANEL_DEFAULT_PORT);
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) return null;
  return port;
}

/**
 * Whether something of this machine is listening on a port already.
 *
 * The answer is about the port, not about the program that holds it: a
 * program that was there before the panel was started is not the panel.
 */
function portInUse(port) {
  return new Promise((done) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const finish = (value) => {
      socket.destroy();
      done(value);
    };
    socket.setTimeout(500);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

/**
 * The answer of the web panel to the question "are you the panel of this
 * package?".
 *
 * The panel names the instance it belongs to. The instance is a value this
 * package invented when it started the panel, so the answer can only come
 * from the panel this package started, and not from another program that
 * happens to hold the port.
 */
async function panelHealth(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(1_500),
      redirect: "manual",
    });
    if (!response.ok) return { ok: false, error: `the panel answered with the status ${response.status}` };
    const body = await response.json();
    if (body?.panel !== "maef-live-panel") return { ok: false, error: "the service on the port is not the web panel of MAEF" };
    return { ok: true, instance: typeof body.instance === "string" ? body.instance : null, pid: body.pid ?? null };
  } catch (error) {
    return { ok: false, error: `the web panel did not answer: ${error?.message ?? String(error)}` };
  }
}

/** The state of the web panel of this package. */
async function panelStatus() {
  const port = panelPort();
  const record = readPid(PANEL_PID_FILE);
  if (port === null) {
    return { running: false, pid: record?.pid ?? null, port: null, url: null, log: null, reason: "MAEF_PANEL_PORT is not a port number" };
  }
  const url = `http://127.0.0.1:${port}`;
  if (!record || !alive(record.pid)) {
    return { running: false, pid: record?.pid ?? null, port, url, log: record?.log ?? null, reason: "the web panel of this package is not running" };
  }
  const identity = processIdentity(record.pid);
  if (!commandLineIsOurs(identity?.commandLine ?? "", PANEL, [String(port)])) {
    return {
      running: false,
      pid: record.pid,
      port,
      url,
      log: record.log ?? null,
      reason: `the process ${record.pid} is not the web panel of this package`,
    };
  }
  const health = await panelHealth(port);
  if (!health.ok) {
    return { running: false, pid: record.pid, port, url, log: record.log ?? null, reason: health.error };
  }
  if (record.instance_token && health.instance !== record.instance_token) {
    return {
      running: false,
      pid: record.pid,
      port,
      url,
      log: record.log ?? null,
      reason: "another instance of the web panel holds the port; it was not started by this package",
    };
  }
  return { running: true, pid: record.pid, port, url, log: record.log ?? null, reason: null };
}

/**
 * The start of the web panel of this package.
 *
 * The start is **confirmed** before it is reported as done: the panel has
 * to answer on its own port, and the answer has to name the instance this
 * package started. A port that was already held by another program is
 * refused, not adopted. A panel that exits before it is ready is reported
 * with the place of its log. A panel that does not become ready in time is
 * reported as a timeout, with the place of its log.
 */
async function startPanel() {
  ensureDirs();
  const logFile = join(LOG_DIR, "panel.log");
  const port = panelPort();
  if (port === null) {
    return { status: "failed", reused: false, pid: null, port: null, url: null, log: logFile, reason: "MAEF_PANEL_PORT is not a port number" };
  }
  const url = `http://127.0.0.1:${port}`;
  const existing = readPid(PANEL_PID_FILE);
  if (existing && alive(existing.pid)) {
    const identity = processIdentity(existing.pid);
    if (commandLineIsOurs(identity?.commandLine ?? "", PANEL, [String(port)])) {
      const health = await panelHealth(port);
      if (health.ok && (!existing.instance_token || health.instance === existing.instance_token)) {
        return {
          status: "running",
          reused: true,
          pid: existing.pid,
          port,
          url,
          log: existing.log ?? logFile,
          reason: "the web panel of this package was already running and was reused",
        };
      }
    }
    return {
      status: "failed",
      reused: false,
      pid: existing.pid,
      port,
      url,
      log: existing.log ?? logFile,
      reason: `the record of the web panel names the process ${existing.pid}, which is not the web panel of this package; that process was left alone`,
    };
  }
  if (existing) {
    // A record of this package whose process is gone: the record is stale
    // and is replaced by the new one.
    removeFile(PANEL_PID_FILE);
  }
  if (await portInUse(port)) {
    return {
      status: "failed",
      reused: false,
      pid: null,
      port,
      url,
      log: logFile,
      reason: `the port ${port} is already in use by another program; the web panel was not started, and that program was not touched`,
    };
  }
  const instance = randomBytes(8).toString("hex");
  const out = openSyncLog(logFile);
  const env = childEnv();
  env.MAEF_PANEL_ROOT = PROJECTS_DIR;
  env.MAEF_PANEL_INSTANCE = instance;
  const child = spawn(process.execPath, [PANEL, String(port)], {
    env,
    detached: true,
    stdio: ["ignore", out.fd, out.fd],
    windowsHide: true,
  });
  child.unref();
  let exited = false;
  let exitCode = null;
  child.on("exit", (code) => {
    exited = true;
    exitCode = code;
  });
  writePid(PANEL_PID_FILE, child.pid, {
    url,
    port,
    log: logFile,
    instance_token: instance,
    entry: PANEL,
    args: [String(port)],
  });
  const deadline = Date.now() + PANEL_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) break;
    const health = await panelHealth(port);
    if (health.ok) {
      if (health.instance === instance) {
        return { status: "running", reused: false, pid: child.pid, port, url, log: logFile, reason: null };
      }
      break;
    }
    await sleepAsync(250);
  }
  // The start failed: the process this package started is cleaned up, and
  // the record of it is removed. The record is this package's own, so
  // removing it never touches a record of somebody else.
  if (alive(child.pid)) {
    try {
      process.kill(child.pid);
    } catch {
      // The process may already be gone.
    }
  }
  removeFile(PANEL_PID_FILE);
  const reason = exited
    ? `the web panel of this package exited before it was ready (code ${exitCode ?? "unknown"}); its log is in ${logFile}`
    : `the web panel of this package did not become ready in ${PANEL_START_TIMEOUT_MS} ms; its log is in ${logFile}`;
  return { status: "failed", reused: false, pid: child.pid, port, url, log: logFile, reason };
}

// --------------------------------------------------------------- the Core

/**
 * Whether the process of the discovery record is the Core of this package.
 *
 * The Core of this package is started with the program of this package and
 * with the data root of this package. A Core of another session has
 * another data root and another program.
 */
function coreProgramMatches(commandLine) {
  const argv = parseCommandLine(commandLine ?? "");
  if (argv.length < 6) return false;
  if (comparablePath(argv[1]) !== comparablePath(CLI)) return false;
  if (argv[2] !== "core" || argv[3] !== "start") return false;
  const dataIndex = argv.indexOf("--data-dir");
  if (dataIndex < 0 || argv[dataIndex + 1] === undefined) return false;
  if (comparablePath(argv[dataIndex + 1]) !== comparablePath(DATA_DIR)) return false;
  const runIndex = argv.indexOf("--run-dir");
  if (runIndex < 0 || argv[runIndex + 1] === undefined) return false;
  return comparablePath(argv[runIndex + 1]) === comparablePath(RUN_DIR);
}

/** The start of the Core of this package. */
async function startCore() {
  ensureDirs();
  const logFile = join(LOG_DIR, "core.log");
  const existing = readPid(CORE_PID_FILE);
  if (existing && alive(existing.pid)) {
    // The record of a Core that this package started. The instance is
    // only reused when this package can prove that the process is still
    // that one: the same start moment, the same program, the same
    // arguments.
    const ownership = ownsProcess(existing, coreExpectation());
    if (ownership.owned) {
      const discovery = readDiscovery();
      return {
        status: "running",
        reused: true,
        pid: existing.pid,
        port: discovery?.port ?? null,
        base_url: discovery ? `http://${discovery.host}:${discovery.port}` : null,
        log: logFile,
        reason: "the Core of this package was already running and was reused",
      };
    }
  } else if (existing) {
    removeFile(CORE_PID_FILE);
  }
  const discovery = readDiscovery();
  if (discovery && alive(discovery.pid)) {
    // A Core of this package that was started by hand (not by this
    // launcher) is only adopted when its program and its data root are
    // the ones of this package, argument by argument.
    const identity = processIdentity(discovery.pid);
    if (coreProgramMatches(identity?.commandLine ?? "")) {
      return {
        status: "running",
        reused: true,
        pid: discovery.pid,
        port: discovery.port ?? null,
        base_url: `http://${discovery.host}:${discovery.port}`,
        log: logFile,
        reason: "the Core of this package was already running and was reused",
      };
    }
  }
  const out = openSyncLog(logFile);
  const args = ["core", "start", "--data-dir", DATA_DIR, "--run-dir", RUN_DIR];
  const child = spawn(process.execPath, [CLI, ...args], {
    env: childEnv(),
    detached: true,
    stdio: ["ignore", out.fd, out.fd],
    windowsHide: true,
  });
  child.unref();
  writePid(CORE_PID_FILE, child.pid, { log: logFile, entry: CLI, args });
  const deadline = Date.now() + CORE_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const record = readDiscovery();
    if (record && alive(record.pid)) {
      return {
        status: "running",
        reused: false,
        pid: record.pid,
        port: record.port ?? null,
        base_url: `http://${record.host}:${record.port}`,
        log: logFile,
        reason: null,
      };
    }
    if (!alive(child.pid)) break;
    await sleepAsync(200);
  }
  removeFile(CORE_PID_FILE);
  return {
    status: "failed",
    reused: false,
    pid: child.pid,
    port: null,
    base_url: null,
    log: logFile,
    reason: `the Core of this package did not come up in ${CORE_START_TIMEOUT_MS} ms; its log is in ${logFile}`,
  };
}

// ---------------------------------------------------------------- the stop

/**
 * The stop of the web panel of this package.
 *
 * The panel is a process of this package, and it is stopped only when this
 * package can prove that the process of the record is that process: the
 * same start moment, the same program, the same arguments. A record that
 * cannot be proven is a **refusal**, not a kill, and the record is kept.
 */
function stopPanel() {
  const pid = readPid(PANEL_PID_FILE);
  let refused = null;
  let leftBehind = false;
  if (pid && alive(pid.pid)) {
    const ownership = ownsProcess(pid, panelExpectation());
    if (!ownership.owned) {
      refused = ownership.reason;
      leftBehind = true;
    } else {
      try {
        process.kill(pid.pid);
      } catch {
        // The process may have gone on its own in the meantime.
      }
      leftBehind = alive(pid.pid);
    }
  }
  try {
    if (refused === null) removeFile(PANEL_PID_FILE);
  } catch {
    // A record that cannot be removed does not stop the stop.
  }
  // Nothing of this package is left running: the stop succeeded. A panel
  // that was not running at all is not a failure of the stop.
  return {
    stopped: refused === null && !leftBehind,
    pid: pid?.pid ?? null,
    log: pid?.log ?? null,
    ...(refused === null ? {} : { refused }),
  };
}

/** The stop of the Core of this package, and of nothing else. */
function stopCore() {
  ensureDirs();
  const result = spawnSync(process.execPath, [CLI, "core", "stop", "--run-dir", RUN_DIR], {
    env: childEnv(),
    encoding: "utf8",
  });
  const pid = readPid(CORE_PID_FILE);
  let extra = "no process of this package was left behind";
  let refused = null;
  let leftBehind = false;
  if (pid && alive(pid.pid)) {
    // The Core cleans up after itself (it removes its discovery record on
    // the way out). It is given a few seconds to finish that on its own;
    // a process that is killed in the middle of its own cleanup leaves
    // its record behind.
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline && alive(pid.pid)) sleep(200);
    if (alive(pid.pid)) {
      // The authenticated stop did not finish the job. A process is ended
      // here only when this package can prove that the process is its own:
      // the same start moment, the same program, the same arguments. A pid
      // that the operating system has given to another program in the
      // meantime is not ended.
      const ownership = ownsProcess(pid, coreExpectation());
      if (!ownership.owned) {
        refused = ownership.reason;
        leftBehind = true;
        extra = `the process ${pid.pid} was left alone: ${ownership.reason}`;
      } else {
        try {
          process.kill(pid.pid);
          extra = `the process ${pid.pid} of this package was stopped`;
        } catch {
          extra = `the process ${pid.pid} of this package could not be stopped`;
        }
        leftBehind = alive(pid.pid);
      }
    } else {
      extra = `the process ${pid.pid} of this package stopped itself`;
    }
  }
  try {
    if (refused === null) removeFile(CORE_PID_FILE);
  } catch {
    // A record that cannot be removed does not stop the stop.
  }
  // The stop of the Core succeeded when nothing of this package is left
  // running. A Core that was not running at all is not a failure of the
  // stop: there was nothing to stop, and nothing was left behind.
  return {
    stopped: refused === null && !leftBehind,
    core_stop_exit_code: result.status,
    core_stop_output: (result.stdout ?? "").trim(),
    process: extra,
    ...(refused === null ? {} : { refused }),
  };
}

// ------------------------------------------------------------- the browser

/**
 * Whether the browser of the person may be opened.
 *
 * An automated run never opens a browser: the environment says so
 * (`CI`, `MAEF_AUTOMATION`, `MAEF_NO_BROWSER`), and the switch of the
 * person decides the rest. `MAEF_OPEN_PANEL=1` opens the panel, `0` does
 * not, and without the switch the panel is opened only in an interactive
 * session of a person.
 */
export function browserMayOpen() {
  if (process.env.MAEF_NO_BROWSER === "1") return false;
  if (process.env.MAEF_AUTOMATION === "1") return false;
  if (process.env.CI !== undefined && process.env.CI !== "") return false;
  const explicit = (process.env.MAEF_OPEN_PANEL ?? "").trim().toLowerCase();
  if (explicit === "1" || explicit === "true" || explicit === "yes" || explicit === "on") return true;
  if (explicit === "0" || explicit === "false" || explicit === "no" || explicit === "off") return false;
  return Boolean(process.stdout.isTTY);
}

/** Open a page in the browser of the person. */
function openInBrowser(url) {
  const child = spawn("cmd.exe", ["/d", "/c", "start", "", url], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
}

// ---------------------------------------------------------------- the CLI

/** Every other command of the CLI, unchanged. */
function cli(args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { env: childEnv(), stdio: "inherit" });
  return result.status ?? 3;
}

function openSyncLog(file) {
  mkdirSync(dirname(file), { recursive: true });
  return { fd: openSync(file, "a") };
}

function sleep(ms) {
  // A bounded wait between two readings; no timer is left behind.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function sleepAsync(ms) {
  return new Promise((done) => {
    setTimeout(done, ms);
  });
}

// --------------------------------------------------------------- the state

/** The state of the Core and of the web panel of this package. */
async function status() {
  const discovery = readDiscovery();
  const pid = readPid(CORE_PID_FILE);
  let coreRunning = false;
  let coreReason = null;
  if (pid && alive(pid.pid)) {
    const ownership = ownsProcess(pid, coreExpectation());
    coreRunning = ownership.owned;
    if (!coreRunning) coreReason = ownership.reason;
  } else if (discovery && alive(discovery.pid)) {
    const identity = processIdentity(discovery.pid);
    coreRunning = coreProgramMatches(identity?.commandLine ?? "");
    if (!coreRunning) {
      coreReason =
        identity === null
          ? "the identity of the process of the discovery record could not be read"
          : "the process of the discovery record does not run the Core of this package";
    }
  }
  const panel = await panelStatus();
  const backend = await probeBackend(backendUrl());
  const result = {
    package: { root: BUNDLE, program: APP, home: MAEF_HOME, workspace: WORKSPACE },
    core: {
      running: coreRunning,
      pid: discovery?.pid ?? pid?.pid ?? null,
      port: discovery?.port ?? null,
      base_url: discovery ? `http://${discovery.host}:${discovery.port}` : null,
      store_id: discovery?.storeId ?? null,
      execution_epoch: discovery?.executionEpoch ?? null,
      reason: coreReason,
    },
    panel: {
      running: panel.running,
      pid: panel.pid,
      port: panel.port,
      url: panel.url,
      log: panel.log,
      reason: panel.reason,
    },
    opencode: {
      url: backendUrl(),
      reachable: backend.reachable,
      ok: backend.ok,
      version: backend.version ?? null,
      reason: backend.reason ?? null,
    },
    data: {
      data_dir: DATA_DIR,
      run_dir: RUN_DIR,
      log_dir: LOG_DIR,
      projects_dir: PROJECTS_DIR,
      exists: existsSync(DATA_DIR),
    },
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.core.running || result.panel.running ? 0 : 3;
}

/** The diagnosis of the package: what is there and what is missing. */
async function doctor() {
  const problems = [];
  const notes = [];

  const nodeVersion = process.versions.node;
  if (!nodeVersionAtLeast(nodeVersion, 24, 13, 0)) {
    problems.push(`Node ${nodeVersion} is too old; MAEF needs Node 24.13.0 or newer.`);
  }

  for (const [label, path] of [
    ["the program of the CLI", CLI],
    ["the web panel", PANEL],
    ["the contracts", join(APP, "schemas", "round-spec.schema.json")],
    ["the role asset", join(APP, "policies", "coding-team.json")],
    ["the approval of the role asset", join(APP, "policies", "coding-team.approval.json")],
    ["the instructions of a round", join(APP, "templates", "rounds", "morgan-led-instructions.md")],
  ]) {
    if (!existsSync(path)) problems.push(`${label} is missing: ${path}`);
  }

  // The native driver of the database has to load on this machine.
  let sqlite = { ok: false, detail: "the driver was not checked" };
  try {
    const require = createRequire(join(APP, "package.json"));
    const Database = require("better-sqlite3");
    const db = new Database(":memory:");
    db.exec("create table t(a integer); insert into t values (1);");
    const row = db.prepare("select a from t").get();
    db.close();
    sqlite = { ok: row.a === 1, detail: `better-sqlite3 works on Node ${process.versions.node} (ABI ${process.versions.modules})` };
  } catch (error) {
    sqlite = { ok: false, detail: `the database driver does not work here: ${error.message}` };
  }
  if (!sqlite.ok) problems.push(sqlite.detail);

  for (const dir of [DATA_DIR, RUN_DIR, LOG_DIR, PROJECTS_DIR, WORKSPACE]) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch (error) {
      problems.push(`the directory ${dir} cannot be created: ${error.message}`);
    }
  }

  const backend = await probeBackend(backendUrl());
  if (!backend.ok) {
    problems.push(
      backend.reachable
        ? `the OpenCode backend on ${backendUrl()} is not usable: ${backend.reason}`
        : `no OpenCode backend answers on ${backendUrl()}: ${backend.reason}. Start one with ` +
          "`opencode serve --hostname 127.0.0.1 --port <n>` and set MAEF_OPENCODE_URL (and MAEF_OPENCODE_PASSWORD) to it.",
    );
  }
  const password = backendPassword();
  if (!password) notes.push("no password for the OpenCode backend was found; set MAEF_OPENCODE_PASSWORD if it needs one.");

  // The role asset has to load from this package, with its own approval.
  let roleAsset = { ok: false, detail: "the role asset was not read" };
  try {
    const { loadCodingTeamBaseline } = await import("@maef/orchestrator");
    const baseline = loadCodingTeamBaseline();
    roleAsset = {
      ok: true,
      version: baseline.version,
      content_sha256: baseline.contentSha256,
      approved_on: baseline.approval?.approvedOn ?? null,
    };
  } catch (error) {
    roleAsset = { ok: false, detail: `the role asset of this package does not load: ${error.message}` };
  }
  if (!roleAsset.ok) problems.push(roleAsset.detail);

  const result = {
    ok: problems.length === 0,
    package: {
      root: BUNDLE,
      program: APP,
      version: readVersion(),
      node: process.versions.node,
      platform: `${process.platform}-${process.arch}`,
    },
    paths: {
      home: MAEF_HOME,
      core_dir: CORE_DIR,
      data_dir: DATA_DIR,
      run_dir: RUN_DIR,
      log_dir: LOG_DIR,
      projects_dir: PROJECTS_DIR,
      workspace: WORKSPACE,
    },
    opencode: {
      url: backendUrl(),
      reachable: backend.reachable,
      ok: backend.ok,
      version: backend.version ?? null,
      expected_version: SUPPORTED_OPENCODE_VERSION,
      reason: backend.reason ?? null,
      password_present: Boolean(password),
    },
    database: sqlite,
    role_asset: roleAsset,
    problems,
    notes,
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.ok ? 0 : 3;
}

function readVersion() {
  try {
    return JSON.parse(readFileSync(join(BUNDLE, "VERSION"), "utf8")).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

// ----------------------------------------------------------- the commands

/**
 * The unified start: the Core first, then the web panel.
 *
 * Both are confirmed before the result is written. A Core that comes up
 * and a panel that does not is a **partial success**: it is reported as
 * such, the Core keeps running (a panel that fails does not abort the
 * work that is already running), and the exit code says that the start was
 * not complete.
 */
async function startAll() {
  const core = await startCore();
  const panel = await startPanel();
  const coreOk = core.status === "running";
  const panelOk = panel.status === "running";
  let opened = false;
  if (coreOk && panelOk && panel.url && browserMayOpen()) {
    openInBrowser(panel.url);
    opened = true;
  }
  const result = {
    started: coreOk,
    complete: coreOk && panelOk,
    partial: coreOk && !panelOk,
    core: {
      status: core.status,
      reused: core.reused,
      pid: core.pid,
      port: core.port,
      base_url: core.base_url,
      log: core.log,
      reason: core.reason,
    },
    panel: {
      status: panel.status,
      reused: panel.reused,
      pid: panel.pid,
      port: panel.port,
      url: panel.url,
      log: panel.log,
      reason: panel.reason,
    },
    browser: {
      opened,
      url: panel.url,
      reason: opened ? null : "the browser was not opened; use bin\\maef-panel-open.cmd, or set MAEF_OPEN_PANEL=1",
    },
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!coreOk) return 3;
  if (!panelOk) return 4;
  return 0;
}

/** The unified stop: the Core and the web panel of this data root. */
function stopAll() {
  const panel = stopPanel();
  const core = stopCore();
  const stopped = core.stopped && panel.stopped;
  const result = {
    stopped,
    core: {
      stopped: core.stopped,
      core_stop_exit_code: core.core_stop_exit_code,
      core_stop_output: core.core_stop_output,
      process: core.process,
      ...(core.refused === undefined ? {} : { refused: core.refused }),
    },
    panel: {
      stopped: panel.stopped,
      pid: panel.pid,
      log: panel.log,
      ...(panel.refused === undefined ? {} : { refused: panel.refused }),
    },
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return stopped ? 0 : 3;
}

/** The start of the web panel alone, for troubleshooting. */
async function panel() {
  const result = await startPanel();
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.status === "running" ? 0 : 3;
}

/** The stop of the web panel alone, for troubleshooting. */
function panelStop() {
  const result = stopPanel();
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.refused === undefined ? 0 : 3;
}

/**
 * The web panel in the browser of the person.
 *
 * The panel is started if it is not running, and the browser is opened on
 * it. In an automated run the browser is not opened at all: the address
 * is written instead.
 */
async function panelOpen() {
  const state = await panelStatus();
  let url = state.url;
  let started = null;
  if (!state.running) {
    started = await startPanel();
    url = started.url ?? state.url;
    if (started.status !== "running") {
      process.stdout.write(`${JSON.stringify({ opened: false, url, reason: started.reason, log: started.log }, null, 2)}\n`);
      return 3;
    }
  }
  const mayOpen = browserMayOpen();
  if (mayOpen && url) openInBrowser(url);
  process.stdout.write(
    `${JSON.stringify(
      { opened: mayOpen, url, reason: mayOpen ? null : "the browser was not opened in an automated run; open the address above yourself" },
      null,
      2,
    )}\n`,
  );
  return 0;
}

async function main() {
  const [command = "doctor", ...rest] = process.argv.slice(2);
  switch (command) {
    case "doctor":
      return await doctor();
    case "status":
      return await status();
    case "start":
      return await startAll();
    case "stop":
      return stopAll();
    case "panel":
      return await panel();
    case "panel-stop":
      return panelStop();
    case "panel-open":
      return await panelOpen();
    case "cli":
      return cli(rest);
    default:
      process.stderr.write(
        "maef: doctor | status | start | stop | panel | panel-stop | panel-open | cli <command>\n",
      );
      return 2;
  }
}

// The runtime runs when it is called as a command. When it is imported (a
// check of the rules of the ownership, for instance), it only offers what
// it knows.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stderr.write(`maef: ${error.message}\n`);
      process.exitCode = 3;
    },
  );
}
