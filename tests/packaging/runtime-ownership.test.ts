/**
 * The rules of the ownership of a process must refuse more than they accept.
 *
 * The runtime of the package ends a process by number only when it can
 * **prove** that the process is its own. A proof that is too weak would
 * end a process of somebody else; a proof that is too strict would leave
 * the processes of the package running. These checks read the rules
 * themselves, so they run without a package, without a model and without
 * a process of the machine.
 *
 * The cases below are the counter-examples the owner asked for: a record
 * without a start time, a record with an impossible start time, a record
 * of another instance of the same program, a record whose path appears
 * only in the arguments of another program, a stale record of a process
 * that is gone, and an identity that cannot be read. In every one of them
 * the answer has to be a refusal, and the refusal has to say why.
 */

import { afterEach, describe, expect, it } from "vitest";

const runtime = (await import("../../scripts/pack/entry/maef-runtime.mjs")) as unknown as {
  decideOwnership: (
    record: Record<string, unknown>,
    identity: Record<string, unknown> | null,
    expectation: { entry: string; args: string[] },
  ) => { owned: boolean; code: string | null; reason: string | null };
  commandLineIsOurs: (commandLine: string, entry: string, args: string[]) => boolean;
  parseCommandLine: (commandLine: string) => string[];
  browserMayOpen: () => boolean;
};

/** The program of the Core of a package, as a path of Windows. */
const CLI = "C:\\MAEF\\app\\packages\\maef-cli\\dist\\cli.js";
/** The program of the web panel of a package, as a path of Windows. */
const PANEL = "C:\\MAEF\\app\\tools\\maef-web\\live-panel.mjs";

const CORE_ARGS = ["core", "start", "--data-dir", "C:\\MAEF\\data", "--run-dir", "C:\\MAEF\\run"];
const PANEL_ARGS = ["52700"];

const CORE_EXPECTATION = { entry: CLI, args: CORE_ARGS };
const PANEL_EXPECTATION = { entry: PANEL, args: PANEL_ARGS };

/** A record of a process that this package has just started. */
function coreRecord(overrides: Record<string, unknown> = {}) {
  return {
    pid: 4242,
    started_at: "2026-11-27T07:00:00.000Z",
    start_token: "synthetic-start-token-0001",
    entry: CLI,
    args: CORE_ARGS,
    ...overrides,
  };
}

/** The identity of a process that the operating system reports. */
function coreIdentity(overrides: Record<string, unknown> = {}) {
  return {
    pid: 4242,
    startToken: "synthetic-start-token-0001",
    startedAt: Date.parse("2026-11-27T07:00:00.000Z"),
    commandLine: `"C:\\Program Files\\nodejs\\node.exe" "${CLI}" ${CORE_ARGS.join(" ")}`,
    ...overrides,
  };
}

describe("the proof of the ownership of a process", () => {
  it("accepts a process that this package started and that is still the same one", () => {
    const verdict = runtime.decideOwnership(coreRecord(), coreIdentity(), CORE_EXPECTATION);
    expect(verdict.owned).toBe(true);
    expect(verdict.code).toBeNull();
  });

  it("refuses a record without a start time", () => {
    const record = coreRecord();
    delete (record as Record<string, unknown>).started_at;
    const verdict = runtime.decideOwnership(record, coreIdentity(), CORE_EXPECTATION);
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("record_invalid");
    expect(verdict.reason).toContain("start time");
  });

  it("refuses a record with an impossible start time", () => {
    const verdict = runtime.decideOwnership(
      coreRecord({ started_at: "not a time at all" }),
      coreIdentity(),
      CORE_EXPECTATION,
    );
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("record_invalid");
  });

  it("refuses a record without the identity of the operating system", () => {
    const verdict = runtime.decideOwnership(
      coreRecord({ start_token: null }),
      coreIdentity(),
      CORE_EXPECTATION,
    );
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("record_invalid");
    expect(verdict.reason).toContain("start identity");
  });

  it("refuses another instance of the same program: the start moment is not the same", () => {
    // The same program, the same arguments, the same number of the process
    // — but another run of it. The operating system says the start moment
    // is a different one, so this is not the process this package started.
    const verdict = runtime.decideOwnership(
      coreRecord(),
      coreIdentity({ startToken: "synthetic-start-token-0002" }),
      CORE_EXPECTATION,
    );
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("instance_mismatch");
  });

  it("refuses a record whose program is not the one this process has to run", () => {
    const verdict = runtime.decideOwnership(
      coreRecord({ entry: PANEL, args: PANEL_ARGS }),
      coreIdentity(),
      CORE_EXPECTATION,
    );
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("program_mismatch");
  });

  it("refuses a record whose arguments are not the ones of this package", () => {
    const verdict = runtime.decideOwnership(
      coreRecord({ args: [...CORE_ARGS.slice(0, 3), "C:\\other\\data", "--run-dir", "C:\\MAEF\\run"] }),
      coreIdentity(),
      CORE_EXPECTATION,
    );
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("program_mismatch");
  });

  it("refuses a path that only appears in the arguments of another program", () => {
    // The path of the program of this package is mentioned by another
    // program, but it is not the program that runs. The proof asks the
    // entry of the command line, not the whole text of it.
    const identity = coreIdentity({
      commandLine: `"C:\\Program Files\\nodejs\\node.exe" "C:\\other\\watcher.js" --target "${CLI}"`,
    });
    const verdict = runtime.decideOwnership(coreRecord(), identity, CORE_EXPECTATION);
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("program_mismatch");
    expect(runtime.commandLineIsOurs(identity.commandLine as string, CLI, CORE_ARGS)).toBe(false);
  });

  it("refuses a stale record: the process of the record is gone", () => {
    const verdict = runtime.decideOwnership(coreRecord(), null, CORE_EXPECTATION);
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("identity_unreadable");
    expect(verdict.reason).toContain("could not be read");
  });

  it("refuses an identity that belongs to another process", () => {
    const verdict = runtime.decideOwnership(coreRecord(), coreIdentity({ pid: 9999 }), CORE_EXPECTATION);
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("identity_unreadable");
  });

  it("refuses an identity without a start moment", () => {
    const verdict = runtime.decideOwnership(coreRecord(), coreIdentity({ startToken: null }), CORE_EXPECTATION);
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("identity_unreadable");
    expect(verdict.reason).toContain("when the process");
  });

  it("refuses a record without arguments", () => {
    const record = coreRecord();
    delete (record as Record<string, unknown>).args;
    const verdict = runtime.decideOwnership(record, coreIdentity(), CORE_EXPECTATION);
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("record_invalid");
  });

  it("refuses a record of a program that is not in this package", () => {
    // The record names a program outside of the package: the file itself
    // says so, but the program it names is not ours.
    const verdict = runtime.decideOwnership(
      coreRecord({ entry: "C:\\other\\cli.js" }),
      coreIdentity(),
      CORE_EXPECTATION,
    );
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("program_mismatch");
  });

  it("refuses the record of the Core when the process that is checked is the web panel", () => {
    // The record is complete and the operating system agrees with it: it
    // is the record of the Core, and the process that is checked is the
    // panel. The package that reads it is looking for the panel, so the
    // record is refused.
    const verdict = runtime.decideOwnership(coreRecord(), coreIdentity(), PANEL_EXPECTATION);
    expect(verdict.owned).toBe(false);
    expect(verdict.code).toBe("program_mismatch");
  });
});

describe("the reading of the command line of a process", () => {
  it("reads the arguments of a quoted command line of Windows", () => {
    expect(runtime.parseCommandLine('"C:\\Program Files\\nodejs\\node.exe" "C:\\MAEF\\app\\cli.js" core start')).toEqual([
      "C:\\Program Files\\nodejs\\node.exe",
      "C:\\MAEF\\app\\cli.js",
      "core",
      "start",
    ]);
  });

  it("keeps a path with spaces in one piece", () => {
    expect(runtime.parseCommandLine('"C:\\MAEF 内测\\app\\cli.js" --data-dir "C:\\MAEF 数据\\data"')).toEqual([
      "C:\\MAEF 内测\\app\\cli.js",
      "--data-dir",
      "C:\\MAEF 数据\\data",
    ]);
  });

  it("compares the entry of the command line, argument by argument", () => {
    const line = `"C:\\Program Files\\nodejs\\node.exe" "${PANEL}" 52700`;
    expect(runtime.commandLineIsOurs(line, PANEL, PANEL_ARGS)).toBe(true);
    expect(runtime.commandLineIsOurs(line, PANEL, ["52701"])).toBe(false);
    expect(runtime.commandLineIsOurs(line, CLI, PANEL_ARGS)).toBe(false);
  });

  it("does not accept a command line whose entry is another program", () => {
    // The program that runs is another one, and the program of this package
    // is only one of its arguments.
    const line = `"C:\\other\\node.exe" "C:\\other\\watcher.js" "${PANEL}" 52700`;
    expect(runtime.commandLineIsOurs(line, PANEL, PANEL_ARGS)).toBe(false);
  });

  it("accepts the program of this package when the interpreter is another one", () => {
    // The interpreter is not part of the proof: the entry is.
    const line = `"C:\\other\\node.exe" "${PANEL}" 52700`;
    expect(runtime.commandLineIsOurs(line, PANEL, PANEL_ARGS)).toBe(true);
  });
});

describe("the browser of the person", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("does not open a browser in an automated run", () => {
    delete process.env.MAEF_OPEN_PANEL;
    process.env.MAEF_AUTOMATION = "1";
    expect(runtime.browserMayOpen()).toBe(false);
  });

  it("does not open a browser when the environment says so", () => {
    delete process.env.MAEF_OPEN_PANEL;
    delete process.env.MAEF_AUTOMATION;
    process.env.CI = "1";
    expect(runtime.browserMayOpen()).toBe(false);
    delete process.env.CI;
    process.env.MAEF_NO_BROWSER = "1";
    expect(runtime.browserMayOpen()).toBe(false);
  });

  it("opens the browser when the person asks for it", () => {
    delete process.env.MAEF_AUTOMATION;
    delete process.env.CI;
    delete process.env.MAEF_NO_BROWSER;
    process.env.MAEF_OPEN_PANEL = "1";
    expect(runtime.browserMayOpen()).toBe(true);
  });

  it("never opens a browser in an automated run, even when the switch says yes", () => {
    // The rule of the automated run is stronger than the switch: a run
    // without a person in front of it never takes over the screen.
    process.env.MAEF_AUTOMATION = "1";
    process.env.MAEF_OPEN_PANEL = "1";
    expect(runtime.browserMayOpen()).toBe(false);
  });

  it("does not open the browser when the person says no", () => {
    process.env.MAEF_OPEN_PANEL = "0";
    expect(runtime.browserMayOpen()).toBe(false);
  });
});
