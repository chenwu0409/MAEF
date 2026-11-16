import { createEffect, createSignal, For, Show } from "solid-js";
import { Command, MenuItem, Panel, Plugin, Slot } from "@opencode/plugin/gui";
import { buildStatusView } from "../../../packages/maef-gui/src/view-model";
import { renderStatusView } from "../../../packages/maef-gui/src/render";
import { fetchStatus, listProjects, readCoreEndpoint } from "../../../packages/maef-gui/src/reader";

/**
 * The MAEF team panel.
 *
 * It shows the state of the MAEF team of the current project: the project and
 * the mode, the session binding of the ordinary agent or of the three roles,
 * the initialization, recovery, pending reconciliation and error states.
 *
 * The panel is read-only. It never writes to the Core, never creates a
 * session, never dispatches a task and never starts a Core. Everything it
 * shows comes from the same payloads and the same renderer the CLI uses, so
 * the panel and `maef status --format text` cannot drift apart.
 */

function normalizePath(value: string | undefined): string {
  return (value ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export default Plugin.define({
  i18n: {
    en: {
      title: "MAEF team",
    },
  },
  setup(ctx) {
    const [text, setText] = createSignal<string>("loading...");
    const [status, setStatus] = createSignal<"loading" | "ready" | "error">("loading");
    const [detail, setDetail] = createSignal<string>("");
    const [projects, setProjects] = createSignal<{ name: string; root: string }[]>([]);
    const [refreshing, setRefreshing] = createSignal(false);
    const [refreshedAt, setRefreshedAt] = createSignal<number | null>(null);

    async function refresh() {
      setRefreshing(true);
      setStatus("loading");
      setDetail("");
      try {
        const endpoint = readCoreEndpoint();
        if (!endpoint) {
          setStatus("error");
          setText("no running MAEF Core");
          setDetail("start the Core with `maef core start`, then refresh");
          setProjects([]);
          return;
        }
        const registered = await listProjects(endpoint);
        setProjects(registered.map((entry) => ({ name: entry.name, root: entry.root })));
        const directory = normalizePath(ctx.sessions.current()?.directory);
        const project = registered.find((entry) => normalizePath(entry.root) === directory) ?? null;
        if (!project) {
          setStatus("error");
          setText("this directory is not a registered MAEF project");
          setDetail("register it with `maef register --root <path>`");
          return;
        }
        const payload = await fetchStatus(endpoint, project.projectId);
        const view = buildStatusView(payload);
        setText(renderStatusView(view).trimEnd());
        setStatus("ready");
        setRefreshedAt(Date.now());
      } catch (error) {
        setStatus("error");
        setText("the MAEF Core could not be read");
        setDetail(String((error as Error | undefined)?.message ?? error));
      } finally {
        setRefreshing(false);
      }
    }

    createEffect(() => {
      void refresh();
    });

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

    ctx.add(Slot, {
      at: "session.header",
      order: 10,
      render: () => (
        <Show when={status() === "ready"}>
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
      id: "main",
      get title() {
        return ctx.t("title");
      },
      closable: "compact" as const,
      fallback: true,
    };

    ctx.add(Panel, {
      id: "main",
      region: "side",
      list: (input) => (input.open.includes("main") ? [tab] : []),
      render: () => (
        <div style={{ padding: "12px", "font-size": "13px" }}>
          <h3 style={{ margin: "0 0 8px 0" }}>{ctx.t("title")}</h3>
          <p style={{ margin: "0 0 8px 0", color: "#666" }}>
            Read-only view of the MAEF Core. The panel hosts no Core and writes
            nothing: it shows the same facts as `maef status --format text`.
          </p>
          <button
            onClick={() => void refresh()}
            disabled={refreshing()}
            style={{ margin: "0 0 12px 0" }}
          >
            {refreshing() ? "Refreshing..." : "Refresh"}
          </button>
          <Show when={detail()}>
            <p style={{ color: "#b45309", "white-space": "pre-wrap" }}>{detail()}</p>
          </Show>
          <Show when={status() === "ready"}>
            <pre
              style={{
                margin: "0",
                "font-family": "monospace",
                "white-space": "pre-wrap",
                "font-size": "12px",
              }}
            >
              {text()}
            </pre>
          </Show>
          <Show when={projects().length > 0 && status() !== "ready"}>
            <p style={{ margin: "12px 0 0 0" }}>Registered projects:</p>
            <ul style={{ margin: "4px 0 0 0", "padding-left": "18px" }}>
              <For each={projects()}>
                {(project) => (
                  <li>
                    {project.name} — {project.root}
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <p style={{ margin: "12px 0 0 0", color: "#666" }}>
            {refreshedAt()
              ? `Last refresh: ${new Date(refreshedAt()!).toLocaleString()}`
              : "Not refreshed yet."}
          </p>
        </div>
      ),
    });
  },
});
