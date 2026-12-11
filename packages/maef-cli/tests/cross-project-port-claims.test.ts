/**
 * The ports of the machine are a fact of the machine, not of a project.
 *
 * The table of claims used to be kept per project: a round of one project
 * could take the port of a round of **another** project. That is what
 * happened in the third round of the demo — the demo froze the ports
 * 45104 and 45105, the instance of the demo stopped, a round of the
 * business project took the two ports, and the demo could not be continued
 * because the error said nothing about the port.
 *
 * These cases say what the framework does now: the table is read across
 * every project of the data root, and an error that no port is left in
 * the range says **who** holds the ports.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { allocateRoundPorts } from "../src/free-port.js";
import {
  claimRoundWithPorts,
  claimedPortsAcrossProjects,
  claimedPortsOfMachine,
  claimedPortsOfProject,
} from "../src/round-identity.js";

/** A round of one project that froze two ports. */
function writeRoundSpec(options: {
  readonly runtimeRoot: string;
  readonly projectRef: string;
  readonly runId: string;
  readonly instancePort: number;
  readonly corePort: number;
}): void {
  const dir = join(options.runtimeRoot, "projects", options.projectRef, "runs", options.runId, "materials", "managed");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "round-spec.json"),
    JSON.stringify({
      run_id: options.runId,
      instance_port: options.instancePort,
      core_port: options.corePort,
    }),
    "utf8",
  );
}

describe("the ports of the machine are held across the projects", () => {
  it("reads the ports of a round of another project", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-cross-"));
    const runtimeRoot = join(root, "runtime");
    writeRoundSpec({
      runtimeRoot,
      projectRef: "demo-project",
      runId: "demo-project-20261204-3",
      instancePort: 45104,
      corePort: 45105,
    });
    // The round of the demo is a round of another project: the table of
    // the machine holds its two ports all the same.
    expect(claimedPortsAcrossProjects({ runtimeRoot })).toEqual([45104, 45105]);
    // The reading of one project still says what that project holds.
    expect(claimedPortsOfProject({ projectRef: "demo-project", runtimeRoot }).sort()).toEqual([45104, 45105]);
    expect(claimedPortsOfProject({ projectRef: "meet-us", runtimeRoot })).toEqual([]);
  });

  it("says who holds a port", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-cross-b-"));
    const runtimeRoot = join(root, "runtime");
    writeRoundSpec({
      runtimeRoot,
      projectRef: "demo-project",
      runId: "demo-project-20261204-3",
      instancePort: 45104,
      corePort: 45105,
    });
    const claims = claimedPortsOfMachine({ runtimeRoot });
    expect(claims).toEqual([
      { port: 45104, projectRef: "demo-project", runId: "demo-project-20261204-3" },
      { port: 45105, projectRef: "demo-project", runId: "demo-project-20261204-3" },
    ]);
  });

  it("does not give a round of one project the port of a round of another project", async () => {
    const root = mkdtempSync(join(tmpdir(), "maef-cross-c-"));
    const runtimeRoot = join(root, "runtime");
    writeRoundSpec({
      runtimeRoot,
      projectRef: "demo-project",
      runId: "demo-project-20261204-3",
      instancePort: 45104,
      corePort: 45105,
    });
    const claimed = await claimRoundWithPorts({ projectRef: "meet-us", runtimeRoot });
    expect([claimed.instancePort, claimed.corePort]).not.toContain(45104);
    expect([claimed.instancePort, claimed.corePort]).not.toContain(45105);
  });

  it("says in the error who holds the ports of the range", async () => {
    await expect(
      allocateRoundPorts({
        range: { start: 45100, end: 45101 },
        exclude: [45100, 45101],
        holders: [
          { port: 45100, holder: "the round demo-project-20261204-3 of the project demo-project" },
          { port: 45101, holder: "the round demo-project-20261204-3 of the project demo-project" },
        ],
      }),
    ).rejects.toThrow(/45100 is held by the round demo-project-20261204-3/);
  });
});
