import { afterEach, expect, it, vi } from "vitest";
import { OpenCodeAdapter } from "../src/index.js";

afterEach(() => vi.unstubAllGlobals());

it("a reachable 2.3.0 server cannot manufacture a datastore identity from PID or host", async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ version: "2.3.0", pid: 123, hostname: "example" })));
  vi.stubGlobal("fetch", fetch);
  const adapter = new OpenCodeAdapter({ baseUrl: "http://127.0.0.1:1" });
  expect(await adapter.probe()).toMatchObject({ ok: false, detail: expect.stringContaining("NATIVE_DATA_IDENTITY_UNAVAILABLE") });
  await expect(adapter.createTopLevelSession({ directory: "fixture", agent: "build", title: "fixture" })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(adapter.describe().dataInstanceId).toBe("unresolved");
});

it("a different native version is rejected before any creation", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: "3.0.0" }))));
  expect(await new OpenCodeAdapter({ baseUrl: "http://127.0.0.1:1" }).probe()).toMatchObject({ ok: false, detail: expect.stringContaining("version mismatch") });
});
