import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeWorkLoopPort, roleMapOf, type FakePortOptions } from "../src/fakes/fake-port";
import { writeFixtureProject } from "../src/fakes/project-fixture";
import { directPassScript } from "../src/fakes/scripts";
import { classifyModelFailure, type ModelFailure } from "../src/model-failure";
import type { PortPage, PortReadOptions } from "../src/port";
import { WorkLoopService } from "../src/service";
import type { RoleBinding, WorkLoopStartInput } from "../src/types";

/**
 * The model faults of F-04 and the pause that they cause.
 *
 * The faults of a model are observations and not permissions: the host
 * writes down the class of the fault, a safe description, the keys of the
 * session and of the message and the steps of a human. The raw text of an
 * error never reaches the ledger, and a fault is never a reason to send a
 * message again or to change the model.
 *
 * A known terminal fault is settled as "failed" only when the host has seen
 * the whole output of the dispatch, the session was idle on both sides of
 * the tail and the tail itself was stable. Every other observation leaves
 * the dispatch unknown: the host may not guess what the role did.
 */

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

/**
 * The text of the upstream that the reviews of this repository recorded.
 *
 * The account of the runs of the 21st and of the 24th of November 2026 ran
 * into the limit of the plan of the provider, and the upstream answered
 * with this text (docs/reviews/2026-11-21-run-43-result.md and
 * docs/reviews/2026-11-24-run-59-quota-stop-handoff.md). The reviews of
 * those runs read it as the exhaustion of the quota of the plan and not as
 * a rate limit of the provider.
 */
const UPSTREAM_QUOTA_TEXT =
  "已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056)";

/** A secret that may never reach the ledger. */
const SECRET = "synthetic-secret-4711";

let workspace: string;
let projectDir: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-work-loop-model-failure-"));
  projectDir = mkdtempSync(join(tmpdir(), "maef-work-loop-model-failure-project-"));
  writeFixtureProject(projectDir, { taskRef: "task_model_failure" });
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function makeInput(): WorkLoopStartInput {
  return {
    taskRef: "task_model_failure",
    projectRef: "project_model_failure",
    projectDir,
    coreStoreId: "store_test",
    coreEpoch: "epoch_core",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: ROLES,
    policy: POLICY,
  };
}

function openService(port: FakeWorkLoopPort, epoch: string, ownerId: string): WorkLoopService {
  return WorkLoopService.open({ runDir: workspace, port, epoch, ownerId });
}

/**
 * A port whose answers of the roles carry a model fault.
 *
 * The fault is the one that the native runtime reports on a message of a
 * session: the answer ends with an error and the error is a class of a
 * fault and never the raw text of the error.
 */
class FaultPort extends FakeWorkLoopPort {
  private readonly failure: ModelFailure;

  constructor(options: FakePortOptions, failure: ModelFailure) {
    super(options);
    this.failure = failure;
  }

  override async readMessages(sessionId: string, options: PortReadOptions): Promise<PortPage> {
    const page = await super.readMessages(sessionId, options);
    return {
      ...page,
      messages: page.messages.map((message) =>
        message.kind === "assistant"
          ? { ...message, finish: "error", complete: false, failure: this.failure }
          : message,
      ),
    };
  }
}

function faultPort(options: Partial<FakePortOptions>, failure: ModelFailure): FaultPort {
  return new FaultPort(
    { roleBySession: roleMapOf(ROLES), script: directPassScript, ...options },
    failure,
  );
}

/**
 * A port whose read of the session fails.
 *
 * The message of the error of a port is not under the control of the
 * host: it may carry the raw text of the upstream and even a secret.
 */
class FailingReadPort extends FakeWorkLoopPort {
  override async readMessages(): Promise<PortPage> {
    throw new Error(`the native request failed: api_key=${SECRET}`);
  }
}

describe("the classes of a model fault", () => {

  it.each([
    ["insufficient_quota: the plan of the account is exhausted", "quota_exhausted"],
    ["rate_limit_reached: too many requests", "rate_limited"],
    ["context length exceeded", "context_overflow"],
    ["ECONNRESET while the answer was read", "network_error"],
    ["invalid API key", "authentication"],
    ["invalid json in the answer", "output_format"],
    ["the runtime said something the host does not know", "unknown"],
  ])("tells %s apart as %s and keeps no raw text", (message, category) => {
    const failure = classifyModelFailure({ message: `${message} api_key=${SECRET}` });
    expect(failure.category).toBe(category);
    expect(failure.retryAt).toBeNull();
    expect(JSON.stringify(failure)).not.toContain(SECRET);
  });

  it("reads the exhaustion of a quota in the wording of the provider", () => {
    // The same fault in two languages may not become two classes: the
    // upstream text of the plan that ran out of its quota is the quota
    // class, not the rate limit class and not the unknown class.
    expect(classifyModelFailure({ message: UPSTREAM_QUOTA_TEXT }).category).toBe("quota_exhausted");
    expect(
      classifyModelFailure({ status: 429, message: UPSTREAM_QUOTA_TEXT }).category,
    ).toBe("quota_exhausted");
  });

  it("tells a rate limit that names the plan apart from an exhausted quota", () => {
    // The upstream that has a plan says "Your plan rate limit exceeded".
    // That is a rate limit of the provider and not the exhaustion of the
    // quota: the two need a different recovery, and only the rate limit
    // has a moment of recovery.
    const failure = classifyModelFailure({ message: "Your plan rate limit exceeded" }, { now: 0, retryAfterSeconds: 30 });
    expect(failure.category).toBe("rate_limited");
    expect(failure.retryAt).toBe("1970-01-01T00:00:30.000Z");
  });

  it.each([
    ["超过速率限制"],
    ["每分钟最多 100 次请求"],
    ["RPM exceeded"],
    ["the request limit was reached"],
  ])("reads the rate limit %s as a rate limit and not as an unknown fault", (message) => {
    const failure = classifyModelFailure({ message }, { now: 0, retryAfterSeconds: 30 });
    expect(failure.category).toBe("rate_limited");
    expect(failure.retryAt).toBe("1970-01-01T00:00:30.000Z");
  });

  it("keeps the exhaustion of the quota a quota and not a rate limit", () => {
    // The name of the quota itself is the wording that decides: the
    // recovery of an exhausted quota is not a moment of time but the
    // decision of the owner of the account.
    const failure = classifyModelFailure({ message: "API request quota exceeded" }, { now: 0, retryAfterSeconds: 30 });
    expect(failure.category).toBe("quota_exhausted");
    expect(failure.retryAt).toBeNull();
  });

  it("uses only an explicit retry-after signal and never invents a reset time", () => {
    expect(classifyModelFailure({ status: 429 }, { now: 0, retryAfterSeconds: 5 }).retryAt).toBe(
      "1970-01-01T00:00:05.000Z",
    );
    // A quota that ran out has no trusted moment of recovery: the class
    // keeps no time at all, not even one that was handed in.
    expect(classifyModelFailure("insufficient quota", { now: 0, retryAfterSeconds: 5 }).retryAt).toBeNull();
    expect(
      classifyModelFailure({ status: 429 }, { now: 0, retryAfterSeconds: 5 * 3600 }).retryAt,
    ).toBe("1970-01-01T05:00:00.000Z");
    // A signal that names a moment far away is not a signal the host may
    // write into the ledger.
    expect(
      classifyModelFailure({ status: 429 }, { now: 0, retryAfterSeconds: 8 * 86400 }).retryAt,
    ).toBeNull();
    expect(classifyModelFailure({ status: 429 }).retryAt).toBeNull();
  });

  it("keeps a safe description and the steps of a human", () => {
    const failure = classifyModelFailure(new Error(`insufficient quota: api_key=${SECRET}`));
    expect(failure.category).toBe("quota_exhausted");
    expect(failure.description).not.toContain(SECRET);
    expect(failure.description.length).toBeGreaterThan(0);
    expect(failure.actions.join(" ")).toContain("不自动重发或换模型");
  });

  it("tells the fault of the instance itself apart from a network fault", () => {
    // The instance of the round answered with "the service is not
    // available". That is not a network fault of the machine: the root
    // cause of it is only in the log of the instance, and reading it as a
    // network fault sends the person to the wrong place.
    const failure = classifyModelFailure(
      { status: 503, message: "service unavailable" },
      { origin: "instance" },
    );
    expect(failure.category).toBe("instance_unavailable");
    expect(failure.description).toContain("运行实例自身接口不可用");
    // The status code travels with the reading: the evidence says which
    // answer it was.
    expect(failure.status_code).toBe(503);
    expect(failure.actions.join(" ")).toContain("不自动重发或换模型");
  });

  it("keeps a fault of the upstream a network fault", () => {
    // The same answer from the provider is still a network fault: the
    // class depends on **who** reported it.
    expect(classifyModelFailure({ status: 503, message: "service unavailable" }).category).toBe(
      "network_error",
    );
  });

  it("keeps the quota of the upstream a quota even when the instance reports it", () => {
    const failure = classifyModelFailure(
      { status: 429, message: UPSTREAM_QUOTA_TEXT },
      { origin: "instance" },
    );
    expect(failure.category).toBe("quota_exhausted");
  });
});

describe("a known terminal model fault", () => {
  it("settles the dispatch as failed and pauses the run", async () => {
    const failure = classifyModelFailure(`insufficient quota: api_key=${SECRET}`);
    const port = faultPort({}, failure);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.run.state).toBe("paused");
      expect(status.blockedReason).toBe("model_quota_exhausted");
      const dispatch = status.dispatches[0]!;
      // The dispatch is settled as failed and the run is paused: the two
      // belong to the same step.
      expect(dispatch.status).toBe("failed");
      // The key of the message is the one that was sent: the host does not
      // write a new key for a fault it has seen.
      expect(dispatch.messageKey).toBe(port.sends[0]!.messageKey);
      expect(port.sendCount).toBe(1);

      const event = status.events.find((entry) => entry.kind === "model.failure");
      expect(event).toBeDefined();
      expect(event?.detail["reason"]).toBe("model_quota_exhausted");
      expect(event?.detail["message_key"]).toBe(dispatch.messageKey);
      expect(event?.detail["retry_at"]).toBeNull();
      // The raw text of the error is nowhere in the record of the run.
      expect(JSON.stringify(status.events)).not.toContain(SECRET);
      expect(JSON.stringify(status.pauses)).not.toContain(SECRET);
    } finally {
      service.close();
    }
  });

  it("does not settle a fault while the role is still working", async () => {
    const failure = classifyModelFailure("insufficient quota");
    const port = faultPort({ executionStateSequence: ["running"] }, failure);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The session is not idle on the first side of the boundary: the
      // host may not settle the dispatch as failed.
      expect(status.dispatches[0]?.status).not.toBe("failed");
      expect(status.run.state).not.toBe("paused");
      expect(status.pauses).toHaveLength(0);
      expect(status.events.some((entry) => entry.kind === "model.failure")).toBe(false);
    } finally {
      service.close();
    }
  });

  it("does not settle a fault when the boundary of the session moved", async () => {
    const failure = classifyModelFailure("insufficient quota");
    const port = faultPort({ stateVersionSequence: ["v1", "v2"] }, failure);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The version of the boundary changed between the two reads of the
      // state: the host does not know that the session was at a boundary
      // and the dispatch stays unknown.
      expect(status.dispatches[0]?.status).toBe("unknown");
      expect(status.dispatches[0]?.status).not.toBe("failed");
      expect(status.blockedReason).toBe("unknown_outcome");
    } finally {
      service.close();
    }
  });

  it("does not settle a fault when the tail of the session is not stable", async () => {
    const failure = classifyModelFailure("insufficient quota");
    const port = faultPort(
      {
        injectOnStateRead: ({ sessionId, role }) => ({
          id: "syn-msg-after-the-answer",
          role,
          sessionId,
          kind: "assistant",
          text: "{}",
          finish: "stop",
          complete: true,
          createdAt: "2026-01-01T00:05:00.000Z",
        }),
      },
      failure,
    );
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      // The session produced something after the answer: the tail is not
      // the boundary the host may rely on.
      expect(status.dispatches[0]?.status).not.toBe("failed");
      expect(status.pauses.map((pause) => pause.reason)).not.toContain("model_quota_exhausted");
    } finally {
      service.close();
    }
  });
});

describe("an unknown outcome", () => {
  it("keeps the raw text of a port error out of the record of the run", async () => {
    // The port failed to read the session and its error carried the
    // secret of a credential. The host writes down what it knows — that
    // the read failed and why — and the text of the error stays with the
    // port: the ledger may not become a place where a secret is kept.
    const port = new FailingReadPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
    });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      expect(status.dispatches[0]?.status).toBe("unknown");
      // The raw text of the error is nowhere in the records of the run.
      expect(JSON.stringify(status.events)).not.toContain(SECRET);
      expect(JSON.stringify(status.pauses)).not.toContain(SECRET);
      // The host still says what happened, in its own words.
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("read_failed");
      expect(String(event?.detail["detail"])).toBe("the messages of the session could not be read");
    } finally {
      service.close();
    }
  });

  it("keeps the key of the dispatch and is never sent again", async () => {
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      sendMode: "hang",
    });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start({ ...makeInput(), policy: { ...POLICY, requestTimeoutMs: 50 } });
      const status = await service.advance(started.run.runId);

      const dispatch = status.dispatches[0]!;
      expect(dispatch.status).toBe("unknown");
      expect(dispatch.messageKey).toBe(port.sends[0]!.messageKey);
      expect(port.sendCount).toBe(1);
      const event = status.events.find((entry) => entry.kind === "dispatch.unknown");
      expect(event?.detail["reason"]).toBe("send_timeout");

      // A new key with the same body is not a retry the host may do: the
      // decision belongs to a human.
      expect(() =>
        service.resume(started.run.runId, {
          action: "retry",
          dispatchId: dispatch.dispatchId,
          note: "the host may try again",
        }),
      ).toThrow(/never sent again/);
      expect(port.sendCount).toBe(1);
    } finally {
      service.close();
    }
  });

  it("keeps the key of a dispatch whose acknowledgement names another key", async () => {
    const port = new FakeWorkLoopPort({
      roleBySession: roleMapOf(ROLES),
      script: directPassScript,
      sendMode: "wrong_ack",
    });
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const status = await service.advance(started.run.runId);

      const dispatch = status.dispatches[0]!;
      expect(dispatch.status).toBe("unknown");
      expect(dispatch.messageKey).toBe(port.sends[0]!.messageKey);
      expect(port.sendCount).toBe(1);
    } finally {
      service.close();
    }
  });

  it("continues only after an explicit decision of a human, with a new key", async () => {
    const failure = classifyModelFailure("insufficient quota");
    const port = faultPort({}, failure);
    const service = openService(port, "epoch_one", "owner_one");
    try {
      const started = service.start(makeInput());
      const paused = await service.advance(started.run.runId);
      const oldKey = paused.dispatches[0]!.messageKey;

      const continued = service.resume(started.run.runId, {
        action: "continue",
        note: "The owner confirmed that the quota of the account is back; the old work stays.",
      });
      expect(continued.run.state).toBe("active");
      const newKey = continued.dispatches.at(-1)!.messageKey;
      expect(newKey).not.toBe(oldKey);
      // The old key is never sent again: it was sent once, with the
      // dispatch that failed, and the resume does not send it a second
      // time. The message of the resume goes to the Orchestrator, not to
      // the session that failed.
      expect(port.sends.filter((send) => send.messageKey === oldKey)).toHaveLength(1);
      expect(port.sendCount).toBe(1);
      expect(continued.dispatches.at(-1)!.targetRole).toBe("orchestrator");
      expect(continued.dispatches.at(-1)!.targetSessionId).toBe("synthetic-session-orchestrator");
    } finally {
      service.close();
    }
  });
});
