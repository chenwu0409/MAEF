/**
 * A sample of a type error in the tests of the package.
 *
 * The sample is not a test and it is not run: it is the proof that the type
 * gate of the package covers the tests. The gate of the package
 * (`tsconfig.tests.json`) reads the tests of the package; this file carries
 * the kind of error that the runs of run-43 and of run-44 found in the
 * tests, and the gate of the project runs the compiler over this sample and
 * asks for the error to be reported.
 *
 * The sample lives outside the tests on purpose: the gate of the package
 * reads `tests/**` and `src/**`, and a file that carries an error on
 * purpose may not be part of the tree that the gate reads.
 */

import { MAX_ENVELOPE_LENGTH } from "../../src/protocol.js";

/** The limit of the envelope, as far as a number of characters goes. */
export function limitOf(value: number): number {
  return Math.min(MAX_ENVELOPE_LENGTH, value);
}

/** The call that carries the error of the sample: a string where a number goes. */
export const wrong: number = limitOf("seven");
