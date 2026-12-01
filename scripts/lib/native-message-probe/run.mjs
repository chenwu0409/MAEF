/**
 * The execution of the probe.
 *
 * The execution is guarded on both ends: it needs an approval that
 * names a human and binds the manifest with a digest, and it refuses
 * every manifest that still carries a slot.
 *
 * The order of the run is fixed:
 *
 * 1. the approval is checked, the paths are checked, the credentials of
 *    the server are checked, and the budget is reserved under an
 *    exclusive lock, before the first request; a run without the
 *    password of the server is refused before it reserves anything;
 * 2. the session is created once and read back; the identity, the top
 *    level, the canonical directory, the model and the complete default
 *    deny policy have to match, otherwise the run stops before the
 *    first prompt;
 * 3. the prompts run one after the other. The second prompt is only
 *    sent when the first one was confirmed complete: an exact
 *    acknowledgement, an exact input, a complete and ordered output, a
 *    terminal finish and a quiet session on both sides of the tail.
 *
 * The whole run shares one absolute deadline. A call that runs into it
 * leaves an unknown outcome that is kept, with the key that was used,
 * and the run stops.
 *
 * The module never starts an instance by itself: the caller starts the
 * isolated instance and hands its loopback address to the probe. That
 * keeps the lifecycle of the process in the hands of the caller, which
 * knows which process is its own.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  PROBE_BUDGET_CEILING,
  ProbeError,
  approvalCovers,
  unresolvedSlots,
} from "./manifest.mjs";
import {
  effectiveLimits,
  assertLedgerProjectRoot,
  markStageUsed,
  readLedger,
  reserveStage,
  stageHasRun,
  withLedgerLock,
  writeLedgerAtomic,
  writeLedgerMarker,
} from "./budget.mjs";
import { assertApprovedTarget } from "./http.mjs";
import { PASSWORD_ENV_NAMES, readServerAuth } from "./auth.mjs";
import { createSession, getMessage, getSession, sendPrompt } from "./client.mjs";
import {
  PERMISSION_POLICY,
  buildPromptBody,
  buildSessionCreateBody,
  modelMatches,
  permissionsMatch,
} from "./protocol.mjs";
import { boundaryFrom, collectOutputs, waitForCompletion } from "./observe.mjs";
import { assertApprovedProjectRoot, assertInsideProject, resolveRunPaths, resolveSessionDirectory } from "./paths.mjs";
import { redactValue, usageSummary } from "./redact.mjs";

export const EVIDENCE_SCHEMA_VERSION = "0.3.0";

/** The three levels of a conclusion of the probe. */
export const EVIDENCE_LEVELS = ["direct_field", "composed_observation", "unknown"];

/** The conclusion of one item of the probe. */
function conclusion(id, level, statement, evidence) {
  return { id, level, statement, evidence: evidence ?? [] };
}

/** The text of a message, whatever shape the runtime uses for it. */
export function extractText(message) {
  if (typeof message?.payload?.text === "string") return message.payload.text;
  if (typeof message?.text === "string") return message.text;
  const parts = message?.parts;
  if (Array.isArray(parts)) {
    const texts = parts
      .filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text);
    if (texts.length > 0) return texts.join("");
  }
  return null;
}

/** Write the journal of the run without losing the text that was sent. */
export function writeJournal(path, entry) {
  mkdirSync(dirname(path), { recursive: true });
  let previous = {};
  if (existsSync(path)) {
    try {
      previous = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      previous = {};
    }
  }
  const merged = { ...previous, ...entry };
  writeFileSync(path, `${JSON.stringify(redactValue(merged), null, 2)}\n`, "utf8");
  return merged;
}

function defaultSleep(ms) {
  // The timer keeps the event loop alive on purpose: a run that waits
  // for the runtime has to stay alive while it waits. A timer that is
  // unref'd would let the process end with the wait unfinished.
  return new Promise((resolveSleep) => {
    setTimeout(resolveSleep, ms);
  });
}

/**
 * Finish a run.
 *
 * Every run ends here, whether it succeeded or not: the conclusions
 * are built from what was really observed, so that a failed run also
 * says what it did not manage to show.
 */
function finalize(evidence, exitCode, now) {
  evidence.conclusions = buildConclusions(evidence);
  evidence.finished_at = now();
  return { evidence, exitCode };
}

/**
 * Run the probe against an isolated instance.
 *
 * The caller has started the instance and knows its loopback address.
 * The probe never starts and never stops a process.
 */
export async function runProbe({
  manifest,
  projectRoot,
  fetchImpl,
  now = () => new Date().toISOString(),
  clock = () => Date.now(),
  sleep = defaultSleep,
  approvedBy,
  requestTimeoutMs,
}) {
  const startedAtMs = clock();

  // 1. The approval covers this run, or the run does not happen.
  if (!approvalCovers(manifest, { approvedBy, now: startedAtMs })) {
    throw new ProbeError(
      "not_approved",
      "the run is not approved: the approval does not cover this manifest, this moment and this caller",
      [
        "the approval must name a human, a scope, a time, an expiry and the stage of this manifest",
        "the caller must name the approver with --approved-by",
      ],
    );
  }
  const slots = unresolvedSlots(manifest);
  if (slots.length > 0) {
    throw new ProbeError(
      "unresolved_slot",
      `the run still carries slots: ${slots.join(", ")}`,
      slots.map((slot) => `the slot ${slot} is not filled in`),
    );
  }

  // 2. The address of the run is the address of the approval.
  assertApprovedTarget(manifest.network.baseUrl, manifest.approval.target.baseUrl);

  // 3. The project root of the run is the root that the approval binds.
  //    Another root would carry another ledger and would buy a second
  //    budget for the same approval, the same run and the same stage,
  //    so the run is refused before any request and before any write.
  const root = assertApprovedProjectRoot({
    approved: manifest.approval.target.projectRoot,
    requested: projectRoot,
  });

  // 4. The paths of the run are inside the approved project root.
  const paths = resolveRunPaths({ projectRoot: root.requested, runId: manifest.runId });
  assertInsideProject({ projectRoot: root.requested, target: paths.area, label: "the area of the probe" });
  assertInsideProject({ projectRoot: root.requested, target: paths.runRoot, label: "the root of the run" });
  assertInsideProject({ projectRoot: root.requested, target: paths.sessionDir, label: "the directory of the session" });
  assertInsideProject({ projectRoot: root.requested, target: paths.journalDir, label: "the journal of the run" });
  assertInsideProject({ projectRoot: root.requested, target: paths.ledgerPath, label: "the ledger of the probe" });
  assertInsideProject({ projectRoot: root.requested, target: paths.evidencePath, label: "the evidence of the run" });
  resolveSessionDirectory({ projectRoot: root.requested, relativeDirectory: manifest.session.directory });

  // 5. The effective limits are the smallest of the four limits.
  const stageLimits = {
    sessions: Math.min(PROBE_BUDGET_CEILING.sessions, manifest.approval.limits.sessions, manifest.budget.sessions),
    prompts: Math.min(PROBE_BUDGET_CEILING.prompts, manifest.approval.limits.prompts, manifest.budget.prompts),
    wallClockMs: Math.min(
      PROBE_BUDGET_CEILING.wallClockMs,
      manifest.approval.limits.wallClockMs,
      manifest.budget.wallClockMs,
    ),
  };
  const declared = readLedger(paths.ledgerPath, {
    markerPath: paths.ledgerMarkerPath,
    now: now(),
    projectRoot: root.real,
  });
  const declaredStage = declared.ledger.stages?.[manifest.stageId] ?? null;
  const limits = effectiveLimits({
    codeCeiling: PROBE_BUDGET_CEILING,
    approvalLimits: manifest.approval.limits,
    ledgerLimits: declaredStage?.limits ?? null,
    stageLimits,
  });

  // 6. The plan may not ask for more than the effective limits.
  if (manifest.prompts.length > limits.prompts) {
    throw new ProbeError(
      "budget_exceeded",
      `the plan sends ${manifest.prompts.length} prompts, the effective limit of this stage is ${limits.prompts}`,
      [`the effective limit is the smallest of the ceiling of the code, the approval, the ledger and the stage`],
    );
  }
  if (manifest.budget.sessions > limits.sessions) {
    throw new ProbeError(
      "budget_exceeded",
      `the plan asks for ${manifest.budget.sessions} sessions, the effective limit of this stage is ${limits.sessions}`,
      [],
    );
  }

  const deadlineAt = startedAtMs + limits.wallClockMs;
  const perRequestTimeout = Math.max(1, Math.min(requestTimeoutMs ?? 10_000, limits.wallClockMs));

  // 7. The credentials of the server are there before the budget is
  //    reserved. The server of OpenCode 2.3.0 asks for HTTP basic
  //    authentication and answers `401` to a request without it. A run
  //    that reserved its budget for that would spend the budget of the
  //    stage for a single `401`, so the run is refused before any
  //    request and before any write.
  if (readServerAuth() === null) {
    throw new ProbeError(
      "missing_credentials",
      "the environment holds no password for the server of the isolated instance",
      [
        `the password is read from ${PASSWORD_ENV_NAMES.join(" or ")}`,
        "the isolated instance has to run with the same password in its own environment",
        "the password is never written into the manifest, the journal or the evidence",
      ],
    );
  }

  // 8. The budget is reserved before the first request, under a lock.
  reserveBudget({
    paths,
    manifest,
    limits,
    now,
    projectRoot: root.real,
  });

  mkdirSync(paths.runRoot, { recursive: true });
  mkdirSync(paths.journalDir, { recursive: true });
  mkdirSync(paths.sessionDir, { recursive: true });

  const evidence = {
    schema_version: EVIDENCE_SCHEMA_VERSION,
    run_id: manifest.runId,
    stage_id: manifest.stageId,
    digest: manifest.digest,
    started_at: now(),
    finished_at: null,
    deadline_at: new Date(deadlineAt).toISOString(),
    project_root: root.real,
    outcome: "failed",
    instance: {
      executable: manifest.instance.executable,
      version: manifest.instance.version,
      run_root: manifest.instance.runRoot,
      port: manifest.instance.port,
    },
    session: {
      id: manifest.session.sessionId,
      created: false,
      identity_ok: null,
      top_level: null,
      directory_ok: null,
      model_ok: null,
      permissions_ok: null,
    },
    prompts: [],
    usage: null,
    budget: null,
    conclusions: [],
    refusals: [],
    notes: [],
    unknown: [],
  };

  // 9. The journal of the run is written before the first request.
  writeJournal(join(paths.journalDir, "session.json"), {
    runId: manifest.runId,
    stageId: manifest.stageId,
    sessionId: manifest.session.sessionId,
    directory: paths.sessionDir,
    title: manifest.session.title,
    provider: { providerId: manifest.provider.providerId, modelId: manifest.provider.modelId },
    permissions: manifest.permissions.ruleset,
    digest: manifest.digest,
    status: "prepared",
    at: now(),
  });

  // 10. The session is created once.
  const created = await createSession({
    baseUrl: manifest.network.baseUrl,
    body: buildSessionCreateBody({
      sessionId: manifest.session.sessionId,
      title: manifest.session.title,
      directory: paths.sessionDir,
      providerId: manifest.provider.providerId,
      modelId: manifest.provider.modelId,
      permissions: PERMISSION_POLICY,
    }),
    requestTimeoutMs: perRequestTimeout,
    deadlineAt,
    clock,
    fetchImpl,
  });
  if (!created.ok) {
    evidence.outcome = created.expired || created.timedOut ? "unknown" : "failed";
    evidence.unknown.push(
      created.shapeError
        ? `the creation of the session answered a shape that the fixed protocol does not prescribe: ${created.shapeError.detail}`
        : created.redirected
          ? "the creation of the session was answered with a redirect; the probe never follows a redirect"
          : created.timedOut
            ? "the creation of the session timed out: the outcome is unknown and the run stops"
            : `the creation of the session failed with the status ${created.status}`,
    );
    return finalize(evidence, 1, now);
  }
  evidence.session.created = true;
  markSpent({
    paths,
    manifest,
    unit: "session",
    id: manifest.session.sessionId,
    now,
    projectRoot: root.real,
  });

  // 11. The session is read back: the identity and the policy are direct fields.
  const readBack = await getSession({
    baseUrl: manifest.network.baseUrl,
    sessionID: manifest.session.sessionId,
    requestTimeoutMs: perRequestTimeout,
    deadlineAt,
    clock,
    fetchImpl,
  });
  if (!readBack.ok) {
    evidence.outcome = "failed";
    evidence.unknown.push(
      readBack.shapeError
        ? `the session could not be read back: ${readBack.shapeError.detail}`
        : readBack.redirected
          ? "the session could not be read back: the runtime answered with a redirect"
          : `the session could not be read back: the status was ${readBack.status}`,
    );
    return finalize(evidence, 1, now);
  }
  const info = readBack.value ?? {};
  const parentID = info.parentID;
  evidence.session.identity_ok = info.id === manifest.session.sessionId;
  evidence.session.top_level = parentID === undefined || parentID === null;
  evidence.session.directory_ok = info.location?.directory === paths.sessionDir;
  evidence.session.model_ok = modelMatches(info, {
    providerId: manifest.provider.providerId,
    modelId: manifest.provider.modelId,
  });
  evidence.session.permissions_ok = permissionsMatch(info.permissions);
  const identityProblems = [];
  if (!evidence.session.identity_ok) identityProblems.push("the id of the session does not match the manifest");
  if (!evidence.session.top_level) identityProblems.push("the session is not a top level session");
  if (!evidence.session.directory_ok) identityProblems.push("the directory of the session does not match the manifest");
  if (!evidence.session.model_ok) identityProblems.push("the model of the session does not match the manifest");
  if (!evidence.session.permissions_ok) {
    identityProblems.push("the stored permission policy is not the complete default deny policy");
  }
  if (identityProblems.length > 0) {
    evidence.outcome = "failed";
    evidence.refusals.push(...identityProblems);
    evidence.unknown.push("no prompt was sent: the session did not match the manifest");
    return finalize(evidence, 1, now);
  }
  writeJournal(join(paths.journalDir, "session.json"), {
    status: "verified",
    at: now(),
  });

  // 12. The prompts run one after the other.
  for (let index = 0; index < manifest.prompts.length; index += 1) {
    const prompt = manifest.prompts[index];
    // The keys of the messages that the probe sent before this one are
    // the historical inputs; the keys of the messages that it has not
    // sent yet are the early inputs. A key of the second kind that is
    // already in the session appeared too early, and it does not get
    // an exemption because it is on the list of the plan.
    const priorKeys = manifest.prompts.slice(0, index).map((entry) => entry.messageKey);
    const laterKeys = manifest.prompts.slice(index + 1).map((entry) => entry.messageKey);
    const record = {
      index,
      message_key: prompt.messageKey,
      status: "running",
      not_run_reason: null,
      ack: null,
      input: { read_back: false, text_matches: null, session_matches: null },
      outputs: {
        complete: false,
        pages: [],
        count: 0,
        ids: [],
        truncated: false,
        duplicate: false,
        gap: false,
        cursor_loop: false,
        foreign_input: false,
        early_next_input: false,
        historical_inputs: 0,
        failed: null,
        reason: null,
        problems: [],
        observations: [],
      },
      finish: { reason: null, terminal: false },
      boundary: { observed: false, busy_before: null, busy_after: null, version_before: null, version_after: null, stable: null },
      failures: [],
      unknown: null,
    };
    evidence.prompts.push(record);

    const journalPath = join(paths.journalDir, `${prompt.messageKey}.json`);
    writeJournal(journalPath, {
      runId: manifest.runId,
      stageId: manifest.stageId,
      sessionId: manifest.session.sessionId,
      messageKey: prompt.messageKey,
      text: prompt.text,
      status: "prepared",
      at: now(),
    });

    const sent = await sendPrompt({
      baseUrl: manifest.network.baseUrl,
      sessionID: manifest.session.sessionId,
      body: buildPromptBody({
        id: prompt.messageKey,
        text: prompt.text,
        metadata: { maef: { runId: manifest.runId, stageId: manifest.stageId, messageKey: prompt.messageKey } },
      }),
      requestTimeoutMs: perRequestTimeout,
      deadlineAt,
      clock,
      fetchImpl,
    });
    if (!sent.ok) {
      record.status = sent.timedOut ? "unknown" : "failed";
      record.unknown = sent.timedOut
        ? "the send timed out: the outcome is unknown, the run stops and the key is not used again"
        : sent.redirected
          ? "the send was answered with a redirect; the probe never follows a redirect"
          : sent.shapeError
            ? `the send answered a shape that the fixed protocol does not prescribe: ${sent.shapeError.detail}`
            : `the send failed with the status ${sent.status}`;
      record.failures.push(record.unknown);
      evidence.outcome = "unknown";
      evidence.unknown.push(`the message ${prompt.messageKey} has an unknown outcome`);
      writeJournal(journalPath, { status: record.status, at: now() });
      markRemainingNotRun(evidence, manifest, index + 1, "the previous prompt did not finish");
      return finalize(evidence, 1, now);
    }

    const ack = sent.value ?? {};
    const ackIdMatches = ack.id === prompt.messageKey;
    const ackSessionMatches = ack.sessionID === undefined || ack.sessionID === null || ack.sessionID === manifest.session.sessionId;
    const ackTypeMatches = ack.type === undefined || ack.type === null || ack.type === "user";
    record.ack = {
      id: ack.id ?? null,
      session_id: ack.sessionID ?? null,
      type: ack.type ?? null,
      id_matches: ackIdMatches,
      session_matches: ackSessionMatches,
      type_matches: ackTypeMatches,
      // The whole acknowledgement is kept, after the redaction: it is
      // the answer of the runtime about the message that was sent.
      body: redactValue(ack),
    };
    if (!ackIdMatches || !ackSessionMatches || !ackTypeMatches) {
      record.status = "unknown";
      record.unknown = "the acknowledgement of the message does not match the message that was sent";
      record.failures.push(record.unknown);
      evidence.outcome = "unknown";
      evidence.unknown.push(`the message ${prompt.messageKey} was not acknowledged as it was sent`);
      writeJournal(journalPath, { status: "unknown", ack, at: now() });
      markRemainingNotRun(evidence, manifest, index + 1, "the previous prompt was not acknowledged");
      return finalize(evidence, 1, now);
    }
    markSpent({ paths, manifest, unit: "prompt", id: prompt.messageKey, now, projectRoot: root.real });
    writeJournal(journalPath, { status: "sent", ack, at: now() });

    // 11a. The input is read back by its key.
    const input = await getMessage({
      baseUrl: manifest.network.baseUrl,
      sessionID: manifest.session.sessionId,
      messageID: prompt.messageKey,
      requestTimeoutMs: perRequestTimeout,
      deadlineAt,
      clock,
      fetchImpl,
    });
    record.input.read_back = input.ok;
    if (input.ok) {
      const message = input.value ?? {};
      const text = extractText(message);
      record.input.text_matches = text === prompt.text;
      record.input.session_matches =
        message.sessionID === undefined || message.sessionID === null || message.sessionID === manifest.session.sessionId;
      record.input.id_matches = message.id === prompt.messageKey;
    }
    if (!input.ok || record.input.text_matches !== true || record.input.session_matches !== true || record.input.id_matches !== true) {
      record.status = "unknown";
      record.unknown = "the input of the message could not be read back exactly as it was sent";
      record.failures.push(record.unknown);
      evidence.outcome = "unknown";
      evidence.unknown.push(`the message ${prompt.messageKey} was not read back exactly as it was sent`);
      writeJournal(journalPath, { status: "unknown", at: now() });
      markRemainingNotRun(evidence, manifest, index + 1, "the previous prompt was not read back");
      return finalize(evidence, 1, now);
    }

    // 11b. The run waits, with a bound, until the session is not busy.
    const waited = await waitForCompletion({
      baseUrl: manifest.network.baseUrl,
      sessionID: manifest.session.sessionId,
      requestTimeoutMs: perRequestTimeout,
      deadlineAt,
      clock,
      sleep,
      fetchImpl,
    });
    if (!waited.ok) {
      record.status = waited.reason === "deadline" ? "unknown" : "failed";
      record.unknown = `the session did not come to an end: ${waited.reason}`;
      record.failures.push(record.unknown);
      evidence.outcome = "unknown";
      evidence.unknown.push(`the message ${prompt.messageKey} never reached an end`);
      writeJournal(journalPath, { status: record.status, at: now() });
      markRemainingNotRun(evidence, manifest, index + 1, "the previous prompt never reached an end");
      return finalize(evidence, 1, now);
    }

    // 11c. The tail of the messages lies between two observations.
    const beforeResponse = await getSession({
      baseUrl: manifest.network.baseUrl,
      sessionID: manifest.session.sessionId,
      requestTimeoutMs: perRequestTimeout,
      deadlineAt,
      clock,
      fetchImpl,
    });
    const before = beforeResponse.ok ? beforeResponse.value : null;
    const collected = await collectOutputs({
      baseUrl: manifest.network.baseUrl,
      sessionID: manifest.session.sessionId,
      inputID: prompt.messageKey,
      priorKeys,
      laterKeys,
      requestTimeoutMs: perRequestTimeout,
      deadlineAt,
      clock,
      fetchImpl,
    });
    const afterResponse = await getSession({
      baseUrl: manifest.network.baseUrl,
      sessionID: manifest.session.sessionId,
      requestTimeoutMs: perRequestTimeout,
      deadlineAt,
      clock,
      fetchImpl,
    });
    const after = afterResponse.ok ? afterResponse.value : null;
    record.outputs = {
      complete: collected.ok,
      pages: collected.pages,
      count: collected.outputs.length,
      ids: collected.outputs.map((message) => message?.id ?? null),
      truncated: collected.truncated,
      duplicate: collected.duplicate,
      gap: collected.gap,
      cursor_loop: collected.cursorLoop,
      foreign_input: collected.foreign,
      early_next_input: collected.earlyNextInput,
      historical_inputs: collected.historicalInputs,
      failed: collected.failed,
      reason: collected.reason,
      // The problems and the observations are kept, so that a turn
      // that was not legal can be looked at again without a new run.
      problems: collected.problems,
      observations: collected.observations,
    };
    record.boundary = boundaryFrom(before, after);

    if (!collected.ok) {
      record.status = "failed";
      record.unknown = `the outputs of the message could not be collected: ${collected.reason}`;
      for (const problem of collected.problems) record.failures.push(`${problem.code}: ${problem.detail}`);
      if (record.failures.length === 0) record.failures.push(record.unknown);
      evidence.outcome = "failed";
      evidence.unknown.push(`the outputs of the message ${prompt.messageKey} could not be collected`);
      writeJournal(journalPath, { status: "failed", at: now() });
      markRemainingNotRun(evidence, manifest, index + 1, "the previous prompt had no complete output");
      return finalize(evidence, 1, now);
    }

    // 11d. The turn has to end with a successful finish.
    const last = collected.outputs.length > 0 ? collected.outputs[collected.outputs.length - 1] : null;
    const finishReason = last?.finish ?? null;
    record.finish = {
      reason: finishReason,
      terminal: finishReason === "stop",
    };
    if (finishReason !== "stop") {
      record.status = "failed";
      record.unknown =
        finishReason === null
          ? "the turn did not end with a finish reason"
          : `the turn ended with the finish reason ${finishReason}, which is not the successful one`;
      record.failures.push(record.unknown);
      evidence.outcome = "failed";
      evidence.unknown.push(`the message ${prompt.messageKey} did not end successfully`);
      writeJournal(journalPath, { status: "failed", at: now() });
      markRemainingNotRun(evidence, manifest, index + 1, "the previous prompt did not end successfully");
      return finalize(evidence, 1, now);
    }

    // 11e. The session has to be quiet on both sides of the tail.
    if (record.boundary.stable !== true) {
      record.status = "failed";
      record.unknown = "the session was not quiet on both sides of the tail of the messages";
      record.failures.push(record.unknown);
      evidence.outcome = "failed";
      evidence.unknown.push(`the boundary of the message ${prompt.messageKey} could not be shown to be stable`);
      writeJournal(journalPath, { status: "failed", at: now() });
      markRemainingNotRun(evidence, manifest, index + 1, "the previous prompt had no stable boundary");
      return finalize(evidence, 1, now);
    }

    record.status = "completed";
    record.failures = [];
    writeJournal(journalPath, { status: "completed", at: now() });
  }

  // 13. The usage is observed, never promised.
  const final = await getSession({
    baseUrl: manifest.network.baseUrl,
    sessionID: manifest.session.sessionId,
    requestTimeoutMs: perRequestTimeout,
    deadlineAt,
    clock,
    fetchImpl,
  });
  if (!final.ok) {
    // A usage that is read too late, or not at all, is unknown. The run
    // does not turn into a success with a usage that it did not read
    // inside its deadline.
    evidence.usage = null;
    evidence.outcome = "unknown";
    evidence.unknown.push(
      "the final read of the session did not answer inside the deadline: the usage of the run is unknown and the run does not claim to be complete",
    );
    evidence.budget = budgetOf(paths, manifest);
    return finalize(evidence, 1, now);
  }
  if (clock() >= deadlineAt) {
    // The deadline passed before the run could say that it was done.
    evidence.usage = null;
    evidence.outcome = "unknown";
    evidence.unknown.push("the deadline of the run passed before the run could declare itself complete");
    evidence.budget = budgetOf(paths, manifest);
    return finalize(evidence, 1, now);
  }
  evidence.usage = usageSummary(final.value);

  evidence.budget = budgetOf(paths, manifest);
  evidence.conclusions = buildConclusions(evidence);
  evidence.outcome = "completed";
  return finalize(evidence, 0, now);
}

/** Mark the prompts that were not run. */
function markRemainingNotRun(evidence, manifest, fromIndex, reason) {
  for (let index = fromIndex; index < manifest.prompts.length; index += 1) {
    evidence.prompts.push({
      index,
      message_key: manifest.prompts[index].messageKey,
      status: "not_run",
      not_run_reason: reason,
      ack: null,
      input: { read_back: false, text_matches: null, session_matches: null },
      outputs: {
        complete: false,
        pages: [],
        count: 0,
        ids: [],
        truncated: false,
        duplicate: false,
        gap: false,
        cursor_loop: false,
        foreign_input: false,
        early_next_input: false,
        historical_inputs: 0,
        failed: null,
        reason: null,
        problems: [],
        observations: [],
      },
      finish: { reason: null, terminal: false },
      boundary: { observed: false, busy_before: null, busy_after: null, version_before: null, version_after: null, stable: null },
      failures: [],
      unknown: null,
    });
  }
}

/**
 * Reserve the budget of the stage.
 *
 * The check and the reservation are one step under an exclusive lock,
 * so that two processes cannot both pass the check. The reservation is
 * written before the first request: a run that never reached the
 * runtime still spent it.
 */
function reserveBudget({ paths, manifest, limits, now, projectRoot }) {
  withLedgerLock(paths.ledgerPath, () => {
    const { ledger, firstInit } = readLedger(paths.ledgerPath, {
      markerPath: paths.ledgerMarkerPath,
      now: now(),
      projectRoot,
    });
    assertLedgerProjectRoot({ ledger, projectRoot });
    if (stageHasRun(ledger, manifest.stageId, manifest.runId)) {
      throw new ProbeError(
        "duplicate_run",
        `the run ${manifest.runId} already spent budget in the stage ${manifest.stageId} of the ledger of the probe`,
        [`the run ${manifest.runId} is already in the ledger of the stage ${manifest.stageId}`],
      );
    }
    reserveStage({
      ledger,
      stageId: manifest.stageId,
      runId: manifest.runId,
      unit: "session",
      count: manifest.budget.sessions,
      purpose: "native message probe",
      now: now(),
      limits: { session: limits.sessions, prompt: limits.prompts },
    });
    reserveStage({
      ledger,
      stageId: manifest.stageId,
      runId: manifest.runId,
      unit: "prompt",
      count: manifest.prompts.length,
      purpose: "native message probe",
      now: now(),
      limits: { session: limits.sessions, prompt: limits.prompts },
    });
    writeLedgerAtomic(paths.ledgerPath, ledger);
    if (firstInit) writeLedgerMarker(paths.ledgerMarkerPath, now());
  });
}

/** Mark one reservation of the run as spent and write the ledger. */
function markSpent({ paths, manifest, unit, id, now, projectRoot }) {
  withLedgerLock(paths.ledgerPath, () => {
    const { ledger } = readLedger(paths.ledgerPath, {
      markerPath: paths.ledgerMarkerPath,
      now: now(),
      projectRoot,
    });
    markStageUsed({ ledger, stageId: manifest.stageId, runId: manifest.runId, unit, id, now: now() });
    writeLedgerAtomic(paths.ledgerPath, ledger);
  });
}

/** The usage of the ledger of the probe, for the evidence. */
function budgetOf(paths, manifest) {
  try {
    const { ledger } = readLedger(paths.ledgerPath, {
      markerPath: paths.ledgerMarkerPath,
      now: new Date().toISOString(),
      projectRoot: paths.projectRoot,
    });
    const stage = ledger.stages?.[manifest.stageId] ?? null;
    if (!stage) return null;
    const usage = {};
    for (const unit of ["session", "prompt"]) {
      const entries = stage.entries.filter((entry) => entry.unit === unit);
      usage[unit] = {
        limit: stage.limits[unit],
        used: entries.filter((entry) => entry.used === true).length,
        reserved: entries.filter((entry) => entry.used !== true).length,
      };
    }
    return { stage_id: manifest.stageId, ...usage };
  } catch {
    return null;
  }
}

/**
 * The conclusions of the run, with their level.
 *
 * A conclusion that a field of the protocol proves is a direct field. A
 * conclusion that only holds under the stated preconditions is a
 * composed observation. Everything else stays unknown.
 */
export function buildConclusions(evidence) {
  const conclusions = [];
  conclusions.push(
    evidence.session.identity_ok === true &&
      evidence.session.top_level === true &&
      evidence.session.directory_ok === true &&
      evidence.session.model_ok === true
      ? conclusion(
          "session_identity",
          "direct_field",
          "the session that was read back carries the id, the top level, the canonical directory and the model of the manifest",
          [
            `the identity was checked: ${String(evidence.session.identity_ok)}`,
            `the session is a top level session: ${String(evidence.session.top_level)}`,
            `the directory matches: ${String(evidence.session.directory_ok)}`,
            `the model matches: ${String(evidence.session.model_ok)}`,
          ],
        )
      : conclusion("session_identity", "unknown", "the session that was read back did not match the manifest", []),
  );
  conclusions.push(
    evidence.session.permissions_ok === true
      ? conclusion(
          "permission_policy",
          "direct_field",
          "the runtime stored the complete default deny policy that the probe sent",
          [
            "the rule denies every action on every resource",
            "the source of the rule is packages/core/src/permission.ts line 20 at the commit a6b15d33daf6ab7d35569f6d711fdb630b9f04e7",
            "the rules of the session are evaluated last, so the session deny wins over the rules of the agent",
            "what is proved here is that the policy was stored, not that a tool call was refused by the runtime",
          ],
        )
      : conclusion("permission_policy", "unknown", "the runtime did not store the complete default deny policy", []),
  );
  for (const record of evidence.prompts) {
    const key = record.message_key;
    conclusions.push(
      record.ack?.id_matches === true && record.ack?.session_matches === true
        ? conclusion(
            `prompt_${key}_acknowledged`,
            "direct_field",
            `the message ${key} was acknowledged with its own key and its own session`,
            [`the acknowledgement carried the id ${String(record.ack?.id ?? "")}`],
          )
        : conclusion(`prompt_${key}_acknowledged`, "unknown", `the message ${key} was not acknowledged as it was sent`, []),
    );
    conclusions.push(
      record.input.read_back === true && record.input.text_matches === true
        ? conclusion(
            `prompt_${key}_input`,
            "direct_field",
            `the message ${key} was read back with the body that was sent`,
            [],
          )
        : conclusion(`prompt_${key}_input`, "unknown", `the message ${key} was not read back with the body that was sent`, []),
    );
    conclusions.push(
      record.outputs.complete === true
        ? conclusion(
            `prompt_${key}_outputs`,
            "direct_field",
            `the outputs of the message ${key} were read completely: ${record.outputs.count} answer(s), ${record.outputs.pages.length} page(s)`,
            record.outputs.pages.map((page) => `page ${page.index}: ${page.messages} message(s)`),
          )
        : conclusion(
            `prompt_${key}_outputs`,
            "unknown",
            `the outputs of the message ${key} were not read completely: ${String(record.outputs.reason ?? "unknown")}`,
            [],
          ),
    );
    conclusions.push(
      record.finish.terminal === true
        ? conclusion(`prompt_${key}_finish`, "direct_field", `the turn of the message ${key} ended with the finish reason stop`, [])
        : conclusion(
            `prompt_${key}_finish`,
            "unknown",
            `the turn of the message ${key} did not end with the successful finish reason`,
            [],
          ),
    );
    conclusions.push(
      record.boundary.stable === true
        ? conclusion(
            `prompt_${key}_session_quiet`,
            "composed_observation",
            `the session was not busy on both sides of the tail of the message ${key} and its version did not move`,
            [
              "the precondition is a session that is dedicated to this probe and that receives no other input",
              "the observation is finite: it says what the session held at the two moments that were looked at",
            ],
          )
        : conclusion(
            `prompt_${key}_session_quiet`,
            "unknown",
            `the session was not quiet on both sides of the tail of the message ${key}`,
            [],
          ),
    );
  }
  conclusions.push(
    conclusion(
      "dispatch_level_event",
      "unknown",
      "the native runtime has no event that belongs to one dispatch; the attribution of an output to a dispatch is a composed observation under the stated preconditions",
      ["the preconditions are: a dedicated session, one input in flight, an exact read back, a complete ordered output, no foreign input, a terminal finish and a quiet session"],
    ),
  );
  conclusions.push(
    conclusion(
      "usage",
      "unknown",
      "the cost and the tokens are observations of the runtime; the probe does not promise a hard limit",
      [],
    ),
  );
  return conclusions;
}
