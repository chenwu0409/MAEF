import { type Server } from "node:http";
import { readFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import { Core } from "./core.js";
import { MaefError, type Mode } from "./types.js";

const contract = JSON.parse(readFileSync(new URL("../../../schemas/control-api.schema.json", import.meta.url), "utf8"));
export const API_VERSION: string = contract.properties.api_version.const;
const ref = (name: string) => ({ $ref: `${contract.$id}#/definitions/${name}` });

export interface HttpOptions {
  core: Core;
  /** Local control token. Compared with a constant-time check. */
  token: string;
  host?: string;
  port?: number;
  logger?: boolean;
  /** Called when an authenticated /v1/stop is received. */
  onStop?: () => Promise<void>;
  allowedOrigins?: string[];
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
      ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
    });
    this.fastify.addSchema(contract);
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
      // Origin check: reject unknown origins to prevent browser-based CSRF.
      const origin = request.headers.origin;
      if (typeof origin === "string" && origin !== "") {
        const allowed = this.options.allowedOrigins?.includes(origin) === true;
        if (!allowed) {
          await reply.code(403).send({
            error: { code: "FORBIDDEN", message: "origin not allowed" },
          });
          return;
        }
      }
      const version = request.headers["x-maef-api-version"];
      if (version !== undefined && version !== API_VERSION) {
        await reply.code(400).send({ error: { code: "UNSUPPORTED_VERSION", message: "unsupported control API version" } });
      }
    });

    this.fastify.addHook("preValidation", async (request) => {
      if (request.method === "POST" && request.body === undefined) request.body = {};
    });
    this.fastify.addHook("preSerialization", async (_request, _reply, payload) => {
      if (payload && typeof payload === "object" && !Array.isArray(payload)) {
        return { ...payload, api_version: API_VERSION };
      }
      return payload;
    });

    this.fastify.setErrorHandler(async (error, _request, reply) => {
      const transport = error as { validation?: unknown; statusCode?: number };
      if (transport.validation || (typeof transport.statusCode === "number" && transport.statusCode < 500)) {
        await reply.code(transport.statusCode ?? 400).send({ error: { code: "INVALID_INPUT", message: "request does not match the control contract" } });
        return;
      }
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

    this.fastify.get("/v1/info", { schema: { response: { 200: ref("infoResponse") } } }, async () => ({
      api_version: API_VERSION,
      ...core.info(),
    }));

    this.fastify.post("/v1/projects", { schema: { body: ref("registerProject"), response: { 201: ref("registerResponse") } } }, async (request, reply) => {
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

    this.fastify.post("/v1/projects/:projectId/initializations", { schema: { params: ref("projectParams"), body: ref("initialize"), response: { 200: ref("queryResponse"), 201: ref("queryResponse") } } }, async (request, reply) => {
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

    this.fastify.get("/v1/projects/:projectId/initializations/", { schema: { params: ref("projectParams"), response: { 200: ref("queryResponse") } } }, async (request) => {
      const projectId = requireString(asObject(request.params), "projectId");
      core.getProject(projectId);
      const binding = core.getActiveInstance(projectId);
      return binding ? core.getOperation(binding.operationId) : { operation: null, binding: null };
    });

    this.fastify.get(
      "/v1/projects/:projectId/initializations/:operationId",
      { schema: { params: ref("operationParams"), response: { 200: ref("queryResponse") } } },
      async (request) => {
        const params = asObject(request.params);
        const projectId = requireString(params, "projectId");
        const operationId = requireString(params, "operationId");
        const result = core.getOperation(operationId);
        if (result.operation.projectId !== projectId) {
          throw new MaefError("NOT_FOUND", `operation ${operationId} does not belong to project ${projectId}`);
        }
        return { operation: result.operation, binding: result.binding };
      },
    );

    this.fastify.post("/v1/projects/:projectId/reconcile", { schema: { params: ref("projectParams"), body: ref("empty"), response: { 200: ref("reconcileResponse") } } }, async (request) => {
      const params = asObject(request.params);
      return core.reconcile(requireString(params, "projectId"));
    });

    this.fastify.post("/v1/projects/:projectId/initializations/:operationId/resume", { schema: { params: ref("operationParams"), body: ref("empty"), response: { 200: ref("queryResponse") } } }, async (request) => {
      const params = asObject(request.params);
      const projectId = requireString(params, "projectId");
      const operationId = requireString(params, "operationId");
      const operation = core.getOperation(operationId);
      if (operation.operation.projectId !== projectId) {
        throw new MaefError("NOT_FOUND", `operation ${operationId} does not belong to project ${projectId}`);
      }
      const result = await core.resume(operationId);
      return { operation: result.operation, binding: result.binding };
    });

    this.fastify.post("/v1/stop", { schema: { body: ref("stop"), response: { 200: ref("stopResponse") } } }, async (request, reply) => {
      const body = asObject(request.body);
      if (body.store_id !== core.storeId || body.execution_epoch !== core.executionEpoch) {
        throw new MaefError("BINDING_MISMATCH", "stop target identity does not match this Core");
      }
      if (!this.options.onStop) throw new MaefError("CAPABILITY_UNAVAILABLE", "this host has no stop handler");
      reply.code(200);
      reply.raw.once("finish", () => {
        setImmediate(() => { void this.options.onStop?.().catch(() => this.fastify.log.error("Core shutdown failed")); });
      });
      return { stopping: true };
    });
  }

  async listen(host = "127.0.0.1", port = 0): Promise<{ host: string; port: number }> {
    if (host !== "127.0.0.1") throw new MaefError("FORBIDDEN", "control API must bind to 127.0.0.1");
    await this.fastify.listen({ host, port });
    const address = this.fastify.server.address();
    if (address === null || typeof address === "string") {
      throw new MaefError("INTERNAL", "could not determine control API address");
    }
    this.server = this.fastify.server;
    return { host: address.address, port: address.port };
  }

  async close(): Promise<void> {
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
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
