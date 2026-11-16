import { type Server } from "node:http";
import Fastify, { type FastifyInstance } from "fastify";
import { Core } from "./core.js";
import { MaefError, type Mode } from "./types.js";

export const API_VERSION = "1.0.0";

export interface HttpOptions {
  core: Core;
  /** Local control token. Compared with a constant-time check. */
  token: string;
  host?: string;
  port?: number;
  logger?: boolean;
}

/**
 * MAEF local control API.
 *
 * Loopback only, token authenticated, strict body validation. It exposes only
 * project registration, initialization, query, reconcile/resume, info and stop.
 */
export class ControlApi {
  private readonly fastify: FastifyInstance;
  private server: Server | null = null;

  constructor(private readonly options: HttpOptions) {
    this.fastify = Fastify({
      logger: options.logger ?? false,
      bodyLimit: 64 * 1024,
    });
    this.registerRoutes();
  }

  get app(): FastifyInstance {
    return this.fastify;
  }

  private registerRoutes(): void {
    const { core, token } = this.options;

    this.fastify.addHook("onRequest", async (request, reply) => {
      const header = request.headers.authorization;
      const presented = typeof header === "string" ? header.replace(/^Bearer\s+/i, "") : "";
      if (!presented || !timingSafeEqualString(presented, token)) {
        await reply.code(401).send({
          error: { code: "UNAUTHENTICATED", message: "missing or invalid control token" },
        });
        return;
      }
    });

    this.fastify.setErrorHandler(async (error, _request, reply) => {
      if (error instanceof MaefError) {
        await reply.code(error.httpStatus).send({
          error: { code: error.code, message: error.message, details: error.details },
        });
        return;
      }
      await reply.code(500).send({
        error: { code: "INTERNAL", message: "internal error" },
      });
    });

    this.fastify.get("/v1/info", async () => ({
      api_version: API_VERSION,
      ...core.info(),
    }));

    this.fastify.post("/v1/projects", async (request, reply) => {
      console.error("HANDLER_START");
      const body = asObject(request.body);
      for (const key of Object.keys(body)) {
        if (key !== "root" && key !== "name") {
          throw new MaefError("INVALID_INPUT", `unknown field: ${key}`);
        }
      }
      const root = requireString(body, "root");
      const project = core.registerProject({ root, name: optionalString(body, "name") });
      reply.code(201);
      return { project };
    });

    this.fastify.get("/v1/projects", async () => ({ projects: core.listProjects() }));

    this.fastify.post("/v1/projects/:projectId/initializations", async (request, reply) => {
      const body = asObject(request.body);
      const params = asObject(request.params);
      const mode = requireString(body, "mode") as Mode;
      const clientRequestId = requireString(body, "client_request_id");
      const result = await core.initialize({
        projectId: requireString(params, "projectId"),
        mode,
        clientRequestId,
      });
      reply.code(result.reused ? 200 : 201);
      return {
        operation: result.operation,
        binding: result.binding,
        reused: result.reused,
      };
    });

    this.fastify.get(
      "/v1/projects/:projectId/initializations/:operationId",
      async (request) => {
        const params = asObject(request.params);
        const result = core.getOperation(requireString(params, "operationId"));
        return { operation: result.operation, binding: result.binding };
      },
    );

    this.fastify.post("/v1/projects/:projectId/reconcile", async (request) => {
      const params = asObject(request.params);
      return core.reconcile(requireString(params, "projectId"));
    });

    this.fastify.post("/v1/projects/:projectId/initializations/:operationId/resume", async (request) => {
      const params = asObject(request.params);
      const result = await core.resume(requireString(params, "operationId"));
      return { operation: result.operation, binding: result.binding };
    });

    this.fastify.post("/v1/stop", async (_request, reply) => {
      reply.code(200);
      return { stopping: true };
    });
  }

  async listen(host = "127.0.0.1", port = 0): Promise<{ host: string; port: number }> {
    await this.fastify.listen({ host, port });
    const address = this.fastify.server.address();
    if (address === null || typeof address === "string") {
      throw new MaefError("INTERNAL", "could not determine control API address");
    }
    this.server = this.fastify.server;
    return { host: address.address, port: address.port };
  }

  async close(): Promise<void> {
    if (this.server) {
      try {
        this.server.closeAllConnections();
      } catch {
        // ignore
      }
    }
    await this.fastify.close();
    this.server = null;
  }
}

function asObject(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new MaefError("INVALID_INPUT", "request body must be an object");
  }
  return value as Record<string, unknown>;
}

function requireString(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new MaefError("INVALID_INPUT", `${key} must be a non-empty string`);
  }
  return value;
}

function optionalString(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new MaefError("INVALID_INPUT", `${key} must be a string when present`);
  }
  return value;
}

/** Constant-time string comparison to avoid leaking the token by timing. */
function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}
