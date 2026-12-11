import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The counting wrapper of the calls that reach the vendor.
 *
 * The standing grant of the owner says how many times each command that
 * reaches the vendor may run in one round. The wrapper is the only way to
 * run one of them: it counts the call, refuses the call that is above the
 * number of the grant, and only then runs the command of the vendor.
 *
 * The tests below use a synthetic grant and a vendor that writes a marker
 * file, so that the reading says whether the vendor was reached at all.
 */

const WRAPPER = resolve("templates/rounds/helpers/vendor-call.mjs");

interface WrapperResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Run the wrapper the way a role runs it. */
function call(
  grantFile: string,
  key: string,
  env: Record<string, string | undefined>,
): WrapperResult {
  const result = spawnSync(
    process.execPath,
    [WRAPPER, "--grant", grantFile, "--role", "builder", "--key", key],
    { encoding: "utf8", env: { ...process.env, ...env } },
  );
  return {
    status: result.status === null ? -1 : result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

/** The last JSON line that the wrapper printed. */
function lastJson(text: string): Record<string, unknown> {
  const lines = text.trim().split("\n").filter((line) => line.trim().startsWith("{"));
  const last = lines[lines.length - 1];
  return JSON.parse(last) as Record<string, unknown>;
}

function syntheticGrant(root: string, marker: string): { grantFile: string; vendorScript: string } {
  const vendorScript = join(root, "fake-vendor.mjs");
  writeFileSync(
    vendorScript,
    [
      "import { appendFileSync } from 'node:fs';",
      `appendFileSync(${JSON.stringify(marker)}, 'called\\n', 'utf8');`,
      "process.stdout.write('vendor ran\\n');",
    ].join("\n"),
    "utf8",
  );
  const grantFile = join(root, "grant.json");
  const grant = {
    profile_id: "synthetic",
    roles: {
      orchestrator: { read: [], write: [], commands: [], network: [] },
      builder: {
        read: [],
        write: [],
        commands: [],
        network: [],
        vendor_bearing_commands: [
          {
            command: "cmd /c node vendor-call.cmd --role builder --key fake.parse",
            key: "fake.parse",
            vendor_command: `node "${vendorScript}"`,
            max_calls_per_round: 1,
          },
          {
            command: "cmd /c node vendor-call.cmd --role builder --key fake.report",
            key: "fake.report",
            vendor_command: `node "${vendorScript}"`,
            max_calls_per_round: 1,
          },
        ],
      },
      guardian: { read: [], write: [], commands: [], network: [] },
    },
  };
  writeFileSync(grantFile, JSON.stringify(grant), "utf8");
  return { grantFile, vendorScript };
}

describe("the counting wrapper of the calls that reach the vendor", () => {
  it("runs the vendor once and counts the call", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-vendor-count-"));
    const marker = join(root, "marker.txt");
    const { grantFile } = syntheticGrant(root, marker);
    const ledger = join(root, "ledger.json");
    const home = join(root, "home");
    mkdirSync(home, { recursive: true });

    const first = call(grantFile, "fake.parse", { MAEF_VENDOR_CALL_LEDGER: ledger, HOME: home });
    expect(first.status).toBe(0);
    expect(readFileSync(marker, "utf8").trim().split("\n")).toHaveLength(1);
    const counted = lastJson(first.stdout);
    expect(counted["ok"]).toBe(true);
    expect(counted["vendor_call"]).toBe("builder/fake.parse");
    expect(counted["calls"]).toBe(1);
    expect(counted["max_calls_per_round"]).toBe(1);

    const ledgerText = JSON.parse(readFileSync(ledger, "utf8")) as {
      calls: Record<string, { calls: number; history: { exit_code?: number }[] }>;
    };
    expect(ledgerText.calls["builder/fake.parse"]!.calls).toBe(1);
    expect(ledgerText.calls["builder/fake.parse"]!.history).toHaveLength(1);
  });

  it("refuses the call that is above the number of the grant, and the vendor does not run", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-vendor-count-"));
    const marker = join(root, "marker.txt");
    const { grantFile } = syntheticGrant(root, marker);
    const ledger = join(root, "ledger.json");

    expect(call(grantFile, "fake.parse", { MAEF_VENDOR_CALL_LEDGER: ledger }).status).toBe(0);
    const second = call(grantFile, "fake.parse", { MAEF_VENDOR_CALL_LEDGER: ledger });
    expect(second.status).toBe(4);
    const refused = lastJson(second.stdout);
    expect(refused["ok"]).toBe(false);
    expect(refused["error"]).toBe("call_refused");
    expect(refused["calls"]).toBe(1);
    // The vendor ran once, not twice.
    expect(readFileSync(marker, "utf8").trim().split("\n")).toHaveLength(1);
    const ledgerText = JSON.parse(readFileSync(ledger, "utf8")) as {
      calls: Record<string, { calls: number; history: { refused?: boolean }[] }>;
    };
    expect(ledgerText.calls["builder/fake.parse"]!.calls).toBe(1);
    expect(ledgerText.calls["builder/fake.parse"]!.history).toHaveLength(2);
    expect(ledgerText.calls["builder/fake.parse"]!.history[1]!.refused).toBe(true);
  });

  it("counts every call of the grant on its own", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-vendor-count-"));
    const marker = join(root, "marker.txt");
    const { grantFile } = syntheticGrant(root, marker);
    const ledger = join(root, "ledger.json");

    expect(call(grantFile, "fake.parse", { MAEF_VENDOR_CALL_LEDGER: ledger }).status).toBe(0);
    expect(call(grantFile, "fake.report", { MAEF_VENDOR_CALL_LEDGER: ledger }).status).toBe(0);
    expect(readFileSync(marker, "utf8").trim().split("\n")).toHaveLength(2);
    const ledgerText = JSON.parse(readFileSync(ledger, "utf8")) as {
      calls: Record<string, { calls: number }>;
    };
    expect(ledgerText.calls["builder/fake.parse"]!.calls).toBe(1);
    expect(ledgerText.calls["builder/fake.report"]!.calls).toBe(1);
  });

  it("refuses a call that the grant does not name, and the vendor does not run", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-vendor-count-"));
    const marker = join(root, "marker.txt");
    const { grantFile } = syntheticGrant(root, marker);
    const ledger = join(root, "ledger.json");

    const result = call(grantFile, "fake.unknown", { MAEF_VENDOR_CALL_LEDGER: ledger });
    expect(result.status).toBe(2);
    expect(lastJson(result.stdout)["error"]).toBe("grant_without_call");
    expect(existsSync(marker)).toBe(false);
  });

  it("refuses a call that has nowhere to be counted, and the vendor does not run", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-vendor-count-"));
    const marker = join(root, "marker.txt");
    const { grantFile } = syntheticGrant(root, marker);

    const result = call(grantFile, "fake.parse", {
      MAEF_VENDOR_CALL_LEDGER: "",
      HOME: "",
      USERPROFILE: "",
    });
    expect(result.status).toBe(5);
    expect(lastJson(result.stdout)["error"]).toBe("no_ledger");
    expect(existsSync(marker)).toBe(false);
  });

  it("counts the call in the home of the run when the environment names no ledger", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-vendor-count-"));
    const marker = join(root, "marker.txt");
    const { grantFile } = syntheticGrant(root, marker);
    const home = join(root, "home");
    mkdirSync(home, { recursive: true });

    const result = call(grantFile, "fake.parse", {
      MAEF_VENDOR_CALL_LEDGER: "",
      HOME: home,
      USERPROFILE: home,
    });
    expect(result.status).toBe(0);
    expect(existsSync(join(home, "maef-vendor-calls.json"))).toBe(true);
  });
});
