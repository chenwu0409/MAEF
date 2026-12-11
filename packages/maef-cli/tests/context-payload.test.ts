/**
 * The payload reading of a session.
 *
 * The test builds a small store of the runtime outside of the repository
 * and reads it through the module, so that nothing of the real runtime is
 * touched. It checks the three things the reading has to be honest about:
 * the window of each model, the repeated reads, and the band of the
 * window.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import {
  readContextPayload,
  renderContextPayload,
  summarizePayload,
  waterLevelOf,
} from "../src/context-payload.js";

const roots: string[] = [];

/** A store with one session, three requests, one compaction and one file read twice. */
function makeStore(options: {
  readonly catalog?: unknown;
  readonly promptTokens?: readonly number[];
  readonly provider?: string;
} = {}): { readonly store: string; readonly session: string } {
  const root = mkdtempSync(join(tmpdir(), "maef-payload-test-"));
  roots.push(root);
  const store = join(root, "opencode.db");
  const db = new DatabaseSync(store);
  db.exec(
    "CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, directory TEXT, time_created INTEGER);"
    + "CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER,"
    + " time_created INTEGER, data TEXT);"
    + "CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT);",
  );
  const session = "ses_test_payload";
  db.prepare("INSERT INTO session_v2 (id, title, directory, time_created) VALUES (?,?,?,?)")
    .run(session, "the fixture session", root, 1000);

  const catalog = options.catalog ?? {
    body: {
      acme: {
        models: {
          "model-small": { limit: { context: 1000 } },
          "model-big": { limit: { context: 100000 } },
        },
      },
    },
  };
  db.prepare("INSERT INTO kv (key, value) VALUES (?,?)")
    .run("models-dev:v2:catalog", JSON.stringify(catalog));

  const provider = options.provider ?? "acme";
  const prompts = options.promptTokens ?? [100, 200, 800];
  const insert = db.prepare(
    "INSERT INTO session_message (id, session_id, type, seq, time_created, data) VALUES (?,?,?,?,?,?)",
  );
  let seq = 0;
  prompts.forEach((prompt, index) => {
    seq += 1;
    insert.run(
      `m${seq}`,
      session,
      "assistant",
      seq,
      1000 + seq * 60_000,
      JSON.stringify({
        model: { providerID: provider, id: "model-small" },
        tokens: { input: prompt, output: 10, reasoning: 5, cache: { read: 0, write: 0 } },
        content: [
          {
            type: "tool",
            name: "read",
            state: {
              status: "completed",
              input: { path: ["F:\\a.md", "F:\\b.md", "F:\\c.md"][index] },
              content: [{ type: "text", text: "x".repeat(1000) }],
            },
          },
        ],
      }),
    );
  });
  // The same file is read twice: the first request and the third one.
  seq += 1;
  insert.run(
    `m${seq}`,
    session,
    "assistant",
    seq,
    1000 + seq * 60_000,
    JSON.stringify({
      model: { providerID: provider, id: "model-small" },
      tokens: { input: 50, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
      content: [
        {
          type: "tool",
          name: "read",
          state: {
            status: "completed",
            input: { path: "F:\\a.md" },
            content: [{ type: "text", text: "x".repeat(1000) }],
          },
        },
      ],
    }),
  );
  seq += 1;
  insert.run("c1", session, "compaction", seq, 1000 + seq * 60_000, JSON.stringify({ reason: "auto" }));
  seq += 1;
  insert.run("c2", session, "compaction", seq, 1000 + seq * 60_000, JSON.stringify({ reason: "auto" }));
  db.close();
  return { store, session };
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("the payload of a session", () => {
  it("reads the occupancy, the tool returns and the repeated reads", async () => {
    const { store, session } = makeStore();
    const payload = await readContextPayload({ storeFile: store, sessionId: session });
    expect(payload.ok).toBe(true);
    expect(payload.requests).toBe(4);
    expect(payload.tool_returns.calls).toBe(4);
    expect(payload.tool_returns.bytes).toBe(4000);
    expect(payload.tool_returns.read_bytes).toBe(4000);
    expect(payload.compactions).toBe(2);
    // The file that was read twice was read two times over: one call of
    // repetition, one thousand characters of repetition.
    expect(payload.duplicate_reads.repeated_calls).toBe(1);
    expect(payload.duplicate_reads.repeated_bytes).toBe(1000);
    expect(payload.duplicate_reads.ratio).toBeCloseTo(0.25, 5);
  });

  it("measures every request against the window of its own model", async () => {
    const { store, session } = makeStore();
    const payload = await readContextPayload({ storeFile: store, sessionId: session, full: true });
    expect(payload.window_source).toBe("model_catalog");
    expect(payload.window_tokens).toBe(1000);
    // The request of 800 tokens fills four fifths of a window of 1000.
    expect(payload.occupancy_pct).toBeCloseTo(80, 5);
    expect(payload.peak_request_tokens).toBe(800);
    expect(payload.water_level.band).toBe("75_85");
    expect(payload.requests_detail?.length).toBe(4);
  });

  it("falls back to the model id when the provider is not in the catalogue", async () => {
    const { store, session } = makeStore({ provider: "local-provider" });
    const payload = await readContextPayload({ storeFile: store, sessionId: session });
    // The provider of the local configuration is not in the catalogue: the
    // window is taken from the model id alone, and the reading says so.
    const model = payload.models.find((entry) => entry.model_id === "model-small");
    expect(model?.window_source).toBe("model_id_fallback");
    expect(model?.window_tokens).toBe(1000);
    expect(payload.window_source).toBe("model_id_fallback");
  });

  it("names a store that does not exist instead of reading it as empty", async () => {
    const payload = await readContextPayload({
      storeFile: join(tmpdir(), "maef-does-not-exist-payload.db"),
    });
    expect(payload.ok).toBe(false);
    expect(payload.problem).toBe("missing_store");
    expect(payload.requests).toBe(0);
    expect(payload.occupancy_pct).toBeNull();
  });

  it("summarizes the reading into the short form", async () => {
    const { store, session } = makeStore();
    const payload = await readContextPayload({ storeFile: store, sessionId: session });
    const summary = summarizePayload(payload);
    expect(summary.session_id).toBe(session);
    expect(summary.band).toBe(payload.water_level.band);
    expect(summary.tool_return_bytes).toBe(4000);
    expect(summary.window_source).toBe("model_catalog");
  });

  it("renders the reading as text and names the water level", async () => {
    const { store, session } = makeStore();
    const payload = await readContextPayload({ storeFile: store, sessionId: session });
    const text = renderContextPayload(payload);
    expect(text).toContain("上下文载荷");
    expect(text).toContain("重复读取");
    expect(text).toContain("水位");
  });
});

describe("the band of the window", () => {
  it("puts a session into the band that belongs to its occupancy", () => {
    expect(waterLevelOf(null).band).toBe("under_60");
    expect(waterLevelOf(59.9).band).toBe("under_60");
    expect(waterLevelOf(60).band).toBe("60_75");
    expect(waterLevelOf(75).band).toBe("75_85");
    expect(waterLevelOf(85).band).toBe("over_85");
  });

  it("says what to do at every band", () => {
    expect(waterLevelOf(50).action).toContain("正常");
    expect(waterLevelOf(70).action).toContain("裁剪");
    expect(waterLevelOf(80).action).toContain("交接");
    expect(waterLevelOf(90).action).toContain("收尾");
  });
});
