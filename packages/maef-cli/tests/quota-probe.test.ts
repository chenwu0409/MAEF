import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { probeQuota, renderQuotaReading } from "../src/quota-probe";

/**
 * The upstream quota of a provider, read by one fixed probe.
 *
 * The probe talks to the provider once and it says one thing: whether the
 * plan had room at this moment. It never writes a number of remaining
 * quota, because no trusted source of that number is read. These tests
 * use a transport of their own: they do not talk to a provider.
 */

function withTempDir<T>(body: (directory: string) => T): T {
  const directory = mkdtempSync(join(tmpdir(), "maef-quota-"));
  try {
    return body(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function options(directory: string, extra: Record<string, unknown> = {}) {
  return {
    provider: "minimax-cn-coding-plan-go",
    model: "MiniMax-M2.7-highspeed",
    endpoint: "https://api.example.invalid/v1/chat/completions",
    credentialEnv: "MAEF_TEST_QUOTA_KEY",
    ledger: join(directory, "quota-ledger.jsonl"),
    ...extra,
  };
}

describe("the quota probe", () => {
  it("says available when the provider answers", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const fetchImpl = (async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: "pong" } }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch;
      const reading = await probeQuota({ ...options(directory), fetchImpl });
      expect(reading.state).toBe("available");
      expect(reading.ok).toBe(true);
      expect(reading.remaining).toBeNull();
      expect(reading.ledger).not.toBeNull();
    });
  });

  it("says exhausted when the provider says the quota is exhausted", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const fetchImpl = (async () =>
        new Response(JSON.stringify({ error: { message: "insufficient quota for the plan" } }), {
          status: 429,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch;
      const reading = await probeQuota({ ...options(directory), fetchImpl });
      expect(reading.state).toBe("exhausted");
      expect(reading.failure_category).toBe("quota_exhausted");
    });
  });

  it("says unknown when the credential is not there", async () => {
    withTempDir(async (directory) => {
      delete process.env["MAEF_TEST_QUOTA_KEY"];
      const fetchImpl = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
      const reading = await probeQuota({ ...options(directory), fetchImpl });
      expect(reading.state).toBe("unknown");
      expect(reading.ledger).toBeNull();
      // The ledger is not the problem here: the probe never asked.
      expect(reading.ledger_problem).toBe(false);
    });
  });

  it("says that the ledger is the problem when it cannot be read", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const ledger = join(directory, "quota-ledger.jsonl");
      mkdirSync(ledger);
      const fetchImpl = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
      const reading = await probeQuota({ ...options(directory, ledger), fetchImpl });
      expect(reading.state).toBe("unknown");
      expect(reading.ledger_problem).toBe(true);
      expect(reading.ledger).toBeNull();
    });
  });

  it("refuses a ledger it cannot read back", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const ledger = join(directory, "quota-ledger.jsonl");
      writeFileSync(ledger, "not a json line\n", "utf8");
      const fetchImpl = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
      const reading = await probeQuota({ ...options(directory, ledger), fetchImpl });
      // The file is readable as text, so the probe writes into it; the
      // reading says where it was written.
      expect(reading.ledger).toBe(ledger);
      expect(readFileSync(ledger, "utf8")).toContain("available");
    });
  });

  it("never writes the credential into the ledger", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const fetchImpl = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
      const reading = await probeQuota({ ...options(directory), fetchImpl });
      const text = readFileSync(reading.ledger as string, "utf8");
      expect(text).not.toContain("secret-value");
    });
  });

  it("renders the state in the words of the owner", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const fetchImpl = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
      const reading = await probeQuota({ ...options(directory), fetchImpl });
      const text = renderQuotaReading(reading);
      expect(text).toContain("可用");
      expect(text).toContain("剩余额度：未知");
    });
  });

  it("writes a copy of the reading into the round, when the host names one", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const fetchImpl = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
      // The snapshot of the round lives in the evidence of the round, and
      // the ledger keeps its own place: the snapshot is a copy.
      const snapshot = join(directory, "evidence", "quota-reading.json");
      const reading = await probeQuota({ ...options(directory), fetchImpl, snapshot });
      expect(reading.snapshot).toBe(snapshot);
      expect(reading.snapshot_problem).toBe(false);
      const copy = JSON.parse(readFileSync(snapshot, "utf8")) as {
        state: string;
        provider: string;
        snapshot: string;
      };
      expect(copy.state).toBe("available");
      expect(copy.provider).toBe("minimax-cn-coding-plan-go");
      expect(copy.snapshot).toBe(snapshot);
      // The ledger is still written the way it was.
      expect(readFileSync(join(directory, "quota-ledger.jsonl"), "utf8")).toContain("available");
    });
  });

  it("never writes the credential into the copy of the reading", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const fetchImpl = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
      const snapshot = join(directory, "evidence", "quota-reading.json");
      await probeQuota({ ...options(directory), fetchImpl, snapshot });
      expect(readFileSync(snapshot, "utf8")).not.toContain("secret-value");
    });
  });

  it("says that the copy could not be written, instead of hiding it", async () => {
    withTempDir(async (directory) => {
      process.env["MAEF_TEST_QUOTA_KEY"] = "secret-value";
      const fetchImpl = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
      // The snapshot is a file, and a file cannot be a directory.
      const snapshot = join(directory, "evidence");
      mkdirSync(snapshot, { recursive: true });
      const reading = await probeQuota({ ...options(directory), fetchImpl, snapshot });
      expect(reading.snapshot_problem).toBe(true);
      expect(reading.snapshot).toBeNull();
      // The reading itself was taken: the problem is the copy alone.
      expect(reading.state).toBe("available");
    });
  });
});
