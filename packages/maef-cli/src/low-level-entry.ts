/**
 * The guard of the low-level entries.
 *
 * The request side has exactly one entry: `maef work-loop round-start`.
 * The four entries underneath it — `work-loop package`, `work-loop
 * prepare`, `work-loop start --config`, `work-loop resume-run` — ask
 * the host for ten values that the host has to derive by hand, and a
 * host that reads an older document picks one of them, fills half of
 * the values wrong, and learns it from a refusal.
 *
 * A pointer on the standard error was not enough: the host kept the
 * old command and the old values, and the pointer was one more line
 * among many. So the entries themselves refuse now: the exit code is
 * the code of a refusal (3), and the answer names the entry of the
 * request side and the command that serves the whole contract.
 *
 * The framework itself still uses the four entries: the runner starts
 * the work loop of a round with `work-loop start --config`, and the
 * verification of a release prepares the materials of a round with
 * `work-loop package` and `work-loop prepare`. Those callers are the
 * framework, not a host, and they say so with one environment entry
 * (`MAEF_FRAMEWORK_INTERNAL=1`) that the framework sets on the child
 * it starts. The entry is not a secret and it is not a permission:
 * it only says who is speaking.
 */

import { INTERNAL_CALL_ENV } from "../../maef-runner/dist/index.js";

export { INTERNAL_CALL_ENV };

/** The entries that are not the entry of the request side. */
export const LOW_LEVEL_ENTRIES: readonly string[] = [
  "maef work-loop package",
  "maef work-loop prepare",
  "maef work-loop start --config",
  "maef work-loop resume-run",
];

/**
 * Whether the caller is the framework itself.
 *
 * Only the framework sets this entry, and only on the child it starts.
 */
export function isInternalCall(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env[INTERNAL_CALL_ENV] ?? "") === "1";
}

/**
 * The refusal of a low-level entry, and whether it happened.
 *
 * `true` means the entry refused and the caller has to stop. `false`
 * means the caller is the framework, and the entry does its work.
 */
export function refuseLowLevelEntry(command: string): boolean {
  if (isInternalCall()) return false;
  process.stderr.write(
    `拒绝：\`${command}\` 是底层入口，请求侧请用 \`maef work-loop round-start\`（顺序与理由见 \`maef harness contract\`）。\n`,
  );
  return true;
}
