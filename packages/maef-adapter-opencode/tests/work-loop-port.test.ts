import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MaefError } from "@maef/core";
import {
  checkNativeBaseUrl,
  NativeTeamGateway,
  NativeWorkLoopPort,
} from "@maef/adapter-opencode";
import { NativeService } from "../../../tests/fixtures/native-service.js";

/**
 * The native port of the work loop, against a synthetic service that
 * speaks the wire of OpenCode 2.3.0.
 *
 * The tests below prove the behaviour of the port: the acknowledgement is
 * checked against the key of the dispatch, the pages of the runtime are
 * walked without ever sending a cursor and a direction together, a record
 * of the state of the session is neither an output nor a foreign input,
 * and a send that failed is not sent again.
 */

const SESSION = "ses_maef_0123456789abcdef01234567";
const OTHER_SESSION = "ses_maef_0123456789abcdef01234568";
const PASSWORD = "synthetic-instance-credential";

let service: NativeService;

function port(overrides: Partial<ConstructorParameters<typeof NativeWorkLoopPort>[0]> = {}): NativeWorkLoopPort {
  return new NativeWorkLoopPort({
    baseUrl: service.baseUrl,
    password: PASSWORD,
    roleBySession: { [SESSION]: "orchestrator", [OTHER_SESSION]: "builder" },
    timeoutMs: 2000,
    pageSize: 20,
    ...overrides,
  });
}

async function makeSession(id: string, title = "MAEF orchestrator"): Promise<void> {
  const response = await fetch(`${service.baseUrl}/api/session`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Basic ${Buffer.from(`opencode:${PASSWORD}`).toString("base64")}`,
    },
    body: JSON.stringify({
      id,
      title,
      location: { directory: "F:/projects/MAEF" },
      model: { providerID: "synthetic", id: "synthetic-model" },
      permissions: [{ action: "*", resource: "*", effect: "deny" }],
    }),
  });
  expect(response.status).toBe(200);
}

beforeEach(async () => {
  service = await NativeService.start({
    directory: "F:/projects/MAEF",
    providerID: "synthetic",
    modelID: "synthetic-model",
    password: PASSWORD,
  });
  await makeSession(SESSION);
  await makeSession(OTHER_SESSION, "MAEF builder");
});

afterEach(async () => {
  await service.close();
});

describe("the native port of the work loop", () => {
  it("acknowledges a send with the key of the dispatch", async () => {
    const answer = await port().send({
      sessionId: SESSION,
      messageKey: "msg_1",
      dispatchId: "dsp_1",
      text: JSON.stringify({ kind: "contract", run_id: "run_1" }),
    });
    expect(answer.ackId).toBe("msg_1");
    expect(service.prompts).toHaveLength(1);
    expect(service.prompts[0]!.id).toBe("msg_1");
  });

  it("hands the acknowledgement of the runtime to the host, which checks it", async () => {
    // The host compares the acknowledgement with the key of the dispatch
    // and keeps the dispatch unknown when they differ. The port hands
    // the answer over as it is and never repairs it.
    service.ackIdOverride = "msg_other";
    const answer = await port().send({
      sessionId: SESSION,
      messageKey: "msg_1",
      dispatchId: "dsp_1",
      text: "{}",
    });
    expect(answer.ackId).toBe("msg_other");
  });

  it("refuses an acknowledgement that names another session", async () => {
    service.ackSessionOverride = OTHER_SESSION;
    await expect(
      port().send({
        sessionId: SESSION,
        messageKey: "msg_1",
        dispatchId: "dsp_1",
        text: "{}",
      }),
    ).rejects.toThrow(/another session/);
  });

  it("refuses an acknowledgement that is not the input of a human", async () => {
    service.ackTypeOverride = "assistant";
    await expect(
      port().send({
        sessionId: SESSION,
        messageKey: "msg_1",
        dispatchId: "dsp_1",
        text: "{}",
      }),
    ).rejects.toThrow(/type/);
  });

  it("reads the input of a dispatch back, exactly as it was sent", async () => {
    const text = JSON.stringify({ kind: "contract", run_id: "run_1" });
    await port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text });
    const input = await port().findInput(SESSION, "msg_1");
    expect(input).not.toBeNull();
    expect(input!.kind).toBe("user");
    expect(input!.text).toBe(text);
    expect(input!.role).toBe("orchestrator");
    expect(input!.sessionId).toBe(SESSION);
  });

  it("answers with nothing when the runtime does not hold the input", async () => {
    const input = await port().findInput(SESSION, "msg_missing");
    expect(input).toBeNull();
  });

  it("walks the pages of the runtime without a cursor and a direction together", async () => {
    const subject = port({ pageSize: 1 });
    for (let index = 0; index < 4; index += 1) {
      await subject.send({
        sessionId: SESSION,
        messageKey: `msg_${index}`,
        dispatchId: "dsp_1",
        text: `{"kind":"contract","n":${index}}`,
      });
    }
    const first = await subject.readMessages(SESSION, { limit: 20 });
    expect(first.messages).toHaveLength(1);
    expect(first.complete).toBe(false);
    expect(first.cursor).not.toBeNull();

    // The host walks the pages with the token of the port.
    let afterId: string | undefined = undefined;
    let pages = 0;
    let seen = 0;
    let complete = false;
    while (!complete && pages < 50) {
      const page = await subject.readMessages(SESSION, { limit: 20, ...(afterId ? { afterId } : {}) });
      pages += 1;
      seen += page.messages.length;
      complete = page.complete;
      afterId = page.messages[page.messages.length - 1]?.id;
    }
    expect(complete).toBe(true);
    expect(seen).toBe(12);

    const listCalls = service.requests.filter(
      (entry) => entry.method === "GET" && entry.path.endsWith("/message"),
    );
    expect(listCalls.length).toBeGreaterThan(1);
    for (const call of listCalls) {
      const query = new URLSearchParams(call.query);
      expect(query.get("cursor") === null || query.get("order") === null).toBe(true);
    }
  });

  it("marks a record of the state of the session as a state record", async () => {
    await port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" });
    const page = await port().readMessages(SESSION, { limit: 20 });
    const kinds = page.messages.map((message) => message.kind);
    expect(kinds).toContain("user");
    expect(kinds).toContain("assistant");
    expect(kinds).toContain("idle");
    const idle = page.messages.find((message) => message.kind === "idle")!;
    expect(idle.text).toBe("");
  });

  it("marks the notice of a background command as a notice of the runtime", async () => {
    // The runtime writes a notice into the session of a role when a
    // command that the role itself started has ended. The notice is a
    // record of the runtime: it is neither an input of somebody else nor
    // an output of the role.
    service.injectShellNotice = true;
    await port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" });
    const page = await port().readMessages(SESSION, { limit: 20 });
    const kinds = page.messages.map((message) => message.kind);
    expect(kinds).toContain("notice");
    expect(kinds).not.toContain("synthetic");
  });

  it("does not read a session that has no checked binding", async () => {
    await expect(port().readMessages("ses_maef_unknown", { limit: 5 })).rejects.toThrow(/binding/);
  });

  it("tells a working session from an idle one", async () => {
    const working = await port().executionState(SESSION);
    expect(working.state).toBe("idle");
    service.setBusy(SESSION, true);
    const busy = await port().executionState(SESSION);
    expect(busy.state).toBe("running");
    service.setBusy(SESSION, false);
    const idle = await port().executionState(SESSION);
    expect(idle.state).toBe("idle");
  });

  it("reports a refused request with its status", async () => {
    service.promptStatus = 429;
    service.promptFailures = 1;
    await expect(
      port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" }),
    ).rejects.toThrow(/429/);
  });

  it("does not send a message again when the answer of the runtime is lost", async () => {
    service.promptStatus = 500;
    service.promptFailures = 1;
    const subject = port();
    await expect(
      subject.send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" }),
    ).rejects.toThrow(/500/);
    // The port never retries by itself: one attempt is one request, and
    // the host decides whether the message may be sent again.
    const prompts = service.requests.filter((entry) => entry.path.endsWith("/prompt"));
    expect(prompts).toHaveLength(1);
  });

  it("gives up a request that answers too late and keeps the late answer without effect", async () => {
    service.promptDelayMs = 300;
    const subject = port({ timeoutMs: 80 });
    await expect(
      subject.send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" }),
    ).rejects.toThrow();
    // The runtime stored the message anyway: the host has to treat the
    // outcome as unknown and may not send the message again.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(service.prompts).toHaveLength(1);
  });

  it("refuses a request without the credential of the instance", async () => {
    const subject = port({ password: "nope" });
    await expect(
      subject.send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" }),
    ).rejects.toThrow(/401/);
  });
});

describe("the pages of the runtime", () => {
  it("refuses to answer with a prefix when the pages do not end", async () => {
    // The runtime names a next page on every page. The port stops at its
    // own limit and says that the session was not read to its end; it
    // does not hand the host a prefix and call it the whole session.
    service.neverEndingPages = true;
    await port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" });
    await expect(port().readMessages(SESSION, { limit: 20 })).rejects.toThrow(/did not end within/);
    const error = await port()
      .readMessages(SESSION, { limit: 20 })
      .then(() => null)
      .catch((caught: unknown) => caught as { details?: Record<string, unknown> });
    expect(error?.details?.["reason"]).toBe("pagination_incomplete");
  });

  it("reads a session whose pages really end", async () => {
    await port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" });
    const page = await port().readMessages(SESSION, { limit: 20 });
    expect(page.complete).toBe(true);
    expect(page.cursor).toBeNull();
  });
});

describe("the address of the instance", () => {
  it("refuses an address that is not an origin", () => {
    for (const address of [
      "http://example.com:80",
      "http://127.0.0.1:1/api",
      "http://127.0.0.1:1?x=1",
      "http://user:pass@127.0.0.1:1",
    ]) {
      expect(() => port({ baseUrl: address })).toThrow(/may not be used/);
    }
  });

  it("never writes the secret of an address into the refusal", () => {
    // The refusal of an address that carries a password may not carry
    // the password: the message and the details of the error are read by
    // the owner and may be written down.
    const secret = "synthetic-secret-of-the-address";
    const address = `http://user:${secret}@127.0.0.1:1`;
    const check = checkNativeBaseUrl(address);
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).not.toContain(secret);
    expect(check.origin).not.toContain(secret);

    for (const build of [
      () => port({ baseUrl: address }),
      () => new NativeTeamGateway({ baseUrl: address, password: PASSWORD }),
    ]) {
      let caught: unknown = null;
      try {
        build();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(MaefError);
      const failure = caught as MaefError;
      expect(failure.message).not.toContain(secret);
      expect(JSON.stringify(failure.details)).not.toContain(secret);
    }
  });

  it("never follows a redirect of the runtime", async () => {
    // The second service is the origin that the redirect names. It may
    // not receive anything: the body of the task would leave the origin
    // that the owner approved.
    const other = await NativeService.start({
      directory: "F:/projects/MAEF",
      providerID: "synthetic",
      modelID: "synthetic-model",
    });
    try {
      service.redirectTo = other.baseUrl;
      service.redirectStatus = 307;
      await expect(
        port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" }),
      ).rejects.toThrow(/redirect/);
      expect(other.requests).toHaveLength(0);
      expect(other.prompts).toHaveLength(0);

      service.redirectStatus = 308;
      await expect(
        port().readMessages(SESSION, { limit: 20 }),
      ).rejects.toThrow(/redirect/);
      expect(other.requests).toHaveLength(0);
    } finally {
      await other.close();
    }
  });
});

describe("the required fields of the runtime", () => {
  it("does not invent a moment of creation", async () => {
    // The fixed contract of 2.3.0 names `time.created` as a required
    // field of every message. A message without it gets no time: the
    // host is told that the time is missing.
    service.omitCreatedTime = true;
    await port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" });
    const input = await port().findInput(SESSION, "msg_1");
    expect(input).not.toBeNull();
    expect(input!.createdAt).toBe("");
    const page = await port().readMessages(SESSION, { limit: 20 });
    for (const message of page.messages) {
      expect(message.createdAt).toBe("");
    }
  });

  it("reads a legal moment of creation", async () => {
    await port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" });
    const input = await port().findInput(SESSION, "msg_1");
    expect(input!.createdAt).not.toBe("");
    expect(Number.isFinite(Date.parse(input!.createdAt))).toBe(true);
  });

  it("does not invent a moment out of an impossible one", async () => {
    // The runtime carries a number that no moment of the epoch can be.
    // The port may not turn it into a moment of its own.
    service.invalidCreatedTime = true;
    await port().send({ sessionId: SESSION, messageKey: "msg_1", dispatchId: "dsp_1", text: "{}" });
    const input = await port().findInput(SESSION, "msg_1");
    expect(input).not.toBeNull();
    expect(input!.createdAt).toBe("");
  });
});

describe("the gateway of the sessions", () => {
  it("never follows a redirect of the runtime", async () => {
    // The second service is the origin that the redirect names. The
    // create of a session carries the directory and the model of the
    // run: it may not leave the origin that the owner approved.
    const other = await NativeService.start({
      directory: "F:/projects/MAEF",
      providerID: "synthetic",
      modelID: "synthetic-model",
    });
    try {
      service.redirectTo = other.baseUrl;
      service.redirectStatus = 307;
      const gateway = new NativeTeamGateway({ baseUrl: service.baseUrl, password: PASSWORD });
      await expect(
        gateway.create({
          sessionId: SESSION,
          directory: "F:/projects/MAEF",
          agent: "",
          title: "MAEF orchestrator",
          model: { providerId: "synthetic", modelId: "synthetic-model" },
          permissions: [{ action: "*", resource: "*", effect: "deny" }],
        }),
      ).rejects.toThrow(/redirect/);
      expect(other.requests).toHaveLength(0);
      expect(other.creates).toBe(0);
    } finally {
      await other.close();
    }
  });

  it("refuses an address that is not an origin", () => {
    expect(() => new NativeTeamGateway({ baseUrl: "http://example.com:80" })).toThrow(
      /may not be used/,
    );
  });
});
