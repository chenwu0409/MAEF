/**
 * The layers of the writes of a round.
 *
 * A round that says "this round added no functionality" makes a claim
 * about **its own writes**. A comparison against the state of the whole
 * repository would also count the files that the host changed before the
 * round began, and a reader could not tell the two apart. The layers say
 * which is which: every changed file gets its moment of the last write,
 * a yes or no on whether it was written inside the window of the round,
 * and the writer that a write surface names — or, in words, the fact that
 * no writer may be named and that nobody verified the content.
 */

import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { layersOfWrites, modificationTimeOf } from "../src/lib/write-face.js";

/** A tree with a file of the write face and a file outside of it. */
function makeTree(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "maef-write-layers-"));
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "src", "a.ts"), "the product of the round\n", { encoding: "utf8" });
  writeFileSync(join(root, "docs", "b.md"), "the document of the round\n", { encoding: "utf8" });
  return {
    root,
    cleanup: () => {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // The temporary directory of a test is left to the operating system.
      }
    },
  };
}

describe("the layers of the writes of a round", () => {
  it("tells a write of this round from a write that happened before the round began", () => {
    const tree = makeTree();
    try {
      const before = Date.now() - 60_000;
      utimesSync(join(tree.root, "docs", "b.md"), before / 1000, before / 1000);
      const windowStart = Date.now() - 10_000;

      const layers = layersOfWrites({
        root: tree.root,
        changed: ["docs/b.md", "src/a.ts"],
        windowStartMs: windowStart,
        roleWriteFaces: [{ role: "builder", rules: ["src/**"] }],
      });

      const document = layers.find((layer) => layer.path === "docs/b.md");
      expect(document?.writtenInWindow).toBe(false);
      expect(document?.attribution).toContain("不计为本轮写入");

      const product = layers.find((layer) => layer.path === "src/a.ts");
      expect(product?.writtenInWindow).toBe(true);
      expect(product?.writer).toBe("builder");
      expect(product?.attribution).toContain("builder");
    } finally {
      tree.cleanup();
    }
  });

  it("says in words that no writer may be named when no write surface covers the file", () => {
    const tree = makeTree();
    try {
      const layers = layersOfWrites({
        root: tree.root,
        changed: ["src/a.ts"],
        windowStartMs: Date.now() - 60_000,
        roleWriteFaces: [{ role: "builder", rules: ["src/**"] }],
      });
      const only = layers[0];
      expect(only?.writer).toBe("builder");
    } finally {
      tree.cleanup();
    }

    const other = makeTree();
    try {
      const layers = layersOfWrites({
        root: other.root,
        changed: ["src/a.ts"],
        windowStartMs: Date.now() - 60_000,
        roleWriteFaces: [{ role: "builder", rules: ["docs/**"] }],
      });
      const only = layers[0];
      expect(only?.writer).toBeNull();
      expect(only?.attribution).toContain("写者不可归因");
      expect(only?.attribution).toContain("内容未被角色核验");
    } finally {
      other.cleanup();
    }
  });

  it("does not name a writer when two write surfaces cover the same file", () => {
    const tree = makeTree();
    try {
      const layers = layersOfWrites({
        root: tree.root,
        changed: ["src/a.ts"],
        windowStartMs: Date.now() - 60_000,
        roleWriteFaces: [
          { role: "builder", rules: ["src/**"] },
          { role: "guardian", rules: ["src/**"] },
        ],
      });
      expect(layers[0]?.writer).toBeNull();
      expect(layers[0]?.attribution).toContain("builder");
      expect(layers[0]?.attribution).toContain("guardian");
    } finally {
      tree.cleanup();
    }
  });

  it("gives the moment of the last write of the file, and no moment for a file that cannot be read", () => {
    const tree = makeTree();
    try {
      const moment = modificationTimeOf(tree.root, "src/a.ts");
      expect(moment).not.toBeNull();
      expect(modificationTimeOf(tree.root, "src/missing.ts")).toBeNull();

      const layers = layersOfWrites({
        root: tree.root,
        changed: ["src/missing.ts"],
        windowStartMs: Date.now() - 60_000,
      });
      expect(layers[0]?.modifiedAt).toBeNull();
      expect(layers[0]?.attribution).toContain("写入时刻不可归因");
    } finally {
      tree.cleanup();
    }
  });
});
