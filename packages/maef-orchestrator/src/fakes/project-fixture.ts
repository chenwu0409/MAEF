/**
 * The project of a synthetic run.
 *
 * The roles of a run receive the rules of the project with their
 * content. A stand-in may not read a file, so the material has to be
 * somewhere on the disk before the run starts.
 *
 * This helper writes a small project into a directory: the constitution
 * of the project, the ledger of its tasks with one card and the manifest
 * of the facts of the project. It writes the material that the demo and
 * the tests need and nothing else: the project of a real run keeps its
 * own files.
 *
 * The manifest of the facts is written here on purpose: the host reads
 * it before a run starts and refuses a project whose manifest is not
 * there, so a fixture project that has none is a project whose runs
 * never start. The manifest that is written here is the one of this
 * file and not the one of the repository: it is synthetic material with
 * its own sources, and it is written by the fixture itself.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The options of the fixture project. */
export interface FixtureProjectOptions {
  /** The task that the ledger holds a card for. */
  readonly taskRef: string;
  /** The title of the card. */
  readonly title?: string;
  /** The acceptance entries of the card. */
  readonly cardAcIds?: readonly string[];
  /** The acceptance entries of the card that this run delivers. */
  readonly roundAcceptanceAcIds?: readonly string[];
  /** The text of the constitution of the project. */
  readonly constitution?: string;
  /**
   * The facts of the manifest of the project.
   *
   * The facts of the fixture are the ones of {@link FIXTURE_FACTS} when
   * the option is not given. A caller that needs a manifest of its own
   * gives the facts of it here; the sources of the facts that the
   * fixture knows are written by the fixture, and a source that the
   * fixture does not know is left to the caller.
   */
  readonly facts?: readonly FixtureFact[];
}

/** One fact of the manifest of a fixture project. */
export interface FixtureFact {
  /** The id of the fact; it is unique in the manifest. */
  readonly id: string;
  /** The class of the fact. */
  readonly class: string;
  /** The state of the fact. */
  readonly status: string;
  /** The version of the source of the fact. */
  readonly version: string;
  /** The path of the source of the fact, relative to the project. */
  readonly source: string;
  /** The note of the fact. */
  readonly note: string;
}

/** The constitution of a fixture project. */
export const FIXTURE_CONSTITUTION = [
  "# 项目宪法（样例）",
  "",
  "本文件是样例项目的宪法正文，用于合成验证。",
  "",
  "- 只在已批准范围内工作。",
  "- 如实报告，以证据声明结果。",
].join("\n");

/**
 * The material of the facts of the fixture project.
 *
 * The paths are the ones of the sources of {@link FIXTURE_FACTS}. Every
 * text is short: the host delivers the content of a source to the roles
 * and refuses a source that is longer than it may deliver.
 */
export const FIXTURE_FACT_SOURCES: Readonly<Record<string, string>> = {
  "docs/decisions/fixture-decision.md": [
    "# 样例决定（当前）",
    "",
    "本文件是样例项目的当前决定正文，用于合成验证。",
    "",
    "- 一个事实有一个权威来源。",
    "- 状态与版本随事实一起交付。",
    "",
  ].join("\n"),
  "docs/decisions/fixture-superseded-decision.md": [
    "# 样例决定（已被取代）",
    "",
    "本文件是样例项目的旧决定正文：它已被取代，不是当前依据。",
    "",
  ].join("\n"),
  "docs/background/fixture-background.md": [
    "# 样例背景",
    "",
    "本文件是样例任务的范围与背景正文，用于合成验证。",
    "",
  ].join("\n"),
  "docs/guides/fixture-guide.md": [
    "# 样例指南",
    "",
    "本文件是样例项目的开发指南正文，用于合成验证。",
    "",
  ].join("\n"),
};

/**
 * The facts of the manifest of the fixture project.
 *
 * The manifest holds one current fact of every class but one, and one
 * fact that was superseded: the classes never hold two current facts,
 * every id is used once, every source is the authority of one fact only,
 * and the ledger of the tasks and the constitution of the project are not
 * registered again.
 */
export const FIXTURE_FACTS: readonly FixtureFact[] = [
  {
    id: "fixture-decision-core",
    class: "decision",
    status: "current",
    version: "0.1",
    source: "docs/decisions/fixture-decision.md",
    note: "样例项目的当前决定正文。",
  },
  {
    id: "fixture-decision-superseded",
    class: "decision",
    status: "superseded",
    version: "0.0",
    source: "docs/decisions/fixture-superseded-decision.md",
    note: "样例项目的旧决定：它已被取代，不是当前依据。",
  },
  {
    id: "fixture-background-scope",
    class: "background",
    status: "current",
    version: "0.1",
    source: "docs/background/fixture-background.md",
    note: "样例任务的范围与背景。",
  },
  {
    id: "fixture-guide-safety",
    class: "guide",
    status: "current",
    version: "0.1",
    source: "docs/guides/fixture-guide.md",
    note: "样例项目的开发指南：可复用的做法。",
  },
];

/**
 * Write a project with a constitution, a ledger that holds one card and
 * the manifest of its facts.
 *
 * The directory is created when it does not exist. The card carries the
 * fields that the roles of a run need: the identity of the task, its
 * state and the acceptance criteria it has to meet. The manifest of the
 * facts carries the facts of the fixture with the sources that are their
 * authority, so that the host may read the facts of the project and hand
 * them to the roles of the run.
 */
export function writeFixtureProject(dir: string, options: FixtureProjectOptions): string {
  const sopDir = join(dir, ".sop");
  const docsDir = join(sopDir, "docs");
  mkdirSync(docsDir, { recursive: true });
  writeFileSync(
    join(docsDir, "constitution.md"),
    options.constitution ?? FIXTURE_CONSTITUTION,
    "utf8",
  );
  const ledger = {
    schema_version: "0.1.0",
    release: { required_task_ids: [options.taskRef] },
    tasks: [
      {
        id: options.taskRef,
        title: options.title ?? `任务 ${options.taskRef}`,
        phase: 1,
        status: "in_progress",
        verification: "planned",
        ac_ids: [...(options.cardAcIds ?? ["AC-FIXTURE-001"])],
        ...(options.roundAcceptanceAcIds === undefined
          ? {}
          : { round_acceptance_ac_ids: [...options.roundAcceptanceAcIds] }),
        depends_on: [],
        owner: "项目负责人（human-source-owner）",
        implementation: ["packages/maef-orchestrator/src"],
        tests: ["packages/maef-orchestrator/tests"],
        evidence: [`.sop/evidence/${options.taskRef}/result.json`],
        status_note: "样例卡片：状态说明不投递给角色。",
        checklist: [{ item: "样例检查项", status: "planned" }],
      },
    ],
    release_history: [],
  };
  writeFileSync(join(sopDir, "tasks.json"), `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  writeFactsOfFixtureProject(dir, options.facts ?? FIXTURE_FACTS);
  return dir;
}

/**
 * Write the manifest of the facts of a fixture project.
 *
 * The sources that the fixture knows are written with their own text, so
 * that every fact of the manifest has a file that is there to be read. A
 * source that the fixture does not know is not written: a caller that
 * names one writes it itself.
 */
export function writeFactsOfFixtureProject(dir: string, facts: readonly FixtureFact[]): string {
  for (const [path, content] of Object.entries(FIXTURE_FACT_SOURCES)) {
    writeFileOfProject(dir, path, content);
  }
  const manifest = {
    schema_version: "0.1.0",
    facts: facts.map((fact) => ({
      id: fact.id,
      class: fact.class,
      status: fact.status,
      version: fact.version,
      source: fact.source,
      note: fact.note,
    })),
  };
  writeFileOfProject(dir, "docs/facts.json", `${JSON.stringify(manifest, null, 2)}\n`);
  return dir;
}

/** Write one file of a fixture project, making its directory when needed. */
function writeFileOfProject(dir: string, path: string, content: string): void {
  const target = join(dir, ...path.split("/"));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, "utf8");
}
