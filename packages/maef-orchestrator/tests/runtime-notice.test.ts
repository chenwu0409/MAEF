import { describe, expect, it } from "vitest";
import { attributeOutput } from "../src/attribution";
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

/**
 * The notice of the runtime is not an input of somebody else.
 *
 * The native runtime writes a notice into the session of a role when
 * something of the role itself has happened: the completion of a
 * background command that the role started, for example. Such a message
 * used to be read as a foreign input, and the work of the role was
 * stopped because of its own command. The rule of this file is the rule
 * of the fix:
 *
 * - a notice is a record of the runtime: it never answers a dispatch and
 *   it is never an input of somebody else;
 * - an input of a human is still refused, before the fix and after it.
 */

const SESSION = "synthetic-session-builder";
const ROLE: WorkLoopRole = "builder";
const BASE = Date.parse("2026-01-01T00:00:00.000Z");
const KEY = "msg_input";

const BODY = JSON.stringify({
  kind: "assignment",
  run_id: "run_notice",
  task_ref: "task_notice",
  dispatch_id: "dsp_notice",
  target_role: "builder",
  instruction: "Do the work.",
  files: [],
  commands: [],
  network: [],
  prior_reports: [],
});

function message(
  id: string,
  overrides: Partial<PortMessage> = {},
): PortMessage {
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
 * The notice of the runtime: the completion of a background command of
 * the role itself.
 */
function notice(id: string, createdAt: number): PortMessage {
  return message(id, {
    kind: "notice",
    finish: null,
    text: '<shell id="sh_1" state="completed" command="cmd /c verify-all.cmd">',
    createdAt: new Date(createdAt).toISOString(),
  });
}

/** A port that shows exactly the messages the test wrote down. */
class StubPort implements WorkLoopPort {
  constructor(
    private readonly messages: readonly PortMessage[],
    private readonly state: "idle" | "running" | "unknown" = "idle",
  ) {}

  async send(_request: PortSendRequest): Promise<PortSendResult> {
    throw new Error("the stub port does not send");
  }

  async findInput(_sessionId: string, _messageKey: string): Promise<PortMessage | null> {
    return this.messages.find((entry) => entry.id === KEY) ?? null;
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
    return { state: this.state };
  }
}

/** A port whose first page holds the answer and whose later pages the tail. */
class TailPort implements WorkLoopPort {
  private reads = 0;

  constructor(
    private readonly head: PortPage,
    private readonly tail: readonly PortPage[],
  ) {}

  async send(_request: PortSendRequest): Promise<PortSendResult> {
    throw new Error("the stub port does not send");
  }

  async findInput(_sessionId: string, _messageKey: string): Promise<PortMessage | null> {
    return input();
  }

  async readMessages(
    _sessionId: string,
    _options: PortReadOptions,
  ): Promise<PortPage> {
    this.reads += 1;
    if (this.reads === 1) return this.head;
    const index = Math.min(this.reads - 2, this.tail.length - 1);
    return this.tail[index]!;
  }

  async executionState(_sessionId: string): Promise<PortExecutionState> {
    return { state: "idle" };
  }
}

describe("the notice of the runtime", () => {
  it("accepts the output of the dispatch when a notice comes in between", async () => {
    const port = new StubPort([
      input(),
      notice("msg_notice", BASE + 1000),
      message("msg_output", { createdAt: new Date(BASE + 2000).toISOString() }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("completed");
    if (result.kind === "completed") expect(result.message.id).toBe("msg_output");
  });

  it("does not read a notice as the answer of the dispatch", async () => {
    const port = new StubPort([input(), notice("msg_notice", BASE + 1000)]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("no_output");
  });

  it("keeps refusing an input of a human that comes after the input", async () => {
    const port = new StubPort([
      input(),
      message("msg_foreign", {
        kind: "user",
        finish: null,
        createdAt: new Date(BASE + 1000).toISOString(),
      }),
      message("msg_output", { createdAt: new Date(BASE + 2000).toISOString() }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") {
      expect(result.reason).toBe("foreign_input");
      expect(result.evidence).toContain("msg_foreign");
    }
  });

  it("does not read a notice after the answer as a movement of the session", async () => {
    const port = new TailPort(
      {
        messages: [message("msg_output", { createdAt: new Date(BASE + 1000).toISOString() })],
        cursor: null,
        complete: true,
      },
      [
        {
          messages: [notice("msg_notice", BASE + 2000)],
          cursor: null,
          complete: true,
        },
      ],
    );
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("completed");
    if (result.kind === "completed") expect(result.message.id).toBe("msg_output");
  });

  it("keeps refusing an input of a human that hides behind a notice", async () => {
    const port = new TailPort(
      {
        messages: [message("msg_output", { createdAt: new Date(BASE + 1000).toISOString() })],
        cursor: null,
        complete: true,
      },
      [
        {
          messages: [notice("msg_notice", BASE + 2000)],
          cursor: "msg_notice",
          complete: false,
        },
        {
          messages: [
            message("msg_foreign", {
              kind: "user",
              finish: null,
              createdAt: new Date(BASE + 3000).toISOString(),
            }),
          ],
          cursor: null,
          complete: true,
        },
      ],
    );
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") {
      expect(result.reason).toBe("foreign_input");
      expect(result.evidence).toContain("msg_foreign");
    }
  });
});
