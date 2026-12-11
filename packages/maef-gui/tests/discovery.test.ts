import { describe, expect, it, afterEach } from "vitest";
import {
  defaultDataHome,
  defaultRunDir,
  panelScopePath,
  parsePanelScope,
} from "../src/discovery";

/**
 * The panel scope is a permission file that a human writes.
 *
 * The whole file is validated. One illegal entry refuses the entire grant:
 * a scope that mixes a real project id with a null, a number or an empty
 * string is broken, and a broken permission grants nothing.
 */
describe("the panel scope file", () => {
  it("accepts a file that lists project ids", () => {
    expect(parsePanelScope('{"projects":["proj_a","proj_b"]}')).toEqual({
      projects: ["proj_a", "proj_b"],
    });
  });

  it("accepts an empty list, which grants nothing", () => {
    expect(parsePanelScope('{"projects":[]}')).toEqual({ projects: [] });
  });

  it("refuses a file that is not JSON", () => {
    expect(parsePanelScope("not json at all")).toBeNull();
    expect(parsePanelScope("")).toBeNull();
    expect(parsePanelScope(null)).toBeNull();
  });

  it("refuses a file without a project list", () => {
    expect(parsePanelScope("{}")).toBeNull();
    expect(parsePanelScope('{"projects":"proj_a"}')).toBeNull();
    expect(parsePanelScope("[]")).toBeNull();
    expect(parsePanelScope("null")).toBeNull();
  });

  it("refuses the whole grant when one entry is null", () => {
    expect(parsePanelScope('{"projects":["proj_a",null]}')).toBeNull();
  });

  it("refuses the whole grant when one entry is a number", () => {
    expect(parsePanelScope('{"projects":["proj_a",42]}')).toBeNull();
  });

  it("refuses the whole grant when one entry is an empty string", () => {
    expect(parsePanelScope('{"projects":["proj_a",""]}')).toBeNull();
    expect(parsePanelScope('{"projects":["proj_a","   "]}')).toBeNull();
  });

  it("refuses the whole grant when one entry is another shape", () => {
    expect(parsePanelScope('{"projects":["proj_a",{"id":"proj_b"}]}')).toBeNull();
    expect(parsePanelScope('{"projects":["proj_a",["proj_b"]]}')).toBeNull();
    expect(parsePanelScope('{"projects":[true]}')).toBeNull();
  });

  it("refuses a project id that is not a project id", () => {
    expect(parsePanelScope('{"projects":[" proj_a "]}')).toBeNull();
    expect(parsePanelScope('{"projects":["proj a"]}')).toBeNull();
    expect(parsePanelScope('{"projects":["../escape"]}')).toBeNull();
  });
});

/**
 * The run directory of the Core is the place the Core writes its discovery
 * record and its token.
 *
 * The desktop panel has to read the record of the Core that is running, and
 * the fixed entries of a release package write it under the data root the
 * package names (`MAEF_HOME/core/run`). Two conventions would mean that the
 * panel reads the record of an older session while the fixed status answers
 * about the Core that runs now (`R-FIX-197`).
 */
describe("the run directory of the Core", () => {
  const originalHome = process.env.MAEF_HOME;
  const originalProfile = process.env.USERPROFILE;
  const originalUnixHome = process.env.HOME;

  afterEach(() => {
    if (originalHome === undefined) delete process.env.MAEF_HOME;
    else process.env.MAEF_HOME = originalHome;
    if (originalProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = originalProfile;
    if (originalUnixHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalUnixHome;
  });

  it("follows the data root of a release package", () => {
    process.env.MAEF_HOME = "F:/maef-runtime";
    delete process.env.USERPROFILE;
    delete process.env.HOME;
    expect(defaultRunDir()).toBe("F:/maef-runtime/core/run");
    expect(defaultDataHome()).toBe("F:/maef-runtime");
  });

  it("uses the convention of the machine without a data root", () => {
    delete process.env.MAEF_HOME;
    process.env.USERPROFILE = "C:/Users/tester";
    delete process.env.HOME;
    expect(defaultRunDir()).toBe("C:/Users/tester/.maef/run");
    expect(defaultDataHome()).toBe("C:/Users/tester/.maef");
  });

  it("ignores an empty data root", () => {
    process.env.MAEF_HOME = "   ";
    process.env.USERPROFILE = "C:/Users/tester";
    delete process.env.HOME;
    expect(defaultRunDir()).toBe("C:/Users/tester/.maef/run");
  });

  it("keeps the file of the panel scope in the directory of the machine", () => {
    process.env.MAEF_HOME = "F:/maef-runtime";
    process.env.USERPROFILE = "C:/Users/tester";
    delete process.env.HOME;
    expect(panelScopePath()).toBe("C:/Users/tester/.maef/panel-scope.json");
  });
});
