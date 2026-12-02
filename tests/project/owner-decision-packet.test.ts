import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The packet of the decisions the owner still owes us.
 *
 * The triage ledger (`.sop/docs/risk-triage.md`) holds the rows whose class
 * is `owner_decision`: things the assistant may prepare but may never decide.
 * A list of them that only lives in the ledger is a list nobody reads.
 *
 * So the packet exists: one document where every open decision is written
 * down with what is known, the one sentence the owner has to answer, and what
 * happens if the answer does not come. This test keeps the two in step, in
 * both directions:
 *
 *  - **Nothing is missing.** Every `owner_decision` row of the ledger has a
 *    section of its own in the packet.
 *  - **Nothing is stale.** Every decision item of the packet is still open
 *    in the ledger, so a closed decision cannot sit in the packet as if it
 *    were still pending.
 *  - **Nothing is decided.** No section of the packet says the item was
 *    approved, ruled on or signed. The packet prepares; the owner decides.
 *
 * The test reads the ledger and the packet as text. It does not judge the
 * merits of any decision, and it does not sign anything.
 */

const ROOT = resolve(__dirname, "..", "..");
const TRIAGE = join(ROOT, ".sop", "docs", "risk-triage.md");
const PACKET = join(ROOT, "docs", "reviews", "2026-12-02-owner-decision-packet.md");
const LEDGER = join(ROOT, ".sop", "tasks.json");
const ACCEPTANCE_PACK = "docs/acceptance/2026-12-02-pending-human-acceptance-pack.md";

/** One row of the triage ledger: the id and the class of the row. */
interface TriageRow {
  id: string;
  kind: string;
}

/** The rows of the triage ledger, in the order they are written down. */
function triageRows(): TriageRow[] {
  const rows: TriageRow[] = [];
  for (const line of readFileSync(TRIAGE, "utf8").split(/\r?\n/)) {
    if (!line.startsWith("| R-FIX-")) continue;
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
    rows.push({ id: cells[0], kind: cells[1] });
  }
  return rows;
}

/** The body of one section of the packet, by its heading. */
function sectionOf(packet: string, heading: string): string {
  const start = packet.indexOf(heading);
  if (start < 0) throw new Error(`the packet has no section "${heading}"`);
  const next = packet.indexOf("\n### ", start + heading.length);
  const nextH2 = packet.indexOf("\n## ", start + heading.length);
  const ends = [next, nextH2].filter((index) => index >= 0);
  const end = ends.length > 0 ? Math.min(...ends) : packet.length;
  return packet.slice(start, end);
}

/** The decision items the packet names: the risk ids it has a section for. */
function packetItems(packet: string): string[] {
  const items: string[] = [];
  for (const match of packet.matchAll(/^### (R-FIX-\d+)/gm)) items.push(match[1]);
  return items;
}

describe("the packet of the decisions the owner still owes us", () => {
  it("names every decision the triage ledger is still waiting for", () => {
    const packet = readFileSync(PACKET, "utf8");
    const pending = triageRows()
      .filter((row) => row.kind === "owner_decision")
      .map((row) => row.id);
    expect(pending.length).toBeGreaterThan(0);
    const items = packetItems(packet);
    expect(pending.filter((id) => !items.includes(id))).toEqual([]);
  });

  it("holds nothing that is already closed", () => {
    const packet = readFileSync(PACKET, "utf8");
    const open = new Set(
      triageRows()
        .filter((row) => row.kind === "owner_decision" || row.kind === "fix_owed")
        .map((row) => row.id),
    );
    const items = packetItems(packet);
    expect(items.filter((id) => !open.has(id))).toEqual([]);
  });

  it("prepares every decision instead of taking it", () => {
    const packet = readFileSync(PACKET, "utf8");
    for (const id of packetItems(packet)) {
      const body = sectionOf(packet, `### ${id}`);
      expect(body, `${id} does not say what the owner has to answer`).toContain(
        "需要你回答",
      );
      for (const forbidden of ["已批准", "已裁定", "已签字"]) {
        expect(body, `${id} reads as if the decision was taken`).not.toContain(
          forbidden,
        );
      }
    }
  });

  it("holds the state of the umbrella card as the ledger records it", () => {
    const packet = readFileSync(PACKET, "utf8");
    const ledger = JSON.parse(readFileSync(LEDGER, "utf8")) as {
      tasks: { id: string; status: string; verification: string }[];
    };
    const umbrella = ledger.tasks.find((task) => task.id === "B1-S1");
    expect(umbrella, "the ledger holds no umbrella card B1-S1").toBeTruthy();
    const body = sectionOf(packet, "### 伞卡 `B1-S1`");
    expect(body).toContain(umbrella!.status);
    expect(body).toContain("B1-S1");
  });

  it("points at the materials of the signatures instead of repeating them", () => {
    const packet = readFileSync(PACKET, "utf8");
    expect(packet).toContain(ACCEPTANCE_PACK);
    expect(packet).toContain("MEETUS-AC-009");
  });

  it("says out loud that the packet decides nothing", () => {
    const packet = readFileSync(PACKET, "utf8");
    expect(packet).toContain("不落任何决定");
    expect(packet).toContain("不代裁");
    expect(packet).toContain("不代签");
  });
});
