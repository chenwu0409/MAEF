// The database readback of the App-side upload run.
//
// It reads the rows that the App-side upload writes, straight from the
// database of the business system. It never calls the cloud vendor and never
// writes anything, so the reviewer may run it as often as it likes.
//
//   node check-app-upload-db.mjs
//   node check-app-upload-db.mjs --save <file>
//   node check-app-upload-db.mjs --compare <file>
//
// The password of the database comes from the environment (the user scope of
// the machine) and is never printed.
//
// The two modes with a file are what decides whether a failed run may be
// replayed. `--save` writes the state of the database and of the upload
// directory to a file, before the run; `--compare` reads that file and says
// whether the state changed. A run that changed the state has written
// business rows, and it is not replayed. A state that could not be read is
// "unknown", and an unknown state is not a licence to replay either: the
// replay of a run that wrote is a second upload of the same recording.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";

const MYSQL = "F:/devenvironment/mysql-8.0.33-winx64/bin/mysql.exe";
const UPLOADS = "F:/projects/meetusmvp/meet-us/Java/meetus-api/uploads";
const ELDER = "deec907b-6b2a-4a96-ba64-241c3af5029a";
const OWNER = "6";

function userScope(name) {
  try {
    return execFileSync(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command",
        `[Environment]::GetEnvironmentVariable('${name}','User')`],
      { encoding: "utf8" },
    ).trim();
  } catch {
    return "";
  }
}

const DB_PASSWORD = process.env.DB_PASSWORD || userScope("DB_PASSWORD");
const DB_USERNAME = process.env.DB_USERNAME || userScope("DB_USERNAME") || "meetus";

function query(sql) {
  const args = [
    "-h", "127.0.0.1", "-P", "3306", "--protocol=TCP",
    "--default-character-set=utf8mb4",
    "-u", DB_USERNAME,
    "-N", "-B", "-e", sql, "meetus",
  ];
  const out = execFileSync(MYSQL, args, {
    encoding: "utf8",
    env: { ...process.env, MYSQL_PWD: DB_PASSWORD },
  });
  return out
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line) => line.split("\t"));
}

function rows(sql) {
  try {
    return query(sql);
  } catch (error) {
    return [["error", String(error.message).slice(0, 200)]];
  }
}

function uploadFiles() {
  try {
    return readdirSync(UPLOADS)
      .map((name) => {
        const st = statSync(`${UPLOADS}/${name}`);
        return [name, String(st.size), st.mtime.toISOString()];
      })
      .sort((a, b) => (a[2] < b[2] ? 1 : -1))
      .slice(0, 10);
  } catch (error) {
    return [["error", String(error.message).slice(0, 200)]];
  }
}

const result = {
  interview_rows_of_the_elder: rows(
    `select id, status, source_file, created_by_user_id, created_at, deleted ` +
      `from elder_interview where elder_id='${ELDER}' order by created_at`,
  ),
  voice_resource_rows_of_the_owner: rows(
    `select id, resource_id, filename, owner_user_id, status, create_time ` +
      `from sys_voice_resource where owner_user_id=${OWNER} order by id`,
  ),
  counts: rows(
    `select 'elder_interview', count(*) from elder_interview ` +
      `union all select 'sys_voice_resource', count(*) from sys_voice_resource`,
  ),
  upload_files: uploadFiles(),
};

/**
 * The state of the business rows, as one string.
 *
 * The signature is null when a part of the state could not be read: a
 * state that could not be read is unknown, and an unknown state must not
 * be reported as "changed" nor as "unchanged".
 */
function signatureOf(state) {
  const parts = [
    state.interview_rows_of_the_elder,
    state.voice_resource_rows_of_the_owner,
    state.counts,
    state.upload_files,
  ];
  for (const part of parts) {
    for (const row of part) {
      if (row[0] === "error") return null;
    }
  }
  return JSON.stringify(parts);
}

const signature = signatureOf(result);
const args = process.argv.slice(2);
const saveAt = args.indexOf("--save");
const compareAt = args.indexOf("--compare");

if (saveAt >= 0) {
  const file = args[saveAt + 1];
  if (!file) {
    console.error("usage: node check-app-upload-db.mjs --save <file>");
    process.exit(2);
  }
  writeFileSync(
    file,
    `${JSON.stringify({ signature, saved_at: new Date().toISOString(), result }, null, 2)}\n`,
    "utf8",
  );
  console.log(JSON.stringify(result, null, 2));
  process.exit(signature === null ? 2 : 0);
}

if (compareAt >= 0) {
  const file = args[compareAt + 1];
  let baseline = null;
  try {
    baseline = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    baseline = null;
  }
  const changed =
    baseline && typeof baseline.signature === "string" && signature !== null
      ? baseline.signature !== signature
      : null;
  console.log(JSON.stringify(result, null, 2));
  console.log(changed === null ? "changed=unknown" : `changed=${changed}`);
  process.exit(changed === null ? 2 : 0);
}

console.log(JSON.stringify(result, null, 2));
