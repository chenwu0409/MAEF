import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ROUND_TERMINAL_FILE,
  readTerminalRow,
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
});
