import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createTeamIpc } from "../src/contract";

/**
 * The full-screen view of the panel (run-23).
 *
 * The panel of the side region may be seen full screen, and there are two
 * ways to it:
 *
 *   - route A: a layer the plugin draws itself over the window, with the
 *     **same** `TeamPanel` component in it;
 *   - route B: a side region that takes the width of the window.
 *
 * The checks below are checks of the **source**, because the repository has
 * no DOM test bed: what a reader sees on the screen is checked by the owner
 * in the real Desktop. The checks of the words of the panel live in
 * `boundary.test.ts` and in `tests/integration/gui-parity.test.ts`; the
 * checks below do not weaken them.
 */

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

/** How many times a text is in a text. */
function countOf(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** The source of the registration of the plugin (the window side). */
const GUI = "../src/gui.tsx";

/** The source of the view of the panel (the window side). */
const PANEL = "../src/panel.tsx";

/** Every source file of the plugin. */
const ALL_SOURCES = [
  "../src/bridge.ts",
  "../src/contract.ts",
  "../src/core-access.ts",
  "../src/gui.tsx",
  "../src/main.ts",
  "../src/node-fs.ts",
  "../src/panel-controller.ts",
  "../src/panel-view.ts",
  "../src/panel.tsx",
  "../src/progress-read.ts",
  "../src/team-avatars.ts",
];

describe("the full-screen view of the panel", () => {
  it("has an entry a human can click that opens it", () => {
    const gui = source(GUI);
    const panel = source(PANEL);
    // 1. The command of the palette: its id is the published one and its
    // `run` opens the full-screen view.
    const command = gui.indexOf('id: "maef-team-fullscreen"');
    expect(command).toBeGreaterThan(-1);
    expect(gui.slice(command, command + 400)).toContain("openFullScreen();");
    // The view is a layer of the plugin's own, over the window.
    expect(gui).toContain("ctx.dialogs.open(");
    expect(gui).toContain("{ replace: true }");
    // The item of the menu of the session panel is a second way in.
    const menu = gui.indexOf('id: "maef-team-fullscreen"', command + 1);
    expect(menu).toBeGreaterThan(-1);
    expect(gui.slice(menu, menu + 400)).toContain("openFullScreen();");
    // The button of the panel itself: the bar of the panel carries it.
    expect(panel).toContain("全屏查看");
    expect(panel).toContain("props.onFullScreen");
    expect(gui).toContain("onFullScreen={openFullScreen}");
  });

  it("draws the full-screen view with the same panel and not with a copy of it", () => {
    const gui = source(GUI);
    const panel = source(PANEL);
    // One definition of the panel, and one place that renders it in the
    // full-screen view: the logic of the view is not written twice.
    expect(countOf(panel, "export function TeamPanel(")).toBe(1);
    expect(countOf(panel, "<TeamPanel")).toBe(1);
    expect(panel).toContain("export function TeamFullScreen(");
    const full = panel.slice(panel.indexOf("export function TeamFullScreen("));
    expect(full).toContain("<TeamPanel");
    // The side panel renders the same component.
    expect(countOf(gui, "<TeamPanel")).toBe(1);
    // The words of the bar exist once only: they are not written twice.
    expect(countOf(panel, "只读 · 每 2 秒刷新")).toBe(1);
    expect(countOf(panel, "MAEF 实时面板")).toBe(1);
  });

  it("polls the board in one place only and the full-screen path adds no poll", () => {
    let polls = 0;
    for (const relative of ALL_SOURCES) {
      polls += countOf(source(relative), "setInterval(");
    }
    // There is one poll in the whole plugin, and it is the poll of every
    // two seconds of the panel.
    expect(polls).toBe(1);
    expect(source(GUI)).toContain("}, 2000);");
    // The full-screen view asks for nothing of its own.
    const gui = source(GUI);
    const full = gui.slice(gui.indexOf("function openFullScreen("));
    const body = full.slice(0, full.indexOf("    }"));
    expect(body).not.toContain("setInterval(");
    expect(body).not.toContain("client.");
  });

  it("asks the main process through the same three methods", () => {
    // The bridge of the plugin has three methods and still three.
    const ipc = createTeamIpc("maef-desktop-panel");
    expect(Object.keys(ipc.spec.methods)).toEqual(["status", "progress", "rounds"]);
    const gui = source(GUI);
    // The window calls the main process three times and no more.
    expect(countOf(gui, "client.")).toBe(3);
    // The window side adds no method of its own.
    expect(gui).not.toContain("Ipc.define");
    expect(source(PANEL)).not.toContain("client.");
    // The main process is not touched by this round.
    expect(source("../src/main.ts")).toContain(
      "ctx.provide(ipc, { status, progress, rounds })",
    );
  });

  it("closes the full-screen view and leaves the side panel alone", () => {
    const gui = source(GUI);
    const panel = source(PANEL);
    // The handle of the dialog closes the view.
    expect(gui).toContain("dialog.close()");
    // The button of the view closes it too.
    expect(panel).toContain("关闭全屏");
    expect(panel).toContain("props.onClose()");
    // The Escape key closes it.
    expect(panel).toContain('event.key === "Escape"');
    expect(panel).toContain('window.addEventListener("keydown"');
    // The side panel keeps its own state and its own poll: the view is a
    // layer over it and nothing else.
    expect(gui).toContain("onFullScreen={openFullScreen}");
    expect(gui).toContain("onWiden={widenSideRegion}");
  });

  it("widens the side region with the width of the window", () => {
    const gui = source(GUI);
    // The panel asks for a side region of its own ...
    expect(gui).toContain("width: SIDE_REGION_WIDTH,");
    // ... and the action stores the width of the window for it.
    expect(gui).toContain("ctx.layout.side.resize(PANEL_ID, fullSideWidth());");
    expect(gui).toContain("window.innerWidth");
  });

  it("keeps the three agreements of the panel", () => {
    const panel = source(PANEL);
    const gui = source(GUI);
    // 1. The bar of the panel carries the choice of the round in a dropdown.
    expect(panel).toContain("<select");
    expect(panel).toContain("<option");
    expect(panel).toContain("onSelectRound");
    // 2. The bar says the refresh of every two seconds, and the poll is real.
    expect(panel).toContain("只读 · 每 2 秒刷新");
    expect(gui).toContain("}, 2000);");
    // 3. The timeline: the local moment, the point of the web panel, the dot
    // on the vertical line, and the raw moment in the title of the entry.
    expect(panel).toContain('const TIMELINE_SEPARATOR = "·";');
    expect(panel).toContain("title={entry.moment}");
    expect(panel).toContain('"border-radius": "50%"');
    expect(panel).toContain('left: "-22px"');
    expect(source("../src/panel-view.ts")).toContain("moment.getHours()");
  });
});
