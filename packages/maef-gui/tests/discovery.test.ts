import { describe, expect, it } from "vitest";
import { parsePanelScope } from "../src/discovery";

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
