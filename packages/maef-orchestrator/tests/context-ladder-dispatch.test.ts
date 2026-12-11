import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import { decodeEnvelope } from "../src/protocol";
import { WorkLoopService } from "../src/service";
import { readPositionLedgerPath } from "../src/read-position-ledger";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The ladder and the read positions in the messages of a real run.
 *
 * The two readings of the host travel with every message of a run: the
 * band of the window that the payload of the host implies, and the place
 * where the role stands with its bodies.
 *
 * The test runs the synthetic stand-in of the three roles and watches the
 * messages that the host really wrote.
 */

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

describe("the readings of the host in the messages of a run", () => {
  it("writes the band of the window and the read positions into every message", async () => {
    const runDir = mkdtempSync(join(tmpdir(), "maef-ladder-"));
    const projectDir = mkdtempSync(join(tmpdir(), "maef-ladder-project-"));
    writeFixtureProject(projectDir, { taskRef: "task_ladder" });
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = WorkLoopService.open({
      runDir,
      port,
      epoch: "epoch_test",
      ownerId: "owner_test",
    });
    const input: WorkLoopStartInput = {
      taskRef: "task_ladder",
      projectRef: "project_ladder",
      projectDir,
      coreStoreId: "store_test",
      coreEpoch: "epoch_core_test",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: ROLES,
      policy: POLICY,
    };
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);

      // Every message of the run carries the two readings. The contract
      // of the run is the exception: it carries the text of the human as
      // it was written, and the text of the human is not a reading of the
      // host.
      expect(port.sends.length).toBeGreaterThan(0);
      let readings = 0;
      for (const send of port.sends) {
        const envelope = decodeEnvelope(send.text);
        expect(envelope).not.toBeNull();
        const kind = (envelope as { kind: string }).kind;
        const taskInput = (envelope as { task_input: string }).task_input;
        if (kind === "contract") {
          expect(taskInput).not.toContain("--- 水位");
          continue;
        }
        readings += 1;
        expect(taskInput).toContain("--- 水位（宿主自有读数）---");
        expect(taskInput).toContain("--- 已读位置 ---");
        // The line of the band says what was measured.
        expect(taskInput).toContain("窗口占用下界");
      }
      expect(readings).toBeGreaterThan(0);

      // The ledger of the positions is on the disk of the run.
      const ledgerFile = readPositionLedgerPath(runDir);
      expect(existsSync(ledgerFile)).toBe(true);
      const ledger = JSON.parse(readFileSync(ledgerFile, "utf8")) as {
        roles: Record<string, { path: string; sha256: string }[]>;
      };
      expect(Object.keys(ledger.roles).length).toBeGreaterThan(0);
      for (const positions of Object.values(ledger.roles)) {
        expect(positions.length).toBeGreaterThan(0);
        for (const position of positions) {
          expect(position.path).not.toBe("");
          expect(position.sha256).not.toBe("");
        }
      }

      // A role that got a second message is told what it may leave alone.
      const perRole = new Map<string, number>();
      for (const send of port.sends) {
        const envelope = decodeEnvelope(send.text);
        if ((envelope as { kind: string }).kind === "contract") continue;
        const taskInput = (envelope as { task_input: string }).task_input;
        const role = send.sessionId;
        const seen = (perRole.get(role) ?? 0) + 1;
        perRole.set(role, seen);
        if (seen > 1) {
          expect(taskInput).toMatch(/不用重读|没有新的正文/);
        }
      }
    } finally {
      service.close();
      rmSync(runDir, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
