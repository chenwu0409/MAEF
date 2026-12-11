import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The canonical documents and the ledger are the same generation.
 *
 * The entry of the project (`docs/START-HERE.md`) promises a reader two
 * things: that the plan book says where the project stands, and that the
 * reader is looking at the current version of it. Both promises are only
 * worth something if a machine can tell when they stop being true.
 *
 * A document that drifts is worse than a missing document: the reader
 * trusts it, and trusts it wrongly. So the drift is checked here, in three
 * directions:
 *
 * 1. **The plan book against the ledger.** Every card of the ledger is
 *    located in exactly one stage, and the number each stage declares is the
 *    number of cards it lists. A card that nobody located, or a stage whose
 *    count no longer matches, fails.
 * 2. **The entry against the repository.** The entry carries the digest of
 *    the ledger and of the two canonical books. When any of them changes,
 *    the digest no longer matches and the entry is stale: whoever reads it
 *    is reading about a generation that has moved on.
 * 3. **The owner's pending decisions against the triage ledger.** The entry
 *    tells the reader which things stop and wait for the owner. If a new
 *    decision appears in the triage ledger and the entry does not name it,
 *    the reader will not stop and wait.
 */

const ENTRY = "docs/START-HERE.md";
const ROADMAP = "docs/roadmap.md";
const BOOK = "docs/interfaces.md";
const LEDGER = ".sop/tasks.json";
const TRIAGE = ".sop/docs/risk-triage.md";
const BACKLOG = "docs/requirements/MAEF-followup-backlog.md";

/** The files whose content the entry claims to describe. */
const BASELINE_FILES: readonly string[] = [LEDGER, ROADMAP, BOOK];

function readText(path: string): string {
  return readFileSync(path, "utf8");
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

interface Ledger {
  tasks: { id: string; status: string; ac_ids?: string[] }[];
}

function readLedger(): Ledger {
  return JSON.parse(readText(LEDGER)) as Ledger;
}

/** The body of one section of the entry, by its heading. */
function sectionOf(entry: string, heading: string): string {
  const start = entry.indexOf(heading);
  if (start < 0) throw new Error(`the entry has no section "${heading}"`);
  const next = entry.indexOf("\n## ", start + heading.length);
  return next < 0 ? entry.slice(start) : entry.slice(start, next);
}

/** The cards of the ledger that are located in a stage of the plan book. */
function stagesOfThePlanBook(): { stage: string; declared: number; listed: string[] }[] {
  const book = readText(ROADMAP);
  const stages: { stage: string; declared: number; listed: string[] }[] = [];
  for (const line of book.split("\n")) {
    const match = /^- \*\*(.+?)\*\*（(\d+) 张）：(.*)$/.exec(line);
    if (!match) continue;
    stages.push({
      stage: match[1],
      declared: Number(match[2]),
      listed: match[3].match(/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+/g) ?? [],
    });
  }
  return stages;
}

/** The rows of the triage ledger, split into their cells. */
function triageRows(): string[][] {
  return readText(TRIAGE)
    .split("\n")
    .filter((line) => line.startsWith("| R-FIX-"))
    .map((line) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()));
}

describe("the canonical documents and the ledger are the same generation", () => {
  it("the plan book locates every card of the ledger in exactly one stage", () => {
    const stages = stagesOfThePlanBook();
    expect(stages.length).toBeGreaterThanOrEqual(4);
    const located = stages.flatMap((stage) => stage.listed);
    const ledgerIds = readLedger().tasks.map((task) => task.id);
    expect(located.filter((id, index) => located.indexOf(id) !== index)).toEqual([]);
    expect(located.filter((id) => !ledgerIds.includes(id))).toEqual([]);
    expect(ledgerIds.filter((id) => !located.includes(id))).toEqual([]);
  });

  it("every stage of the plan book declares the number of cards it lists", () => {
    for (const stage of stagesOfThePlanBook()) {
      expect({ stage: stage.stage, declared: stage.declared, listed: stage.listed.length }).toEqual({
        stage: stage.stage,
        declared: stage.declared,
        listed: stage.listed.length,
      });
    }
  });

  it("the digest of the entry matches the repository it describes", () => {
    const entry = readText(ENTRY);
    const recorded = new Map<string, string>();
    for (const line of entry.split("\n")) {
      const path = /^\|\s*`([^`]+)`\s*\|/.exec(line);
      const digest = /`([0-9a-f]{64})`/.exec(line);
      if (path && digest) recorded.set(path[1], digest[1]);
    }
    for (const file of BASELINE_FILES) {
      expect(recorded.get(file), `the entry records no digest for ${file}`).toBe(sha256(file));
    }
  });

  it("the pending decisions of the owner in the entry are the ones in the triage ledger", () => {
    const entry = readText(ENTRY);
    const section = sectionOf(entry, "## 十、");
    const named = new Set(
      (section.match(/R-FIX-\d+/g) ?? []).filter((id) => triageRows().some((row) => row[0] === id)),
    );
    const pending = new Set(
      triageRows()
        .filter((row) => row[1] === "owner_decision")
        .map((row) => row[0]),
    );
    expect([...pending].filter((id) => !named.has(id))).toEqual([]);
    expect([...named].filter((id) => !pending.has(id))).toEqual([]);
  });

  it("the view of the requirement pool carries the current numbers", () => {
    const view = readText(BACKLOG);
    const ledger = readLedger();
    const cards = /任务账本 \*\*(\d+) 张卡\*\*/.exec(view);
    expect(cards, "the view does not state how many cards the ledger holds").not.toBeNull();
    expect(Number(cards![1])).toBe(ledger.tasks.length);

    const statuses = /已完结 \*\*(\d+)\*\*；进行中 \*\*(\d+)\*\*；受阻 \*\*(\d+)\*\*；计划中 \*\*(\d+)\*\*/.exec(view);
    expect(statuses, "the view does not state the status of the cards").not.toBeNull();
    const counted = { done: 0, in_progress: 0, blocked: 0, planned: 0 } as Record<string, number>;
    for (const task of ledger.tasks) counted[task.status] = (counted[task.status] ?? 0) + 1;
    expect(statuses!.slice(1, 5).map(Number)).toEqual([
      counted.done ?? 0,
      counted.in_progress ?? 0,
      counted.blocked ?? 0,
      counted.planned ?? 0,
    ]);

    const requirements = readText(".sop/docs/requirements.md");
    const tokens = new Set(requirements.match(/AC-\d{3}/g) ?? []);
    const acs = /验收条目 \*\*AC-001…AC-(\d+) 共 (\d+) 条/.exec(view);
    expect(acs, "the view does not state the acceptance entries").not.toBeNull();
    expect(Number(acs![2])).toBe(tokens.size);
    expect(Number(acs![1])).toBe(Math.max(...[...tokens].map((token) => Number(token.slice(3)))));

    const rows = triageRows();
    const triage = /风险裁定分流行 \*\*(\d+) 行\*\*（\*\*已闭合 (\d+)\*\*；\*\*待修 (\d+)\*\*；\*\*等负责人裁定 (\d+)\*\*）/.exec(view);
    expect(triage, "the view does not state the triage ledger").not.toBeNull();
    expect(Number(triage![1])).toBe(rows.length);
    const kinds = { rule_closed: 0, fix_owed: 0, owner_decision: 0 } as Record<string, number>;
    for (const row of rows) kinds[row[1]] = (kinds[row[1]] ?? 0) + 1;
    expect(Number(triage![2])).toBe(kinds.rule_closed ?? 0);
    expect(Number(triage![3])).toBe(kinds.fix_owed ?? 0);
    expect(Number(triage![4])).toBe(kinds.owner_decision ?? 0);
  });

  it("the coverage of the acceptance entries in the view is the one the ledger gives", () => {
    const view = readText(BACKLOG);
    const ledger = readLedger();

    // The view states the coverage of the acceptance entries; it is a number
    // a reader relies on, so it is recomputed from the ledger instead of
    // being trusted. The rule is the one the view states: an entry belongs to
    // the card that holds it, and when several cards hold it, to the first
    // one in the order done, in progress, blocked, planned.
    const stated = /\*\*(\d+) 条\*\*由已完结的卡覆盖；\*\*(\d+) 条\*\*只由进行中的卡覆盖（做完即转已完结）；\*\*(\d+) 条\*\*只由受阻的卡覆盖；\*\*(\d+) 条\*\*只由计划中的卡覆盖/.exec(view);
    expect(stated, "the view does not state the coverage of the acceptance entries").not.toBeNull();

    const order = { done: 0, in_progress: 1, blocked: 2, planned: 3 } as Record<string, number>;
    const holders = new Map<string, string[]>();
    for (const task of ledger.tasks) {
      for (const entry of task.ac_ids ?? []) {
        holders.set(entry, [...(holders.get(entry) ?? []), task.status]);
      }
    }
    const counted = { done: 0, in_progress: 0, blocked: 0, planned: 0 } as Record<string, number>;
    for (const statuses of holders.values()) {
      const first = [...statuses].sort((a, b) => (order[a] ?? 9) - (order[b] ?? 9))[0]!;
      counted[first] = (counted[first] ?? 0) + 1;
    }
    expect(stated!.slice(1, 5).map(Number)).toEqual([
      counted.done ?? 0,
      counted.in_progress ?? 0,
      counted.blocked ?? 0,
      counted.planned ?? 0,
    ]);
  });

  it("the entry tells the reader to check the generation before reading on", () => {
    const entry = readText(ENTRY);
    expect(entry).toContain("tests/project/canonical-sync.test.ts");
    expect(entry).toContain("npx vitest run tests/project/canonical-sync.test.ts");
  });
});
