import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NativeWorkLoopPort } from "@maef/adapter-opencode";

/**
 * The model fault of a native message, as the port hands it to the host.
 *
 * The runtime of OpenCode writes the error of a turn into the message of
 * the session. The port turns that error into a class of a fault, and the
 * raw text of the error stays in the runtime: the host writes the class,
 * a safe description and the keys of the session and of the message into
 * the ledger, and nothing else.
 */

const SESSION = "ses_maef_faultmapping000000000001";

/** The text of the upstream, as the reviews of this repository recorded it. */
const UPSTREAM_TEXT = "已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056)";

/** A secret of the runtime that may never reach the host. */
const SECRET = "sk-synthetic-secret-4711";

let server: Server;
let baseUrl: string;
let messageReads: number;

beforeEach(async () => {
  messageReads = 0;
  server = createServer((request, response) => {
    const url = request.url ?? "";
    if (url.startsWith(`/api/session/${SESSION}/message`)) {
      messageReads += 1;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          data: [
            {
              id: "msg_fault_1",
              type: "assistant",
              sessionID: SESSION,
              content: [{ type: "text", text: "" }],
              finish: "error",
              error: {
                name: "provider.rate-limit",
                message: UPSTREAM_TEXT,
                data: { request_id: "req_synthetic_1", api_key: SECRET },
              },
              time: { created: Date.parse("2026-01-01T00:00:00.000Z") },
            },
          ],
        }),
      );
      return;
    }
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: "no such endpoint" } }));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

describe("the model fault of a native message", () => {
  it("hands the host a class of fault and never the raw text of the error", async () => {
    const port = new NativeWorkLoopPort({
      baseUrl,
      roleBySession: { [SESSION]: "orchestrator" },
      timeoutMs: 2_000,
      pageSize: 20,
    });

    const page = await port.readMessages(SESSION, { limit: 20 });
    expect(page.messages).toHaveLength(1);

    const failure = page.messages[0]!.failure;
    // The exhaustion of the quota of the plan is the quota class and not
    // the rate limit class: the two need a different recovery.
    expect(failure?.category).toBe("quota_exhausted");
    // A quota that ran out has no trusted moment of recovery.
    expect(failure?.retryAt).toBeNull();
    expect(failure?.description.length).toBeGreaterThan(0);

    // Neither the secret of the runtime nor the text of the upstream
    // reaches the host.
    const raw = JSON.stringify(page.messages);
    expect(raw).not.toContain(SECRET);
    expect(raw).not.toContain("(2056)");
    expect(raw).not.toContain("Token Plan");

    // The page was read once: a fault is never a reason to read again.
    expect(messageReads).toBe(1);
  });
});
