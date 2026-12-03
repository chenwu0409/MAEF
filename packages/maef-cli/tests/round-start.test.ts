/**
 * The start of a round: the mechanical part is derived, and the part that
 * is the owner's own words is written as a skeleton and waited for.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { modelPreferenceRoot, readVerificationChecklist, saveProjectModelChoice, saveProjectRoleModelChoice } from "../../maef-runner/dist/index.js";
import { startRound, requestSkeleton, planSkeleton, carriesContent } from "../src/round-start.js";

const providerId = "minimax-cn-coding-plan-go";
const modelId = "synthetic-model";

function syntheticProfile(): unknown {
  const empty = { read: [], write: [], commands: [], network: [] };
  return {
    profile_id: "synthetic",
    ceiling: { files: ["src/**"], commands: [], network: [] },
    roles: {
      orchestrator: { ...empty },
      builder: { ...empty, write: ["src/**"] },
      guardian: { ...empty },
    },
  };
}

interface Fixture {
  readonly root: string;
  readonly project: string;
  readonly installRoot: string;
  readonly runtimeRoot: string;
  readonly env: NodeJS.ProcessEnv;
}

function fixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), "maef-round-start-"));
  const project = join(root, "project");
  const installRoot = join(root, "install");
  const runtimeRoot = join(root, "runtime");
  mkdirSync(join(project, "src"), { recursive: true });
  mkdirSync(join(project, ".sop"), { recursive: true });
  mkdirSync(join(project, "maef"), { recursive: true });
  mkdirSync(installRoot, { recursive: true });
  mkdirSync(runtimeRoot, { recursive: true });
  writeFileSync(join(project, "src", "kept.ts"), "export const kept = 1;\n", "utf8");
  writeFileSync(
    join(project, ".sop", "tasks.json"),
    JSON.stringify({
      tasks: [{ id: "SYNTH-001", title: "the synthetic card", status: "in_progress", ac_ids: ["AC-001"] }],
    }),
    "utf8",
  );
  writeFileSync(join(project, "maef", "standing-grants.json"), JSON.stringify(syntheticProfile()), "utf8");
  const binary = join(root, "synthetic-binary");
  writeFileSync(binary, "not executable", "utf8");
  // The model choice that the owner gave for this project and that the
  // owner allowed to be used again.
  saveProjectRoleModelChoice(
    modelPreferenceRoot(runtimeRoot, false),
    project,
    {
      roles: {
        orchestrator: { provider_id: providerId, model_id: modelId },
        builder: { provider_id: providerId, model_id: modelId },
        guardian: { provider_id: providerId, model_id: modelId },
      },
      source: "synthetic-owner-reply",
      reuse: "project",
    },
  );
  return { root, project, installRoot, runtimeRoot, env: { MAEF_OPENCODE_BINARY: binary } };
}

/** A request that carries a list of what the round has to prove. */
function requestWithChecklist(file: string): string {
  writeFileSync(
    file,
    "# the request of the round\n\n## 要验清单\n\n- A1 the builder ran the fixed command\n- A2 the reviewer checked it apart\n",
    "utf8",
  );
  return file;
}

describe("the start of a round", () => {
  it("derives the name, the two ports, the installation and the model route", async () => {
    const f = fixture();
    const result = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
    });
    // The round stops at the request, and it stops before any material of
    // the round is written.
    expect(result.ok).toBe(false);
    expect(result.problem).toBe("request_missing");
    expect(result.run_id).toMatch(/^[a-z0-9-]+-\d{8}-\d+$/);
    const identity = result.identity;
    expect(identity).not.toBeNull();
    expect(identity!.instancePort).not.toBe(identity!.corePort);
    expect(identity!.providerId).toBe(providerId);
    expect(identity!.modelId).toBe(modelId);
    expect(identity!.modelReused).toBe(true);
    expect(identity!.nativeBinaryPath).toBe(f.env["MAEF_OPENCODE_BINARY"]);
  });

  it("writes the skeleton of the request and refuses a skeleton that was not filled in", async () => {
    const f = fixture();
    const first = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
    });
    expect(first.problem).toBe("request_missing");
    const skeleton = first.request_file!;
    expect(existsSync(skeleton)).toBe(true);
    // A placeholder is not an item of the list: the skeleton alone cannot
    // open a round.
    expect(readVerificationChecklist(readFileSync(skeleton, "utf8"))).toEqual([]);

    const second = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
      requestFile: skeleton,
    });
    expect(second.problem).toBe("verification_checklist_missing");
  });

  it("refuses when the project holds no model choice and none is given", async () => {
    const f = fixture();
    // The choice of the project is taken away: the round then asks the
    // owner, and the refusal says what the owner has to give.
    saveProjectModelChoice(modelPreferenceRoot(f.runtimeRoot, false), f.project, null);
    const result = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toBe("model_selection_required");
    expect(result.reason).toContain("model");
  });

  it("takes the model of the owner when it is given on the command line", async () => {
    const f = fixture();
    saveProjectModelChoice(modelPreferenceRoot(f.runtimeRoot, false), f.project, null);
    const result = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      providerId: providerId,
      modelId: modelId,
      env: f.env,
    });
    expect(result.problem).toBe("request_missing");
    expect(result.identity!.modelReused).toBe(false);
    expect(result.identity!.providerId).toBe(providerId);
  });

  it("refuses a card that the ledger of the project does not hold", async () => {
    const f = fixture();
    const result = await startRound({
      projectDir: f.project,
      card: "SYNTH-404",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toBe("task_card_missing");
  });

  it("writes the skeleton of the execution plan and refuses a plan that carries no content", async () => {
    const f = fixture();
    const request = requestWithChecklist(join(f.root, "request.md"));
    const result = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
      requestFile: request,
    });
    expect(result.ok).toBe(false);
    expect(result.problem).toBe("execution_plan_missing");
    const plan = result.plan_file!;
    expect(existsSync(plan)).toBe(true);
    expect(carriesContent(readFileSync(plan, "utf8"))).toBe(false);
    // The next step names the entry that continues the round.
    expect(result.next_step).toContain("maef work-loop round-start");
  });

  it("prepares the round when the request and the plan carry the words of the owner", async () => {
    const f = fixture();
    const request = requestWithChecklist(join(f.root, "request.md"));
    const plan = join(f.root, "plan.md");
    writeFileSync(plan, "# the plan of the round\n\nthe builder runs the fixed command, the reviewer checks it apart\n", "utf8");
    const result = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
      requestFile: request,
      planFile: plan,
    });
    expect(result.ok).toBe(true);
    expect(result.problem).toBeNull();
    expect(result.package_digest).toMatch(/^[0-9a-f]{64}$/);
    expect(result.spec_file).toBeTruthy();
    expect(result.next_step).toContain("maef work-loop approval");
  });
});

describe("the identity of a round that is prepared in two steps", () => {
  it("keeps the name, the two ports and the plan of one round across the three steps", async () => {
    const f = fixture();
    // Step one: the skeleton of the request. No material of the round is
    // written, and no round of the data root is used up.
    const first = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
    });
    expect(first.problem).toBe("request_missing");
    const request = first.request_file!;
    writeFileSync(
      request,
      "# the request of the round\n\n## 要验清单\n\n- A1 the builder ran the fixed command\n- A2 the reviewer checked it apart\n",
      "utf8",
    );

    // Step two: the round is packaged and the plan is written. The round
    // has a name and two ports from here on.
    const second = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
      requestFile: request,
    });
    expect(second.problem).toBe("execution_plan_missing");
    const runId = second.run_id!;
    const plan = second.plan_file!;

    // Step three: the plan carries the words of the owner, and the round is
    // frozen. It is **the same** round: the same name, the same two ports,
    // the same plan file.
    writeFileSync(plan, "# the plan of the round\n\nthe builder runs the fixed command, the reviewer checks it apart\n", "utf8");
    const third = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
      requestFile: request,
    });
    expect(third.ok).toBe(true);
    expect(third.run_id).toBe(runId);
    expect(third.plan_file).toBe(plan);
    expect(third.identity!.instancePort).toBe(second.identity!.instancePort);
    expect(third.identity!.corePort).toBe(second.identity!.corePort);
    // One round, one directory: the round did not take a second name and
    // left no orphan behind.
    const runs = readdirSync(join(f.runtimeRoot, "projects", "project", "runs"));
    expect(runs).toEqual([runId]);
  });

  it("reads the frozen round back instead of freezing it twice", async () => {
    const f = fixture();
    const request = requestWithChecklist(join(f.root, "request.md"));
    const plan = join(f.root, "plan.md");
    writeFileSync(plan, "# the plan of the round\n\nthe builder runs the fixed command\n", "utf8");
    const first = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
      requestFile: request,
      planFile: plan,
    });
    expect(first.ok).toBe(true);
    const second = await startRound({
      projectDir: f.project,
      card: "SYNTH-001",
      runtimeRoot: f.runtimeRoot,
      installRoot: f.installRoot,
      env: f.env,
      requestFile: request,
    });
    expect(second.ok).toBe(true);
    expect(second.spec_file).toBe(first.spec_file);
    expect(second.package_digest).toBe(first.package_digest);
    const runs = readdirSync(join(f.runtimeRoot, "projects", "project", "runs"));
    expect(runs.length).toBe(1);
  });
});

describe("two sessions of one project that start at the same moment", () => {
  it("gives each of them its own round, its own two ports and its own request", async () => {
    const f = fixture();
    // Two sessions ask for a round of the same project at the same moment.
    const [left, right] = await Promise.all([
      startRound({
        projectDir: f.project,
        card: "SYNTH-001",
        runtimeRoot: f.runtimeRoot,
        installRoot: f.installRoot,
        env: f.env,
      }),
      startRound({
        projectDir: f.project,
        card: "SYNTH-001",
        runtimeRoot: f.runtimeRoot,
        installRoot: f.installRoot,
        env: f.env,
      }),
    ]);
    // Neither one refuses: both of them write the skeleton of a request.
    expect(left.problem).toBe("request_missing");
    expect(right.problem).toBe("request_missing");
    // The two rounds are two rounds: two names, two sets of two ports, two
    // request files. The second session did not write into the round of the
    // first one.
    expect(left.run_id).not.toBe(right.run_id);
    expect(left.request_file).not.toBe(right.request_file);
    expect(left.identity!.instancePort).not.toBe(right.identity!.instancePort);
    expect(left.identity!.corePort).not.toBe(right.identity!.corePort);
    expect(left.identity!.instancePort).not.toBe(left.identity!.corePort);
    expect(right.identity!.instancePort).not.toBe(right.identity!.corePort);
    // Neither one took the ports of the other one.
    const portsOfLeft = [left.identity!.instancePort, left.identity!.corePort];
    const portsOfRight = [right.identity!.instancePort, right.identity!.corePort];
    expect(portsOfLeft).not.toContain(portsOfRight[0]);
    expect(portsOfLeft).not.toContain(portsOfRight[1]);
    expect(portsOfRight).not.toContain(portsOfLeft[0]);
    expect(portsOfRight).not.toContain(portsOfLeft[1]);
    // Both requests are there, and both are readable.
    expect(readFileSync(left.request_file!, "utf8")).toContain("要验清单");
    expect(readFileSync(right.request_file!, "utf8")).toContain("要验清单");
  });
});

describe("the skeletons of the round", () => {
  it("carries placeholders, and a placeholder is not content", () => {
    const skeleton = requestSkeleton({ cardId: "CARD-1", cardTitle: "the card", acceptance: ["AC-1"] });
    expect(readVerificationChecklist(skeleton)).toEqual([]);
    expect(carriesContent(skeleton)).toBe(false);
    expect(carriesContent(planSkeleton({ runId: "run-1" }))).toBe(false);
  });

  it("counts a filled line as content", () => {
    expect(carriesContent("# the title\n\n- the builder runs the fixed command\n")).toBe(true);
    expect(carriesContent("# the title\n\n")).toBe(false);
  });
});

