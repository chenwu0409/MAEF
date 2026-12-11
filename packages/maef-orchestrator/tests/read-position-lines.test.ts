import { describe, expect, it } from "vitest";
import {
  mergeReadPositions,
  missingLinesOf,
  readPositionLedgerOf,
  renderReadPositionSection,
  writeReadPositionLedger,
} from "../src/read-position-ledger";

/**
 * The lines a role read.
 *
 * The measurement of the fourth round: **7.7%** of every read of a
 * session is a pure repeat of a hot file, and a host that remembers only
 * the file has to tell the role to open the whole file again. A host
 * that remembers the lines tells the role which lines it still lacks.
 */

describe("the lines of a reading", () => {
  it("remembers the lines of a body and names them in the section", () => {
    const delta = mergeReadPositions(
      "builder",
      [],
      [{ path: "a.ts", sha256: "one", chars: 900, lines: [{ from: 10, to: 40 }] }],
      1,
    );
    expect(delta.changed[0]!.lines).toEqual([{ from: 10, to: 40 }]);
    const section = renderReadPositionSection(delta, true);
    expect(section).toContain("行 10-40");
  });

  it("says which lines the role still does not have", () => {
    const missing = missingLinesOf([{ from: 10, to: 40 }], [{ from: 1, to: 100 }]);
    expect(missing).toEqual([
      { from: 1, to: 9 },
      { from: 41, to: 100 },
    ]);
  });

  it("says that the whole body is missing when nothing is known", () => {
    expect(missingLinesOf(undefined, [{ from: 1, to: 10 }])).toEqual([{ from: 1, to: 10 }]);
  });

  it("survives the round on the disk", () => {
    const dir = `${process.env["TEMP"] ?? "/tmp"}/maef-read-positions-${Date.now()}`;
    const file = `${dir}/read-positions.json`;
    const delta = mergeReadPositions(
      "builder",
      [],
      [{ path: "a.ts", sha256: "one", chars: 900, lines: [{ from: 1, to: 5 }] }],
      3,
    );
    writeReadPositionLedger(file, delta.ledger);
    const read = readPositionLedgerOf(file);
    expect(read.readable).toBe(true);
    expect(read.ledger.roles["builder"]?.[0]?.lines).toEqual([{ from: 1, to: 5 }]);
  });
});
