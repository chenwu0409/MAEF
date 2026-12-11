/**
 * The discovery record of the running MAEF Core.
 *
 * This module uses no Node built-in: the desktop plugin reads the record in
 * the main process, where the file access is injected, so the same module can
 * be loaded by the renderer without pulling `node:fs` into the bundle.
 *
 * The control token lives only in the process that reads the token file. It
 * never travels to a window.
 */

import type { CoreEndpoint } from "./core-http.js";

/** The fields this reader needs from the discovery record. */
export interface DiscoveryRecord {
  storeId?: string;
  executionEpoch?: string;
  host?: string;
  port?: number;
  tokenFile?: string;
}

/** Join a directory and a file name with a separator both accept. */
export function joinPath(base: string, name: string): string {
  const trimmed = base.replace(/[\\/]+$/, "");
  return `${trimmed}/${name}`;
}

/**
 * The environment of the machine, read defensively.
 *
 * The renderer has no `process.env`: the function answers nothing instead of
 * throwing, so that the same module can be loaded by the window.
 */
function environmentOf(): Record<string, string | undefined> | undefined {
  if (typeof process === "undefined") return undefined;
  return (process as { env?: Record<string, string | undefined> }).env ?? undefined;
}

/**
 * The MAEF directory of this machine, as the CLI uses it.
 *
 * This is the place of the state that a human wrote down: the scope file of
 * the desktop panel lives here. It is **not** the data root of a release
 * package: a package that names a data root keeps its own state under that
 * root, and the run directory of the Core follows it (see
 * {@link defaultRunDir}).
 */
export function defaultMaefDir(): string {
  const env = environmentOf();
  const home = env?.USERPROFILE ?? env?.HOME ?? ".";
  return joinPath(home, ".maef");
}

/**
 * The data root of MAEF, as the fixed entries of a release package use it.
 *
 * A package names its data root in `MAEF_HOME`; without that name the
 * convention of the machine is used and nothing else changes.
 */
export function defaultDataHome(): string {
  const env = environmentOf();
  const named = env?.MAEF_HOME?.trim();
  if (named !== undefined && named !== "") return named;
  return defaultMaefDir();
}

/**
 * The run directory of the Core, as the CLI uses it.
 *
 * This is the **same** place the Core writes its discovery record and its
 * token, and it is the same rule the fixed entries of a release package use
 * (`MAEF_HOME/core/run`). The desktop panel therefore reads the record of
 * the Core that is running and not the record of an older session that a
 * different convention left behind (`R-FIX-197`).
 */
export function defaultRunDir(): string {
  const env = environmentOf();
  const named = env?.MAEF_HOME?.trim();
  if (named !== undefined && named !== "") return joinPath(joinPath(named, "core"), "run");
  return joinPath(defaultMaefDir(), "run");
}

/**
 * The file that grants the desktop panel access to projects.
 *
 * The grant is written by a human, never by the panel and never by a window:
 * the panel reads it in the main process and refuses every project that is
 * not listed. A missing or unreadable file grants nothing.
 */
export function panelScopePath(maefDir?: string): string {
  return joinPath(maefDir ?? defaultMaefDir(), "panel-scope.json");
}

/** The projects a human granted to the desktop panel. */
export interface PanelScope {
  readonly projects: readonly string[];
}

/** The shape of one project id in a panel scope file. */
const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Parse the panel scope file.
 *
 * A file that is not a scope grants nothing: the scope is a permission, and
 * a permission that cannot be read is not a permission.
 *
 * The whole file is validated, not only the entries that look usable. One
 * illegal entry refuses the entire grant: a scope that mixes a real project
 * id with a null, a number or an empty string is a broken permission file,
 * and a broken permission file grants nothing at all. Keeping the readable
 * part of a broken file would grant more than the human wrote down.
 */
export function parsePanelScope(raw: string | null): PanelScope | null {
  if (raw === null || raw.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const projects = (parsed as { projects?: unknown }).projects;
  if (!Array.isArray(projects)) return null;
  const ids: string[] = [];
  for (const value of projects) {
    if (typeof value !== "string") return null;
    if (!PROJECT_ID_PATTERN.test(value)) return null;
    ids.push(value);
  }
  return { projects: ids };
}

/**
 * Parse the discovery record.
 *
 * A record that does not describe a loopback Core with an identity is not a
 * discovery record: it is refused instead of guessed.
 */
export function parseDiscovery(raw: string | null): DiscoveryRecord | null {
  if (raw === null || raw.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as DiscoveryRecord;
  if (typeof record.storeId !== "string" || typeof record.executionEpoch !== "string") return null;
  if (record.host !== "127.0.0.1" || typeof record.port !== "number") return null;
  if (!Number.isInteger(record.port) || record.port < 1 || record.port > 65535) return null;
  return record;
}

/**
 * Build the endpoint of the running Core.
 *
 * The token is required: a Core without a readable token file is not
 * reachable, and the reader fails closed instead of retrying without it.
 */
export function parseCoreEndpoint(
  discovery: DiscoveryRecord | null,
  token: string | null,
  runDir: string,
): CoreEndpoint | null {
  if (!discovery) return null;
  if (token === null || token.trim() === "") return null;
  return {
    baseUrl: `http://${discovery.host}:${discovery.port}`,
    token: token.trim(),
    storeId: discovery.storeId as string,
    executionEpoch: discovery.executionEpoch as string,
    runDir,
  };
}

/** The path of the token file of a discovery record. */
export function tokenFilePath(discovery: DiscoveryRecord, runDir: string): string {
  return discovery.tokenFile ?? joinPath(runDir, "core.token");
}

/**
 * Read the endpoint of the running Core with an injected file access.
 *
 * The injected reader is the only thing that touches the file system, so the
 * caller decides which process reads the record.
 */
export async function readCoreEndpointFrom(
  readTextFile: (path: string) => Promise<string | null>,
  options?: { runDir?: string },
): Promise<CoreEndpoint | null> {
  const runDir = options?.runDir ?? defaultRunDir();
  const raw = await readTextFile(joinPath(runDir, "core.json"));
  const discovery = parseDiscovery(raw);
  if (!discovery) return null;
  const token = await readTextFile(tokenFilePath(discovery, runDir));
  return parseCoreEndpoint(discovery, token, runDir);
}
