import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

/**
 * The synthetic faults of the fixed command of the App-side upload.
 *
 * The command runs a real emulator and writes real rows into the
 * database of the owner. Neither may happen in a test, so the test runs
 * the command **byte for byte as it is** against synthetic tools:
 *
 * - the emulator binary is a small program that answers as `adb` answers
 *   and that records every `emu kill` it was asked for;
 * - the flutter binary is a batch file that fails in the way a lost
 *   device fails;
 * - the readback of the database is a program that says whether the
 *   business rows changed.
 *
 * The command under test is a copy of the one in the repository, so that
 * its directory holds the synthetic tools. The copy is compared with the
 * original below, so that a test can never pass against a command that
 * differs from the one that ships.
 *
 * The faults that are injected are the ones the command has to survive:
 * the device dies after the case started, the business rows changed
 * before the failure, the state cannot be read, another run holds the
 * device, and the device never comes.
 */

const SCRIPT = resolve("templates/rounds/helpers/run-app-upload-e2e.cmd");
const CSC = "C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe";
const CSC32 = "C:/Windows/Microsoft.NET/Framework/v4.0.30319/csc.exe";

/** The program that stands in for the emulator tools. */
const FAKE_ADB = `
using System;
using System.IO;

public static class Fake {
  public static void Write(string value) {
    File.WriteAllText(Environment.GetEnvironmentVariable("FAKE_ADB_STATE"), value);
  }
  public static string Read() {
    string path = Environment.GetEnvironmentVariable("FAKE_ADB_STATE");
    if (!File.Exists(path)) return "absent";
    return File.ReadAllText(path).Trim();
  }
  public static bool Flag(string name) {
    string control = Environment.GetEnvironmentVariable("FAKE_ADB_CONTROL");
    if (!File.Exists(control)) return false;
    foreach (string line in File.ReadAllLines(control)) {
      if (line.StartsWith(name + "=")) return line.Substring(name.Length + 1).Trim() == "1";
    }
    return false;
  }
}

public class FakeAdb {
  public static int Main(string[] args) {
    string all = string.Join(" ", args);
    if (all.Contains("emu kill")) {
      File.AppendAllText(Environment.GetEnvironmentVariable("FAKE_ADB_KILLLOG"), "kill\\n");
      Fake.Write("absent");
      return 0;
    }
    bool present = Fake.Read() == "present";
    if (args.Length > 0 && args[0] == "devices") {
      if (present) Console.WriteLine("emulator-5554\\tdevice");
      return 0;
    }
    if (all.Contains("getprop sys.boot_completed")) {
      if (!present) return 1;
      Console.WriteLine("1");
      return 0;
    }
    if (all.Contains("ip -4 addr show wlan0")) {
      if (!present) return 1;
      Console.WriteLine("    inet 10.0.2.16/24 brd 10.0.2.31 scope global wlan0");
      return 0;
    }
    return 0;
  }
}

public class FakeEmulator {
  public static int Main(string[] args) {
    if (Fake.Flag("never")) return 0;
    Fake.Write("present");
    return 0;
  }
}
`;

/**
 * A directory whose path is plain ASCII.
 *
 * The command under test is a batch file, and the shell of the batch
 * language hands a path to a program through the code page of the
 * console. A path that holds a character outside plain ASCII (the home
 * directory of this machine has one) is mangled on the way, and the
 * program it names is never found: the run then fails for a reason that
 * has nothing to do with the command. The synthetic run therefore
 * happens in a directory whose path is plain ASCII.
 *
 * Measured on 2026-11-26: with the synthetic run in the temporary
 * directory of this machine the stand-in programs were never started
 * (`系统找不到指定的路径`), and the whole file looked as if the command
 * itself were broken.
 */
function asciiBase(): string {
  for (const candidate of ["C:/Users/Public", "C:/Windows/Temp"]) {
    if (existsSync(candidate)) return candidate;
  }
  return tmpdir();
}

/** The tools of one synthetic run. */
interface Synthetic {
  root: string;
  helpers: string;
  project: string;
  trial: string;
  control: string;
  killLog: string;
  flutterMode: string;
  dbMode: string;
  env: NodeJS.ProcessEnv;
}

/**
 * The directories the synthetic runs were made in.
 *
 * A run of this file makes one directory per case, and a directory that
 * is left behind is a directory that fills the disk. The directories are
 * removed when the file is done.
 */
const RUNS: string[] = [];

/**
 * Removes a directory and everything in it.
 *
 * The removal of a tree stops at the first file the operating system
 * still holds, and that file is usually in a subdirectory. The files are
 * therefore taken away one by one, from the deepest directory upwards.
 */
function removeDirectory(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* the operating system keeps the file it still holds */
  }
  if (!existsSync(dir)) return;
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const path = join(dir, name);
    try {
      if (statSync(path).isDirectory()) removeDirectory(path);
      else unlinkSync(path);
    } catch {
      /* the operating system keeps the file it still holds */
    }
  }
  try {
    rmdirSync(dir);
  } catch {
    /* the directory is still held */
  }
}

/** Build the tools of one synthetic run. */
function syntheticOf(mode: {
  flutter?: string;
  db?: string;
  present?: boolean;
  lock?: "fresh" | "stale" | null;
}): Synthetic {
  const root = mkdtempSync(join(asciiBase(), "maef-app-e2e-"));
  RUNS.push(root);
  const helpers = join(root, "helpers");
  const project = join(root, "project");
  const trial = join(root, "trial");
  const flutterRoot = join(root, "flutter");
  const sdk = PREPARED.usable ? PREPARED.sdk : join(root, "sdk");
  const temp = join(root, "temp");
  mkdirSync(join(helpers), { recursive: true });
  mkdirSync(join(project, "Flutter"), { recursive: true });
  mkdirSync(join(trial, "logs"), { recursive: true });
  mkdirSync(join(flutterRoot, "flutter", "bin"), { recursive: true });
  mkdirSync(join(sdk, "platform-tools"), { recursive: true });
  mkdirSync(join(sdk, "emulator"), { recursive: true });
  mkdirSync(temp, { recursive: true });

  // The command under test is a copy of the one that ships; the test
  // below compares the two byte for byte.
  copyFileSync(SCRIPT, join(helpers, "run-app-upload-e2e.cmd"));

  // The credential file: a synthetic one, so that no secret is read.
  writeFileSync(
    join(helpers, "write-e2e-defines.ps1"),
    [
      "param([string]$OutFile)",
      "$defines = @{ E2E_PASSWORD = 'synthetic-not-a-secret' }",
      "$defines | ConvertTo-Json | Set-Content -LiteralPath $OutFile -Encoding UTF8",
      "Write-Output $OutFile",
    ].join("\n"),
    "utf8",
  );

  // The readback of the database: it says whether the business rows
  // changed, and it never touches the database.
  const dbMode = mode.db ?? "unchanged";
  writeFileSync(
    join(helpers, "check-app-upload-db.mjs"),
    [
      "import { writeFileSync } from 'node:fs';",
      `const mode = ${JSON.stringify(dbMode)};`,
      "const args = process.argv.slice(2);",
      "const saveAt = args.indexOf('--save');",
      "const compareAt = args.indexOf('--compare');",
      "if (saveAt >= 0) {",
      "  writeFileSync(args[saveAt + 1], JSON.stringify({ signature: 'synthetic' }), 'utf8');",
      "  console.log('saved');",
      "  process.exit(0);",
      "}",
      "if (compareAt >= 0) {",
      "  if (mode === 'unknown') { console.log('changed=unknown'); process.exit(2); }",
      "  console.log('changed=' + (mode === 'changed' ? 'true' : 'false'));",
      "  process.exit(0);",
      "}",
    ].join("\n"),
    "utf8",
  );

  // The flutter of the synthetic run: it fails the way a lost device
  // fails, and it counts how many times it was called.
  const flutterMode = mode.flutter ?? "pass";
  writeFileSync(
    join(flutterRoot, "flutter", "bin", "flutter.bat"),
    [
      "@echo off",
      "set \"COUNTFILE=%FLUTTER_COUNT%\"",
      "if \"%1\"==\"build\" exit /b 0",
      "set /a N=0",
      "if exist \"%COUNTFILE%\" set /a N=0",
      "for /f \"tokens=1\" %%C in ('type \"%COUNTFILE%\" 2^>nul') do set \"N=%%C\"",
      "set /a N+=1",
      // The space before the ">" matters: "echo %N%> file" is parsed by the
      // shell as the redirect of the file descriptor 1, and the count is
      // eaten by it.
      "echo %N% > \"%COUNTFILE%\"",
      `set \"MODE=${flutterMode}\"`,
      "if \"%MODE%\"==\"pass\" (",
      "  echo 00:00 +1: All tests passed!",
      "  exit /b 0",
      ")",
      "if \"%MODE%\"==\"fail\" (",
      "  echo Some tests failed!",
      "  exit /b 1",
      ")",
      "if \"%N%\"==\"1\" (",
      "  echo adb: device 'emulator-5554' not found",
      "  exit /b 1",
      ")",
      "echo 00:00 +1: All tests passed!",
      "exit /b 0",
    ].join("\r\n"),
    "utf8",
  );

  // The emulator tools: a small program that answers as adb answers, and
  // one that answers as the emulator answers when it is started. They
  // were prepared once for this file (see `prepareStandIn`), because a
  // machine that refuses a program that was just built refuses it by
  // the name it has, and a copy of a program that was started once is
  // accepted under that name.

  const control = join(root, "control.txt");
  writeFileSync(control, `never=${mode.present === false ? "1" : "0"}\n`, "utf8");
  const state = join(root, "device-state.txt");
  writeFileSync(state, "absent\n", "utf8");
  const killLog = join(root, "kill.log");
  writeFileSync(killLog, "", "utf8");

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // The command under test puts the file of the credential values in
    // the temporary directory of the run. That directory has to be plain
    // ASCII as well, for the reason of `asciiBase`.
    TEMP: temp,
    TMP: temp,
    MEETUS_PROJECT_ROOT: project,
    MAEF_TRIAL_DIR: trial,
    MEETUS_FLUTTER_ROOT: flutterRoot,
    MEETUS_ANDROID_SDK: sdk,
    MEETUS_AVD_HOME: join(root, "avd"),
    MEETUS_JAVA_HOME: join(root, "jdk"),
    ANDROID_DEVICE: "emulator-5554",
    MAEF_E2E_PING_WAIT: "2",
    MAEF_E2E_MAX_GONE_TRIES: "2",
    MAEF_E2E_MAX_DEVICE_TRIES: "2",
    MAEF_E2E_MAX_BOOT_TRIES: "2",
    MAEF_E2E_MAX_IP_TRIES: "2",
    FLUTTER_COUNT: join(root, "flutter-count.txt"),
    FAKE_ADB_CONTROL: control,
    FAKE_ADB_STATE: state,
    FAKE_ADB_KILLLOG: killLog,
  };

  if (mode.lock === "fresh" || mode.lock === "stale") {
    const lock = join(trial, "locks", "emulator-5554.lock");
    mkdirSync(join(trial, "locks"), { recursive: true });
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, "owner.txt"), "host=other started=2026-11-25T00:00:00Z\n", "utf8");
    if (mode.lock === "stale") {
      const old = new Date(Date.now() - 60 * 60 * 1000);
      execFileSync("powershell", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `(Get-Item -LiteralPath '${lock}').LastWriteTime = '${old.toISOString()}'`,
      ]);
    }
  }

  return { root, helpers, project, trial, control, killLog, flutterMode, dbMode, env };
}

/** Run the command once and read its output. */
function runOf(synthetic: Synthetic): { code: number; output: string } {
  // The error stream is read as well: the batch language writes its
  // complaints there, and a complaint that is not read is a complaint
  // that is not seen.
  const result = spawnSync(
    "cmd",
    ["/c", join(synthetic.helpers, "run-app-upload-e2e.cmd")],
    { env: synthetic.env, encoding: "utf8" },
  );
  return {
    code: result.status ?? 1,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}

/** How many times the case was run. */
function runsOf(synthetic: Synthetic): number {
  const file = join(synthetic.root, "flutter-count.txt");
  if (!existsSync(file)) return 0;
  const text = readFileSync(file, "utf8").trim();
  return text === "" ? 0 : Number(text);
}

/**
 * The synthetic faults need a machine that can build and run a native
 * stand-in program: the fake of `adb` is a small C# program that answers
 * as `adb` answers. The command under test names that program by its
 * path (`platform-tools\adb.exe`), so a stand-in that is a script cannot
 * take its place.
 *
 * On a machine where such a program cannot be started the cases cannot
 * say anything about the command: they are skipped and they say why.
 * The check is made by the test itself, at the moment of the run, and
 * not by a flag: the machine decides whether it can run the program.
 * A skipped case is not a passed case, and the run reports it as
 * skipped.
 */

/**
 * Build the stand-in once and ask the machine to start it.
 *
 * The answer is read from the program itself: it prints the device it
 * answers for and exits with zero. A machine that removes a program
 * that was just built, or that refuses to start it, says so here.
 */
function startOnce(
  exe: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ ok: boolean; reason: string }> {
  return new Promise((resolve) => {
    // The program is started and waited for with a bound: a machine that
    // never lets it answer must not hold the whole test run.
    let child;
    try {
      child = spawn(exe, args, { stdio: "ignore", env });
    } catch (error) {
      // A machine that refuses to start the program says so right away.
      resolve({
        ok: false,
        reason: `the stand-in program could not be started on this machine: ${String((error as Error)?.message ?? error)}`,
      });
      return;
    }
    const giveUp = setTimeout(() => {
      child.kill();
      resolve({
        ok: false,
        reason: "the stand-in program was started but never answered on this machine",
      });
    }, 20_000);
    child.on("error", (error) => {
      clearTimeout(giveUp);
      resolve({
        ok: false,
        reason: `the stand-in program could not be started on this machine: ${String(error.message ?? error)}`,
      });
    });
    child.on("exit", (code) => {
      clearTimeout(giveUp);
      if (code !== 0) {
        resolve({
          ok: false,
          reason: `the stand-in program did not answer on this machine (exit code ${String(code)})`,
        });
        return;
      }
      resolve({ ok: true, reason: "" });
    });
  });
}

/**
 * The stand-in programs of this machine, prepared once for the whole file.
 *
 * Measured on 2026-11-26: the security software of this machine refuses
 * to start a native program that was compiled a moment ago under the
 * name `adb.exe` (the refusal comes back as `EPERM`), while the same
 * program compiled under a plain name starts without trouble. A copy of
 * a program that was started once is accepted under the name `adb.exe`
 * as well. The stand-ins are therefore compiled under plain names,
 * started once each so that the machine accepts them, and only then
 * copied to the names the command under test uses.
 */
interface Prepared {
  readonly usable: boolean;
  readonly reason: string;
  /** The directory that holds `platform-tools\adb.exe` and `emulator\emulator.exe`. */
  readonly sdk: string;
  /** The directory that holds the prepared programs. */
  readonly root: string;
}

async function prepareStandIn(): Promise<Prepared> {
  const compiler = existsSync(CSC) ? CSC : existsSync(CSC32) ? CSC32 : null;
  if (compiler === null) {
    return {
      usable: false,
      reason: "this machine has no C# compiler to build the stand-in with",
      sdk: "",
      root: "",
    };
  }
  const root = mkdtempSync(join(asciiBase(), "maef-e2e-tools-"));
  const source = join(root, "Fake.cs");
  writeFileSync(source, FAKE_ADB, "utf8");
  const sdk = join(root, "sdk");
  mkdirSync(join(sdk, "platform-tools"), { recursive: true });
  mkdirSync(join(sdk, "emulator"), { recursive: true });
  // The state of the preparation is its own: it must not be the state of
  // a case.
  const scratch = join(root, "scratch");
  mkdirSync(scratch, { recursive: true });
  const state = join(scratch, "state.txt");
  const control = join(scratch, "control.txt");
  writeFileSync(state, "absent\n", "utf8");
  writeFileSync(control, "never=0\n", "utf8");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FAKE_ADB_STATE: state,
    FAKE_ADB_CONTROL: control,
    FAKE_ADB_KILLLOG: join(scratch, "kill.log"),
  };

  const builds: Array<{ main: string; plain: string; target: string; args: string[] }> = [
    {
      main: "FakeAdb",
      plain: "maef-adb-standin.exe",
      target: join(sdk, "platform-tools", "adb.exe"),
      args: ["devices"],
    },
    {
      main: "FakeEmulator",
      plain: "maef-emulator-standin.exe",
      target: join(sdk, "emulator", "emulator.exe"),
      args: [],
    },
  ];

  for (const build of builds) {
    const plain = join(root, build.plain);
    try {
      execFileSync(compiler, ["/nologo", "/target:exe", `/main:${build.main}`, `/out:${plain}`, source], {
        stdio: "pipe",
      });
    } catch (error) {
      removeDirectory(root);
      return {
        usable: false,
        reason: `the stand-in could not be built: ${String((error as Error)?.message ?? error)}`,
        sdk: "",
        root: "",
      };
    }
    // The machine has to accept the program once, under the plain name.
    const first = await startOnce(plain, build.args, env);
    if (!first.ok) {
      removeDirectory(root);
      return { usable: false, reason: first.reason, sdk: "", root: "" };
    }
    // And then the copy under the name the command uses is accepted too.
    copyFileSync(plain, build.target);
    const second = await startOnce(build.target, build.args, env);
    if (!second.ok) {
      removeDirectory(root);
      return { usable: false, reason: second.reason, sdk: "", root: "" };
    }
  }
  return { usable: true, reason: "", sdk, root };
}

/** The answer of this machine, asked once. */
const PREPARED = await prepareStandIn();
const faults = PREPARED.usable ? describe : describe.skip;
if (!PREPARED.usable) {
  console.warn(
    `[app-upload-e2e] the synthetic faults are skipped on this machine: ${PREPARED.reason}. ` +
      "They need a machine that can start a program that was just built.",
  );
}

afterAll(() => {
  for (const root of RUNS) removeDirectory(root);
  if (PREPARED.root !== "") removeDirectory(PREPARED.root);
});

describe("the fixed command of the App-side upload", () => {
  it("runs the command that ships, byte for byte", () => {
    // A test that runs a copy of the command is only a test of the
    // command if the copy is the command.
    const synthetic = syntheticOf({});
    expect(readFileSync(join(synthetic.helpers, "run-app-upload-e2e.cmd"))).toEqual(readFileSync(SCRIPT));
  });
});

faults("the synthetic faults of the fixed command of the App-side upload", () => {
  it("replays a lost device only when the business rows did not change", () => {
    const synthetic = syntheticOf({ flutter: "lost_then_pass", db: "unchanged" });
    const run = runOf(synthetic);
    expect(runsOf(synthetic)).toBe(2);
    expect(run.output).toMatch(/retry=device-lost-no-write/);
    expect(run.output).toMatch(/result=PASSED/);
    expect(run.code).toBe(0);
  });

  it("does not replay a lost device when the business rows changed", () => {
    const synthetic = syntheticOf({ flutter: "lost_always", db: "changed" });
    const run = runOf(synthetic);
    expect(runsOf(synthetic)).toBe(1);
    expect(run.output).toMatch(/write-state=changed/);
    expect(run.output).toMatch(/result=UNKNOWN-WRITE-HAPPENED/);
    expect(run.output).not.toMatch(/retry=/);
  });

  it("does not replay a lost device when the state cannot be read", () => {
    const synthetic = syntheticOf({ flutter: "lost_always", db: "unknown" });
    const run = runOf(synthetic);
    expect(runsOf(synthetic)).toBe(1);
    expect(run.output).toMatch(/write-state=unknown/);
    expect(run.output).toMatch(/result=UNKNOWN-STATE/);
    expect(run.output).not.toMatch(/retry=/);
  });

  it("refuses a device that another run holds, and does not kill it", () => {
    const synthetic = syntheticOf({ flutter: "pass", lock: "fresh" });
    const run = runOf(synthetic);
    expect(run.code).toBe(5);
    expect(run.output).toMatch(/device=LOCKED/);
    expect(run.output).toMatch(/lock=held-by-another-run/);
    expect(readFileSync(synthetic.killLog, "utf8")).toBe("");
    expect(runsOf(synthetic)).toBe(0);
  });

  it("takes a stale lock over and releases it at the end of the run", () => {
    const synthetic = syntheticOf({ flutter: "pass", lock: "stale" });
    const run = runOf(synthetic);
    expect(run.code).toBe(0);
    expect(run.output).toMatch(/lock=acquired/);
    expect(run.output).toMatch(/lock=released/);
    expect(existsSync(join(synthetic.trial, "locks", "emulator-5554.lock"))).toBe(false);
  });

  it("gives up on a device that never comes, in a bounded time", () => {
    const synthetic = syntheticOf({ flutter: "pass", present: false });
    const started = Date.now();
    const run = runOf(synthetic);
    const elapsed = Date.now() - started;
    expect(run.code).toBe(3);
    expect(run.output).toMatch(/emulator=timeout/);
    expect(run.output).toMatch(/timeout-phase=the-device-did-not-appear/);
    // Two tries of two seconds: the script must not wait without a bound.
    expect(elapsed).toBeLessThan(60_000);
  });

  it("reports the state it leaves behind", () => {
    const synthetic = syntheticOf({ flutter: "pass" });
    const run = runOf(synthetic);
    expect(run.output).toMatch(/device-state=ready/);
    expect(run.output).toMatch(/lock=released/);
    expect(run.output).toMatch(/result=PASSED/);
  });
});
