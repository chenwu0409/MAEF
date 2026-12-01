/**
 * The budget ledger of the native message probe.
 *
 * The ledger of the probe is its own file and its own counters. It is
 * not the ledger of the native lab: that one keeps the budget of the
 * earlier round, and this probe may neither raise it nor count
 * against it.
 *
 * The path of the ledger is fixed: `build/native-message-probe/budget.json`
 * inside the project root. No argument may move it, so a new run id, a
 * new file or a copy of the manifest cannot buy a second budget.
 *
 * The ledger counts per approval stage. A stage is the unit that a
 * human approved; a rerun of the same stage under a new run id spends
 * the same budget, and a crash does not give it back.
 *
 * The reservation is written before the first request of a run. A run
 * that never reached the runtime still spent its reservation.
 */

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { samePath } from "./paths.mjs";

export const LEDGER_SCHEMA_VERSION = 3;

/** The units the ledger counts. */
export const LEDGER_UNITS = ["session", "prompt"];

export class ProbeBudgetError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ProbeBudgetError";
    this.code = code;
  }
}

/** A fresh, empty ledger. */
export function createLedger({ now, projectRoot }) {
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    projectRoot: String(projectRoot ?? ""),
    createdAt: now,
    updatedAt: now,
    stages: {},
  };
}

/**
 * Parse a ledger.
 *
 * A ledger that cannot be understood is an error, not an empty budget:
 * the probe fails closed instead of starting a fresh count.
 */
export function parseLedger(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ProbeBudgetError(
      "corrupt",
      `the budget ledger of the probe is corrupt: it is not valid JSON: ${String(error?.message ?? error)}`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ProbeBudgetError("corrupt", "the budget ledger of the probe is corrupt: it is not an object");
  }
  if (parsed.schemaVersion !== LEDGER_SCHEMA_VERSION) {
    throw new ProbeBudgetError(
      "corrupt",
      `the budget ledger of the probe is corrupt: unsupported version ${String(parsed.schemaVersion)}`,
    );
  }
  if (typeof parsed.projectRoot !== "string" || parsed.projectRoot === "") {
    throw new ProbeBudgetError(
      "corrupt",
      "the budget ledger of the probe is corrupt: it names no project root; the ledger has to belong to one root",
    );
  }
  if (!parsed.stages || typeof parsed.stages !== "object" || Array.isArray(parsed.stages)) {
    throw new ProbeBudgetError("corrupt", "the budget ledger of the probe is corrupt: it has no stages");
  }
  for (const [stageId, stage] of Object.entries(parsed.stages)) {
    if (!stage || typeof stage !== "object" || Array.isArray(stage)) {
      throw new ProbeBudgetError("corrupt", `the budget ledger of the probe is corrupt: the stage ${stageId} is not an object`);
    }
    if (!stage.limits || typeof stage.limits !== "object") {
      throw new ProbeBudgetError("corrupt", `the budget ledger of the probe is corrupt: the stage ${stageId} has no limits`);
    }
    for (const unit of LEDGER_UNITS) {
      if (!Number.isInteger(stage.limits[unit]) || stage.limits[unit] < 0) {
        throw new ProbeBudgetError(
          "corrupt",
          `the budget ledger of the probe is corrupt: the stage ${stageId} has no valid limit for ${unit}`,
        );
      }
    }
    if (!Array.isArray(stage.entries)) {
      throw new ProbeBudgetError(
        "corrupt",
        `the budget ledger of the probe is corrupt: the stage ${stageId} has no valid entries`,
      );
    }
    for (const entry of stage.entries) {
      if (!entry || typeof entry !== "object" || typeof entry.runId !== "string") {
        throw new ProbeBudgetError(
          "corrupt",
          `the budget ledger of the probe is corrupt: the stage ${stageId} has an invalid entry`,
        );
      }
      if (!LEDGER_UNITS.includes(entry.unit)) {
        throw new ProbeBudgetError(
          "corrupt",
          `the budget ledger of the probe is corrupt: the stage ${stageId} has an invalid unit ${String(entry.unit)}`,
        );
      }
      if (typeof entry.used !== "boolean") {
        throw new ProbeBudgetError(
          "corrupt",
          `the budget ledger of the probe is corrupt: the stage ${stageId} has an entry without a state`,
        );
      }
    }
    if (!Array.isArray(stage.sessions)) {
      throw new ProbeBudgetError(
        "corrupt",
        `the budget ledger of the probe is corrupt: the stage ${stageId} has no session list`,
      );
    }
  }
  return parsed;
}

/** The stage of the ledger, or undefined. */
export function stageOf(ledger, stageId) {
  return ledger?.stages?.[stageId];
}

/**
 * The stage of the ledger, created when it is not there yet.
 *
 * The limits of a new stage are the effective limits that were
 * computed for the run. A stage that already exists keeps its own
 * limits, and they may only become smaller: a ledger that claims a
 * larger limit does not raise anything, and a later manifest may not
 * raise it either.
 */
export function ensureStage(ledger, { stageId, limits, now }) {
  if (!ledger.stages[stageId]) {
    ledger.stages[stageId] = {
      stageId,
      limits: { ...limits },
      createdAt: now,
      updatedAt: now,
      entries: [],
      sessions: [],
    };
    return ledger.stages[stageId];
  }
  const stage = ledger.stages[stageId];
  for (const unit of LEDGER_UNITS) {
    const declared = Number.isInteger(stage.limits[unit]) ? stage.limits[unit] : 0;
    const effective = Number.isInteger(limits[unit]) ? limits[unit] : declared;
    stage.limits[unit] = Math.min(declared, effective);
  }
  return stage;
}

/** How much of the budget of a stage is used and how much is left. */
export function stageUsage(ledger, stageId) {
  const stage = stageOf(ledger, stageId);
  const usage = {};
  for (const unit of LEDGER_UNITS) {
    const limit = stage?.limits?.[unit] ?? 0;
    const entries = (stage?.entries ?? []).filter((entry) => entry.unit === unit);
    const used = entries.filter((entry) => entry.used === true).length;
    const reserved = entries.filter((entry) => entry.used !== true).length;
    usage[unit] = { limit, used, reserved, remaining: Math.max(0, limit - entries.length) };
  }
  return usage;
}

/** How much of the budget of every stage is used and how much is left. */
export function budgetUsage(ledger) {
  const usage = {};
  for (const stageId of Object.keys(ledger?.stages ?? {})) {
    usage[stageId] = stageUsage(ledger, stageId);
  }
  return usage;
}

/**
 * The effective limits of a stage.
 *
 * The smallest of four limits wins: the ceiling of the code, the
 * limits of the approval, the limits that the ledger declares for the
 * stage and the limits of the stage of the manifest. A ledger that
 * claims a larger limit does not raise anything.
 */
export function effectiveLimits({ codeCeiling, approvalLimits, ledgerLimits, stageLimits }) {
  const pick = (values) => {
    const numbers = values.filter((value) => Number.isInteger(value) && value >= 0);
    if (numbers.length === 0) return 0;
    return Math.min(...numbers);
  };
  const ledgerSessions = ledgerLimits?.session;
  const ledgerPrompts = ledgerLimits?.prompt;
  return {
    sessions: pick(
      [codeCeiling?.sessions, approvalLimits?.sessions, stageLimits?.sessions, ledgerSessions].filter(
        (value) => value !== undefined && value !== null,
      ),
    ),
    prompts: pick(
      [codeCeiling?.prompts, approvalLimits?.prompts, stageLimits?.prompts, ledgerPrompts].filter(
        (value) => value !== undefined && value !== null,
      ),
    ),
    wallClockMs: pick(
      [
        codeCeiling?.wallClockMs,
        approvalLimits?.wallClockMs,
        stageLimits?.wallClockMs,
      ].filter((value) => value !== undefined && value !== null),
    ),
  };
}

/**
 * Reserve the units of one run in one stage.
 *
 * The reservation happens before the first request of the run: a run
 * that never reached the runtime still spent it. The check and the
 * reservation are one step, so two processes cannot both pass the
 * check.
 */
export function reserveStage({ ledger, stageId, runId, unit, count, purpose, now, limits }) {
  if (!LEDGER_UNITS.includes(unit)) {
    throw new ProbeBudgetError("unknown_unit", `unknown budget unit: ${String(unit)}`);
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new ProbeBudgetError("invalid_count", `the number of ${unit}s is not a positive whole number`);
  }
  const stage = ensureStage(ledger, { stageId, limits, now });
  const usage = stageUsage(ledger, stageId)[unit];
  // The limit that is enforced is the effective one, not the one that
  // the ledger claims for itself.
  const limit = Number.isInteger(limits?.[unit]) ? limits[unit] : usage.limit;
  if (usage.used + usage.reserved + count > limit) {
    throw new ProbeBudgetError(
      "exceeded",
      `the ${unit} budget of the stage ${stageId} is exhausted: ${usage.used + usage.reserved} used, ${count} requested, limit ${limit}`,
    );
  }
  for (let index = 0; index < count; index += 1) {
    stage.entries.push({ unit, runId, purpose, used: false, at: now });
  }
  stage.updatedAt = now;
  ledger.updatedAt = now;
  return ledger;
}

/**
 * Mark the reservation of a run as spent.
 *
 * The id of the session that was really created is attached to it, so
 * the ledger shows what the run did and not only that it did
 * something.
 */
export function markStageUsed({ ledger, stageId, runId, unit, id, now }) {
  const stage = stageOf(ledger, stageId);
  const pending = (stage?.entries ?? []).filter(
    (entry) => entry.unit === unit && entry.runId === runId && entry.used !== true,
  );
  const entry = pending.shift();
  if (!entry) {
    throw new ProbeBudgetError(
      "no_reservation",
      `the run ${runId} has no reservation of ${unit} left in the stage ${stageId}`,
    );
  }
  entry.used = true;
  entry.usedAt = now;
  if (id !== undefined && id !== null) {
    entry.id = String(id);
    if (unit === "session") stage.sessions.push({ id: String(id), runId, at: now });
  }
  stage.updatedAt = now;
  ledger.updatedAt = now;
  return ledger;
}

/** Whether a run already spent something in the stage of the ledger. */
export function stageHasRun(ledger, stageId, runId) {
  return (stageOf(ledger, stageId)?.entries ?? []).some((entry) => entry.runId === runId);
}

/**
 * Hold the lock of the ledger while a step runs.
 *
 * The lock is a file that only one process can create. A process that
 * dies leaves the lock behind: the next run refuses to touch the
 * ledger instead of taking a budget that is not free.
 */
export function withLedgerLock(ledgerPath, step) {
  try {
    mkdirSync(dirname(ledgerPath), { recursive: true });
  } catch (error) {
    throw new ProbeBudgetError(
      "write_failed",
      `the directory of the budget ledger of the probe could not be created: ${String(error?.message ?? error)}`,
    );
  }
  const lockPath = `${ledgerPath}.lock`;
  let handle;
  try {
    handle = openSync(lockPath, "wx");
  } catch {
    throw new ProbeBudgetError(
      "locked",
      `the budget ledger of the probe is locked by another process: ${lockPath}`,
    );
  }
  try {
    writeFileSync(handle, `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`, "utf8");
    closeSync(handle);
    handle = undefined;
    return step();
  } finally {
    if (handle !== undefined) {
      try {
        closeSync(handle);
      } catch {
        // the handle is already closed
      }
    }
    try {
      unlinkSync(lockPath);
    } catch {
      // the lock was already removed
    }
  }
}

/**
 * Write the ledger.
 *
 * The write goes to a temporary file that is renamed onto the ledger,
 * so that a crash never leaves a half written ledger behind.
 */
export function writeLedgerAtomic(ledgerPath, ledger) {
  const directory = dirname(ledgerPath);
  const temporary = join(directory, `.budget.json.${process.pid}.${Date.now()}.tmp`);
  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(temporary, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
    renameSync(temporary, ledgerPath);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // the temporary file is already gone
    }
    throw new ProbeBudgetError(
      "write_failed",
      `the budget ledger of the probe could not be written: ${String(error?.message ?? error)}`,
    );
  }
  return ledgerPath;
}

/**
 * Check that the ledger belongs to the project root of the run.
 *
 * A ledger belongs to one project root. Another root would carry
 * another ledger and would buy a second budget for the same approval,
 * the same run and the same stage, so the run fails closed here.
 */
export function assertLedgerProjectRoot({ ledger, projectRoot }) {
  const owner = String(ledger?.projectRoot ?? "");
  const root = String(projectRoot ?? "");
  if (owner === "" || root === "") {
    throw new ProbeBudgetError(
      "project_root_mismatch",
      "the budget ledger of the probe does not name the project root of the run; the probe fails closed",
    );
  }
  if (!samePath(owner, root)) {
    throw new ProbeBudgetError(
      "project_root_mismatch",
      `the budget ledger of the probe belongs to the project root ${owner}, not to ${root}`,
    );
  }
  return ledger;
}

/**
 * Read the ledger of the probe.
 *
 * The first initialization is explicit: the ledger does not exist and
 * the marker of the initialization does not exist either. Once the
 * marker is there, a missing ledger is a failure and not a fresh
 * budget.
 */
export function readLedger(ledgerPath, { markerPath, now, projectRoot }) {
  const markerExists = markerPath !== undefined ? existsSync(markerPath) : false;
  if (!existsSync(ledgerPath)) {
    if (markerExists) {
      throw new ProbeBudgetError(
        "missing",
        "the budget ledger of the probe was initialized before and is now missing; the probe fails closed instead of starting a fresh budget",
      );
    }
    return { ledger: createLedger({ now, projectRoot }), firstInit: true };
  }
  return { ledger: parseLedger(readFileSync(ledgerPath, "utf8")), firstInit: false };
}

/** Write the marker that says: the ledger was initialized. */
export function writeLedgerMarker(markerPath, now) {
  mkdirSync(dirname(markerPath), { recursive: true });
  writeFileSync(
    markerPath,
    `${JSON.stringify({ schemaVersion: LEDGER_SCHEMA_VERSION, initializedAt: now }, null, 2)}\n`,
    "utf8",
  );
  return markerPath;
}
