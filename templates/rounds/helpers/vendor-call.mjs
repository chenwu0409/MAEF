// The counted way to a call that reaches the vendor.
//
//   node vendor-call.mjs --role <role> --key <key> [--grant <grant.json>]
//
// The standing grant of the owner says which commands reach the vendor and
// how many times each of them may run in one round. This command is the
// only way to run one of them:
//
//   1. it reads the standing grant and finds the call by its key;
//   2. it counts the call in the ledger of the round;
//   3. it refuses the call when the count has reached the number that the
//      grant allows, and the command of the vendor does not run at all;
//   4. it runs the command of the vendor and records its exit code.
//
// The ledger of the round is the file named by MAEF_VENDOR_CALL_LEDGER, or
// the file `maef-vendor-calls.json` in the isolated home of the run. A call
// without a place to be counted is refused: an uncounted call is not an
// authorized call, and the count is never reset to make room for one.
//
// The standing grant is read at every call, so the number that is in force
// is the number that the owner reads in the grant.
//
// The exit codes:
//
//   0  the command of the vendor ran and said that it was all right
//   1  the command of the vendor ran and failed
//   2  the command was used wrongly, or the grant does not name the call
//   4  the call was refused: the number of the grant is used up
//   5  the call was refused: there is no ledger to count it in

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_GRANT = resolve(HERE, "..", "standing-grants.json");

const EXIT_USAGE = 2;
const EXIT_REFUSED = 4;
const EXIT_NO_LEDGER = 5;

/** Say that the call did not happen, and say why. */
function stop(code, exitCode, message, extra) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: code, message, ...(extra || {}) })}\n`);
  process.exit(exitCode);
}

const argumentsOfTheCommandLine = process.argv.slice(2);

/** The value that follows a flag, or an empty string. */
function valueOf(flag) {
  const at = argumentsOfTheCommandLine.indexOf(flag);
  if (at < 0 || at + 1 >= argumentsOfTheCommandLine.length) return "";
  return String(argumentsOfTheCommandLine[at + 1] ?? "");
}

const role = valueOf("--role").trim();
const key = valueOf("--key").trim();
const grantFile = resolve(valueOf("--grant").trim() || DEFAULT_GRANT);

if (role === "" || key === "") {
  stop(
    "usage",
    EXIT_USAGE,
    "the command needs the role and the key of the call: --role <role> --key <key>",
    { usage: "vendor-call.cmd --role <role> --key <key> [--grant <grant.json>]" },
  );
}

let grant;
try {
  grant = JSON.parse(readFileSync(grantFile, "utf8"));
} catch (error) {
  stop("grant_unreadable", EXIT_USAGE, `the standing grant cannot be read: ${grantFile}`, {
    grant_file: grantFile,
    detail: String(error.message),
  });
}

const roleGrant = grant?.roles?.[role];
const calls = Array.isArray(roleGrant?.vendor_bearing_commands) ? roleGrant.vendor_bearing_commands : [];
const entry = calls.find((candidate) => candidate && candidate.key === key);
if (!entry) {
  stop("grant_without_call", EXIT_USAGE, `the standing grant does not name the call ${role}/${key}`, {
    grant_file: grantFile,
    role,
    key,
  });
}
const vendorCommand = typeof entry.vendor_command === "string" ? entry.vendor_command.trim() : "";
if (vendorCommand === "") {
  stop("grant_without_command", EXIT_USAGE, `the call ${role}/${key} of the standing grant names no command of the vendor`, {
    grant_file: grantFile,
    role,
    key,
  });
}
const maxCalls = entry.max_calls_per_round;
if (!Number.isInteger(maxCalls) || maxCalls < 0) {
  stop("grant_without_number", EXIT_USAGE, `the call ${role}/${key} of the standing grant names no number of calls`, {
    grant_file: grantFile,
    role,
    key,
  });
}

/** The file that holds the counts of this round, or null when there is none. */
function ledgerFileOf() {
  const named = (process.env.MAEF_VENDOR_CALL_LEDGER || "").trim();
  if (named !== "") return resolve(named);
  const home = (process.env.HOME || process.env.USERPROFILE || "").trim();
  if (home !== "") return join(resolve(home), "maef-vendor-calls.json");
  return null;
}

const ledgerFile = ledgerFileOf();
if (ledgerFile === null) {
  stop(
    "no_ledger",
    EXIT_NO_LEDGER,
    "there is no place to count the call in: the environment names neither the ledger of the round nor the home of the run",
    { role, key },
  );
}

/** The ledger of the round; a ledger that cannot be read is never reset. */
function readLedger(file) {
  if (!existsSync(file)) return { version: 1, calls: {} };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    stop("ledger_unreadable", EXIT_NO_LEDGER, `the ledger of the round cannot be read: ${file}`, {
      ledger_file: file,
      detail: String(error.message),
    });
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    stop("ledger_unreadable", EXIT_NO_LEDGER, `the ledger of the round does not hold the counts: ${file}`, {
      ledger_file: file,
    });
  }
  const counts = parsed.calls;
  if (counts === null || typeof counts !== "object" || Array.isArray(counts)) {
    stop("ledger_unreadable", EXIT_NO_LEDGER, `the ledger of the round does not hold the counts: ${file}`, {
      ledger_file: file,
    });
  }
  return parsed;
}

/** Write the ledger, so that a crash cannot lose a count. */
function writeLedger(file, ledger) {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  renameSync(temporary, file);
}

const callId = `${role}/${key}`;
const ledger = readLedger(ledgerFile);
const record = ledger.calls[callId] !== null && typeof ledger.calls[callId] === "object"
  ? ledger.calls[callId]
  : { calls: 0, max_calls_per_round: maxCalls, history: [] };
const usedCalls = Number.isInteger(record.calls) ? record.calls : 0;
const history = Array.isArray(record.history) ? record.history : [];

if (usedCalls >= maxCalls) {
  record.calls = usedCalls;
  record.max_calls_per_round = maxCalls;
  record.history = [...history, { at: new Date().toISOString(), refused: true }];
  ledger.calls[callId] = record;
  writeLedger(ledgerFile, ledger);
  stop(
    "call_refused",
    EXIT_REFUSED,
    `the call ${callId} has already used ${usedCalls} of the ${maxCalls} calls that the standing grant allows in one round`,
    { call: callId, calls: usedCalls, max_calls_per_round: maxCalls, ledger_file: ledgerFile },
  );
}

// The count is taken before the command of the vendor runs: a call that
// crashes the machine is still a call that reached the vendor.
const startedAt = new Date().toISOString();
record.calls = usedCalls + 1;
record.max_calls_per_round = maxCalls;
record.history = [...history, { at: startedAt, started: true }];
ledger.calls[callId] = record;
writeLedger(ledgerFile, ledger);

const result = spawnSync(vendorCommand, { shell: true, stdio: "inherit" });
const exitCode = typeof result.status === "number" ? result.status : 1;
record.history = [
  ...record.history.slice(0, -1),
  { at: startedAt, exit_code: exitCode, error: result.error ? String(result.error.message) : "" },
];
ledger.calls[callId] = record;
writeLedger(ledgerFile, ledger);

process.stdout.write(
  `${JSON.stringify({
    ok: exitCode === 0,
    vendor_call: callId,
    calls: record.calls,
    max_calls_per_round: maxCalls,
    exit_code: exitCode,
    ledger_file: ledgerFile,
  })}\n`,
);
process.exit(exitCode);
