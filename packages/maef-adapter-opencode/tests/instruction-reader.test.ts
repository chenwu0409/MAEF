/**
 * The reader of the file system that the check of the sources uses.
 *
 * The reader answers with three states and not with two: a path that is
 * there, a path that is certainly not there, and a path whose state could
 * not be read. The third state is the one that the reader of the machine
 * used to swallow: a directory that may not be entered and a fault of the
 * disk were answered with "there is no file there", and a check that
 * believes that says that the instruction file of the runtime is not
 * there.
 *
 * The tests below read the reader of the machine with paths that really
 * exist, that really do not exist and that are of the other kind, and
 * they read the mapping of the failures of the file system directly.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nodeInstructionSourceReader, stateOfFailure } from "@maef/adapter-opencode";

/** A directory of its own for one test. */
function directoryOf(): string {
  return mkdtempSync(join(tmpdir(), "maef-instruction-reader-"));
}

describe("the reader of the machine", () => {
  it("says that a file that is there is there", () => {
    const directory = directoryOf();
    const file = join(directory, "notes.md");
    writeFileSync(file, "the content of the file", "utf8");
    expect(nodeInstructionSourceReader.fileState(file)).toBe("present");
  });

  it("says that a path that is not there is not there", () => {
    const directory = directoryOf();
    expect(nodeInstructionSourceReader.fileState(join(directory, "nothing.md"))).toBe("absent");
    expect(nodeInstructionSourceReader.directoryState(join(directory, "nothing"))).toBe("absent");
  });

  it("says that a path whose parent is not a directory is not there", () => {
    const directory = directoryOf();
    const file = join(directory, "notes.md");
    writeFileSync(file, "the content of the file", "utf8");
    expect(nodeInstructionSourceReader.fileState(join(file, "below.md"))).toBe("absent");
  });

  it("does not say that a directory is a file that is not there", () => {
    // A path that is there but is not the kind of thing that was asked
    // for is not a path that is missing: the state is unknown.
    const directory = directoryOf();
    expect(nodeInstructionSourceReader.fileState(directory)).toBe("undetermined");
    const file = join(directory, "notes.md");
    writeFileSync(file, "the content of the file", "utf8");
    expect(nodeInstructionSourceReader.directoryState(file)).toBe("undetermined");
  });

  it("says that a directory that is there is there", () => {
    const directory = directoryOf();
    mkdirSync(join(directory, "below"), { recursive: true });
    expect(nodeInstructionSourceReader.directoryState(directory)).toBe("present");
    expect(nodeInstructionSourceReader.directoryState(join(directory, "below"))).toBe("present");
  });
});

describe("the failures of the file system", () => {
  it("reads only the two answers that prove that a path is not there", () => {
    expect(stateOfFailure("ENOENT")).toBe("absent");
    expect(stateOfFailure("ENOTDIR")).toBe("absent");
  });

  it("leaves every other failure undetermined", () => {
    // A directory that may not be entered, a fault of the disk, a link
    // that cannot be resolved and a name that the system cannot hold all
    // leave the state of the path unknown.
    expect(stateOfFailure("EACCES")).toBe("undetermined");
    expect(stateOfFailure("EPERM")).toBe("undetermined");
    expect(stateOfFailure("EIO")).toBe("undetermined");
    expect(stateOfFailure("ELOOP")).toBe("undetermined");
    expect(stateOfFailure("ENAMETOOLONG")).toBe("undetermined");
    expect(stateOfFailure(undefined)).toBe("undetermined");
  });
});
