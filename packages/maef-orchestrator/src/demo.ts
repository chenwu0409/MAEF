/**
 * The local demonstration of the work loop.
 *
 * The demonstration runs one task with the synthetic stand-in and prints
 * what happened: the task, the run, every dispatch with its role, the
 * intent or the report it produced, the state of the run and the budget it
 * spent.
 *
 * It is a demonstration of the host, not a dashboard and not a proof that
 * any agent can do the work.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { WorkLoopService } from "./service.js";
import { FakeWorkLoopPort, roleMapOf } from "./fakes/fake-port.js";
import { writeFixtureProject } from "./fakes/project-fixture.js";
import { directPassScript, oneReworkScript, type FakeScript, type FakeScriptName } from "./fakes/scripts.js";
import type { RoleBinding, RunStatus, WorkLoopStartInput } from "./types.js";

export interface FakeDemoOptions {
  readonly script?: FakeScript;
  /** The directory of the work-loop file; a temporary one by default. */
  readonly runDir?: string;
  readonly taskRef?: string;
  readonly projectRef?: string;
  readonly budget?: number;
  /**
   * The directory of the project that the roles receive the rules of.
   *
   * A temporary one by default, with a constitution and a ledger that
   * holds the card of the task of the run.
   */
  readonly projectDir?: string;
}

export interface FakeDemoResult {
  readonly script: string;
  readonly faultInjection: boolean;
  readonly runId: string;
  readonly status: RunStatus;
  readonly lines: readonly string[];
}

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
  /** Fifteen minutes of wall clock for the whole run. */
  wallClockMs: 900_000,
  /** Five seconds for one call to the port. */
  requestTimeoutMs: 5_000,
};

export async function runFakeDemo(options: FakeDemoOptions = {}): Promise<FakeDemoResult> {
  const script = options.script ?? directPassScript;
  const budget = options.budget ?? POLICY.budget;
  const temporary = options.runDir === undefined;
  const runDir = options.runDir ?? mkdtempSync(join(tmpdir(), "maef-work-loop-demo-"));
  const taskRef = options.taskRef ?? "task_demo";
  const temporaryProject = options.projectDir === undefined;
  const projectDir =
    options.projectDir ?? mkdtempSync(join(tmpdir(), "maef-work-loop-project-"));
  writeFixtureProject(projectDir, { taskRef });
  const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_demo",
    ownerId: "owner_demo",
  });
  try {
    const input: WorkLoopStartInput = {
      taskRef,
      projectRef: options.projectRef ?? "project_demo",
      projectDir,
      coreStoreId: "store_demo",
      coreEpoch: "epoch_core_demo",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: ROLES,
      policy: { ...POLICY, budget },
    };
    const started = service.start(input);
    const status = await service.advance(started.run.runId);
    const lines = describe(status);
    return {
      script: script.name,
      faultInjection: script.faultInjection,
      runId: status.run.runId,
      status,
      lines,
    };
  } finally {
    service.close();
    if (temporary) rmSync(runDir, { recursive: true, force: true });
    if (temporaryProject) rmSync(projectDir, { recursive: true, force: true });
  }
}

/** The lines of one demonstration. */
export function describe(status: RunStatus): string[] {
  const lines: string[] = [];
  const run = status.run;
  lines.push(`task: ${run.taskRef} (project ${run.projectRef})`);
  lines.push(`run: ${run.runId} (state ${run.state})`);
  lines.push(
    `budget: ${run.budgetTotal} dispatches total, ${run.budgetReserved} reserved, ${run.budgetConsumed} consumed`,
  );
  for (const dispatch of status.dispatches) {
    lines.push(
      `dispatch ${dispatch.seq}: ${dispatch.source} -> ${dispatch.targetRole} (${dispatch.status}) key ${dispatch.messageKey}`,
    );
    if (dispatch.intentRef) {
      const intent = status.events.find((event) => event.detail["intent_id"] === dispatch.intentRef);
      const decision = intent?.detail["decision"];
      const target = intent?.detail["target_role"];
      lines.push(`  intent ${dispatch.intentRef}: ${decision ?? "unknown"}${target ? ` -> ${target}` : ""}`);
    }
    if (dispatch.reportRef) {
      const report = status.reports.find((entry) => entry.reportId === dispatch.reportRef);
      lines.push(
        `  report ${dispatch.reportRef}: ${report?.body["role"] ?? "?"} ${report?.body["outcome"] ?? "?"}`,
      );
    }
  }
  for (const pause of status.pauses) {
    lines.push(`pause ${pause.pauseId}: ${pause.reason} (${pause.knownState})`);
  }
  lines.push(`run state: ${run.state}`);
  lines.push(`budget used: ${run.budgetConsumed + run.budgetReserved} of ${run.budgetTotal}`);
  return lines;
}

async function main(): Promise<void> {
  const names: readonly FakeScriptName[] = ["direct_pass", "one_rework"];
  for (const name of names) {
    const script = name === "direct_pass" ? directPassScript : oneReworkScript;
    const result = await runFakeDemo({ script });
    process.stdout.write(`\n=== synthetic work-loop demonstration: ${result.script} ===\n`);
    if (result.faultInjection) {
      process.stdout.write("this script injects a defect on purpose; it is a fault of the script\n");
    }
    for (const line of result.lines) process.stdout.write(`${line}\n`);
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) {
  await main();
}
