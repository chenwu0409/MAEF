import { afterEach, expect, it, vi } from "vitest";
import { OpenCodeAdapter } from "../src/index.js";

afterEach(() => vi.unstubAllGlobals());

it("a reachable 2.3.0 server cannot manufacture a datastore identity from PID or host", async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ version: "2.3.0", pid: 123, hostname: "example" })));
  vi.stubGlobal("fetch", fetch);
  const adapter = new OpenCodeAdapter({ baseUrl: "http://127.0.0.1:1" });
  const probe = await adapter.probe();
  expect(probe.ok).toBe(true);
  expect(probe.datastoreIdentity).toMatchObject({ status: "unproven" });
  expect(fetch).toHaveBeenCalledTimes(1);
  const description = adapter.describe();
  expect(description.datastoreIdentity.status).toBe("unproven");
  expect(JSON.stringify(description)).not.toContain("123");
  expect(JSON.stringify(description)).not.toContain("example");
});

it("a different native version is rejected before any creation", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: "3.0.0" }))));
  expect(await new OpenCodeAdapter({ baseUrl: "http://127.0.0.1:1" }).probe()).toMatchObject({ ok: false });
});

it("the create sends the caller supplied id to the native session route", async () => {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(
      JSON.stringify({
        data: {
          id: "ses_abc123",
          agent: "build",
          projectID: "prj_fake",
          parentID: undefined,
          location: { directory: "C:/work" },
          time: { created: 1_700_000_000_000 },
        },
      }),
      { status: 200 },
    );
  }));
  const adapter = new OpenCodeAdapter({ baseUrl: "http://127.0.0.1:9" });
  const created = await adapter.createTopLevelSession({
    sessionId: "ses_abc123",
    directory: "C:/work",
    agent: "build",
    title: "maef",
  });
  expect(calls[0]!.url).toBe("http://127.0.0.1:9/api/session");
  expect(calls[0]!.body).toMatchObject({ id: "ses_abc123", agent: "build" });
  expect(created).toMatchObject({
    sessionId: "ses_abc123",
    agent: "build",
    directory: "C:/work",
    parentId: null,
    nativeProjectId: "prj_fake",
    bindingStatus: "unverified",
  });
  expect(created.nativeCreatedAt).toBe(new Date(1_700_000_000_000).toISOString());
});

it("a session id that does not follow the native constraint is refused before the request", async () => {
  const fetch = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetch);
  const adapter = new OpenCodeAdapter({ baseUrl: "http://127.0.0.1:9" });
  await expect(
    adapter.createTopLevelSession({ sessionId: "nope", directory: "C:/work", agent: "build", title: "x" }),
  ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  expect(fetch).not.toHaveBeenCalled();
});

it("a missing record is reported as absent instead of an error", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
  const adapter = new OpenCodeAdapter({ baseUrl: "http://127.0.0.1:9" });
  expect(await adapter.getSession("ses_missing")).toBeNull();
});

it("a failing read-back is an error, not a missing record", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 500 })));
  const adapter = new OpenCodeAdapter({ baseUrl: "http://127.0.0.1:9" });
  await expect(adapter.getSession("ses_missing")).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" });
});
