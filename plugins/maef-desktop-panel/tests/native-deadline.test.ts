import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCoreAccess, withDeadline } from "../src/core-access";

/**
 * The native session read has its own deadline.
 *
 * The synthetic server below accepts the request and then stalls: once in
 * the response headers and once in the middle of the response body. Both
 * must end as `unavailable` instead of loading forever. The deadline is
 * shortened by the test; no real desktop app and no real session are used.
 */

const TIMEOUT_MS = 250;

let native: Server;
let nativeUrl: string;
let workspace: string;

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "maef-native-deadline-"));
  native = createServer(() => {
    // The connection is accepted; the answer never arrives.
  });
  await new Promise<void>((resolve) => native.listen(0, "127.0.0.1", resolve));
  const address = native.address();
  if (address === null || typeof address === "string") throw new Error("the test server has no port");
  nativeUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => native.close(() => resolve()));
  rmSync(workspace, { recursive: true, force: true });
});

function access() {
  return createCoreAccess({
    runDir: join(workspace, "run"),
    scopePath: join(workspace, "panel-scope.json"),
    readTextFile: async () => null,
    realpath: async () => null,
    nativeServer: () => ({ url: nativeUrl, headers: {} }),
    nativeRequestTimeoutMs: TIMEOUT_MS,
  });
}

describe("the native session read", () => {
  it("ends as unavailable when the server never sends the response headers", async () => {
    const started = Date.now();
    const reply = await access().readTeamStatusForSession("ses_a");
    const elapsed = Date.now() - started;

    expect(reply.kind).toBe("unavailable");
    expect(elapsed).toBeLessThan(5_000);
    if (reply.kind === "unavailable") {
      expect(reply.detail).toContain(`did not answer within ${TIMEOUT_MS} ms`);
    }
  });

  it("ends as unavailable when the response body stalls in the middle", async () => {
    await new Promise<void>((resolve) => native.close(() => resolve()));
    native = createServer((_request, response) => {
      // The headers arrive, the body never ends.
      response.writeHead(200, { "content-type": "application/json", "content-length": "4096" });
      response.write('{"data":{"id":"ses_a"');
    });
    await new Promise<void>((resolve) => native.listen(0, "127.0.0.1", resolve));
    const address = native.address();
    if (address === null || typeof address === "string") throw new Error("the test server has no port");
    nativeUrl = `http://127.0.0.1:${address.port}`;

    const started = Date.now();
    const reply = await access().readTeamStatusForSession("ses_a");
    const elapsed = Date.now() - started;

    expect(reply.kind).toBe("unavailable");
    expect(elapsed).toBeLessThan(5_000);
    if (reply.kind === "unavailable") {
      expect(reply.detail).toContain(`stopped answering within ${TIMEOUT_MS} ms`);
    }
  });

  it("still lets the caller cancel the request", async () => {
    const controller = new AbortController();
    const pending = access().readTeamStatusForSession("ses_a", { signal: controller.signal });
    controller.abort();
    const reply = await pending;

    expect(reply.kind).toBe("unavailable");
    if (reply.kind === "unavailable") {
      expect(reply.detail).toContain("cancelled");
    }
  });
});

describe("the deadline helper", () => {
  it("reports a timeout and a cancellation apart", () => {
    const deadline = withDeadline(5, undefined);
    expect(deadline.timedOut()).toBe(false);
    expect(deadline.cancelled()).toBe(false);
    deadline.dispose();

    const controller = new AbortController();
    const cancelled = withDeadline(60_000, controller.signal);
    controller.abort();
    expect(cancelled.cancelled()).toBe(true);
    expect(cancelled.timedOut()).toBe(false);
    cancelled.dispose();
  });
});
