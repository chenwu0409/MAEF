import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import type { FakeScript, FakeTurn } from "../src/fakes/scripts";
import { decodeEnvelope } from "../src/protocol";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The command list of the reviewer comes from the grant of the owner.
 *
 * The real round `meetus-004-r7` found the gap: the instruction the
 * Orchestrator wrote to the reviewer said "only these five commands",
 * while the standing grant of the owner allowed seven. The reviewer read
 * the text, ran two of the granted commands anyway, and asked for them
 * through the request channel -- for commands the owner had already
 * granted (R-FIX-264).
 *
 * The tests below hold the fix in place:
 *
 *  - The contract of the assignment carries the list of the grant.
 *  - The instruction of the Orchestrator travels as it was written: the
 *    host does not rewrite the text of a role, and a rewrite would break
 *    the length of the instruction that the owner approved (the invariant
 *    of `tests/thin-host/thin-host.test.ts`).
 *  - The guidance of the index says which list is the one.
 */

const GRANTED = [
  "cmd /c F:/projects/meetusmvp/meet-us/maef-tools/verify-target.cmd",
  "cmd /c F:/projects/meetusmvp/meet-us/maef-tools/verify-all.cmd",
  "cmd /c F:/projects/meetusmvp/meet-us/maef-tools/surefire-summary.cmd",
  "cmd /c F:/projects/meetusmvp/meet-us/maef-tools/file-digest.cmd",
  "cmd /c F:/projects/meetusmvp/meet-us/maef-tools/search.cmd",
  "cmd /c git status --short",
  "cmd /c git diff --stat",
];

/** The five commands the Orchestrator wrote by hand in the real round. */
const HAND_WRITTEN = GRANTED.slice(0, 3).concat(GRANTED.slice(5));

/** The instruction the Orchestrator wrote by hand in the real round. */
const HAND_WRITTEN_INSTRUCTION =
  "【命令白名单（只可用这五条，命令原文不得改写）】" +
  HAND_WRITTEN.join("；") +
  "。若你需要文件指纹或源码检索，不要直接运行：在报告的 command_requests 字段里写一条申请。";

const ROLES: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
  { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
  { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
];

const POLICY = {
  files: ["packages/maef-orchestrator/src"],
  commands: [...GRANTED, "pnpm run test"],
  roleCommands: { builder: ["pnpm run test"], guardian: [...GRANTED] },
  network: [] as string[],
  budget: 12,
  wallClockMs: 900_000,
  requestTimeoutMs: 5_000,
};

/** The decision that dispatches to the reviewer with a hand-written list. */
const guardianDispatchTurn: FakeTurn = {
  respond: (context) => ({
    body: {
      schema_version: "0.1.0",
      run_id: context.runId,
      task_ref: context.taskRef,
      decision: "dispatch",
      target_role: "guardian",
      instruction: HAND_WRITTEN_INSTRUCTION,
      files: ["packages/maef-orchestrator/src"],
      commands: [...HAND_WRITTEN],
      network: [],
      prior_reports: [...context.priorReports],
      reason: "the Builder delivered; the Guardian reviews",
    },
  }),
};

const SCRIPT: FakeScript = {
  name: "direct_pass",
  faultInjection: false,
  description: "the Builder delivers and the reviewer is dispatched with a hand-written list",
  turns: {
    orchestrator: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            task_ref: context.taskRef,
            decision: "dispatch",
            target_role: "builder",
            instruction: "Implement the agreed change inside the allowed paths.",
            files: ["packages/maef-orchestrator/src"],
            commands: ["pnpm run test"],
            network: [],
            prior_reports: [...context.priorReports],
            reason: "the task contract lets the Builder start",
          },
        }),
      },
      guardianDispatchTurn,
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            task_ref: context.taskRef,
            decision: "summarize",
            prior_reports: [...context.priorReports],
            reason: "the Guardian approved the delivery; the run is done",
          },
        }),
      },
    ],
    builder: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "builder",
            outcome: "delivered",
            summary: "The change is implemented inside the allowed paths.",
            artifacts: [],
            findings: [],
          },
        }),
      },
    ],
    guardian: [
      {
        respond: (context) => ({
          body: {
            schema_version: "0.1.0",
            run_id: context.runId,
            dispatch_id: context.dispatchId ?? "",
            role: "guardian",
            outcome: "approved",
            summary: "The delivery matches the task contract; no defect was found.",
            artifacts: [],
            findings: [],
          },
        }),
      },
    ],
  },
};

async function runOnce() {
  const runDir = mkdtempSync(join(tmpdir(), "maef-grant-"));
  const projectDir = mkdtempSync(join(tmpdir(), "maef-grant-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_grant" });
  const port = new FakeWorkLoopPort({ roleBySession: roleMapOf(ROLES), script: SCRIPT });
  const service = WorkLoopService.open({
    runDir,
    port,
    epoch: "epoch_test",
    ownerId: "owner_test",
  });
  const input: WorkLoopStartInput = {
    taskRef: "task_grant",
    projectRef: "project_grant",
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
    return { port, runDir };
  } finally {
    service.close();
    rmSync(projectDir, { recursive: true, force: true });
  }
}

interface Assignment {
  readonly dispatch_id: string;
  readonly instruction: string;
  readonly task_input: string;
}

function assignmentOf(
  port: { readonly sends: readonly { text: string }[] },
  role: "builder" | "guardian",
): Assignment {
  const assignment = port.sends
    .map((send) => decodeEnvelope(send.text))
    .find(
      (envelope) =>
        envelope !== null &&
        (envelope as { kind: string }).kind === "assignment" &&
        (envelope as { target_role: string }).target_role === role,
    );
  expect(assignment).not.toBeNull();
  return assignment as unknown as Assignment;
}

describe("the command list of the reviewer is projected from the grant of the owner", () => {
  it("writes the list of the grant into the contract of the reviewer", async () => {
    const { port, runDir } = await runOnce();
    const assignment = assignmentOf(port, "guardian");
    const contract = JSON.parse(
      readFileSync(join(runDir, "contracts", `${assignment.dispatch_id}.json`), "utf8"),
    ) as { role: string; allowed_commands: string[][]; verification_commands: string[][] };
    expect(contract.role).toBe("guardian");
    // The seven commands of the grant, and not the five the Orchestrator
    // wrote by hand.
    expect(contract.allowed_commands).toHaveLength(GRANTED.length);
    const written = contract.allowed_commands.map((command) => command.join(" "));
    for (const command of GRANTED) {
      expect(written).toContain(command);
    }
    expect(contract.verification_commands).toHaveLength(GRANTED.length);
    rmSync(runDir, { recursive: true, force: true });
  });

  it("carries the instruction of the Orchestrator as it was written", async () => {
    const { port, runDir } = await runOnce();
    const assignment = assignmentOf(port, "guardian");
    // The text of the Orchestrator travels unchanged: the host does not
    // write the task of a role, and a rewritten instruction would break
    // the length that the owner approved.
    expect(assignment.instruction).toBe(HAND_WRITTEN_INSTRUCTION);
    rmSync(runDir, { recursive: true, force: true });
  });

  it("says in the guidance of the index which list of commands is the one", async () => {
    const { port, runDir } = await runOnce();
    const assignment = assignmentOf(port, "guardian");
    expect(assignment.task_input).toContain("allowed_commands");
    expect(assignment.task_input).toContain(`共 ${GRANTED.length} 条`);
    expect(assignment.task_input).toContain("自己写的命令清单不作数");
    rmSync(runDir, { recursive: true, force: true });
  });

  it("leaves the assignment of the Builder without the guidance of the reviewer", async () => {
    const { port, runDir } = await runOnce();
    const assignment = assignmentOf(port, "builder");
    expect(assignment.task_input).not.toContain("自己写的命令清单不作数");
    rmSync(runDir, { recursive: true, force: true });
  });
});
