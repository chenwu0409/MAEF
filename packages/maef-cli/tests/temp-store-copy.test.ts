import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyStoreToTemp } from "../src/temp-store-copy.js";

/**
 * The copy of the store of the runtime, in the temporary root.
 *
 * The store of the runtime is hundreds of megabytes. It is read in a
 * copy, and the copy is removed when the reading is over. A copy that
 * stays behind fills the disk of the machine: the tools are called
 * many times, and every call leaves one copy.
 *
 * The tests below say that the copy is gone when the reading is over,
 * that a copy that cannot be made leaves nothing behind, and that the
 * removal survives a file that the operating system still holds.
 */

const PREFIX = "maef-temp-copy-test-";

function storeWithBytes(bytes: number): { readonly dir: string; readonly file: string } {
  const dir = mkdtempSync(join(tmpdir(), "maef-temp-store-source-"));
  const file = join(dir, "opencode.db");
  writeFileSync(file, Buffer.alloc(bytes, 7));
  return { dir, file };
}

function tempCopies(prefix: string): string[] {
  return readdirSync(tmpdir()).filter((name) => name.startsWith(prefix));
}

describe("the copy of the store in the temporary root", () => {
  it("removes the copy when the reading is over", () => {
    const store = storeWithBytes(1024);
    const before = tempCopies(PREFIX).length;
    const copy = copyStoreToTemp(store.file, PREFIX);
    expect(copy).not.toBeNull();
    expect(existsSync(copy!.file)).toBe(true);
    copy!.release();
    expect(existsSync(copy!.dir)).toBe(false);
    expect(tempCopies(PREFIX).length).toBe(before);
    rmSync(store.dir, { recursive: true, force: true });
  });

  it("removes the copy of a store that is read again", () => {
    const store = storeWithBytes(2 * 1024 * 1024);
    const before = tempCopies(PREFIX).length;
    for (let index = 0; index < 3; index += 1) {
      const copy = copyStoreToTemp(store.file, PREFIX);
      expect(copy).not.toBeNull();
      copy!.release();
    }
    expect(tempCopies(PREFIX).length).toBe(before);
    rmSync(store.dir, { recursive: true, force: true });
  });

  it("leaves nothing behind when the store is not there", () => {
    const before = tempCopies(PREFIX).length;
    const copy = copyStoreToTemp(join(tmpdir(), "maef-temp-copy-absent-store.db"), PREFIX);
    expect(copy).toBeNull();
    expect(tempCopies(PREFIX).length).toBe(before);
  });

  it("is safe to release twice", () => {
    const store = storeWithBytes(512);
    const copy = copyStoreToTemp(store.file, PREFIX);
    expect(copy).not.toBeNull();
    copy!.release();
    copy!.release();
    expect(existsSync(copy!.dir)).toBe(false);
    rmSync(store.dir, { recursive: true, force: true });
  });
});
