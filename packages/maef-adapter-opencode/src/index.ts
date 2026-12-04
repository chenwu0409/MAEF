import { createHash } from "node:crypto";
import {
  MaefError,
  type AdapterDescription,
  type AdapterProbe,
  type DatastoreIdentity,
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
  time?: { created?: string | number };
}

/**
 * The pinned OpenCode 2.3.0 public API cannot attest which persistent
 * database a runtime serves. The only honest statement is that the identity
 * is unproven; it is never derived from URL, PID, hostname, version, project
 * id or a session id.
 */
export const DATASTORE_IDENTITY_DETAIL =
  "the pinned OpenCode 2.3.0 public API exposes no persistent datastore identity; " +
  "session binding evidence is limited to exact read-back of a session record";

/** The datastore identity statement of this adapter: always unproven. */
export const DATASTORE_IDENTITY: DatastoreIdentity = {
  status: "unproven",
  detail: DATASTORE_IDENTITY_DETAIL,
};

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
 * contracts. It reports what the runtime answered; it does not decide whether
 * a binding is acceptable - that comparison belongs to the Core.
 */
export class OpenCodeAdapter implements SessionAdapter {
  private readonly baseUrl: string;
  private readonly password: string | undefined;
  private readonly timeoutMs: number;
  private readonly maxQueryRetries: number;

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
      datastoreIdentity: DATASTORE_IDENTITY,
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
      return {
        ok: true,
        nativeVersion: info.version,
        datastoreIdentity: DATASTORE_IDENTITY,
      };
    } catch (error) {
      return {
        ok: false,
        detail: redact((error as Error).message),
      };
    }
  }

  /**
   * Create a top-level native session under a caller supplied id.
   *
   * The id was generated and persisted by the Core before this call, so the
   * created record can be found again by an exact read-back. The native call
   * is never retried: if the response is lost we cannot know whether the
   * session was created, so the caller must reconcile.
   */
  async createTopLevelSession(input: {
    sessionId: string;
    directory: string;
    agent: string;
    title: string;
  }): Promise<NativeSessionRef> {
    if (!input.sessionId.startsWith("ses")) {
      throw new MaefError(
        "INVALID_INPUT",
        "native session id must start with 'ses'",
        { sessionId: input.sessionId },
      );
    }
    const body = {
      id: input.sessionId,
      location: { directory: input.directory },
      title: input.title,
      agent: input.agent,
    };
    const response = await this.request<{ data?: NativeSession }>(
      "POST",
      "/api/session",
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
    // The runtime answers a create with the record it holds under the
    // requested id. A duplicate id therefore answers with the pre-existing
    // record and does not apply the new request; the Core compares the
    // returned record with its intent instead of trusting the request.
    return {
      sessionId: session.id,
      agent: typeof session.agent === "string" ? session.agent : "",
      directory,
      parentId: session.parentID ?? null,
      nativeProjectId: typeof session.projectID === "string" ? session.projectID : null,
      nativeCreatedAt: normalizeCreatedAt(session.time?.created),
      bindingStatus: "unverified",
    };
  }

  /** Read back a native session to verify existence and ownership. */
  async getSession(sessionId: string): Promise<NativeSessionRef | null> {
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
        agent: typeof session.agent === "string" ? session.agent : "",
        directory: typeof session.location?.directory === "string" ? session.location.directory : "",
        parentId: session.parentID ?? null,
        nativeProjectId: typeof session.projectID === "string" ? session.projectID : null,
        nativeCreatedAt: normalizeCreatedAt(session.time?.created),
        bindingStatus: "unverified",
      };
    } catch (error) {
      // A missing record is a fact about the current data domain only: it
      // does not prove that the original create request never ran.
      if (error instanceof MaefError && error.code === "NOT_FOUND") return null;
      throw error;
    }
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

/** Normalize the native creation time to an ISO string when it is present. */
function normalizeCreatedAt(value: string | number | undefined): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    try {
      return new Date(value).toISOString();
    } catch {
      return null;
    }
  }
  if (typeof value === "string" && value !== "") return value;
  return null;
}

export function redact(message: string): string {
  return message
    .replace(/(password|token|secret|authorization|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .slice(0, 500);
}

export * from "./work-loop-port.js";
export * from "./role-permissions.js";
export * from "./command-whitelist.js";
export * from "./team-gateway.js";
export * from "./native-url.js";
export * from "./provider-route.js";
export * from "./instruction-sources.js";

/** Digest helper for tests that need a stable reference value. */
export function digestOf(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export * from "./role-models.js";
export * from "./guardian-workspace.js";
