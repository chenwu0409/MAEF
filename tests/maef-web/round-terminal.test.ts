import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import {
  ROUND_TERMINAL_FILE,
  readLatestTerminalRow,
  readTerminalRow,
  readTerminalRows,
} from "../../tools/maef-web/round-terminal.mjs";
import { ROUND_TERMINAL_STATES } from "../../tools/maef-web/round-state.mjs";

/**
 * The terminal rows of a round, read by the panel.
 *
 * The rows are written by the runner (`packages/maef-runner/src/round-terminal.ts`)
 * and read by the panel (`tools/maef-web/round-terminal.mjs`). The panel
 * is plain JavaScript and cannot import the runner, so the two readers
 * are kept in step here: the words they accept are compared with the
 * words the runner declares, so that a new state in one place cannot
 * quietly be unknown in the other.
 */

const RUNNER = join(process.cwd(), "packages", "maef-runner", "src", "round-terminal.ts");

function writeRow(dir: string, name: string, row: Record<string, unknown>): void {
  writeFileSync(join(dir, name), `${JSON.stringify(row, null, 2)}\n`, "utf8");
}

function aRow(endedAt: string, state = "lost"): Record<string, unknown> {
  return {
    schema: "maef.round-terminal/0.1.0",
    run_id: "maef-20261206-1",
    state,
    who_stopped: "the process of the round was lost",
    resumable: true,
    reason: "MAEFRUN-WKL-001",
    detail: "the run of the round was still active when the round ended",
    ended_at: endedAt,
    source: "run",
    default_action: "continue_the_same_round",
  };
}

describe("the terminal rows of a round, read by the panel", () => {
  it("reads the row of a round, with its state and whether it may go on", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-terminal-"));
    try {
      writeRow(dir, ROUND_TERMINAL_FILE, aRow("2026-12-06T03:39:55Z"));
      const row = readLatestTerminalRow(dir);
      expect(row?.state).toBe("lost");
      expect(row?.resumable).toBe(true);
      expect(row?.reason).toBe("MAEFRUN-WKL-001");
      expect(row?.ended_at).toBe("2026-12-06T03:39:55Z");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("takes the last row of a round that ran more than once", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-terminal-"));
    try {
      writeRow(dir, ROUND_TERMINAL_FILE, aRow("2026-12-06T01:00:00Z", "failed"));
      writeRow(dir, "terminal-state.2026-12-06T03-39-55Z.json", aRow("2026-12-06T03:39:55Z"));
      const rows = readTerminalRows(dir);
      expect(rows).toHaveLength(2);
      expect(readLatestTerminalRow(dir)?.ended_at).toBe("2026-12-06T03:39:55Z");
      expect(readLatestTerminalRow(dir)?.state).toBe("lost");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("says nothing about a round that wrote no row, and about a broken one", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-terminal-"));
    try {
      expect(readLatestTerminalRow(dir)).toBeNull();
      writeFileSync(join(dir, ROUND_TERMINAL_FILE), "{ not json", "utf8");
      expect(readLatestTerminalRow(dir)).toBeNull();
      writeRow(dir, ROUND_TERMINAL_FILE, { schema: "maef.round-terminal/0.1.0" });
      expect(readLatestTerminalRow(dir)).toBeNull();
      expect(readTerminalRow(join(dir, "no-such-file.json"))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts the same words the runner writes", () => {
    const source = readFileSync(RUNNER, "utf8");
    const declared = /export type RoundTerminalState =([^;]+);/.exec(source)?.[1] ?? "";
    const words = [...declared.matchAll(/"([a-z]+)"/g)].map((match) => match[1]!);
    expect(words.length).toBeGreaterThan(0);
    expect([...ROUND_TERMINAL_STATES].sort()).toEqual([...words].sort());
  });
});
