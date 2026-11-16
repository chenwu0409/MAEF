import {
  discoveryPaths,
  readDiscovery,
  readToken,
  assertDiscoveryMatches,
  API_VERSION,
  type DiscoveryRecord,
  type DiscoveryPaths,
} from "@maef/core";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MaefError } from "@maef/core";

export interface CoreEndpoint {
  baseUrl: string;
  token: string;
  discovery: DiscoveryRecord;
}

/**
 * Resolve the running Core.
 *
 * The CLI never starts its own in-memory Core: it always talks to the single
 * persistent Core process. Discovery + token file provide the endpoint and the
 * local control token.
 */
export function resolveCore(options?: { runDir?: string }): CoreEndpoint {
  const paths: DiscoveryPaths = discoveryPaths(options?.runDir);
  const discovery = readDiscovery(paths);
  if (!discovery) {
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      "no running MAEF Core found; start it with `maef core start`",
      { discoveryFile: paths.discoveryFile },
    );
  }
  if (discovery.host !== "127.0.0.1" || !Number.isInteger(discovery.port) || discovery.port < 1 || discovery.port > 65535) {
    throw new MaefError("BINDING_MISMATCH", "discovery endpoint is not a valid loopback Core");
  }
  const token = readToken(paths);
  if (!token) {
    throw new MaefError("UNAUTHENTICATED", "core token file is missing or empty", {
      tokenFile: paths.tokenFile,
    });
  }
  return {
    baseUrl: `http://${discovery.host}:${discovery.port}`,
    token,
    discovery,
  };
}

/**
 * Native OpenCode runtime credentials for the adapter (read locally, never logged).
 *
 * An explicitly provided password wins. When it is set, the shared service
 * credentials are not read at all, so an isolated runtime can be used without
 * touching the user's daily service configuration.
 */
export interface NativeRuntimeConfig {
  baseUrl: string;
  password?: string;
}

export function readNativeRuntimeConfig(options?: { configDir?: string }): NativeRuntimeConfig {
  const baseUrl = process.env.MAEF_OPENCODE_URL ?? "http://127.0.0.1:28894";
  const explicit = process.env.MAEF_OPENCODE_PASSWORD;
  if (typeof explicit === "string" && explicit !== "") {
    return { baseUrl, password: explicit };
  }
  const configDir =
    options?.configDir ??
    process.env.OPENCODE_CONFIG_DIR ??
    join(process.env.USERPROFILE ?? process.env.HOME ?? ".", ".config", "opencode");
  const serviceFile = join(configDir, "service.json");
  let password: string | undefined;
  try {
    const parsed = JSON.parse(readFileSync(serviceFile, "utf8")) as { password?: string };
    if (typeof parsed.password === "string" && parsed.password !== "") password = parsed.password;
  } catch {
    password = undefined;
  }
  return { baseUrl, password };
}

/** Minimal JSON HTTP client for the MAEF control API. */
export class CoreClient {
  constructor(private readonly endpoint: CoreEndpoint) {}

  async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const info = await this.request<{ storeId: string; executionEpoch: string; api_version: string }>("GET", "/v1/info");
    assertDiscoveryMatches(this.endpoint.discovery, info);
    if (info.api_version !== API_VERSION) throw new MaefError("UNSUPPORTED_VERSION", "Core uses an unsupported control API version");
    if (method === "GET" && path === "/v1/info") return info as T;
    return this.request<T>(method, path, body);
  }

  private async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.endpoint.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.endpoint.token}`,
        accept: "application/json",
        "x-maef-api-version": API_VERSION,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text === "" ? null : JSON.parse(text);
    } catch {
      throw new MaefError("INTERNAL", "core returned a non-JSON response", { status: response.status });
    }
    if (!response.ok) {
      const error = (parsed as { error?: { code?: string; message?: string } } | null)?.error;
      throw new MaefError(
        (error?.code as never) ?? "INTERNAL",
        error?.message ?? `core request failed with status ${response.status}`,
        { status: response.status },
      );
    }
    return parsed as T;
  }
}
