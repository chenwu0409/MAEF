import { defineConfig } from "vitest/config";
import base from "./vitest.config.js";

/**
 * The run of the cases that need a machine with a native stand-in.
 *
 * The synthetic faults of the fixed command of the App-side upload build
 * a small program that answers as `adb` answers. A machine that cannot
 * start such a program cannot run those cases: they are skipped there,
 * and the run says why. This entry point runs only this file, with a
 * longer bound, so that the cases have the time they need on a machine
 * that can run them.
 */
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ["tests/app-upload-e2e/**/*.test.ts"],
    // The cases start a device and wait for it: they need more than the
    // ordinary bound of a test.
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
