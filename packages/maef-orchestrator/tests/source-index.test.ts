import { describe, expect, it } from "vitest";
import { buildSourceIndex, shapePackage } from "../src/source-index";

/**
 * The index of the sources of a package.
 *
 * The measurement of the fourth round: a package of sixteen risks
 * carried **4,048 characters** of the same source reference under every
 * risk, while the top level already listed the same files and versions.
 * The shape is fixed: the index at the top, a reference in every entry.
 */

describe("the shape of a package of the host", () => {
  it("lists a source once, even when many entries come from it", () => {
    const index = buildSourceIndex(
      [
        { id: "a", body: "one", source_path: "docs/a.md" },
        { id: "b", body: "two", source_path: "docs/a.md" },
        { id: "c", body: "three", source_path: "docs/b.md" },
      ],
      { "docs/a.md": { sha256: "sha-a", chars: 100 } },
    );
    expect(index.sources).toHaveLength(2);
    expect(index.sources[0]).toEqual({ path: "docs/a.md", sha256: "sha-a", chars: 100 });
  });

  it("leaves a reference in the entry and takes the source out of it", () => {
    const shaped = shapePackage(
      [
        { id: "a", body: "风险一 来源：docs/a.md", source_path: "docs/a.md" },
        { id: "b", body: "风险二 来源：docs/a.md", source_path: "docs/a.md" },
      ],
      { "docs/a.md": { sha256: "sha-a", chars: 100 } },
    );
    expect(shaped.entries[0]!.source?.path).toBe("docs/a.md");
    expect(shaped.entries[0]!.body).not.toContain("来源");
    expect(shaped.entries[1]!.body).not.toContain("来源");
    expect(shaped.saved_chars).toBeGreaterThan(0);
  });

  it("keeps an entry that has no source as it is", () => {
    const shaped = shapePackage([{ id: "a", body: "no source here" }]);
    expect(shaped.entries[0]!.body).toBe("no source here");
    expect(shaped.entries[0]!.source).toBeUndefined();
  });
});
