import { createHash } from "node:crypto";
import {
  MaefError,
  type AdapterDescription,
  type AdapterProbe,
  type NativeSessionRef,
  type SessionAdapter,
} from "@maef/core";

/** Shape of the native session objects returned by the OpenCode API. */
interface NativeSession {
  id?: string;
  projectID?: string;
  agent?: string;
  parentID?: string;
  title?: string;
  location?: { directory?: string };
}

export interface OpenCodeAdapterOptions {
  /** Base URL of the native runtime, e.g. http://127.0.0.1:28894 */
  baseUrl: string;
  /** Basic auth password for the native runtime. Never logged. */
  password?: string;
  /** Timeout for a single native request. */
  timeoutMs?: number;
  /** Maximum retries for read-only queries. Writes are never retried. */
  maxQueryRetries?: number;
}

/**
 * Adapter for the pinned OpenCode 2.3.0 native API.
 *
 * The adapter is the only place that knows native shapes. It converts them into
 * MAEF `NativeSessionRef` values and never lets native objects into Core
 * contracts.
 */
export class OpenCodeAdapter implements SessionAdapter {
  private readonly baseUrl: string;
  private readonly password: string | undefined;
  private readonly timeoutMs: number;
  private readonly maxQueryRetries: number;
  private dataInstanceId: string | null = null;

  constructor(options: OpenCodeAdapterOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.password = options.password;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxQueryRetries = options.maxQueryRetries ?? 2;
  }

  describe(): AdapterDescription {
    return {
      name: "opencode",
      version: "2.3.0",
      dataInstanceId: this.dataInstanceId ?? "unresolved",
      baseUrl: this.baseUrl,
    };
  }

  async probe(): Promise<AdapterProbe> {
    try {
      const info = await this.request<{
        version?: string;
        pid?: number;
        hostname?: string;
      }>("GET", "/api/info");
      if (typeof info.version !== "string" || info.version !== "2.3.0") {
        return {
          ok: false,
          detail: `native version mismatch: expected 2.3.0, got ${String(info.version)}`,
        };
      }
      // 2.3.0 ServerInfo has no durable datastore identity. Project IDs can be
      // shared by clones; PID, hostname, URL and version are not substitutes.
      this.dataInstanceId = null;
      return {
        ok: false,
        nativeVersion: info.version,
        detail: "NATIVE_DATA_IDENTITY_UNAVAILABLE: OpenCode 2.3.0 public API cannot attest datastore identity",
      };
    } catch (error) {
      return {
        ok: false,
        detail: redact((error as Error).message),
      };
    }
  }

  /**
   * Create a top-level native session.
   *
   * The native call is never retried: if the response is lost we cannot know
   * whether the session was created, so the caller must reconcile.
   */
  async createTopLevelSession(input: {
    directory: string;
    agent: string;
    title: string;
  }): Promise<NativeSessionRef> {
    this.requireDataInstanceId();
    const body = {
      location: { directory: input.directory },
      title: input.title,
      agent: input.agent,
    };
    const response = await this.request<{ data?: NativeSession }>(
      "POST",
      "/api/session/",
      body,
      { retries: 0 },
    );
    const session = response.data;
    if (!session || typeof session.id !== "string" || session.id === "") {
      throw new MaefError("CAPABILITY_UNAVAILABLE", "native session creation returned no session id");
    }
    const directory = session.location?.directory;
    if (typeof directory !== "string" || directory === "") {
      throw new MaefError("CAPABILITY_UNAVAILABLE", "native session creation returned no location");
    }
    if (session.parentID) {
      throw new MaefError(
        "BINDING_MISMATCH",
        "native session unexpectedly has a parent; top-level sessions are required",
        { sessionId: session.id },
      );
    }
    // The native runtime must report the agent it actually bound. Falling back
    // to the requested value would hide a mismatch between request and outcome.
    if (typeof session.agent !== "string" || session.agent === "") {
      throw new MaefError(
        "BINDING_MISMATCH",
        "native session creation returned no agent",
        { sessionId: session.id },
      );
    }
    if (session.agent !== input.agent) {
      throw new MaefError(
        "BINDING_MISMATCH",
        "native session agent does not match the requested role",
        { sessionId: session.id, expected: input.agent, actual: session.agent },
      );
    }
    return {
      sessionId: session.id,
      agent: session.agent,
      directory,
      parentId: null,
      dataInstanceId: this.requireDataInstanceId(),
    };
  }

  /** Read back a native session to verify existence and ownership. */
  async getSession(sessionId: string): Promise<NativeSessionRef | null> {
    this.requireDataInstanceId();
    try {
      const response = await this.request<{ data?: NativeSession }>(
        "GET",
        `/api/session/${encodeURIComponent(sessionId)}`,
        undefined,
        { retries: this.maxQueryRetries },
      );
      const session = response.data;
      if (!session || typeof session.id !== "string") return null;
      return {
        sessionId: session.id,
        agent: session.agent ?? "",
        directory: session.location?.directory ?? "",
        parentId: session.parentID ?? null,
        dataInstanceId: this.requireDataInstanceId(),
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || /404/.test((error as Error).message)) return null;
      throw error;
    }
  }

  private requireDataInstanceId(): string {
    if (!this.dataInstanceId) {
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        "native runtime identity has not been probed yet",
      );
    }
    return this.dataInstanceId;
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    options?: { retries?: number },
  ): Promise<T> {
    const retries = options?.retries ?? 0;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const headers: Record<string, string> = { accept: "application/json" };
        if (body !== undefined) headers["content-type"] = "application/json";
        if (this.password) {
          headers.authorization = `Basic ${Buffer.from(`opencode:${this.password}`).toString("base64")}`;
        }
        const response = await fetch(`${this.baseUrl}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        const text = await response.text();
        if (!response.ok) {
          throw new MaefError(
            response.status === 404 ? "NOT_FOUND" : "CAPABILITY_UNAVAILABLE",
            `native request failed with status ${response.status}`,
            { status: response.status, path },
          );
        }
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new MaefError("CAPABILITY_UNAVAILABLE", "native response was not JSON", { path });
        }
      } catch (error) {
        lastError = error;
        if (error instanceof MaefError) throw error;
        if (attempt < retries) {
          await delay(150 * (attempt + 1));
          continue;
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      `native request failed: ${redact((lastError as Error)?.message ?? "unknown error")}`,
    );
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function redact(message: string): string {
  return message
    .replace(/(password|token|secret|authorization|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .slice(0, 500);
}

/** Digest helper for tests that need a stable reference value. */
export function digestOf(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
