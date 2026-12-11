import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BASELINE_RULE_IDS,
  baselineBinding,
  baselineProblems,
  loadCodingTeamBaseline,
  roleBaselineView,
  sameBaseline,
} from "../src/baseline";
import { WorkLoopError } from "../src/errors";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeBaselineFixture } from "../src/fakes/baseline-fixture";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript, pauseScript } from "../src/fakes/scripts";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The one normative asset of the coding team baseline.
 *
 * The tests below prove three things:
 *
 * - the asset carries the approved text **as it was approved**: the
 *   eight common rules and the three roles are compared with the
 *   approved document itself, word by word;
 * - the host reads the asset and nothing else: an asset that is
 *   missing, invalid, of another structure version, without a role or
 *   with a contract reference that names a schema that does not exist
 *   is refused, and there is no copy of the rules in the code to fall
 *   back to;
 * - a run is bound to one version and one digest of the asset: another
 *   asset does not take the place of that one while the run is going.
 */

const APPROVED_SOURCE = "docs/proposals/CODING_TEAM_BASELINE-0.3-review.md";
const APPROVED_DIGEST = "47a53eea3cef5345e2302ae2d4b15e18f3c0ee4848a65423b3e3238f8c5cd111";
const ASSET_PATH = "policies/coding-team.json";

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: ["pnpm run test"],
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

let workspace: string;
let projectDir: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-baseline-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-baseline-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_binding" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

/**
 * Write an asset into a directory of the workspace of the test.
 *
 * The fixture writes the anchor of the approval as well: an asset
 * without an anchor is refused before its content is ever read.
 */
function writeAsset(dir: string, content: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "coding-team.json"), content, "utf8");
}

/**
 * Write an asset and the anchor of its approval into the workspace.
 *
 * The digest of the content of the asset is written into both, so that
 * the fixture is a valid asset of a content of its own.
 */
function writeAssetFixture(dir: string, asset: Record<string, unknown>): string {
  const written = writeBaselineFixture(dir, asset);
  return written.assetPath;
}

/** The approved document, read as it is. */
function approvedText(): string {
  return readFileSync(APPROVED_SOURCE, "utf8");
}

/** The eight common rules of the approved document. */
function approvedRules(): { id: string; title: string; text: string }[] {
  const rules: { id: string; title: string; text: string }[] = [];
  for (const line of approvedText().split(/\r?\n/)) {
    const match = /^\|\s*(BASE-\d{2})\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/.exec(line);
    if (match) rules.push({ id: match[1]!, title: match[2]!, text: match[3]! });
  }
  return rules;
}

/** The fixed text of one role of the approved document. */
function approvedRole(role: string): {
  duty: string;
  mustDo: string[];
  forbidden: string[];
  minimumDelivery: string;
} {
  const text = approvedText();
  const heading = new RegExp(`^###\\s+${role}：`, "m");
  const start = heading.exec(text);
  expect(start, `the approved document has no section of the ${role}`).not.toBeNull();
  const section = text
    .slice(start!.index)
    .replace(/^###[^\n]*\n/, "")
    .split(/^###\s/m)[0] ?? "";
  const duty = /\*\*职责\*\*：(.+)/.exec(section)?.[1]?.trim() ?? "";
  const mustDoBlock = /必须做到：\n+([\s\S]*?)\n\n/.exec(section)?.[1] ?? "";
  const mustDo = mustDoBlock
    .split(/\r?\n/)
    .map((line) => /^\d+\.\s*(.+)$/.exec(line.trim())?.[1]?.trim() ?? "")
    .filter((line) => line !== "");
  const forbidden = /禁止：(.+)/.exec(section)?.[1]?.trim() ?? "";
  const minimumDelivery = /最低交付：(.+)/.exec(section)?.[1]?.trim() ?? "";
  return {
    duty,
    mustDo,
    forbidden: forbidden
      .replace(/。$/, "")
      .split("；")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== ""),
    minimumDelivery,
  };
}

describe("the normative asset of the coding team baseline", () => {
  it("is read from the one file that may be edited", () => {
    const baseline = loadCodingTeamBaseline();
    expect(baseline.path.endsWith(join("policies", "coding-team.json"))).toBe(true);
    expect(baseline.baselineId).toBe("maef.coding-team");
    expect(baseline.version).toBe("0.3.0");
    expect(baseline.schemaVersion).toBe("0.2.0");
  });

  it("binds the digest of the bytes of the asset", () => {
    const baseline = loadCodingTeamBaseline();
    const bytes = readFileSync(baseline.path);
    expect(baseline.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(baseline.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("names the approved source and its digest", () => {
    const baseline = loadCodingTeamBaseline();
    expect(baseline.source.document).toBe(APPROVED_SOURCE);
    expect(baseline.source.sha256).toBe(APPROVED_DIGEST);
    // The digest of the approved document is the digest of its bytes:
    // one method, one meaning.
    const approved = readFileSync(APPROVED_SOURCE);
    expect(createHash("sha256").update(approved).digest("hex")).toBe(APPROVED_DIGEST);
  });

  it("carries the eight common rules exactly as the approved text states them", () => {
    const baseline = loadCodingTeamBaseline();
    const approved = approvedRules();
    expect(approved).toHaveLength(8);
    expect(baseline.commonRules).toHaveLength(8);
    expect(baseline.commonRules.map((rule) => rule.id)).toEqual(BASELINE_RULE_IDS);
    expect(baseline.commonRules).toEqual(approved);
  });

  it("carries the text of the three roles exactly as the approved text states them", () => {
    const baseline = loadCodingTeamBaseline();
    for (const role of ["orchestrator", "builder", "guardian"] as const) {
      const approved = approvedRole(role === "orchestrator" ? "Orchestrator" : role === "builder" ? "Builder" : "Guardian");
      const text = baseline.roles[role];
      expect(text.duty).toBe(approved.duty);
      expect(text.mustDo).toEqual(approved.mustDo);
      expect(text.forbidden).toEqual(approved.forbidden);
      expect(text.minimumDelivery).toBe(approved.minimumDelivery);
    }
  });

  it("refers to the contracts of the root instead of copying them", () => {
    const baseline = loadCodingTeamBaseline();
    expect(baseline.outputSchemas).toEqual({
      orchestrator: "work-loop-intent",
      builder: "work-loop-report",
      guardian: "work-loop-report",
    });
    const raw = JSON.parse(readFileSync(ASSET_PATH, "utf8")) as unknown;
    expect(baselineProblems(raw, undefined)).toEqual([]);
    for (const role of ["orchestrator", "builder", "guardian"] as const) {
      expect(existsSync(join("schemas", `${baseline.outputSchemas[role]}.schema.json`))).toBe(true);
    }
  });

  it("refers to the project rules instead of copying them", () => {
    const baseline = loadCodingTeamBaseline();
    const references = baseline.projectRules.map((rule) => rule.reference);
    expect(references).toContain(".sop/docs/constitution.md");
    expect(references).toContain(".sop/tasks.json");
  });

  it("does not carry the no-tool rule of one run into the common rules", () => {
    // The no-tool restriction belongs to the run and to its policy, not to
    // the rules of the roles.
    const baseline = loadCodingTeamBaseline();
    const text = JSON.stringify(baseline);
    expect(text).not.toMatch(/denies every action/);
    expect(text).not.toMatch(/You may not call a tool/);
  });

  it("is found from another working directory", () => {
    const before = process.cwd();
    try {
      process.chdir(workspace);
      const baseline = loadCodingTeamBaseline();
      expect(baseline.baselineId).toBe("maef.coding-team");
    } finally {
      process.chdir(before);
    }
  });

  it("keeps the normative text in the asset and nowhere else in the code", () => {
    // The rules of the roles are written down once. A second copy in the
    // code would be a second source that may drift.
    const sources = [
      "packages/maef-orchestrator/src/protocol.ts",
      "packages/maef-orchestrator/src/service.ts",
      "packages/maef-orchestrator/src/baseline.ts",
      "packages/maef-cli/src/work-loop-commands.ts",
    ];
    for (const source of sources) {
      const text = readFileSync(source, "utf8");
      expect(text).not.toMatch(/只在已批准范围内工作/);
      expect(text).not.toMatch(/代替Builder做被派发实现/);
      expect(text).not.toMatch(/You are the Orchestrator/);
    }
  });

  it("carries the source of the generated example of the envelope", () => {
    // The example of the envelope is a generated view: it names the
    // version and the digest of the asset it was made from.
    const example = JSON.parse(readFileSync("examples/work-loop-envelope.json", "utf8")) as {
      role_profile: { baseline_sha256: string; baseline_version: string };
    };
    const baseline = loadCodingTeamBaseline();
    expect(example.role_profile.baseline_sha256).toBe(baseline.sha256);
    expect(example.role_profile.baseline_version).toBe(baseline.version);
  });
});

describe("the refusals of the host", () => {
  it("refuses an asset that is not there", () => {
    expect(() => loadCodingTeamBaseline({ policyDir: join(workspace, "empty") })).toThrow(
      /does not exist/,
    );
  });

  it("refuses an asset that is not JSON", () => {
    const dir = join(workspace, "not-json");
    writeAsset(dir, "{");
    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(/is not JSON/);
  });

  it("refuses an asset of another structure version", () => {
    const dir = join(workspace, "other-version");
    const asset = JSON.parse(readFileSync(ASSET_PATH, "utf8")) as Record<string, unknown>;
    asset["schema_version"] = "0.3.0";
    writeAssetFixture(dir, asset);
    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(/not usable/);
  });

  it("refuses an asset that misses a role", () => {
    const dir = join(workspace, "no-role");
    const asset = JSON.parse(readFileSync(ASSET_PATH, "utf8")) as Record<string, unknown>;
    const roles = asset["roles"] as Record<string, unknown>;
    delete roles["guardian"];
    writeAssetFixture(dir, asset);
    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(/not usable/);
  });

  it("refuses an asset that names a contract that does not exist", () => {
    const dir = join(workspace, "wrong-contract");
    const asset = JSON.parse(readFileSync(ASSET_PATH, "utf8")) as Record<string, unknown>;
    (asset["output_contracts"] as Record<string, string>)["builder"] = "work-loop-unknown";
    writeAssetFixture(dir, asset);
    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(/does not exist/);
  });

  it("refuses an asset that misses one of the eight common rules", () => {
    const dir = join(workspace, "no-rule");
    const asset = JSON.parse(readFileSync(ASSET_PATH, "utf8")) as Record<string, unknown>;
    (asset["common_rules"] as Record<string, unknown>[]).pop();
    writeAssetFixture(dir, asset);
    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(/BASE-08/);
  });

  it("does not fall back to rules that are written in the code", () => {
    // There is no second copy of the rules: a refusal of the asset is a
    // refusal of the run.
    const dir = join(workspace, "empty");
    expect(() => loadCodingTeamBaseline({ policyDir: dir })).toThrow(WorkLoopError);
  });
});

describe("the binding of a run", () => {
  it("binds the run to the version and the digest of the asset", () => {
    const baseline = loadCodingTeamBaseline();
    const binding = baselineBinding(baseline);
    expect(sameBaseline(binding, baselineBinding(loadCodingTeamBaseline()))).toBe(true);
    expect(sameBaseline(binding, { ...binding, baselineSha256: "0".repeat(64) })).toBe(false);
    expect(sameBaseline(binding, { ...binding, baselineVersion: "9.9.9" })).toBe(false);
  });

  it("instantiates the role from the asset", () => {
    const baseline = loadCodingTeamBaseline();
    const view = roleBaselineView(baseline, "guardian");
    expect(view.role).toBe("guardian");
    expect(view.baselineSha256).toBe(baseline.sha256);
    expect(view.commonRules).toHaveLength(8);
    expect(view.duty).toBe(baseline.roles.guardian.duty);
    expect(view.forbidden).toEqual(baseline.roles.guardian.forbidden);
    expect(view.outputSchema).toBe("work-loop-report");
    expect(view.projectRules.map((rule) => rule.reference)).toContain(".sop/docs/constitution.md");
  });

  it("carries the stage rule and the no-delivery note into the view of the Orchestrator", () => {
    // 0.3.0 writes the stage rule and the note about a round that needs
    // no delivery into the duty of the Orchestrator itself, so that the
    // role and the framework say the same thing.
    const baseline = loadCodingTeamBaseline();
    const view = roleBaselineView(baseline, "orchestrator");
    expect(view.mustDo.some((rule) => rule.includes("阶段读数"))).toBe(true);
    expect(view.mustDo.some((rule) => rule.includes("本轮无需交付"))).toBe(true);
    expect(view.forbidden.some((rule) => rule.includes("阶段规则当成可以绕过的建议"))).toBe(true);
  });

  it("does not change the rules of a run when the asset changes", async () => {
    // The run is bound to the version of the asset that it was started
    // with. Another asset does not take the place of that one: the run
    // waits for a decision of a human.
    const runDir = join(workspace, "run");
    const baseline = loadCodingTeamBaseline();
    const first = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: directPassScript }),
      epoch: "epoch_one",
      ownerId: "owner_one",
      baseline,
    });
    const input: WorkLoopStartInput = {
      taskRef: "task_binding",
      projectRef: "project_binding",
      projectDir,
      coreStoreId: "store_test",
      coreEpoch: "epoch_core_test",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: ROLES,
      policy: POLICY,
    };
    let runId = "";
    try {
      const started = first.start(input);
      runId = started.run.runId;
      expect(started.run.baselineId).toBe(baseline.baselineId);
      expect(started.run.baselineVersion).toBe(baseline.version);
      expect(started.run.baselineSha256).toBe(baseline.sha256);
    } finally {
      first.close();
    }

    // Another asset: the same rules with one changed word. It is a valid
    // asset of a content of its own: the fixture writes the anchor of
    // that content.
    const dir = join(workspace, "changed");
    const asset = JSON.parse(readFileSync(ASSET_PATH, "utf8")) as Record<string, unknown>;
    const rules = asset["common_rules"] as Record<string, unknown>[];
    rules[0]!["text"] = `${String(rules[0]!["text"])}（改过的版本）`;
    writeAssetFixture(dir, asset);
    const changed = loadCodingTeamBaseline({ policyDir: dir });

    const second = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: directPassScript }),
      epoch: "epoch_two",
      ownerId: "owner_two",
      baseline: changed,
    });
    try {
      const status = await second.advance(runId);
      expect(status.run.state).toBe("paused");
      expect(status.blockedReason).toBe("baseline_version_mismatch");
      // Only the dispatch that was written before the change went out.
      expect(status.dispatches).toHaveLength(1);
    } finally {
      second.close();
    }
  });

  it("continues a run with the version that it was bound to", async () => {
    // The recovery of a run loads the version that the run was bound to.
    // A run is not blocked by a change that did not happen.
    const baseline = loadCodingTeamBaseline();
    const service = WorkLoopService.open({
      runDir: join(workspace, "run-same-version"),
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: pauseScript }),
      epoch: "epoch_one",
      ownerId: "owner_one",
      baseline,
    });
    const input: WorkLoopStartInput = {
      taskRef: "task_binding",
      projectRef: "project_binding",
      projectDir,
      coreStoreId: "store_test",
      coreEpoch: "epoch_core_test",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: ROLES,
      policy: POLICY,
    };
    try {
      const started = service.start(input);
      await service.advance(started.run.runId);
      expect(service.status(started.run.runId).run.state).toBe("paused");

      const resumed = service.resume(started.run.runId, {
        action: "continue",
        note: "a human read the session and continues the run",
      });
      expect(resumed.run.state).toBe("active");
      expect(resumed.blockedReason).not.toBe("baseline_version_mismatch");
      // The export of the run names the binding, so that a reader of the
      // file knows the rules that the roles were given.
      const exported = service.exportRun(started.run.runId);
      expect(exported["baseline"]).toEqual({
        id: baseline.baselineId,
        version: baseline.version,
        sha256: baseline.sha256,
      });
    } finally {
      service.close();
    }
  });

  it("does not continue a run with a resume when the asset changed", async () => {
    const runDir = join(workspace, "run-resume");
    const baseline = loadCodingTeamBaseline();
    const first = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: directPassScript }),
      epoch: "epoch_one",
      ownerId: "owner_one",
      baseline,
    });
    const input: WorkLoopStartInput = {
      taskRef: "task_binding",
      projectRef: "project_binding",
      projectDir,
      coreStoreId: "store_test",
      coreEpoch: "epoch_core_test",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: ROLES,
      policy: POLICY,
    };
    let runId = "";
    try {
      runId = first.start(input).run.runId;
    } finally {
      first.close();
    }

    const dir = join(workspace, "changed-resume");
    const asset = JSON.parse(readFileSync(ASSET_PATH, "utf8")) as Record<string, unknown>;
    const rules = asset["common_rules"] as Record<string, unknown>[];
    rules[0]!["text"] = `${String(rules[0]!["text"])}（另一个版本）`;
    writeAssetFixture(dir, asset);
    const changed = loadCodingTeamBaseline({ policyDir: dir });

    const second = WorkLoopService.open({
      runDir,
      port: new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: directPassScript }),
      epoch: "epoch_two",
      ownerId: "owner_two",
      baseline: changed,
    });
    try {
      const status = second.resume(runId, { action: "continue", note: "go on" });
      expect(status.run.state).toBe("paused");
      expect(status.blockedReason).toBe("baseline_version_mismatch");
      expect(status.dispatches).toHaveLength(1);
    } finally {
      second.close();
    }
  });
});
