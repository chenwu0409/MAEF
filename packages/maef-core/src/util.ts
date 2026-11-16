import { createHash, randomUUID, randomBytes } from "node:crypto";

export function sha256(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Digest over a stable JSON serialization (sorted keys). */
export function stableDigest(value: unknown): string {
  return sha256(stableStringify(value));
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    .join(",")}}`;
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "")}`;
}

/**
 * Generate a native-compatible session id.
 *
 * The pinned OpenCode 2.3.0 schema only requires a session id to start with
 * `ses` (`packages/schema/src/session-id.ts`). The value is random, carries no
 * credential and is not an authenticator: it is the lookup key that lets MAEF
 * reconnect to the session it created after an interruption or a restart.
 * It is generated once per intent and never regenerated.
 */
export function newNativeSessionId(): string {
  return `ses_${randomBytes(12).toString("hex")}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** URL-safe random token for local Core authentication. */
export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
