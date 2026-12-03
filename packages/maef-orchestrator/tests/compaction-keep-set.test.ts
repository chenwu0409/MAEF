import { describe, expect, it } from "vitest";
import {
  buildKeepSet,
  renderKeepSetNote,
  zeroCompressionZoneOf,
  type ChangedFile,
} from "../src/compaction-keep-set";

/**
 * What survives a compaction.
 *
 * The rule the framework took out of the fourth round of the review:
 * a compaction keeps the **changes** of the session and never the whole
 * file, because keeping the whole file costs 1.252 times what the read
 * back costs, and keeping the changes costs 2.6%.
 */

function changed(overrides: Partial<ChangedFile> = {}): ChangedFile {
  return {
    path: "packages/maef-orchestrator/src/service.ts",
    sha256: "abc123",
    whole_chars: 40_000,
    change_chars: 1_040,
    changed_lines: 26,
    ...overrides,
  };
}

describe("the keep set of a compaction", () => {
  it("keeps the change of the session and not the whole file", () => {
    const set = buildKeepSet([changed()]);
    expect(set.entries).toHaveLength(1);
    expect(set.entries[0]!.kind).toBe("change");
    expect(set.entries[0]!.chars).toBe(1_040);
    expect(set.kept_chars).toBe(1_040);
    expect(set.whole_chars).toBe(40_000);
    expect(set.verdict).toBe("cheaper_than_whole");
  });

  it("says so when the keep set is not cheaper than the whole files", () => {
    const set = buildKeepSet([changed({ change_chars: 41_000 })]);
    expect(set.verdict).toBe("not_cheaper_than_whole");
    const note = renderKeepSetNote(set);
    expect(note).toContain("不比整份文件便宜");
    expect(note).toContain("1.252");
  });

  it("carries a hard constraint as a reference and never as a payload", () => {
    const set = buildKeepSet([
      changed({ path: "policies/coding-team.json", hard_constraint: true, change_chars: 9_000 }),
    ]);
    expect(set.entries[0]!.kind).toBe("hard_constraint");
    expect(set.entries[0]!.chars).toBe(0);
    expect(set.kept_chars).toBe(0);
    expect(zeroCompressionZoneOf([changed({ hard_constraint: true })])).toEqual([
      "packages/maef-orchestrator/src/service.ts",
    ]);
  });

  it("names the zero compression zone and the changed files in the note", () => {
    const set = buildKeepSet([
      changed({ path: "a.ts" }),
      changed({ path: "policies/coding-team.json", hard_constraint: true }),
    ]);
    const note = renderKeepSetNote(set);
    expect(note).toContain("零压缩区");
    expect(note).toContain("policies/coding-team.json");
    expect(note).toContain("a.ts");
    expect(note).toContain("2.6%");
  });

  it("keeps nothing for a session that changed nothing", () => {
    const set = buildKeepSet([]);
    expect(set.kept_chars).toBe(0);
    expect(set.verdict).toBe("cheaper_than_whole");
  });
});
