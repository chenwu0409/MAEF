import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  mergeReadPositions,
  readPositionLedgerOf,
  readPositionLedgerPath,
  renderReadPositionSection,
  writeReadPositionLedger,
  type ReadPosition,
} from "../src/read-position-ledger";

/**
 * Where every role has read, and what changed since it read it.
 *
 * The ledger is the reading of the delivery: a body is written down as
 * delivered, never as read. A body whose digest did not move is a body
 * the role already has, and it is not opened again.
 *
 * The tests below hold three lines:
 *
 * - a body that did not change is told apart from a body that did;
 * - the ledger survives a round and a restart of the host;
 * - a ledger that cannot be read is said to be unreadable, and the round
 *   does not pretend that the position of the role is known.
 */

function positionsOf(paths: readonly string[], digest: string): readonly ReadPosition[] {
  return paths.map((path) => ({ path, sha256: digest, chars: 100, round: 1 }));
}

describe("the ledger of the read positions", () => {
  it("tells a body that did not change from a body that did", () => {
    const previous = positionsOf(["a.md", "b.md"], "same");
    const delta = mergeReadPositions(
      "builder",
      previous,
      [
        { path: "a.md", sha256: "same", chars: 100 },
        { path: "b.md", sha256: "moved", chars: 120 },
        { path: "c.md", sha256: "new", chars: 80 },
      ],
      2,
    );
    expect(delta.unchanged.map((entry) => entry.path)).toEqual(["a.md"]);
    expect(delta.changed.map((entry) => entry.path)).toEqual(["b.md", "c.md"]);
    // The round of a body that did not change is the round it came in.
    expect(delta.unchanged[0]!.round).toBe(1);
    expect(delta.changed.every((entry) => entry.round === 2)).toBe(true);
  });

  it("keeps the ledger of every role apart", () => {
    const roles = { guardian: positionsOf(["g.md"], "g") };
    const delta = mergeReadPositions(
      "builder",
      [],
      [{ path: "b.md", sha256: "b", chars: 10 }],
      1,
      roles,
    );
    expect(delta.ledger.roles["builder"]!.map((entry) => entry.path)).toEqual(["b.md"]);
    expect(delta.ledger.roles["guardian"]!.map((entry) => entry.path)).toEqual(["g.md"]);
  });

  it("survives the disk and comes back the same", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-read-positions-"));
    const file = readPositionLedgerPath(root);
    const delta = mergeReadPositions(
      "builder",
      [],
      [{ path: "a.md", sha256: "abc", chars: 42 }],
      3,
    );
    writeReadPositionLedger(file, delta.ledger);
    const stored = readPositionLedgerOf(file);
    expect(stored.readable).toBe(true);
    expect(stored.ledger.roles["builder"]![0]).toEqual({
      path: "a.md",
      sha256: "abc",
      chars: 42,
      round: 3,
    });
  });

  it("says that a ledger that cannot be read cannot be read", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-read-positions-"));
    const file = join(root, "tasks", "read-positions.json");
    mkdirSync(join(root, "tasks"), { recursive: true });
    writeFileSync(file, "{ this is not json", "utf8");
    const stored = readPositionLedgerOf(file);
    expect(stored.readable).toBe(false);
    expect(stored.ledger.roles).toEqual({});
  });

  it("tells the role what to open and what it may leave alone", () => {
    const delta = mergeReadPositions(
      "builder",
      positionsOf(["a.md"], "same"),
      [
        { path: "a.md", sha256: "same", chars: 100 },
        { path: "b.md", sha256: "moved", chars: 120 },
      ],
      2,
    );
    const section = renderReadPositionSection(delta, true);
    expect(section).toContain("需要读");
    expect(section).toContain("b.md");
    expect(section).toContain("不用重读");
    expect(section).toContain("a.md");
  });

  it("does not pretend that the position is known when the ledger is broken", () => {
    const delta = mergeReadPositions("builder", [], [], 1);
    const section = renderReadPositionSection(delta, false);
    expect(section).toContain("读不出来");
    expect(section).toContain("不假定任何位置");
  });

  it("keeps the section short when there is much to say", () => {
    const many = Array.from({ length: 200 }, (_, index) => ({
      path: `file-${index}.md`,
      sha256: "digest",
      chars: 10,
    }));
    const delta = mergeReadPositions("builder", [], many, 1);
    const section = renderReadPositionSection(delta, true, 400);
    expect(section.length).toBeLessThan(500);
    expect(section).toContain("台账全文");
  });

  it("writes the ledger of the run where the run may find it", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-read-positions-"));
    const file = readPositionLedgerPath(root);
    expect(file.endsWith(join("tasks", "read-positions.json"))).toBe(true);
    const before = readPositionLedgerOf(file);
    expect(before.readable).toBe(true);
    expect(before.ledger.roles).toEqual({});
  });

  it("keeps the bytes of the ledger readable", () => {
    const root = mkdtempSync(join(tmpdir(), "maef-read-positions-"));
    const file = readPositionLedgerPath(root);
    const delta = mergeReadPositions(
      "builder",
      [],
      [{ path: "a.md", sha256: "abc", chars: 42 }],
      1,
    );
    writeReadPositionLedger(file, delta.ledger);
    const parsed = JSON.parse(readFileSync(file, "utf8")) as {
      version: number;
      roles: Record<string, { path: string }[]>;
    };
    expect(parsed.version).toBe(1);
    expect(parsed.roles["builder"]![0]!.path).toBe("a.md");
  });
});
