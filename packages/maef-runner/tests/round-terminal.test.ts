import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ROUND_TERMINAL_FILE,
  readLatestTerminalRow,
  readTerminalRow,
  readTerminalRows,
  terminalRowPath,
  writeTerminalRow,
} from "../src/round-terminal";

/**
 * The terminal row of a round.
 *
 * The lesson of the real round `meetus-004-r8`: a round that stops
 * without a row leaves the reader with nothing -- no state, no name of
 * the one who stopped it, and no answer to the question whether the
 * round may go on.
 */

function roundDir(): string {
  return mkdtempSync(join(tmpdir(), "maef-round-terminal-"));
}

describe("the terminal row of a round", () => {
  it("writes the state, who stopped the round and whether it may be resumed", () => {
    const dir = roundDir();
    const file = writeTerminalRow(dir, {
      run_id: "run-1",
      state: "lost",
      who_stopped: "the process of the round was lost",
      resumable: true,
      reason: null,
      detail: "the run of the round was still active when the round ended",
      ended_at: "2026-12-03T00:00:00.000Z",
    });
    expect(file.endsWith(ROUND_TERMINAL_FILE)).toBe(true);
    const row = readTerminalRow(file);
    expect(row?.state).toBe("lost");
    expect(row?.resumable).toBe(true);
    expect(row?.who_stopped).toContain("lost");
  });

  it("says that a round that completed may not be resumed", () => {
    const dir = roundDir();
    const file = writeTerminalRow(dir, {
      run_id: "run-2",
      state: "completed",
      who_stopped: "the work loop of the round",
      resumable: false,
      reason: null,
      detail: "the round ended with every step in order",
      ended_at: "2026-12-03T00:00:00.000Z",
    });
    expect(readTerminalRow(file)?.resumable).toBe(false);
  });

  it("says that a round without a row is not a round that ended", () => {
    const dir = roundDir();
    expect(readTerminalRow(terminalRowPath(dir))).toBeNull();
  });

  it("refuses to read a row that is not a row", () => {
    const dir = roundDir();
    const file = terminalRowPath(dir);
    require("node:fs").writeFileSync(file, JSON.stringify({ state: "unknown" }), "utf8");
    expect(readTerminalRow(file)).toBeNull();
  });

  it("never replaces the row of an earlier attempt with the row of a later one", () => {
    const dir = roundDir();
    const first = writeTerminalRow(dir, {
      run_id: "run-3",
      state: "failed",
      who_stopped: "the host",
      resumable: true,
      reason: "MAEFRUN-WKL-001",
      detail: "the work loop of the round stopped with the code 1",
      ended_at: "2026-12-04T02:42:14.524Z",
      source: "resume",
    });
    const firstRow = readFileSync(first, "utf8");

    const second = writeTerminalRow(dir, {
      run_id: "run-3",
      state: "refused",
      who_stopped: "the host",
      resumable: false,
      reason: "MAEFRUN-APR-003",
      detail: "the approval record was written for other materials of the round",
      ended_at: "2026-12-04T03:24:16.983Z",
      source: "resume",
    });

    // The row of the first attempt is still the row of the first attempt.
    expect(readFileSync(first, "utf8")).toBe(firstRow);
    expect(second).not.toBe(first);
    // The two rows are in files of their own.
    expect(readTerminalRow(first)?.state).toBe("failed");
    expect(readTerminalRow(second)?.state).toBe("refused");
  });

  it("reads every row of a round in the order of the time they were written", () => {
    const dir = roundDir();
    writeTerminalRow(dir, {
      run_id: "run-4",
      state: "failed",
      who_stopped: "the host",
      resumable: true,
      reason: "MAEFRUN-WKL-001",
      detail: "the work loop of the round stopped with the code 1",
      ended_at: "2026-12-04T02:42:14.524Z",
      source: "resume",
    });
    writeTerminalRow(dir, {
      run_id: "run-4",
      state: "failed",
      who_stopped: "the host",
      resumable: true,
      reason: "MAEFRUN-WKL-001",
      detail: "the work loop of the round stopped with the code 1",
      ended_at: "2026-12-04T03:24:16.983Z",
      source: "resume",
    });
    const rows = readTerminalRows(dir);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.ended_at).toBe("2026-12-04T02:42:14.524Z");
    // The last row is the state of the round.
    expect(readLatestTerminalRow(dir)?.ended_at).toBe("2026-12-04T03:24:16.983Z");
    // Every row says which attempt wrote it.
    expect(rows.every((row) => row.source === "resume")).toBe(true);
  });
});
