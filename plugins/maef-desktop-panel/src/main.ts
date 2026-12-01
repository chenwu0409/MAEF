import type { MainContext } from "@opencode/plugin/gui/main";
import { createTeamIpc } from "./contract";
import { createProgressMethod, createProgressRoundsMethod, createTeamStatusMethod } from "./bridge";
import { createCoreAccess } from "./core-access";
import { createProgressReader } from "./progress-read";
import { readDirectoryEntries, readTextFile, realpath } from "./node-fs";

/**
 * The main-process half of the panel.
 *
 * This is the only place that knows the Core: it reads the discovery record
 * and the control token, it asks the app's own server for the directory of a
 * session, and it answers the window over the Ipc. The window never imports
 * this module.
 *
 * The app's own server is the host's `sidecar` endpoint. The window cannot
 * choose it, and the project that may be shown is decided by the grant a
 * human wrote, not by the request.
 */
export function provideTeamStatus(ctx: MainContext): void {
  const ipc = createTeamIpc(ctx.id);
  const access = createCoreAccess({
    readTextFile,
    realpath,
    nativeServer: () => {
      const endpoint = ctx.serverEndpoints.get("sidecar");
      if (!endpoint) return undefined;
      return { url: endpoint.url, headers: endpoint.headers };
    },
  });
  const status = createTeamStatusMethod({
    isKnownWindow: (windowId) => ctx.windows.get(windowId) !== undefined,
    access,
  });
  // The progress board of the work loop reads one file below the root of
  // the granted project. It never opens the ledger of the work loop and
  // never talks to the host of the work loop.
  const progressReader = createProgressReader({ readTextFile, readDirectoryEntries });
  const progress = createProgressMethod({
    isKnownWindow: (windowId) => ctx.windows.get(windowId) !== undefined,
    access,
    progress: progressReader,
  });
  // The list of the rounds is the second question of the window: it names
  // a session and gets the ids of the rounds of that project back. It
  // never gets a path.
  const rounds = createProgressRoundsMethod({
    isKnownWindow: (windowId) => ctx.windows.get(windowId) !== undefined,
    access,
    progress: progressReader,
  });
  ctx.provide(ipc, { status, progress, rounds });
}
