/**
 * MAEF live panel — a read-only window on the progress of the MAEF runs.
 *
 * The panel shows what the host decided and what the three real roles did:
 *
 *   - the ledger of the host: the run, its state, its budget, the
 *     dispatches, the intents, the reports and the events;
 *   - the store of the isolated instance: the three real sessions, their
 *     messages and the last thing each of them said.
 *
 * It opens every database in read-only mode, writes nothing, starts no
 * process, opens no socket except its own loopback port and reads no
 * credential. It is an observation tool, not a product function and not an
 * acceptance record.
 *
 * Where the store of the isolated instance is:
 *
 *   - the round spec of the round wins: `spec/round-spec.json` names
 *     `instance_data_dir`, and that directory holds the instance's
 *     `opencode.db`. A round that keeps its instance outside the
 *     temporary root (an external trial root, for instance) is found
 *     this way and not by the naming convention below;
 *   - the convention is the fallback: `<temporary root>/maef-<round>/
 *     instance-data/opencode.db`.
 *
 * Where the panel lives:
 *
 *   - the panel is in the repository, in `tools/maef-web`, so that the
 *     rules of the repository, its checks and its tests cover it. The
 *     launcher of the owner may keep a copy on the desktop; that copy is
 *     a thin shim that starts the file in this repository, so there is
 *     one panel and one set of numbers;
 *   - the repository is found from the place of this file, so the panel
 *     does not carry a path of one machine in its own text.
 *
 * Usage: node tools/maef-web/live-panel.mjs [port]
 */
import { buildBusinessOverview, readBusinessLedgers, renderBusinessOverview } from "./business-view.mjs";
import { mergeRuntimes, materialize, roleRuntime as roleRuntimeOf, safeParse, splitRuntime } from "./runtime-duration.mjs";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync, readdirSync, statSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "node:net";

/**
 * Where the repository is.
 *
 * The panel lives in the repository (`tools/maef-web`), so the repository
 * is found from the place of this file instead of being written down:
 * a copy of the panel on the desktop of the owner therefore reads the
 * same rounds as the one in the repository.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const require = createRequire(join(REPO, "package.json"));
const Database = require("better-sqlite3");

/**
 * Where the runs of the host live.
 *
 * In the repository it is `build/three-role-live`; a release package names
 * its own place with `MAEF_PANEL_ROOT`, so that the panel of a package
 * reads the runs of that package and never the runs of a machine that
 * built it.
 *
 * The runtime data root keeps the rounds grouped by project and by round:
 * `<root>/projects/<project ref>/runs/<run id>/`. A host of the older
 * releases kept them flat, one directory per round, and the panel reads
 * those as well: the rounds that already went on stay readable.
 */
const LIVE_ROOT = process.env.MAEF_PANEL_ROOT ?? join(REPO, "build", "three-role-live");
/** The temporary root of the owner, where the isolated instance of a round lives. */
const TEMP_ROOT =
  process.env.MAEF_PANEL_TEMP_ROOT ?? process.env.MAEF_OPENCODE_TEMP_ROOT ?? join(tmpdir(), "opencode");
const PORT = Number(process.argv[2] ?? 52700);

/**
 * The names of the three roles.
 *
 * The owner asked for the name of the role and nothing else: no trade
 * ("编排者", "构建者", "监督者") and no english name ("Orchestrator",
 * "Builder", "Guardian"). The identifier of the system stays the key; the
 * panel only ever shows the name.
 */
const ROLE_NAMES = {
  orchestrator: "Morgan",
  builder: "Leo",
  guardian: "Claire",
};

// -------------------------------------------------------------- the faces
// The cartoon faces of the three roles. They are read once at start-up and
// inlined into the page as data URLs: the page may not name a file on the
// disk and may not reach the network, so the bytes travel with the panel.
const AVATAR_ROOT = join(REPO, "assets", "team-avatars", "cartoon-v1", "panel");
const AVATAR_OF_ROLE = { orchestrator: "morgan", builder: "leo", guardian: "claire" };
const AVATARS = Object.fromEntries(
  Object.values(AVATAR_OF_ROLE).map((name) => {
    try {
      const bytes = readFileSync(join(AVATAR_ROOT, `${name}.png`));
      return [name, `data:image/png;base64,${bytes.toString("base64")}`];
    } catch {
      // A role without a face is drawn without a face; the panel never
      // makes one up.
      return [name, null];
    }
  }),
);
const AVATAR_JSON = JSON.stringify(AVATARS);

const short = (text, max = 200) => {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

const hhmm = (ms) => {
  if (!ms) return "--:--:--";
  const date = new Date(ms);
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

function readOnly(path) {
  if (!existsSync(path)) return null;
  try {
    return new Database(path, { readonly: true, fileMustExist: true });
  } catch {
    return null;
  }
}

// ------------------------------------------------------------- the rounds
/**
 * The round directories of the host.
 *
 * Two layouts are read, and neither of them is guessed:
 *
 *   - the runtime data root of the newer releases groups the rounds by
 *     project and by round: `<root>/projects/<project ref>/runs/<run id>`;
 *   - the hosts of the older releases kept one directory per round, flat
 *     under the root of the panel.
 */
function roundRoots() {
  const rounds = [];
  if (!existsSync(LIVE_ROOT)) return rounds;
  for (const entry of readdirSync(LIVE_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = join(LIVE_ROOT, entry.name);
    const runs = join(child, "runs");
    let grouped = false;
    try {
      grouped = existsSync(runs) && statSync(runs).isDirectory();
    } catch {
      grouped = false;
    }
    if (grouped) {
      for (const run of readdirSync(runs, { withFileTypes: true })) {
        if (!run.isDirectory()) continue;
        rounds.push({ name: run.name, project: entry.name, root: join(runs, run.name) });
      }
      continue;
    }
    rounds.push({ name: entry.name, project: null, root: child });
  }
  return rounds;
}

/**
 * The spec of one round.
 *
 * The materials of a round of the newer releases live under `materials/`,
 * and the rounds of the older releases kept them at the root of the round.
 */
function specPathOf(root) {
  const materials = join(root, "materials", "spec", "round-spec.json");
  return existsSync(materials) ? materials : join(root, "spec", "round-spec.json");
}

/** The configuration of one round, in the same two layouts. */
function configPathOf(root) {
  const materials = join(root, "materials", "config", "work-loop.config.json");
  return existsSync(materials) ? materials : join(root, "config", "work-loop.config.json");
}

/**
 * Where the store of the isolated instance of a round is.
 *
 * The naming convention under the temporary root is only the fallback:
 * a round may keep its instance somewhere else (an external trial root,
 * for instance). The round spec says where it is, and the spec wins.
 */
function instanceDbCandidates(round) {
  const candidates = [];
  const spec = specPathOf(round.root);
  if (existsSync(spec)) {
    try {
      const parsed = JSON.parse(readFileSync(spec, "utf8"));
      const dir = parsed?.instance_data_dir ?? parsed?.instanceDataDir;
      if (typeof dir === "string" && dir.trim() !== "") {
        candidates.push(join(dir, "opencode.db"));
      }
    } catch {
      /* a broken spec falls back to the convention */
    }
  }
  candidates.push(join(TEMP_ROOT, `maef-${round.name}`, "instance-data", "opencode.db"));
  return candidates;
}

/**
 * The temporary root of a round: the round spec names it, the naming
 * convention under the temporary root of the panel is the fallback.
 */
function tempRootOf(round) {
  const spec = specPathOf(round.root);
  if (existsSync(spec)) {
    try {
      const parsed = JSON.parse(readFileSync(spec, "utf8"));
      const root = parsed?.temp_root ?? parsed?.tempRoot;
      if (typeof root === "string" && root.trim() !== "") return root;
    } catch {
      /* a broken spec falls back to the convention */
    }
  }
  return join(TEMP_ROOT, `maef-${round.name}`);
}

/**
 * The moment the ledger of a round last changed.
 *
 * A SQLite database in WAL mode writes into `work-loop.db-wal`, so the
 * moment of the file itself is not the moment of the last record. The
 * database and its write-ahead log together are the truth. The shared
 * memory file is not: it is touched by every reader, so it says
 * nothing about the last record.
 */
function ledgerTouched(path) {
  let touched = 0;
  for (const suffix of ["", "-wal"]) {
    try {
      touched = Math.max(touched, statSync(path + suffix).mtimeMs);
    } catch {
      /* a file that is not there is not a moment */
    }
  }
  return touched;
}

function listRounds() {
  const rounds = [];
  for (const entry of roundRoots()) {
    const ledger = join(entry.root, "run", "work-loop.db");
    if (!existsSync(ledger)) continue;
    const instance =
      instanceDbCandidates(entry).find((candidate) => existsSync(candidate)) ?? null;
    rounds.push({
      name: entry.name,
      project: entry.project,
      key: entry.project === null ? entry.name : `${entry.project}/${entry.name}`,
      root: entry.root,
      ledger,
      instance,
      touched: ledgerTouched(ledger),
    });
  }
  rounds.sort((a, b) => b.touched - a.touched);
  return rounds;
}

// ------------------------------------------------------------ disk and life
const sizeCache = new Map();

function dirSize(path) {
  if (!existsSync(path)) return 0;
  let total = 0;
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const child = join(current, entry.name);
      if (entry.isDirectory()) walk(child);
      else {
        try {
          total += statSync(child).size;
        } catch {
          /* a file that vanished is not a fact */
        }
      }
    }
  };
  walk(path);
  return total;
}

function sizesOf(round) {
  const cached = sizeCache.get(round.key);
  if (cached !== undefined && Date.now() - cached.at < 60_000) return cached.value;
  const value = {
    build: dirSize(round.root),
    temp: dirSize(tempRootOf(round)),
  };
  sizeCache.set(round.key, { at: Date.now(), value });
  return value;
}

function portAlive(port) {
  return new Promise((resolve) => {
    if (!Number.isFinite(port) || port <= 0) {
      resolve(false);
      return;
    }
    const socket = connect({ host: "127.0.0.1", port });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(800);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

// ------------------------------------------------------------- the ledger
function readLedger(path) {
  const db = readOnly(path);
  if (db === null) return null;
  try {
    const run = db.prepare("select * from work_loop_runs").get() ?? null;
    const dispatches = db.prepare("select * from work_loop_dispatches order by seq").all();
    const intents = db.prepare("select * from work_loop_intents").all();
    const reports = db.prepare("select * from work_loop_reports").all();
    const pauses = db.prepare("select * from work_loop_pauses").all();
    const bindings = db.prepare("select * from work_loop_bindings").all();
    const events = db
      .prepare(
        "select seq, kind, detail, created_at from work_loop_events where kind <> 'dispatch.waiting' order by seq",
      )
      .all();
    const kinds = db.prepare("select kind, count(*) as c from work_loop_events group by kind").all();
    // The moment of the last record of the round, whatever its kind. It
    // is the end of the evidence of a round that stopped.
    const lastEventAt =
      db.prepare("select max(created_at) as t from work_loop_events").get()?.t ?? null;
    return { run, dispatches, intents, reports, pauses, bindings, events, kinds, lastEventAt };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

// --------------------------------------------------------- the three roles
function recentActivity(db, sessionId, limit = 8) {
  let rows = [];
  try {
    rows = db
      .prepare(
        "select type, time_created, data from session_message where session_id = ? order by seq desc limit ?",
      )
      .all(sessionId, limit);
  } catch {
    return [];
  }
  const items = [];
  for (const row of rows) {
    const parsed = safeParse(row.data);
    const content = Array.isArray(parsed.content) ? parsed.content : [];
    for (const part of content) {
      if (part?.type === "tool") {
        const state = part.state ?? {};
        const command =
          state.input?.command ?? state.input?.filePath ?? state.input?.pattern ?? "";
        items.push({
          kind: `tool:${part.name}`,
          status: state.status ?? "",
          text: short(command, 240),
          at: row.time_created,
        });
      } else if (part?.type === "text" && typeof part.text === "string" && part.text.trim() !== "") {
        items.push({ kind: "回答", status: "", text: short(part.text, 500), at: row.time_created });
      } else if (
        part?.type === "reasoning" &&
        typeof part.text === "string" &&
        part.text.trim() !== ""
      ) {
        items.push({ kind: "思考", status: "", text: short(part.text, 320), at: row.time_created });
      }
    }
  }
  return items.slice(0, 8);
}

/**
 * The runtime of every dispatch of one round, by role.
 *
 * The counting itself lives in `runtime-duration.mjs`, where a test can
 * check it; this file only reads the ledger and hands it over.
 */

function readSessions(path, roleBySession) {
  const db = readOnly(path);
  if (db === null) return [];
  try {
    const sessions = db.prepare("select * from session_v2 order by time_created").all();
    return sessions.map((session) => {
      let messages = 0;
      try {
        messages = db
          .prepare("select count(*) as c from session_message where session_id = ?")
          .get(session.id).c;
      } catch {
        messages = 0;
      }
      let model = "";
      try {
        const selection = safeParse(session.model);
        model = typeof selection.providerID === "string" && typeof selection.id === "string"
          ? `${selection.providerID}/${selection.id}` : "unknown";
      } catch {
        model = "";
      }
      return {
        id: session.id,
        role: roleBySession.get(session.id) ?? null,
        model,
        directory: session.directory ?? "",
        messages,
        created: session.time_created,
        updated: session.time_updated,
        busy: session.time_busy ?? null,
        idle: session.time_idle ?? null,
        activity: recentActivity(db, session.id),
      };
    });
  } catch {
    return [];
  } finally {
    db.close();
  }
}

/**
 * The runtime of every role over every round that came before this one.
 *
 * The numbers come from the ledger of the host, so a round whose
 * instance is gone is still counted. The rounds whose ledger cannot be
 * read are not guessed: they are left out and the panel says how many.
 */
const runtimeCache = new Map();

/**
 * Drop the entries of the rounds that are not on the list any more, so
 * that the cache of the panel does not grow without a bound.
 */
function pruneRuntimeCache(rounds) {
  const alive = new Set(rounds.map((round) => `${round.key}:${round.touched}`));
  for (const key of [...runtimeCache.keys()]) {
    if (!alive.has(key)) runtimeCache.delete(key);
  }
}

function runtimeOfRound(round, now) {
  const key = `${round.key}:${round.touched}`;
  let runtime = runtimeCache.get(key);
  if (runtime === undefined) {
    const ledger = readLedger(round.ledger);
    runtime = ledger === null ? null : splitRuntime(ledger);
    runtimeCache.set(key, runtime);
  }
  return runtime === null ? null : materialize(runtime, now);
}

function runtimeOverRounds(rounds, skipKey, now) {
  pruneRuntimeCache(rounds);
  const read = [];
  for (const round of rounds) {
    if (round.key === skipKey) continue;
    read.push({ name: round.name, runtime: runtimeOfRound(round, now) });
  }
  return mergeRuntimes(read);
}

// ------------------------------------------------------------- the timeline
function buildTimeline(ledger) {
  const items = [];
  // the events name a dispatch by its id; the role is known by the dispatch
  const roleByDispatch = new Map();
  for (const dispatch of ledger.dispatches) {
    roleByDispatch.set(dispatch.dispatch_id, dispatch.target_role);
  }
  const roleOf = (dispatchId, fallback) =>
    roleByDispatch.get(dispatchId) ?? fallback ?? null;

  for (const event of ledger.events) {
    const detail = safeParse(event.detail);
    const at = Date.parse(event.created_at);
    const name = (role) => ROLE_NAMES[role] ?? (role ?? "未指明角色");

    if (event.kind === "run.started") {
      items.push({ at, kind: "run", text: "运行开始", detail: `预算 ${detail.budget_total} 次派发` });
    } else if (event.kind === "run.completed") {
      items.push({ at, kind: "ok", text: "运行完成（工作循环 completed）" });
    } else if (event.kind === "run.paused") {
      items.push({ at, kind: "bad", text: "运行被暂停（宿主按契约停下）" });
    } else if (event.kind === "dispatch.sent") {
      items.push({
        at,
        kind: "send",
        text: `宿主把这一轮任务发给 ${name(detail.target_role)}`,
        detail: detail.message_key ? `消息键 ${detail.message_key.slice(0, 12)}…` : "",
      });
    } else if (event.kind === "intent.accepted") {
      const from = roleOf(detail.dispatch_id);
      const to = detail.target_role;
      items.push({
        at,
        kind: "intent",
        text:
          detail.decision === "summarize"
            ? `${name(from)} 交回 intent：收口总结`
            : `${name(from)} 交回 intent（派工单）：下一步派给 ${name(to)}`,
        detail: `决定 ${detail.decision}`,
      });
    } else if (event.kind === "report.accepted") {
      items.push({
        at,
        kind: "report",
        text: `${name(detail.role ?? roleOf(detail.dispatch_id))} 交回 report（回执）`,
        detail: detail.outcome ? `结论 ${detail.outcome}` : "",
      });
    } else if (event.kind === "dispatch.updated" && detail.status === "completed") {
      items.push({
        at,
        kind: "done",
        text: `${name(roleOf(detail.dispatch_id))} 的这一轮回答完毕`,
      });
    }
  }
  return items;
}

// ------------------------------------------------------------- the state
async function stateOf(roundKey) {
  const rounds = listRounds();
  if (rounds.length === 0) return { rounds: [], round: null };
  const chosen = rounds.find((round) => round.key === roundKey) ?? rounds[0];
  const ledger = readLedger(chosen.ledger);
  const run = ledger?.run ?? null;

  const roleBySession = new Map();
  for (const binding of ledger?.bindings ?? []) {
    roleBySession.set(binding.session_id, binding.role);
  }

  let elapsed = null;
  let total = null;
  if (run?.started_at && run?.deadline_at) {
    const started = Date.parse(run.started_at);
    const deadline = Date.parse(run.deadline_at);
    elapsed = Math.max(0, Math.round((Date.now() - started) / 1000));
    total = Math.round((deadline - started) / 1000);
  }

  // is the round still running? the ports of its own configuration say so
  let instancePort = null;
  const configPath = configPathOf(chosen.root);
  if (existsSync(configPath)) {
    try {
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      instancePort = Number(new URL(config.base_url).port);
    } catch {
      instancePort = null;
    }
  }
  const alive = await portAlive(instancePort);
  const sizes = sizesOf(chosen);

  const sessions =
    chosen.instance === null ? [] : readSessions(chosen.instance, roleBySession);

  // The runtime of every role over the rounds that came before this one,
  // and the runtime of this round itself. Both come from the ledger of
  // the host: one dispatch is one run of a role.
  const now = Date.now();
  const here = ledger === null ? { perRole: new Map(), open: 0 } : materialize(splitRuntime(ledger), now);
  const history = runtimeOverRounds(rounds, chosen.key, now);

  // The numbers of one role: this round and the whole history.
  const roleRuntime = (role) => roleRuntimeOf(here, history, role);

  const sessionByRole = new Map();
  for (const session of sessions) {
    if (session.role && !sessionByRole.has(session.role)) sessionByRole.set(session.role, session);
  }
  const cards = ["orchestrator", "builder", "guardian"].map((role) => {
    const runtime = roleRuntime(role);
    const session = sessionByRole.get(role) ?? null;
    return {
      role,
      sessionId: session?.id ?? null,
      model: session?.model ?? "",
      messages: session?.messages ?? 0,
      updated: session?.updated ?? null,
      busy: session?.busy ?? null,
      idle: session?.idle ?? null,
      activity: session?.activity ?? [],
      ...runtime,
    };
  });

  return {
    businessOverview: buildBusinessOverview(readBusinessLedgers(rounds, Database), run?.run_id, { runId: run?.run_id, alive, sessions }),
    rounds: rounds.map((round) => ({
      name: round.name,
      key: round.key,
      project: round.project,
      hasInstance: round.instance !== null,
      touched: round.touched,
    })),
    round: {
      name: chosen.name,
      key: chosen.key,
      project: chosen.project,
      runId: run?.run_id ?? null,
      state: run?.state ?? null,
      budget: {
        consumed: run?.budget_consumed ?? null,
        reserved: run?.budget_reserved ?? null,
        total: run?.budget_total ?? null,
      },
      elapsed,
      total,
      startedAt: run?.started_at ?? null,
      deadlineAt: run?.deadline_at ?? null,
      lastEvent: ledger?.events?.[ledger.events.length - 1] ?? null,
      eventKinds: ledger?.kinds ?? [],
      instancePort,
      alive,
      disk: sizes,
      cards,
      dispatches: (ledger?.dispatches ?? []).map((dispatch) => ({
        seq: dispatch.seq,
        source: dispatch.source,
        role: dispatch.target_role,
        status: dispatch.status,
        hasIntent: Boolean(dispatch.intent_ref),
        hasReport: Boolean(dispatch.report_ref),
        budget: dispatch.budget_cost,
        createdAt: dispatch.created_at,
      })),
      intents: (ledger?.intents ?? []).map((intent) => {
        const body = safeParse(intent.body);
        return {
          decision: body.decision ?? "-",
          target: body.target_role ?? "-",
          reason: short(body.reason, 400),
          instruction: short(body.instruction, 700),
          knownState: short(body.known_state, 500),
          nextSteps: Array.isArray(body.next_steps)
            ? body.next_steps.map((step) => short(step, 220))
            : [],
          unknown: Array.isArray(body.unknown_effects)
            ? body.unknown_effects.map((step) => short(step, 260))
            : [],
        };
      }),
      reports: (ledger?.reports ?? []).map((report) => {
        const body = safeParse(report.body);
        return {
          role: report.role ?? body.role ?? "-",
          outcome: body.outcome ?? "-",
          summary: short(body.summary, 1200),
          artifacts: Array.isArray(body.artifacts) ? body.artifacts : [],
          findings: Array.isArray(body.findings)
            ? body.findings.map((finding) => short(finding, 300))
            : [],
        };
      }),
      pauses: (ledger?.pauses ?? []).map((pause) => ({
        reason: pause.reason,
        evidence: short(pause.evidence, 400),
        createdAt: pause.created_at,
      })),
      timeline: ledger ? buildTimeline(ledger) : [],
      sessions: sessions.map((session) => ({
        id: session.id,
        role: session.role,
        model: session.model,
        messages: session.messages,
        created: session.created,
        updated: session.updated,
        busy: session.busy,
        idle: session.idle,
        activity: session.activity,
      })),
      // How many rounds the total is built from, so that a number is never
      // read as more than it is, and how many dispatches are still running.
      runtimeRounds: history.counted + 1,
      runtimeRoundsUnreadable: history.unreadable,
      runtimeOpen: here.open + history.open,
    },
  };
}

// ------------------------------------------------------------- the server
const PAGE = `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8" />
<title>MAEF 实时面板</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 16px 20px 40px; background: #0f1216; color: #dfe4ea;
         font: 14px/1.65 "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; }
  h1 { font-size: 18px; margin: 0; letter-spacing: .5px; }
  h2 { font-size: 14px; margin: 24px 0 8px; color: #9fb0c0; font-weight: 600; }
  h3 { font-size: 13px; margin: 0 0 4px; color: #cbd5df; }
  .bar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap;
         padding: 10px 12px; background: #161b21; border: 1px solid #232b34;
         border-radius: 8px; margin-bottom: 12px; }
  .pill { padding: 2px 10px; border-radius: 999px; font-weight: 600; font-size: 12px; }
  .s-completed { background: #1f5c3a; color: #b9f0d2; }
  .s-active    { background: #1d4a72; color: #bfe0ff; }
  .s-paused    { background: #6b4a12; color: #ffe0a3; }
  .s-failed    { background: #6d2020; color: #ffbcbc; }
  .s-idle      { background: #333a43; color: #c8d2dc; }
  .muted { color: #8d9bab; }
  .tiny  { font-size: 12px; }
  .card { background: #161b21; border: 1px solid #232b34; border-radius: 8px;
          padding: 10px 12px; margin-bottom: 9px; }
  .card h3 { color: #e7edf3; }
  .who { font-weight: 600; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #212932;
           vertical-align: top; font-size: 13px; }
  th { color: #8d9bab; font-weight: 600; }
  .act { border-left: 2px solid #2b3540; padding: 4px 0 4px 9px; margin: 5px 0;
         color: #c6d0da; }
  .act .k { color: #7fb3e8; font-size: 12px; }
  .act.think .k { color: #b58fd8; }
  .act.tool .k { color: #e0b062; }
  .act.answer .k { color: #7fd39a; }
  code { background: #0b0e11; padding: 1px 5px; border-radius: 4px;
         color: #9ad3a8; font-size: 12px; }
  .ok { color: #7fd39a; } .bad { color: #ef8b8b; } .warn { color: #e0b062; }
  select { background: #161b21; color: #dfe4ea; border: 1px solid #2b3540;
           border-radius: 6px; padding: 4px 8px; }
  /* 时间轴 */
  .tl { border-left: 2px solid #262f39; margin-left: 7px; padding-left: 16px; }
  .tl-item { position: relative; margin: 0 0 12px; }
  .tl-item::before { content: ""; position: absolute; left: -22px; top: 6px;
                     width: 9px; height: 9px; border-radius: 50%; background: #3b4753; }
  .tl-item.send::before { background: #4a90d9; }
  .tl-item.intent::before { background: #b58fd8; }
  .tl-item.report::before { background: #7fd39a; }
  .tl-item.done::before { background: #6f7d8a; }
  .tl-item.ok::before { background: #7fd39a; }
  .tl-item.bad::before { background: #ef8b8b; }
  .tl-time { color: #7e8b98; font-size: 12px; }
  .legend { font-size: 12.5px; color: #a9b6c2; }
  .legend b { color: #dfe4ea; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  @media (max-width: 1100px) { .grid2 { grid-template-columns: 1fr; } }
  /* 卡通头像 */
  .avatar { border-radius: 8px; background: #10141a; vertical-align: middle; }
  .avatar-sm { width: 18px; height: 18px; margin-right: 5px; vertical-align: -3px; }
  .avatar-lg { width: 34px; height: 34px; margin-right: 8px; vertical-align: -9px; }
  .sess-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .sess-head h3 { margin: 0; }
</style>
</head>
<body>
  <div class="bar">
    <h1>MAEF 实时面板</h1>
    <select id="picker"></select>
    <span id="state"></span>
    <span id="budget" class="muted"></span>
    <span id="life" class="muted"></span>
    <span id="disk" class="muted"></span>
    <span id="clock" class="muted"></span>
    <span class="muted" style="margin-left:auto">只读 · 每 2 秒刷新</span>
  </div>
  <div id="body"></div>
<script>
const renderBusinessOverview = ${renderBusinessOverview.toString()};
const el = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const ROLE = { orchestrator: "Morgan", builder: "Leo", guardian: "Claire" };
const AVATAR = ${AVATAR_JSON};
const AVATAR_ROLE = { orchestrator: "morgan", builder: "leo", guardian: "claire" };
const roleName = (r) => ROLE[r] ?? (r ?? "-");
const avatarTag = (role, cls) => {
  const key = AVATAR_ROLE[role];
  const url = key ? AVATAR[key] : null;
  return url ? '<img class="' + cls + '" src="' + url + '" alt="" />' : "";
};
const dur = (ms) => {
  // Zero is a fact (the role has not worked yet), not a missing value.
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "--:--:--";
  const total = Math.floor(ms / 1000);
  const p = (v) => String(v).padStart(2, "0");
  return p(Math.floor(total / 3600)) + ":" + p(Math.floor((total % 3600) / 60)) + ":" + p(total % 60);
};
const hhmm = (ms) => {
  if (!ms) return "--:--:--";
  const d = new Date(ms);
  const p = (v) => String(v).padStart(2, "0");
  return p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
};
let current = "";

async function refresh() {
  let data;
  try {
    const res = await fetch("/api/state" + (current ? "?round=" + encodeURIComponent(current) : ""), { cache: "no-store" });
    data = await res.json();
  } catch (error) {
    el("body").innerHTML = '<div class="card bad">读取失败：' + esc(error.message) + "</div>";
    return;
  }
  if (!data.round) { el("body").innerHTML = '<div class="card">还没有任何一轮带工具的运行。</div>'; return; }
  const r = data.round;
  current = r.key ?? r.name;

  const picker = el("picker");
  picker.innerHTML = data.rounds.map((x) => {
    const key = x.key ?? x.name;
    const label = x.project ? x.project + " / " + x.name : x.name;
    return '<option value="' + esc(key) + '"' + (key === current ? " selected" : "") + ">" + esc(label) + "</option>";
  }).join("");
  picker.onchange = () => { current = picker.value; refresh(); };

  const state = r.state ?? "-";
  el("state").innerHTML = '<span class="pill s-' + esc(state) + '">' + esc(state) + "</span>";
  el("budget").textContent = "预算 " + (r.budget.consumed ?? "-") + "/" + (r.budget.total ?? "-") + " 次派发 · 用时 " + (r.elapsed ?? "-") + "s";
  el("life").innerHTML = r.alive
    ? '<span class="warn">实例还活着（端口 ' + esc(r.instancePort) + "）</span>"
    : '<span class="ok">已停止，无进程占用</span>';
  el("disk").textContent = "占盘 " + (r.disk.build / 1048576).toFixed(1) + " MB（仓库） + " + (r.disk.temp / 1048576).toFixed(1) + " MB（临时）";
  el("clock").textContent = "更新于 " + hhmm(Date.now());

  let html = renderBusinessOverview(data.businessOverview);

  // ---- 这张表是什么
  html += '<div class="card legend"><b>这张表怎么读：</b>'
    + '<div>· <b>下拉框</b>＝每一轮带工具的真实运行（run-01 起）。每轮都有自己的账本、数据库和证据，<b>跑完就停，不会占着内存或进程</b>，只会留下磁盘上的记录。</div>'
    + '<div>· <b>状态</b>：<code>active</code>＝还在跑；<code>completed</code>＝三角色闭环走完；<code>paused</code>＝宿主按契约暂停（例如某角色的回执不合规）。</div>'
    + '<div>· <b>派发</b>＝宿主和角色之间的一次问答，不是人数。同一个角色会被多次派发：Morgan 先派工单，收完 Leo 的回执再派下一单，收完 Claire 的回执再收口，所以"Morgan"会出现 3 次。</div>'
    + '<div>· <b>intent</b>＝Morgan 交回的<b>派工单</b>（下一步派给谁、为什么、已核实的事实）。<b>report</b>＝Leo / Claire 交回的<b>回执</b>（做了什么、结论、有没有缺陷）。一去一回就是一轮。</div>'
    + "</div>";

  // ---- 三个真实会话（放在时间轴的上方）
  html += "<h2>三个真实会话（谁是谁）</h2>";
  html += "<div class='tiny muted'>时长口径：<b>一次派发算一次运行</b> —— 从宿主把任务发出去的那一刻起算，到这次派发结束（完成 / 被拒 / 失败）为止。"
    + "「本次运行时长」＝本轮里这个角色所有派发的时长之和；「总运行时长」＝这个角色在所有轮次里所有派发的时长之和（当前共 "
    + r.runtimeRounds + " 个轮次进了统计"
    + (r.runtimeRoundsUnreadable > 0 ? "，另有 " + r.runtimeRoundsUnreadable + " 个轮次的账本读不出来，未计入" : "")
    + (r.runtimeOpen > 0 ? "；其中 " + r.runtimeOpen + " 次派发还没收到结束记录，按「进行中」算到当前时间" : "")
    + "）。数字来自每一轮的宿主账本，跟实例数据还在不在没有关系。</div>";
  html += "<div class='grid2'>";
  for (const c of r.cards) {
    const working = c.busy && (!c.idle || c.idle < c.busy);
    html += '<div class="card"><div class="sess-head"><h3>' + avatarTag(c.role, "avatar avatar-lg")
      + "<span>" + esc(roleName(c.role)) + "</span></h3>"
      + '<span class="pill s-' + (working ? "active" : "idle") + '">' + (working ? "工作中" : "空闲") + "</span></div>"
      + "<div class='tiny muted'>总运行时长 " + dur(c.totalMs) + " · 本次运行时长 " + dur(c.roundMs) + "</div>"
      + "<div class='tiny muted'>本轮 " + c.roundCount + " 次派发 · 累计 " + c.totalCount + " 次派发"
      + (c.open > 0 ? "（其中 " + c.open + " 次还在进行中）" : "") + "</div>"
      + (c.sessionId
        ? "<div class='tiny muted'>" + esc(c.sessionId) + "</div>"
          + "<div class='tiny muted'>" + esc(c.model) + " · " + c.messages + " 条消息 · 最近更新 " + hhmm(c.updated) + "</div>"
        : "<div class='tiny muted'>（本轮没有留下会话记录，时长按账本里的派发算）</div>");
    if (c.activity.length === 0) html += "<div class='tiny muted'>（还没有消息）</div>";
    for (const a of c.activity) {
      const cls = a.kind.startsWith("tool") ? "tool" : (a.kind === "思考" ? "think" : "answer");
      html += "<div class='act " + cls + "'><span class='k'>" + hhmm(a.at) + " " + esc(a.kind) + (a.status ? "·" + esc(a.status) : "") + "</span> " + esc(a.text) + "</div>";
    }
    html += "</div>";
  }
  html += "</div>";

  // ---- 时间轴
  html += "<h2>时间轴（谁在什么时候把什么交给谁）</h2><div class='card'><div class='tl'>";
  for (const item of r.timeline) {
    html += "<div class='tl-item " + esc(item.kind) + "'><span class='tl-time'>" + hhmm(item.at) + "</span> · "
      + esc(item.text) + (item.detail ? " <span class='muted tiny'>（" + esc(item.detail) + "）</span>" : "") + "</div>";
  }
  html += "</div></div>";

  // ---- 派发表
  html += "<h2>宿主账本：派发（一次问答 = 一行）</h2><div class='card'><table>"
    + "<tr><th>#</th><th>发给谁</th><th>来自</th><th>状态</th><th>交回</th><th>预算</th></tr>";
  for (const d of r.dispatches) {
    html += "<tr><td>" + d.seq + "</td><td>" + esc(roleName(d.role)) + "</td><td class='muted'>"
      + esc(d.source === "contract" ? "任务书（宿主）" : roleName(d.source)) + "</td><td>"
      + esc(d.status) + "</td><td>"
      + (d.hasIntent ? "intent" : (d.hasReport ? "report" : "-")) + "</td><td>" + esc(d.budget) + "</td></tr>";
  }
  html += "</table></div>";

  // ---- 意图 / 报告
  if (r.intents.length) {
    html += "<h2>intent ＝ Morgan 的派工单</h2>";
    for (const i of r.intents) {
      html += "<div class='card'><h3>决定 <code>" + esc(i.decision) + "</code> · 下一步派给 " + esc(roleName(i.target)) + "</h3>"
        + "<div class='tiny muted'>为什么：" + esc(i.reason) + "</div>"
        + "<div class='tiny muted'>已核实：" + esc(i.knownState) + "</div>"
        + "<div class='tiny muted'>交代：" + esc(i.instruction) + "</div>";
      if (i.nextSteps.length) html += "<div class='tiny muted'>下一步：" + esc(i.nextSteps.join(" / ")) + "</div>";
      if (i.unknown.length) html += "<div class='tiny warn'>仍未知：" + esc(i.unknown.join(" / ")) + "</div>";
      html += "</div>";
    }
  }
  if (r.reports.length) {
    html += "<h2>report ＝ 角色交回的回执</h2>";
    for (const p of r.reports) {
      html += "<div class='card'><h3>" + esc(roleName(p.role)) + " · 结论 <code>" + esc(p.outcome) + "</code></h3>"
        + "<div class='tiny muted'>" + esc(p.summary) + "</div>";
      if (p.artifacts.length) html += "<div class='tiny'>改动的文件：" + esc(p.artifacts.join(", ")) + "</div>";
      for (const f of p.findings) html += "<div class='act answer'><span class='k'>finding</span> " + esc(f) + "</div>";
      html += "</div>";
    }
  }
  if (r.pauses.length) {
    html += "<h2>暂停</h2>";
    for (const p of r.pauses) html += "<div class='card'><span class='bad'>" + esc(p.reason) + "</span><br/><span class='tiny muted'>" + esc(p.evidence) + "</span></div>";
  }

  el("body").innerHTML = html;
}
refresh();
setInterval(refresh, 2000);
</script>
</body>
</html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  if (url.pathname === "/api/health") {
    // The question of the launcher of the package: "are you the panel that
    // was started for this data root?". The instance is the value that the
    // launcher invented when it started this panel, so the answer can only
    // come from this panel and not from another program that happens to
    // hold the port.
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        panel: "maef-live-panel",
        instance: process.env.MAEF_PANEL_INSTANCE ?? null,
        pid: process.pid,
        port: PORT,
        root: LIVE_ROOT,
      }),
    );
    return;
  }
  if (url.pathname === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(PAGE);
    return;
  }
  if (url.pathname === "/api/state") {
    stateOf(url.searchParams.get("round") ?? undefined)
      .then((state) => {
        response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        response.end(JSON.stringify(state));
      })
      .catch((error) => {
        response.writeHead(500, { "content-type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: error.message }));
      });
    return;
  }
  response.writeHead(404);
  response.end("not found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`MAEF live panel on http://127.0.0.1:${PORT}`);
});
