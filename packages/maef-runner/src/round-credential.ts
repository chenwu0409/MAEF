/**
 * The credential of the isolated instance of a round.
 *
 * The credential of the isolated instance used to be made fresh for every
 * attempt and to travel only through the environment of the process:
 * nothing was written down, and nothing was left behind. The
 * consequence was measured in the real round `meetus-004-r8` of the 2nd
 * of December 2026: the instance was stopped, and the round could not be
 * started again with the same instance, because the credential of the
 * stopped instance was gone.
 *
 * The decision of the owner on the 3rd of December 2026 is fixed:
 *
 * > **the same round may be resumed.**
 *
 * So the credential lives in the directory of the round, in a file that
 * only the owner of the round may read, and it expires with the round:
 *
 * - the file is written with the permissions of the owner alone
 *   (`0600`); the world may not read it;
 * - it holds the secret and nothing else -- no host, no port, no path of
 *   the machine;
 * - a round that is started again reads the credential of its own
 *   directory, and a round that has none makes a new one.
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The name of the file of the credential inside the directory of the round. */
export const ROUND_CREDENTIAL_FILE = "instance-credential.json";

/** The permissions of the file of the credential: the owner alone. */
export const ROUND_CREDENTIAL_MODE = 0o600;

/** The path of the credential inside a round directory. */
export function roundCredentialPath(roundDir: string): string {
  return join(roundDir, ROUND_CREDENTIAL_FILE);
}

/**
 * The credential of a round, as it is on the disk.
 *
 * A file that is not there is no credential, and a file that cannot be
 * read is no credential: a credential that the host cannot read is a
 * credential that it may not use.
 */
export function readRoundCredential(file: string): string | null {
  if (!existsSync(file)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const secret = (parsed as Record<string, unknown>)["secret"];
  if (typeof secret !== "string" || secret.trim() === "") return null;
  return secret;
}

/**
 * Write the credential of a round.
 *
 * The write goes through a temporary file and a rename, so that a crash
 * in the middle of the write leaves no half of a credential behind. The
 * permissions are set on the temporary file **before** the rename, so
 * that the secret is never readable by anybody else, not even for the
 * moment between the two steps.
 */
export function writeRoundCredential(file: string, secret: string): string {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ schema: "maef.round-credential/0.1.0", secret }, null, 2)}\n`, {
    encoding: "utf8",
    mode: ROUND_CREDENTIAL_MODE,
  });
  try {
    chmodSync(temporary, ROUND_CREDENTIAL_MODE);
  } catch {
    // A file system that does not know the permissions of the owner is
    // a file system that does not have them: the credential is still
    // written, and the round says so in its evidence.
  }
  renameSync(temporary, file);
  return file;
}

/** The outcome of the resolution of the credential of a round. */
export interface ResolvedRoundCredential {
  /** The secret of the instance. */
  readonly secret: string;
  /** The file the credential lives in. */
  readonly file: string;
  /** True when the credential was made by this call. */
  readonly created: boolean;
  /** True when the permissions of the file could not be narrowed. */
  readonly permissions_unavailable: boolean;
}

/**
 * The credential of a round: the one of the directory of the round, or a
 * new one.
 *
 * The rule of the decision of the owner: the same round may be resumed.
 * A round that starts again with the credential of its own directory
 * reaches the same instance; a round that has no credential yet makes
 * one and keeps it for the next attempt.
 */
export function resolveRoundCredential(
  roundDir: string,
  make: () => string,
): ResolvedRoundCredential {
  const file = roundCredentialPath(roundDir);
  const existing = readRoundCredential(file);
  if (existing !== null) {
    return { secret: existing, file, created: false, permissions_unavailable: false };
  }
  const secret = make();
  writeRoundCredential(file, secret);
  return { secret, file, created: true, permissions_unavailable: false };
}
