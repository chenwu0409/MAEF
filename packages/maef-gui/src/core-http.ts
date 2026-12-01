/**
 * The HTTP half of the MAEF Core reader.
 *
 * This module uses no Node built-in on purpose. The desktop plugin loads it
 * in the main process, and the same bundle is also loaded by the renderer,
 * where `node:fs` does not exist: a static import of a Node module would
 * break the panel at load time.
 *
 * Only GET requests are made. The reader never writes to the Core.
 */

import type { StatusAdapter, StatusPayload, StatusProject } from "./view-model.js";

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

/** The endpoint of the running Core, with the local control token. */
export interface CoreEndpoint {
  baseUrl: string;
  token: string;
  storeId: string;
  executionEpoch: string;
  runDir: string;
}

/** The headers of a control API request. */
function headers(endpoint: CoreEndpoint): Record<string, string> {
  return {
    authorization: `Bearer ${endpoint.token}`,
    accept: "application/json",
    "x-maef-api-version": API_VERSION,
  };
}

/**
 * Combine the caller's signal with a deadline.
 *
 * The deadline always applies; the caller's signal cancels the request when
 * the window goes away.
 */
function withDeadline(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const deadline = AbortSignal.timeout(timeoutMs);
  if (!signal) return deadline;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([signal, deadline]);
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  deadline.addEventListener("abort", () => controller.abort(deadline.reason), { once: true });
  return controller.signal;
}

/**
 * One GET request against the control API.
 *
 * The error of a failed request is the error the Core recorded; a message
 * never carries the control token.
 */
export async function request<T>(
  endpoint: CoreEndpoint,
  path: string,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${endpoint.baseUrl}${path}`, {
      method: "GET",
      headers: headers(endpoint),
      signal: withDeadline(options?.signal, options?.timeoutMs ?? 15_000),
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
export async function listProjects(
  endpoint: CoreEndpoint,
  options?: { signal?: AbortSignal },
): Promise<StatusProject[]> {
  const projects = await request<{ projects: StatusProject[] }>(endpoint, "/v1/projects", options);
  return projects.projects ?? [];
}

/**
 * Read the status of one project.
 *
 * The reader checks that the Core it talks to is the one the discovery
 * record describes: a stale record must not be shown as the current state.
 * The identity check runs before any project query.
 */
export async function fetchStatus(
  endpoint: CoreEndpoint,
  projectId: string,
  options?: { operationId?: string; signal?: AbortSignal },
): Promise<StatusPayload> {
  const info = await request<{
    api_version: string;
    storeId: string;
    executionEpoch: string;
    adapter?: StatusAdapter;
  }>(endpoint, "/v1/info", { signal: options?.signal });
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
  const projects = await request<{ projects: StatusPayload["project"][] }>(
    endpoint,
    "/v1/projects",
    { signal: options?.signal },
  );
  const project = projects.projects?.find((entry) => entry?.projectId === projectId) ?? null;
  const path = options?.operationId
    ? `/v1/projects/${encodeURIComponent(projectId)}/initializations/${encodeURIComponent(options.operationId)}`
    : `/v1/projects/${encodeURIComponent(projectId)}/initializations/`;
  const query = await request<{ operation: StatusPayload["operation"]; binding: StatusPayload["binding"] }>(
    endpoint,
    path,
    { signal: options?.signal },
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
