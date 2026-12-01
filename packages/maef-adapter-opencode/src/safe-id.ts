/**
 * The safe name of a value.
 *
 * The identifier is the first twelve hexadecimal digits of the digest of
 * the value. It says which value it is to a reader that holds the same
 * value and it says nothing to a reader that does not: two names of the
 * same source have the same identifier and a name that a human invents
 * has an identifier that nobody can guess.
 *
 * The module is its own file because two modules of this package need it
 * and one of them is imported by the other: a name that lives in the
 * module of the carriers of the configuration could not be used by the
 * module of the routes without a cycle.
 */

import { createHash } from "node:crypto";

/** The safe name of a value. */
export function safeId(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

/**
 * The safe names of a list of values.
 *
 * The list keeps its order and it holds no name of its own: a caller
 * that wants to write the names into a diagnosis writes the identifiers
 * and the count.
 */
export function safeIds(values: readonly string[]): string[] {
  return values.map((value) => safeId(value));
}
