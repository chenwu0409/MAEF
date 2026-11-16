import { CoreClient, resolveCore, type CoreEndpoint } from "./client.js";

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
    args: { projectId: string; operationId?: string },
  ): Promise<CommandOutput> {
    const { client, out } = await prepare(context);
    if (args.operationId) {
      const response = await client.call<Record<string, unknown>>(
        "GET",
        `/v1/projects/${encodeURIComponent(args.projectId)}/initializations/${encodeURIComponent(args.operationId)}`,
      );
      out(JSON.stringify(response, null, 2));
      return { exitCode: 0, stdout: "", stderr: "" };
    }
    const response = await client.call<Record<string, unknown>>(
      "GET",
      `/v1/projects/${encodeURIComponent(args.projectId)}/initializations/`,
    );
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
  const endpoint = context.endpoint ?? resolveCore(context.runDir ? { runDir: context.runDir } : undefined);
  const client = context.client ?? new CoreClient(endpoint);
  return { client, out };
}
