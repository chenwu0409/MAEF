import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterEach, expect, it } from "vitest";
import { CoreInstanceLock } from "@maef/core";

const workspaces: string[] = [];
afterEach(() => {
  for (const path of workspaces.splice(0)) rmSync(path, { recursive: true, force: true });
});

it("an independent process holds the store lock until that process exits", async () => {
  const root = mkdtempSync(join(tmpdir(), "maef-lock-process-"));
  workspaces.push(root);
  const path = join(root, "store.lock");
  const child = spawn(process.execPath, ["--import", "tsx", "tests/fixtures/lock-holder.ts", path], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  try {
    const ready = await Promise.race([
      once(child.stdout, "data").then(([data]) => String(data)),
      once(child, "exit").then(() => { throw new Error("lock holder exited before ready"); }),
    ]);
    expect(ready).toContain("locked");
    expect(CoreInstanceLock.tryAcquire(path)).toBeNull();
    expect(CoreInstanceLock.tryAcquire(path)).toBeNull();
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
  }
  const next = CoreInstanceLock.tryAcquire(path);
  expect(next).not.toBeNull();
  next?.dispose();
});

it("a rejected contender cannot release another owner's lock", () => {
  const root = mkdtempSync(join(tmpdir(), "maef-lock-test-"));
  workspaces.push(root);
  const path = join(root, "store.lock");
  const owner = CoreInstanceLock.tryAcquire(path);
  expect(owner).not.toBeNull();
  try {
    expect(CoreInstanceLock.tryAcquire(path)).toBeNull();
    expect(CoreInstanceLock.tryAcquire(path)).toBeNull();
  } finally {
    owner?.dispose();
  }
  const next = CoreInstanceLock.tryAcquire(path);
  expect(next).not.toBeNull();
  next?.dispose();
});
