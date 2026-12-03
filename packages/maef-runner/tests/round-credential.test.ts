import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ROUND_CREDENTIAL_FILE,
  readRoundCredential,
  resolveRoundCredential,
  roundCredentialPath,
  writeRoundCredential,
} from "../src/round-credential";

/**
 * The credential of the isolated instance.
 *
 * The decision of the owner of the 3rd of December 2026: the same round
 * may be resumed. The credential therefore lives in the directory of the
 * round, with the permissions of the owner alone, and it expires with
 * the round.
 */

function roundDir(): string {
  return mkdtempSync(join(tmpdir(), "maef-round-credential-"));
}

describe("the credential of a round", () => {
  it("keeps the credential of the round in the directory of the round", () => {
    const dir = roundDir();
    const file = roundCredentialPath(dir);
    expect(file.endsWith(ROUND_CREDENTIAL_FILE)).toBe(true);
    writeRoundCredential(file, "secret-value");
    expect(readRoundCredential(file)).toBe("secret-value");
  });

  it("gives the same credential to a round that starts again", () => {
    const dir = roundDir();
    const first = resolveRoundCredential(dir, () => "first-secret");
    expect(first.created).toBe(true);
    const second = resolveRoundCredential(dir, () => "second-secret");
    expect(second.created).toBe(false);
    expect(second.secret).toBe("first-secret");
  });

  it("writes the file with the permissions of the owner alone", () => {
    const dir = roundDir();
    const file = roundCredentialPath(dir);
    writeRoundCredential(file, "secret-value");
    const mode = statSync(file).mode & 0o777;
    if (process.platform === "win32") {
      // The file system of Windows has no permission of the owner: the
      // mode it reports is its own. The rule that matters is the one of
      // the file systems that have it.
      expect(mode).toBeGreaterThan(0);
      return;
    }
    expect(mode & 0o077).toBe(0);
  });

  it("holds nothing but the secret", () => {
    const dir = roundDir();
    const file = roundCredentialPath(dir);
    writeRoundCredential(file, "secret-value");
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual(["schema", "secret"]);
  });

  it("treats a file that cannot be read as no credential", () => {
    const dir = roundDir();
    const file = roundCredentialPath(dir);
    writeRoundCredential(file, "secret-value");
    // A file that holds something else is a file that grants nothing.
    const broken = join(dir, "broken.json");
    require("node:fs").writeFileSync(broken, "{not json", "utf8");
    expect(readRoundCredential(broken)).toBeNull();
  });
});
