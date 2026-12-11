/**
 * The read model of the work-loop progress board.
 *
 * The board of the desktop panel shows the progress of one run of the work
 * loop. The panel does not read the ledger of the work loop: it reads the
 * **progress snapshot** that the host of the work loop wrote while the run
 * was going on (`<project root>/.maef/work/progress.json`).
 *
 * This module is the one place that knows what a snapshot is:
 *
 * - it names the shape of a snapshot (`ProgressSnapshot`),
 * - it parses a snapshot **strictly** (`parseProgressSnapshot`): a snapshot
 *   that does not have the shape is refused, and a number that is not a
 *   number is never guessed,
 * - it turns a snapshot into the view model of the board
 *   (`buildProgressBoard`).
 *
 * The module is **pure**: it does not use a built-in of Node and it does not
 * use a package of a third party. The plugin of the desktop panel uses it in
 * the main process, the CLI uses it in the terminal, and both of them render
 * the same snapshot with the same renderer.
 */

/**
 * The version of the contract of a progress snapshot.
 *
 * The version is written in **this** place and in no other: the host writes
 * it into the snapshot it writes, and this reader refuses every version it
 * does not know.
 */
export const PROGRESS_SNAPSHOT_SCHEMA_VERSION = "0.2.0";

/**
 * The version of the contract before the events, the intents and the
 * sessions were in a snapshot.
 *
 * A snapshot of that version is **still read**: the sections it does not
 * carry are empty and not wrong. A reader that cannot read the old snapshot
 * is a reader that cannot read the project of a human.
 */
export const PROGRESS_SNAPSHOT_LEGACY_SCHEMA_VERSION = "0.1.0";

/**
 * Every version of the contract that this reader knows.
 *
 * A version that is not in this list is the only reason why a snapshot is
 * refused as a whole; everything else that is wrong with a snapshot is
 * refused too, but a section that an old snapshot does not carry is not.
 */
export const PROGRESS_SNAPSHOT_KNOWN_SCHEMA_VERSIONS: readonly string[] = [
  PROGRESS_SNAPSHOT_LEGACY_SCHEMA_VERSION,
  PROGRESS_SNAPSHOT_SCHEMA_VERSION,
];

/**
 * The reasons why there is no progress to show.
 *
 * The three are different facts and the board says which one it is: a
 * snapshot that was never written, a snapshot that cannot be read and a
 * snapshot that is not a snapshot.
 */
export type ProgressProblemKind = "missing" | "unreadable" | "invalid";

/** One dispatch of the run, as the board shows it. */
export interface ProgressDispatch {
  readonly seq: number;
  readonly source: string;
  readonly targetRole: string;
  readonly status: string;
  readonly messageKey: string;
  /**
   * The id of the dispatch.
   *
   * It is what ties an event of the run to the dispatch the event is about,
   * so that the board may name the role of that dispatch without guessing.
   */
  readonly dispatchId: string;
  /** The moment the dispatch was written; empty when the snapshot does not say. */
  readonly createdAt: string;
  /**
   * What the dispatch cost of the budget.
   *
   * It is null when the snapshot does not say: a number is never guessed,
   * and the panel shows a dash instead of a zero.
   */
  readonly budgetCost: number | null;
  /** The intent the dispatch answered with; null when it answered with none. */
  readonly intentRef: string | null;
  /** The report the dispatch answered with; null when it answered with none. */
  readonly reportRef: string | null;
}

/** One report of the run, as the board shows it. */
export interface ProgressReport {
  readonly role: string;
  /** The conclusion of the role; empty when the role did not name one. */
  readonly outcome: string;
  readonly reportId: string;
  /** What the role did, in its own words. */
  readonly summary: string;
  /** The files the role changed. */
  readonly artifacts: readonly string[];
  /** What the role found, one entry per finding. */
  readonly findings: readonly string[];
}

/** One pause of the run, as the board shows it. */
export interface ProgressPause {
  readonly reason: string;
  readonly knownState: string;
  readonly nextSteps: readonly string[];
  /** The effects nobody knows whether they happened. */
  readonly unknownEffects: readonly string[];
  /** The evidence of the pause. */
  readonly evidence: readonly string[];
  /** The moment the pause was written; empty when the snapshot does not say. */
  readonly createdAt: string;
}

/** One event of the run, as the board shows it. */
export interface ProgressEvent {
  readonly seq: number;
  /** The kind of the event, as the host wrote it. */
  readonly kind: string;
  /**
   * The detail of the event.
   *
   * It is the detail of the event of the host, written as JSON text: the
   * reader keeps it as it is and never guesses a field of it.
   */
  readonly detail: string;
  /** The moment the event happened; it is the moment of the event itself. */
  readonly createdAt: string;
}

/** One intent of the run, as the board shows it: the work order of a role. */
export interface ProgressIntent {
  /** What the role decided to do. */
  readonly decision: string;
  /**
   * The role the decision is for.
   *
   * It is empty when the decision names no role: a decision that pauses the
   * run (`pause`) or that closes it (`summarize`) is for nobody. The board
   * never makes a role up.
   */
  readonly targetRole: string;
  /** Why the role decided that. */
  readonly reason: string;
  /** What the role told the next role to do. */
  readonly instruction: string;
  /** What the role has verified. */
  readonly knownState: string;
  /** What the role says comes next. */
  readonly nextSteps: readonly string[];
  /** What the role does not know. */
  readonly unknownEffects: readonly string[];
}

/** One session of the team of the run, as the board shows it. */
export interface ProgressSession {
  /** The role of the session. */
  readonly role: string;
  /** The id of the session. */
  readonly sessionId: string;
  /** The model the session runs. */
  readonly model: string;
  readonly modelVerifiedAt?: string;
  /**
   * How many messages the session holds.
   *
   * The field is **optional**: a host that cannot count the messages of a
   * session does not write the key at all, and a reader that does not find
   * it says that the number is unknown. A count of zero is never made up
   * out of the absence of the key.
   */
  readonly messageCount?: number;
  /**
   * The moment the session was updated the last time.
   *
   * The field is **optional** for the same reason as the count: a host
   * that does not know the moment does not write the key.
   */
  readonly updatedAt?: string;
}

/** The budget of the run. */
export interface ProgressBudget {
  readonly total: number;
  readonly reserved: number;
  readonly consumed: number;
}

/** One parsed progress snapshot. */
export interface ProgressSnapshot {
  readonly schemaVersion: string;
  /** The run the snapshot belongs to. */
  readonly runId: string;
  /** The moment the host wrote the snapshot. */
  readonly writtenAt: string;
  /** The state of the run at the moment of the write. */
  readonly state: string;
  readonly taskRef: string;
  readonly projectRef: string;
  readonly startedAt: string;
  readonly deadlineAt: string;
  /** The moment the run itself was changed the last time. */
  readonly updatedAt: string;
  readonly budget: ProgressBudget;
  readonly dispatches: readonly ProgressDispatch[];
  readonly reports: readonly ProgressReport[];
  readonly pauses: readonly ProgressPause[];
  /** The events of the run, in the order of the run. */
  readonly events: readonly ProgressEvent[];
  /** The work orders the roles of the run handed back. */
  readonly intents: readonly ProgressIntent[];
  /** The sessions of the three roles. */
  readonly sessions: readonly ProgressSession[];
  /** The reason the run may not go on; null when it may. */
  readonly blockedReason: string | null;
}

/** The verdict of the parser of a snapshot. */
export type ProgressParseResult<T = ProgressSnapshot> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly problems: readonly string[];
      /** The version the snapshot named, when it named one. */
      readonly version: string | null;
    };

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A text that says something. */
function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** A text that may be empty. */
function looseText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * A count.
 *
 * A count is a whole number that is not negative. A text that looks like a
 * number is not a number: it is refused, and the board never guesses one.
 */
function count(value: unknown): number | null {
  if (typeof value !== "number") return null;
  if (!Number.isInteger(value)) return null;
  if (value < 0) return null;
  return value;
}

/**
 * A list of texts.
 *
 * A list that carries something else than texts is not a list of texts: it
 * is refused, and the board never drops an entry of it to make it fit.
 */
function stringList(value: unknown): readonly string[] | null {
  if (!Array.isArray(value)) return null;
  if (value.some((entry) => typeof entry !== "string")) return null;
  return value as readonly string[];
}

/**
 * Parse a progress snapshot.
 *
 * The parser is strict on purpose: the board of a human must never show a
 * number that the host did not write. Every field has to be there and has to
 * have the shape of the contract; a snapshot that breaks the contract is
 * refused with the list of its problems, and the board shows "没有可用的进度"
 * instead of a guess.
 *
 * A snapshot of the **old** version is read as the old shape: the sections
 * it does not carry are empty and the fields it does not carry are unknown.
 * A version that this reader does not know at all is refused as a whole.
 */
export function parseProgressSnapshot(raw: unknown): ProgressParseResult {
  const problems: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, problems: ["the progress snapshot is not an object"], version: null };
  }

  const schemaVersion = text(raw["schema_version"]);
  let version: string | null = null;
  if (schemaVersion === null) {
    problems.push("the progress snapshot names no schema_version");
  } else {
    version = schemaVersion;
    if (!PROGRESS_SNAPSHOT_KNOWN_SCHEMA_VERSIONS.includes(schemaVersion)) {
      problems.push(
        `the progress snapshot uses the schema version ${schemaVersion} and this reader knows ${PROGRESS_SNAPSHOT_SCHEMA_VERSION}`,
      );
    }
  }
  // The old shape of a snapshot: the sections of 0.2.0 that it does not
  // carry are empty, and nothing about it is wrong.
  const legacy = schemaVersion === PROGRESS_SNAPSHOT_LEGACY_SCHEMA_VERSION;

  const runId = text(raw["run_id"]);
  if (runId === null) problems.push("the progress snapshot names no run");

  const writtenAt = text(raw["written_at"]);
  if (writtenAt === null) {
    problems.push("the progress snapshot names no write time");
  } else if (Number.isNaN(Date.parse(writtenAt))) {
    problems.push("the write time of the progress snapshot is not a moment in time");
  }

  const runRaw = raw["run"];
  if (!isRecord(runRaw)) {
    problems.push("the progress snapshot carries no run");
  }

  let state = "";
  let taskRef = "";
  let projectRef = "";
  let startedAt = "";
  let deadlineAt = "";
  let updatedAt = "";
  let budget: ProgressBudget = { total: 0, reserved: 0, consumed: 0 };
  if (isRecord(runRaw)) {
    const runState = text(runRaw["state"]);
    if (runState === null) problems.push("the run of the progress snapshot names no state");
    else state = runState;
    taskRef = looseText(runRaw["task_ref"]) ?? "";
    projectRef = looseText(runRaw["project_ref"]) ?? "";
    startedAt = looseText(runRaw["started_at"]) ?? "";
    deadlineAt = looseText(runRaw["deadline_at"]) ?? "";
    updatedAt = looseText(runRaw["updated_at"]) ?? "";

    const budgetRaw = runRaw["budget"];
    if (!isRecord(budgetRaw)) {
      problems.push("the run of the progress snapshot carries no budget");
    } else {
      const total = count(budgetRaw["total"]);
      const reserved = count(budgetRaw["reserved"]);
      const consumed = count(budgetRaw["consumed"]);
      if (total === null) problems.push("the budget of the run carries no total count");
      if (reserved === null) problems.push("the budget of the run carries no reserved count");
      if (consumed === null) problems.push("the budget of the run carries no consumed count");
      budget = {
        total: total ?? 0,
        reserved: reserved ?? 0,
        consumed: consumed ?? 0,
      };
    }
  }

  const dispatches: ProgressDispatch[] = [];
  const dispatchesRaw = raw["dispatches"];
  if (!Array.isArray(dispatchesRaw)) {
    problems.push("the progress snapshot carries no list of dispatches");
  } else {
    dispatchesRaw.forEach((entry, index) => {
      if (!isRecord(entry)) {
        problems.push(`the dispatch ${index} of the progress snapshot is not an object`);
        return;
      }
      const seq = count(entry["seq"]);
      const source = text(entry["source"]);
      const targetRole = text(entry["target_role"]);
      const status = text(entry["status"]);
      const messageKey = text(entry["message_key"]);
      if (seq === null) problems.push(`the dispatch ${index} of the progress snapshot carries no sequence`);
      if (source === null) problems.push(`the dispatch ${index} of the progress snapshot names no source`);
      if (targetRole === null) problems.push(`the dispatch ${index} of the progress snapshot names no target role`);
      if (status === null) problems.push(`the dispatch ${index} of the progress snapshot names no status`);
      if (messageKey === null) problems.push(`the dispatch ${index} of the progress snapshot names no message key`);
      if (seq === null || source === null || targetRole === null || status === null || messageKey === null) {
        return;
      }
      // The fields of 0.2.0. A snapshot that does not carry them says
      // nothing about them: the board shows a dash and never a zero.
      const dispatchId = looseText(entry["dispatch_id"]) ?? "";
      const createdAt = looseText(entry["created_at"]) ?? "";
      let budgetCost: number | null = null;
      const rawCost = entry["budget_cost"];
      if (rawCost !== undefined && rawCost !== null) {
        const cost = count(rawCost);
        if (cost === null) {
          problems.push(
            `the dispatch ${index} of the progress snapshot carries a budget cost that is not a count`,
          );
        } else {
          budgetCost = cost;
        }
      }
      const intentRef = nullableText(entry["intent_ref"]);
      if (intentRef === undefined) {
        problems.push(`the dispatch ${index} of the progress snapshot carries an intent ref that is not a text`);
      }
      const reportRef = nullableText(entry["report_ref"]);
      if (reportRef === undefined) {
        problems.push(`the dispatch ${index} of the progress snapshot carries a report ref that is not a text`);
      }
      dispatches.push({
        seq,
        source,
        targetRole,
        status,
        messageKey,
        dispatchId,
        createdAt,
        budgetCost,
        intentRef: intentRef ?? null,
        reportRef: reportRef ?? null,
      });
    });
  }

  const reports: ProgressReport[] = [];
  const reportsRaw = raw["reports"];
  if (!Array.isArray(reportsRaw)) {
    problems.push("the progress snapshot carries no list of reports");
  } else {
    reportsRaw.forEach((entry, index) => {
      if (!isRecord(entry)) {
        problems.push(`the report ${index} of the progress snapshot is not an object`);
        return;
      }
      const role = text(entry["role"]);
      const outcome = looseText(entry["outcome"]);
      const reportId = text(entry["report_id"]);
      if (role === null) problems.push(`the report ${index} of the progress snapshot names no role`);
      if (outcome === null) problems.push(`the report ${index} of the progress snapshot carries no conclusion`);
      if (reportId === null) problems.push(`the report ${index} of the progress snapshot names no report id`);
      const summary = looseText(entry["summary"]) ?? "";
      const artifacts = optionalStringList(entry["artifacts"]);
      if (artifacts === undefined) {
        problems.push(`the report ${index} of the progress snapshot carries no list of artifacts`);
      }
      const findings = optionalStringList(entry["findings"]);
      if (findings === undefined) {
        problems.push(`the report ${index} of the progress snapshot carries no list of findings`);
      }
      if (role === null || outcome === null || reportId === null) return;
      reports.push({
        role,
        outcome,
        reportId,
        summary,
        artifacts: artifacts ?? [],
        findings: findings ?? [],
      });
    });
  }

  const pauses: ProgressPause[] = [];
  const pausesRaw = raw["pauses"];
  if (!Array.isArray(pausesRaw)) {
    problems.push("the progress snapshot carries no list of pauses");
  } else {
    pausesRaw.forEach((entry, index) => {
      if (!isRecord(entry)) {
        problems.push(`the pause ${index} of the progress snapshot is not an object`);
        return;
      }
      const reason = text(entry["reason"]);
      const knownState = looseText(entry["known_state"]);
      const nextStepsRaw = entry["next_steps"];
      if (reason === null) problems.push(`the pause ${index} of the progress snapshot names no reason`);
      if (knownState === null) problems.push(`the pause ${index} of the progress snapshot carries no known state`);
      if (!Array.isArray(nextStepsRaw) || nextStepsRaw.some((step) => typeof step !== "string")) {
        problems.push(`the pause ${index} of the progress snapshot carries no list of next steps`);
      }
      const unknownEffects = optionalStringList(entry["unknown_effects"]);
      if (unknownEffects === undefined) {
        problems.push(`the pause ${index} of the progress snapshot carries no list of unknown effects`);
      }
      const evidence = optionalStringList(entry["evidence"]);
      if (evidence === undefined) {
        problems.push(`the pause ${index} of the progress snapshot carries no list of evidence`);
      }
      const createdAt = looseText(entry["created_at"]) ?? "";
      if (reason === null || knownState === null || !Array.isArray(nextStepsRaw)) return;
      const nextSteps = nextStepsRaw.filter((step): step is string => typeof step === "string");
      pauses.push({
        reason,
        knownState,
        nextSteps,
        unknownEffects: unknownEffects ?? [],
        evidence: evidence ?? [],
        createdAt,
      });
    });
  }

  const events: ProgressEvent[] = [];
  const eventsRaw = raw["events"];
  if (eventsRaw === undefined || eventsRaw === null) {
    if (!legacy) problems.push("the progress snapshot carries no list of events");
  } else if (!Array.isArray(eventsRaw)) {
    problems.push("the progress snapshot carries no list of events");
  } else {
    eventsRaw.forEach((entry, index) => {
      if (!isRecord(entry)) {
        problems.push(`the event ${index} of the progress snapshot is not an object`);
        return;
      }
      const seq = count(entry["seq"]);
      const kind = text(entry["kind"]);
      const detail = looseText(entry["detail"]);
      const createdAt = text(entry["created_at"]);
      if (seq === null) problems.push(`the event ${index} of the progress snapshot carries no sequence`);
      if (kind === null) problems.push(`the event ${index} of the progress snapshot names no kind`);
      if (detail === null) problems.push(`the event ${index} of the progress snapshot carries no detail`);
      if (createdAt === null) problems.push(`the event ${index} of the progress snapshot carries no moment`);
      if (seq === null || kind === null || detail === null || createdAt === null) return;
      events.push({ seq, kind, detail, createdAt });
    });
  }

  const intents: ProgressIntent[] = [];
  const intentsRaw = raw["intents"];
  if (intentsRaw === undefined || intentsRaw === null) {
    if (!legacy) problems.push("the progress snapshot carries no list of intents");
  } else if (!Array.isArray(intentsRaw)) {
    problems.push("the progress snapshot carries no list of intents");
  } else {
    intentsRaw.forEach((entry, index) => {
      if (!isRecord(entry)) {
        problems.push(`the intent ${index} of the progress snapshot is not an object`);
        return;
      }
      const decision = text(entry["decision"]);
      const targetRole = optionalTargetRole(entry["target_role"]);
      const reason = looseText(entry["reason"]) ?? "";
      const instruction = looseText(entry["instruction"]) ?? "";
      const knownState = looseText(entry["known_state"]) ?? "";
      const nextSteps = optionalStringList(entry["next_steps"]);
      if (nextSteps === undefined) {
        problems.push(`the intent ${index} of the progress snapshot carries no list of next steps`);
      }
      const unknownEffects = optionalStringList(entry["unknown_effects"]);
      if (unknownEffects === undefined) {
        problems.push(`the intent ${index} of the progress snapshot carries no list of unknown effects`);
      }
      if (decision === null) problems.push(`the intent ${index} of the progress snapshot names no decision`);
      if (targetRole === undefined) {
        problems.push(
          `the intent ${index} of the progress snapshot carries a target role that is not a text`,
        );
      } else if (targetRole === "" && decision === "dispatch") {
        // A work order that hands the run to the next role (`decision` is
        // `dispatch`) is for one role and must name it. Every other
        // decision — `pause` and `summarize` — is for nobody: a missing
        // key, a `null` and an empty text all say the same thing, and the
        // reader keeps the absence of a role as the absence of a role
        // (R-FIX-32).
        problems.push(`the intent ${index} of the progress snapshot names no target role`);
      }
      if (decision === null || targetRole === undefined) return;
      intents.push({
        decision,
        targetRole,
        reason,
        instruction,
        knownState,
        nextSteps: nextSteps ?? [],
        unknownEffects: unknownEffects ?? [],
      });
    });
  }

  const sessions: ProgressSession[] = [];
  const sessionsRaw = raw["sessions"];
  if (sessionsRaw === undefined || sessionsRaw === null) {
    if (!legacy) problems.push("the progress snapshot carries no list of sessions");
  } else if (!Array.isArray(sessionsRaw)) {
    problems.push("the progress snapshot carries no list of sessions");
  } else {
    sessionsRaw.forEach((entry, index) => {
      if (!isRecord(entry)) {
        problems.push(`the session ${index} of the progress snapshot is not an object`);
        return;
      }
      const role = text(entry["role"]);
      const sessionId = text(entry["session_id"]);
      const model = looseText(entry["model"]) ?? "";
      if (role === null) problems.push(`the session ${index} of the progress snapshot names no role`);
      if (sessionId === null) problems.push(`the session ${index} of the progress snapshot names no session`);
      // The two optional facts of a session (D-20): a snapshot that does
      // not carry them says nothing about them, and a snapshot that
      // carries something else than a count and a text is refused. The
      // reader fails closed instead of guessing a number or a moment.
      let messageCount: number | undefined;
      const rawCount = entry["message_count"];
      if (rawCount !== undefined && rawCount !== null) {
        const value = count(rawCount);
        if (value === null) {
          problems.push(
            `the session ${index} of the progress snapshot carries a message count that is not a count`,
          );
        } else {
          messageCount = value;
        }
      }
      let updatedAt: string | undefined;
      const rawUpdatedAt = entry["updated_at"];
      if (rawUpdatedAt !== undefined && rawUpdatedAt !== null) {
        if (typeof rawUpdatedAt !== "string") {
          problems.push(
            `the session ${index} of the progress snapshot carries an update time that is not a text`,
          );
        } else {
          updatedAt = rawUpdatedAt;
        }
      }
      if (role === null || sessionId === null) return;
      // The optional facts are written only when the snapshot carries
      // them: the key of an unknown fact is not in the result at all.
      sessions.push({
        role,
        sessionId,
        model,
        ...(typeof entry["model_verified_at"] === "string" ? { modelVerifiedAt: entry["model_verified_at"] as string } : {}),
        ...(messageCount === undefined ? {} : { messageCount }),
        ...(updatedAt === undefined ? {} : { updatedAt }),
      });
    });
  }

  const blockedRaw = raw["blocked_reason"];
  let blockedReason: string | null = null;
  if (blockedRaw === null || blockedRaw === undefined) {
    blockedReason = null;
  } else if (typeof blockedRaw === "string" && blockedRaw.trim() !== "") {
    blockedReason = blockedRaw;
  } else {
    problems.push("the blocked reason of the progress snapshot is neither a text nor nothing");
  }

  if (problems.length > 0) {
    return { ok: false, problems, version };
  }

  return {
    ok: true,
    value: {
      schemaVersion: schemaVersion as string,
      runId: runId as string,
      writtenAt: writtenAt as string,
      state,
      taskRef,
      projectRef,
      startedAt,
      deadlineAt,
      updatedAt,
      budget,
      dispatches,
      reports,
      pauses,
      events,
      intents,
      sessions,
      blockedReason,
    },
  };
}

/**
 * A text that may be nothing.
 *
 * It returns null for nothing and the text itself for a text. It returns
 * `undefined` for a value that is neither: the caller decides whether that
 * is a problem.
 */
function nullableText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value;
  return undefined;
}

/**
 * The target role of a work order.
 *
 * A work order that closes the run names no role at all: the key may be
 * missing, it may be `null` and it may be an empty text, and all three say
 * the same thing. The function returns an **empty text** for the absence of
 * a role and `undefined` for a value that is neither a text nor nothing:
 * the caller decides whether that is a problem.
 *
 * The absence of a role is **not** an error by itself. A work order whose
 * decision is `dispatch` is for one role and must name it; every other
 * decision (`pause` and `summarize`) is for nobody and may name no role at
 * all. That check belongs to the caller, because only the caller knows the
 * decision.
 */
function optionalTargetRole(value: unknown): string | undefined {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return undefined;
  return value.trim() === "" ? "" : value;
}

/**
 * A list of texts that may be missing.
 *
 * It returns the list for a list of texts, an empty list for a missing
 * list and `undefined` for a value that is neither: the caller decides
 * whether that is a problem.
 */
function optionalStringList(value: unknown): readonly string[] | undefined {
  if (value === undefined || value === null) return [];
  return stringList(value) ?? undefined;
}

/**
 * Parse the text of a progress snapshot.
 *
 * A text that is not JSON is a snapshot that cannot be read: it is refused
 * with the same rule as a snapshot of the wrong shape.
 */
export function parseProgressSnapshotText(text: string): ProgressParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, problems: ["the progress snapshot is not JSON"], version: null };
  }
  return parseProgressSnapshot(raw);
}

/**
 * The version of the contract of the index of the rounds.
 *
 * The index is a contract of its own: it is written by the host next to
 * the snapshots of the rounds, and it is read by the picker of the panel.
 * It does not share the version of a snapshot, because a snapshot and an
 * index do not change together.
 */
export const PROGRESS_ROUND_INDEX_SCHEMA_VERSION = "0.1.0";

/**
 * The shape of the id of a run that may be a name of a file.
 *
 * A reader that names a file with an id that does not fit would let a
 * text of the index decide where the reader looks. The rule is the one of
 * the whole project: a name of a file starts with a letter or a digit and
 * holds letters, digits, dashes and underscores.
 */
const SAFE_RUN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/**
 * One round of the project, as the picker of the panel shows it.
 */
export interface ProgressRoundSummary {
  /** The id of the round; it is the `run_id` of the snapshot of the round. */
  readonly runId: string;
  /**
   * The text the picker shows for this round.
   *
   * The host does not name its rounds yet, so the label is the id of the
   * round. The field exists so that a host that does name them later does
   * not change the contract of the reader.
   */
  readonly label: string;
  /** The state of the round at the moment of the write; empty when unknown. */
  readonly state: string;
  /** The moment the snapshot of the round was written; empty when unknown. */
  readonly writtenAt: string;
  /** The moment the round itself was changed the last time. */
  readonly updatedAt: string;
}

/** The index of the rounds of one project. */
export interface ProgressRoundIndex {
  readonly schemaVersion: string;
  /** The round that runs now; null when the index names none. */
  readonly currentRunId: string | null;
  /** The rounds of the project, the newest one first. */
  readonly rounds: readonly ProgressRoundSummary[];
}

/**
 * Parse the index of the rounds of one project.
 *
 * The parser is strict in the same way as the parser of a snapshot: an
 * index that does not have the shape of the contract is refused with the
 * list of its problems, and the reader falls back on what is on the disk.
 *
 * The one exception is the id of a round that may not be a name of a file:
 * such a round is **skipped** and not refused. The reader never guesses a
 * path out of a text, and it does not lose the other rounds because of
 * one that names a path.
 */
export function parseProgressRoundIndex(raw: unknown): ProgressParseResult<ProgressRoundIndex> {
  const problems: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, problems: ["the index of the rounds is not an object"], version: null };
  }

  const schemaVersion = text(raw["schema_version"]);
  let version: string | null = null;
  if (schemaVersion === null) {
    problems.push("the index of the rounds names no schema_version");
  } else {
    version = schemaVersion;
    if (schemaVersion !== PROGRESS_ROUND_INDEX_SCHEMA_VERSION) {
      problems.push(
        `the index of the rounds uses the schema version ${schemaVersion} and this reader knows ${PROGRESS_ROUND_INDEX_SCHEMA_VERSION}`,
      );
    }
  }

  const currentRaw = raw["current_run_id"];
  let currentRunId: string | null = null;
  if (currentRaw === undefined || currentRaw === null) {
    currentRunId = null;
  } else if (typeof currentRaw === "string") {
    currentRunId = currentRaw;
  } else {
    problems.push("the current run of the index of the rounds is not a text");
  }

  const rounds: ProgressRoundSummary[] = [];
  const roundsRaw = raw["rounds"];
  if (!Array.isArray(roundsRaw)) {
    problems.push("the index of the rounds carries no list of rounds");
  } else {
    roundsRaw.forEach((entry, index) => {
      if (!isRecord(entry)) {
        problems.push(`the round ${index} of the index of the rounds is not an object`);
        return;
      }
      const runId = entry["run_id"];
      if (typeof runId !== "string" || runId === "") {
        problems.push(`the round ${index} of the index of the rounds names no run`);
        return;
      }
      // A run id that may not be a name of a file is skipped: the reader
      // never turns a text of the index into a path.
      if (!SAFE_RUN_ID.test(runId)) return;
      const state = looseText(entry["state"]);
      if (state === null) {
        problems.push(`the round ${index} of the index of the rounds carries a state that is not a text`);
        return;
      }
      const writtenAt = looseText(entry["written_at"]);
      if (writtenAt === null) {
        problems.push(
          `the round ${index} of the index of the rounds carries a write time that is not a text`,
        );
        return;
      }
      const updatedAt = looseText(entry["updated_at"]);
      if (updatedAt === null) {
        problems.push(
          `the round ${index} of the index of the rounds carries an update time that is not a text`,
        );
        return;
      }
      rounds.push({ runId, label: runId, state, writtenAt, updatedAt });
    });
  }

  if (problems.length > 0) {
    return { ok: false, problems, version };
  }

  return {
    ok: true,
    value: {
      schemaVersion: schemaVersion as string,
      currentRunId,
      rounds,
    },
  };
}

/**
 * Parse the text of the index of the rounds.
 *
 * A text that is not JSON is an index that cannot be read: it is refused
 * with the same rule as an index of the wrong shape.
 */
export function parseProgressRoundIndexText(text: string): ProgressParseResult<ProgressRoundIndex> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, problems: ["the index of the rounds is not JSON"], version: null };
  }
  return parseProgressRoundIndex(raw);
}

/** How fresh the snapshot is, as far as the snapshot itself can tell. */
export type ProgressFreshness =
  | { readonly kind: "current"; readonly note: string }
  | { readonly kind: "stale"; readonly note: string }
  | { readonly kind: "ended"; readonly note: string };

/** The view model of the board. */
export interface ProgressBoard {
  readonly runId: string;
  readonly writtenAt: string;
  readonly state: string;
  readonly taskRef: string;
  readonly projectRef: string;
  readonly startedAt: string;
  readonly deadlineAt: string;
  readonly budget: ProgressBudget;
  readonly dispatches: readonly ProgressDispatch[];
  readonly reports: readonly ProgressReport[];
  readonly pauses: readonly ProgressPause[];
  readonly events: readonly ProgressEvent[];
  readonly intents: readonly ProgressIntent[];
  readonly sessions: readonly ProgressSession[];
  readonly blockedReason: string | null;
  /** Whether the snapshot still describes the run as it is now. */
  readonly freshness: ProgressFreshness;
}

/** The states in which a run is over. */
const ENDED_STATES = new Set(["completed", "failed"]);

/**
 * Build the view model of the board from a snapshot.
 *
 * The freshness of the snapshot is decided **by the snapshot itself**: the
 * reader has no other source, and it never claims that a run is going on.
 * A snapshot of a run that ended says so; a snapshot of a run that is still
 * active but that is older than the deadline of that run says that it is
 * older than the run; every other snapshot says what it is: a picture of
 * the moment it was written.
 */
export function buildProgressBoard(snapshot: ProgressSnapshot): ProgressBoard {
  const freshness = freshnessOf(snapshot);
  return {
    runId: snapshot.runId,
    writtenAt: snapshot.writtenAt,
    state: snapshot.state,
    taskRef: snapshot.taskRef,
    projectRef: snapshot.projectRef,
    startedAt: snapshot.startedAt,
    deadlineAt: snapshot.deadlineAt,
    budget: snapshot.budget,
    dispatches: snapshot.dispatches,
    reports: snapshot.reports,
    pauses: snapshot.pauses,
    events: snapshot.events,
    intents: snapshot.intents,
    sessions: snapshot.sessions,
    blockedReason: snapshot.blockedReason,
    freshness,
  };
}

/** Decide whether the snapshot still describes the run as it is now. */
function freshnessOf(snapshot: ProgressSnapshot): ProgressFreshness {
  if (ENDED_STATES.has(snapshot.state)) {
    return {
      kind: "ended",
      note: "这份快照记录的是一个已经结束的运行。",
    };
  }
  const writtenAt = Date.parse(snapshot.writtenAt);
  const updatedAt = Date.parse(snapshot.updatedAt);
  if (Number.isFinite(updatedAt) && Number.isFinite(writtenAt) && updatedAt > writtenAt) {
    return {
      kind: "stale",
      note: "这份快照比当前运行旧：运行在快照写入之后又变过，快照里的状态不再有效。",
    };
  }
  const deadlineAt = Date.parse(snapshot.deadlineAt);
  if (Number.isFinite(deadlineAt) && Number.isFinite(writtenAt) && writtenAt >= deadlineAt) {
    return {
      kind: "stale",
      note: "这份快照比当前运行旧：这个运行已经过了它自己的期限，快照里的状态不再有效。",
    };
  }
  return {
    kind: "current",
    note: "这份快照写于它自己的时刻；它记录的是那一刻的状态，不是当前运行的实时状态。",
  };
}

/**
 * The reason of a missing progress.
 *
 * The three reasons are fixed, so that the CLI and the panel say the same
 * thing about the same failure.
 */
export function progressProblemReason(kind: ProgressProblemKind): string {
  if (kind === "missing") {
    return "进度快照文件还不存在：没有找到 .maef/work/progress.json。";
  }
  if (kind === "unreadable") {
    return "进度快照文件读不出来。";
  }
  return "进度快照文件的内容不是合法的快照。";
}

/**
 * The reason why a snapshot was refused.
 *
 * A snapshot of a version this reader does not know is refused with a
 * reason that names that version: the panel fails closed and says why
 * instead of showing a blank page. Every other refusal has the one reason
 * of an invalid snapshot.
 */
export function progressSnapshotReason(version: string | null): string {
  if (version !== null && !PROGRESS_SNAPSHOT_KNOWN_SCHEMA_VERSIONS.includes(version)) {
    return `进度快照的版本是 ${version}，这个面板读的是 ${PROGRESS_SNAPSHOT_SCHEMA_VERSION}（也读旧的 ${PROGRESS_SNAPSHOT_LEGACY_SCHEMA_VERSION}）。`;
  }
  return progressProblemReason("invalid");
}
