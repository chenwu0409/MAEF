import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createTeamIpc } from "../src/contract";

/**
 * The boundary between the main process and the window.
 *
 * These checks are about the shape of the code: the window must not be able
 * to read a file, reach a URL or ask for another project, and it must not
 * hold the credential of the Core.
 */

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

const WINDOW_SOURCES = ["../src/gui.tsx", "../src/panel.tsx", "../src/panel-controller.ts"];

describe("the window side of the panel", () => {
  it("does not read the file system or the Core", () => {
    for (const relative of WINDOW_SOURCES) {
      const text = source(relative);
      expect(text).not.toContain("node:fs");
      expect(text).not.toContain("node:path");
      expect(text).not.toContain("core-access");
      expect(text).not.toContain("node-fs");
      expect(text).not.toContain("maef-gui/src/reader");
    }
  });

  it("holds no credential of its own", () => {
    for (const relative of WINDOW_SOURCES) {
      const text = source(relative);
      expect(text).not.toContain("Bearer");
      expect(text).not.toContain("authorization");
      expect(text).not.toContain("core.token");
      expect(text).not.toContain("readTextFile");
    }
  });

  it("asks the main process over the Ipc and never opens a connection itself", () => {
    const text = source("../src/gui.tsx");
    expect(text).toContain("ctx.main(");
    expect(text).toContain("provideTeamStatus(");
    expect(text).not.toContain("fetch(");
  });

  it("keeps the Core access in the main-process module alone", () => {
    expect(source("../src/main.ts")).toContain("core-access");
    for (const relative of WINDOW_SOURCES) {
      expect(source(relative)).not.toContain("core-access");
    }
  });
});

describe("the contract of the bridge", () => {
  it("has exactly the three methods of the panel", () => {
    const ipc = createTeamIpc("maef-desktop-panel");
    // The panel grew a third method on purpose: the list of the rounds of
    // the project (D-01). The window still names a session and nothing
    // else.
    expect(Object.keys(ipc.spec.methods)).toEqual(["status", "progress", "rounds"]);
  });

  it("takes a session and nothing else", () => {
    const ipc = createTeamIpc("maef-desktop-panel");
    const input = ipc.spec.methods.status.input;
    expect(input).toBeDefined();
    expect(Object.keys((input as { fields: Record<string, unknown> }).fields)).toEqual(["sessionID"]);
  });

  it("lets the window name a round by its id and nothing else", () => {
    const ipc = createTeamIpc("maef-desktop-panel");
    // The window may name a **run id**: a name to look a round up with.
    // It may never name a path, a directory or a project.
    const progress = ipc.spec.methods.progress.input as { fields: Record<string, unknown> };
    expect(Object.keys(progress.fields)).toEqual(["sessionID", "roundId"]);
    const rounds = ipc.spec.methods.rounds.input as { fields: Record<string, unknown> };
    expect(Object.keys(rounds.fields)).toEqual(["sessionID"]);
  });

  it("never lets the window name a directory, a project or a url", () => {
    for (const relative of WINDOW_SOURCES) {
      const text = source(relative);
      expect(text).not.toContain("directory:");
      expect(text).not.toContain("projectId:");
    }
  });

  it("answers with the status of one project and no credential", () => {
    const ipc = createTeamIpc("maef-desktop-panel");
    const output = ipc.spec.methods.status.output as { fields: Record<string, unknown> };
    expect(Object.keys(output.fields).sort()).toEqual([
      "detail",
      "kind",
      "project",
      "refreshedAt",
      "text",
    ]);
  });

  it("lives under the id of the plugin", () => {
    const ipc = createTeamIpc("maef-desktop-panel");
    expect(ipc.id).toBe("maef-desktop-panel.team");
  });
});

/**
 * The words of the panel.
 *
 * The panel is the panel of the web panel: one Chinese bar on the top, the
 * choice of the round in it, the clock of the panel and the note that it
 * only reads. The checks below are checks of the **source**, because the
 * repository has no DOM test bed: what the reader sees is checked by the
 * owner in the real Desktop.
 */
describe("the words of the panel", () => {
  it("carries the Chinese bar of the web panel and none of the old English one", () => {
    const text = source("../src/panel.tsx");
    // The English paragraph and the English clock of the old bar are gone
    // (D-02).
    expect(text).not.toContain("Read-only view of the MAEF Core");
    expect(text).not.toContain("Last refresh:");
    // The table of the dispatches has six columns and no column of the
    // budget of a dispatch and no column of the moment (D-17, D-19).
    expect(text).not.toContain("预算消耗");
    expect(text).not.toContain("时刻");
    // The bar says the words of the web panel (D-03, D-06, D-07, D-08).
    expect(text).toContain("只读 · 每 2 秒刷新");
    expect(text).toContain("更新于");
    expect(text).toContain("MAEF 实时面板");
    // The bar tells the two moments apart (D-06): the moment the panel
    // looked at and the moment the snapshot was written.
    expect(text).toContain("快照写于");
  });

  it("writes the moment of the last dispatch with the word of the revision of the spec", () => {
    // D-19 and the revision R-1 of §13: the label of the moment of the
    // last dispatch is 「最近一次派发于」 — the word 「时刻」 is forbidden in
    // the whole file, and the spec itself uses 「于」 in every one of its
    // three places. The row exists (the moment of a dispatch is not a
    // column of the table) and it names the local moment and the raw one.
    const text = source("../src/panel.tsx");
    expect(text).toContain("最近一次派发于");
    expect(text).toContain("formatMomentOf(lastDispatch.createdAt)");
  });

  it("says that a project has no round and disables the choice of one", () => {
    // D-01 and §4.7: with no round at all the picker of the bar is
    // disabled and the grey sentence of the web panel stands next to it.
    const text = source("../src/panel.tsx");
    expect(text).toContain("这个项目还没有任何一轮运行的进度快照。");
    const select = /<select[\s\S]*?>/.exec(text);
    expect(select).not.toBeNull();
    expect(select?.[0]).toContain("disabled=");
  });

  it("gives the table of the dispatches exactly the six columns of the web panel", () => {
    // D-17: the web table has six columns — the number, the role it went
    // to, the role it came from, its state, what it answered with and what
    // it cost of the budget. The panel has the same six and no more: the
    // old seventh column of the budget of a dispatch and the column of the
    // moment are gone (D-19).
    const text = source("../src/panel.tsx");
    const headers = [...text.matchAll(/<th\b[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
    expect(headers).toEqual(["#", "发给谁", "来自", "状态", "交回", "预算"]);
    expect(headers).toHaveLength(6);
  });

  it("writes the title of a work order and of a receipt the way the web panel writes it", () => {
    // D-24: the card of a work order is titled "决定 … · 下一步派给 …" and
    // the card of a receipt is titled "… · 结论 …". The old titles
    // ("intent 派工单 · …" and "report 回执 · …") are gone.
    const text = source("../src/panel.tsx");
    expect(text).toContain("下一步派给");
    expect(text).toContain("· 结论 ");
    expect(text).not.toContain("intent 派工单 ·");
    expect(text).not.toContain("report 回执 ·");
  });

  it("draws the timeline in one line with the dot on the vertical line", () => {
    // D-13 and D-16: one line per event, and the dot of the entry rides on
    // the vertical line at the left instead of standing before the words.
    const text = source("../src/panel.tsx");
    expect(text).toContain('"align-items": "baseline"');
    expect(text).toContain('"margin-left": "7px"');
    expect(text).toContain('"padding-left": "16px"');
    expect(text).toContain('position: "absolute"');
    expect(text).toContain('left: "-22px"');
    expect(text).toContain('top: "6px"');
    expect(text).toContain('"border-radius": "50%"');
  });

  it("writes the timeline as one line with the point of the web panel", () => {
    // D-13 and §5.1: a moment of the timeline is one line —
    // `21:03:11 · 宿主把这一轮任务发给 摩根 Morgan （消息键 …）` — and the
    // `·` (U+00B7) of the web panel stands between the moment and the
    // words of the moment. The order of the three is locked here: the
    // moment, then the point, then the words.
    const text = source("../src/panel.tsx");
    expect(text).toContain('const TIMELINE_SEPARATOR = "·";');
    const moment = text.indexOf("{entry.momentText}");
    const separator = text.indexOf("{TIMELINE_SEPARATOR}");
    const words = text.indexOf("{entry.label}");
    expect(moment).toBeGreaterThan(-1);
    expect(separator).toBeGreaterThan(moment);
    expect(words).toBeGreaterThan(separator);
  });

  it("gives every row of the table of the dispatches its moment in the tooltip", () => {
    // D-19: the moment of a dispatch is not a column of the table; the row
    // carries it in its tooltip, and the moment is the raw one.
    const text = source("../src/panel.tsx");
    expect(text).toContain("title={`${row.seq} · ${row.createdAt}`}");
  });

  it("puts the bar of the panel in one Chinese row", () => {
    // D-02: one row that wraps, the title of the web panel, the choice of
    // the round and the note that the panel only reads.
    const text = source("../src/panel.tsx");
    expect(text).toContain('"flex-wrap": "wrap"');
    expect(text).toContain('gap: "12px"');
    expect(text).toContain("立即刷新");
    // The choice of the round is a real control of the window.
    expect(text).toContain("<select");
    expect(text).toContain("<option");
  });

  it("polls the board of the work loop every two seconds", () => {
    // D-07: the poll of the panel is every two seconds and the bar says
    // so. The poll itself is not changed by this round.
    expect(source("../src/gui.tsx")).toContain("}, 2000);");
  });

  it("carries the headings of the web panel and takes them from the view model", () => {
    // D-09: the headings of the blocks are the words of the web panel.
    // They live in the view model, and the view asks for them by the id of
    // the block: the cards of the panel may not write a title of their own.
    const model = source("../src/panel-view.ts");
    expect(model).toContain("时间轴（谁在什么时候把什么交给谁）");
    expect(model).toContain("宿主账本：派发（一次问答 = 一行）");
    expect(model).toContain("intent ＝ 编排者的派工单");
    expect(model).toContain("report ＝ 角色交回的回执");
    expect(model).toContain("三个真实会话（谁是谁）");
    const view = source("../src/panel.tsx");
    expect(view).not.toContain("派发表（");
    expect(view).not.toContain("时间轴（");
    expect(view).toContain("blockTitleOf");
  });
});
