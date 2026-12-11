import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * The local extension of the pinned SOP runtime is replayable.
 *
 * The pinned runtime (`.sop/runtime/sop.py`) is an external artifact, and
 * `init` copies the pinned package over it. This project added one local,
 * append-only extension to it: the three generic functions that let the fixed
 * gate also check the project's own canonical books, plus the three call
 * sites that hang them on the gate.
 *
 * Before this was written down as data, that extension vanished silently:
 * the declaration file stayed in the repository, the books stopped being
 * checked, and nothing said so. The gate looked green while it had quietly
 * stopped doing the thing it was there to do.
 *
 * So the extension is now replayable, and this test proves both directions:
 *
 *  - **Green on the real repository.** The runtime is the pinned file with
 *    exactly this extension on it: taking the extension off reproduces the
 *    pinned file byte for byte, and replaying it reproduces the runtime byte
 *    for byte.
 *  - **Red on a wiped copy.** A runtime whose extension was removed -- what
 *    a re-sync of the pinned SOP leaves behind -- is refused, and the refusal
 *    says what is missing.
 *
 * The test drives the scripts of the extension rather than re-implementing
 * the replay rules: a second implementation would be a second source of
 * truth, and the second source is the one that goes stale.
 */

const ROOT = resolve(__dirname, "..", "..");
const EXTENSION_DIR = join(ROOT, "scripts", "sop-local-extension");
const RUNTIME = join(ROOT, ".sop", "runtime", "sop.py");

/** The python program that puts the extension on, or takes it off, a file. */
const PROBE = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import extension
manifest = extension.load_manifest()
lines = extension.read_lines(sys.argv[2])
mode = sys.argv[3]
if mode == "remove":
    print(json.dumps({"lines": extension.remove_operations(lines, manifest)}, ensure_ascii=False))
else:
    print(json.dumps({"lines": extension.apply_operations(lines, manifest)}, ensure_ascii=False))
`;

/** The python program that says whether a runtime holds the extension. */
const VERIFY = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
sys.path.insert(0, sys.argv[2])
import apply as extension_apply
manifest = extension_apply.load_manifest()
problems = extension_apply.verify(sys.argv[3], manifest)
print(json.dumps({"problems": problems}, ensure_ascii=False))
`;

/** What the extension scripts say about a runtime. */
function verifyRuntime(runtime: string): string[] {
  const result = spawnSync(
    "python",
    ["-c", VERIFY, EXTENSION_DIR, EXTENSION_DIR, runtime],
    { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
  );
  if (result.status !== 0) {
    throw new Error(`the extension could not be verified: ${result.stderr}`);
  }
  return JSON.parse(result.stdout).problems as string[];
}

/** The lines of a runtime with the extension taken off. */
function withoutExtension(runtime: string): string[] {
  const result = spawnSync(
    "python",
    ["-c", PROBE, EXTENSION_DIR, runtime, "remove"],
    { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
  );
  if (result.status !== 0) {
    throw new Error(`the extension could not be taken off: ${result.stderr}`);
  }
  return JSON.parse(result.stdout).lines as string[];
}

/** A copy of the repository that holds a runtime and the extension. */
function copyWith(runtime: string): string {
  const temp = mkdtempSync(join(tmpdir(), "maef-sop-extension-"));
  mkdirSync(join(temp, ".sop", "runtime"), { recursive: true });
  writeFileSync(join(temp, ".sop", "runtime", "sop.py"), runtime, "utf8");
  return temp;
}

describe("the local extension of the pinned SOP runtime is replayable", () => {
  it("pins the file it extends, and the extension itself", () => {
    const manifest = JSON.parse(
      readFileSync(join(EXTENSION_DIR, "manifest.json"), "utf8"),
    ) as {
      schema_version: number;
      extension_id: string;
      pinned: { sha256: string; commit: string; version: string };
      runtime: { path: string };
      operations: { id: string; kind: string; anchor_line: string }[];
    };
    expect(manifest.schema_version).toBe(1);
    expect(manifest.extension_id).toBeTruthy();
    expect(manifest.pinned.version).toBe("0.3.7");
    expect(manifest.pinned.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(manifest.runtime.path).toBe(".sop/runtime/sop.py");
    expect(manifest.operations.map((operation) => operation.id)).toEqual([
      "block",
      "release_scope_digest",
      "check_call",
      "sync_call",
      "narrow_placeholder",
    ]);
    for (const operation of manifest.operations) {
      expect(operation.anchor_line.length).toBeGreaterThan(0);
    }
  });

  it("says nothing about the real repository, because the extension is in place", () => {
    expect(verifyRuntime(RUNTIME)).toEqual([]);
  });

  it("takes the extension off and gets the pinned file back, byte for byte", () => {
    const manifest = JSON.parse(
      readFileSync(join(EXTENSION_DIR, "manifest.json"), "utf8"),
    ) as { pinned: { sha256: string } };
    const base = withoutExtension(RUNTIME);
    const digest = createHash("sha256").update(`${base.join("\n")}\n`).digest("hex");
    expect(digest).toBe(manifest.pinned.sha256);
  });

  it("fails when the extension was wiped off the runtime", () => {
    const base = withoutExtension(RUNTIME);
    const temp = copyWith(`${base.join("\n")}\n`);
    try {
      const problems = verifyRuntime(join(temp, ".sop", "runtime", "sop.py"));
      expect(problems.length).toBeGreaterThan(0);
      expect(problems.join("\n")).toContain("could not be taken off");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("fails when the extension was changed in the runtime", () => {
    const text = readFileSync(RUNTIME, "utf8");
    const changed = text.replace(
      "项目正本文档缺少章节: ",
      "项目正本文档缺少章节（改过）: ",
    );
    expect(changed).not.toBe(text);
    const temp = copyWith(changed);
    try {
      const problems = verifyRuntime(join(temp, ".sop", "runtime", "sop.py"));
      expect(problems.length).toBeGreaterThan(0);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
