import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attributeOutput } from "../src/attribution";
import { FakeWorkLoopPort, roleMapOf } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript, toolThenFinalScript } from "../src/fakes/scripts";
import type {
  PortExecutionState,
  PortMessage,
  PortPage,
  PortReadOptions,
  PortSendRequest,
  PortSendResult,
  WorkLoopPort,
} from "../src/port";
import { WorkLoopService } from "../src/service";
import type {
  RoleBinding,
  WorkLoopStartInput,
} from "../src/types";

/**
 * The two output boundaries of the review of the repair package 2.
 *
 * P2-A: the tail of the messages is a page of the same pagination as the
 * rest of the messages. A tail that says that it reached the end and
 * names a cursor anyway is not a stable boundary.
 *
 * P2-B: the state of the session is observed before and after the tail. A
 * session that starts working again, whose state cannot be read, or whose
 * boundary version moved, is not at a boundary the host may rely on.
 *
 * The guarantee that is proved here is finite: it is a statement about the
 * two moments that were observed. It is not a promise that the session
 * will stay quiet for ever.
 */

const BASE_TIME = Date.parse("2026-11-01T00:00:00.000Z");
const BODY = JSON.stringify({
  kind: "assignment",
  run_id: "run_boundary",
  task_ref: "task_boundary",
  dispatch_id: "dsp_boundary",
  target_role: "builder",
  instruction: "Do the work.",
  files: [],
  commands: [],
  network: [],
  prior_reports: [],
});

const SESSION = "synthetic-session-builder";

type StateMode = "idle" | "running" | "unknown" | "fail" | "hang";

interface BoundaryPortOptions {
  readonly stateSequence?: readonly StateMode[];
  readonly versionSequence?: readonly (string | undefined)[];
  readonly tailPage?: PortPage;
}

/** A port that shows one input and one answer, and nothing else. */
class BoundaryPort implements WorkLoopPort {
  private reads = 0;

  constructor(private readonly options: BoundaryPortOptions = {}) {}

  async send(_request: PortSendRequest): Promise<PortSendResult> {
    throw new Error("the stub port does not send");
  }

  async findInput(_sessionId: string, _messageKey: string): Promise<PortMessage | null> {
    return {
      id: "msg_one",
      role: "builder",
      sessionId: SESSION,
      kind: "user",
      text: BODY,
      finish: null,
      complete: true,
      createdAt: new Date(BASE_TIME).toISOString(),
    };
  }

  async readMessages(_sessionId: string, options: PortReadOptions): Promise<PortPage> {
    if (options.afterId === "msg_answer") {
      return this.options.tailPage ?? { messages: [], cursor: null, complete: true };
    }
    return {
      messages: [
        {
          id: "msg_answer",
          role: "builder",
          sessionId: SESSION,
          kind: "assistant",
          text: JSON.stringify({ ok: true }),
          finish: "stop",
          complete: true,
          createdAt: new Date(BASE_TIME + 1000).toISOString(),
        },
      ],
      cursor: null,
      complete: true,
    };
  }

  async executionState(_sessionId: string): Promise<PortExecutionState> {
    const index = this.reads;
    this.reads += 1;
    const sequence = this.options.stateSequence;
    const mode = sequence === undefined ? "idle" : (sequence[Math.min(index, sequence.length - 1)] ?? "idle");
    if (mode === "fail") throw new Error("the port cannot read the state of the session");
    if (mode === "hang") return new Promise<PortExecutionState>(() => {});
    const versions = this.options.versionSequence;
    const version =
      versions === undefined ? undefined : versions[Math.min(index, versions.length - 1)];
    return { state: mode, ...(version === undefined ? {} : { version }) };
  }
}

function attribute(port: WorkLoopPort) {
  return attributeOutput(port, {
    sessionId: SESSION,
    messageKey: "msg_one",
    role: "builder",
    dispatchId: "dsp_boundary",
    expectedBody: BODY,
    runId: "run_boundary",
    taskRef: "task_boundary",
  });
}

describe("the tail of the messages (P2-A)", () => {
  it("refuses a tail that says it is complete and names a cursor", async () => {
    // The old implementation ignored the cursor of the tail: a page that
    // contradicts itself was accepted as a stable boundary.
    const result = await attribute(
      new BoundaryPort({ tailPage: { messages: [], cursor: "next", complete: true } }),
    );
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("pagination_contradiction");
  });

  it("refuses a tail that says it is incomplete and names no cursor", async () => {
    const result = await attribute(
      new BoundaryPort({ tailPage: { messages: [], cursor: null, complete: false } }),
    );
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("pagination_contradiction");
  });

  it("refuses a tail that names a cursor but carries no message", async () => {
    const result = await attribute(
      new BoundaryPort({ tailPage: { messages: [], cursor: "next", complete: false } }),
    );
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("pagination_incomplete");
  });

  it("refuses a tail that carries a new message", async () => {
    const result = await attribute(
      new BoundaryPort({
        tailPage: {
          messages: [
            {
              id: "msg_later",
              role: "builder",
              sessionId: SESSION,
              kind: "assistant",
              text: "{}",
              finish: "stop",
              complete: true,
              createdAt: new Date(BASE_TIME + 2000).toISOString(),
            },
          ],
          cursor: null,
          complete: true,
        },
      }),
    );
    expect(result.kind).toBe("unknown");
    if (result.kind === "unknown") expect(result.reason).toBe("boundary_not_stable");
  });

  it("accepts a legal empty tail", async () => {
    const result = await attribute(new BoundaryPort());
    expect(result.kind).toBe("completed");
  });
});

describe("the state around the observation (P2-B)", () => {
  it("waits when the role starts working again while the answer is observed", async () => {
    // The old implementation read the state once, before the tail: a
    // session that was busy again was accepted as finished.
    const result = await attribute(new BoundaryPort({ stateSequence: ["idle", "running"] }));
    expect(result.kind).toBe("waiting");
    if (result.kind === "waiting") expect(result.reason).toBe("role_still_running");
  });

  it("refuses the answer when the last read of the state fails", async () => {
    const result = await attribute(new BoundaryPort({ stateSequence: ["idle", "fail"] }));
    expect(result.kind).toBe("unknown");
    if (result.kind === "unknown") expect(result.reason).toBe("execution_state_unknown");
  });

  it("refuses the answer when the last read of the state never answers", async () => {
    const result = await attribute(new BoundaryPort({ stateSequence: ["idle", "hang"] }));
    expect(result.kind).toBe("unknown");
    if (result.kind === "unknown") expect(result.reason).toBe("execution_state_unknown");
  });

  it("refuses the answer when the version of the boundary moved", async () => {
    const result = await attribute(
      new BoundaryPort({ versionSequence: ["boundary-1", "boundary-2"] }),
    );
    expect(result.kind).toBe("unknown");
    if (result.kind === "unknown") expect(result.reason).toBe("boundary_version_changed");
  });

  it("accepts the answer when the version of the boundary stayed", async () => {
    const result = await attribute(
      new BoundaryPort({ versionSequence: ["boundary-1", "boundary-1"] }),
    );
    expect(result.kind).toBe("completed");
  });

  it("keeps the answer of a role that used a tool", async () => {
    // The multi tool turn of the stand-in still ends in a real answer.
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf([
        { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
        { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
        { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
      ]),
      script: toolThenFinalScript,
    });
    const service = WorkLoopService.open({
      runDir: mkdtempSync(join(tmpdir(), "maef-work-loop-boundary-")),
      port,
      epoch: "epoch_boundary",
      ownerId: "owner_boundary",
    });
    try {
      const started = service.start({
        taskRef: "task_boundary",
        projectRef: "project_boundary",
        projectDir: writeFixtureProject(mkdtempSync(join(tmpdir(), "maef-work-loop-boundary-project-")), {
          taskRef: "task_boundary",
        }),
        coreStoreId: "store_test",
        coreEpoch: "epoch_core",
        taskInput: "Deliver the agreed change inside the granted scope and review it.",
        roles: [
          { role: "orchestrator", sessionId: "synthetic-session-orchestrator", synthetic: true },
          { role: "builder", sessionId: "synthetic-session-builder", synthetic: true },
          { role: "guardian", sessionId: "synthetic-session-guardian", synthetic: true },
        ],
        policy: {
          files: ["packages/maef-orchestrator/src"],
          commands: ["pnpm run test"],
          network: [],
          budget: 12,
          wallClockMs: 900_000,
          requestTimeoutMs: 5_000,
        },
      });
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("completed");
      expect(status.reports.map((report) => report.body["outcome"])).toEqual([
        "delivered",
        "approved",
      ]);
    } finally {
      service.close();
    }
  });
});

describe("the boundaries in the host", () => {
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
    workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-boundary-host-"));
    projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-boundary-host-project-"));
    writeFixtureProject(projectDir, { taskRef: "task_boundary" });
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
    rmSync(projectDir, { recursive: true, force: true });
  });

  function makeInput(): WorkLoopStartInput {
    return {
      taskRef: "task_boundary",
      projectRef: "project_boundary",
      projectDir,
      coreStoreId: "store_test",
      coreEpoch: "epoch_core",
      taskInput: "Deliver the agreed change inside the granted scope and review it.",
      roles: ROLES,
      policy: POLICY,
    };
  }

  it("pauses the run when the tail of the session contradicts itself", async () => {
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      tailPage: { messages: [], cursor: "next", complete: true },
    });
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_boundary",
      ownerId: "owner_boundary",
    });
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      expect(status.run.state).toBe("paused");
      expect(status.pauses[0]?.reason).toBe("pagination_contradiction");
      expect(status.reports).toHaveLength(0);
      // The team is not released: the session may still be working.
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
    } finally {
      service.close();
    }
  });

  it("waits for the role when it starts working again while the answer is observed", async () => {
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      executionStateSequence: ["idle", "running"],
    });
    const service = WorkLoopService.open({
      runDir: workspace,
      port,
      epoch: "epoch_boundary",
      ownerId: "owner_boundary",
    });
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);
      // The run waits: the answer is not the last one.
      expect(status.run.state).toBe("active");
      expect(status.dispatches[0]?.status).toBe("sent");
      expect(status.reports).toHaveLength(0);
      expect(service.database.listSessionOwners(started.run.runId)).toHaveLength(3);
    } finally {
      service.close();
    }
  });
});
