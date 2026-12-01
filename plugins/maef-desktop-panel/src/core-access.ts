/**
 * The main-process access to the running MAEF Core.
 *
 * The discovery record, the control token and every HTTP request live in the
 * main process. The window receives the rendered status of one project and
 * nothing else: no token, no project list, no other project's facts.
 *
 * The scope of the requests is fixed and small:
 * 1. The window names a session, never a directory and never a project. The
 *    session is read from the app's own OpenCode server, so the directory of
 *    the session is the one the runtime knows, not the one a window claims.
 * 2. `GET /v1/info` verifies that the Core is the one the discovery record
 *    describes. Nothing else is requested when this check fails.
 * 3. `GET /v1/projects` is a metadata query: it maps the directory of the
 *    session to the project the Core registered. The list itself never leaves
 *    the main process.
 * 4. The panel scope, a file a human writes, decides which project may be
 *    shown. A project that is not granted is never read.
 * 5. `GET /v1/projects/<id>/initializations/` reads the team status of that
 *    one project. It is not requested for a directory that is not registered.
 * 6. The progress board reads one file below the root of the granted
 *    project: `<project root>/.maef/work/progress.json`. The ledger of the
 *    work loop is never opened here and the host of the work loop is never
 *    asked; the file is the whole data channel of the board.
 */

import {
  buildStatusView,
  type StatusBinding,
  type StatusOperation,
  type StatusProject,
} from "../../../packages/maef-gui/src/view-model";
import { renderStatusView } from "../../../packages/maef-gui/src/render";
import {
  API_VERSION,
  listProjects,
  request,
  type CoreEndpoint,
} from "../../../packages/maef-gui/src/core-http";
import {
  defaultRunDir,
  joinPath,
  panelScopePath,
  parseCoreEndpoint,
  parseDiscovery,
  parsePanelScope,
  tokenFilePath,
  type DiscoveryRecord,
} from "../../../packages/maef-gui/src/discovery";

export interface TeamStatusProject {
  projectId: string;
  name: string;
  root: string;
}

/** The app's own OpenCode server, as the host describes it. */
export interface NativeServerEndpoint {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

export type CoreAccessResult =
  | { kind: "ready"; text: string; project: TeamStatusProject }
  | { kind: "unregistered"; detail: string }
  | { kind: "unauthorized"; detail: string }
  | { kind: "unavailable"; detail: string };

export interface CoreAccess {
  /**
   * Read the team status of the project of one session.
   *
   * The session decides the directory, the human-granted scope decides the
   * project, and the Core provides the facts.
   */
  readTeamStatusForSession(
    sessionID: string,
    options?: { signal?: AbortSignal },
  ): Promise<CoreAccessResult>;
}

/**
 * The root of the project of one session, when a human granted it.
 *
 * The order is the order of the existing team status: the session decides
 * the directory, the Core decides the project and the grant of a human
 * decides whether the project may be shown. The progress board uses this
 * result and reads the snapshot of that root; it never reads the ledger of
 * the work loop and it never asks the window where to look.
 */
export type ProjectRootResolution =
  | { kind: "granted"; projectId: string; root: string }
  | { kind: "unregistered"; detail: string }
  | { kind: "unauthorized"; detail: string }
  | { kind: "unavailable"; detail: string };

/** The access that may resolve the root of the project of a session. */
export interface ProjectRootAccess {
  resolveProjectRootForSession(
    sessionID: string,
    options?: { signal?: AbortSignal },
  ): Promise<ProjectRootResolution>;
}

/** The access of the main process, with the resolution of the project root. */
export type CoreAccessWithRoots = CoreAccess & ProjectRootAccess;

export interface CoreAccessOptions {
  /** The run directory of the Core. */
  runDir?: string;
  /** The file that grants the panel access to projects. */
  scopePath?: string;
  /** The app's own OpenCode server; undefined when the host does not know it. */
  nativeServer?: () => NativeServerEndpoint | undefined;
  /** Reads a text file; returns null when it does not exist. */
  readTextFile: (path: string) => Promise<string | null>;
  /** The real path of a directory; returns null when it does not exist. */
  realpath: (path: string) => Promise<string | null>;
  /** The deadline of one native session read; the tests shorten it. */
  nativeRequestTimeoutMs?: number;
}

/** The deadline of a native session read when the host names none. */
export const DEFAULT_NATIVE_REQUEST_TIMEOUT_MS = 15_000;

/**
 * A bounded deadline that also honours the caller's cancellation.
 *
 * The deadline covers the whole exchange: the response headers and the
 * response body. A server that accepts the request and then stalls ends as
 * a deadline, never as an endless wait.
 */
export interface Deadline {
  readonly signal: AbortSignal;
  /** Whether the deadline itself fired. */
  readonly timedOut: () => boolean;
  /** Whether the caller cancelled the request. */
  readonly cancelled: () => boolean;
  /** Release the timer and the listener. */
  readonly dispose: () => void;
}

export function withDeadline(timeoutMs: number, callerSignal?: AbortSignal): Deadline {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const unref = (timer as unknown as { unref?: () => void }).unref;
  if (typeof unref === "function") unref.call(timer);
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cancelled: () => !timedOut && (callerSignal?.aborted ?? false),
    dispose: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}

interface CoreInfo {
  api_version: string;
  storeId: string;
  executionEpoch: string;
  adapter?: { name: string; version: string; datastoreIdentity: { status: string; detail?: string } };
}

/** The shape of the session record the app's own server answers with. */
interface NativeSessionRecord {
  id?: string;
  projectID?: string;
  location?: { directory?: string };
}

/** Remove the control token from a text that leaves the main process. */
export function redactToken(text: string, token: string | null): string {
  if (!token || token === "") return text;
  return text.split(token).join("[redacted]");
}

/** The canonical form of a path for the comparison of two real paths. */
function comparable(path: string): string {
  const slashed = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const platform =
    typeof process === "undefined"
      ? ""
      : ((process as { platform?: string }).platform ?? "");
  return platform === "win32" ? slashed.toLowerCase() : slashed;
}

/**
 * Whether a directory is the project root or lies inside it.
 *
 * The comparison runs on real paths, so a symbolic link into another place
 * is not the project root.
 */
export function isInsideProject(root: string, directory: string): boolean {
  const normalizedRoot = comparable(root);
  const normalizedDirectory = comparable(directory);
  return (
    normalizedDirectory === normalizedRoot ||
    normalizedDirectory.startsWith(`${normalizedRoot}/`)
  );
}

/** How a directory maps to the registered projects. */
export type ProjectResolution =
  | { kind: "resolved"; project: StatusProject }
  | { kind: "ambiguous" }
  | { kind: "none" };

/**
 * Find the registered project of a directory.
 *
 * The mapping is the one the Core recorded: the project whose real root
 * contains the real path of the directory. A directory that belongs to no
 * registered project resolves to nothing, and nothing is read for it.
 *
 * The registration order is never used to decide. When one project is
 * registered inside another, the most specific root wins, so a child project
 * is not answered with the team of its parent. Two roots that match the same
 * directory equally are ambiguous, and an ambiguous directory is refused
 * instead of guessed.
 */
export async function resolveProject(
  projects: readonly StatusProject[],
  directory: string,
  realpath: (path: string) => Promise<string | null>,
): Promise<ProjectResolution> {
  const realDirectory = await realpath(directory);
  if (!realDirectory) return { kind: "none" };

  const roots: { project: StatusProject; realRoot: string }[] = [];
  for (const project of projects) {
    if (!project?.root) continue;
    const realRoot = await realpath(project.root);
    if (!realRoot) continue;
    roots.push({ project, realRoot });
  }

  const exact = roots.filter((entry) => comparable(entry.realRoot) === comparable(realDirectory));
  if (exact.length === 1) return { kind: "resolved", project: exact[0]!.project };
  if (exact.length > 1) return { kind: "ambiguous" };

  const candidates = roots.filter(
    (entry) =>
      comparable(entry.realRoot) !== comparable(realDirectory) &&
      isInsideProject(entry.realRoot, realDirectory),
  );
  if (candidates.length === 0) return { kind: "none" };

  const longest = candidates.reduce((max, entry) => Math.max(max, entry.realRoot.length), 0);
  const best = candidates.filter((entry) => entry.realRoot.length === longest);
  if (best.length === 1) return { kind: "resolved", project: best[0]!.project };
  return { kind: "ambiguous" };
}

/** How the directory of a session was found. */
export type SessionResolution =
  | { kind: "found"; directory: string }
  | { kind: "unknown" }
  | { kind: "failed"; detail: string };

/**
 * Read the directory of one session from the app's own OpenCode server.
 *
 * The directory comes from the runtime, not from the request: a window that
 * names a session of another project gets that project's directory, and the
 * scope decides afterwards whether that project may be shown at all.
 */
export async function resolveSessionDirectory(
  sessionId: string,
  server: NativeServerEndpoint,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<SessionResolution> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_NATIVE_REQUEST_TIMEOUT_MS;
  const deadline = withDeadline(timeoutMs, options?.signal);
  try {
    let response: Response;
    try {
      response = await fetch(`${server.url}/api/session/${encodeURIComponent(sessionId)}`, {
        method: "GET",
        headers: { ...server.headers, accept: "application/json" },
        signal: deadline.signal,
      });
    } catch (error) {
      if (deadline.timedOut()) {
        return {
          kind: "failed",
          detail: `the desktop app's own server did not answer within ${timeoutMs} ms`,
        };
      }
      if (deadline.cancelled()) {
        return { kind: "failed", detail: "the request was cancelled" };
      }
      return {
        kind: "failed",
        detail: `the desktop app's own server did not answer: ${String((error as Error | undefined)?.message ?? error)}`,
      };
    }
    if (response.status === 404) return { kind: "unknown" };
    if (!response.ok) {
      return {
        kind: "failed",
        detail: `the desktop app's own server answered with status ${response.status}`,
      };
    }
    let parsed: unknown = null;
    try {
      const text = await response.text();
      parsed = text === "" ? null : JSON.parse(text);
    } catch (error) {
      if (deadline.timedOut()) {
        return {
          kind: "failed",
          detail: `the desktop app's own server stopped answering within ${timeoutMs} ms`,
        };
      }
      if (deadline.cancelled()) {
        return { kind: "failed", detail: "the request was cancelled" };
      }
      return {
        kind: "failed",
        detail: "the desktop app's own server answered with a non-JSON body",
      };
    }
    const record = (parsed as { data?: NativeSessionRecord } | null)?.data;
    const directory = record?.location?.directory;
    if (typeof directory !== "string" || directory.trim() === "") {
      return { kind: "unknown" };
    }
    return { kind: "found", directory };
  } finally {
    deadline.dispose();
  }
}

/**
 * Create the main-process access to the Core.
 *
 * Every dependency that touches the outside is injected, so the behaviour
 * can be tested without a desktop app and without a real Core.
 */
export function createCoreAccess(options: CoreAccessOptions): CoreAccessWithRoots {
  const runDir = options.runDir ?? defaultRunDir();
  const scopePath = options.scopePath ?? panelScopePath();

  async function readEndpoint(): Promise<CoreEndpoint | null> {
    const raw = await options.readTextFile(joinPath(runDir, "core.json"));
    const discovery: DiscoveryRecord | null = parseDiscovery(raw);
    if (!discovery) return null;
    const token = await options.readTextFile(tokenFilePath(discovery, runDir));
    return parseCoreEndpoint(discovery, token, runDir);
  }

  async function readScope(): Promise<readonly string[] | null> {
    const raw = await options.readTextFile(scopePath);
    const scope = parsePanelScope(raw);
    return scope ? scope.projects : null;
  }

  /**
   * Resolve the project of one session and check that a human granted it.
   *
   * The steps are the steps of the team status and they happen in the same
   * order: the session of the app's own server decides the directory, the
   * Core that runs decides the registered project and the grant of a human
   * decides whether the project may be shown at all.
   *
   * Nothing is written here and nothing is asked of the work loop: the
   * progress board reads a file below the root this returns.
   */
  async function resolveAuthorizedProject(
    sessionID: string,
    signal: AbortSignal | undefined,
  ): Promise<
    | { kind: "granted"; endpoint: CoreEndpoint; project: StatusProject; info: CoreInfo }
    | { kind: "unregistered"; detail: string }
    | { kind: "unauthorized"; detail: string }
    | { kind: "unavailable"; detail: string }
  > {
    if (typeof sessionID !== "string" || sessionID.trim() === "") {
      return { kind: "unavailable", detail: "the request names no session" };
    }
    if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(sessionID)) {
      return { kind: "unavailable", detail: "the request names no valid session" };
    }

    const server = options.nativeServer?.();
    if (!server) {
      return {
        kind: "unavailable",
        detail: "the desktop app's own server is not known yet",
      };
    }

    const session = await resolveSessionDirectory(sessionID, server, {
      signal,
      timeoutMs: options.nativeRequestTimeoutMs,
    });
    if (session.kind === "failed") {
      return { kind: "unavailable", detail: session.detail };
    }
    if (session.kind === "unknown") {
      return {
        kind: "unregistered",
        detail: "this session is not one of this app's own sessions",
      };
    }

    const endpoint = await readEndpoint();
    if (!endpoint) {
      return {
        kind: "unavailable",
        detail: "no running MAEF Core was found; start it with `maef core start`",
      };
    }

    let info: CoreInfo;
    try {
      info = await request<CoreInfo>(endpoint, "/v1/info", { signal });
    } catch (error) {
      return {
        kind: "unavailable",
        detail: redactToken(
          `the MAEF Core did not answer: ${String((error as Error | undefined)?.message ?? error)}`,
          endpoint.token,
        ),
      };
    }

    if (info.api_version !== API_VERSION) {
      return {
        kind: "unavailable",
        detail: `the Core uses the control API version ${info.api_version}; this reader knows ${API_VERSION}`,
      };
    }
    if (info.storeId !== endpoint.storeId || info.executionEpoch !== endpoint.executionEpoch) {
      // The record does not belong to the running Core: no project is read.
      return {
        kind: "unavailable",
        detail: "the discovery record does not belong to the running Core",
      };
    }

    let projects: StatusProject[];
    try {
      projects = await listProjects(endpoint, { signal });
    } catch (error) {
      return {
        kind: "unavailable",
        detail: redactToken(
          `the registered projects could not be read: ${String((error as Error | undefined)?.message ?? error)}`,
          endpoint.token,
        ),
      };
    }

    const resolution = await resolveProject(projects, session.directory, options.realpath);
    if (resolution.kind === "none") {
      return {
        kind: "unregistered",
        detail: "the directory of this session is not a registered MAEF project",
      };
    }
    if (resolution.kind === "ambiguous") {
      return {
        kind: "unavailable",
        detail: "more than one registered project matches this directory",
      };
    }
    const project = resolution.project;

    // The grant decides whether this project may be shown. It is written by
    // a human; the window and the panel never write it.
    const granted = await readScope();
    if (granted === null) {
      return {
        kind: "unauthorized",
        detail:
          "the desktop panel is not authorized for any project; a human must grant it in the panel scope file",
      };
    }
    if (!granted.includes(project.projectId)) {
      return {
        kind: "unauthorized",
        detail: "this project is not authorized for the desktop panel",
      };
    }

    return { kind: "granted", endpoint, project, info };
  }

  return {
    async readTeamStatusForSession(sessionID, callOptions) {
      const resolved = await resolveAuthorizedProject(sessionID, callOptions?.signal);
      if (resolved.kind !== "granted") return resolved;
      const { endpoint, project, info } = resolved;

      let query: { operation?: StatusOperation | null; binding?: StatusBinding | null };
      try {
        query = await request<{ operation?: StatusOperation | null; binding?: StatusBinding | null }>(
          endpoint,
          `/v1/projects/${encodeURIComponent(project.projectId)}/initializations/`,
          { signal: callOptions?.signal },
        );
      } catch (error) {
        return {
          kind: "unavailable",
          detail: redactToken(
            `the team status could not be read: ${String((error as Error | undefined)?.message ?? error)}`,
            endpoint.token,
          ),
        };
      }

      const view = buildStatusView({
        project,
        operation: query.operation ?? null,
        binding: query.binding ?? null,
        core: {
          storeId: info.storeId,
          executionEpoch: info.executionEpoch,
          adapter: info.adapter ?? undefined,
        },
      });
      const text = redactToken(renderStatusView(view).trimEnd(), endpoint.token);
      return {
        kind: "ready",
        text,
        project: { projectId: project.projectId, name: project.name, root: project.root },
      };
    },

    async resolveProjectRootForSession(sessionID, callOptions) {
      const resolved = await resolveAuthorizedProject(sessionID, callOptions?.signal);
      if (resolved.kind !== "granted") return resolved;
      return {
        kind: "granted",
        projectId: resolved.project.projectId,
        root: resolved.project.root,
      };
    },
  };
}
