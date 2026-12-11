import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  checkReadFaces,
  pathsNamedByCommand,
  variablesOfHelper,
} from "../src/read-face-check";

/**
 * The self check of the read face of a round.
 *
 * The lesson of the real round `meetus-004-r8`: ten read refusals,
 * because the command whitelist asked for scripts and lists that the
 * read face of the roles did not hold. The check runs before the round
 * starts.
 */

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "maef-read-face-"));
  mkdirSync(join(dir, "helpers"), { recursive: true });
  mkdirSync(join(dir, "target"), { recursive: true });
  writeFileSync(
    join(dir, "helpers", "verify.cmd"),
    [
      "@echo off",
      "rem the targeted list of this round",
      `if not defined MAEF_TEST_ROOT set "MAEF_TEST_ROOT=${dir}"`,
      'set "LIST=%MAEF_TEST_ROOT%\\target\\maef-targeted-tests.txt"',
      "call node scripts/tool.mjs",
    ].join("\r\n"),
    "utf8",
  );
  writeFileSync(join(dir, "target", "maef-targeted-tests.txt"), "LlmResponseParserTest", "utf8");
  return dir;
}

describe("the self check of the read face", () => {
  it("names the paths that a command names", () => {
    const dir = project();
    const paths = pathsNamedByCommand(`cmd /c ${join(dir, "helpers", "verify.cmd")}`, dir);
    expect(paths).toContain("helpers/verify.cmd");
  });

  it("refuses a role whose read face does not hold the list of its command", () => {
    const dir = project();
    const check = checkReadFaces({
      roles: {
        builder: {
          read: ["helpers/**", "target/surefire-reports/**"],
          commands: [`cmd /c ${join(dir, "helpers", "verify.cmd")}`],
        },
      },
      ceilingFiles: ["helpers/**", "target/surefire-reports/**"],
      projectDir: dir,
    });
    expect(check.gaps.map((gap) => gap.path)).toContain("target/maef-targeted-tests.txt");
    expect(check.gaps[0]!.role).toBe("builder");
    expect(check.gaps[0]!.found_in).toBe("helper");
  });

  it("adds a path that the ceiling of the owner covers", () => {
    const dir = project();
    const check = checkReadFaces({
      roles: {
        builder: {
          read: ["helpers/**", "target/surefire-reports/**"],
          commands: [`cmd /c ${join(dir, "helpers", "verify.cmd")}`],
        },
      },
      ceilingFiles: ["helpers/**", "target/**"],
      projectDir: dir,
    });
    expect(check.gaps).toEqual([]);
    expect(check.roles[0]!.added).toContain("target/maef-targeted-tests.txt");
  });

  it("says nothing when the read face already holds the path", () => {
    const dir = project();
    const check = checkReadFaces({
      roles: {
        builder: {
          read: ["helpers/**", "target/**"],
          commands: [`cmd /c ${join(dir, "helpers", "verify.cmd")}`],
        },
      },
      ceilingFiles: ["helpers/**", "target/**"],
      projectDir: dir,
    });
    expect(check.gaps).toEqual([]);
    expect(check.roles[0]!.added).toEqual([]);
  });

  it("does not ask for the file that a helper runs as a command", () => {
    const dir = project();
    const check = checkReadFaces({
      roles: {
        builder: {
          read: ["helpers/**"],
          commands: [`cmd /c ${join(dir, "helpers", "verify.cmd")}`],
        },
      },
      ceilingFiles: ["helpers/**"],
      projectDir: dir,
    });
    expect(check.gaps.map((gap) => gap.path)).not.toContain("scripts/tool.mjs");
  });

  it("reads a helper that lives outside the project", () => {
    // The standing helpers of the owner live in the framework, not in
    // the business project. The list that such a helper reads is a body
    // of the project all the same, and it has to be found.
    const dir = project();
    const outside = mkdtempSync(join(tmpdir(), "maef-read-face-helper-"));
    writeFileSync(
      join(outside, "verify.cmd"),
      [
        "@echo off",
        `if not defined MAEF_TEST_ROOT set "MAEF_TEST_ROOT=${dir}"`,
        'set "LIST=%MAEF_TEST_ROOT%\\target\\maef-targeted-tests.txt"',
      ].join("\r\n"),
      "utf8",
    );
    try {
      const check = checkReadFaces({
        roles: {
          builder: {
            read: ["target/surefire-reports/**"],
            commands: [`cmd /c ${join(outside, "verify.cmd")}`],
          },
        },
        ceilingFiles: ["target/surefire-reports/**"],
        projectDir: dir,
      });
      expect(check.gaps.map((gap) => gap.path)).toContain("target/maef-targeted-tests.txt");
      expect(check.gaps[0]!.found_in).toBe("helper");
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("does not ask for a path that only a comment names in prose", () => {
    // The helper of the business project says in a comment that the whole
    // `target` is not touched, "and in particular not
    // target\maef-targeted-tests.txt". There is no `target` at the root
    // of that project: the name is prose, and the list the helper really
    // reads is `Java/meetus-api/target/maef-targeted-tests.txt`, which
    // the ceiling covers.
    const dir = mkdtempSync(join(tmpdir(), "maef-read-face-prose-"));
    mkdirSync(join(dir, "helpers"), { recursive: true });
    mkdirSync(join(dir, "Java", "meetus-api", "target"), { recursive: true });
    writeFileSync(
      join(dir, "helpers", "verify.cmd"),
      [
        "@echo off",
        "rem the whole target is NOT touched, and in particular not target\\maef-targeted-tests.txt",
        `if not defined MAEF_TEST_ROOT set "MAEF_TEST_ROOT=${dir}"`,
        'set "LIST=%MAEF_TEST_ROOT%\\Java\\meetus-api\\target\\maef-targeted-tests.txt"',
      ].join("\r\n"),
      "utf8",
    );
    try {
      const check = checkReadFaces({
        roles: {
          builder: {
            read: ["helpers/**"],
            commands: [`cmd /c ${join(dir, "helpers", "verify.cmd")}`],
          },
        },
        ceilingFiles: ["helpers/**", "Java/meetus-api/target/**"],
        projectDir: dir,
      });
      expect(check.gaps.map((gap) => gap.path)).not.toContain("target/maef-targeted-tests.txt");
      expect(check.gaps).toEqual([]);
      expect(check.roles[0]!.added).toContain("Java/meetus-api/target/maef-targeted-tests.txt");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not ask for a file that a variable points outside the project", () => {
    // The log of a helper lives in the trial directory, which is not
    // the business project. It is not a body of the project, so no read
    // face has to hold it.
    const dir = project();
    const outside = mkdtempSync(join(tmpdir(), "maef-read-face-log-"));
    writeFileSync(
      join(outside, "verify.cmd"),
      [
        "@echo off",
        `if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=${outside}"`,
        'set "LOGDIR=%MAEF_TRIAL_DIR%\\logs"',
        'call mvn -f "%MAEF_TEST_ROOT%\\pom.xml" > "%LOGDIR%\\build.log"',
      ].join("\r\n"),
      "utf8",
    );
    try {
      const check = checkReadFaces({
        roles: {
          builder: {
            read: ["helpers/**", "pom.xml"],
            commands: [`cmd /c ${join(outside, "verify.cmd")}`],
          },
        },
        ceilingFiles: ["helpers/**"],
        projectDir: dir,
      });
      expect(check.gaps).toEqual([]);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("the standing grant of the owner against the self check", () => {
  it("holds every path that its commands need", () => {
    // The real grant is the one that the business rounds run with. The
    // ten read refusals of the round `meetus-004-r8` were exactly a
    // gap of this shape, so the grant itself is checked here: the
    // lists that the standing helpers read have to be inside the read
    // face of the roles that run the helpers.
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const grant = JSON.parse(
      readFileSync(join(root, "templates", "rounds", "standing-grants.json"), "utf8"),
    ) as {
      readonly ceiling: { readonly files: readonly string[] };
      readonly roles: Readonly<Record<string, { readonly read: string[]; readonly commands: string[] }>>;
    };
    const helper = readFileSync(
      join(root, "templates", "rounds", "helpers", "verify-target.cmd"),
      "utf8",
    );
    const projectDir = variablesOfHelper(helper).get("MEETUS_PROJECT_ROOT") ?? "";
    expect(projectDir).not.toBe("");

    // The grant names the standing helpers by the place where the
    // framework lived on the machine of the owner. The helper of this
    // checkout is the same file, so the check is done against the place
    // where this checkout is: otherwise the helper would not be read at
    // all on a machine whose framework lives somewhere else, and the
    // check would silently pass over nothing.
    const frameworkRoot = root.replace(/\\/g, "/").replace(/\/$/, "");
    const roles = Object.fromEntries(
      Object.entries(grant.roles).map(([role, face]) => [
        role,
        {
          ...face,
          commands: face.commands.map((command) =>
            command.replaceAll("F:/projects/MAEF", frameworkRoot),
          ),
        },
      ]),
    );

    const check = checkReadFaces({
      roles,
      ceilingFiles: grant.ceiling.files,
      projectDir,
    });
    // Nothing is refused: every path that the commands need is either
    // in the read face of the role or covered by the ceiling, which
    // adds it.
    expect(check.gaps).toEqual([]);
    // The lists that the round of the 2nd of December had to ask for
    // are among the paths that the ceiling adds.
    expect(check.roles.flatMap((role) => role.added)).toContain(
      "Java/meetus-api/target/maef-targeted-tests.txt",
    );
  });
});
