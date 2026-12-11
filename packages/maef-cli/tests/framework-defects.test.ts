/**
 * The four defects of the framework itself, one directed case each.
 *
 * These four are not the gap between the norm and the interface: they are
 * the framework doing something that made a round fail or die for a
 * reason that had nothing to do with the work of the round. Each one
 * cost a real round of this installation, and each one leaves a case
 * here that says what the framework does now.
 *
 * | the defect | what it cost | where the lesson is written down |
 * |---|---|---|
 * | F-1 the ports of two rounds collided | a round died before it began, with an error that said nothing about the port | `MAEFRUN-CFG-003`, `R-FIX-203` |
 * | F-2 the digest of a knowledge source did not match the version it declared | the round was refused while it ran | `R-FIX-203` (run-70r1) |
 * | F-3 the upstream plan had no room left | the round spent its whole budget and came back with **no reading at all** | `R-FIX-203` (run-70r2) |
 * | F-4 the file that the facts of the project come from was changed | the whole round was stopped by `baseline_version_mismatch` | `R-NW-31` |
 */

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeRoundFixture } from "../../maef-runner/tests/helpers.js";
import { allocateRoundPorts, RESERVED_PORTS } from "../src/free-port.js";
import { claimedPortsOfProject } from "../src/round-identity.js";
import { readKnowledgePreFlight } from "../src/knowledge-preflight.js";
import { probeQuotaBeforeRound, renderPreRunQuota } from "../src/pre-run-quota.js";

describe("F-1 the ports of two rounds collided", () => {
  it("gives two ports that are never the same and never a reserved one", async () => {
    const ports = await allocateRoundPorts();
    expect(ports.instancePort).not.toBe(ports.corePort);
    for (const port of [ports.instancePort, ports.corePort]) {
      expect(RESERVED_PORTS).not.toContain(port);
      expect(port).toBeGreaterThan(0);
      expect(port).toBeLessThanOrEqual(65535);
    }
  });

  it("does not take the port of a round of the same project that is still there", async () => {
    const root = mkdtempSync(join(tmpdir(), "maef-f1-"));
    const runtimeRoot = join(root, "runtime");
    const projectRef = "fixture";
    // A round of this project took two ports and wrote its spec. The spec
    // of a round lives under `materials/`, in the draft place and in the
    // frozen place — this is the layout the machine really writes.
    const roundDir = join(runtimeRoot, "projects", projectRef, "runs", "fixture-20261203-1", "materials");
    mkdirSync(join(roundDir, "spec"), { recursive: true });
    mkdirSync(join(roundDir, "managed"), { recursive: true });
    writeFileSync(
      join(roundDir, "spec", "round-spec.json"),
      JSON.stringify({ run_id: "fixture-20261203-1", instance_port: 45100, core_port: 45101 }),
      "utf8",
    );
    // The claim of that round is read out of its spec.
    expect(claimedPortsOfProject({ projectRef, runtimeRoot }).sort()).toEqual([45100, 45101]);
    // The next round of the same project does not take them.
    const ports = await allocateRoundPorts({
      exclude: claimedPortsOfProject({ projectRef, runtimeRoot }),
    });
    expect([ports.instancePort, ports.corePort]).not.toContain(45100);
    expect([ports.instancePort, ports.corePort]).not.toContain(45101);
  });

  it("reads the ports of the frozen spec of a round as well", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-f1b-"));
    const runtimeRoot = join(root, "runtime");
    const projectRef = "fixture";
    // A round that is frozen keeps its ports in the frozen spec, under
    // `materials/managed/`.
    const managedDir = join(runtimeRoot, "projects", projectRef, "runs", "fixture-20261203-2", "materials", "managed");
    mkdirSync(managedDir, { recursive: true });
    writeFileSync(
      join(managedDir, "round-spec.json"),
      JSON.stringify({ run_id: "fixture-20261203-2", instance_port: 45200, core_port: 45201 }),
      "utf8",
    );
    expect(claimedPortsOfProject({ projectRef, runtimeRoot }).sort()).toEqual([45200, 45201]);
  });

  it("reads the ports of a round that is being named right now", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-f1c-"));
    const runtimeRoot = join(root, "runtime");
    const projectRef = "fixture";
    // A round that is being prepared has no spec yet: the claim of that
    // round holds its two ports.
    const claimsDir = join(runtimeRoot, "projects", projectRef, "requests", ".claims");
    mkdirSync(claimsDir, { recursive: true });
    writeFileSync(
      join(claimsDir, "fixture-20261203-3.claim"),
      JSON.stringify({ run_id: "fixture-20261203-3", instance_port: 45300, core_port: 45301 }),
      "utf8",
    );
    expect(claimedPortsOfProject({ projectRef, runtimeRoot }).sort()).toEqual([45300, 45301]);
  });
});

describe("F-2 the digest of a knowledge source did not match the version it declared", () => {
  it("finds the mismatch before a round starts, and not in the middle of one", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-f2-"));
    const project = join(root, "project");
    mkdirSync(join(project, "docs"), { recursive: true });
    writeFileSync(join(project, "docs", "decision.md"), "the decision of the project\n", "utf8");
    // The manifest declares the digest of a content that the file does
    // not hold: the source was changed under the same version.
    writeFileSync(
      join(project, "docs", "facts.json"),
      JSON.stringify({
        facts: [
          {
            id: "decision-core",
            class: "decision",
            status: "current",
            version: "1.0.0",
            sha256: "a".repeat(64),
            source: "docs/decision.md",
          },
        ],
      }),
      "utf8",
    );
    const reading = readKnowledgePreFlight(project);
    expect(reading.manifest_present).toBe(true);
    expect(reading.ok).toBe(false);
    expect(reading.problems.length).toBe(1);
    expect(reading.problems[0]!.kind).toBe("digest_mismatch");
    expect(reading.problems[0]!.id).toBe("decision-core");
  });

  it("says that the project is in the state the manifest declares", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-f2b-"));
    const project = join(root, "project");
    mkdirSync(join(project, "docs"), { recursive: true });
    const content = "the decision of the project\n";
    writeFileSync(join(project, "docs", "decision.md"), content, "utf8");
    const { createHash } = require("node:crypto") as typeof import("node:crypto");
    writeFileSync(
      join(project, "docs", "facts.json"),
      JSON.stringify({
        facts: [
          {
            id: "decision-core",
            class: "decision",
            status: "current",
            version: "1.0.0",
            sha256: createHash("sha256").update(content, "utf8").digest("hex"),
            source: "docs/decision.md",
          },
        ],
      }),
      "utf8",
    );
    const reading = readKnowledgePreFlight(project);
    expect(reading.ok).toBe(true);
    expect(reading.problems).toEqual([]);
  });

  it("does not refuse a project that declares no facts at all", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-f2c-"));
    const project = join(root, "project");
    mkdirSync(project, { recursive: true });
    const reading = readKnowledgePreFlight(project);
    expect(reading.manifest_present).toBe(false);
    expect(reading.ok).toBe(false);
    expect(reading.problems[0]!.kind).toBe("manifest_missing");
  });
});

describe("F-3 the upstream plan had no room left", () => {
  it("leaves a reading of the exhausted plan, so that the round is not left with nothing", async () => {
    const fixture = makeRoundFixture();
    try {
      const fetchImpl = (async () =>
        new Response(JSON.stringify({ error: { message: "insufficient quota for the plan" } }), {
          status: 429,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch;
      const result = await probeQuotaBeforeRound({
        specFile: fixture.specFile,
        env: { ...process.env, MINIMAX_API_KEY_GO: "synthetic-value" },
        fetchImpl,
      });
      // A reading was taken, and it says that the plan had no room.
      expect(result.taken).toBe(true);
      expect(result.reading!.state).toBe("exhausted");
      expect(result.reading!.failure_category).toBe("quota_exhausted");
      // The reading is written down: the ledger of the quota and the copy
      // that the round carries.
      expect(result.ledger).toBeTruthy();
      expect(result.snapshot).toBeTruthy();
      expect(readFileSync(result.snapshot!, "utf8")).toContain("exhausted");
      // The value of the credential is in none of it.
      expect(JSON.stringify(result)).not.toContain("synthetic-value");
      // The line that the host sees says that only an exhausted plan
      // stops the round.
      const line = renderPreRunQuota(result);
      expect(line).toContain("额度触顶才挡开跑");
      expect(line).toContain("exhausted");
    } finally {
      fixture.cleanup();
    }
  });

  it("does not stop the round when the reading cannot be taken", async () => {
    const fixture = makeRoundFixture();
    try {
      const result = await probeQuotaBeforeRound({
        specFile: fixture.specFile,
        env: { ...process.env, MINIMAX_API_KEY_GO: "" },
      });
      // The credential is not there: the reading is missing, and a missing
      // reading is not a refusal.
      expect(result.taken).toBe(false);
      expect(result.reason).toBeTruthy();
      expect(renderPreRunQuota(result)).toContain("读数缺失不挡这一轮");
    } finally {
      fixture.cleanup();
    }
  });
});

describe("F-4 the file that the facts of the project come from was changed", () => {
  it("finds the changed source of a fact, and says which one", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-f4-"));
    const project = join(root, "project");
    mkdirSync(join(project, "docs"), { recursive: true });
    writeFileSync(join(project, "docs", "guide.md"), "the guide of the project\n", "utf8");
    writeFileSync(
      join(project, "docs", "facts.json"),
      JSON.stringify({
        facts: [
          {
            id: "guide-safety",
            class: "guide",
            status: "current",
            version: "1.0.0",
            sha256: "b".repeat(64),
            source: "docs/guide.md",
          },
        ],
      }),
      "utf8",
    );
    const reading = readKnowledgePreFlight(project);
    expect(reading.ok).toBe(false);
    expect(reading.problems[0]!.kind).toBe("digest_mismatch");
    expect(reading.problems[0]!.detail).toContain("guide-safety");
  });

  it("says that a source that is not there is a problem of its own", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-f4b-"));
    const project = join(root, "project");
    mkdirSync(join(project, "docs"), { recursive: true });
    writeFileSync(
      join(project, "docs", "facts.json"),
      JSON.stringify({
        facts: [
          {
            id: "guide-safety",
            class: "guide",
            status: "current",
            version: "1.0.0",
            sha256: "b".repeat(64),
            source: "docs/guide.md",
          },
        ],
      }),
      "utf8",
    );
    const reading = readKnowledgePreFlight(project);
    expect(reading.ok).toBe(false);
    expect(reading.problems[0]!.kind).toBe("source_missing");
  });
});
