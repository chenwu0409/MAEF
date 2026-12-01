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
 * The attribution of one output to one dispatch.
 *
 * The work loop sends one message with one key and later asks the session
 * what happened. Only an answer that can be tied to that one message may
 * become a report. Everything else waits, stays unknown or blocks.
 *
 * The input of a key is the message with that key as its id: the port
 * writes the input under the key of the dispatch, and the host finds
 * exactly that message again. The stand-in of the package keeps this
 * relation; the stub below does the same.
 */

const SESSION = "synthetic-session-builder";
const ROLE: WorkLoopRole = "builder";
const BASE = Date.parse("2026-01-01T00:00:00.000Z");
const KEY = "msg_input";

/**
 * The body the host sent under the key.
 *
 * The input of the session has to be exactly this body: a host that does
 * not know what it sent may not accept an answer.
 */
const BODY = JSON.stringify({
  kind: "assignment",
  run_id: "run_attribution",
  task_ref: "task_attribution",
  dispatch_id: "dsp_attribution",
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

/** A port that shows exactly the messages the test wrote down. */
class StubPort implements WorkLoopPort {
  constructor(
    private readonly messages: readonly PortMessage[],
    private readonly state: "idle" | "running" | "unknown" = "idle",
    private readonly inputId: string | null = KEY,
  ) {}

  async send(_request: PortSendRequest): Promise<PortSendResult> {
    throw new Error("the stub port does not send");
  }

  async findInput(_sessionId: string, _messageKey: string): Promise<PortMessage | null> {
    if (this.inputId === null) return null;
    return this.messages.find((entry) => entry.id === this.inputId) ?? null;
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

/** A port whose pages contradict themselves. */
class BrokenPagePort implements WorkLoopPort {
  constructor(private readonly page: PortPage) {}

  async send(_request: PortSendRequest): Promise<PortSendResult> {
    throw new Error("the stub port does not send");
  }

  async findInput(_sessionId: string, _messageKey: string): Promise<PortMessage | null> {
    return input();
  }

  async readMessages(_sessionId: string, _options: PortReadOptions): Promise<PortPage> {
    return this.page;
  }

  async executionState(_sessionId: string): Promise<PortExecutionState> {
    return { state: "idle" };
  }
}

describe("the attribution of an output", () => {
  it("accepts an output that belongs to the input of the dispatch", async () => {
    const port = new StubPort([
      input(),
      message("msg_output", { createdAt: new Date(BASE + 1000).toISOString() }),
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

  it("refuses an output when the input of the dispatch is not visible", async () => {
    const port = new StubPort([message("msg_output")], "idle", null);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("unknown");
    if (result.kind === "unknown") expect(result.reason).toBe("input_not_found");
  });

  it("refuses an input whose id is not the key of the dispatch", async () => {
    // The key of a dispatch is the id of its input. A port that answers
    // with another message does not answer the question of the host.
    const port = new StubPort(
      [
        input({ id: "msg_other" }),
        message("msg_output", { createdAt: new Date(BASE + 1000).toISOString() }),
      ],
      "idle",
      "msg_other",
    );
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("input_id_mismatch");
  });

  it("refuses an input that belongs to another session", async () => {
    const port = new StubPort([
      input({ sessionId: "synthetic-session-other" }),
      message("msg_output", { createdAt: new Date(BASE + 1000).toISOString() }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("input_session_mismatch");
  });

  it("refuses an output that belongs to another session", async () => {
    const port = new StubPort([
      input(),
      message("msg_output", {
        sessionId: "synthetic-session-other",
        createdAt: new Date(BASE + 1000).toISOString(),
      }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("output_session_mismatch");
  });

  it("refuses an output when another input arrived in between", async () => {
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

  it("refuses an output of another role", async () => {
    const port = new StubPort([
      input(),
      message("msg_output", { role: "guardian", createdAt: new Date(BASE + 1000).toISOString() }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("role_mismatch");
  });

  it("refuses an output that is older than the input of the dispatch", async () => {
    const port = new StubPort([
      input({
        finish: null,
        createdAt: new Date(BASE + 5000).toISOString(),
      }),
      message("msg_output", { createdAt: new Date(BASE).toISOString() }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("out_of_order");
  });

  it("refuses an output that ended with an error", async () => {
    const port = new StubPort([
      input(),
      message("msg_output", { finish: "error", createdAt: new Date(BASE + 1000).toISOString() }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("terminal_state");
  });

  it("refuses an earlier answer that was followed by a failure", async () => {
    // The first answer is complete; the second one is an error. The host
    // may not take the first one for the answer of the dispatch.
    const port = new StubPort([
      input(),
      message("msg_first", { createdAt: new Date(BASE + 1000).toISOString() }),
      message("msg_second", {
        finish: "error",
        createdAt: new Date(BASE + 2000).toISOString(),
      }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("terminal_state");
  });

  it("accepts a tool turn that is followed by the real answer", async () => {
    const port = new StubPort([
      input(),
      message("msg_tool", {
        finish: "tool-calls",
        createdAt: new Date(BASE + 1000).toISOString(),
      }),
      message("msg_final", { createdAt: new Date(BASE + 2000).toISOString() }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("completed");
    if (result.kind === "completed") expect(result.message.id).toBe("msg_final");
  });

  it("refuses an output that only made tool calls while the role is idle", async () => {
    const port = new StubPort([
      input(),
      message("msg_output", {
        finish: "tool-calls",
        createdAt: new Date(BASE + 1000).toISOString(),
      }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("tool_calls_unfinished");
  });

  it("waits while the role is still working", async () => {
    const port = new StubPort(
      [
        input(),
        message("msg_output", {
          finish: "tool-calls",
          createdAt: new Date(BASE + 1000).toISOString(),
        }),
      ],
      "running",
    );
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("waiting");
    if (result.kind === "waiting") expect(result.reason).toBe("tool_calls");
  });

  it("refuses a session that shows no output at all", async () => {
    const port = new StubPort([input()], "idle");
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("no_output");
  });

  it("refuses an output that never says how it ended", async () => {
    const port = new StubPort([
      input(),
      message("msg_output", { finish: null, createdAt: new Date(BASE + 1000).toISOString() }),
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("waiting");
    if (result.kind === "waiting") expect(result.reason).toBe("not_finished");
  });

  it("refuses to guess when the messages do not end", async () => {
    const messages: PortMessage[] = [input()];
    for (let index = 0; index < 12; index += 1) {
      messages.push(
        message(`msg_${String(index)}`, { createdAt: new Date(BASE + 1000 + index).toISOString() }),
      );
    }
    const port = new StubPort(messages);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
      pageSize: 1,
      maxPages: 4,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("pagination_incomplete");
  });

  it("reads every page of a long answer and takes the last output", async () => {
    // The last output decides, not the first one: the host may not take
    // an early answer for the answer of the dispatch.
    const messages: PortMessage[] = [input()];
    for (let index = 0; index < 5; index += 1) {
      messages.push(
        message(`msg_${String(index)}`, { createdAt: new Date(BASE + 1000 + index).toISOString() }),
      );
    }
    const port = new StubPort(messages);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
      pageSize: 2,
    });
    expect(result.kind).toBe("completed");
    if (result.kind === "completed") expect(result.message.id).toBe("msg_4");
  });

  it("refuses a page that says it is complete and names a cursor", async () => {
    const port = new BrokenPagePort({
      messages: [message("msg_output", { createdAt: new Date(BASE + 1000).toISOString() })],
      cursor: "msg_cursor",
      complete: true,
    });
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("pagination_contradiction");
  });

  it("refuses a page that says it is incomplete and names no cursor", async () => {
    const port = new BrokenPagePort({
      messages: [message("msg_output", { createdAt: new Date(BASE + 1000).toISOString() })],
      cursor: null,
      complete: false,
    });
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("pagination_contradiction");
  });
});

/**
 * A port whose tail is a page of its own.
 *
 * The tail of a session is read again after the answer, with a limit of
 * one message. The page may be nothing but state records of the session
 * and still not be the end of the messages: the host has to read on.
 */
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

/** The record of the state of a session. */
function stateRecord(id: string, createdAt: number): PortMessage {
  return message(id, {
    kind: "idle",
    finish: null,
    createdAt: new Date(createdAt).toISOString(),
  });
}

/** The page that holds the answer of the dispatch. */
function headPage(): PortPage {
  return {
    messages: [message("msg_output", { createdAt: new Date(BASE + 1000).toISOString() })],
    cursor: null,
    complete: true,
  };
}

describe("the tail of a session", () => {
  it("reads through the state records to the real end", async () => {
    // The first page of the tail is nothing but a state record and it
    // names the next page; the second page is the end of the session.
    const port = new TailPort(headPage(), [
      {
        messages: [stateRecord("msg_idle", BASE + 2000)],
        cursor: "msg_idle",
        complete: false,
      },
      { messages: [], cursor: null, complete: true },
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("completed");
  });

  it("refuses a foreign input that hides behind a state record", async () => {
    const port = new TailPort(headPage(), [
      {
        messages: [stateRecord("msg_idle", BASE + 2000)],
        cursor: "msg_idle",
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

  it("refuses a second answer that hides behind a state record", async () => {
    const port = new TailPort(headPage(), [
      {
        messages: [stateRecord("msg_idle", BASE + 2000)],
        cursor: "msg_idle",
        complete: false,
      },
      {
        messages: [message("msg_second", { createdAt: new Date(BASE + 3000).toISOString() })],
        cursor: null,
        complete: true,
      },
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("unknown");
    if (result.kind === "unknown") expect(result.reason).toBe("boundary_not_stable");
  });

  it("refuses a tail whose cursor comes back a second time", async () => {
    const port = new TailPort(headPage(), [
      {
        messages: [stateRecord("msg_idle", BASE + 2000)],
        cursor: "msg_idle",
        complete: false,
      },
    ]);
    const result = await attributeOutput(port, {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("pagination_incomplete");
  });
});

/**
 * A port that reached the limit of its pages.
 *
 * The port of the runtime refuses to answer with a prefix of the
 * messages of a session. The host has to report that as an incomplete
 * pagination and not as an answer.
 */
class IncompletePort implements WorkLoopPort {
  async send(_request: PortSendRequest): Promise<PortSendResult> {
    throw new Error("the stub port does not send");
  }

  async findInput(_sessionId: string, _messageKey: string): Promise<PortMessage | null> {
    return input();
  }

  async readMessages(_sessionId: string, _options: PortReadOptions): Promise<PortPage> {
    const error = new Error("the messages of the session did not end within 64 pages") as Error & {
      details?: Record<string, unknown>;
    };
    error.details = { reason: "pagination_incomplete", detail: error.message };
    throw error;
  }

  async executionState(_sessionId: string): Promise<PortExecutionState> {
    return { state: "idle" };
  }
}

describe("a session that does not end", () => {
  it("reports the pagination as incomplete and not as an answer", async () => {
    const result = await attributeOutput(new IncompletePort(), {
      sessionId: SESSION,
      messageKey: KEY,
      role: ROLE,
      expectedBody: BODY,
    });
    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") expect(result.reason).toBe("pagination_incomplete");
  });
});
