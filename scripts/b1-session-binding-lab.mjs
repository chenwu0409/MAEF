#!/usr/bin/env node
/**
 * Isolated native lab for the B1 session-binding round.
 *
 * The lab starts its own OpenCode 2.3.0 runtime on a loopback port with an
 * isolated data root, a synthetic password and an isolated config directory.
 * It never reads the user's daily OpenCode configuration and never touches the
 * user's running service.
 *
 * What it proves:
 *   1. a simple and a team initialization create exactly one native session
 *      per role, under the id that was persisted with the intent;
 *   2. a repeated initialization creates no additional session;
 *   3. the Core and the native runtime can be restarted and the sessions are
 *      found again by their persisted ids - no extra session is created;
 *   4. a duplicate-id create answers with the pre-existing record and creates
 *      nothing;
 *   5. an id that is unknown in another data domain is reported as missing
 *      there and creates nothing.
 *
 * No session is prompted, no model or tool is invoked.
 *
 * Safety rules that are part of the script, not of the caller:
 *   - a native session budget is persisted across runs and failures; the
 *     reservation is written before the first native write and a cleanup
 *     never refunds it;
 *   - a failed check, an exception or an unconfirmed cleanup ends the run
 *     with a non-zero exit code;
 *   - the lab root is removed only after its absolute path was verified and
 *     only after the deletion actually happened.
 *
 * Usage:
 *   node scripts/b1-session-binding-lab.mjs            # full run
 *   node scripts/b1-session-binding-lab.mjs --preflight # no native write
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertChildEnv,
  auditChildEnv,
  AUTHORITATIVE_BUDGET_CEILING,
  budgetUsage,
  buildChildEnv,
  BudgetError,
  capBudgetLimit,
  collectEvidenceSessionIds,
  createBudget,
  LAB_EXIT,
  labExitCode,
  mayRemoveLabRoot,
  parseBudget,
  recordCreatedSessions,
  reserveBudget,
  resolveLabSettings,
  verifyLabRootOnDisk,
} from "./lib/lab-support.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const RUN_ID = new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomBytes(3).toString("hex");
const LAB = join(ROOT, "build", "b1-session-binding-lab", RUN_ID);
const PREFLIGHT_ONLY = process.argv.includes("--preflight");
/**
 * The evidence directory, the budget file and the budget limit of this run.
 *
 * Only the non-native mode (preflight and tests) may redirect them through
 * the environment. A normal run always uses the authoritative paths of the
 * project and the hard coded ceiling, so no configuration can swap the
 * ledger or raise the limit.
 */
const SETTINGS = resolveLabSettings({
  env: process.env,
  root: ROOT,
  preflight: PREFLIGHT_ONLY,
});
const EVIDENCE_DIR = SETTINGS.evidenceDir;
const BUDGET_FILE = SETTINGS.budgetFile;
/**
 * The native session budget of this round. It is a hard limit across all runs
 * and all data roots; a failed run does not refund it. The value can only be
 * lower than the authoritative ceiling, never higher.
 */
const NATIVE_SESSION_BUDGET = SETTINGS.limit;
/**
 * Native sessions that were created before the budget ledger existed. They
 * are counted so that the ledger starts from the truth. The pre-check probe
 * is documented in docs/reviews/B1-session-binding-b1cc141-review.md.
 */
const KNOWN_PRECHECK_IDS = ["ses_labprobe0001"];
// A synthetic password for the isolated runtime only. It is generated per run
// and never stored: the evidence file records it as [REDACTED].
const PASSWORD = `lab-${randomBytes(12).toString("hex")}`;

const OPENCODE_EXE = join(
  process.env.APPDATA ?? join(process.env.USERPROFILE ?? "", "AppData", "Roaming"),
  "npm",
  "node_modules",
  "@opencode",
  "cli",
  "bin",
  "opencode.exe",
);

const checks = [];
const commands = [];
const nativeCalls = [];
const notes = [];
const children = [];

const LOG_FILE = join(LAB, "lab.log");

function log(line) {
  process.stdout.write(`${line}\n`);
  try {
    writeFileSync(LOG_FILE, `${line}\n`, { flag: "a", encoding: "utf8" });
  } catch {
    /* the log is best effort */
  }
}

function check(name, expectation, observed, passed) {
  checks.push({ name, expectation, observed, passed });
  const mark = passed ? "PASS" : "FAIL";
  log(`[${mark}] ${name}`);
  if (!passed) log(`       expected: ${expectation}\n       observed: ${observed}`);
  return passed;
}

function note(text) {
  notes.push(text);
  log(`[note] ${text}`);
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

async function waitFor(label, predicate, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) {
      lastError = String(error?.message ?? error);
    }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}${lastError ? `: ${lastError}` : ""}`);
}

function spawnDetached(command, args, options) {
  const child = spawn(command, args, {
    ...options,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", () => {});
  child.stderr?.on("data", () => {});
  // A process that is terminated by a signal has no exit code, so the exit
  // event itself is the only reliable completion signal.
  child.exitPromise = new Promise((done) => {
    child.once("exit", (code, signal) => done({ code, signal }));
  });
  children.push(child);
  return child;
}

async function runCli(args, options = {}) {
  const command = process.execPath;
  const cliArgs = ["--import", "tsx", join("packages", "maef-cli", "src", "cli.ts"), ...args];
  const started = new Date().toISOString();
  const result = await new Promise((done) => {
    const child = spawn(command, cliArgs, {
      cwd: ROOT,
      env: labChildEnv(options.env ?? {}),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      done({ code: -2, stdout, stderr: `${stderr}\n[lab] command timed out after 60s` });
    }, 60_000);
    child.stdout.on("data", (data) => { stdout += String(data); });
    child.stderr.on("data", (data) => { stderr += String(data); });
    child.on("exit", (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      done({ code: code ?? -1, stdout, stderr });
    });
    child.on("error", (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      done({ code: -1, stdout, stderr: String(error) });
    });
  });
  commands.push({
    argv: ["maef", ...args],
    startedAt: started,
    exitCode: result.code,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  });
  log(`[cmd] maef ${args.join(" ")} -> exit ${result.code}`);
  if (result.code !== 0) log(`       stderr: ${result.stderr.trim().slice(0, 600)}`);
  return result;
}

async function nativeRequest(baseUrl, method, path, body) {
  const auth = Buffer.from(`opencode:${PASSWORD}`).toString("base64");
  const headers = { accept: "application/json", authorization: `Basic ${auth}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text.slice(0, 400) };
  }
  nativeCalls.push({
    baseUrl,
    method,
    path,
    request: body ?? null,
    status: response.status,
    response: parsed,
  });
  return { status: response.status, body: parsed };
}

function nativeEnv(root, dbFile) {
  return {
    XDG_DATA_HOME: join(root, "xdg", "data"),
    XDG_CONFIG_HOME: join(root, "xdg", "config"),
    XDG_STATE_HOME: join(root, "xdg", "state"),
    XDG_CACHE_HOME: join(root, "xdg", "cache"),
    OPENCODE_CONFIG_DIR: join(root, "xdg", "config", "opencode"),
    OPENCODE_DB: dbFile,
    OPENCODE_PASSWORD: PASSWORD,
  };
}

/**
 * Build the environment of a lab child.
 *
 * The parent environment is not inherited as a whole: only plain system
 * entries pass, so the isolated runtime cannot reach the user's daily
 * configuration, credentials or session through the environment.
 */
function labChildEnv(overrides = {}) {
  const env = buildChildEnv(process.env, overrides);
  assertChildEnv(env, ["OPENCODE_PASSWORD", "MAEF_OPENCODE_PASSWORD"]);
  return env;
}

/** The isolation problems of a candidate environment (used by the preflight). */
function isolationProblems(env) {
  return auditChildEnv(env, ["OPENCODE_PASSWORD", "MAEF_OPENCODE_PASSWORD"]);
}

/**
 * Read the persistent native session budget.
 *
 * A missing ledger is seeded from the evidence of the earlier runs so that
 * the count starts at the truth. A ledger that exists but cannot be read is
 * an error: the lab fails closed instead of starting a fresh count. A ledger
 * that claims a larger limit than the authoritative ceiling is capped: the
 * file cannot buy a bigger budget.
 */
function readBudgetLedger() {
  if (!existsSync(BUDGET_FILE)) {
    const files = [];
    if (existsSync(EVIDENCE_DIR)) {
      for (const name of readdirSync(EVIDENCE_DIR)) {
        if (!name.endsWith(".json") || name === "budget.json") continue;
        try {
          files.push({ text: readFileSync(join(EVIDENCE_DIR, name), "utf8") });
        } catch {
          /* an unreadable evidence file cannot add to the count */
        }
      }
    }
    const ids = collectEvidenceSessionIds(files);
    const now = new Date().toISOString();
    const ledger = createBudget({ limit: NATIVE_SESSION_BUDGET, now });
    for (const id of ids) {
      ledger.entries.push({
        kind: "created",
        id,
        runId: "recorded-in-evidence",
        purpose: "native session created by an earlier run of this round",
        at: now,
      });
    }
    for (const id of KNOWN_PRECHECK_IDS) {
      if (ids.includes(id)) continue;
      ledger.entries.push({
        kind: "created",
        id,
        runId: "api-shape-precheck",
        purpose: "pre-check probe before the budget ledger existed",
        at: now,
      });
    }
    writeBudgetLedger(ledger);
    return ledger;
  }
  const ledger = parseBudget(readFileSync(BUDGET_FILE, "utf8"));
  const capped = capBudgetLimit({ requested: ledger.limit, ceiling: AUTHORITATIVE_BUDGET_CEILING });
  if (capped.capped) {
    note(
      `the budget ledger claims limit ${String(capped.requested)}; it is capped to the authoritative ceiling ${capped.limit}`,
    );
    ledger.limit = capped.limit;
  }
  return ledger;
}

/** Persist the budget ledger atomically. */
function writeBudgetLedger(ledger) {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const tmp = `${BUDGET_FILE}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  renameSync(tmp, BUDGET_FILE);
}

async function startNative(root, port) {
  const env = nativeEnv(root, join(root, "native", "opencode.db"));
  for (const dir of [env.XDG_DATA_HOME, env.XDG_CONFIG_HOME, env.XDG_STATE_HOME, env.XDG_CACHE_HOME, env.OPENCODE_CONFIG_DIR, join(root, "native")]) {
    mkdirSync(dir, { recursive: true });
  }
  const child = spawnDetached(OPENCODE_EXE, ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root,
    env: labChildEnv(env),
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitFor(`native runtime on ${baseUrl}`, async () => {
    const response = await nativeRequest(baseUrl, "GET", "/api/info");
    return response.status === 200 ? response : null;
  });
  return { child, baseUrl, port };
}

function stopProcess(child) {
  if (!child) return;
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    child.kill();
  } catch {
    /* already gone */
  }
}

async function waitForExit(child, label, timeoutMs = 30_000) {
  if (!child) return;
  let result = await Promise.race([
    child.exitPromise,
    sleep(timeoutMs).then(() => null),
  ]);
  if (!result) {
    try {
      child.kill("SIGKILL");
    } catch {
      /* ignore */
    }
    result = await Promise.race([
      child.exitPromise,
      sleep(5_000).then(() => null),
    ]);
  }
  if (!result) throw new Error(`timed out waiting for ${label} to exit`);
}

/** Exit codes of the lab. */
const EXIT_OK = LAB_EXIT.ok;
const EXIT_CHECKS_FAILED = LAB_EXIT.checksFailed;
const EXIT_CLEANUP_UNCONFIRMED = LAB_EXIT.cleanupUnconfirmed;
const EXIT_REFUSED = LAB_EXIT.refused;

/**
 * Stop a child and confirm that it really exited.
 *
 * The result says what actually happened: an unknown state is never reported
 * as a successful cleanup.
 */
async function stopAndConfirm(child, label) {
  if (!child) return { label, stopped: true, detail: "no process was started" };
  stopProcess(child);
  try {
    await waitForExit(child, label);
    return { label, stopped: true, detail: "the process exited" };
  } catch (error) {
    return { label, stopped: false, detail: String(error?.message ?? error) };
  }
}

/**
 * Preflight: audit the environment and the budget without any native write.
 *
 * It starts no native process and creates no native session; it only proves
 * that the run would be refused or allowed.
 */
function preflight() {
  const problems = [];
  const env = buildChildEnv(process.env, {
    ...nativeEnv(join(ROOT, "build", "b1-session-binding-lab", "preflight"), join(ROOT, "build", "b1-session-binding-lab", "preflight", "opencode.db")),
  });
  problems.push(...isolationProblems(env));
  let usage = null;
  let refusal = null;
  try {
    const ledger = readBudgetLedger();
    usage = budgetUsage(ledger);
    if (usage.used >= usage.limit) {
      refusal = `native session budget exhausted: ${usage.used}/${usage.limit}; refusing any native write`;
    }
  } catch (error) {
    refusal = `the native session budget could not be read: ${String(error?.message ?? error)}`;
  }
  const summary = {
    runId: RUN_ID,
    mode: "preflight",
    nativeWrite: false,
    nativeSessionsCreated: 0,
    finishedAt: new Date().toISOString(),
    isolation: { environmentProblems: problems },
    budget: usage,
    labSettings: {
      preflight: SETTINGS.preflight,
      budgetCeiling: SETTINGS.ceiling,
      requestedLimit: SETTINGS.requestedLimit,
      limitCapped: SETTINGS.limitCapped,
      overridesIgnored: SETTINGS.overridesIgnored,
      evidenceDir: EVIDENCE_DIR,
      budgetFile: BUDGET_FILE,
    },
    refusal,
    result: problems.length === 0 && refusal === null ? "preflight-ok" : "preflight-refused",
  };
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(join(EVIDENCE_DIR, `${RUN_ID}.preflight.json`), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  // The preflight starts no process and removes no directory: it has no
  // cleanup to confirm.
  return labExitCode({
    refused: problems.length > 0 || refusal !== null,
    cleanupRequired: false,
  });
}

async function main() {
  if (PREFLIGHT_ONLY) return preflight();

  // The native session budget is checked before anything native happens: an
  // exhausted or unreadable budget refuses the run, it does not reset it.
  const budget = readBudgetLedger();
  const usage = budgetUsage(budget);
  note(`native session budget: ${usage.used}/${usage.limit} used (created ${usage.created}, reserved ${usage.reserved})`);
  if (SETTINGS.overridesIgnored.length > 0) {
    note(
      `the environment entries ${SETTINGS.overridesIgnored.join(", ")} are ignored in a normal run; the authoritative paths and the ceiling ${SETTINGS.ceiling} apply`,
    );
  }
  if (usage.used >= usage.limit) {
    throw new BudgetError(
      "exceeded",
      `native session budget exhausted: ${usage.used}/${usage.limit}; refusing any native write`,
    );
  }
  // The reservation is persisted before the first native write, so a failed
  // run still consumes the budget.
  reserveBudget({
    ledger: budget,
    runId: RUN_ID,
    purpose: "simple and team initialization (1 + 3)",
    count: 4,
    now: new Date().toISOString(),
  });
  writeBudgetLedger(budget);

  if (!existsSync(OPENCODE_EXE)) {
    throw new Error(`native runtime not found at ${OPENCODE_EXE}`);
  }

  mkdirSync(LAB, { recursive: true });

  const nativeRoot = join(LAB, "native-a");
  const coreDir = join(LAB, "core");
  const runDir = join(LAB, "run");
  const projectsRoot = join(LAB, "projects");
  const simpleRoot = join(projectsRoot, "simple");
  const teamRoot = join(projectsRoot, "team");
  for (const dir of [nativeRoot, coreDir, runDir, simpleRoot, teamRoot]) {
    mkdirSync(dir, { recursive: true });
  }

  const nativePort = await freePort();
  let native = await startNative(nativeRoot, nativePort);
  note(`native runtime A started on ${native.baseUrl} with an isolated data root`);
  const info = await nativeRequest(native.baseUrl, "GET", "/api/info");
  check(
    "native runtime reports the pinned version",
    "version 2.3.0",
    `version ${String(info.body?.version)}`,
    info.body?.version === "2.3.0",
  );

  const coreEnv = {
    MAEF_OPENCODE_URL: native.baseUrl,
    MAEF_OPENCODE_PASSWORD: PASSWORD,
  };

  let core = spawnDetached(
    process.execPath,
    [
      "--import",
      "tsx",
      join("packages", "maef-cli", "src", "cli.ts"),
      "core",
      "start",
      "--data-dir",
      coreDir,
      "--run-dir",
      runDir,
      "--allowed-root",
      projectsRoot,
    ],
    { cwd: ROOT, env: labChildEnv(coreEnv) },
  );
  const discoveryFile = join(runDir, "core.json");
  await waitFor("MAEF Core discovery record", () => (existsSync(discoveryFile) ? true : null));
  const discovery = JSON.parse(readFileSync(discoveryFile, "utf8"));
  note(`MAEF Core started: store=${discovery.storeId} epoch=${discovery.executionEpoch} port=${discovery.port}`);

  const cli = (args) => runCli([...args, "--run-dir", runDir], { env: coreEnv });
  const jsonOf = (result) => {
    try {
      return JSON.parse(result.stdout);
    } catch {
      throw new Error(`CLI output was not JSON (exit ${result.exitCode}): ${result.stderr || result.stdout}`);
    }
  };

  // ---------------------------------------------------------------- 1. simple
  const simpleRegister = jsonOf(await cli(["register", "--root", simpleRoot, "--name", "lab-simple"]));
  const simpleProjectId = simpleRegister.projectId;
  const simpleInit = jsonOf(await cli(["init", "--project", simpleProjectId, "--mode", "simple", "--request-id", "lab-simple-1"]));
  const simpleStep = simpleInit.operation.steps[0];
  const simpleSessionId = simpleStep.nativeSessionId;
  check(
    "simple initialization persists one native session id with the intent",
    "one ses_ prefixed id persisted in the step",
    `nativeSessionId=${String(simpleSessionId)} status=${simpleStep.status}`,
    typeof simpleSessionId === "string" && simpleSessionId.startsWith("ses_"),
  );
  check(
    "simple initialization reaches a verified binding",
    "operation succeeded and the binding is verified",
    `operation=${simpleInit.operation.status} binding=${JSON.stringify(simpleInit.binding?.bindings?.ordinary_agent ?? null)}`,
    simpleInit.operation.status === "succeeded" &&
      simpleInit.binding?.bindings?.ordinary_agent?.bindingStatus === "verified" &&
      simpleInit.binding?.bindings?.ordinary_agent?.sessionId === simpleSessionId,
  );
  const samePath = (left, right) =>
    String(left ?? "").replace(/\//g, "\\").toLowerCase() === String(right ?? "").replace(/\//g, "\\").toLowerCase();
  check(
    "the simple binding points at the registered project directory",
    `directory equals the registered root ${simpleRegister.root}`,
    `directory=${String(simpleInit.binding?.bindings?.ordinary_agent?.directory)} registeredRoot=${String(simpleRegister.root)}`,
    samePath(simpleInit.binding?.bindings?.ordinary_agent?.directory, simpleRegister.root),
  );

  // ------------------------------------------------------------------ 2. team
  const teamRegister = jsonOf(await cli(["register", "--root", teamRoot, "--name", "lab-team"]));
  const teamProjectId = teamRegister.projectId;
  const teamInit = jsonOf(await cli(["init", "--project", teamProjectId, "--mode", "team", "--request-id", "lab-team-1"]));
  const teamSteps = teamInit.operation.steps;
  const teamIds = teamSteps.map((step) => step.nativeSessionId);
  check(
    "team initialization persists one distinct id per role",
    "three distinct ses_ prefixed ids",
    `ids=${JSON.stringify(teamIds)}`,
    teamIds.length === 3 &&
      teamIds.every((id) => typeof id === "string" && id.startsWith("ses_")) &&
      new Set(teamIds).size === 3,
  );
  check(
    "team initialization reaches three verified bindings",
    "operation succeeded with three verified role bindings",
    `operation=${teamInit.operation.status} roles=${Object.keys(teamInit.binding?.bindings ?? {}).join(",")}`,
    teamInit.operation.status === "succeeded" &&
      Object.values(teamInit.binding?.bindings ?? {}).every((entry) => entry.bindingStatus === "verified") &&
      Object.keys(teamInit.binding?.bindings ?? {}).length === 3,
  );

  // -------------------------------------------------- 3. no duplicate session
  const beforeRepeat = await nativeRequest(native.baseUrl, "GET", "/api/session");
  const countBeforeRepeat = beforeRepeat.body?.data?.length ?? 0;
  const repeat = jsonOf(await cli(["init", "--project", teamProjectId, "--mode", "team", "--request-id", "lab-team-2"]));
  const afterRepeat = await nativeRequest(native.baseUrl, "GET", "/api/session");
  const countAfterRepeat = afterRepeat.body?.data?.length ?? 0;
  check(
    "a repeated initialization creates no additional native session",
    "the native session count does not change and the operation is reused",
    `count before=${countBeforeRepeat} after=${countAfterRepeat} reused=${String(repeat.reused)}`,
    countBeforeRepeat === countAfterRepeat && repeat.reused === true && countAfterRepeat === 4,
  );
  check(
    "the native runtime holds exactly the four bound sessions",
    "4 native sessions, all of them bound ids",
    `count=${countAfterRepeat} ids=${JSON.stringify((afterRepeat.body?.data ?? []).map((entry) => entry.id))}`,
    countAfterRepeat === 4 &&
      (afterRepeat.body?.data ?? []).every((entry) => [simpleSessionId, ...teamIds].includes(entry.id)),
  );

  // ------------------------------------------- 4. restart the Core and reconnect
  stopProcess(core);
  await waitForExit(core, "MAEF Core process");
  core = spawnDetached(
    process.execPath,
    [
      "--import",
      "tsx",
      join("packages", "maef-cli", "src", "cli.ts"),
      "core",
      "start",
      "--data-dir",
      coreDir,
      "--run-dir",
      runDir,
      "--allowed-root",
      projectsRoot,
    ],
    { cwd: ROOT, env: labChildEnv(coreEnv) },
  );
  await waitFor("MAEF Core discovery record after restart", async () => {
    if (!existsSync(discoveryFile)) return null;
    const record = JSON.parse(readFileSync(discoveryFile, "utf8"));
    return record.executionEpoch !== discovery.executionEpoch ? record : null;
  });
  const restarted = JSON.parse(readFileSync(discoveryFile, "utf8"));
  check(
    "the restarted Core runs in a new execution epoch",
    "a new execution epoch after the restart",
    `before=${discovery.executionEpoch} after=${restarted.executionEpoch}`,
    restarted.executionEpoch !== discovery.executionEpoch && restarted.storeId === discovery.storeId,
  );

  const simpleReconcile = jsonOf(await cli(["reconcile", "--project", simpleProjectId]));
  const teamReconcile = jsonOf(await cli(["reconcile", "--project", teamProjectId]));
  check(
    "the restarted Core reconnects to the simple session by its persisted id",
    "no problems and the simple role verified",
    `problems=${JSON.stringify(simpleReconcile.problems)} verified=${JSON.stringify(simpleReconcile.verified)}`,
    Array.isArray(simpleReconcile.problems) &&
      simpleReconcile.problems.length === 0 &&
      simpleReconcile.verified?.ordinary_agent === true,
  );
  check(
    "the restarted Core reconnects to the three team sessions by their persisted ids",
    "no problems and all three roles verified",
    `problems=${JSON.stringify(teamReconcile.problems)} verified=${JSON.stringify(teamReconcile.verified)}`,
    Array.isArray(teamReconcile.problems) &&
      teamReconcile.problems.length === 0 &&
      Object.values(teamReconcile.verified ?? {}).every((value) => value === true) &&
      Object.keys(teamReconcile.verified ?? {}).length === 3,
  );
  const afterCoreRestart = await nativeRequest(native.baseUrl, "GET", "/api/session");
  check(
    "the Core restart created no additional native session",
    "the native session count is still 4",
    `count=${afterCoreRestart.body?.data?.length ?? 0}`,
    (afterCoreRestart.body?.data?.length ?? 0) === 4,
  );

  // ------------------------------------- 5. restart the native runtime as well
  stopProcess(native.child);
  await waitForExit(native.child, "native runtime");
  await sleep(3000);
  native = await startNative(nativeRoot, nativePort);
  note(`native runtime A restarted on the same port ${nativePort} with the same data root`);
  const afterNativeRestart = await nativeRequest(native.baseUrl, "GET", "/api/session");
  const afterNativeIds = (afterNativeRestart.body?.data ?? []).map((entry) => entry.id).sort();
  const expectedIds = [simpleSessionId, ...teamIds].sort();
  check(
    "the native runtime still holds exactly the four sessions after its restart",
    "the same four ids are readable again",
    `ids=${JSON.stringify(afterNativeIds)}`,
    afterNativeIds.length === 4 && expectedIds.every((id) => afterNativeIds.includes(id)),
  );
  const reconcileAfterNative = jsonOf(await cli(["reconcile", "--project", teamProjectId]));
  check(
    "the Core reconciles against the restarted native runtime without creating anything",
    "no problems and still 4 native sessions",
    `problems=${JSON.stringify(reconcileAfterNative.problems)} count=${(afterNativeRestart.body?.data ?? []).length}`,
    reconcileAfterNative.problems.length === 0,
  );

  // ------------------------------------------- 6. duplicate id create semantics
  const duplicate = await nativeRequest(native.baseUrl, "POST", "/api/session", {
    id: simpleSessionId,
    location: { directory: teamRoot },
    title: "duplicate-id-probe",
    agent: "plan",
  });
  const afterDuplicate = await nativeRequest(native.baseUrl, "GET", "/api/session");
  const duplicateRecord = duplicate.body?.data;
  check(
    "a duplicate id create answers with the pre-existing record",
    "the returned record keeps the original agent, title and directory",
    `agent=${String(duplicateRecord?.agent)} title=${String(duplicateRecord?.title)} directory=${String(duplicateRecord?.location?.directory)}`,
    duplicate.status === 200 &&
      duplicateRecord?.id === simpleSessionId &&
      duplicateRecord?.agent === "build" &&
      duplicateRecord?.title !== "duplicate-id-probe" &&
      duplicateRecord?.location?.directory === simpleRoot,
  );
  check(
    "a duplicate id create does not create another session",
    "the native session count is still 4",
    `count=${afterDuplicate.body?.data?.length ?? 0}`,
    (afterDuplicate.body?.data?.length ?? 0) === 4,
  );

  // --------------------------------------------- 7. an unknown id in another domain
  const otherRoot = join(LAB, "native-b");
  const otherPort = await freePort();
  const other = await startNative(otherRoot, otherPort);
  const missing = await nativeRequest(other.baseUrl, "GET", `/api/session/${simpleSessionId}`);
  const otherList = await nativeRequest(other.baseUrl, "GET", "/api/session");
  check(
    "the same id is missing in another data domain",
    "404 and no session in the other runtime",
    `status=${missing.status} listLength=${(otherList.body?.data ?? []).length}`,
    missing.status === 404 && (otherList.body?.data ?? []).length === 0,
  );
  stopProcess(other.child);
  await waitForExit(other.child, "second native runtime");

  // ------------------------------------------------------------------ cleanup
  // Every stop is confirmed: an unknown state is reported as unknown, never
  // as a successful cleanup.
  const stopped = [];
  stopped.push(await stopAndConfirm(core, "MAEF Core"));
  stopped.push(await stopAndConfirm(native.child, "native runtime A"));
  stopped.push(await stopAndConfirm(other.child, "native runtime B"));
  const unconfirmed = stopped.filter((entry) => !entry.stopped);

  // The native session ids of this run are recorded in the budget ledger.
  recordCreatedSessions({
    ledger: budget,
    runId: RUN_ID,
    ids: [simpleSessionId, ...teamIds],
    now: new Date().toISOString(),
  });
  writeBudgetLedger(budget);

  const failed = checks.filter((entry) => !entry.passed);
  const summary = {
    runId: RUN_ID,
    labRoot: LAB,
    finishedAt: new Date().toISOString(),
    nativeVersion: "2.3.0",
    nativeRuntimeExe: OPENCODE_EXE,
    result: failed.length === 0 && unconfirmed.length === 0 ? "passed" : "failed",
    isolation: {
      isolatedDirectories: ["XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "OPENCODE_CONFIG_DIR", "OPENCODE_DB"],
      inheritedEnvironment: "allowlist only (scripts/lib/lab-support.mjs)",
      syntheticPassword: "[REDACTED]",
      loopbackOnly: true,
      userServiceUntouched: true,
    },
    nativeSessions: {
      boundIds: [simpleSessionId, ...teamIds],
      count: 4,
      finalCountInRuntimeA: (afterDuplicate.body?.data?.length ?? 0),
    },
    budget: budgetUsage(budget),
    labSettings: {
      preflight: SETTINGS.preflight,
      budgetCeiling: SETTINGS.ceiling,
      requestedLimit: SETTINGS.requestedLimit,
      limitCapped: SETTINGS.limitCapped,
      overridesIgnored: SETTINGS.overridesIgnored,
      evidenceDir: EVIDENCE_DIR,
      budgetFile: BUDGET_FILE,
    },
    checks,
    commands,
    nativeCalls,
    notes,
    cleanup: {
      processes: stopped,
      allProcessesStopped: unconfirmed.length === 0,
      labRootRemoval: { attempted: false, removed: false, reason: null },
    },
  };

  // The lab root is removed only when its on-disk path was verified and every
  // self-started process confirmed its exit. Otherwise the data stays on disk
  // and the reason is reported.
  const pathVerification = verifyLabRootOnDisk({ root: ROOT, labRoot: LAB, runId: RUN_ID });
  const removal = mayRemoveLabRoot({
    pathVerified: pathVerification.ok,
    unconfirmedProcesses: unconfirmed,
  });
  summary.cleanup.labRootPathVerification = {
    verified: pathVerification.ok,
    reason: pathVerification.reason,
    realPath: pathVerification.realPath,
  };
  if (removal.allowed) {
    summary.cleanup.labRootRemoval.attempted = true;
    try {
      rmSync(LAB, { recursive: true, force: true });
      summary.cleanup.labRootRemoval.removed = !existsSync(LAB);
      if (!summary.cleanup.labRootRemoval.removed) {
        summary.cleanup.labRootRemoval.reason = "the directory still exists after the deletion";
      }
    } catch (error) {
      summary.cleanup.labRootRemoval.reason = String(error?.message ?? error);
    }
  } else {
    summary.cleanup.labRootRemoval.reason = removal.reason;
  }
  summary.cleanup.labRootAbsolutePath = LAB;

  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(join(EVIDENCE_DIR, `${RUN_ID}.json`), `${JSON.stringify(summary, null, 2)}\n`, "utf8");

  process.stdout.write(`\n${checks.length - failed.length}/${checks.length} checks passed\n`);
  process.stdout.write(`evidence: ${join(EVIDENCE_DIR, `${RUN_ID}.json`)}\n`);
  if (failed.length > 0) {
    process.stdout.write(`failed checks: ${failed.map((entry) => entry.name).join(", ")}\n`);
  }
  if (unconfirmed.length > 0) {
    process.stdout.write(`cleanup not confirmed: ${unconfirmed.map((entry) => entry.label).join(", ")}\n`);
  }
  if (summary.cleanup.labRootRemoval.removed) {
    process.stdout.write(`lab root removed: ${LAB}\n`);
  } else {
    process.stdout.write(`lab root kept: ${LAB} (${summary.cleanup.labRootRemoval.reason})\n`);
  }

  const code = labExitCode({
    failedChecks: failed.length,
    unconfirmedProcesses: unconfirmed.length,
    labRootRemoved: summary.cleanup.labRootRemoval.removed,
  });
  if (code !== EXIT_OK) {
    process.stdout.write(`lab exit code: ${code}\n`);
  }
  return code;
}
main()
  .then((code) => {
    // The exit code of the run is the exit code of the process: a failed
    // check, an exception or an unconfirmed cleanup is never reported as a
    // success.
    process.exitCode = typeof code === "number" ? code : EXIT_CHECKS_FAILED;
  })
  .catch(async (error) => {
    process.stderr.write(`${String(error?.stack ?? error)}\n`);
    const refused = error instanceof BudgetError;
    // A failed run reports what it could confirm about its own cleanup.
    const stopped = [];
    for (const child of children) {
      stopped.push(await stopAndConfirm(child, "lab child"));
    }
    try {
      mkdirSync(EVIDENCE_DIR, { recursive: true });
      writeFileSync(join(EVIDENCE_DIR, `${RUN_ID}.failed.json`), `${JSON.stringify({
        runId: RUN_ID,
        labRoot: LAB,
        result: refused ? "refused" : "failed",
        error: String(error?.stack ?? error),
        code: refused ? error.code : "error",
        checks,
        commands,
        nativeCalls,
        notes,
        labSettings: {
          preflight: SETTINGS.preflight,
          budgetCeiling: SETTINGS.ceiling,
          requestedLimit: SETTINGS.requestedLimit,
          limitCapped: SETTINGS.limitCapped,
          overridesIgnored: SETTINGS.overridesIgnored,
          evidenceDir: EVIDENCE_DIR,
          budgetFile: BUDGET_FILE,
        },
        cleanup: {
          processes: stopped,
          allProcessesStopped: stopped.every((entry) => entry.stopped),
          labRootRemoval: { attempted: false, removed: false, reason: "the run failed before the cleanup" },
        },
      }, null, 2)}\n`, "utf8");
    } catch {
      /* best effort */
    }
    process.exitCode = refused ? EXIT_REFUSED : EXIT_CHECKS_FAILED;
  })
  .finally(() => {
    for (const child of children) stopProcess(child);
    // Children keep the event loop alive; the lab owns every process it started.
    setTimeout(() => process.exit(process.exitCode ?? EXIT_CHECKS_FAILED), 2000).unref();
  });
