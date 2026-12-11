// The request file of a helper command.
//
// The parameters of a helper come from a request file, not from the command
// line: the whitelist of a round matches a command as a whole string, so a
// command that carried its parameters on the command line would need one
// grant line per parameter combination.
//
// Each role writes its request file in the place it may write:
//
//   builder   <project>/Java/meetus-api/target/maef-requests/<name>.json
//   guardian  <project>/Java/meetus-api/src/test/java/com/meetus/guardian/maef-requests/<name>.json
//
// The second place is inside the verification root of the reviewer, because
// the write face of the reviewer is that root and nothing else (D4).
//
// A helper reads the newest of the files that exist and names the file it
// used in its output, so that the reading is never ambiguous. The
// environment variable MAEF_REQUEST_FILE overrides the choice.

import { statSync } from "node:fs";
import { join } from "node:path";

/** Every place a request file of that name may live, in the order of the lookup. */
export function requestCandidates(projectRoot, name) {
  const candidates = [];
  if (process.env.MAEF_REQUEST_FILE) candidates.push(process.env.MAEF_REQUEST_FILE);
  candidates.push(join(projectRoot, "Java", "meetus-api", "target", "maef-requests", name));
  candidates.push(
    join(projectRoot, "Java", "meetus-api", "src", "test", "java", "com", "meetus", "guardian", "maef-requests", name),
  );
  return candidates;
}

/**
 * The request file to read: the newest one that exists.
 *
 * The result names every candidate, so that a helper that finds none can
 * tell the role where to write.
 */
export function pickRequestFile(projectRoot, name) {
  const candidates = requestCandidates(projectRoot, name);
  let chosen = null;
  let chosenMtime = -1;
  for (const candidate of candidates) {
    try {
      const stat = statSync(candidate);
      if (stat.mtimeMs > chosenMtime) {
        chosen = candidate;
        chosenMtime = stat.mtimeMs;
      }
    } catch {
      // A file that is not there is simply not a candidate.
    }
  }
  return { candidates, chosen };
}
