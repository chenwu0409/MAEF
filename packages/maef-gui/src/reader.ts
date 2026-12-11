/**
 * A read-only client of the running MAEF Core.
 *
 * The GUI never hosts a Core and never writes to it: it reads the discovery
 * record of the running Core and calls the control API with GET requests
 * only. This module is the Node-side entry of that reader: it reads the
 * discovery record and the token file with `node:fs`.
 *
 * The desktop plugin does not use this module in its window. It reads the
 * record in the main process with the injected reader of `discovery.ts` and
 * calls the same HTTP half (`core-http.ts`).
 */

import { existsSync, readFileSync } from "node:fs";
import {
  buildStatusView,
  type StatusPayload,
  type TeamStatusView,
} from "./view-model.js";
import {
  fetchStatus,
  GuiError,
  type CoreEndpoint,
} from "./core-http.js";
import {
  defaultRunDir,
  joinPath,
  parseCoreEndpoint,
  parseDiscovery,
  tokenFilePath,
} from "./discovery.js";

// The HTTP half and the discovery half are re-exported by the package index;
// they are not repeated here, so the package has one name for each of them.

/**
 * Resolve the running Core.
 *
 * Returns null when no Core runs: the caller then shows an explicit "no
 * Core" state instead of an empty team.
 */
export function readCoreEndpoint(options?: { runDir?: string }): CoreEndpoint | null {
  const runDir = options?.runDir ?? defaultRunDir();
  const discoveryFile = joinPath(runDir, "core.json");
  if (!existsSync(discoveryFile)) return null;
  let raw: string;
  try {
    raw = readFileSync(discoveryFile, "utf8");
  } catch {
    return null;
  }
  const discovery = parseDiscovery(raw);
  if (!discovery) return null;
  const tokenFile = tokenFilePath(discovery, runDir);
  if (!existsSync(tokenFile)) return null;
  let token: string;
  try {
    token = readFileSync(tokenFile, "utf8");
  } catch {
    return null;
  }
  return parseCoreEndpoint(discovery, token, runDir);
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
  const payload: StatusPayload = await fetchStatus(endpoint, options.projectId, {
    operationId: options.operationId,
  });
  return buildStatusView(payload);
}
