import { CoreClient, resolveCore, type CoreEndpoint } from "./client.js";
import {
  buildStatusView,
  renderStatusView,
  type StatusAdapter,
  type StatusOperation,
  type StatusBinding,
  type StatusProject,
} from "@maef/gui";

export interface CommandOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface CommandContext {
  endpoint?: CoreEndpoint;
  client?: CoreClient;
  runDir?: string;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

/** The output format of a command. */
export type OutputFormat = "json" | "text";

/**
 * CLI commands.
 *
 * All commands talk to the running Core through the control API; the CLI never
 * instantiates its own Core state engine.
 */
export const commands = {
  async info(context: CommandContext): Promise<CommandOutput> {
    const { client, out } = await prepare(context);
    const info = await client.call<Record<string, unknown>>("GET", "/v1/info");
    out(JSON.stringify(info, null, 2));
    return { exitCode: 0, stdout: "", stderr: "" };
  },

  async register(
    context: CommandContext,
    args: { root: string; name?: string },
  ): Promise<CommandOutput> {
    const { client, out } = await prepare(context);
    const response = await client.call<{ project: { projectId: string; root: string; name: string } }>(
      "POST",
      "/v1/projects",
      { root: args.root, ...(args.name ? { name: args.name } : {}) },
    );
    out(JSON.stringify(response.project, null, 2));
    return { exitCode: 0, stdout: "", stderr: "" };
  },

  async initialize(
    context: CommandContext,
    args: { projectId: string; mode: "simple" | "team"; clientRequestId: string },
  ): Promise<CommandOutput> {
    const { client, out } = await prepare(context);
    const response = await client.call<{
      operation: { operationId: string; status: string; steps: unknown[] };
      binding: unknown;
      reused: boolean;
    }>("POST", `/v1/projects/${encodeURIComponent(args.projectId)}/initializations`, {
      mode: args.mode,
      client_request_id: args.clientRequestId,
    });
    out(JSON.stringify(response, null, 2));
    return { exitCode: 0, stdout: "", stderr: "" };
  },

  async status(
    context: CommandContext,
    args: { projectId: string; operationId?: string; format?: OutputFormat },
  ): Promise<CommandOutput> {
    const { client, out } = await prepare(context);
    const path = args.operationId
      ? `/v1/projects/${encodeURIComponent(args.projectId)}/initializations/${encodeURIComponent(args.operationId)}`
      : `/v1/projects/${encodeURIComponent(args.projectId)}/initializations/`;
    if (args.format === "text") {
      // The text format is rendered from the same read model and the same
      // renderer as the GUI panel: both surfaces show the same facts.
      const info = await client.call<{ storeId: string; executionEpoch: string; adapter?: StatusAdapter }>(
        "GET",
        "/v1/info",
      );
      const projects = await client.call<{ projects: StatusProject[] }>("GET", "/v1/projects");
      const query = await client.call<{ operation: StatusOperation | null; binding: StatusBinding | null }>(
        "GET",
        path,
      );
      const view = buildStatusView({
        project: projects.projects?.find((entry) => entry.projectId === args.projectId) ?? null,
        operation: query.operation ?? null,
        binding: query.binding ?? null,
        core: {
          storeId: info.storeId,
          executionEpoch: info.executionEpoch,
          adapter: info.adapter ?? undefined,
        },
      });
      out(renderStatusView(view).trimEnd());
      return { exitCode: 0, stdout: "", stderr: "" };
    }
    const response = await client.call<Record<string, unknown>>("GET", path);
    out(JSON.stringify(response, null, 2));
    return { exitCode: 0, stdout: "", stderr: "" };
  },

  async reconcile(context: CommandContext, args: { projectId: string }): Promise<CommandOutput> {
    const { client, out } = await prepare(context);
    const response = await client.call<Record<string, unknown>>(
      "POST",
      `/v1/projects/${encodeURIComponent(args.projectId)}/reconcile`,
    );
    out(JSON.stringify(response, null, 2));
    return { exitCode: 0, stdout: "", stderr: "" };
  },

  async resume(
    context: CommandContext,
    args: { projectId: string; operationId: string },
  ): Promise<CommandOutput> {
    const { client, out } = await prepare(context);
    const response = await client.call<Record<string, unknown>>(
      "POST",
      `/v1/projects/${encodeURIComponent(args.projectId)}/initializations/${encodeURIComponent(args.operationId)}/resume`,
    );
    out(JSON.stringify(response, null, 2));
    return { exitCode: 0, stdout: "", stderr: "" };
  },
};

async function prepare(context: CommandContext) {
  const out = context.stdout ?? ((text: string) => process.stdout.write(`${text}\n`));
  // A caller that brings its own client does not need a discovery record.
  const client =
    context.client ??
    new CoreClient(context.endpoint ?? resolveCore(context.runDir ? { runDir: context.runDir } : undefined));
  return { client, out };
}
