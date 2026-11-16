import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Core } from "./core.js";
import { ControlApi } from "./http.js";
import { CoreStore } from "./store.js";
import {
  CoreInstanceLock,
  discoveryPaths,
  removeDiscovery,
  writeDiscovery,
  writeToken,
  type DiscoveryPaths,
} from "./runtime.js";
import { newToken, nowIso } from "./util.js";
import type { SessionAdapter } from "./types.js";

export interface StartCoreOptions {
  storeFile: string;
  adapter: SessionAdapter;
  runDir?: string;
  host?: string;
  port?: number;
  /** Restrict registered project roots to this area. */
  allowedRoot?: string;
}

/**
 * Start the independent MAEF Core process.
 *
 * Only one Core may own a given store: the instance lock prevents a second
 * writer. The process keeps running after the CLI (or Desktop) exits.
 */
export async function startCore(options: StartCoreOptions): Promise<{
  core: Core;
  api: ControlApi;
  lock: CoreInstanceLock;
  paths: DiscoveryPaths;
  stop: () => Promise<void>;
}> {
  const paths = discoveryPaths(options.runDir);
  mkdirSync(paths.runDir, { recursive: true });
  const lockPath = join(paths.runDir, "core.lock");
  const lock = CoreInstanceLock.tryAcquire(lockPath);
  if (!lock) {
    throw new Error(
      `another MAEF Core already owns ${options.storeFile}; stop it first (maef core stop)`,
    );
  }

  const store = new CoreStore(options.storeFile);
  const identity = store.storeIdentity();
  const executionEpoch = `epoch_${Date.now().toString(36)}_${process.pid.toString(36)}`;
  store.startEpoch(executionEpoch, process.pid);

  const core = new Core({
    store,
    adapter: options.adapter,
    executionEpoch,
    ...(options.allowedRoot ? { allowedRoot: options.allowedRoot } : {}),
  });

  const token = newToken();
  const api = new ControlApi({ core, token });
  const address = await api.listen(options.host ?? "127.0.0.1", options.port ?? 0);

  writeToken(paths, token);
  writeDiscovery(paths, {
    storeId: identity.storeId,
    executionEpoch,
    host: address.host,
    port: address.port,
    pid: process.pid,
    startedAt: nowIso(),
    schemaVersion: store.schemaVersion(),
  });

  const stop = async () => {
    await api.close();
    store.close();
    removeDiscovery(paths);
    lock.dispose();
  };

  return { core, api, lock, paths, stop };
}
