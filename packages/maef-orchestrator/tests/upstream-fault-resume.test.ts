/**
 * A fault of the world outside the round.
 *
 * The real round `maef-20261205-2` of the 5th of December 2026 stopped
 * with a **network fault** on its very first dispatch: the machine could
 * not reach the model. The work of the round was not wrong — nothing of
 * it had been done yet — and a round that broke on the way out may not
 * be answered with a new round.
 *
 * Two kinds of fault belong to the world outside the round:
 *
 * - a **network fault** of the machine;
 * - an **exhausted quota** of the plan of the provider.
 *
 * Everything else — a rate limit, an instance that cannot serve, a
 * context that does not fit, a broken credential — is the business of the
 * round itself and keeps the behaviour of today.
 *
 * A fault of the world outside the round is **not** a terminal failure:
 * it does not end the round, and the reading that travels with it says
 * that the round may go on where it stopped.
 */

import { describe, expect, it } from "vitest";
import { attributeOutput, isUpstreamFault } from "../src/attribution";
import type {
  PortExecutionState,
  PortMessage,
  PortPage,
  PortReadOptions,
  PortSendRequest,
  PortSendResult,
  WorkLoopPort,
} from "../src/port";
import type { WorkLoopRole } from "../src/types";

const SESSION = "synthetic-session-builder";
const ROLE: WorkLoopRole = "builder";
const BASE = Date.parse("2026-01-01T00:00:00.000Z");
const KEY = "msg_input";

const BODY = JSON.stringify({
  kind: "assignment",
  run_id: "run_upstream_fault",
  task_ref: "task_upstream_fault",
  dispatch_id: "dsp_upstream_fault",
  target_role: "builder",
  instruction: "Do the work.",
  files: [],
  commands: [],
  network: [],
  prior_reports: [],
});

function message(id: string, overrides: Partial<PortMessage> = {}): PortMessage {
  return {
    id,
    role: ROLE,
    sessionId: SESSION,
    kind: "assistant",
    text: "{}",
    finish: "stop",
    complete: true,
    createdAt: new Date(BASE).toISOString(),
    ...overrides,
  };
}

/** The input of a dispatch: its id is the key of the dispatch. */
function input(overrides: Partial<PortMessage> = {}): PortMessage {
  return message(KEY, { kind: "user", finish: null, text: BODY, ...overrides });
}

/**
 * A port that answers with one output that carries a fault of the model.
 *
 * The fault is the class of the fault and never the raw text of it: the
 * host writes down what it knows and keeps the secret of the upstream
 * out of the ledger.
 */
class FaultPort implements WorkLoopPort {
  private readonly messages: readonly PortMessage[];

  constructor(failure: { category: string }) {
    this.messages = [
      input(),
      message("msg_output", {
        finish: "error",
        complete: false,
        failure: {
          category: failure.category,
          description: "the model failed",
          retryAt: null,
          actions: [],
        } as never,
        createdAt: new Date(BASE + 1000).toISOString(),
      }),
    ];
  }

  async send(_request: PortSendRequest): Promise<PortSendResult> {
    throw new Error("the stub port does not send");
  }

  async findInput(_sessionId: string, _messageKey: string): Promise<PortMessage | null> {
    return this.messages[0] ?? null;
  }

  async readMessages(
    _sessionId: string,
    options: PortReadOptions,
  ): Promise<PortPage> {
    const start = options.afterId
      ? this.messages.findIndex((entry) => entry.id === options.afterId) + 1
      : 0;
    const page = this.messages.slice(start, start + options.limit);
    const more = start + options.limit < this.messages.length;
    const last = page[page.length - 1];
    return { messages: page, cursor: more && last ? last.id : null, complete: !more };
  }

  async executionState(_sessionId: string): Promise<PortExecutionState> {
    return { state: "idle" };
  }
}

/** The attribution of one dispatch that the model failed in. */
async function attributionOf(category: string) {
  const result = await attributeOutput(new FaultPort({ category }), {
    sessionId: SESSION,
    messageKey: KEY,
    role: ROLE,
    expectedBody: BODY,
  });
  expect(result.kind).toBe("blocked");
  if (result.kind !== "blocked") throw new Error("the attribution did not block");
  return result;
}

describe("the faults that belong to the world outside the round", () => {
  it("names exactly two kinds", () => {
    expect(isUpstreamFault("network_error")).toBe(true);
    expect(isUpstreamFault("quota_exhausted")).toBe(true);
    expect(isUpstreamFault("rate_limited")).toBe(false);
    expect(isUpstreamFault("authentication")).toBe(false);
    expect(isUpstreamFault("instance_unavailable")).toBe(false);
    expect(isUpstreamFault("context_overflow")).toBe(false);
    expect(isUpstreamFault("output_format")).toBe(false);
    expect(isUpstreamFault("unknown")).toBe(false);
  });
});

describe("the attribution of a fault of the world outside the round", () => {
  it("does not call a network fault a terminal failure", async () => {
    const result = await attributionOf("network_error");
    expect(result.reason).toBe("model_network_error");
    // The round may go on where it stopped.
    expect(result.resumable).toBe(true);
    expect(result.detail).toContain("这一轮可以续跑");
    expect(result.detail).toContain("下一轮默认续同一轮次");
    // And the fault is not the end of the round.
    expect(result.terminalFailure).toBe(false);
  });

  it("does not call an exhausted quota a terminal failure", async () => {
    const result = await attributionOf("quota_exhausted");
    expect(result.reason).toBe("model_quota_exhausted");
    expect(result.resumable).toBe(true);
    expect(result.detail).toContain("这一轮可以续跑");
    expect(result.terminalFailure).toBe(false);
  });

  it("keeps every other fault the business of the round itself", async () => {
    const result = await attributionOf("rate_limited");
    expect(result.reason).toBe("model_rate_limited");
    // The round is the business of this fault: it is not resumable, it
    // ends the round, and the detail says nothing about the round that
    // comes next.
    expect(result.resumable).toBe(false);
    expect(result.terminalFailure).toBe(true);
    expect(result.detail).not.toContain("这一轮可以续跑");
  });
});
