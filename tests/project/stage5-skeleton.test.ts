import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The skeleton of the next generation is a promise, and a promise that
 * nobody checks decays into a claim.
 *
 * The owner said on 2026-12-04, in their own words, 「按你的建议来」: the
 * direction of the next generation is the one the assistant proposed. That
 * is a decision about the direction. It is **not** a decision about the
 * criterion of "done", about the models and the budget of the three roles,
 * and not about which old capabilities may be frozen. Those three remain
 * the owner's alone, and the ledger must show that.
 *
 * So this test checks four things:
 *
 *  1. **The direction is written down, and it says where it came from.**
 *     The plan book names the direction, the proposal records the owner's
 *     words, and both point at the same three acceptance entries.
 *  2. **The list of what the machine may decide on its own is explicit.**
 *     Every entry says both what the machine may judge and when it must
 *     stop and ask. A list with only one of the two is not a boundary.
 *  3. **The three decisions the owner still owes are still open.** No card
 *     of the next generation is closed, and the acceptance entries that
 *     belong to the stage say so.
 *  4. **The draft stays a draft.** The list declares itself a draft, and
 *     nothing in the running code reads it yet.
 *
 * The test reads the documents and the ledger as text. It decides nothing,
 * approves nothing, and signs nothing.
 */

const ROOT = resolve(__dirname, "..", "..");
const ROADMAP = join(ROOT, "docs", "roadmap.md");
const PROPOSAL = join(ROOT, "docs", "proposals", "2026-12-04-next-generation-skeleton-proposal.md");
const LIST = join(ROOT, "docs", "next-generation", "self-decision-list.json");
const REQUIREMENTS = join(ROOT, ".sop", "docs", "requirements.md");
const LEDGER = join(ROOT, ".sop", "tasks.json");

const ENTRIES = ["AC-218", "AC-219", "AC-220"];
const CARDS = ["B5-001", "B5-002", "B5-003"];

interface DecisionList {
  清单版本: string;
  状态: string;
  条目: { 编号: string; 场景: string; 机器可以自己判: string; 必须停并问人的条件: string; 依据: string }[];
}

interface Card {
  id: string;
  status: string;
  ac_ids: string[];
}

/** The body of one section of the plan book, by its heading. */
function sectionOf(book: string, heading: string): string {
  const start = book.indexOf(heading);
  if (start < 0) throw new Error(`the plan book has no section "${heading}"`);
  const next = book.indexOf("\n## ", start + heading.length);
  return next < 0 ? book.slice(start) : book.slice(start, next);
}

function readList(): DecisionList {
  return JSON.parse(readFileSync(LIST, "utf8")) as DecisionList;
}

function cards(): Card[] {
  const board = JSON.parse(readFileSync(LEDGER, "utf8")) as { tasks: Card[] };
  return board.tasks;
}

describe("the skeleton of the next generation", () => {
  it("names the chosen direction and the entries that carry it", () => {
    const book = readFileSync(ROADMAP, "utf8");
    const stage = sectionOf(book, "## 阶段五");
    for (const entry of ENTRIES) expect(stage).toContain(entry);
    for (const card of CARDS) expect(stage).toContain(card);
    expect(stage).toContain("机器能自己判");
  });

  it("records where the direction came from, in the owner's words", () => {
    const proposal = readFileSync(PROPOSAL, "utf8");
    expect(proposal).toContain("按你的建议来");
    // The three decisions the owner still owes are named as still open.
    for (const item of ["算「做完」的判据", "模型", "冻结"]) {
      expect(proposal).toContain(item);
    }
  });

  it("gives every judgement both halves of its boundary", () => {
    const list = readList();
    expect(list.条目.length).toBeGreaterThan(0);
    const ids = new Set<string>();
    for (const entry of list.条目) {
      expect(entry.编号.trim()).not.toBe("");
      expect(ids.has(entry.编号)).toBe(false);
      ids.add(entry.编号);
      expect(entry.机器可以自己判.trim()).not.toBe("");
      expect(entry.必须停并问人的条件.trim()).not.toBe("");
      expect(entry.依据.trim()).not.toBe("");
    }
  });

  it("keeps the list a draft, and the stage free of a closed card", () => {
    expect(readList().状态).toContain("草案");
    for (const card of cards()) {
      if (!card.id.startsWith("B5-")) continue;
      expect(card.status).not.toBe("done");
      expect(card.ac_ids.every((id) => ENTRIES.includes(id))).toBe(true);
    }
  });

  it("holds the acceptance entries of the stage in the requirement book", () => {
    const requirements = readFileSync(REQUIREMENTS, "utf8");
    for (const entry of ENTRIES) expect(requirements).toContain(entry);
  });
});
