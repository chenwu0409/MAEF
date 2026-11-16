/**
 * A read-only client of the running MAEF Core.
 *
 * The GUI never hosts a Core and never writes to it: it reads the discovery
 * record of the running Core and calls the control API with GET requests
 * only. The same reader backs the GUI panel and the `maef status --format
 * text` output, so both surfaces read the same facts from the same Core.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildStatusView,
  type StatusAdapter,
  type StatusPayload,
  type StatusProject,
  type TeamStatusView,
} from "./view-model.js";

/** The control API version this reader understands. */
export const API_VERSION = "1.1.0";

export class GuiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "GuiError";
    this.code = code;
  }
}

/** The run directory of the Core, as the CLI uses it. */
export function defaultRunDir(): string {
  return join(process.env.USERPROFILE ?? process.env.HOME ?? ".", ".maef", "run");
}

export interface CoreEndpoint {
  baseUrl: string;
  token: string;
  storeId: string;
  executionEpoch: string;
  runDir: string;
}

interface DiscoveryRecord {
  storeId?: string;
  executionEpoch?: string;
  host?: string;
  port?: number;
  tokenFile?: string;
}

/**
 * Resolve the running Core.
 *
 * Returns null when no Core runs: the GUI then shows an explicit "no Core"
 * state instead of an empty team.
 */
export function readCoreEndpoint(options?: { runDir?: string }): CoreEndpoint | null {
  const runDir = options?.runDir ?? defaultRunDir();
  const discoveryFile = join(runDir, "core.json");
  if (!existsSync(discoveryFile)) return null;
  let discovery: DiscoveryRecord;
  try {
    discovery = JSON.parse(readFileSync(discoveryFile, "utf8")) as DiscoveryRecord;
  } catch {
    return null;
  }
  if (typeof discovery.storeId !== "string" || typeof discovery.executionEpoch !== "string") return null;
  if (discovery.host !== "127.0.0.1" || typeof discovery.port !== "number") return null;
  const tokenFile = discovery.tokenFile ?? join(runDir, "core.token");
  if (!existsSync(tokenFile)) return null;
  let token: string;
  try {
    token = readFileSync(tokenFile, "utf8").trim();
  } catch {
    return null;
  }
  if (token === "") return null;
  return {
    baseUrl: `http://${discovery.host}:${discovery.port}`,
    token,
    storeId: discovery.storeId,
    executionEpoch: discovery.executionEpoch,
    runDir,
  };
}

/** The headers of a control API request. */
function headers(endpoint: CoreEndpoint): Record<string, string> {
  return {
    authorization: `Bearer ${endpoint.token}`,
    accept: "application/json",
    "x-maef-api-version": API_VERSION,
  };
}

async function request<T>(endpoint: CoreEndpoint, path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${endpoint.baseUrl}${path}`, {
      method: "GET",
      headers: headers(endpoint),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new GuiError(
      "CORE_UNAVAILABLE",
      `the MAEF Core did not answer: ${String((error as Error | undefined)?.message ?? error)}`,
    );
  }
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text === "" ? null : JSON.parse(text);
  } catch {
    throw new GuiError("INTERNAL", "the Core answered with a non-JSON body");
  }
  if (!response.ok) {
    const error = (parsed as { error?: { code?: string; message?: string } } | null)?.error;
    throw new GuiError(
      error?.code ?? "INTERNAL",
      error?.message ?? `the Core answered with status ${response.status}`,
    );
  }
  return parsed as T;
}

/** The registered projects of the running Core. */
export async function listProjects(endpoint: CoreEndpoint): Promise<StatusProject[]> {
  const projects = await request<{ projects: StatusProject[] }>(endpoint, "/v1/projects");
  return projects.projects ?? [];
}

/**
 * Read the status of one project.
 *
 * The reader checks that the Core it talks to is the one the discovery
 * record describes: a stale record must not be shown as the current state.
 */
export async function fetchStatus(
  endpoint: CoreEndpoint,
  projectId: string,
  options?: { operationId?: string },
): Promise<StatusPayload> {
  const info = await request<{
    api_version: string;
    storeId: string;
    executionEpoch: string;
    adapter?: StatusAdapter;
  }>(endpoint, "/v1/info");
  if (info.api_version !== API_VERSION) {
    throw new GuiError(
      "UNSUPPORTED_VERSION",
      `the Core uses the control API version ${info.api_version}; this reader knows ${API_VERSION}`,
    );
  }
  if (info.storeId !== endpoint.storeId || info.executionEpoch !== endpoint.executionEpoch) {
    throw new GuiError(
      "BINDING_MISMATCH",
      "the discovery record does not belong to the running Core",
    );
  }
  const projects = await request<{ projects: StatusPayload["project"][] }>(endpoint, "/v1/projects");
  const project = projects.projects?.find((entry) => entry?.projectId === projectId) ?? null;
  const path = options?.operationId
    ? `/v1/projects/${encodeURIComponent(projectId)}/initializations/${encodeURIComponent(options.operationId)}`
    : `/v1/projects/${encodeURIComponent(projectId)}/initializations/`;
  const query = await request<{ operation: StatusPayload["operation"]; binding: StatusPayload["binding"] }>(
    endpoint,
    path,
  );
  return {
    project: project ?? null,
    operation: query.operation ?? null,
    binding: query.binding ?? null,
    core: {
      storeId: info.storeId,
      executionEpoch: info.executionEpoch,
      adapter: info.adapter ?? undefined,
    },
  };
}

/**
 * Read the team status of one project.
 *
 * Fails closed: without a running Core the caller gets a `GuiError` instead
 * of an empty team.
 */
export async function readTeamStatus(options: {
  projectId: string;
  runDir?: string;
  operationId?: string;
}): Promise<TeamStatusView> {
  const endpoint = readCoreEndpoint({ runDir: options.runDir });
  if (!endpoint) {
    throw new GuiError(
      "CORE_UNAVAILABLE",
      "no running MAEF Core was found; start it with `maef core start`",
    );
  }
  const payload = await fetchStatus(endpoint, options.projectId, { operationId: options.operationId });
  return buildStatusView(payload);
}
