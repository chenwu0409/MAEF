/**
 * The routes that the quota probe may ask, and the reading that the probe
 * takes before a round starts.
 */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUOTA_ROUTES, quotaRouteOf, quotaRouteOfCredentialEnv } from "../src/quota-endpoints.js";
import { probeQuota } from "../src/quota-probe.js";

describe("the routes of the quota probe", () => {
  it("names the address and the variable of every route it has verified", () => {
    const go = quotaRouteOf("minimax-cn-coding-plan-go");
    expect(go).not.toBeNull();
    expect(go!.endpoint).toBe("https://api.minimax.cn/v1/chat/completions");
    expect(go!.credentialEnv).toBe("MINIMAX_API_KEY_GO");
    const starter = quotaRouteOf("minimax-cn-coding-plan");
    expect(starter!.credentialEnv).toBe("MINIMAX_API_KEY_STARTER");
    // The two packages differ in the variable and not in the address.
    expect(starter!.endpoint).toBe(go!.endpoint);
  });

  it("does not guess a route that it has not verified", () => {
    expect(quotaRouteOf("some-other-provider")).toBeNull();
    expect(quotaRouteOfCredentialEnv("SOME_OTHER_KEY")).toBeNull();
    expect(quotaRouteOfCredentialEnv("MINIMAX_API_KEY_GO")!.providerId).toBe("minimax-cn-coding-plan-go");
  });

  it("carries the place where every route was verified", () => {
    for (const route of QUOTA_ROUTES) {
      expect(route.evidence.length).toBeGreaterThan(0);
      for (const entry of route.evidence) expect(entry).toContain("docs/");
    }
  });
});

describe("the reading of an exhausted plan", () => {
  it("is a reading and not a missing reading", async () => {
    const directory = mkdtempSync(join(tmpdir(), "maef-quota-route-"));
    process.env["MINIMAX_API_KEY_GO"] = "secret-value";
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: "insufficient quota for the plan" } }), {
        status: 429,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;
    const route = quotaRouteOf("minimax-cn-coding-plan-go")!;
    const reading = await probeQuota({
      provider: route.providerId,
      model: "synthetic-model",
      endpoint: route.endpoint,
      credentialEnv: route.credentialEnv,
      ledger: join(directory, "quota-ledger.jsonl"),
      fetchImpl,
    });
    // The plan had no room: the reading says so, and it is a reading.
    expect(reading.state).toBe("exhausted");
    expect(reading.failure_category).toBe("quota_exhausted");
    // The value of the credential never enters the reading.
    expect(JSON.stringify(reading)).not.toContain("secret-value");
  });
});
