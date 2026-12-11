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
import { judgeRound, judgeSentence, pickDataRoot } from "./round-state.mjs";
import { readLatestTerminalRow } from "./round-terminal.mjs";
import { escapeHtml, formatDuration, formatStamp } from "./web-format.mjs";
import { materialize, roleRuntime as roleRuntimeOf, safeParse, splitRuntime } from "./runtime-duration.mjs";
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
const LIVE_ROOT_CONFIGURED = process.env.MAEF_PANEL_ROOT ?? join(REPO, "build", "three-role-live");
/** The temporary root of the owner, where the isolated instance of a round lives. */
const TEMP_ROOT =
  process.env.MAEF_PANEL_TEMP_ROOT ?? process.env.MAEF_OPENCODE_TEMP_ROOT ?? join(tmpdir(), "opencode");
const PORT = Number(process.argv[2] ?? 52700);

/**
 * The data root the panel actually reads.
 *
 * A data root that points one level too high finds no round at all, and
 * the page then says that nothing has ever run here — which reads
 * exactly like a machine that never ran. When the `projects` directory
 * is under the root, the panel goes down into it, and the page says
 * which root it reads and how many rounds it found there, so that "no
 * round here" and "the root points at the wrong place" do not look the
 * same.
 */
let liveRootCache = null;
function liveRoot() {
  if (liveRootCache !== null) return liveRootCache;
  let hasProjects = false;
  try {
    hasProjects = existsSync(join(LIVE_ROOT_CONFIGURED, "projects")) &&
      statSync(join(LIVE_ROOT_CONFIGURED, "projects")).isDirectory();
  } catch {
    hasProjects = false;
  }
  liveRootCache = { ...pickDataRoot(LIVE_ROOT_CONFIGURED, hasProjects), configured: LIVE_ROOT_CONFIGURED };
  return liveRootCache;
}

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
  const root = liveRoot().root;
  if (!existsSync(root)) return rounds;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = join(root, entry.name);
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
      instanceTouched: instance === null ? 0 : ledgerTouched(instance),
    });
  }
  rounds.sort((a, b) => b.touched - a.touched);
  return rounds;
}

/**
 * The terminal row of a round, when the round wrote one.
 *
 * The rows live in the directory of the round, one file each, and the
 * last one is the state of the round. They are read apart from the
 * ledger, because the ledger has no column for the end of a round: a
 * round that ended with its process lost kept the state `active` there,
 * and the panel called such a round suspected stuck while it had ended
 * long ago.
 */
function terminalRowOf(round) {
  const row = readLatestTerminalRow(round.root);
  if (row === null) return null;
  return {
    state: row.state,
    endedAt: row.ended_at,
    resumable: row.resumable,
    reason: row.reason,
    detail: row.detail,
  };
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
 * The ledger of a round, kept by the moment it last changed.
 *
 * The panel reads the disk every two seconds. Reading the ledgers of
 * every round on every read was the cost that the owner saw: the first
 * answer took four seconds and every one after it still walked the disk
 * of the rounds that were not changing. A ledger that did not change is
 * read once and then kept; a ledger that changed is read again.
 */
const ledgerCache = new Map();

function pruneLedgerCache(rounds) {
  const alive = new Set(rounds.map((round) => `${round.key}:${round.touched}`));
  for (const key of [...ledgerCache.keys()]) {
    if (!alive.has(key)) ledgerCache.delete(key);
  }
}

function ledgerOf(round) {
  const key = `${round.key}:${round.touched}`;
  if (ledgerCache.has(key)) return ledgerCache.get(key);
  const ledger = readLedger(round.ledger);
  ledgerCache.set(key, ledger);
  return ledger;
}

/**
 * The runtime of a round, by role.
 *
 * The counting itself lives in `runtime-duration.mjs`, where a test can
 * check it; this file only reads the ledger and hands it over.
 *
 * A round whose process is still there is counted up to now; a round
 * that stopped is counted up to its own last record.
 */
const runtimeCache = new Map();

function runtimeOfRound(round, alive) {
  const key = `${round.key}:${round.touched}:${alive ? "live" : "frozen"}`;
  let runtime = runtimeCache.get(key);
  if (runtime === undefined) {
    const ledger = ledgerOf(round);
    runtime = ledger === null ? null : splitRuntime(ledger, { bound: alive ? null : undefined });
    runtimeCache.set(key, runtime);
  }
  return runtime;
}

/**
 * The sessions of a round, kept by the moment the store of the instance
 * last changed.
 *
 * The store of the instance changes while a round runs, and does not
 * change at all once the round is over. Reading it again every two
 * seconds when nothing has changed is the other half of the cost that
 * the owner saw on the page.
 */
const sessionCache = new Map();

function pruneSessionCache(rounds) {
  const alive = new Set(rounds.map((round) => `${round.key}:${round.touched}:${round.instanceTouched}`));
  for (const key of [...sessionCache.keys()]) {
    if (!alive.has(key)) sessionCache.delete(key);
  }
}

function sessionsOf(round, roleBySession) {
  if (round.instance === null) return [];
  const key = `${round.key}:${round.touched}:${round.instanceTouched}`;
  if (sessionCache.has(key)) return sessionCache.get(key);
  const sessions = readSessions(round.instance, roleBySession);
  sessionCache.set(key, sessions);
  return sessions;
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
/**
 * The state of one round, and the list of the rounds.
 *
 * A round that is asked for by a name that does not exist is not
 * answered with another round. The panel used to fall back to the first
 * round of the list, so a request for a round that was never there
 * showed a round that was, and the page read as if it were the one that
 * had been asked for.
 */
async function stateOf(roundKey) {
  const rounds = listRounds();
  const root = liveRoot();
  pruneLedgerCache(rounds);
  pruneSessionCache(rounds);

  const rootInfo = {
    path: root.root,
    configured: root.configured,
    adjusted: root.adjusted,
  };

  // The list of the rounds is what the picker shows. Every entry says
  // what the round is and when it last wrote something, so that the
  // round that is picked can be told apart from the others.
  const list = rounds.map((round) => {
    const ledger = ledgerOf(round);
    const info = judgeRound({
      state: ledger?.run?.state ?? null,
      terminalRow: terminalRowOf(round),
      startedAt: ledger?.run?.started_at ?? null,
      deadlineAt: ledger?.run?.deadline_at ?? null,
      lastEventAt: ledger?.lastEventAt ?? null,
      alive: null,
    });
    return {
      name: round.name,
      key: round.key,
      project: round.project,
      hasInstance: round.instance !== null,
      touched: round.touched,
      state: info.state,
      status: info.status,
      label: info.label,
      lastActivityAt: info.lastActivityAt,
      idleMs: info.idleMs,
    };
  });

  if (rounds.length === 0) {
    return { rounds: list, round: null, root: rootInfo, roundCount: 0 };
  }

  let chosen = null;
  if (typeof roundKey === "string" && roundKey !== "") {
    chosen = rounds.find((round) => round.key === roundKey) ?? null;
    if (chosen === null) {
      return {
        rounds: list,
        round: null,
        error: "该轮不存在：" + roundKey,
        root: rootInfo,
        roundCount: rounds.length,
      };
    }
  } else {
    chosen = rounds[0];
  }

  const ledger = ledgerOf(chosen);
  const run = ledger?.run ?? null;

  const roleBySession = new Map();
  for (const binding of ledger?.bindings ?? []) {
    roleBySession.set(binding.session_id, binding.role);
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
  const sessions = sessionsOf(chosen, roleBySession);

  // What this round is doing now, and how long it has been going. The
  // time of a round that is over stops at its own last record: the
  // ledger of the host has no column for the end of a round, and the
  // clock of the panel is not evidence.
  const now = Date.now();
  const judgement = judgeRound(
    {
      state: run?.state ?? null,
      terminalRow: terminalRowOf(chosen),
      startedAt: run?.started_at ?? null,
      deadlineAt: run?.deadline_at ?? null,
      lastEventAt: ledger?.lastEventAt ?? null,
      alive,
    },
    { now },
  );

  // The runtime of the three roles in this round: a round that is still
  // running is counted up to now, a round that stopped is counted up to
  // its own last record.
  const runtime = runtimeOfRound(chosen, alive);
  const here = runtime === null ? { perRole: new Map(), open: 0 } : materialize(runtime, now);

  const sessionByRole = new Map();
  for (const session of sessions) {
    if (session.role && !sessionByRole.has(session.role)) sessionByRole.set(session.role, session);
  }
  const cards = ["orchestrator", "builder", "guardian"].map((role) => {
    const numbers = roleRuntimeOf(here, role);
    const session = sessionByRole.get(role) ?? null;
    const busy = session?.busy ?? null;
    const idle = session?.idle ?? null;
    const working = Boolean(busy && (!idle || idle < busy));
    // A round that is over, or whose process is gone, is not "working":
    // the page said "working" for a round that had been dead for hours.
    const phase = judgement.terminal
      ? "已结束"
      : judgement.status === "stuck"
        ? "疑似卡住"
        : working
          ? "工作中"
          : "空闲";
    return {
      role,
      sessionId: session?.id ?? null,
      model: session?.model ?? "",
      messages: session?.messages ?? 0,
      updated: session?.updated ?? null,
      busy,
      idle,
      activity: session?.activity ?? [],
      ms: numbers.ms,
      count: numbers.count,
      open: numbers.open,
      phase,
    };
  });

  return {
    businessOverview: buildBusinessOverview(
      readBusinessLedgers([chosen], Database),
      run?.run_id,
      { runId: run?.run_id, alive, sessions },
    ),
    rounds: list,
    root: rootInfo,
    roundCount: rounds.length,
    round: {
      name: chosen.name,
      key: chosen.key,
      project: chosen.project,
      runId: run?.run_id ?? null,
      state: judgement.state,
      status: judgement.status,
      label: judgement.label,
      sentence: judgeSentence(judgement),
      reasons: judgement.reasons,
      terminal: judgement.terminal,
      terminalState: judgement.terminalState,
      resumable: judgement.resumable,
      terminalReason: judgement.terminalReason,
      terminalDetail: judgement.terminalDetail,
      budget: {
        consumed: run?.budget_consumed ?? null,
        reserved: run?.budget_reserved ?? null,
        total: run?.budget_total ?? null,
      },
      elapsedMs: judgement.elapsedMs,
      limitMs: judgement.limitMs,
      overDeadline: judgement.overDeadline,
      overtimeMs: judgement.overtimeMs,
      startedAt: judgement.startedAt,
      deadlineAt: judgement.deadlineAt,
      lastActivityAt: judgement.lastActivityAt,
      idleMs: judgement.idleMs,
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
          createdAt: intent.created_at ?? null,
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
          createdAt: report.created_at ?? null,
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
      // How many dispatches of this round are still running. The rounds
      // before it are not counted here: the owner ruled on 2026-12-04
      // that the numbers under a round belong to that round.
      runtimeOpen: here.open,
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
  .s-stuck     { background: #6b4a12; color: #ffe0a3; }
  .s-lost      { background: #6b4a12; color: #ffe0a3; }
  .s-refused   { background: #6d2020; color: #ffbcbc; }
  .s-aborted   { background: #333a43; color: #c8d2dc; }
  .s-cancelled { background: #333a43; color: #c8d2dc; }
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
    <span id="root" class="muted"></span>
    <span id="clock" class="muted"></span>
    <span class="muted" style="margin-left:auto">只读 · 有变化时 2 秒刷新，没变化时 8 秒</span>
  </div>
  <div id="body"></div>
<script>
const renderBusinessOverview = ${renderBusinessOverview.toString()};
const escapeHtml = ${escapeHtml.toString()};
const formatStamp = ${formatStamp.toString()};
const formatDuration = ${formatDuration.toString()};
const el = (id) => document.getElementById(id);
const esc = escapeHtml;
const ROLE = { orchestrator: "Morgan", builder: "Leo", guardian: "Claire" };
const AVATAR = ${AVATAR_JSON};
const AVATAR_ROLE = { orchestrator: "morgan", builder: "leo", guardian: "claire" };
const roleName = (r) => ROLE[r] ?? (r ?? "-");
const avatarTag = (role, cls) => {
  const key = AVATAR_ROLE[role];
  const url = key ? AVATAR[key] : null;
  return url ? '<img class="' + cls + '" src="' + url + '" alt="" />' : "";
};
const dur = formatDuration;
const stamp = formatStamp;
let current = "";
let delay = 2000;
let timer = null;
let lastSignature = "";
let busy = false;
let requestSeq = 0;

/** The panel reads every two seconds while something moves, and slows down when nothing does. */
function schedule() {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => { tick(); }, delay);
}

async function tick() {
  const changed = await refresh();
  delay = changed ? 2000 : 8000;
  schedule();
}

async function refresh() {
  // One read at a time, and only the newest answer is used: an answer
  // that arrives after a newer one must not put the page back to the
  // round that was asked for before.
  if (busy) return false;
  busy = true;
  const seq = ++requestSeq;
  let data;
  try {
    const res = await fetch("/api/state" + (current ? "?round=" + encodeURIComponent(current) : ""), { cache: "no-store" });
    data = await res.json();
  } catch (error) {
    busy = false;
    if (seq === requestSeq) el("body").innerHTML = '<div class="card bad">读取失败：' + esc(error.message) + "</div>";
    return false;
  }
  busy = false;
  if (seq !== requestSeq) return false;
  if (data.error) {
    el("body").innerHTML = '<div class="card bad">' + esc(data.error) + "。面板不会替您换成别的轮次，请从左上角重新选一轮。</div>";
    return false;
  }
  if (!data.round) {
    el("body").innerHTML = '<div class="card">还没有任何一轮带工具的运行。数据根：' + esc(data.root?.path ?? "-")
      + "　这个根下找到 " + esc(data.roundCount ?? 0) + " 轮。"
      + (data.root?.adjusted ? "（面板已自动进入 projects 子目录）" : "") + "</div>";
    return false;
  }
  const r = data.round;
  // The choice of the owner is never overwritten by an answer: only an
  // empty choice takes the round that the panel answers with.
  if (!current) current = r.key ?? r.name;
  const signature = [r.key, r.lastActivityAt, r.alive, Math.floor((r.elapsedMs ?? 0) / 1000)].join("|");
  const changed = signature !== lastSignature;
  lastSignature = signature;

  const picker = el("picker");
  picker.innerHTML = data.rounds.map((x) => {
    const key = x.key ?? x.name;
    const label = (x.project ? x.project + " / " : "") + x.name + " · " + (x.label ?? x.state ?? "-")
      + " · 最后活动 " + stamp(x.lastActivityAt);
    return '<option value="' + esc(key) + '"' + (key === current ? " selected" : "") + ">" + esc(label) + "</option>";
  }).join("");
  picker.onchange = () => { current = picker.value; delay = 2000; tick(); };

  const status = r.status ?? r.state ?? "-";
  el("state").innerHTML = '<span class="pill s-' + esc(status) + '">' + esc(r.label ?? status) + "</span>";
  el("budget").textContent = "预算 " + (r.budget.consumed ?? "-") + "/" + (r.budget.total ?? "-") + " 次派发 · 用时 " + dur(r.elapsedMs)
    + (r.limitMs === null || r.limitMs === undefined ? "" : " / 上限 " + dur(r.limitMs))
    + (r.overDeadline ? "（已超时 " + Math.floor((r.overtimeMs ?? 0) / 60000) + " 分钟）" : "");
  el("life").innerHTML = r.alive
    ? '<span class="warn">实例还活着（端口 ' + esc(r.instancePort) + "）</span>"
    : '<span class="ok">已停止，无进程占用</span>';
  el("disk").textContent = "占盘 " + (r.disk.build / 1048576).toFixed(1) + " MB（仓库） + " + (r.disk.temp / 1048576).toFixed(1) + " MB（临时）";
  el("root").textContent = "数据根 " + (data.root?.path ?? "-") + " · " + (data.roundCount ?? 0) + " 轮"
    + (data.root?.adjusted ? "（已自动进入 projects 子目录）" : "");
  el("clock").textContent = "更新于 " + stamp(Date.now());

  let html = '<div class="card"><b>这一轮现在怎么样：</b>' + esc(r.sentence ?? "")
    + "　最后活动时间 " + stamp(r.lastActivityAt)
    + (r.startedAt ? "　开始 " + stamp(r.startedAt) : "")
    + (r.deadlineAt ? "　期限 " + stamp(r.deadlineAt) : "")
    + "</div>";
  html += renderBusinessOverview(data.businessOverview);

  // ---- 这张表是什么
  html += '<div class="card legend"><b>这张表怎么读：</b>'
    + '<div>· <b>下拉框</b>＝每一轮带工具的真实运行。每一项写着这一轮的状态和它最后活动的时间，选中哪一项，下面的数据就是哪一轮的。</div>'
    + '<div>· <b>状态</b>：<code>进行中</code>＝还在跑；<code>已完成</code>＝三角色闭环走完；<code>已暂停</code>＝宿主按契约停下；<code>已中断（可续）</code>＝这一轮已经结束（进程丢了），而且还能接着跑同一轮次；<code>已拒绝</code>＝这一轮被契约拒绝；<code>疑似卡住</code>＝账本还写着在跑，但进程没了、期限过了，或者很久没有新记录。</div>'
    + '<div>· <b>用时</b>＝这一轮从开始到最后一条记录之间的时长。一轮跑完了，用时就停在那里，不会再走。</div>'
    + '<div>· <b>派发</b>＝宿主和角色之间的一次问答，不是人数。同一个角色会被多次派发：Morgan 先派工单，收完 Leo 的回执再派下一单，收完 Claire 的回执再收口，所以"Morgan"会出现 3 次。</div>'
    + '<div>· <b>intent</b>＝Morgan 交回的<b>派工单</b>（下一步派给谁、为什么、已核实的事实）。<b>report</b>＝Leo / Claire 交回的<b>回执</b>（做了什么、结论、有没有缺陷）。一去一回就是一轮。</div>'
    + "</div>";

  // ---- 三个真实会话（放在时间轴的上方）
  html += "<h2>三个真实会话（谁是谁）</h2>";
  html += "<div class='tiny muted'>时长口径：<b>一次派发算一次运行</b> —— 从宿主把任务发出去的那一刻起算，到这次派发结束（完成 / 被拒 / 失败）为止。"
    + "<b>只看当前这一轮</b>（负责人 2026-12-04 裁定）：下面的时长是这一轮里这个角色所有派发的时长之和，历史轮次不计入；这一轮里没有派过工的角色不显示任何「进行中」。"
    + "数字来自这一轮的宿主账本，跟实例数据还在不在没有关系。</div>";
  html += "<div class='grid2'>";
  for (const c of r.cards) {
    const pill = c.phase === "工作中" ? "active" : c.phase === "疑似卡住" ? "stuck" : "idle";
    html += '<div class="card"><div class="sess-head"><h3>' + avatarTag(c.role, "avatar avatar-lg")
      + "<span>" + esc(roleName(c.role)) + "</span></h3>"
      + '<span class="pill s-' + pill + '">' + esc(c.phase) + "</span></div>"
      + "<div class='tiny muted'>总运行时长（本轮口径） " + dur(c.ms) + "</div>"
      + "<div class='tiny muted'>本轮 " + c.count + " 次派发"
      + (c.open > 0 ? "（其中 " + c.open + " 次还在进行中）" : "") + "</div>"
      + (c.sessionId
        ? "<div class='tiny muted'>" + esc(c.sessionId) + "</div>"
          + "<div class='tiny muted'>" + esc(c.model) + " · " + c.messages + " 条消息 · 最近更新 " + stamp(c.updated) + "</div>"
        : "<div class='tiny muted'>（本轮没有留下会话记录，时长按账本里的派发算）</div>");
    if (c.activity.length === 0) html += "<div class='tiny muted'>（还没有消息）</div>";
    for (const a of c.activity) {
      const cls = a.kind.startsWith("tool") ? "tool" : (a.kind === "思考" ? "think" : "answer");
      html += "<div class='act " + cls + "'><span class='k'>" + stamp(a.at) + " " + esc(a.kind) + (a.status ? "·" + esc(a.status) : "") + "</span> " + esc(a.text) + "</div>";
    }
    html += "</div>";
  }
  html += "</div>";

  // ---- 时间轴
  html += "<h2>时间轴（谁在什么时候把什么交给谁）</h2><div class='card'><div class='tl'>";
  for (const item of r.timeline) {
    html += "<div class='tl-item " + esc(item.kind) + "'><span class='tl-time'>" + stamp(item.at) + "</span> · "
      + esc(item.text) + (item.detail ? " <span class='muted tiny'>（" + esc(item.detail) + "）</span>" : "") + "</div>";
  }
  html += "</div></div>";

  // ---- 派发表
  html += "<h2>宿主账本：派发（一次问答 = 一行）</h2><div class='card'><table>"
    + "<tr><th>#</th><th>时间</th><th>发给谁</th><th>来自</th><th>状态</th><th>交回</th><th>预算</th></tr>";
  for (const d of r.dispatches) {
    html += "<tr><td>" + d.seq + "</td><td class='muted'>" + stamp(d.createdAt) + "</td><td>" + esc(roleName(d.role)) + "</td><td class='muted'>"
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
        + "<div class='tiny muted'>时间：" + stamp(i.createdAt) + "</div>"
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
        + "<div class='tiny muted'>时间：" + stamp(p.createdAt) + "</div>"
        + "<div class='tiny muted'>" + esc(p.summary) + "</div>";
      if (p.artifacts.length) html += "<div class='tiny'>改动的文件：" + esc(p.artifacts.join(", ")) + "</div>";
      for (const f of p.findings) html += "<div class='act answer'><span class='k'>finding</span> " + esc(f) + "</div>";
      html += "</div>";
    }
  }
  if (r.pauses.length) {
    html += "<h2>暂停</h2>";
    for (const p of r.pauses) html += "<div class='card'><span class='bad'>" + esc(p.reason) + "</span> <span class='tiny muted'>" + stamp(p.createdAt) + "</span><br/><span class='tiny muted'>" + esc(p.evidence) + "</span></div>";
  }

  el("body").innerHTML = html;
  return changed;
}
tick();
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
        root: liveRoot().root,
        configuredRoot: liveRoot().configured,
        rootAdjusted: liveRoot().adjusted,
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
        // A round that does not exist is an answer of its own, not a
        // quiet fall back onto another round.
        const code = state.error ? 404 : 200;
        response.writeHead(code, { "content-type": "application/json; charset=utf-8" });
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
