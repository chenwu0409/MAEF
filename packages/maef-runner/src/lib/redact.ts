/**
 * The redaction of the evidence of the run.
 *
 * 提升自 `scripts/three-role-run-02/lib/redact.mjs`，原件留档未改。
 *
 * Two values must never appear in an evidence file, in a log line or in an
 * error message: the password of the isolated instance and the approved
 * credential. Both are replaced by a fixed marker. The marker is the same
 * in every place, so a reviewer can see that a value was removed without
 * learning the value.
 */

/** The marker that replaces a secret. */
export const REDACTED = "[REDACTED]";

/**
 * Replace every secret in a text.
 *
 * A secret that is shorter than four characters is ignored: a short string
 * would replace far too much of an ordinary text and would hide the failure
 * it is meant to expose.
 */
export function redact(text: unknown, secrets: string[] = []): string {
  let result = typeof text === "string" ? text : String(text ?? "");
  for (const secret of secrets) {
    if (typeof secret !== "string" || secret.length < 4) continue;
    result = result.split(secret).join(REDACTED);
  }
  return result;
}

/**
 * True when a text carries a secret.
 *
 * The scan is used on the evidence of the run: a hit is a failure of the
 * redaction and never a warning.
 *
 * The scan is **stricter** than the replacement on purpose. The
 * replacement removes the exact text of the secret; a secret that reaches
 * the output in another shape, in another case for example, would survive
 * the replacement and would be written into a file. Such a text is a hit as
 * well, and a hit is a refusal of the run and never a written file.
 */
export function leaks(text: unknown, secrets: string[] = []): boolean {
  const value = typeof text === "string" ? text : String(text ?? "");
  const lower = value.toLowerCase();
  for (const secret of secrets) {
    if (typeof secret !== "string" || secret.length < 4) continue;
    if (value.includes(secret)) return true;
    if (lower.includes(secret.toLowerCase())) return true;
  }
  return false;
}

/**
 * Replace every secret in a value of any shape.
 *
 * The redaction of the run is not limited to the two fields that carry a
 * secret on purpose: a message of a child, a reason of a failure or the
 * detail of a step may carry the secret as well. The whole payload is
 * therefore walked, and every string in it is redacted, whatever its depth.
 *
 * The keys of an object are redacted as well: a key that carries a secret
 * would carry it into a file just as a value would.
 */
export function redactDeep<T>(value: T, secrets: string[] = []): T {
  if (typeof value === "string") return redact(value, secrets) as unknown as T;
  if (Array.isArray(value)) {
    return value.map((entry) => redactDeep(entry, secrets)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[redact(key, secrets)] = redactDeep(entry, secrets);
    }
    return result as unknown as T;
  }
  return value;
}
