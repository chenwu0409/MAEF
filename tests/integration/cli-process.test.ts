import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const execute = promisify(execFile);
it("real CLI processes share Core state, reject stale identity, and stop only the authenticated host", async () => {
  const root = mkdtempSync(join(tmpdir(), "maef-cli-process-"));
  const child = spawn(process.execPath, ["--import", "tsx", "tests/fixtures/core-host.ts", root], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const exited = once(child, "exit");
  let diagnostic = "";
  child.stderr.on("data", (data) => { diagnostic += String(data); });
  let exitedAlready = false;
  child.on("exit", () => { exitedAlready = true; });
  const run = async (...args: string[]) => {
    const result = await execute(process.execPath, ["--import", "tsx", "packages/maef-cli/src/cli.ts", ...args, "--run-dir", join(root, "run")], { timeout: 15_000, windowsHide: true });
    return JSON.parse(result.stdout);
  };
  try {
    await Promise.race([once(child.stdout, "data"), exited.then(() => { throw new Error(`fixture Core failed to start: ${diagnostic}`); })]);
    const info = await run("info");
    const contender = spawn(process.execPath, ["--import", "tsx", "tests/fixtures/core-host.ts", root, join(root, "other-run")], { stdio: "ignore", windowsHide: true });
    expect((await once(contender, "exit"))[0]).not.toBe(0);
    expect((await run("info")).executionEpoch).toBe(info.executionEpoch);
    const p = await run("register", "--root", root);
    const [created, concurrent] = await Promise.all([
      run("init", "--project", p.projectId, "--mode", "simple", "--request-id", "cli-a"),
      run("init", "--project", p.projectId, "--mode", "simple", "--request-id", "cli-concurrent"),
    ]);
    expect(concurrent.operation.operationId).toBe(created.operation.operationId);
    expect(created.operation.status).toBe("succeeded");
    expect((await run("status", "--project", p.projectId)).operation.operationId).toBe(created.operation.operationId);
    expect((await run("init", "--project", p.projectId, "--mode", "simple", "--request-id", "cli-b")).reused).toBe(true);
    const teamRoot = join(root, "team");
    mkdirSync(teamRoot);
    const team = await run("register", "--root", teamRoot);
    const initialized = await run("init", "--project", team.projectId, "--mode", "team", "--request-id", "team-a");
    expect(Object.keys(initialized.binding.bindings)).toHaveLength(3);
    expect((await run("reconcile", "--project", team.projectId)).problems).toEqual([]);

    const discoveryPath = join(root, "run", "core.json");
    const original = readFileSync(discoveryPath, "utf8");
    writeFileSync(discoveryPath, JSON.stringify({ ...JSON.parse(original), executionEpoch: "stale" }));
    await expect(run("core", "stop")).rejects.toThrow();
    writeFileSync(discoveryPath, original);
    expect((await run("info")).storeId).toBe(info.storeId);
    expect((await run("core", "stop")).stopped).toBe(true);
    expect((await exited)[0]).toBe(0);
  } finally {
    if (!exitedAlready) { child.kill(); await exited; }
    rmSync(root, { recursive: true, force: true });
  }
});
