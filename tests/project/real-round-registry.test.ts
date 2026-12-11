import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The real rounds are expensive, so they are opened per batch, not per fix.
 *
 * The owner ruled on 2026-12-02 that a real round is opened only when a
 * batch closes, when a defect shows up that cannot be reproduced locally,
 * or when an acceptance entry can only be evidenced by a real round. Every
 * real round carries a list of what it has to prove, and every finding of a
 * real round ends up either in a local test or in an explicit note that it
 * can only be verified by a real round.
 *
 * This check guards the part of that rule which can be compared by machine:
 *
 * 1. **Every round is on the list.** A round in the readings index of the
 *    interface book without an entry in the registry is a round nobody
 *    planned and nobody mapped.
 * 2. **A round of the rule's own time carries a list.** An empty list is
 *    only allowed for the rounds that ran before the rule existed, and only
 *    with a note saying so.
 * 3. **A finding on the list is real.** The number has to exist in the
 *    ledger of the risks or in the acceptance entries.
 * 4. **A local test on the list is real.** The file has to exist and the
 *    named case has to be in it; a local check has to point at a file that
 *    holds the string it names.
 * 5. **An excuse is written down.** "Only a real round can verify this"
 *    must say why; "a local test is still missing" must name the way
 *    out.
 * 6. **An open finding is not forgotten.** A risk a real round
 *    registered that is still open on the triage ledger has to have a
 *    home in that round's entry.
 * 7. **The rule itself is not quietly dropped.** The procedure, the round
 *    template and the injected role instructions all have to carry the
 *    list.
 */

const REGISTRY = ".sop/real-round-registry.json";
const BOOK = "docs/interfaces.md";
const RISKS = ".sop/docs/risk.md";
const TRIAGE = ".sop/docs/risk-triage.md";
const REQUIREMENTS = ".sop/docs/requirements.md";
const PROCEDURE = "docs/real-round-protocol.md";
const TASK_TEMPLATE = "templates/rounds/morgan-led-task.md";
const INSTRUCTIONS = "templates/rounds/morgan-led-instructions.md";

interface Finding {
  id: string;
  kind: "local_test" | "local_check" | "local_command" | "only_real_round" | "local_test_pending";
  test?: string;
  test_name?: string;
  file?: string;
  contains?: string;
  command?: string;
  note?: string;
}

/** Where one item of the list of a planned round goes: the entry it settles. */
interface ChecklistHome {
  item: string;
  id: string;
  related?: string[];
  note?: string;
}

interface Round {
  id: string;
  date: string;
  kind: string;
  status?: string;
  before_rule?: boolean;
  checklist_note?: string;
  verification_checklist: string[];
  checklist_homes?: ChecklistHome[];
  covers_open_findings?: boolean;
  findings: Finding[];
}

interface Registry {
  schema: string;
  rule_effective_from: string;
  rounds: Round[];
}

function readText(path: string): string {
  return readFileSync(path, "utf8");
}

function registry(): Registry {
  return JSON.parse(readText(REGISTRY)) as Registry;
}

/** The rounds of the readings index of the interface book. */
function roundsOfTheIndex(): string[] {
  const book = readText(BOOK);
  const start = book.indexOf("## 真实轮次读数索引");
  expect(start, "the interface book has no index of the readings of the real rounds").toBeGreaterThan(0);
  const rounds: string[] = [];
  for (const line of book.slice(start).split("\n")) {
    const match = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (match) rounds.push(match[1]);
  }
  return rounds;
}

/** The risks of one round: the ids of the section of the risk ledger that names it. */
function risksOfTheRound(roundId: string): string[] {
  const lines = readText(RISKS).split("\n");
  let section: string[] = [];
  let found: string[] = [];
  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (section.length > 0 && found.length === 0) found = idsOf(section);
      section = line.includes(roundId) ? [line] : [];
      continue;
    }
    if (section.length > 0) section.push(line);
  }
  if (section.length > 0 && found.length === 0) found = idsOf(section);
  return found;
}

function idsOf(lines: string[]): string[] {
  const ids = new Set<string>();
  for (const line of lines) {
    for (const match of line.matchAll(/R-FIX-\d+/g)) ids.add(match[0]);
  }
  return [...ids];
}

/** The class of every risk on the triage ledger. */
function triageClasses(): Map<string, string> {
  const classes = new Map<string, string>();
  for (const line of readText(TRIAGE).split("\n")) {
    if (!line.startsWith("| R-FIX-")) continue;
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
    classes.set(cells[0], cells[1]);
  }
  return classes;
}

describe("the real rounds are opened per batch and their findings stay behind", () => {
  it("the registry names the rule it serves", () => {
    const reg = registry();
    expect(reg.schema).toBe("maef.real-round-registry/2");
    expect(reg.rule_effective_from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(existsSync(reg.procedure)).toBe(true);
    expect(reg.rounds.length).toBeGreaterThan(0);
  });

  it("every round of the readings index is on the list", () => {
    const known = new Set(registry().rounds.map((round) => round.id));
    for (const round of roundsOfTheIndex()) {
      expect(known.has(round), `the round ${round} is in the readings index but not in the registry`).toBe(true);
    }
  });

  it("a round of the rule's own time carries a list of what it has to prove", () => {
    for (const round of registry().rounds) {
      if (round.before_rule === true) {
        expect(round.checklist_note, `the round ${round.id} needs a note about the rule`).toBeTruthy();
        continue;
      }
      expect(round.verification_checklist.length, `the round ${round.id} carries no list`).toBeGreaterThan(0);
      for (const item of round.verification_checklist) {
        expect(item.trim().length, `the round ${round.id} has an empty item in its list`).toBeGreaterThan(0);
      }
    }
  });

  it("a planned round says where every item of its list goes", () => {
    const risks = readText(RISKS);
    const requirements = readText(REQUIREMENTS);
    for (const round of registry().rounds) {
      if (round.status !== "planned") continue;
      const homes = round.checklist_homes ?? [];
      expect(
        homes.length,
        `the planned round ${round.id} does not say where its list goes`,
      ).toBe(round.verification_checklist.length);
      const claimed = new Set<string>();
      for (const home of homes) {
        expect(
          claimed.has(home.item),
          `the item ${home.item} of the round ${round.id} is claimed twice`,
        ).toBe(false);
        claimed.add(home.item);
        for (const id of [home.id, ...(home.related ?? [])]) {
          expect(
            risks.includes(id) || requirements.includes(id),
            `the home ${id} of the item ${home.item} of the round ${round.id} names nothing that exists`,
          ).toBe(true);
        }
        expect(
          home.note && home.note.length > 10,
          `the home of the item ${home.item} of the round ${round.id} says nothing`,
        ).toBe(true);
      }
      for (const item of round.verification_checklist) {
        const code = item.split(/\s+/)[0];
        expect(
          claimed.has(code),
          `the item ${code} of the round ${round.id} has no home`,
        ).toBe(true);
      }
    }
  });

  it("a planned round carries no reading yet", () => {
    for (const round of registry().rounds) {
      if (round.status !== "planned") continue;
      expect(
        round.findings.length,
        `the planned round ${round.id} already carries a reading`,
      ).toBe(0);
    }
  });

  it("every finding on the list names something that exists", () => {
    const risks = readText(RISKS);
    const requirements = readText(REQUIREMENTS);
    for (const round of registry().rounds) {
      for (const finding of round.findings) {
        expect(
          risks.includes(finding.id) || requirements.includes(finding.id),
          `the finding ${finding.id} of the round ${round.id} names nothing that exists`,
        ).toBe(true);
      }
    }
  });

  it("a local test on the list is a test that exists", () => {
    for (const round of registry().rounds) {
      for (const finding of round.findings) {
        if (finding.kind !== "local_test") continue;
        expect(finding.test, `the finding ${finding.id} names no test file`).toBeTruthy();
        expect(existsSync(finding.test!), `the test file ${finding.test} does not exist`).toBe(true);
        const source = readText(finding.test!);
        expect(
          source.includes(finding.test_name!),
          `the test file ${finding.test} holds no case named "${finding.test_name}"`,
        ).toBe(true);
      }
    }
  });

  it("a local check on the list points at a file that holds what it names", () => {
    for (const round of registry().rounds) {
      for (const finding of round.findings) {
        if (finding.kind !== "local_check") continue;
        expect(finding.file, `the finding ${finding.id} names no file`).toBeTruthy();
        expect(existsSync(finding.file!), `the file ${finding.file} does not exist`).toBe(true);
        expect(
          readText(finding.file!).includes(finding.contains!),
          `the file ${finding.file} holds no "${finding.contains}"`,
        ).toBe(true);
      }
    }
  });

  it("an excuse is written down, and a way out is named", () => {
    for (const round of registry().rounds) {
      for (const finding of round.findings) {
        if (finding.kind === "only_real_round") {
          expect(finding.note, `the finding ${finding.id} says only a real round can verify it, but says nothing`).toBeTruthy();
          expect(finding.note!.length, `the finding ${finding.id} has an empty note`).toBeGreaterThan(10);
        }
        if (finding.kind === "local_test_pending") {
          expect(finding.note, `the finding ${finding.id} is waiting for a local test, but names no way out`).toBeTruthy();
          expect(finding.note, `the finding ${finding.id} does not name its way out`).toContain("关闭路径");
        }
        if (finding.kind === "local_command") {
          expect(finding.command, `the finding ${finding.id} names no command`).toBeTruthy();
        }
      }
    }
  });

  it("an open finding of a real round is not forgotten", () => {
    const classes = triageClasses();
    for (const round of registry().rounds) {
      if (round.covers_open_findings !== true) continue;
      const mapped = new Set(round.findings.map((finding) => finding.id));
      for (const id of risksOfTheRound(round.id)) {
        const cls = classes.get(id);
        if (cls !== "fix_owed" && cls !== "owner_decision") continue;
        expect(
          mapped.has(id),
          `the risk ${id} of the round ${round.id} is still open (${cls}) but has no home in the registry`,
        ).toBe(true);
      }
    }
  });

  it("the rule is not quietly dropped from the procedure or the templates", () => {
    for (const path of [PROCEDURE, TASK_TEMPLATE, INSTRUCTIONS]) {
      expect(existsSync(path), `${path} does not exist`).toBe(true);
      expect(readText(path), `${path} does not carry the list of what the round has to prove`).toContain("要验清单");
    }
    // The evidence of a report has to name the item of the list it covers,
    // otherwise the machine cannot tell that the round took the reading.
    expect(
      readText(INSTRUCTIONS),
      "the instructions do not tell the role to name the acceptance entry in its evidence",
    ).toContain("归宿编号");
  });
});
