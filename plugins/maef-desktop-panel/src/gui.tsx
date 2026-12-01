import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { Command, MenuItem, Panel, Plugin, Slot } from "@opencode/plugin/gui";
import { createTeamIpc } from "./contract";
import { provideTeamStatus } from "./main";
import { createPanelController, createProgressPanelController } from "./panel-controller";
import { TeamFullScreen, TeamPanel } from "./panel";

/**
 * The MAEF team panel.
 *
 * It shows the state of the MAEF team of the project of the current session:
 * the project and the mode, the session binding of the ordinary agent or of
 * the three roles, the initialization, recovery, pending reconciliation and
 * error states.
 *
 * The panel is read-only. It never writes to the Core, never creates a
 * session, never dispatches a task and never starts a Core.
 *
 * The window holds no credential. The discovery record, the control token
 * and every HTTP request live in the main process; the window asks one
 * question over the Ipc and receives the redacted status of one project.
 *
 * The board of the work loop is read-only in the same way: the window asks
 * for the board of the session of the current route and receives the
 * **rendered** text of the progress snapshot of the project of that
 * session. It may not name a path, it may not choose a project and it never
 * writes anything.
 *
 * The board is read again every two seconds: the poll re-reads the one file
 * of the snapshot and redraws the board. The poll writes nothing, and the
 * button of the panel stays there for a human who wants the board right
 * now.
 *
 * The panel may be seen **full screen**. There are two ways to it, and both
 * of them are here:
 *
 *   - the **full-screen view**: a layer the plugin draws itself over the
 *     window, with the **same** `TeamPanel` component in it, the same
 *     state and the same poll. It closes with its own button, with Escape
 *     and with the handle of the dialog; the side panel is not touched by
 *     it and keeps working when the layer closes;
 *   - the **wider side region**: the panel asks for a side region of its
 *     own and the action "放大侧栏" stores the width of the window with
 *     `ctx.layout.side.resize`. The host keeps the conversation at its
 *     minimum width, so this is not a true full screen.
 *
 * Neither of the two ways adds a poll, an Ipc method or a request to the
 * main process: the full-screen view shows the same board of the same
 * poll as the side panel.
 */

/**
 * The id of the panel of this plugin; the key of the host is
 * `${ctx.id}:main` and the width of the side region belongs to it.
 */
const PANEL_ID = "main";

/**
 * The width of the side region of the panel, in CSS pixels.
 *
 * The host gives the side region the width of the panel while one of the
 * panel's tabs shows, and it keeps the conversation at its minimum width.
 * The action "放大侧栏" stores a wider width for the same panel.
 */
const SIDE_REGION_WIDTH = 520;

/**
 * The width the conversation keeps at its minimum, in CSS pixels.
 *
 * The width of the window is not known to the plugin: it is read from the
 * window of the app when the action runs. The host clamps the width that
 * is stored, so the number here is an estimate and not a promise.
 */
const CONVERSATION_MIN_WIDTH = 360;

export default Plugin.define({
  i18n: {
    en: {
      title: "MAEF team",
      fullscreen: "MAEF panel full screen",
      wide: "MAEF panel wide",
    },
    zh: {
      // The name of the panel is the name of the web panel: the same words
      // for a human that opens the panel in either place.
      title: "MAEF 实时面板",
      fullscreen: "MAEF 面板全屏查看",
      wide: "MAEF 面板放大侧栏",
    },
  },
  main(ctx) {
    provideTeamStatus(ctx);
  },
  setup(ctx) {
    const ipc = createTeamIpc(ctx.id);
    const client = ctx.main(ipc);
    const controller = createPanelController({
      client: {
        status: (input, options) => client.status(input, options),
      },
      signal: ctx.signal,
    });

    const [state, setState] = createSignal(controller.state());
    const [refreshing, setRefreshing] = createSignal(false);
    const unsubscribe = controller.subscribe((next) => setState(next));

    // The board of the work loop is read-only and it asks the same question
    // as the team status: the session of the current route. The window names
    // a session and nothing else.
    const progressController = createProgressPanelController({
      client: {
        progress: (input, options) => client.progress(input, options),
        // The list of the rounds is what the choice of the round in the bar
        // shows; the window asks for it by the session of the current route
        // and never by a path.
        rounds: (input, options) => client.rounds(input, options),
      },
      signal: ctx.signal,
    });
    const [progress, setProgress] = createSignal(progressController.state());
    const unsubscribeProgress = progressController.subscribe((next) => setProgress(next));

    // The board of the work loop is read again every two seconds: the
    // panel re-reads the **one** file of the snapshot and redraws it. The
    // poll writes nothing at all — it reads one file and asks the runtime
    // nothing. The button of the panel does the same thing when a human
    // asks for it.
    const poll = setInterval(() => {
      void progressController.refresh({ quiet: true });
    }, 2000);

    onCleanup(() => {
      clearInterval(poll);
      unsubscribe();
      controller.dispose();
      unsubscribeProgress();
      progressController.dispose();
    });

    // The session of the current route is read synchronously, before any
    // request: a reply belongs to the project it was asked for. The window
    // names a session, never a directory. The main process decides which
    // project that session may show.
    createEffect(() => {
      const sessionID = ctx.sessions.current()?.id ?? null;
      controller.sync(sessionID);
      progressController.sync(sessionID);
    });

    /**
     * Opens the full-screen view of the panel.
     *
     * The view is a layer the plugin draws itself: the **same** `TeamPanel`
     * component, the same state and the same poll as the panel of the
     * side region. The side region is not touched by it and keeps working
     * when the layer closes.
     */
    function openFullScreen(): void {
      ctx.dialogs.open(
        (dialog) => (
          <TeamFullScreen
            state={state}
            onRefresh={() => void refresh()}
            refreshing={refreshing()}
            progress={progress}
            onSelectRound={(runId) => progressController.selectRound(runId)}
            onClose={() => dialog.close()}
          />
        ),
        { replace: true },
      );
    }

    async function refresh(): Promise<void> {
      setRefreshing(true);
      try {
        await controller.refresh();
        await progressController.refresh();
      } finally {
        setRefreshing(false);
      }
    }

    function fullSideWidth(): number {
      const viewport = typeof window === "undefined" ? 0 : window.innerWidth;
      return Math.max(SIDE_REGION_WIDTH, Math.round(viewport) - CONVERSATION_MIN_WIDTH);
    }

    /**
     * Widens the side region of the panel to the width of the window.
     *
     * This is not a true full screen: the host keeps the conversation at
     * its minimum width and gives the side region the rest. The width is
     * stored for the panel of this plugin, so it stays until the user
     * drags the border.
     */
    function widenSideRegion(): void {
      const session = ctx.sessions.current();
      if (!session) return;
      ctx.layout.open(ctx.id + ":" + PANEL_ID, session);
      ctx.layout.side.resize(PANEL_ID, fullSideWidth());
    }

    ctx.add(Command, (): Command => ({
      id: "maef-team",
      title: ctx.t("title"),
      keywords: "maef team status roles",
      group: "MAEF",
      section: "session",
      run: () => {
        const session = ctx.sessions.current();
        if (session) ctx.layout.toggle(`${ctx.id}:main`, session);
      },
    }));

    ctx.add(Command, (): Command => ({
      id: "maef-team-fullscreen",
      title: ctx.t("fullscreen"),
      keywords: "maef team fullscreen panel",
      group: "MAEF",
      section: "session",
      run: () => {
        openFullScreen();
      },
    }));

    ctx.add(Command, (): Command => ({
      id: "maef-team-wide",
      title: ctx.t("wide"),
      keywords: "maef team wide panel width",
      group: "MAEF",
      section: "session",
      run: () => {
        widenSideRegion();
      },
    }));

    ctx.add(MenuItem, (): MenuItem => {
      const session = ctx.sessions.current();
      return {
        menu: "session.panel",
        id: "maef-team",
        title: ctx.t("title"),
        icon: "status",
        primary: true,
        opened: !!session && ctx.layout.state(`${ctx.id}:main`, session) !== "closed",
        run: () => {
          const session = ctx.sessions.current();
          if (session) ctx.layout.open(`${ctx.id}:main`, session);
        },
      };
    });

    ctx.add(MenuItem, (): MenuItem => ({
      menu: "session.panel",
      id: "maef-team-fullscreen",
      title: ctx.t("fullscreen"),
      icon: "status",
      run: () => {
        openFullScreen();
      },
    }));

    ctx.add(Slot, {
      at: "session.header",
      order: 10,
      render: () => (
        <Show when={state().status === "ready"}>
          <button
            onClick={() => {
              const session = ctx.sessions.current();
              if (session) ctx.layout.toggle(`${ctx.id}:main`, session);
            }}
            style={{ "margin-left": "8px" }}
          >
            MAEF team
          </button>
        </Show>
      ),
    });

    const tab = {
      id: PANEL_ID,
      get title() {
        return ctx.t("title");
      },
      closable: "compact" as const,
      fallback: true,
    };

    ctx.add(Panel, {
      id: PANEL_ID,
      region: "side",
      // The side region takes the width of the panel: the host keeps the
      // conversation at its minimum width and gives the region the rest of
      // the window. The action "放大侧栏" stores a wider width for the same
      // panel, and the drag of the user replaces it.
      width: SIDE_REGION_WIDTH,
      list: (input) => (input.open.includes(PANEL_ID) ? [tab] : []),
      render: () => (
        <div
          style={{
            background: "#0f1216",
            color: "#dfe4ea",
            height: "100%",
            "box-sizing": "border-box",
            overflow: "hidden",
          }}
        >
          <TeamPanel
            state={state}
            onRefresh={() => void refresh()}
            refreshing={refreshing()}
            progress={progress}
            onSelectRound={(runId) => progressController.selectRound(runId)}
            onFullScreen={openFullScreen}
            onWiden={widenSideRegion}
          />
        </div>
      ),
    });
  },
});
