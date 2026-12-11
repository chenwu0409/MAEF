/**
 * The dynamic gate of the control API (DAST).
 *
 * The gate starts the real MAEF Core on the loopback address, without any
 * mock in front of it, and then behaves like an attacker that talks to the
 * HTTP surface: every request below is a request that a hostile caller could
 * make, and every answer below is the answer the surface has to give.
 *
 * The gate is black box on purpose: it reads the answers over HTTP and never
 * reaches into the process. A change that weakens the surface (an open
 * route, a missing token check, a leaked stack trace) turns the gate red
 * here, not in a review.
 *
 *   npx tsx scripts/ci/dast.ts
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ControlApi, Core, CoreStore } from "../../packages/maef-core/src/index.js";
import type {
  AdapterDescription,
  AdapterProbe,
  NativeSessionRef,
  SessionAdapter,
} from "../../packages/maef-core/src/index.js";

/** The token of this run. It is generated here and never written down. */
const TOKEN = `dast-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;

/** A session adapter that does nothing: the gate never starts a native session. */
class SilentAdapter implements SessionAdapter {
  describe(): AdapterDescription {
    return {
      name: "dast-silent",
      version: "0.0.0",
      datastoreIdentity: { status: "unproven", detail: "the dynamic gate has no native datastore" },
    };
  }
  async probe(): Promise<AdapterProbe> {
    return {
      ok: false,
      detail: "the dynamic gate does not start a native session",
      datastoreIdentity: { status: "unproven", detail: "the dynamic gate has no native datastore" },
    };
  }
  async createTopLevelSession(): Promise<NativeSessionRef> {
    throw new Error("the dynamic gate never creates a native session");
  }
  async getSession(): Promise<NativeSessionRef | null> {
    return null;
  }
}

interface ProbeResult {
  id: string;
  intent: string;
  passed: boolean;
  detail: string;
}

const results: ProbeResult[] = [];

function record(id: string, intent: string, passed: boolean, detail: string): void {
  results.push({ id, intent, passed, detail });
}

interface Call {
  method: string;
  path: string;
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
}

interface Answer {
  status: number;
  text: string;
}

/** Send one request to the control API and read the answer as text. */
async function call(baseUrl: string, request: Call): Promise<Answer> {
  const headers: Record<string, string> = { ...(request.headers ?? {}) };
  if (request.token !== null) headers.authorization = `Bearer ${request.token ?? TOKEN}`;
  if (request.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${request.path}`, {
    method: request.method,
    headers,
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
  });
  return { status: response.status, text: await response.text() };
}

/** Whether the answer leaks something it has no business to leak. */
function leaks(text: string, secrets: string[]): string | null {
  for (const secret of secrets) {
    if (secret !== "" && text.includes(secret)) return `the answer contains ${secret}`;
  }
  if (/\n\s+at\s+\S+\s+\(/.test(text)) return "the answer carries a stack trace";
  if (/"stack"\s*:/.test(text)) return "the answer carries a stack field";
  return null;
}

async function main(): Promise<number> {
  const workspace = mkdtempSync(join(tmpdir(), "maef-dast-"));
  const store = new CoreStore(join(workspace, "core.db"));
  const core = new Core({ store, adapter: new SilentAdapter(), executionEpoch: "epoch_dast" });
  const api = new ControlApi({ core, token: TOKEN });
  const address = await api.listen("127.0.0.1", 0);
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. The surface is closed without a token.
    {
      const answer = await call(baseUrl, { method: "GET", path: "/v1/info", token: null });
      record(
        "auth-missing",
        "a request without a token is refused",
        answer.status === 401,
        `status ${answer.status}`,
      );
    }

    // 2. The surface is closed with a wrong token.
    {
      const answer = await call(baseUrl, { method: "GET", path: "/v1/info", token: "<wrong-token>" });
      record(
        "auth-wrong",
        "a request with a wrong token is refused",
        answer.status === 401,
        `status ${answer.status}`,
      );
    }

    // 3. The token is compared in full: a prefix of it is not the token.
    {
      const answer = await call(baseUrl, { method: "GET", path: "/v1/info", token: TOKEN.slice(0, -1) });
      record(
        "auth-prefix",
        "a prefix of the token is not the token",
        answer.status === 401,
        `status ${answer.status}`,
      );
    }

    // 4. A browser origin that is not allowed is refused.
    {
      const answer = await call(baseUrl, {
        method: "GET",
        path: "/v1/info",
        headers: { origin: "http://localhost:80@evil.example" },
      });
      record(
        "origin-deceptive",
        "a deceptive origin is refused",
        answer.status === 403,
        `status ${answer.status}`,
      );
    }

    // 5. A version of the contract that the Core does not speak is refused.
    {
      const answer = await call(baseUrl, {
        method: "GET",
        path: "/v1/info",
        headers: { "x-maef-api-version": "99.0.0" },
      });
      record(
        "version-unsupported",
        "an unsupported contract version is refused",
        answer.status === 400 && answer.text.includes("UNSUPPORTED_VERSION"),
        `status ${answer.status}`,
      );
    }

    // 6. With the token the surface answers, and it answers with the version.
    {
      const answer = await call(baseUrl, { method: "GET", path: "/v1/info" });
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(answer.text) as Record<string, unknown>;
      } catch {
        payload = {};
      }
      record(
        "info-authorized",
        "the authorized request is answered with the contract version",
        answer.status === 200 && typeof payload.api_version === "string",
        `status ${answer.status}`,
      );
    }

    // 7. A field that the contract does not know is refused before anything happens.
    {
      const answer = await call(baseUrl, {
        method: "POST",
        path: "/v1/projects",
        body: { root: workspace, name: "probe", ignored: true },
      });
      record(
        "unknown-field",
        "an unknown field is refused",
        answer.status === 400,
        `status ${answer.status}`,
      );
    }

    // 8. A project root that is not an absolute path is refused.
    {
      const answer = await call(baseUrl, {
        method: "POST",
        path: "/v1/projects",
        body: { root: "relative/root" },
      });
      record(
        "root-relative",
        "a relative project root is refused",
        answer.status === 400,
        `status ${answer.status}`,
      );
    }

    // 9. A body that is larger than the limit of the surface is refused.
    {
      const answer = await call(baseUrl, {
        method: "POST",
        path: "/v1/projects",
        body: { root: workspace, name: "x".repeat(70_000) },
      });
      record(
        "body-too-large",
        "a body above the limit is refused",
        answer.status === 413,
        `status ${answer.status}`,
      );
    }

    // 10. A path that tries to walk out of the route is refused.
    {
      const answer = await call(baseUrl, {
        method: "GET",
        path: "/v1/projects/..%2f..%2fetc/initializations/",
      });
      record(
        "path-traversal",
        "a traversal in the path is refused",
        answer.status === 400 || answer.status === 404,
        `status ${answer.status}`,
      );
    }

    // 11. An operation of another Core is refused.
    {
      const answer = await call(baseUrl, {
        method: "POST",
        path: "/v1/stop",
        body: { store_id: "another-store", execution_epoch: core.executionEpoch },
      });
      record(
        "stop-other-identity",
        "a stop for another Core identity is refused",
        answer.status === 409,
        `status ${answer.status}`,
      );
    }

    // 12. The refusal of the surface does not leak the machine or the code.
    {
      const answer = await call(baseUrl, { method: "GET", path: "/v1/info", token: null });
      const leak = leaks(answer.text, [workspace, tmpdir()]);
      record(
        "no-leak",
        "the refusal carries no path of the machine and no stack trace",
        leak === null,
        leak ?? "the answer is clean",
      );
    }

    // 13. An unknown route is refused, not answered with a list of the routes.
    {
      const answer = await call(baseUrl, { method: "GET", path: "/v1/nothing-here" });
      record(
        "unknown-route",
        "an unknown route is refused",
        answer.status === 404,
        `status ${answer.status}`,
      );
    }
  } finally {
    await api.close();
    store.close();
    rmSync(workspace, { recursive: true, force: true });
  }

  let failed = 0;
  for (const result of results) {
    if (!result.passed) failed += 1;
    const mark = result.passed ? "PASS" : "FAIL";
    console.log(`${mark} ${result.id}: ${result.intent} (${result.detail})`);
  }
  console.log(`dynamic gate: ${results.length - failed}/${results.length} probe(s) passed`);
  return failed === 0 ? 0 : 1;
}

process.exitCode = await main();
