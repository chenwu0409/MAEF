import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { modelUsageStats, renderModelUsage } from "../src/model-usage.js";

interface Message {
  readonly id: string;
  readonly session_id: string;
  readonly type: string;
  readonly seq: number;
  readonly data: Record<string, unknown>;
}

interface Event {
  readonly seq: number;
  readonly kind: string;
  readonly created_at: string;
  readonly detail: string;
}

const at = (seconds: number): string =>
  new Date(Date.parse("2026-01-01T00:00:00Z") + seconds * 1000).toISOString();

function event(seq: number, kind: string, created_at: string, detail: Record<string, unknown> = {}): Event {
  return { seq, kind, created_at, detail: JSON.stringify(detail) };
}

function userMessage(id: string, session_id: string, seq: number, dispatchId?: string): Message {
  return {
    id,
    session_id,
    type: "user",
    seq,
    data: {
      time: { created: 1_700_000_000_000 + seq * 1000 },
      ...(dispatchId === undefined ? {} : { metadata: { maef: { dispatchId } } }),
    },
  };
}

function assistantMessage(
  id: string,
  session_id: string,
  seq: number,
  tokens: Record<string, unknown> | null,
  model: { id: string; providerID: string } = { id: "model-a", providerID: "provider-a" },
): Message {
  return {
    id,
    session_id,
    type: "assistant",
    seq,
    data: {
      time: { created: 1_700_000_000_000 + seq * 1000 },
      model,
      ...(tokens === null ? {} : { tokens }),
    },
  };
}

function compactionMessage(id: string, session_id: string, seq: number, tokens: Record<string, unknown>): Message {
  return {
    id,
    session_id,
    type: "compaction",
    seq,
    data: { time: { created: 1_700_000_000_000 + seq * 1000 }, tokens },
  };
}

interface StoreFixture {
  readonly messages: readonly Message[];
  readonly models: Readonly<Record<string, { id: string; providerID: string }>>;
}

function writeStore(dir: string, fixture: StoreFixture): string {
  const file = join(dir, "opencode.db");
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL, seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, model TEXT);
  `);
  for (const message of fixture.messages) {
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(
      message.id,
      message.session_id,
      message.type,
      message.seq,
      0,
      0,
      JSON.stringify(message.data),
    );
  }
  for (const [session, model] of Object.entries(fixture.models)) {
    db.prepare("INSERT INTO session_v2 (id, model) VALUES (?, ?)").run(session, JSON.stringify(model));
  }
  db.close();
  return file;
}

interface RoundFixture {
  readonly evidenceDir: string;
  readonly packageRoot: string;
  readonly instanceDataDir: string;
}

function roundFixture(options: {
  readonly events: readonly Event[];
  readonly messages?: readonly Message[];
  readonly models?: Readonly<Record<string, { id: string; providerID: string }>>;
  readonly roleModels?: Record<string, { provider_id: string; model_id: string }>;
  readonly withStore?: boolean;
}): RoundFixture {
  const root = mkdtempSync(join(tmpdir(), "maef-usage-"));
  const evidenceDir = join(root, "evidence");
  const packageRoot = join(root, "package");
  const instanceDataDir = join(root, "instance");
  mkdirSync(evidenceDir, { recursive: true });
  mkdirSync(join(packageRoot, "spec"), { recursive: true });
  mkdirSync(instanceDataDir, { recursive: true });
  writeFileSync(join(evidenceDir, "dump-events.json"), JSON.stringify(options.events), "utf8");
  writeFileSync(
    join(packageRoot, "spec", "round-spec.json"),
    JSON.stringify({ instance_data_dir: instanceDataDir }),
    "utf8",
  );
  writeFileSync(
    join(packageRoot, "role-models.json"),
    JSON.stringify(
      options.roleModels ?? {
        orchestrator: { provider_id: "provider-a", model_id: "model-a" },
        builder: { provider_id: "provider-a", model_id: "model-a" },
        guardian: { provider_id: "provider-a", model_id: "model-a" },
      },
    ),
    "utf8",
  );
  if (options.withStore !== false) {
    writeStore(instanceDataDir, {
      messages: options.messages ?? [],
      models: options.models ?? {},
    });
  }
  return { evidenceDir, packageRoot, instanceDataDir };
}

function usageOf(roles: readonly { role: string }[], role: string) {
  const found = roles.find((entry) => entry.role === role);
  if (!found) throw new Error(`no row for the role ${role}`);
  return found as ReturnType<typeof modelUsageStats> extends Promise<infer R>
    ? R extends { roles: readonly (infer T)[] }
      ? T
      : never
    : never;
}

describe("the model usage of a round", () => {
  it("counts the turns of this round and leaves the history of the session out", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.claimed", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(4, "dispatch.sent", at(3), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(5, "run.completed", at(9), { run_id: "run_fixture" }),
      ],
      messages: [
        // The history of an earlier round: it is in the same session.
        userMessage("msg_old_in", "ses_builder", 1),
        assistantMessage("msg_old_out", "ses_builder", 2, {
          input: 100,
          output: 10,
          reasoning: 1,
          cache: { read: 5, write: 1 },
        }),
        // The turn of this round.
        userMessage("msg_in_1", "ses_builder", 3, "d1"),
        assistantMessage("msg_out_1", "ses_builder", 4, {
          input: 200,
          output: 20,
          reasoning: 2,
          cache: { read: 7, write: 0 },
        }),
        assistantMessage("msg_out_2", "ses_builder", 5, {
          input: 300,
          output: 30,
          reasoning: 3,
          cache: { read: 9, write: 0 },
        }),
      ],
      models: { ses_builder: { id: "model-a", providerID: "provider-a" } },
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.known).toBe(true);
    expect(builder.tokens.input).toBe(500);
    expect(builder.tokens.output).toBe(50);
    expect(builder.tokens.reasoning).toBe(5);
    expect(builder.tokens.cache_read).toBe(16);
    expect(builder.messages_counted).toBe(2);
    expect(builder.dispatches_counted).toBe(1);
  });

  it("counts a turn once even when the ledger writes the dispatch several times", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.claimed", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(4, "dispatch.sent", at(3), { dispatch_id: "d1", message_key: "msg_in_1" }),
        // A second dispatch that names the same input of the runtime.
        event(5, "dispatch.prepared", at(4), {
          dispatch_id: "d2",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(6, "dispatch.sent", at(5), { dispatch_id: "d2", message_key: "msg_in_1" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 3, "d1"),
        assistantMessage("msg_out_1", "ses_builder", 4, {
          input: 200,
          output: 20,
          reasoning: 2,
          cache: { read: 7, write: 0 },
        }),
      ],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.tokens.input).toBe(200);
    expect(builder.messages_counted).toBe(1);
    expect(builder.dispatches_counted).toBe(2);
  });

  it("says unknown for a field that the runtime did not report", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "guardian",
          target_session_id: "ses_guardian",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_guardian", 1, "d1"),
        // One message without any record of the usage and one without a cache.
        assistantMessage("msg_out_1", "ses_guardian", 2, null),
        assistantMessage("msg_out_2", "ses_guardian", 3, {
          input: 10,
          output: 5,
          reasoning: 1,
        }),
      ],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const guardian = usageOf(usage.roles, "guardian");
    expect(guardian.known).toBe(true);
    expect(guardian.tokens.input).toBeNull();
    expect(guardian.tokens.output).toBeNull();
    expect(guardian.tokens.cache_read).toBeNull();
    expect(guardian.field_reasons.input).toContain("carry no input");
    expect(guardian.messages_without_tokens).toBe(1);
  });

  it("shows the provider and the model of every role", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "orchestrator",
          target_session_id: "ses_morgan",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(4, "dispatch.prepared", at(3), {
          dispatch_id: "d2",
          target_role: "builder",
          target_session_id: "ses_leo",
        }),
        event(5, "dispatch.sent", at(4), { dispatch_id: "d2", message_key: "msg_in_2" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_morgan", 1, "d1"),
        assistantMessage("msg_out_1", "ses_morgan", 2, {
          input: 10,
          output: 2,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        }),
        userMessage("msg_in_2", "ses_leo", 1, "d2"),
        assistantMessage(
          "msg_out_2",
          "ses_leo",
          2,
          { input: 20, output: 4, reasoning: 1, cache: { read: 3, write: 0 } },
          { id: "model-b", providerID: "provider-b" },
        ),
      ],
      models: {
        ses_morgan: { id: "model-a", providerID: "provider-a" },
        ses_leo: { id: "model-b", providerID: "provider-b" },
      },
      roleModels: {
        orchestrator: { provider_id: "provider-a", model_id: "model-a" },
        builder: { provider_id: "provider-b", model_id: "model-b" },
        guardian: { provider_id: "provider-a", model_id: "model-a" },
      },
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const morgan = usageOf(usage.roles, "orchestrator");
    const leo = usageOf(usage.roles, "builder");
    expect(morgan.provider_id).toBe("provider-a");
    expect(morgan.model_id).toBe("model-a");
    expect(leo.provider_id).toBe("provider-b");
    expect(leo.model_id).toBe("model-b");
    expect(leo.planned_model_id).toBe("model-b");
    expect(leo.model_note).toBeNull();
    expect(morgan.session_ids).toEqual(["ses_morgan"]);
  });

  it("says unknown for a dispatch that the runtime does not hold", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(4, "dispatch.prepared", at(3), {
          dispatch_id: "d2",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(5, "dispatch.sent", at(4), { dispatch_id: "d2", message_key: "msg_in_missing" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 1, "d1"),
        assistantMessage("msg_out_1", "ses_builder", 2, {
          input: 10,
          output: 2,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        }),
      ],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.known).toBe(true);
    expect(builder.partial).toBe(true);
    expect(builder.dispatches_unknown).toBe(1);
    expect(builder.reason).toContain("d2");
  });

  it("says unknown for a role that the round sent no dispatch to", async () => {
    const fixture = roundFixture({
      events: [event(1, "run.started", at(0), { run_id: "run_fixture" })],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    for (const role of usage.roles) {
      expect(role.known).toBe(false);
      expect(role.reason).toContain("no dispatch");
    }
    expect(usage.build.known).toBe(false);
    expect(usage.build.reason).toContain("unknown");
  });

  it("says unknown for every role when the store of the runtime is not there", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
      ],
      withStore: false,
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.known).toBe(false);
    expect(builder.reason).toContain("store of the runtime");
    expect(builder.tokens.input).toBeNull();
  });

  it("counts the compaction of the runtime as the usage of the round", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 1, "d1"),
        assistantMessage("msg_out_1", "ses_builder", 2, {
          input: 10,
          output: 2,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        }),
        compactionMessage("msg_compact", "ses_builder", 3, {
          input: 40,
          output: 6,
          reasoning: 0,
          cache: { read: 2, write: 0 },
        }),
      ],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.tokens.input).toBe(50);
    expect(builder.tokens.output).toBe(8);
    expect(builder.messages_counted).toBe(2);
  });

  it("says what the numbers are and what they are not", async () => {
    const fixture = roundFixture({
      events: [event(1, "run.started", at(0), { run_id: "run_fixture" })],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    expect(usage.note).toContain("NOT the remaining quota");
    expect(usage.note).toContain("NOT a real charge");
    expect(usage.note).toContain("not added up");
    const text = renderModelUsage(usage);
    expect(text).toContain("不是套餐剩余额度");
    expect(text).toContain("不是真实扣费");
    expect(text).toContain("不是供应商的请求次数");
  });
});

describe("the efficiency command with the model usage", () => {
  const cli = resolve("packages/maef-cli/dist/cli.js");

  it("prints the short table and keeps the structured reading behind --json", () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(4, "run.completed", at(12), { run_id: "run_fixture" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 1, "d1"),
        assistantMessage("msg_out_1", "ses_builder", 2, {
          input: 42,
          output: 7,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        }),
      ],
    });
    const table = execFileSync(
      process.execPath,
      [
        cli,
        "efficiency",
        "--evidence",
        fixture.evidenceDir,
        "--package-root",
        fixture.packageRoot,
      ],
      { encoding: "utf8", timeout: 60_000 },
    );
    expect(table).toContain("本轮各角色的模型用量");
    expect(table).toContain("利奥 Leo");
    expect(table).toContain("42");
    expect(table).not.toContain("msg_out_1");

    const json = execFileSync(
      process.execPath,
      [
        cli,
        "efficiency",
        "--evidence",
        fixture.evidenceDir,
        "--package-root",
        fixture.packageRoot,
        "--json",
      ],
      { encoding: "utf8", timeout: 60_000 },
    );
    const parsed = JSON.parse(json) as {
      run_id: string;
      model_usage: { roles: { role: string; tokens: { input: number | null } }[] };
    };
    expect(parsed.run_id).toBe("run_fixture");
    const builder = parsed.model_usage.roles.find((role) => role.role === "builder");
    expect(builder?.tokens.input).toBe(42);
  });
});

describe("the attribution of the model and of the turns of a role", () => {
  it("takes the model of the counted messages, not the model the session holds now", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 1, "d1"),
        assistantMessage(
          "msg_out_1",
          "ses_builder",
          2,
          { input: 10, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
          { id: "historical-model", providerID: "historical-provider" },
        ),
      ],
      // The session was switched to another model after this round.
      models: { ses_builder: { id: "later-model", providerID: "later-provider" } },
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.model_id).toBe("historical-model");
    expect(builder.provider_id).toBe("historical-provider");
    expect(builder.model_source).toBe("message");
    expect(builder.models_used).toEqual(["historical-provider/historical-model"]);
  });

  it("does not attribute the usage to one model when the messages report more than one", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 1, "d1"),
        assistantMessage(
          "msg_out_1",
          "ses_builder",
          2,
          { input: 10, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
          { id: "model-a", providerID: "provider-a" },
        ),
        assistantMessage(
          "msg_out_2",
          "ses_builder",
          3,
          { input: 20, output: 4, reasoning: 0, cache: { read: 0, write: 0 } },
          { id: "model-b", providerID: "provider-b" },
        ),
      ],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.model_id).toBeNull();
    expect(builder.provider_id).toBeNull();
    expect(builder.model_source).toBe("mixed");
    expect(builder.tokens.input).toBe(30);
    expect(builder.reason).toContain("more than one model");
  });

  it("says that the model of the session is only a configuration reference", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "guardian",
          target_session_id: "ses_guardian",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_guardian", 1, "d1"),
        // The message carries tokens but no model of its own.
        {
          id: "msg_out_1",
          session_id: "ses_guardian",
          type: "assistant",
          seq: 2,
          data: {
            time: { created: 1_700_000_002_000 },
            tokens: { input: 10, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
          },
        },
      ],
      models: { ses_guardian: { id: "model-a", providerID: "provider-a" } },
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const guardian = usageOf(usage.roles, "guardian");
    expect(guardian.model_id).toBeNull();
    expect(guardian.model_source).toBe("session_config");
    expect(guardian.tokens.input).toBe(10);
    expect(guardian.reason).toContain("only the current configuration");
  });

  it("marks the usage as a part when an input arrived while a turn was running", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(4, "dispatch.prepared", at(3), {
          dispatch_id: "d2",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(5, "dispatch.sent", at(4), { dispatch_id: "d2", message_key: "msg_in_2" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 1, "d1"),
        {
          id: "msg_out_1",
          session_id: "ses_builder",
          type: "assistant",
          seq: 2,
          data: {
            // The message was written after the next input had arrived.
            time: { created: 1_700_000_009_000 },
            model: { id: "model-a", providerID: "provider-a" },
            tokens: { input: 10, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
          },
        },
        userMessage("msg_in_2", "ses_builder", 3, "d2"),
      ],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.known).toBe(true);
    expect(builder.partial).toBe(true);
    expect(builder.reason).toContain("while a turn of this role was still running");
  });

  it("marks the usage as a part when the order of the messages cannot be proven", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(4, "dispatch.prepared", at(3), {
          dispatch_id: "d2",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(5, "dispatch.sent", at(4), { dispatch_id: "d2", message_key: "msg_in_2" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 1, "d1"),
        {
          id: "msg_out_1",
          session_id: "ses_builder",
          type: "assistant",
          seq: 2,
          data: {
            // No creation time: the order cannot be proven.
            model: { id: "model-a", providerID: "provider-a" },
            tokens: { input: 10, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
          },
        },
        userMessage("msg_in_2", "ses_builder", 3, "d2"),
      ],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.known).toBe(true);
    expect(builder.partial).toBe(true);
    expect(builder.reason).toContain("do not prove");
  });

  it("keeps a whole round whole when nothing overlaps", async () => {
    const fixture = roundFixture({
      events: [
        event(1, "run.started", at(0), { run_id: "run_fixture" }),
        event(2, "dispatch.prepared", at(1), {
          dispatch_id: "d1",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(3, "dispatch.sent", at(2), { dispatch_id: "d1", message_key: "msg_in_1" }),
        event(4, "dispatch.prepared", at(3), {
          dispatch_id: "d2",
          target_role: "builder",
          target_session_id: "ses_builder",
        }),
        event(5, "dispatch.sent", at(4), { dispatch_id: "d2", message_key: "msg_in_2" }),
      ],
      messages: [
        userMessage("msg_in_1", "ses_builder", 1, "d1"),
        assistantMessage("msg_out_1", "ses_builder", 2, {
          input: 10,
          output: 2,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        }),
        userMessage("msg_in_2", "ses_builder", 3, "d2"),
        assistantMessage("msg_out_2", "ses_builder", 4, {
          input: 20,
          output: 4,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        }),
      ],
    });
    const usage = await modelUsageStats({
      evidenceDir: fixture.evidenceDir,
      packageRoot: fixture.packageRoot,
    });
    const builder = usageOf(usage.roles, "builder");
    expect(builder.known).toBe(true);
    expect(builder.partial).toBe(false);
    expect(builder.tokens.input).toBe(30);
    expect(builder.model_source).toBe("message");
  });
});
