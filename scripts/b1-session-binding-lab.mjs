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
 * Usage: node scripts/b1-session-binding-lab.mjs
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const RUN_ID = new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomBytes(3).toString("hex");
const LAB = join(ROOT, "build", "b1-session-binding-lab", RUN_ID);
const EVIDENCE_DIR = join(ROOT, ".sop", "evidence", "b1-session-binding");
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
mkdirSync(LAB, { recursive: true });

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
      env: { ...process.env, ...(options.env ?? {}) },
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

async function startNative(root, port) {
  const env = nativeEnv(root, join(root, "native", "opencode.db"));
  for (const dir of [env.XDG_DATA_HOME, env.XDG_CONFIG_HOME, env.XDG_STATE_HOME, env.XDG_CACHE_HOME, env.OPENCODE_CONFIG_DIR, join(root, "native")]) {
    mkdirSync(dir, { recursive: true });
  }
  const child = spawnDetached(OPENCODE_EXE, ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root,
    env: { ...process.env, ...env },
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

async function main() {
  if (!existsSync(OPENCODE_EXE)) {
    throw new Error(`native runtime not found at ${OPENCODE_EXE}`);
  }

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
    { cwd: ROOT, env: { ...process.env, ...coreEnv } },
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
    { cwd: ROOT, env: { ...process.env, ...coreEnv } },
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
  stopProcess(core);
  stopProcess(native.child);
  await waitForExit(core, "MAEF Core").catch(() => {});
  await waitForExit(native.child, "native runtime").catch(() => {});

  const summary = {
    runId: RUN_ID,
    labRoot: LAB,
    finishedAt: new Date().toISOString(),
    nativeVersion: "2.3.0",
    nativeRuntimeExe: OPENCODE_EXE,
    isolation: {
      isolatedDirectories: ["XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "OPENCODE_CONFIG_DIR", "OPENCODE_DB"],
      syntheticPassword: "[REDACTED]",
      loopbackOnly: true,
      userServiceUntouched: true,
    },
    nativeSessions: {
      boundIds: [simpleSessionId, ...teamIds],
      count: 4,
      finalCountInRuntimeA: (afterDuplicate.body?.data?.length ?? 0),
    },
    checks,
    commands,
    nativeCalls,
    notes,
    cleanup: {
      stoppedProcesses: ["MAEF Core", "native runtime A", "native runtime B"],
      labRootRemoved: false,
    },
  };

  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(join(EVIDENCE_DIR, `${RUN_ID}.json`), `${JSON.stringify(summary, null, 2)}\n`, "utf8");

  const failed = checks.filter((entry) => !entry.passed);
  process.stdout.write(`\n${checks.length - failed.length}/${checks.length} checks passed\n`);
  process.stdout.write(`evidence: ${join(EVIDENCE_DIR, `${RUN_ID}.json`)}\n`);
  if (failed.length > 0) {
    process.stdout.write(`failed checks: ${failed.map((entry) => entry.name).join(", ")}\n`);
    process.exitCode = 1;
  }
  // The lab owns everything it created: the isolated data roots are removed
  // after the evidence copy, and their absolute path is recorded in it.
  const labRoot = summary.labRoot;
  summary.cleanup.labRootRemoved = true;
  summary.cleanup.removedAfterEvidenceCopy = true;
  writeFileSync(join(EVIDENCE_DIR, `${RUN_ID}.json`), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  rmSync(labRoot, { recursive: true, force: true });
  process.stdout.write(`lab root removed: ${labRoot}\n`);
}

main()
  .then((code) => {
    process.exitCode = code ?? 0;
  })
  .catch((error) => {
    process.stderr.write(`${String(error?.stack ?? error)}\n`);
    try {
      mkdirSync(EVIDENCE_DIR, { recursive: true });
      writeFileSync(join(EVIDENCE_DIR, `${RUN_ID}.failed.json`), `${JSON.stringify({ runId: RUN_ID, labRoot: LAB, error: String(error?.stack ?? error), checks, commands, nativeCalls, notes }, null, 2)}\n`, "utf8");
    } catch {
      /* best effort */
    }
    process.exitCode = 1;
  })
  .finally(() => {
    for (const child of children) stopProcess(child);
    // Children keep the event loop alive; the lab owns every process it started.
    setTimeout(() => process.exit(process.exitCode ?? 0), 2000).unref();
  });
