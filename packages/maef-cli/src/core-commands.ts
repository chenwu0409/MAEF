import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  discoveryPaths,
  MaefError,
  readDiscovery,
  startCore,
  type DiscoveryPaths,
} from "@maef/core";
import { OpenCodeAdapter } from "@maef/adapter-opencode";
import { CoreClient, resolveCore, readNativeRuntimeConfig } from "./client.js";

export interface CoreCommandOptions {
  /** Directory holding the SQLite store. */
  dataDir: string;
  /** Run directory for discovery + token. */
  runDir?: string;
  /** Restrict registered project roots to this area. */
  allowedRoot?: string;
  host?: string;
  port?: number;
}

export interface CoreStartResult {
  baseUrl: string;
  storeId: string;
  executionEpoch: string;
  port: number;
  stop: () => Promise<void>;
}

/**
 * Start the Core in this process.
 *
 * The CLI process itself hosts the Core, so `maef core start` must be run as a
 * long-lived command. The Core survives CLI command exit; only an explicit
 * `maef core stop` stops it.
 */
export async function startCoreCommand(options: CoreCommandOptions): Promise<CoreStartResult> {
  mkdirSync(options.dataDir, { recursive: true });
  const storeFile = join(options.dataDir, "maef-core.db");
  const runtime = readNativeRuntimeConfig();
  const adapter = new OpenCodeAdapter({ baseUrl: runtime.baseUrl, password: runtime.password });
  const probe = await adapter.probe();
  if (!probe.ok) {
    throw new MaefError(
      "CAPABILITY_UNAVAILABLE",
      `native OpenCode runtime is not reachable: ${probe.detail ?? "unknown"}`,
      { baseUrl: runtime.baseUrl },
    );
  }
  const started = await startCore({
    storeFile,
    adapter,
    ...(options.runDir ? { runDir: options.runDir } : {}),
    ...(options.allowedRoot ? { allowedRoot: resolve(options.allowedRoot) } : {}),
    ...(options.host ? { host: options.host } : {}),
    ...(options.port !== undefined ? { port: options.port } : {}),
  });
  const info = started.core.info();
  return {
    baseUrl: `http://127.0.0.1:${readDiscovery(started.paths)!.port}`,
    storeId: info.storeId,
    executionEpoch: info.executionEpoch,
    port: started.paths ? Number(readDiscovery(started.paths)?.port ?? 0) : 0,
    stop: started.stop,
  };
}

/**
 * Stop a running Core.
 *
 * Only a Core whose discovery record matches this store is stopped, and the
 * user's OpenCode shared service is never touched.
 */
export async function stopCoreCommand(options: { runDir?: string }): Promise<{ stopped: boolean; reason: string }> {
  const paths: DiscoveryPaths = discoveryPaths(options.runDir);
  const discovery = readDiscovery(paths);
  if (!discovery) return { stopped: false, reason: "no Core discovery record found" };
  try {
    const client = new CoreClient(resolveCore(options));
    await client.call("POST", "/v1/stop", { store_id: discovery.storeId, execution_epoch: discovery.executionEpoch });
    return { stopped: true, reason: "authenticated stop accepted by the verified Core" };
  } catch (error) {
    return { stopped: false, reason: `could not reach Core: ${(error as Error).message}` };
  }
}

/**
 * Default data directory for the Core store.
 *
 * The data root of MAEF decides where this is, for the same reason as the
 * run directory: the fixed entries of a release package and the full
 * command line of that package have to look at one place, not at two.
 *
 * The store is the state of the machine, so it lives under `core/` of that
 * data root.
 */
export function defaultDataDir(): string {
  const dataHome = process.env.MAEF_HOME?.trim();
  if (dataHome !== undefined && dataHome !== "") return join(dataHome, "core", "data");
  const home = process.env.USERPROFILE ?? process.env.HOME ?? ".";
  return join(home, ".maef", "data");
}

export function defaultStoreFile(): string {
  return join(defaultDataDir(), "maef-core.db");
}

export function dataDirFor(dataDir: string | undefined): string {
  return dataDir ? resolve(dataDir) : defaultDataDir();
}

export function runDirFor(runDir: string | undefined): string {
  return runDir ? resolve(runDir) : discoveryPaths().runDir;
}

export function ensureParent(path: string): void {
  mkdirSync(dirname(path), { recursive: true });
}
