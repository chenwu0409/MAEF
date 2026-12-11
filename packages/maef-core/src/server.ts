import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { canonicalize, Core } from "./core.js";
import { ControlApi } from "./http.js";
import { CoreStore } from "./store.js";
import {
  CoreInstanceLock,
  discoveryPaths,
  removeDiscovery,
  writeDiscovery,
  writeToken,
  restrictPermissions,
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
  restrictPermissions(paths.runDir);
  const runLock = CoreInstanceLock.tryAcquire(join(paths.runDir, "discovery-lock.sqlite"));
  if (!runLock) throw new Error("another Core owns this discovery directory");
  let lock: CoreInstanceLock | null;
  try {
    mkdirSync(join(options.storeFile, ".."), { recursive: true });
    lock = CoreInstanceLock.tryAcquire(`${canonicalize(options.storeFile)}.core-lock.sqlite`);
  } catch (error) {
    runLock.dispose();
    throw error;
  }
  if (!lock) {
    runLock.dispose();
    throw new Error(
      `another MAEF Core already owns ${options.storeFile}; stop it first (maef core stop)`,
    );
  }

  let store: CoreStore | undefined;
  let api: ControlApi | undefined;
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      await api?.close();
      store?.close();
      removeDiscovery(paths);
    } finally {
      lock.dispose();
      runLock.dispose();
    }
  };
  try {
  store = new CoreStore(options.storeFile);
  const identity = store.storeIdentity();
  const executionEpoch = `epoch_${Date.now().toString(36)}_${process.pid.toString(36)}`;
  store.startEpoch(executionEpoch, process.pid);

  const core = new Core({
    store,
    adapter: options.adapter,
    executionEpoch,
    ...(options.allowedRoot ? { allowedRoot: options.allowedRoot } : {}),
  });

  // Recover operations left in flight by a previous (crashed) Core process.
  core.recoverStaleOperations();

  const token = newToken();
  api = new ControlApi({
    core,
    token,
    onStop: stop,
  });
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

  return { core, api, lock, paths, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
