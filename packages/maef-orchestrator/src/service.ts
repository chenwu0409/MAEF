import {
  CONTRACT_READ_FIELDS,
  contractReadChannelOf,
  dispatchScopeOf,
  emptyContractReadPathMap,
  readReferenceProblems,
  renderContractReadChannel,
  type ContractReadChannel,
  type ContractReadField,
  type ContractReadPathMap,
} from "./dispatch-scope.js";
import {
  guardianCommandGrantOf,
  guardianCommandGuidance,
} from "./guardian-command-grant.js";
import { selectCurrentFactViews } from "./facts.js";
import { classifyModelFailure, type ModelFailure } from "./model-failure.js";
import {
  decideSelfDecision,
  isSelfDecisionListConfirmed,
  loadSelfDecisionList,
  type SelfDecisionList,
  type SelfDecisionRequest,
  type SelfDecisionVerdict,
} from "./self-decision.js";
import {
  readSelfDecisionCounts,
  renderSelfDecisionReading,
  type SelfDecisionReading,
} from "./self-decision-reading.js";
/**
 * The work loop service.
 *
 * The service owns one run at a time and drives it: it sends what the
 * Orchestrator decided, checks what came back, and stops when it cannot
 * continue without a human.
 *
 * The rules it holds:
 *
 * - The host never writes the task of a role. The Orchestrator decides
 *   what the Builder and the Guardian do; the host only executes the
 *   decision after it was checked.
 * - The message key of a dispatch is on disk before the send, and the
 *   claim of the dispatch is on disk before the send as well. A dispatch
 *   whose outcome is unknown is never sent again.
 * - One dispatch is sent at most once: the claim is a compare and set in
 *   the authority of the run, not a promise of the memory of one object.
 * - A decision that is outside the scope a human granted, that names
 *   another role, that speaks for a role it is not, that leans on a report
 *   that is not the current one, or that names a report that does not
 *   exist, is refused as a whole.
 * - A budget is a number of dispatches and a run has a deadline. Neither
 *   of them is reset by a restart.
 * - The input of a dispatch has to be exactly the body the host sent. The
 *   host may not accept an answer that it cannot tie to its own message.
 * - A complete answer is not enough on its own: the session has to be at
 *   a stable boundary before the host builds a report on it.
 * - The local steps of a run are one transaction each, so that a crash in
 *   the middle of them leaves a run that a restart may finish.
 *
 * The public surface of the contracts is used on purpose here:
 * `answerSchemaVersions` and `reportVersionRules` tell the note of a
 * repair which version of the report the role has to write,
 * `checkVersionedReport` is the check that refuses a report of the version
 * 0.2.0 that carries no evidence, and `contentOfReport` is the handover
 * of a delivery. They are pure functions and they are exported on purpose:
 * a test or a reviewer outside the package has to be able to read the
 * rule and the handover and not only the outcome of a run.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { CoreInstanceLock, newId } from "@maef/core";
import { attributeOutput, progressNotificationsOf } from "./attribution.js";
import {
  baselineBinding,
  canonicalJson,
  loadCodingTeamBaseline,
  roleBaselineView,
  sameBaseline,
  type CodingTeamBaseline,
} from "./baseline.js";
import {
  answerSchemaVersion,
  answerSchemaVersions,
  checkIntent,
  checkReport,
  COMMAND_REQUEST_FIELD,
  COMMAND_REQUEST_RULE,
  NO_DELIVERY_OUTCOME,
  normalizeIntent,
  normalizeReport,
  parseIntent,
  parseReport,
  REPORT_SCHEMA_NAME,
  INTENT_SCHEMA_NAME,
  type ChangedField,
  type IntentDocument,
  type ReportArtifact,
  type ReportCommandRequest,
  type ReportDocument,
  type ReportFinding,
  type ReportNoDelivery,
  type ReportReadingDestination,
  type ReportTestEvidence,
  type ReportVerificationPlan,
} from "./contracts.js";
import { withDeadlineAt, type DeadlineBudget } from "./deadline.js";
import {
  allAcknowledged,
  buildCheckpoint,
  checkpointIdOf,
  decideTrigger,
  handoffAcksOf,
  handoffPackOf,
  isSha256,
} from "./checkpoint.js";
import { WorkLoopError, isWorkLoopError } from "./errors.js";
import {
  checkScopeSubset,
  isInsideScope,
  isSafeRelativePath,
  normalisePath,
  validateTaskPolicy,
  type PolicyViolation,
} from "./policy.js";
import { readProjectRuleViews, type ProjectRuleView } from "./project-rules.js";
import {
  renderStageReading,
  MAX_REWORK_ROUNDS as MAX_REWORK_ROUNDS_FRAMEWORK,
} from "./stage-reading.js";
import { FACT_MANIFEST_PATH, readFactViews, type FactAssembly } from "./facts.js";
import {
  argvOf,
  buildTaskContract,
  indexEntryOf,
  renderTaskInput,
  sopTaskDigest,
  validateTaskContract,
  writeTaskBody,
  MAX_TASK_SENTENCE_LENGTH,
  MAX_TASK_INPUT_LENGTH,
  type TaskContractInputEntry,
} from "./task-contract.js";
import {
  checkEnvelopeLength,
  decodeEnvelope,
  encodeEnvelope,
  envelopeProblems,
  roleProfileOf,
  ENVELOPE_SCHEMA_VERSION,
  MAX_ENVELOPE_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_RUN_ENVELOPE_LENGTH,
  type ContractEnvelope,
  type HostEnvelope,
  type ReportContent,
  type RoleProfile,
} from "./protocol.js";
import {
  ANSWER_SHAPE_REQUIREMENT,
  answerShapeNote,
  answerShapeTemplate,
  scopeChecklist,
  type AnswerShapeContext,
} from "./answer-shape.js";
import {
  authorizationFileProblems,
} from "./authorization-files.js";
import type { PortMessage, WorkLoopPort } from "./port.js";
import { hasOwn, SchemaRegistry, resolveSchemaDir, validateAgainstSchema, type SchemaViolation } from "./schema.js";
import {
  boundFactViewsOf,
  derivedDiffOf,
  derivedTrackOf,
  ruleTrackOf,
  type DerivedViewChange,
} from "./view-tracks.js";
import { WorkLoopStore, type RunTransition, type TransitionGuard } from "./store.js";
import {
  occupancyPctOfPayload,
  renderWaterLevelLine,
  waterLevelOf,
} from "./context-water-level.js";
import {
  mergeReadPositions,
  readPositionLedgerOf,
  readPositionLedgerPath,
  renderReadPositionSection,
  writeReadPositionLedger,
  type ReadPositionLedger,
} from "./read-position-ledger.js";
import {
  WORK_LOOP_ROLES,
  type Checkpoint,
  type CheckpointRecord,
  type CheckpointTrigger,
  type ContractReadPaths,
  type DispatchRecord,
  type FactViewRecord,
  type HandoffAck,
  type HandoffPack,
  type PauseRecord,
  type ProgressNotification,
  type ReportRecord,
  type RoleBinding,
  type RoleViewRecord,
  type RunRecord,
  type RunStatus,
  type TaskPolicy,
  type WorkLoopRole,
  type WorkLoopStartInput,
} from "./types.js";

/**
 * How many times one role may be asked for its answer again in one run.
 *
 * The host asks a role again when its answer does not satisfy the contract
 * of the role. The number is small on purpose: the repair is a way to
 * keep a run alive, not a way to let a role guess forever. The third
 * refusal pauses the run, as it did before the repair existed.
 */
const MAX_REPAIRS_PER_ROLE = 2;

/**
 * How many times one role may be asked for the **shape** of its answer
 * again in one run.
 *
 * The shape of an answer and the meaning of an answer are counted apart:
 * a form that is wrong has an allowance of its own, and it does not take
 * the allowance of a request that left the scope. A pure form that is
 * wrong may not push a real violation out of the round.
 *
 * The number was decided by the owner on 2026-12-05, with the rest of the
 * self-repair loop of that day.
 */
const MAX_SHAPE_REPAIRS_PER_ROLE = 1;

/**
 * How many times one round may ask the Builder for a rework.
 *
 * A rework is the answer to a review that found a defect: the Orchestrator
 * sends the Builder back to its work and the Guardian reviews the result
 * again, in the same round. The number is small on purpose: a rework is a
 * way to keep a round alive, not a way to let the two roles argue for ever.
 * The third rework request pauses the run, as a reason of its own
 * (`rework_exhausted`), so that a human decides what happens next.
 *
 * The number is counted out of the **ledger** of the run and not out of the
 * memory of the process: a host that restarts finds the same count, and a
 * run may not buy a third rework with a restart.
 *
 * The constant lives with the reading of the stage, because the reading
 * tells the Orchestrator how many reworks a round has left.
 */
const MAX_REWORK_ROUNDS = MAX_REWORK_ROUNDS_FRAMEWORK;

/**
 * The outcomes of a review that ask for a rework.
 *
 * A review that approves a delivery asks for a decision of the run and not
 * for another delivery; a review that found a defect asks the Builder to
 * repair it. The two are told apart here and nowhere else, so that the
 * stage of the run has one rule and not two.
 */
const REWORK_OUTCOMES: readonly string[] = ["defect_found", "needs_rework"];

/**
 * The refusal of the stage of a run.
 *
 * The two refusals are two different facts and they pause the run with two
 * different reasons: a decision that asks for a step the run may not take
 * is a `stage_violation`, and a decision that asks for a rework after the
 * last rework of the round is a `rework_exhausted`. The reason of the pause
 * says which one of the two it was.
 */
interface StageRefusal {
  readonly reason: "stage_violation" | "rework_exhausted";
  readonly detail: string;
  /**
   * What the run may do next, in the words of the run.
   *
   * A refusal that only names the rule leaves the reader of the pause with
   * a rule and nothing else. These steps say what the next dispatch has to
   * be, so that a human who resumes the run knows what to write in the
   * note of the resume.
   */
  readonly nextSteps: readonly string[];
}

/**
 * The contract envelope of a run, with the id of its dispatch and the note
 * of the host.
 *
 * The contract envelope carries no id of a dispatch and no note of its own
 * in the contract of the repository, and the host does not change the
 * contract: the two fields are declared at the top level of the contract of
 * the envelopes, so a contract that is asked for again may carry them
 * without a new field and without a new version.
 */
type CorrectedContractEnvelope = ContractEnvelope & {
  readonly dispatch_id: string;
  readonly note?: string;
};

/**
 * The statuses of a dispatch that mean the message really left the host.
 *
 * A dispatch that is still `prepared` or `claimed` has **not** left the
 * host: the message is written on the disk, but nobody read it. Such a
 * dispatch may not count as a delivery: a role that never received the
 * rules of the project keeps its right to receive them.
 *
 * A dispatch that is `unknown` is not counted either: the host does not
 * know whether the message arrived, and the safe choice is to deliver the
 * material again rather than to starve a role of it. A dispatch that
 * `failed` was not delivered, and a dispatch that was `rejected` was
 * delivered and refused by the runtime — it counts, because the role saw
 * the message.
 */
const DELIVERED_DISPATCH_STATUSES: readonly string[] = [
  "sent",
  "acknowledged",
  "completed",
  "rejected",
];

/**
 * The room that is kept aside for the parts of the task input that are
 * written after the material of the channel is cut.
 *
 * The task input of a message has a limit, and the water level and the
 * read positions are written into it after the material of the channel.
 * The room of the two is kept aside before the cut, so that a message
 * with a long channel never grows past the limit of the task input.
 */
const RESERVED_ROOM = 2_000;

export interface WorkLoopServiceOptions {
  /**
   * The normative asset that the roles of the run are given.
   *
   * The host may hand the asset in, so that the check of the contracts
   * and the run itself read **one** version of it. When it is not handed
   * in, the service reads it itself; a run is never given the rules of
   * two different versions.
   */
  readonly baseline?: CodingTeamBaseline;
  /** The directory of the normative asset, when it is not handed in. */
  readonly policyDir?: string;
  /** The controlled directory the host gives to the work loop. */
  readonly runDir: string;
  readonly port: WorkLoopPort;
  /** The execution epoch of this owner. */
  readonly epoch: string;
  /** A name for this owner; it is never a process id. */
  readonly ownerId: string;
  /** The directory of the repository schemas. */
  readonly schemaDir?: string;
  /** The clock of the host; the wall clock of a run is measured with it. */
  readonly clock?: () => number;
  /**
   * The largest message of the host, in characters.
   *
   * The cap of the host is the constant of `protocol.ts`
   * (`MAX_ENVELOPE_LENGTH`). A host may **lower** it for a transport that
   * is smaller and may never raise it: the cap is a hard one and a host
   * that raises it would send the message that the cap was written to
   * refuse.
   */
  readonly maxEnvelopeLength?: number;
  /**
   * The largest total of the messages of one run, in characters.
   *
   * The same rule as the one of a single message: the host may lower the
   * cap of `protocol.ts` and may never raise it.
   */
  readonly maxRunEnvelopeLength?: number;
  /** The faults the host injects on purpose, for the tests. */
  readonly faults?: WorkLoopFaults;
  /**
   * The file of the list of the decisions the owner lets the machine take.
   *
   * The list is the one file of the owner:
   * `docs/next-generation/self-decision-list.json`. The host reads **that**
   * file and keeps no copy of it: a copy would drift away from the list of
   * the owner.
   *
   * The field is optional, and when it is absent the environment variable
   * `MAEF_SELF_DECISION_LIST` is read instead. A path that names no file,
   * a file that cannot be read, a file that is not the list, and a list
   * that the owner has not confirmed all grant **nothing**: the runtime
   * then behaves exactly as it behaved before the wiring, word for word.
   */
  readonly selfDecisionListPath?: string;
}

/**
 * The faults of the host that a test may ask for.
 *
 * They exist to open the crash windows of the local writes: the host has
 * to survive them without losing a report or sending a message twice.
 */
export interface WorkLoopFaults {
  /** The next write of a report fails; the output stays in the session. */
  failNextReportCommit?: boolean;
}

/**
 * The actions a human may decide in a resume.
 *
 * - "abandon" accepts the unknown effect of a dispatch and keeps its
 *   session bound to the run;
 * - "release" accepts the unknown effect of a dispatch **and** ends the
 *   attempt, so that the session of the role may take the next message of
 *   the run;
 * - "retry" is refused: an unknown dispatch is never sent again with a
 *   new key;
 * - "continue" sends the Orchestrator a controlled request to go on after
 *   a pause.
 */
export const RESUME_ACTIONS = ["abandon", "release", "retry", "continue"] as const;
export type ResumeAction = (typeof RESUME_ACTIONS)[number];

export interface ResumeRequest {
  /** The dispatch the decision is about, when the decision is about one. */
  readonly dispatchId?: string;
  /**
   * What a human decided.
   *
   * "abandon" records that a human accepts an unknown effect; the
   * dispatch stays unknown and its session stays bound to the run.
   * "release" records the same acceptance and ends the attempt: the
   * dispatch is closed without an answer and the session of the role is
   * free again, so that the run may go on with a new message to that
   * role. The old message key is never sent again.
   * "retry" is refused: an unknown dispatch is never sent again with a
   * new key. "continue" sends the Orchestrator a controlled request to
   * go on after a pause.
   */
  readonly action: ResumeAction;
  readonly note?: string;
}

export interface ReconcileResult {
  readonly outcome: "nothing_open" | "converged" | "still_unknown";
  readonly status: RunStatus;
}

/** The options of one advance. */
export interface AdvanceOptions {
  /**
   * The number of steps the advance may take.
   *
   * A step is a step of the run: a wait for a role that is at work is not a
   * step and does not spend this budget. The tests use the budget to stop a
   * run at a known point and to look at the file of the run afterwards.
   */
  readonly maxSteps?: number;
  /**
   * Whether the advance waits for a role that is still working.
   *
   * A native role needs time to answer. A host that does not wait
   * returns as soon as the role is at work; a host that waits reads the
   * session again and again until the role answered, until the run
   * pauses or until the deadline of the run is over.
   */
  readonly waitForRoles?: boolean;
  /** How long the advance waits between two reads of a working role. */
  readonly pollIntervalMs?: number;
  /**
   * An observer of the progress of the run.
   *
   * The observer is **read-only**: it receives the current `RunStatus` of the
   * run and it may look at it, but it may not change anything. It is called
   * after every step of the advance, so that a host may show what the run
   * does while it does it.
   *
   * The observer belongs to the host, not to the run: a callback that throws
   * does not stop the run and does not change what the advance returns. The
   * failure is swallowed here and written into the record of the run, so
   * that it is not lost.
   */
  readonly onProgress?: (status: RunStatus) => void;
}

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9._-]{0,127}$/;
const SESSION_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_STEPS = 512;
/**
 * The number of waits one advance may do.
 *
 * The wait for a role is bounded by the deadline of the run, which every
 * step of the run respects. This cap is the second bound of a host whose
 * clock does not move: it keeps such a host finite.
 */
const MAX_WAITS = 20_000;

/** The digest of a text; one method, one meaning. */
function digestOf(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Whether a path may be carried by the task contract.
 *
 * The schema of the repository names the shape of a path of the contract:
 * a path that is relative, that leaves no directory and that names no
 * drive. A path of another shape is not carried: the scope of the run
 * stays the authority of what a role may write.
 */
function isRelativePath(value: string): boolean {
  if (value.trim() === "") return false;
  if (value.startsWith("/") || value.startsWith("\\")) return false;
  if (value.includes("\\") || value.includes(":")) return false;
  return !value.split("/").includes("..");
}

/** A list of paths without the ones that are written down twice. */
function uniquePaths(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/**
 * A list of argument lists without the ones that are written down twice.
 *
 * The schema of the repository asks for the commands of the contract to be
 * unique, and the parts of one command to be unique as well.
 */
function uniqueArgvs(values: readonly (readonly string[])[]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const value of values) {
    const argv = [...new Set(value)];
    if (argv.length === 0) continue;
    const key = argv.join("\u0000");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(argv);
  }
  return out;
}

/** The texts of a field of a card. */
function textsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/**
 * Cut a text that is too long without losing its end.
 *
 * A note of the host ends with the instruction that the role has to follow:
 * the part that comes first says what was refused, and the part that comes
 * last says how to answer. A cut that keeps only the beginning would throw
 * the instruction away, so the cut keeps the beginning and the end and
 * marks the middle.
 */
function truncateMiddle(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const marker = "\n…（中间省略）…\n";
  const room = limit - marker.length;
  if (room <= 0) return text.slice(0, limit);
  const head = Math.ceil(room * 0.6);
  const tail = room - head;
  return `${text.slice(0, head)}${marker}${text.slice(text.length - tail)}`;
}

/**
 * Cut a text to the room that is left, and say that it was cut.
 *
 * A body of the read channel may be a document that is longer than the
 * message that carries it. The cut keeps the beginning of the document,
 * and it says how long the document is and where the whole of it is, so
 * that a reader does not mistake the part for the whole.
 */
function headOf(text: string, limit: number): string {
  if (limit <= 0) return "";
  if (text.length <= limit) return text;
  const marker = `\n…（此处截断：原文共 ${text.length} 字符，完整原文在上面的路径上。）`;
  const room = Math.max(0, limit - marker.length);
  return `${text.slice(0, room)}${marker}`;
}

/**
 * The line that says that a body is already in the hands of the role.
 *
 * A body that travels once does not travel twice: the second message that
 * would have carried it carries this line instead, and the index of the
 * message still names the body with its size and its digest, so that the
 * reader may check the two against each other. The line says where the
 * body is and in which round it came, so that a role that lost it may say
 * so instead of guessing.
 */
function alreadyDeliveredText(path: string, chars: number, _round: number): string {
  return (
    `（这份正文已经在本轮之前的消息里随件送达过一次（${path}，${chars} 字符）；` +
    `本条不再重复抄送它，大小与指纹见上面的索引。若你手上没有这份正文，` +
    `按索引里的指纹向宿主核对，不要凭记忆往下做。）`
  );
}

/**
 * The bodies of the channel, cut to the room that is left.
 *
 * The room of the message is shared by the bodies: every body of the
 * channel gets the same share of it, and a body that is longer than its
 * share is cut at its head. The labels of the bodies are paid for first:
 * a body without its label says nothing.
 */
function boundChannelBodies(
  bodies: readonly ContractReadBody[],
  budget: number,
): readonly { readonly label: string; readonly content: string }[] {
  if (bodies.length === 0) return [];
  const overhead = bodies.reduce((sum, body) => sum + body.label.length + 8, 0);
  const room = Math.max(0, budget - overhead);
  const share = Math.floor(room / bodies.length);
  return bodies.map((body) => ({
    label: body.label,
    content: headOf(body.delivered, share),
  }));
}

/**
 * The entry of one task inside a document of the project.
 *
 * The ledger of the tasks holds the card of this task among the cards of
 * the project, and the ledger of the rounds holds this round among the
 * rounds of the project. The entry that belongs to this run is the part
 * that the role needs, and it is a part that fits into a message.
 *
 * The function is pure: it reads a text and it writes nothing.
 */
function narrowToEntryOfTask(
  content: string,
  taskRef: string,
): { readonly note: string; readonly json: string } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  const entry = entryWithIdOf(parsed, taskRef);
  if (entry === null) return null;
  const json = JSON.stringify(entry, null, 2);
  return {
    note: `（下面是这份台账里属于本轮（${taskRef}）的那一条；原文共 ${content.length} 字符。）`,
    json,
  };
}

/**
 * The entry of a document whose id is the given one.
 *
 * The walk reads the document as it is: an array of entries is searched
 * first, and the entries of an object are searched after it. The first
 * entry that carries the id is the entry of the run.
 */
function entryWithIdOf(value: unknown, id: string): unknown | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isRecordOf(item) && item["id"] === id) return item;
    }
    for (const item of value) {
      const found = entryWithIdOf(item, id);
      if (found !== null) return found;
    }
    return null;
  }
  if (isRecordOf(value)) {
    for (const nested of Object.values(value)) {
      const found = entryWithIdOf(nested, id);
      if (found !== null) return found;
    }
  }
  return null;
}

/** Whether a value is an object and not an array. */
function isRecordOf(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The listing of a directory, as the host reads it.
 *
 * The workspace of the reviewer is a directory and not a file, and a
 * directory has no text of its own. The host writes the names of the
 * entries of the directory into the message instead, so that the role
 * knows what the workspace holds.
 *
 * The function is pure: it reads the disk and it writes nothing. It is
 * `null` when the path is not a directory at all.
 */
function listingOfDirectory(path: string): string | null {
  let entries: string[];
  try {
    entries = readdirSync(path).sort();
  } catch {
    return null;
  }
  if (entries.length === 0) return "（这个目录是空的。）";
  return `（这是一个目录，下面是它的内容：${entries.join("、")}）`;
}

/**
 * The field of the channel that a reading belongs to.
 *
 * The role writes down where its reading landed. The host reads the
 * destination as it is and finds the field of the channel that it names:
 * the name of the field, or the path of the field.
 */
function fieldOfDestination(
  channel: ContractReadPathMap,
  destination: string,
): ContractReadField | null {
  for (const field of CONTRACT_READ_FIELDS) {
    if (destination.includes(field)) return field;
  }
  for (const field of CONTRACT_READ_FIELDS) {
    const path = channel[field];
    if (path === null) continue;
    if (destination.includes(path)) return field;
  }
  return null;
}

/**
 * The class of a repair.
 *
 * The **shape** of an answer is its form: it is not an object, it does not
 * carry the fields the contract asks for, and it names a field the
 * contract does not have. The **meaning** of an answer is what it asks
 * for: it asks for something outside the scope, it leans on a report that
 * is not the current one, it names a stage that may not come next.
 *
 * The two are counted apart, so that a form that is wrong does not spend
 * the allowance of a request that left the scope. A pure form that is
 * wrong may not push a real violation out of the round.
 *
 * The class is decided **at the place of the refusal**, not by the name of
 * the reason: the same reason (`invalid_intent`) covers a decision that
 * is not an object at all and a decision that carries a field the
 * contract does not have, and those two are not the same thing.
 */
export type RepairClass = "shape" | "meaning";

/**
 * The class of a refusal, by its reason.
 *
 * The reason names the kind of the refusal, and most of the reasons name
 * one class only. The reason `invalid_intent` and `invalid_report` cover
 * both classes, and the call site decides.
 */
export function repairClassOfReason(reason: string): RepairClass {
  return reason === "policy_violation" ||
    reason === "stale_reference" ||
    reason === "stage_violation" ||
    reason === "knowledge_reference_invalid"
    ? "meaning"
    : "shape";
}

/**
 * The class of a refusal, by the event of the ledger.
 *
 * An event of an earlier version of the host carries no class, and its
 * reason decides then.
 */
export function repairClassOfEvent(detail: Readonly<Record<string, unknown>>): RepairClass {
  const declared = detail["repair_kind"];
  if (declared === "shape" || declared === "meaning") return declared;
  return repairClassOfReason(String(detail["reason"] ?? ""));
}

/**
 * The answer that was refused, as the ledger keeps it.
 *
 * The ledger keeps the answer, so that nobody has to dig it out of the
 * instance of a session later: the reading of the round of 2026-12-05 had
 * to do exactly that to find out why two answers were refused.
 *
 * The excerpt is cut in the middle when it is long, and the values that
 * look like a credential are masked: the ledger of a run is read by people
 * and it is copied into reports.
 */
export function redactedExcerpt(body: string, limit = 4000): string {
  const masked = body
    .replace(/\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Za-z0-9_]*)\s*=\s*("[^"]*"|'[^']*'|\S+)/g, "$1=***")
    .replace(/\b(Bearer)\s+\S+/g, "$1 ***");
  return truncateMiddle(masked, limit);
}

/**
 * One extra body that the index of the task input names.
 *
 * The body is a file of the disk: the host writes it before it writes the
 * message, and the index carries its path, its size and its digest.
 */
interface IndexedBody {
  /** The path of the file on the disk. */
  readonly path: string;
  /** The content of the file, as it was written. */
  readonly content: string;
  /** One line that says what the body is. */
  readonly summary: string;
  /** Which part of the body the role has to read. */
  readonly section: string;
}

/**
 * One body of the read channel of the round.
 *
 * The body is a file of the material of the contract of the round: the
 * index of the task input names it with its size and its digest, and the
 * text that travels with the message is the part of it that fits into the
 * room of the message.
 */
/**
 * Whether a field of the channel is a ledger of the project.
 *
 * A ledger holds the cards and the rounds of **many** rounds, and it is
 * large. The host hands over the entry of this round and nothing else.
 */
function isLedgerOfTheRound(field: ContractReadField): boolean {
  return field === "task_card" || field === "round_registry";
}

interface ContractReadBody {
  /** The field of the channel that this body is. */
  readonly field: ContractReadField;
  /** The path of the file on the disk. */
  readonly path: string;
  /** The path as the channel names it. */
  readonly displayPath: string;
  /** The whole file, as the host read it. */
  readonly content: string;
  /** The text that travels with the message. */
  readonly delivered: string;
  /**
   * Whether the index of the task input names this body.
   *
   * The register of the readings is not named by the index: the ledger of
   * the machine is not handed out, and an entry of the index names a file
   * with its size and its digest.
   */
  readonly indexed: boolean;
  /** One line that says what the body is. */
  readonly summary: string;
  /** Which part of the body the role has to read. */
  readonly section: string;
  /** The label of the body in the message, and why it is there. */
  readonly label: string;
}

/**
 * The label of every field of the channel.
 *
 * The label says why the material travels with the message: the path of
 * the material is outside the read face of the role, and the read face
 * only knows the relative paths inside the project.
 */
const CONTRACT_READ_LABELS: Readonly<Record<ContractReadField, string>> = {
  reviewer_workspace:
    "复核者工作区（reviewer_workspace；随件送达，因为它的路径在你的读面之外，读面只认项目内的相对路径）",
  acceptance_checklist:
    "要验清单（acceptance_checklist；随件送达，因为它的路径在你的读面之外，读面只认项目内的相对路径）",
  task_card:
    "任务卡所在的任务台账（task_card；随件送达，因为它的路径在你的读面之外，读面只认项目内的相对路径）",
  round_registry:
    "轮次台账（round_registry；随件送达，因为它的路径在你的读面之外，读面只认项目内的相对路径）",
  reading_register:
    "读面落地登记册（reading_register；随件送达，因为它的路径在你的读面之外，读面只认项目内的相对路径）",
};

/** The one line of the index that says what every field of the channel is. */
const CONTRACT_READ_SUMMARIES: Readonly<Record<ContractReadField, string>> = {
  reviewer_workspace: "本轮的复核者工作区：随件送达，因为读面之外",
  acceptance_checklist: "本轮的要验清单：随件送达，因为读面之外",
  task_card: "本轮任务卡所在的任务台账：随件送达，因为读面之外",
  round_registry: "本轮的轮次台账：随件送达，因为读面之外",
  reading_register: "读面落地登记册：宿主自己的账本，角色不可写",
};

/**
 * One extra index body that a human named for the run.
 *
 * The body is named by a path relative to the project directory. The host
 * reads it, writes it into the run directory and puts a row for it into
 * the index of the task input of every message of the run.
 */
interface ExtraIndexBody {
  /** The path of the source, relative to the project directory. */
  readonly source: string;
  /** The content of the source, as the host read it. */
  readonly content: string;
  /** One line that says what the body is. */
  readonly summary: string;
  /** Which part of the body the role has to read. */
  readonly section: string;
}

/**
 * One row of the manifest of the extra index bodies of a run.
 *
 * The manifest is written on the disk next to the bodies: a host that
 * restarts finds the same bodies and the same rows, and the index of the
 * task input of the next message is the same index.
 */
interface ExtraIndexBodyRow {
  /** The path of the source, relative to the project directory. */
  readonly source: string;
  /** The name of the file of the body inside the directory of the run. */
  readonly file: string;
  /** One line that says what the body is. */
  readonly summary: string;
  /** Which part of the body the role has to read. */
  readonly section: string;
}

/**
 * One line that says what a body is.
 *
 * The line is the first line of the body that carries something, cut at
 * the end of a sentence: the summary is a hint for the reader and not a
 * digest of the body.
 */
function summaryOfBody(content: string): string {
  const line = content
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry !== "");
  if (line === undefined) return "额外索引正文";
  const trimmed = line.replace(/^#+\s*/, "").trim();
  return trimmed.length > 100 ? `${trimmed.slice(0, 100)}…` : trimmed;
}

/**
 * The ids of the reports that one message of the host carried.
 *
 * The message is the one of the control or the one of the assignment: the
 * two carry the reports that came back, and the increment of a round
 * compares them with the ones of the round before it.
 */
function reportIdsOf(envelope: HostEnvelope | null): readonly string[] {
  if (envelope === null) return [];
  if (envelope.kind !== "control" && envelope.kind !== "assignment") return [];
  return envelope.reports.map((report) => report.report_id);
}

export class WorkLoopService {
  private readonly lock: CoreInstanceLock;
  private readonly store: WorkLoopStore;
  private readonly registry: SchemaRegistry;
  private readonly port: WorkLoopPort;
  private readonly baseline: CodingTeamBaseline;
  private readonly clock: () => number;
  private readonly faults: WorkLoopFaults;
  /**
   * The directory of the run.
   *
   * The host writes the bodies of the index of the task input here: the
   * task book and the contract of every assignment are real files, and
   * the index of the task input names them.
   */
  private readonly runDir: string;
  /** The largest message of the host, in characters. */
  private readonly maxEnvelopeLength: number;
  /** The largest total of the messages of one run, in characters. */
  private readonly maxRunEnvelopeLength: number;
  private readonly locks = new Map<string, Promise<unknown>>();
  /**
   * The material of the project rules, as this host read it.
   *
   * The host reads the material of the project rules once per run and
   * keeps it for the life of the process: the rules that a role
   * receives are the rules that the run was started with. A change of
   * the file on disk is noticed when a host reads it again after a
   * restart, not in the middle of a run: the host does not watch files.
   */
  private readonly ruleViews = new Map<string, readonly ProjectRuleView[]>();
  /**
   * The list of the decisions the owner lets the machine take.
   *
   * The list is read once, when the service is opened, and it is read from
   * the file of the owner. A list that is not there, that cannot be read,
   * or that the owner has not confirmed is `null`: the runtime then keeps
   * the behaviour it had before the wiring.
   */
  private readonly selfDecisionList: SelfDecisionList | null;
  /**
   * The verdict of the last consultation of the list.
   *
   * The pause that follows a refusal carries it, so that a reader of the
   * round sees **why** the run stopped: the list of the owner refused, or
   * the list of the owner does not name this situation.
   */
  private lastSelfDecision: SelfDecisionVerdict | null = null;

  private constructor(
    lock: CoreInstanceLock,
    store: WorkLoopStore,
    registry: SchemaRegistry,
    port: WorkLoopPort,
    baseline: CodingTeamBaseline,
    clock: () => number,
    faults: WorkLoopFaults,
    runDir: string,
    maxEnvelopeLength: number,
    maxRunEnvelopeLength: number,
    selfDecisionList: SelfDecisionList | null,
  ) {
    this.lock = lock;
    this.store = store;
    this.registry = registry;
    this.port = port;
    this.baseline = baseline;
    this.clock = clock;
    this.faults = faults;
    this.runDir = runDir;
    this.maxEnvelopeLength = maxEnvelopeLength;
    this.maxRunEnvelopeLength = maxRunEnvelopeLength;
    this.selfDecisionList = selfDecisionList;
  }

  /**
   * Take the ownership of the work-loop file and open it.
   *
   * The lifecycle lock of the Core is reused: the OS releases it when the
   * process dies, a live lock is never removed, and a dead process id is
   * never an identity.
   */
  static open(options: WorkLoopServiceOptions): WorkLoopService {
    const lock = CoreInstanceLock.tryAcquire(join(options.runDir, "work-loop.lock"));
    if (!lock) {
      throw new WorkLoopError(
        "OWNER_EXISTS",
        "another owner holds the work-loop file of this directory",
        { runDir: options.runDir },
      );
    }
    try {
      const store = new WorkLoopStore(join(options.runDir, "work-loop.db"), options.epoch);
      store.claim(options.ownerId);
      const registry = new SchemaRegistry(resolveSchemaDir(options.schemaDir));
      // The asset is read once, before the run exists. A run is never
      // given the rules of two different versions.
      const baseline =
        options.baseline ??
        loadCodingTeamBaseline({
          ...(options.policyDir ? { policyDir: options.policyDir } : {}),
          ...(options.schemaDir ? { schemaDir: options.schemaDir } : {}),
        });
      const clock = options.clock ?? (() => Date.now());
      const faults = options.faults ?? {};
      // The caps of the size of the messages are the constants of the
      // protocol. A host may lower them and may never raise them.
      const maxEnvelopeLength = Math.min(
        options.maxEnvelopeLength ?? MAX_ENVELOPE_LENGTH,
        MAX_ENVELOPE_LENGTH,
      );
      const maxRunEnvelopeLength = Math.min(
        options.maxRunEnvelopeLength ?? MAX_RUN_ENVELOPE_LENGTH,
        MAX_RUN_ENVELOPE_LENGTH,
      );
      // The list of the decisions the owner lets the machine take is read
      // once, here. The path is the one of the owner; the environment
      // variable is the way for a host that keeps the list outside of its
      // configuration. A list that is not there, or that is not confirmed,
      // grants nothing and the runtime keeps the behaviour it had.
      const selfDecisionListPath =
        options.selfDecisionListPath ??
        (typeof process === "undefined" ? undefined : process.env["MAEF_SELF_DECISION_LIST"]);
      const selfDecisionList = loadSelfDecisionList(selfDecisionListPath ?? "");
      return new WorkLoopService(
        lock,
        store,
        registry,
        options.port,
        baseline,
        clock,
        faults,
        options.runDir,
        maxEnvelopeLength,
        maxRunEnvelopeLength,
        selfDecisionList,
      );
    } catch (error) {
      lock.dispose();
      throw error;
    }
  }

  close(): void {
    this.store.close();
    this.lock.dispose();
  }

  /** The store, for a host that wants to read the file itself. */
  get database(): WorkLoopStore {
    return this.store;
  }

  /** Start one run of one task. */
  start(input: WorkLoopStartInput): RunStatus {
    this.validateStartInput(input);
    const existing = this.store.getActiveRunByProject(input.projectRef);
    if (existing) {
      throw new WorkLoopError(
        "RUN_CONFLICT",
        `the project ${input.projectRef} already has the active run ${existing.runId}`,
        { projectRef: input.projectRef, runId: existing.runId },
      );
    }
    // The material of the project rules is read before the run exists:
    // a run whose roles would receive half of the rules of the project
    // may not be started at all. Nothing is written and nothing is sent
    // before this read succeeds.
    const ruleViews = this.readRuleViews(input.projectDir, input.taskRef);
    // The extra bodies of the index are checked before the run exists as
    // well: a body that is outside the read surface of the roles of the
    // run is refused, and nothing of the run is written when it is.
    const extraBodies = this.checkExtraIndexBodies(input);
    // The facts of the project are read and checked before the run exists
    // as well: a manifest that is missing or that breaks one of the rules
    // of the facts is a refusal, and the run may not be started on it.
    const facts = readFactViews(input.projectDir);
    const runId = newId("run");
    const startedAtMs = this.clock();
    const startedAt = new Date(startedAtMs).toISOString();
    const deadlineAt = new Date(startedAtMs + input.policy.wallClockMs).toISOString();
    const binding = baselineBinding(this.baseline);
    const run: RunRecord = {
      runId,
      baselineId: binding.baselineId,
      baselineVersion: binding.baselineVersion,
      baselineSha256: binding.baselineSha256,
      taskRef: input.taskRef,
      taskInput: input.taskInput,
      projectRef: input.projectRef,
      projectDir: input.projectDir,
      // The state of the runtime lives in the project directory unless a
      // host names another directory for it.
      stateDir: input.stateDir ?? input.projectDir,
      coreStoreId: input.coreStoreId,
      coreEpoch: input.coreEpoch,
      policy: input.policy,
      // The paths of the contract material of the round: the channel of the
      // run is written from them, and a host that restarts finds them
      // again in the row of the run.
      contractReadPaths: input.contractReadPaths ?? {},
      state: "active",
      budgetTotal: input.policy.budget,
      budgetReserved: 0,
      budgetConsumed: 0,
      startedAt,
      deadlineAt,
      createdAt: startedAt,
      updatedAt: startedAt,
    };
    this.ruleViews.set(runId, ruleViews);
    // The extra bodies are written into the run directory before the first
    // message is written: the index of the task input names real files,
    // and a restart finds the same files on the disk.
    this.writeExtraIndexBodies(run, extraBodies);
    const orchestrator = input.roles.find((binding) => binding.role === "orchestrator");
    if (!orchestrator) {
      throw new WorkLoopError("INVALID_INPUT", "the run has no Orchestrator");
    }
    const body = this.envelopeBody(
      {
        schema_version: ENVELOPE_SCHEMA_VERSION,
        kind: "contract",
        run_id: runId,
        task_ref: input.taskRef,
        task_input: this.contractTaskInput(run),
        // The first message of the run carries the stage rule of the
        // framework, the ids that a decision may name and the shape of the
        // answer: the Orchestrator does not know the rule, does not have to
        // guess the ids and does not have to guess the shape of its answer.
        // The note of the contract carries the shape of the answer at its
        // head and at its tail: the note is cut in the middle when it does
        // not fit, and the sentence that says the shape has to survive the
        // cut.
        note: this.composeNote([
          `【回答形状】${ANSWER_SHAPE_REQUIREMENT}`,
          this.stageNoteOf(run),
          this.shapeNoteOf(run, "orchestrator"),
        ]),
        role_profile: this.profileFor(
          run,
          "orchestrator",
          this.roleProfile("orchestrator", ruleViews, [...facts.current, facts.catalogue]),
        ),
      },
      run,
    );
    // The run, the team, the first dispatch and the budget of the run are
    // written together: a conflict may not leave a run that nobody owns.
    // The store refuses a budget that does not pay for the first dispatch
    // in the same transaction: nothing of the run exists then.
    this.store.startRun({
      run,
      roles: input.roles.map((binding) => ({ sessionId: binding.sessionId, role: binding.role })),
      // The content identity of the contract and of the view of every
      // role: the run is bound to them, so that a host that finds
      // another content after a restart blocks the run instead of
      // sending another format under the same binding.
      roleViews: this.roleViewRecords(ruleViews, [...facts.current, facts.catalogue]),
      // The binding of the run to the facts that its roles were given:
      // the digest of the manifest that was checked and the digest of the
      // views that were delivered.
      factViews: this.factViewRecords(facts),
      initialDispatch: {
        dispatchId: newId("dsp"),
        source: "contract",
        targetRole: "orchestrator",
        targetSessionId: orchestrator.sessionId,
        messageKey: newId("msg"),
        body,
        budgetCost: 1,
      },
    });
    // The host asks the rule of the stage itself, at the start of the
    // run, and writes the verdict into the ledger of the run. The lesson
    // of the real round `meetus-004-r8` is that a refusal that only
    // happens when the Orchestrator happens to pick an illegal order is
    // a refusal that may never happen: the host triggers it, and the
    // round says in its ledger that it did.
    this.probeStageRefusal(run);
    // The goal of the round is the goal the owner wrote down. The machine
    // binds it and never changes it: a change of the business goal is a
    // decision of the owner, and the list of the owner says that the
    // machine never takes it.
    this.consultSelfDecision(run, {
      kind: "business_goal_change",
      conditionsHold: false,
      action: `the machine binds the goal of the round ${input.taskRef} and does not change it`,
      stoppedAt: `the run ${runId} starts with the goal of the owner`,
      question: "the goal of the round changed: the owner has to say so.",
    });
    return this.status(runId);
  }

  /** Drive the run until it waits, pauses or ends. */
  async advance(runId: string, options?: AdvanceOptions): Promise<RunStatus> {
    const limit = Math.max(1, Math.min(options?.maxSteps ?? MAX_STEPS, MAX_STEPS));
    const pollIntervalMs = Math.max(1, Math.min(options?.pollIntervalMs ?? 500, 10_000));
    return this.withRunLock(runId, async () => {
      // The budget of the host counts the steps of the run and not the reads
      // of a role that is at work: a role that needs time must not spend the
      // patience of the host. The wait is bounded by the deadline of the
      // run, which the step itself enforces, and by the cap of the waits.
      let steps = 0;
      let waits = 0;
      for (;;) {
        const outcome = await this.step(runId);
        // The observer sees the state of the run after every step. It only
        // looks at it: a callback that throws never stops the run.
        this.notifyProgress(runId, options?.onProgress);
        if (outcome === "progress") {
          steps += 1;
          if (steps >= limit) break;
          continue;
        }
        if (outcome === "waiting" && options?.waitForRoles === true) {
          waits += 1;
          if (waits >= MAX_WAITS) break;
          // The role is at work. The host waits and looks again; the
          // deadline of the run is the bound of the wait, and the step
          // that follows pauses the run when the deadline is over.
          await delay(pollIntervalMs);
          continue;
        }
        break;
      }
      const status = this.status(runId);
      if (
        status.run.state === "active" &&
        status.outstanding.length === 0 &&
        status.blockedReason === null
      ) {
        // The run cannot go on and nobody knows why. A run that waits
        // without a reason is a run that nobody may act on.
        this.pause(
          status.run,
          null,
          "no_progress",
          `the run ${runId} has no open dispatch and no reason to wait`,
          [],
        );
        return this.status(runId);
      }
      return status;
    });
  }

  /**
   * Tell the observer of the host what the run looks like now.
   *
   * The observer is read-only and it is not part of the run: a callback that
   * throws is swallowed here and the failure is written into the record of
   * the run, so that the host knows that its own observer did not work. The
   * run itself is not changed by it and the advance returns what it would
   * have returned without an observer.
   */
  private notifyProgress(runId: string, observer: ((status: RunStatus) => void) | undefined): void {
    if (!observer) return;
    let status: RunStatus;
    try {
      status = this.status(runId);
    } catch {
      // The run may not be readable any more; the advance keeps its own
      // verdict and the observer simply sees nothing.
      return;
    }
    try {
      observer(status);
    } catch (error) {
      const detail = String((error as Error | undefined)?.message ?? error);
      try {
        this.store.appendEvent(runId, "progress.observer_failed", {
          reason: "the observer of the progress of the host failed",
          detail,
        });
      } catch {
        // The record of the failure may not be writable; the failure is
        // swallowed here as well, and the run keeps going.
      }
    }
  }

  /** The state of one run. */
  status(runId: string): RunStatus {
    const run = this.store.getRun(runId);
    if (!run) {
      throw new WorkLoopError("NOT_FOUND", `the run ${runId} does not exist`, { runId });
    }
    const dispatches = this.store.listDispatches(runId);
    const outstanding = this.store.listOpenDispatches(runId);
    const pauses = this.store.listPauses(runId);
    let blockedReason: string | null = null;
    const lastPause = pauses.length > 0 ? pauses[pauses.length - 1]! : null;
    if (run.state === "paused" && lastPause?.reason === "baseline_version_mismatch") {
      // The run is waiting because its binding does not hold. That is the
      // reason that matters, even when a dispatch of the run is still
      // unknown: the run may not go on under rules it never received.
      blockedReason = "baseline_version_mismatch";
    } else if (outstanding.some((dispatch) => dispatch.status === "unknown")) {
      blockedReason = "unknown_outcome";
    } else if (pauses.length > 0 && run.state === "paused") {
      blockedReason = lastPause!.reason;
    } else if (
      run.budgetReserved + run.budgetConsumed >= run.budgetTotal &&
      run.state === "active"
    ) {
      blockedReason = "budget_exhausted";
    } else if (this.wallClockSpent(run) && run.state === "active") {
      blockedReason = "wall_clock_exhausted";
    }
    return {
      run,
      dispatches,
      reports: this.store.listReports(runId),
      pauses,
      events: this.store.listEvents(runId),
      outstanding,
      blockedReason,
    };
  }

  /**
   * Compare the state of the file with the state of the sessions.
   *
   * The reconciliation only reads. It never sends and it never writes a new
   * message key: an unknown dispatch either converges, when its output can
   * be tied to it, or it stays unknown and waits for an explicit resume.
   *
   * The reconciliation uses the same gates as the advance: a run that ran
   * out of its wall clock is not applied either. And it uses the same
   * binding guard: an answer may not be settled, a report may not be
   * accepted and a next dispatch may not be prepared under rules that the
   * run never received.
   */
  async reconcile(runId: string): Promise<ReconcileResult> {
    return this.withRunLock(runId, async () => {
      const run = this.store.getRun(runId);
      if (!run) {
        throw new WorkLoopError("NOT_FOUND", `the run ${runId} does not exist`, { runId });
      }
      const open = this.store.listOpenDispatches(runId);
      if (open.length === 0) return { outcome: "nothing_open", status: this.status(runId) };
      if (this.wallClockSpent(run)) {
        this.pause(
          run,
          null,
          "wall_clock_exhausted",
          `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
          ["the reconciliation reads; it does not apply a result after the deadline"],
        );
        return { outcome: "still_unknown", status: this.status(runId) };
      }
      // The guard of the binding of the run, the one of every other entry:
      // the asset, the contract of every role and the view of every role.
      // The reconciliation may not settle an answer under rules that the
      // run never received, so the guard comes before the attribution and
      // not after the write.
      const mismatch = this.baselineMismatch(run);
      if (mismatch !== null) {
        if (run.state !== "completed" && run.state !== "failed") {
          // The state of the run is written once: the run waits for a
          // human. Nothing of the dispatch is settled, no report is
          // accepted and no next dispatch is prepared.
          this.store.appendEvent(run.runId, "run.binding_mismatch", {
            reason: "baseline_version_mismatch",
            detail: mismatch,
            dispatches: open.map((dispatch) => ({
              dispatch_id: dispatch.dispatchId,
              target_role: dispatch.targetRole,
              status: dispatch.status,
            })),
          });
          this.pause(run, null, "baseline_version_mismatch", mismatch, [
            "the answer of a role is not settled under rules that the run never received",
            "the run keeps the version of the asset that it was bound to; a new asset, another contract or another project material needs a decision of a human and a new run",
          ]);
        }
        return { outcome: "still_unknown", status: this.status(runId) };
      }

      let converged = false;
      for (const dispatch of open) {
        // A dispatch of an older owner that was never sent may still have
        // been sent: it becomes unknown, never a second send.
        if (dispatch.status === "prepared" && dispatch.ownerEpoch !== this.store.epoch) {
          this.markUnknown(run, dispatch, "owner_changed_before_send");
          continue;
        }
        if (dispatch.status === "claimed") {
          this.markUnknown(run, dispatch, "claim_not_finished");
          continue;
        }
        if (dispatch.status !== "unknown" && dispatch.status !== "sent") continue;
        const attribution = await this.attribute(run, dispatch);
        // A fault of the world outside the round is not a terminal
        // failure: the round may go on where it stopped. The dispatch is
        // still closed — the host saw the whole answer of the role — and
        // the run is still paused, so that the next round continues THIS
        // round instead of opening a new one.
        if (
          attribution.kind === "blocked" &&
          (attribution.terminalFailure === true || attribution.resumable === true)
        ) {
          this.store.commitPause(this.pauseRecord(run, dispatch, attribution.reason, attribution.detail, attribution.evidence), this.guard(run), dispatch.dispatchId);
          converged = true;
          continue;
        }
        if (attribution.kind !== "completed") {
          if (attribution.reason === "deadline_exceeded") {
            // A late result is an observation, not an answer.
            this.store.appendEvent(run.runId, "dispatch.late_observation", {
              dispatch_id: dispatch.dispatchId,
              reason: attribution.reason,
              detail: attribution.detail,
            });
            continue;
          }
          if (dispatch.status !== "unknown") {
            this.markUnknown(run, dispatch, attribution.reason, attribution.detail);
          }
          if (attribution.kind === "unknown") {
            this.pauseOnReadFailure(run, dispatch, attribution);
          }
          continue;
        }
        if (this.wallClockSpent(run)) {
          this.store.appendEvent(run.runId, "dispatch.late_observation", {
            dispatch_id: dispatch.dispatchId,
            message_id: attribution.message.id,
            reason: "deadline_exceeded",
          });
          continue;
        }
        // The progress notifications of the dispatch are written down here
        // as well: the reconciliation may read the output of a dispatch
        // that the advance did not settle, and the notification is a fact
        // of what the role said. It costs no dispatch and no budget.
        this.recordProgressNotifications(run, dispatch, attribution);
        const outcome =
          dispatch.targetRole === "orchestrator"
            ? this.handleIntent(run, dispatch, attribution.message.text)
            : this.handleReport(run, dispatch, attribution.message.text);
        converged = converged || outcome === "progress";
      }
      const status = this.status(runId);
      if (status.outstanding.length === 0) return { outcome: "converged", status };
      return { outcome: converged ? "converged" : "still_unknown", status };
    });
  }

  /**
   * Continue a run after a human looked at it.
   *
   * The request is checked before anything happens: an action that is not
   * one of the three of the contract is refused without touching the run,
   * the budget or the record of the human.
   *
   * The resume never reuses a message key and never sends the body of an
   * unknown dispatch again. "retry" is refused. "abandon" records that a
   * human accepts an unknown effect and keeps the session of the dispatch
   * bound to the run. "continue" gives the Orchestrator a controlled
   * request to go on after a pause.
   */
  resume(runId: string, request: ResumeRequest): RunStatus {
    const validated = parseResumeRequest(request);
    return this.withRunLockSync(runId, () => this.resumeLocked(runId, validated));
  }

  grantBudget(runId: string, grant: unknown): { reused: boolean } {
    return this.withRunLockSync(runId, () => this.store.grantBudget(runId, grant, this.clock()));
  }

  /** The export of one run, checked against the contract in `schemas/`. */
  exportRun(runId: string): Record<string, unknown> {
    const status = this.status(runId);
    const run = status.run;
    const document = {
      schema_version: "0.1.0",
      run_id: run.runId,
      baseline: {
        id: run.baselineId,
        version: run.baselineVersion,
        sha256: run.baselineSha256,
      },
      task_ref: run.taskRef,
      project_ref: run.projectRef,
      core_store_id: run.coreStoreId,
      core_epoch: run.coreEpoch,
      state: run.state,
      policy: {
        files: [...run.policy.files],
        commands: [...run.policy.commands],
        network: [...run.policy.network],
        wall_clock_ms: run.policy.wallClockMs,
        request_timeout_ms: run.policy.requestTimeoutMs,
      },
      budget: {
        total: run.budgetTotal,
        reserved: run.budgetReserved,
        consumed: run.budgetConsumed,
      },
      started_at: run.startedAt,
      deadline_at: run.deadlineAt,
      dispatches: status.dispatches.map((dispatch) => ({
        dispatch_id: dispatch.dispatchId,
        run_id: dispatch.runId,
        seq: dispatch.seq,
        source: dispatch.source,
        target_role: dispatch.targetRole,
        target_session_id: dispatch.targetSessionId,
        message_key: dispatch.messageKey,
        status: dispatch.status,
        intent_ref: dispatch.intentRef,
        report_ref: dispatch.reportRef,
        budget_cost: dispatch.budgetCost,
        created_at: dispatch.createdAt,
        updated_at: dispatch.updatedAt,
      })),
      intents: this.store.listIntents(runId).map((intent) => intent.body),
      reports: status.reports.map((report) => report.body),
      pauses: status.pauses.map((pause) => ({
        pause_id: pause.pauseId,
        run_id: pause.runId,
        dispatch_id: pause.dispatchId,
        reason: pause.reason,
        known_state: pause.knownState,
        unknown_effects: [...pause.unknownEffects],
        next_steps: [...pause.nextSteps],
        evidence: [...pause.evidence],
        input_refs: pause.inputRefs.map((reference) => ({
          kind: reference.kind,
          ref: reference.ref,
          version: reference.version,
        })),
        created_at: pause.createdAt,
      })),
      events: status.events.map((event) => ({
        seq: event.seq,
        kind: event.kind,
        detail: event.detail,
        created_at: event.createdAt,
      })),
      created_at: run.createdAt,
      updated_at: run.updatedAt,
    };
    const schema = this.registry.load("work-loop-run");
    const violations = validateAgainstSchema(document, schema, { registry: this.registry, root: schema });
    if (violations.length > 0) {
      throw new WorkLoopError("SCHEMA_ERROR", "the run document does not satisfy its contract", {
        violations,
      });
    }
    return document;
  }

  private resumeLocked(runId: string, request: ResumeRequest): RunStatus {
    const run = this.store.getRun(runId);
    if (!run) {
      throw new WorkLoopError("NOT_FOUND", `the run ${runId} does not exist`, { runId });
    }
    // A run that is over is over. The state of a finished run is final:
    // the check of the asset and the check of the views may not turn it
    // back into a paused or an active run, and no row is written for a
    // request about a run that ended.
    if (run.state === "completed" || run.state === "failed") {
      throw new WorkLoopError(
        "INVALID_INPUT",
        `the run ${runId} is ${run.state} and may not be continued`,
        { runId, state: run.state },
      );
    }
    const mismatch = this.baselineMismatch(run);
    if (mismatch !== null) {
      // The run may not be continued with rules that it never received.
      this.pause(run, null, "baseline_version_mismatch", mismatch, [
        "the run keeps the version of the asset that it was bound to; a new version needs a decision of a human and a new run",
      ]);
      return this.status(runId);
    }
    if (request.action === "retry") {
      // The retry of an unknown dispatch is refused: a new key with the
      // same body does not prove that the first attempt did nothing.
      this.store.appendEvent(runId, "dispatch.retry_refused", {
        dispatch_id: request.dispatchId ?? null,
        note: request.note ?? "",
        reason: "an unknown dispatch is never sent again with a new key",
      });
      throw new WorkLoopError(
        "RESUME_REFUSED",
        "an unknown dispatch is never sent again with a new key; reconcile it or let a human decide",
        { runId, dispatchId: request.dispatchId ?? null },
      );
    }
    if (request.action === "abandon") {
      if (!request.dispatchId) {
        throw new WorkLoopError("INVALID_INPUT", "the decision names no dispatch", { runId });
      }
      const dispatch = this.store.getDispatch(request.dispatchId);
      if (!dispatch || dispatch.runId !== runId) {
        throw new WorkLoopError("NOT_FOUND", `the dispatch ${request.dispatchId} does not exist`, {
          dispatchId: request.dispatchId,
        });
      }
      if (dispatch.status !== "unknown") {
        throw new WorkLoopError(
          "INVALID_INPUT",
          `the dispatch ${dispatch.dispatchId} is ${dispatch.status} and does not need a resume`,
          { dispatchId: dispatch.dispatchId, status: dispatch.status },
        );
      }
      // The dispatch stays unknown: the effect may still happen, so the
      // session of the dispatch stays bound to the run and the run keeps
      // the unknown effect in its record.
      this.pause(
        run,
        dispatch,
        "unknown_effect_accepted",
        `a human accepted the unknown effect of the dispatch ${dispatch.dispatchId}: ${request.note ?? ""}`,
        [],
      );
      this.store.appendEvent(runId, "dispatch.abandoned", {
        dispatch_id: dispatch.dispatchId,
        note: request.note ?? "",
        effect: "the dispatch stays unknown and its session stays bound to the run",
      });
      return this.status(runId);
    }
    if (request.action === "release") {
      // The release is the decision of a human about a dispatch whose
      // outcome the host does not know. It is the only way the session of
      // that dispatch becomes free again: the host may not decide it on
      // its own, and the message key of the dispatch is never sent again.
      if (!request.dispatchId) {
        throw new WorkLoopError("INVALID_INPUT", "the decision names no dispatch", { runId });
      }
      const dispatch = this.store.getDispatch(request.dispatchId);
      if (!dispatch || dispatch.runId !== runId) {
        throw new WorkLoopError("NOT_FOUND", `the dispatch ${request.dispatchId} does not exist`, {
          dispatchId: request.dispatchId,
        });
      }
      // A decision of a human is consumed once. The ledger holds the proof
      // of the consumption, and the second submission of the same decision
      // is refused there and then -- with the refusal written into the
      // ledger, so that a reader of the run sees that the decision was
      // already spent.
      const consumed = this.store.consumedDecisionOf(dispatch.dispatchId);
      if (consumed !== null) {
        this.store.appendEvent(runId, "dispatch.release_repeated", {
          dispatch_id: dispatch.dispatchId,
          consumed_at: consumed.createdAt,
          note: request.note ?? "",
          effect:
            "a decision of a human is consumed once; the second submission of the same decision is refused and nothing of the run changes",
        });
        throw new WorkLoopError(
          "RESUME_REFUSED",
          `the decision about the dispatch ${dispatch.dispatchId} was already consumed at ${consumed.createdAt}; a decision of a human is consumed once`,
          { runId, dispatchId: dispatch.dispatchId, consumed_at: consumed.createdAt },
        );
      }
      if (dispatch.status !== "unknown") {
        throw new WorkLoopError(
          "INVALID_INPUT",
          `the dispatch ${dispatch.dispatchId} is ${dispatch.status} and does not need a release`,
          { dispatchId: dispatch.dispatchId, status: dispatch.status },
        );
      }
      const note = (request.note ?? "").trim();
      if (note === "") {
        throw new WorkLoopError(
          "INVALID_INPUT",
          "a release needs the note of the human that decided it",
          { runId, dispatchId: dispatch.dispatchId },
        );
      }
      // The attempt is over and the session is free: the run waits for the
      // next decision of the human, which is the "continue" that follows.
      this.store.commitRelease({
        runId,
        dispatchId: dispatch.dispatchId,
        note,
        pause: this.pauseRecord(
          run,
          dispatch,
          "unknown_effect_released",
          `a human released the session of the dispatch ${dispatch.dispatchId} and accepted its unknown effect: ${note}`,
          [],
        ),
        guard: this.guard(run),
      });
      return this.status(runId);
    }
    // "continue": the run has to be paused and a human has to say what
    // the Orchestrator may do next.
    if (run.state !== "paused") {
      throw new WorkLoopError(
        "INVALID_INPUT",
        `the run ${runId} is ${run.state} and does not wait for a human`,
        { runId, state: run.state },
      );
    }
    const note = (request.note ?? "").trim();
    if (note === "") {
      throw new WorkLoopError(
        "INVALID_INPUT",
        "a continue needs the note of the human that decided it",
        { runId },
      );
    }
    if (this.wallClockSpent(run)) {
      throw new WorkLoopError(
        "DEADLINE_EXCEEDED",
        `the run ${runId} ran out of its wall clock at ${run.deadlineAt}`,
        { runId, deadlineAt: run.deadlineAt },
      );
    }
    if (!this.budgetAllows(run, 1)) {
      throw new WorkLoopError(
        "BUDGET_EXCEEDED",
        `the run ${runId} spent ${run.budgetConsumed + run.budgetReserved} of its ${run.budgetTotal} dispatches`,
        { runId },
      );
    }
    const orchestrator = this.sessionOfRole(runId, "orchestrator");
    if (!orchestrator) {
      throw new WorkLoopError("INVALID_INPUT", `the run ${runId} has no Orchestrator`, { runId });
    }
    const lastPause = this.store.listPauses(runId).at(-1);
    const scopeCorrection = lastPause?.reason === "policy_violation";
    const correctionContext = scopeCorrection
      ? `【宿主：继续原运行，只修正未执行的派工申请；不扩大权限，不重复已有成果。无法在原授权内完成则 decision=pause。】\nnetwork只接受原授权主机名，不是URL。\n拒绝原因：${lastPause.evidence.join("; ")}`
      : "";
    // Preserve the owner's words; only the generated diagnostic suffix is
    // bounded. Full rejection evidence remains in the original ledger.
    //
    // The note of a control message is the words of the owner and of the
    // host, and nothing else: the shape of the answer is written into the
    // contract message and into the first message of every dispatch, and
    // the words of the owner are never rewritten.
    const room = MAX_NOTE_LENGTH;
    const resumeNote = scopeCorrection && note.length < room
      ? `${note}\n${correctionContext.slice(0, room - note.length)}` : note;
    const body = this.envelopeBody(
      {
        schema_version: ENVELOPE_SCHEMA_VERSION,
        kind: "control",
        run_id: runId,
        task_ref: run.taskRef,
        task_input: this.taskInputFor(
          run,
          "orchestrator",
          "",
          this.reportContents(run),
          [],
          this.stageNoteOf(run),
        ),
        prior_reports: this.reportHistory(run),
        required_reports: this.requiredReports(run),
        reports: this.reportContents(run),
        note: resumeNote,
        // The correction of a scope travels with the scope: a message
        // that asks the Orchestrator to correct a dispatch has to tell it
        // what the scope of the run is.
        ...(scopeCorrection
          ? {
              dispatch_scope: dispatchScopeOf(
                run.policy,
                Number(
                  (this.registry.load("work-loop-intent").properties as Record<
                    string,
                    { maxLength?: number }
                  >)["instruction"]?.maxLength,
                ),
              ),
            }
          : {}),
        role_profile: this.profileFor(
          run,
          "orchestrator",
          this.roleProfile("orchestrator", this.ruleViewsOf(run)),
        ),
      },
      run,
    );
    // The new message and the state of the run are one transaction: a run
    // that is active always has the message that may be sent.
    this.store.commitResume({
      runId,
      dispatch: {
        runId,
        source: "orchestrator",
        targetRole: "orchestrator",
        targetSessionId: orchestrator,
        messageKey: newId("msg"),
        body,
        budgetCost: 1,
      },
      detail: { note, required_reports: this.requiredReports(run) },
      guard: this.guard(run),
    });
    return this.status(runId);
  }

  private validateStartInput(input: WorkLoopStartInput): void {
    const problems: string[] = [...checkStartFacts(input)];

    const seen = new Map<WorkLoopRole, RoleBinding>();
    const sessions = new Set<string>();
    for (const binding of input.roles) {
      if (seen.has(binding.role)) problems.push(`the role ${binding.role} is bound twice`);
      seen.set(binding.role, binding);
      if (!SESSION_IDENTIFIER.test(binding.sessionId)) {
        problems.push(`the session of the ${binding.role} is not a session id`);
      }
      if (sessions.has(binding.sessionId)) problems.push("two roles share one session");
      sessions.add(binding.sessionId);
      if (binding.synthetic === true) {
        // A stand-in may not pretend to be a native session: the proof of
        // a native binding belongs to a native binding.
        if (binding.nativeProof !== undefined) {
          problems.push(`the binding of the ${binding.role} is synthetic and carries a native proof`);
        }
      } else {
        // A native binding is only a binding when it was read back and
        // the read-back was checked. The guard is not removed: the
        // synthetic path still has to say that it is synthetic.
        const proof = binding.nativeProof;
        if (!proof) {
          problems.push(`the native binding of the ${binding.role} carries no proof of its read-back`);
        } else {
          if (proof.topLevel !== true) {
            problems.push(`the native binding of the ${binding.role} is not a top-level session`);
          }
          if (proof.directory.trim() === "") {
            problems.push(`the native binding of the ${binding.role} names no directory`);
          }
          if (proof.evidence.length === 0) {
            problems.push(`the native binding of the ${binding.role} names no evidence`);
          }
        }
      }
    }
    for (const role of WORK_LOOP_ROLES) {
      if (!seen.has(role)) problems.push(`the role ${role} is not bound`);
    }
    if (problems.length > 0) {
      throw new WorkLoopError("INVALID_INPUT", problems.join("; "), { problems });
    }
  }

  /**
   * Whether the asset of the host is the asset that the run is bound to.
   *
   * This is the guard of the binding of a run, and it is the guard of
   * **every** entry that may have an effect on the run: the advance, the
   * resume, the rebuild of the next step, the reconciliation and the two
   * places where an answer is settled. One guard, one answer: a run whose
   * binding does not hold is blocked before anything is written, and not
   * after the write was found to be wrong.
   *
   * The version and the digest have to be the same: an asset whose
   * content changed under the same version is another asset. A run that
   * was never bound to a version (a file of an older version) may not be
   * continued at all: its roles never received any rules.
   *
   * The binding is not only the asset: it is also the content of the
   * contract and of the view that the roles of the run were given. The
   * digest of the asset does not change when the schema of the root
   * changes, so the content identity of every role is checked as well:
   * a contract that changed under the same asset is another contract,
   * and the run may not be continued with it silently.
   */
  private baselineMismatch(run: RunRecord): string | null {
    const check = this.bindingCheck(run);
    if (check.mismatch !== null) return check.mismatch;
    if (check.derived.length > 0) {
      // The derived track changed: the run goes on, and the change is
      // written into the ledger of the run so that a human can read it.
      this.recordDerivedChanges(run.runId, check.derived);
    }
    return null;
  }

  /**
   * The guard of the binding of a run, in two tracks.
   *
   * The check answers two questions at once:
   *
   * - Did the **rule track** change? The rule track is the authoritative
   *   material of the project that the roles were given: the constitution
   *   and the card of the task. A change there is a refusal: the run
   *   keeps the rules that its roles were given, and it waits for a human.
   * - Did the **derived track** change? The derived track is what the
   *   implementation derives from that material: the facts that the host
   *   assembled into the view and the fields that the version of the
   *   contract names. A change there is **not** a refusal: an
   *   implementation that changed its own assembly may not take away the
   *   right of a run to go on. The change is returned, item by item, and
   *   the caller writes it into the ledger.
   */
  private bindingCheck(run: RunRecord): {
    readonly mismatch: string | null;
    readonly derived: readonly DerivedViewChange[];
  } {
    if (run.baselineId === "" && run.baselineVersion === "" && run.baselineSha256 === "") {
      return {
        mismatch: `the run ${run.runId} was not bound to a version of the coding team baseline and may not be continued with rules that it never received`,
        derived: [],
      };
    }
    if (
      !sameBaseline(
        {
          baselineId: run.baselineId,
          baselineVersion: run.baselineVersion,
          baselineSha256: run.baselineSha256,
        },
        baselineBinding(this.baseline),
      )
    ) {
      return {
        mismatch: `the run ${run.runId} is bound to the baseline ${run.baselineId} ${run.baselineVersion} (${run.baselineSha256}) and the asset of the host is ${this.baseline.baselineId} ${this.baseline.version} (${this.baseline.sha256}); the rules of the run are not changed silently`,
        derived: [],
      };
    }
    return this.viewMismatch(run);
  }

  /**
   * Whether the content of the views of the roles is the content that
   * the run was bound to.
   *
   * The rows of the run are the binding: the digest of the contract
   * document that the host parsed and the digest of the profile that the
   * host wrote. A host that finds another content blocks the run: it
   * does not send another format under the same binding and it does not
   * replace the view of the run with a new one.
   *
   * The two tracks of the view are judged apart (the decision of the
   * owner of 2026-11-20, "C 双轨"): a change of the **rule track** stops
   * the run, a change of the **derived track** is written into the ledger
   * and lets the run go on.
   */
  private viewMismatch(run: RunRecord): {
    readonly mismatch: string | null;
    readonly derived: readonly DerivedViewChange[];
  } {
    const bound = this.store.getRoleViews(run.runId);
    if (bound.length === 0) {
      return {
        mismatch: `the run ${run.runId} was not bound to the content of the views of its roles and may not be continued with rules that it never received`,
        derived: [],
      };
    }
    let views: readonly ProjectRuleView[];
    let facts: FactAssembly;
    try {
      views = this.ruleViewsOf(run);
      facts = readFactViews(run.projectDir);
    } catch (error) {
      return {
        mismatch: `the project rules of the run ${run.runId} may not be read again: ${String((error as Error | undefined)?.message ?? error)}`,
        derived: [],
      };
    }
    const derived: DerivedViewChange[] = [];
    for (const record of bound) {
      let current: RoleViewRecord;
      try {
        current = this.roleViewRecord(record.role, views, [...facts.current, facts.catalogue]);
      } catch (error) {
        return {
          mismatch: `the view of the ${record.role} of the run ${run.runId} may not be built again: ${String((error as Error | undefined)?.message ?? error)}`,
          derived: [],
        };
      }
      if (current.contractSha256 !== record.contractSha256) {
        return {
          mismatch: `the contract ${record.contractSchema} of the ${record.role} changed since the run ${run.runId} was bound to it (${record.contractSha256} and now ${current.contractSha256}); the run keeps the contract that its roles were given`,
          derived: [],
        };
      }
      if (record.ruleSha256 === "") {
        // A run of an older file was bound before the two tracks were
        // told apart. Its rules may not be checked apart from the
        // material that was derived from them, so it may not go on.
        return {
          mismatch: `the run ${run.runId} was bound before the rules of its roles and the material that was derived from them were told apart; it may not be continued, because the rules it was given may not be checked`,
          derived: [],
        };
      }
      if (current.ruleSha256 !== record.ruleSha256) {
        return {
          mismatch: `the rules of the ${record.role} changed since the run ${run.runId} was bound to them (${record.ruleSha256} and now ${current.ruleSha256}); the run keeps the rules that its roles were given`,
          derived: [],
        };
      }
      if (current.derivedSha256 !== record.derivedSha256) {
        derived.push({
          role: record.role,
          boundSha256: record.derivedSha256,
          currentSha256: current.derivedSha256,
          changes: derivedDiffOf(record.derivedJson, current.derivedJson),
        });
      }
    }
    const factMismatch = this.factMismatch(run, facts, bound);
    if (factMismatch !== null) {
      return { mismatch: factMismatch, derived: [] };
    }
    return { mismatch: null, derived };
  }

  /**
   * Write the change of the derived track into the ledger of the run.
   *
   * The change is written item by item: which facts entered the view and
   * which left it, and which fields the contract of the version names now
   * that it did not name before. A run that goes on with a changed
   * derived track leaves a readable trace of it.
   *
   * The same change is written once: the guard of the binding is called
   * by every entry of the run, and the ledger of a run does not fill up
   * with the same line.
   */
  private recordDerivedChanges(runId: string, changes: readonly DerivedViewChange[]): void {
    if (this.store.readOnly) return;
    const detail = {
      reason: "the material that the implementation derived from the rules changed",
      changes: changes.map((change) => ({
        role: change.role,
        bound_sha256: change.boundSha256,
        current_sha256: change.currentSha256,
        items: change.changes,
      })),
    };
    const written = this.store.listEvents(runId).some(
      (event) =>
        event.kind === "run.derived_view_change" &&
        JSON.stringify(event.detail) === JSON.stringify(detail),
    );
    if (written) return;
    this.store.appendEvent(runId, "run.derived_view_change", detail);
  }

  /**
   * Whether the facts of the run are the facts that the run was bound to.
   *
   * The rows of the run are the binding: the digest of the manifest that
   * the host checked and the digest of the views that it delivered. A
   * manifest that changed in the middle of the run is a refusal: the roles
   * of the run were given the facts of that moment and not the facts of
   * another one. A fact that left the manifest, that entered it or that
   * changed its state changes the manifest itself, and it is refused with
   * it.
   *
   * The **content of a source** of a fact is a different matter. A source
   * is material that the implementation may update: a round that updates
   * the document that a fact points at does the work that its task book
   * asked of it, and the round may not be stopped for it. When the round
   * may write that file, the change is a change of the **derived track**:
   * it is written into the ledger of the run, with the name of the file
   * that changed, and the round goes on.
   *
   * A source that the round may **not** write is still a refusal: the
   * material that the roles were given changed under the round, and nobody
   * asked for that. The refusal names the files that changed, so that a
   * human may see what to undo, to grant or to repair.
   */
  private factMismatch(
    run: RunRecord,
    facts: FactAssembly,
    boundViews: readonly RoleViewRecord[],
  ): string | null {
    const bound = this.store.getFactViews(run.runId);
    if (bound.length === 0) {
      return `the run ${run.runId} was not bound to the facts of its roles and may not be continued with facts that it never received`;
    }
    const current = this.factViewRecords(facts);
    for (const record of bound) {
      const now = current.find((entry) => entry.role === record.role);
      if (!now) {
        return `the facts of the ${record.role} of the run ${run.runId} may not be built again`;
      }
      if (now.contractSha256 !== record.contractSha256) {
        return `the manifest of the facts ${FACT_MANIFEST_PATH} changed since the run ${run.runId} was bound to it (${record.contractSha256} and now ${now.contractSha256}); the run keeps the facts that its roles were given`;
      }
      if (now.viewSha256 !== record.viewSha256) {
        const changed = this.changedFactSources(facts, boundViews);
        if (changed.length > 0 && changed.every((source) => this.mayWriteSource(run, source.path))) {
          // The change is inside the write face of the round: it is the
          // work of the round and not a change of the rules. The ledger of
          // the round carries it, item by item, with the name of the file.
          return null;
        }
        const names =
          changed.length > 0
            ? `; the sources that changed: ${changed.map((source) => source.path).join(", ")}`
            : "";
        return `the facts of the ${record.role} of the run ${run.runId} changed since the run was bound to them (${record.viewSha256} and now ${now.viewSha256}); the run keeps the facts that its roles were given${names}`;
      }
    }
    return null;
  }

  /**
   * The sources of the facts whose content changed since the round was
   * bound to them.
   *
   * The bound track of every role carries the identity of every fact that
   * the role was given, with the digest of the content that it carried. The
   * facts are read again from the disk, and the two are compared fact by
   * fact: a reader of the ledger sees which file changed, and not only
   * that something changed.
   */
  private changedFactSources(
    facts: FactAssembly,
    boundViews: readonly RoleViewRecord[],
  ): readonly { readonly id: string; readonly path: string; readonly boundSha256: string; readonly currentSha256: string }[] {
    const current = new Map<string, { path: string; sha256: string }>();
    for (const view of [...facts.current, facts.catalogue]) {
      current.set(view.id, { path: view.source, sha256: view.sha256 });
    }
    const changes: {
      id: string;
      path: string;
      boundSha256: string;
      currentSha256: string;
    }[] = [];
    const seen = new Set<string>();
    for (const record of boundViews) {
      for (const fact of boundFactViewsOf(record.derivedJson)) {
        if (seen.has(fact.id)) continue;
        const now = current.get(fact.id);
        // A fact that is not in the manifest any more is a change of the
        // manifest itself, and it is refused before this point.
        if (now === undefined) continue;
        if (fact.sha256 === now.sha256) continue;
        seen.add(fact.id);
        changes.push({
          id: fact.id,
          path: now.path,
          boundSha256: fact.sha256,
          currentSha256: now.sha256,
        });
      }
      // The fact views are the same for every role of the round: one role
      // is enough to know them.
      break;
    }
    return changes;
  }

  /**
   * Whether the round may write that file.
   *
   * The grant of the round is the only thing that says what a round may
   * write. The rules are read with the language of the framework, the same
   * one that the check of the write face uses.
   */
  private mayWriteSource(run: RunRecord, path: string): boolean {
    const rules = Object.values(run.policy.roleWrites ?? {}).flatMap((list) =>
      list === undefined ? [] : [...list],
    );
    if (rules.length === 0) return false;
    return rules.some((rule) => isInsideScope("files", path, rule));
  }

  /**
   * The material of the project rules of one run.
   *
   * The host reads it once per run and keeps it: the rules that the
   * roles receive are the rules that the run was started with. After a
   * restart the host reads the material again and compares its digest
   * with the one of the run; a difference blocks the run.
   */
  private ruleViewsOf(run: RunRecord): readonly ProjectRuleView[] {
    const cached = this.ruleViews.get(run.runId);
    if (cached) return cached;
    const views = this.readRuleViews(run.projectDir, run.taskRef);
    this.ruleViews.set(run.runId, views);
    return views;
  }

  /**
   * Read the material of the project rules.
   *
   * A reference that leaves the project, a material that is not there
   * and a task that the ledger of the project does not know are
   * refusals: a role that received the rules of the team but not the
   * rules of the project received half of what it needs.
   */
  private readRuleViews(projectDir: string, taskRef: string): readonly ProjectRuleView[] {
    if (typeof projectDir !== "string" || projectDir.trim() === "") {
      throw new WorkLoopError(
        "INVALID_INPUT",
        "the run names no directory of the project and the project rules may not be read",
        { taskRef },
      );
    }
    return readProjectRuleViews(this.baseline.projectRules, { projectDir, taskRef });
  }

  /**
   * The content identity of the view of one role.
   *
   * The digest of the contract document and the digest of the profile
   * that the host wrote are the two things that the run is bound to.
   *
   * The view has two tracks and both of them are written with the run:
   * the **rule track** is the authoritative material of the project that
   * the roles were given, and the **derived track** is what the
   * implementation derives from it (the facts that the host assembled
   * into the view and the fields that the version of the contract names).
   * A rule track that changed stops the run; a derived track that
   * changed is written into the ledger and lets the run go on.
   */
  private roleViewRecord(
    role: WorkLoopRole,
    views: readonly ProjectRuleView[],
    factViews: readonly ProjectRuleView[] = [],
  ): RoleViewRecord {
    const name = this.baseline.outputSchemas[role];
    const document = this.registry.load(name);
    const profile = this.roleProfile(role, views, factViews);
    const ruleTrack = ruleTrackOf(views);
    const derivedTrack = derivedTrackOf(profile, factViews);
    return {
      role,
      contractSchema: name,
      contractSha256: digestOf(canonicalJson(document)),
      viewSha256: digestOf(canonicalJson(profile)),
      ruleSha256: digestOf(canonicalJson(ruleTrack)),
      ruleJson: canonicalJson(ruleTrack),
      derivedSha256: digestOf(canonicalJson(derivedTrack)),
      derivedJson: canonicalJson(derivedTrack),
    };
  }

  /** The content identity of the views of every role of a run. */
  private roleViewRecords(
    views: readonly ProjectRuleView[],
    factViews: readonly ProjectRuleView[] = [],
  ): RoleViewRecord[] {
    return WORK_LOOP_ROLES.map((role) => this.roleViewRecord(role, views, factViews));
  }

  /**
   * The content identity of the facts of every role of a run.
   *
   * The digest of the manifest is the digest of the bytes that the host
   * checked, and the digest of the views is the digest of the material that
   * the host delivered. The two are written with the run, so that a run
   * whose facts changed may not be continued with another set of them.
   */
  private factViewRecords(facts: FactAssembly): FactViewRecord[] {
    const viewSha256 = digestOf(canonicalJson(facts.current));
    return WORK_LOOP_ROLES.map((role) => ({
      role,
      contractSchema: FACT_MANIFEST_PATH,
      contractSha256: facts.manifestSha256,
      viewSha256,
    }));
  }

  /**
   * The facts of a project, as they are read for one run.
   *
   * The facts are read again and again on purpose: the material of the
   * project rules is kept for the life of the run, but a manifest of the
   * facts that changed in the middle of the run has to be found by the
   * check of the views, and not only after a restart.
   */
  private factViewsOf(run: RunRecord, refs?: readonly string[]): readonly ProjectRuleView[] {
    const facts = readFactViews(run.projectDir);
    return [...selectCurrentFactViews(facts, refs), facts.catalogue];
  }

  /**
   * The model fault of an answer that names knowledge the run may not use.
   *
   * The answer is not a decision: the model wrote a field whose values it
   * did not know. The fault is the one of the output format, and the host
   * knows the answer: the facts of the project whose status is current.
   * The description names them, so that the role may answer again without
   * a human in the loop.
   */
  private knowledgeReferenceFailure(run: RunRecord, refs: readonly string[]): ModelFailure {
    let allowed: string;
    try {
      const ids = readFactViews(run.projectDir).current.map((view) => view.id);
      allowed = ids.length > 0 ? ids.join(", ") : "(the facts of the project could not be read)";
    } catch {
      allowed = "(the facts of the project could not be read)";
    }
    return {
      category: "output_format",
      description:
        `the knowledge references ${refs.join(", ")} name no fact that the run may use; ` +
        `knowledge_refs accepts only the ids of the facts whose status is current: ${allowed}; ` +
        "the field may also be left out entirely",
      retryAt: null,
      actions: ["ask_the_orchestrator_for_its_answer_again"],
    };
  }

  /**
   * The ids of the facts that a decision of the Orchestrator may name.
   *
   * The list is the one of the facts whose status is `current`: the same
   * list that the refusal of an illegal reference names. The host gives
   * the list to the Orchestrator before it decides, so that the Orchestrator
   * does not have to guess which ids are facts and which are assets of a
   * role.
   */
  private legalKnowledgeIdsOf(run: RunRecord): readonly string[] {
    try {
      return readFactViews(run.projectDir).current.map((view) => view.id);
    } catch {
      return [];
    }
  }

  /**
   * The stage of the run, as the Orchestrator has to know it.
   *
   * The host owns the stage rule, and the Orchestrator does not know it:
   * the rule is a rule of the framework and not a duty of the role. The
   * host therefore tells the Orchestrator, before every decision of it,
   * which role may be dispatched now and which rule says so.
   */
  private stageStateOf(run: RunRecord): {
    readonly deliveries: number;
    readonly reviews: number;
    readonly reworkSpent: number;
    readonly next: "builder" | "guardian" | "close" | "human";
  } {
    const reports = this.store.listReports(run.runId);
    const deliveries = reports.filter((report) => report.role === "builder");
    const reviews = reports.filter((report) => report.role === "guardian");
    const newest = deliveries[deliveries.length - 1];
    const reviewed =
      newest !== undefined &&
      reviews.some((review) => this.reviewedReports(review.dispatchId).includes(newest.reportId));
    const reworkSpent = this.reworkRoundsOf(run).length;
    let next: "builder" | "guardian" | "close" | "human";
    if (newest === undefined) next = "builder";
    else if (!reviewed) next = "guardian";
    else {
      const latest = reviews[reviews.length - 1];
      if (latest !== undefined && this.isReworkOutcome(latest)) {
        // A review that asks for a rework: the Builder may be sent to again
        // as long as the round has a rework left.
        next = reworkSpent < MAX_REWORK_ROUNDS ? "builder" : "human";
      } else {
        // A review that approved the delivery: the round is over.
        next = "close";
      }
    }
    return { deliveries: deliveries.length, reviews: reviews.length, reworkSpent, next };
  }

  /**
   * The reading of the host about the stage of the run.
   *
   * The reading is a reading of the host and never a judgment of a role: it
   * names the ids that the `knowledge_refs` of a decision may carry, the
   * rule of the stage and the role that may be dispatched now.
   *
   * The Orchestrator does not know the stage rule: the rule is a rule of
   * the framework and not a duty of the role. Without this reading the
   * Orchestrator guesses, and a guess that skips the Builder is a run that
   * is paused with a stage violation.
   *
   * The reading has a **budget**: the note of a message is bounded, and a
   * reading that does not fit is shortened by dropping the list of the ids
   * before it drops the rule.
   */
  private stageNoteOf(run: RunRecord, budget = 700): string {
    const state = this.stageStateOf(run);
    return renderStageReading(
      {
        ids: this.legalKnowledgeIdsOf(run),
        next: state.next,
        deliveries: state.deliveries,
        reviews: state.reviews,
        reworkSpent: state.reworkSpent,
      },
      budget,
    );
  }

  /**
   * The note that carries the shape of the answer to a role.
   *
   * The shape of an answer is written down once, in `answer-shape.ts`, and
   * it travels in the **first** message of a role and in the note of a
   * repair. A role that only hears the shape when its answer was refused
   * spends one of the repairs of the round on something it was never told:
   * the reading of a real round is that a reviewer answered with a document
   * for a human and with no object at all, and the round paid a dispatch to
   * say that the answer has to be an object.
   *
   * The note is cut in the middle when it is too long, so the sentence that
   * says the shape stands at its head and at its tail.
   */
  private shapeNoteOf(
    run: RunRecord,
    role: "orchestrator" | "builder" | "guardian",
    options: { readonly dispatchId?: string; readonly requiredReports?: readonly string[] } = {},
  ): string {
    const schema = this.registry.load(
      role === "orchestrator" ? INTENT_SCHEMA_NAME : REPORT_SCHEMA_NAME,
    );
    const context: AnswerShapeContext = {
      role,
      schema,
      runId: run.runId,
      taskRef: run.taskRef,
      ...(options.dispatchId === undefined ? {} : { dispatchId: options.dispatchId }),
      ...(options.requiredReports === undefined ? {} : { requiredReports: options.requiredReports }),
    };
    return answerShapeNote(context);
  }

  /**
   * The note of a message, out of the parts that carry it.
   *
   * The parts are joined in the order they are written, and the note is
   * cut in the middle when it does not fit into the length the contract of
   * the messages allows. The cut keeps the head and the tail of the note,
   * and the sentence that says the shape of the answer stands at the head
   * and at the tail of that note.
   */
  private composeNote(parts: readonly string[]): string {
    const joined = parts.filter((part) => part.trim() !== "").join("\n");
    return joined.length <= MAX_NOTE_LENGTH ? joined : truncateMiddle(joined, MAX_NOTE_LENGTH);
  }

  /**
   * The task input of the contract envelope.
   *
   * The contract envelope is the message that hands the task of the human
   * to the Orchestrator, and the text of a human is carried over as it was
   * written: the host transmits it and never writes a task of a role, a
   * review or a conclusion of its own.
   *
   * A text that is longer than {@link MAX_TASK_SENTENCE_LENGTH} is a
   * **document** — a task book — and a document does not travel inside a
   * message. The host writes it into the run directory and the envelope
   * carries the index of the task input instead: one sentence, the table of
   * the bodies with their size and their digest, and the increment of the
   * round. The role opens the file itself.
   */
  private contractTaskInput(run: RunRecord): string {
    if (run.taskInput.length <= MAX_TASK_SENTENCE_LENGTH) {
      return run.taskInput;
    }
    return this.taskInputFor(run, "orchestrator", "", [], []);
  }

  /**
   * The task input of one assignment.
   *
   * The task input carries **one sentence, an index and the increment**.
   * It does not carry the text of the task book and it does not carry the
   * contract of the assignment: the host writes both of them as real
   * files before it writes the message, and the index names them with
   * their size and their digest.
   *
   * The contract is built by the host, it is checked against the schema
   * of the repository, and it travels on this channel only: it is not a
   * fact of the manifest of the project and it is not a project rule of
   * the role. The two channels have different rules, and a contract in
   * the channel of the facts would be judged by the rules of the facts.
   */
  private taskInputOf(
    run: RunRecord,
    target: "builder" | "guardian",
    instruction: string,
    dispatchId: string,
    files: readonly string[],
    commands: readonly string[],
    reports: readonly ReportContent[] = [],
  ): string {
    const facts = readFactViews(run.projectDir);
    const card = this.taskCardOf(run);
    const writePaths = files.filter((entry) => isRelativePath(entry));
    // The commands of the reviewer come from the grant of the owner and
    // not from the text of the Orchestrator: a list that is written by
    // hand drifts away from the grant (R-FIX-264).
    const grantedCommands =
      target === "guardian"
        ? guardianCommandGrantOf(run.policy.roleCommands?.guardian, run.policy.commands)
        : [];
    const allowedCommands = uniqueArgvs(
      (grantedCommands.length > 0 ? grantedCommands : commands).map((command) =>
        argvOf(command),
      ),
    );
    const expectedOutputs = uniquePaths([
      ...writePaths,
      ...card.implementation.filter((entry) => isRelativePath(entry)),
      ...card.evidence.filter((entry) => isRelativePath(entry)),
    ]);
    const verificationCommands =
      allowedCommands.length > 0
        ? allowedCommands
        : uniqueArgvs(card.tests.map((entry) => ["pnpm", "exec", "vitest", "run", entry]));
    const contract = buildTaskContract({
      runId: run.runId,
      projectRef: run.projectRef,
      taskRef: run.taskRef,
      role: target,
      // The objective is the instruction of the Orchestrator as it was
      // written. The host does not append anything to it: a host that
      // rewrites the instruction of a role writes the task of that role,
      // and it breaks the length that the owner approved.
      objective: instruction,
      dispatchId,
      createdAt: run.startedAt,
      expiresAt: run.deadlineAt,
      acIds: card.acIds,
      inputs: this.contractInputsOf(run, facts),
      allowedWritePaths: writePaths,
      allowedCommands,
      network: run.policy.network.length === 0 ? "deny" : "approved_endpoints_only",
      expectedOutputs,
      verificationCommands,
      // The reviewer walks a limited list of commands. The channel of the
      // requests is written into its contract, so that a command it needs
      // and does not have is asked for instead of being run or swallowed.
      ...(target === "guardian"
        ? {
            commandRequestChannel: {
              available: true,
              reportField: COMMAND_REQUEST_FIELD,
              rule: COMMAND_REQUEST_RULE,
            },
          }
        : {}),
      sopTaskSha256: sopTaskDigest(run.projectDir),
      timeoutSeconds: Math.max(
        1,
        Math.min(3600, Math.ceil(run.policy.requestTimeoutMs / 1000)),
      ),
    });
    const violations = validateTaskContract(this.registry, contract);
    if (violations.length > 0) {
      throw new WorkLoopError(
        "SCHEMA_ERROR",
        "the task contract of the assignment does not satisfy the contract of the repository",
        { violations },
      );
    }
    // The contract of the assignment is a real file before the message that
    // names it: an index that names a file that is not there is an index
    // of nothing.
    const contractBody = `${JSON.stringify(contract, null, 2)}\n`;
    const contractPath = join(this.runDir, "contracts", `${dispatchId}.json`);
    writeTaskBody(contractPath, contractBody);
    return this.taskInputFor(run, target, instruction, reports, [
      {
        path: contractPath,
        content: contractBody,
        summary: "本轮的任务契约：宿主生成，并按 schemas/task-contract.schema.json 校验过",
        section:
          target === "guardian" && grantedCommands.length > 0
            ? guardianCommandGuidance(grantedCommands)
            : "读 objective、allowed_write_paths、verification_commands 三段",
      },
    ]);
  }

  /**
   * Check the extra index bodies that a human named for the run.
   *
   * A body is named by a path relative to the project directory. The host
   * refuses the body when it is not such a path, when it is not there,
   * when it leaves the project — a link may not take the host out of the
   * directory that a human authorized — and when it is outside the read
   * surface of one of the roles of the run.
   *
   * The refusal is **fail closed**: the body is not written, the run does
   * not start and no message is sent. A body that no role may read is a
   * body that the host may not hand out.
   */
  private checkExtraIndexBodies(input: WorkLoopStartInput): readonly ExtraIndexBody[] {
    const sources = input.extraIndexBodies ?? [];
    if (sources.length === 0) return [];
    const root = resolve(input.projectDir);
    const grants = input.policy.read ?? {};
    const bodies: ExtraIndexBody[] = [];
    const seen = new Set<string>();
    for (const source of sources) {
      if (typeof source !== "string" || !isSafeRelativePath(source)) {
        throw new WorkLoopError(
          "POLICY_VIOLATION",
          `the extra index body ${String(source)} is not a relative path inside the project`,
          { source: String(source) },
        );
      }
      const normalised = normalisePath(source);
      if (seen.has(normalised)) continue;
      seen.add(normalised);
      const absolute = resolve(root, ...normalised.split("/"));
      const inside = relative(root, absolute);
      if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
        throw new WorkLoopError(
          "POLICY_VIOLATION",
          `the extra index body ${source} is outside the project ${root}`,
          { source, projectDir: root },
        );
      }
      if (!existsSync(absolute)) {
        throw new WorkLoopError(
          "POLICY_VIOLATION",
          `the extra index body ${source} is not there in the project ${root}`,
          { source, projectDir: root },
        );
      }
      // The real path is checked as well: a link inside the project may
      // not point outside of it.
      let realRoot: string;
      let realTarget: string;
      try {
        realRoot = realpathSync(root);
        realTarget = realpathSync(absolute);
      } catch (error) {
        throw new WorkLoopError(
          "POLICY_VIOLATION",
          `the extra index body ${source} cannot be read: ${String((error as Error | undefined)?.message ?? error)}`,
          { source },
        );
      }
      const realInside = relative(realRoot, realTarget);
      if (realInside === "" || realInside.startsWith("..") || isAbsolute(realInside)) {
        throw new WorkLoopError(
          "POLICY_VIOLATION",
          `the extra index body ${source} leaves the project ${root}`,
          { source, projectDir: root },
        );
      }
      // The read surface of **every** role of the run: the index of the
      // task input goes into the message of every role, so a body that
      // one role of the run may not read is a body that may not be
      // written.
      for (const role of WORK_LOOP_ROLES) {
        const rules = grants[role] ?? [];
        if (!rules.some((rule) => isInsideScope("files", normalised, rule))) {
          throw new WorkLoopError(
            "POLICY_VIOLATION",
            `the extra index body ${source} is outside the read surface of the ${role}`,
            { source, role, rules: [...rules] },
          );
        }
      }
      const content = readFileSync(absolute, "utf8");
      bodies.push({
        source: normalised,
        content,
        summary: summaryOfBody(content),
        section: "整份读完",
      });
    }
    return bodies;
  }

  /**
   * Write the extra index bodies of a run into the run directory.
   *
   * The bodies and their manifest are written before the first message of
   * the run: the index of the task input names real files, and a host that
   * restarts finds the same files and the same rows.
   */
  private writeExtraIndexBodies(run: RunRecord, bodies: readonly ExtraIndexBody[]): void {
    if (bodies.length === 0) return;
    const dir = join(this.runDir, "index-bodies", run.runId);
    const rows: ExtraIndexBodyRow[] = [];
    bodies.forEach((body, index) => {
      const file = `body-${index + 1}.md`;
      writeTaskBody(join(dir, file), body.content);
      rows.push({ source: body.source, file, summary: body.summary, section: body.section });
    });
    writeTaskBody(join(dir, "manifest.json"), `${JSON.stringify(rows, null, 2)}\n`);
  }

  /**
   * The extra index bodies of a run, as the index names them.
   *
   * The bodies are read from the disk and not from the memory of the
   * process: a host that restarted finds the same index.
   */
  private extraIndexBodiesOf(run: RunRecord): readonly IndexedBody[] {
    const dir = join(this.runDir, "index-bodies", run.runId);
    const manifest = join(dir, "manifest.json");
    if (!existsSync(manifest)) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(manifest, "utf8"));
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    const bodies: IndexedBody[] = [];
    for (const entry of parsed) {
      if (entry === null || typeof entry !== "object") continue;
      const row = entry as Record<string, unknown>;
      const file = typeof row["file"] === "string" ? row["file"] : "";
      if (file === "") continue;
      const path = join(dir, ...file.split("/"));
      if (!existsSync(path)) continue;
      bodies.push({
        path,
        content: readFileSync(path, "utf8"),
        summary: typeof row["summary"] === "string" ? row["summary"] : "",
        section: typeof row["section"] === "string" ? row["section"] : "",
      });
    }
    return bodies;
  }

  /**
   * The task input of one message of the host.
   *
   * The three parts of the task input are the sentence, the index and the
   * increment. The bodies of the index are the task book of the run and
   * the bodies that the caller adds (the contract of an assignment); they
   * are written on the disk before the message is written.
   */
  private taskInputFor(
    run: RunRecord,
    role: WorkLoopRole,
    objective: string,
    reports: readonly ReportContent[],
    extra: readonly IndexedBody[],
    stageReading?: string,
  ): string {
    const bookPath = join(this.runDir, "tasks", "task-input.md");
    const bookContent = run.taskInput;
    writeTaskBody(bookPath, bookContent);
    const bodies: IndexedBody[] = [
      {
        path: bookPath,
        content: bookContent,
        summary: "任务书全文：人写的任务文本",
        section: "整份读完",
      },
      ...extra,
      ...this.extraIndexBodiesOf(run),
      {
        path: join(resolve(run.projectDir), ...FACT_MANIFEST_PATH.split("/")),
        content: readFileSync(
          join(resolve(run.projectDir), ...FACT_MANIFEST_PATH.split("/")),
          "utf8",
        ),
        summary: "项目事实清单：每个事实的类别、状态与版本",
        section: "按 class 与 status 读；status 不是 current 的事实不是依据",
      },
    ];
    const entries = bodies.map((body) =>
      indexEntryOf(
        this.displayPathOf(run, body.path),
        body.content,
        body.summary,
        body.section,
      ),
    );
    const round = this.roundOf(run, role);

    // The ledger of the read positions is read **before** the bodies are
    // assembled: it says which bodies the role already has in this run, and
    // a body that the role already has is not sent again. The ledger is
    // read once here and written once at the end of this method.
    const ledgerFile = readPositionLedgerPath(this.runDir);
    const stored = readPositionLedgerOf(ledgerFile);

    // The channel of the read face of the role travels with every message
    // of the round: the role reads where the material of the contract of
    // the round may be found, and it reads the rule of the channel with
    // it. The channel names the material and it grants nothing.
    const readChannel = this.roleReadChannelOf(run, role);
    const channelBlock = {
      label: "读面通道（只读）：这一轮契约的关键字段（复核者工作区、要验清单、任务卡、轮次台账）",
      content: renderContractReadChannel(readChannel),
    };

    // The book of the round lives in the run directory of the round, and
    // the run directory is outside the project of the round, while the
    // read face of a role is a set of paths inside the project. A book
    // that is only named in the index is a book that the runtime refuses
    // to open, so the host carries the book in the message itself and
    // keeps the index entry, so that the reader may check the two
    // against each other.
    //
    // The book travels **once**. The second message of a role would
    // otherwise carry the whole book again, and a round of a dozen
    // messages would carry it a dozen times: the text of the round would
    // grow with the number of the messages, and the budget of the round
    // would be spent on a text that never changes. After the first
    // delivery the message names the book, gives its size and its digest
    // in the index, and says in one line that the text is already there.
    const bookWasDelivered = this.bodyWasDelivered(
      stored.ledger,
      role,
      this.displayPathOf(run, bookPath),
      bookContent,
    );
    const inline = [
      channelBlock,
      ...(this.bookIsReadable(run, role, bookPath)
        ? []
        : [
            {
              label: "任务书全文（本轮的人写的任务书；随件送达，因为它的路径在你的读面之外，读面只认项目内的相对路径）",
              content: bookWasDelivered
                ? alreadyDeliveredText(this.displayPathOf(run, bookPath), bookContent.length, round)
                : bookContent,
            },
          ]),
    ];

    // The read channel of the round: the material of the contract of the
    // round that the role may not open itself travels with the message, in
    // the same way as the book of the round. The index names every one of
    // them with its size and its digest, so that the reader may check the
    // file against the entry of the index.
    const channel = this.contractReadPathMapOf(run);
    const channelBodies = this.contractReadBodiesOf(run, role, channel).map((body) => {
      // The checklist of the round travels **once** as well. It is the
      // body that the round is judged by, and it is the body that a round
      // of a dozen messages would carry a dozen times: the messages of a
      // round would grow with the number of the messages until the budget
      // of the round is spent on a text that never changes.
      if (body.field !== "acceptance_checklist") return body;
      if (!this.bodyWasDelivered(stored.ledger, role, body.displayPath, body.content)) return body;
      return {
        ...body,
        delivered: alreadyDeliveredText(body.displayPath, body.content.length, round),
      };
    });
    const channelEntries = channelBodies
      .filter((body) => body.indexed)
      .map((body) =>
        indexEntryOf(body.displayPath, body.content, body.summary, body.section),
      );
    const allEntries = [...entries, ...channelEntries];

    // The reading of the ladder: the characters that the host has already
    // delivered to this role in this run, plus the task input of this
    // round. The reading is a lower bound of the occupancy of the session
    // — the tool returns of the role and its own reasoning are not in it.
    const deliveredChars = this.deliveredPayloadCharsOf(run, role);
    const sentence = this.sentenceOf(run, role, objective);
    const increment = this.incrementOf(run, role, round, reports, objective);
    // The four counts of the machine's own decisions: the host projects
    // them into the message, because the ledger that holds them lives in
    // the data root of the machine and a role may not open it.
    const machineReading = renderSelfDecisionReading(this.selfDecisionReadingOf(run));
    // The room that is left for the material of the channel: the message
    // has a limit, and the material of the channel is cut to what is left
    // of it. The room of the water level and of the read positions is
    // kept aside before the cut, so that the message never grows past the
    // limit of the task input.
    const base = renderTaskInput({
      sentence,
      entries: allEntries,
      inline,
      round,
      increment,
      machineReading,
    });
    const room = Math.max(0, MAX_TASK_INPUT_LENGTH - base.length - RESERVED_ROOM);
    const bounded = boundChannelBodies(channelBodies, room);
    const withoutReading = renderTaskInput({
      sentence,
      entries: allEntries,
      inline: [...inline, ...bounded],
      round,
      increment,
      stageReading,
      machineReading,
    });
    const payloadChars = deliveredChars + withoutReading.length;
    const waterLevel = waterLevelOf(occupancyPctOfPayload(payloadChars));

    // The reading of the positions: which bodies the role already has, and
    // which ones changed since it read them. A body whose digest did not
    // move is not opened again.
    const delta = mergeReadPositions(
      role,
      stored.ledger.roles[role] ?? [],
      allEntries.map((entry) => ({
        path: entry.path,
        sha256: entry.sha256,
        chars: entry.chars,
      })),
      round,
      stored.ledger.roles,
    );
    writeReadPositionLedger(ledgerFile, delta.ledger);

    return renderTaskInput({
      sentence,
      entries: allEntries,
      inline: [...inline, ...bounded],
      round,
      increment,
      waterLevel: renderWaterLevelLine(waterLevel, payloadChars),
      readPosition: renderReadPositionSection(delta, stored.readable),
      stageReading,
      machineReading,
    });
  }

  /**
   * The four counts of the decisions of the machine, as the host reads them.
   *
   * The counts come out of the ledger of the run, which is the ledger of
   * the machine: a role may not open it, so the host projects the numbers
   * into the message. The reading is a reading of the host and never a
   * judgment of a role.
   */
  private selfDecisionReadingOf(run: RunRecord): SelfDecisionReading {
    return readSelfDecisionCounts(this.store.listEvents(run.runId));
  }

  /**
   * Whether the role already has this body in this run.
   *
   * The ledger of the read positions says what the host delivered: a body
   * whose path and whose digest are in the ledger is a body the role
   * already has in this shape, and sending it again would only make the
   * message bigger. The ledger records the **delivery** and not the
   * reading: the host may not claim that the role read it.
   */
  private bodyWasDelivered(
    ledger: ReadPositionLedger,
    role: WorkLoopRole,
    path: string,
    content: string,
  ): boolean {
    const digest = createHash("sha256").update(content, "utf8").digest("hex");
    return (ledger.roles[role] ?? []).some(
      (position) => position.path === path && position.sha256 === digest,
    );
  }

  /**
   * Whether the role may open the task book of the round itself.
   *
   * The read face of a role is a set of paths **inside the project** of
   * the round, and the book of the round lives in the run directory of the
   * round. The book is therefore carried in the message unless a grant of
   * the round puts it inside the project and inside the read face of the
   * role.
   */
  private bookIsReadable(run: RunRecord, role: WorkLoopRole, bookPath: string): boolean {
    const rules = run.policy.read?.[role] ?? [];
    if (rules.length === 0) return false;
    const inside = relative(resolve(run.projectDir), resolve(bookPath));
    if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return false;
    const normalised = normalisePath(inside);
    return rules.some((rule) => isInsideScope("files", normalised, rule));
  }

  /**
   * The map of the paths of the contract material of the round.
   *
   * The map names the paths of the material that this round has: the
   * workspace of the reviewer, the checklist that the round has to verify,
   * the ledger of the tasks that holds the card of the task, the ledger of
   * the real rounds and the register of the readings.
   *
   * A path inside the project is written relative to the project, because
   * that is the form in which a role may open it; a path outside the
   * project is written as it is, because a relative path of another root
   * opens nothing. A path that is not there is a field that does not exist
   * for this round, and the map writes `null` for it.
   */
  private contractReadPathMapOf(run: RunRecord): ContractReadPathMap {
    const paths: ContractReadPaths = run.contractReadPaths ?? {};
    const channel: Record<ContractReadField, string | null> = { ...emptyContractReadPathMap() };
    for (const field of CONTRACT_READ_FIELDS) {
      if (field === "reading_register") continue;
      const given = paths[field];
      if (given === undefined || given.trim() === "") {
        // Two fields of the round are the ledgers of the project, and the
        // project directory of the run says where they are: the ledger of
        // the tasks holds the card of the task, and the ledger of the real
        // rounds holds the rounds of the project. The host names them when
        // they are there, and it says nothing when they are not.
        const derived = this.derivedContractReadPathOf(run, field);
        if (derived !== null) channel[field] = derived;
        continue;
      }
      const absolute = this.absolutePathOf(run, given);
      if (!existsSync(absolute)) continue;
      channel[field] = this.displayPathOf(run, absolute);
    }
    // The register of the readings is the ledger of the host itself: it
    // lives in the data root of the machine and never in the `.sop/` of a
    // project. The host names it and hands out nothing of it.
    channel.reading_register =
      this.store.file === ":memory:" ? this.store.file : resolve(this.store.file).split(sep).join("/");
    return channel;
  }

  /**
   * The path of a field of the round that the project directory knows.
   *
   * The ledgers of the project are the same in every project of the
   * framework, and the host names them without being told: the ledger of
   * the tasks (`.sop/tasks.json`) holds the card of the task, and the
   * ledger of the real rounds (`.sop/real-round-registry.json`) holds the
   * rounds of the project. A project that has no such ledger gets no path:
   * the host does not name a file that is not there.
   */
  private derivedContractReadPathOf(run: RunRecord, field: ContractReadField): string | null {
    const relativePath =
      field === "task_card"
        ? join(".sop", "tasks.json")
        : field === "round_registry"
          ? join(".sop", "real-round-registry.json")
          : null;
    if (relativePath === null) return null;
    const absolute = resolve(run.projectDir, relativePath);
    if (!existsSync(absolute)) return null;
    return this.displayPathOf(run, absolute);
  }

  /**
   * The path of one field of the channel, as it is on the disk.
   *
   * A path of the channel is relative to the project when it is inside the
   * project, and absolute otherwise. The host reads the file of the
   * material of the round itself, and it reads it at the place the path
   * names.
   */
  private absolutePathOf(run: RunRecord, path: string): string {
    return isAbsolute(path) ? resolve(path) : resolve(run.projectDir, path);
  }

  /**
   * Whether the role may open the path of one field of the channel.
   *
   * The read face of a role is a set of paths **inside the project**, and a
   * path outside the project is outside the face of every role. A path
   * inside the project is read by the rules of the face of the role, and by
   * nothing else: a channel is a reference and it is not a grant.
   */
  private channelFieldIsReadable(run: RunRecord, role: WorkLoopRole, field: ContractReadField): boolean {
    const path = this.contractReadPathMapOf(run)[field];
    if (path === null) return false;
    const rules = run.policy.read?.[role] ?? [];
    if (rules.length === 0) return false;
    const inside = relative(resolve(run.projectDir), resolve(this.absolutePathOf(run, path)));
    if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return false;
    const normalised = normalisePath(inside);
    return rules.some((rule) => isInsideScope("files", normalised, rule));
  }

  /**
   * The channel of the read face of the role.
   *
   * The channel says, for every field of the contract of the round, where
   * the material may be found. The description depends on the role: a
   * material that the role may open is named by its path and the role
   * opens it itself, and a material that lies outside the read face of the
   * role is carried in the message, so the description says that.
   *
   * A round that has no such material says so in the text of the field.
   * The channel never leaves a role to guess whether a material is missing
   * or merely unnamed.
   */
  private roleReadChannelOf(run: RunRecord, role: WorkLoopRole): ContractReadChannel {
    const map = this.contractReadPathMapOf(run);
    const describe = (field: ContractReadField, missing: string): string => {
      const path = map[field];
      if (path === null) return missing;
      if (this.channelFieldIsReadable(run, role, field)) {
        return `在 ${path}（在你的读面之内，你自己打开它）`;
      }
      return `在 ${path}（不在你的读面之内，原文随本条消息送到）`;
    };
    return contractReadChannelOf({
      reviewer_workspace: describe(
        "reviewer_workspace",
        "本轮没有复核者工作区。",
      ),
      verification_checklist: describe(
        "acceptance_checklist",
        "本轮没有单独的要验清单文件；要验清单写在本轮任务书的『要验清单』一节里，任务书随本条消息送达或由索引指名。",
      ),
      task_card: describe(
        "task_card",
        "本轮没有任务卡。",
      ),
      round_ledger: describe(
        "round_registry",
        "本轮没有轮次台账。",
      ),
    });
  }

  /**
   * The material of the channel that travels with the message.
   *
   * A field whose path the role may open is named by its path and by
   * nothing else: the role opens it itself. A field whose path lies
   * outside the read face of the role is carried in the message, with a
   * label that says why it is there.
   */
  private contractReadBodiesOf(
    run: RunRecord,
    role: WorkLoopRole,
    channel: ContractReadPathMap,
  ): readonly ContractReadBody[] {
    const bodies: ContractReadBody[] = [];
    for (const field of CONTRACT_READ_FIELDS) {
      const path = channel[field];
      if (path === null) continue;
      if (this.channelFieldIsReadable(run, role, field)) continue;
      const body = this.contractReadBodyOf(run, field, path);
      if (body !== null) bodies.push(body);
    }
    return bodies;
  }

  /**
   * One body of the channel of the round.
   *
   * The body holds the whole file, so that the index of the task input may
   * name the file with its size and its digest, and the text that travels
   * with the message, which is the part of the file that this round needs
   * and that fits into the room of the message.
   *
   * The body is `null` when the host may not read the file: an entry of
   * the index names a real file, and a body that names a file that is not
   * there is an index of nothing.
   */
  private contractReadBodyOf(
    run: RunRecord,
    field: ContractReadField,
    path: string,
  ): ContractReadBody | null {
    const label = CONTRACT_READ_LABELS[field];
    if (field === "reading_register") {
      // The ledger of the machine is never handed out: the register says
      // where a reading is written down, and the bytes of the ledger stay
      // in the data root of the machine.
      const notice =
        `读面落地登记册在机器自己的数据根目录里（${path}）。` +
        "你的读面落地由宿主登记到这个账本；宿主不会把它写进项目的 .sop/，这里也不随件抄送账本正文。";
      return {
        field,
        path,
        displayPath: path,
        content: notice,
        delivered: notice,
        indexed: false,
        summary: "读面落地登记册：宿主自己的账本，角色不可写",
        section: "读与本轮读面落地有关的段落",
        label,
      };
    }
    const absolute = this.absolutePathOf(run, path);
    let content: string;
    try {
      content = readFileSync(absolute, "utf8");
    } catch {
      // A workspace of the reviewer is a directory and not a file: the
      // host may not read a directory as a text, and it does not pretend
      // that it does. The listing of the directory travels with the
      // message instead, so that the role knows what the workspace holds
      // and does not have to ask a question to find out.
      const listing = listingOfDirectory(absolute);
      if (listing === null) return null;
      return {
        field,
        path: absolute,
        displayPath: path,
        content: listing,
        delivered: listing,
        indexed: false,
        summary: CONTRACT_READ_SUMMARIES[field],
        section: "读与本轮契约有关的段落",
        label,
      };
    }
    // The entry of this run inside the document is the part that the role
    // needs: the ledger of the tasks holds the card of this task among the
    // cards of the project, and the ledger of the rounds holds this round
    // among the rounds of the project.
    const narrowed = narrowToEntryOfTask(content, run.taskRef);
    if (narrowed === null && isLedgerOfTheRound(field)) {
      // A ledger of the project holds the rounds and the cards of many
      // rounds, and it is large. The host hands over the entry of this
      // round and nothing else: a ledger that does not hold this round
      // yet is not a ledger that travels with the message.
      const notice =
        `（这份台账里还没有本轮（${run.taskRef}）的那一条；台账原文在 ${path} 上，` +
        "本轮不随件抄送整份台账。）";
      return {
        field,
        path: absolute,
        displayPath: path,
        content: notice,
        delivered: notice,
        indexed: false,
        summary: CONTRACT_READ_SUMMARIES[field],
        section: "读与本轮契约有关的段落",
        label,
      };
    }
    return {
      field,
      path: absolute,
      displayPath: path,
      content,
      delivered: narrowed === null ? content : `${narrowed.note}\n${narrowed.json}`,
      indexed: true,
      summary: CONTRACT_READ_SUMMARIES[field],
      section: "读与本轮契约有关的段落",
      label,
    };
  }

  /**
   * The characters that the host delivered to a role in a run.
   *
   * The body of a dispatch is what the host handed to the session of the
   * role: the envelope of the message. A dispatch that was not delivered
   * is not counted, because the role did not see it.
   */
  private deliveredPayloadCharsOf(run: RunRecord, role: WorkLoopRole): number {
    let chars = 0;
    for (const dispatch of this.store.listDispatches(run.runId)) {
      if (dispatch.targetRole !== role) continue;
      if (!DELIVERED_DISPATCH_STATUSES.includes(dispatch.status)) continue;
      const body = this.store.getDispatchBody(dispatch.dispatchId);
      if (body === null) continue;
      chars += body.length;
    }
    return chars;
  }

  /**
   * The one sentence that says what the round of a role is about.
   *
   * The sentence is one sentence: it names the objective of the round and
   * the acceptance criteria of the card of the task. It does not carry
   * the text of the task book: that text is in the file of the index.
   */
  private sentenceOf(run: RunRecord, role: WorkLoopRole, objective: string): string {
    const card = this.taskCardOf(run);
    const title = card.title === "" ? run.taskRef : card.title;
    const criteria = card.acIds.length > 0 ? card.acIds.join("、") : "卡片未写验收标准";
    if (role === "orchestrator") {
      const sentence = `本轮任务：${title}（${run.taskRef}），验收：${criteria}；请基于本消息带来的报告作出下一步决定。`;
      // A managed task may travel by index. Keep its own short entry cue
      // visible in the first message instead of hiding it in the indexed body.
      if (this.roundOf(run, role) === 1 && run.taskInput.startsWith("# MAEF managed task v1\n\n")) {
        const cue = run.taskInput.split("\n")[2] ?? "";
        if (cue.startsWith("本轮入口：")) return `${cue}\n${sentence}`.slice(0, MAX_TASK_SENTENCE_LENGTH);
      }
      return sentence;
    }
    return `本轮任务：${objective}；任务卡：${title}（${run.taskRef}），验收：${criteria}。`;
  }

  /**
   * The number of the round of a role in a run.
   *
   * The round of a role is the number of the messages that the run wrote
   * to that role, plus the one that is written now.
   */
  private roundOf(run: RunRecord, role: WorkLoopRole): number {
    return this.store.listDispatches(run.runId).filter((d) => d.targetRole === role).length + 1;
  }

  /**
   * The increment of the round: what this round adds to the rounds before it.
   *
   * The increment names the reports that this round brings and that the
   * round before it did not bring. The rest of the input of the role is
   * the same as it was, and the index says where it is.
   */
  private incrementOf(
    run: RunRecord,
    role: WorkLoopRole,
    round: number,
    reports: readonly ReportContent[],
    objective: string,
  ): string {
    if (round <= 1) {
      return "首轮：没有上一轮可比；上面的索引就是本轮的全部输入。";
    }
    const previous = this.previousEnvelopeOf(run, role);
    const known = new Set(reportIdsOf(previous));
    const fresh = reports.filter((report) => !known.has(report.report_id));
    const added =
      fresh.length === 0
        ? "没有新增的报告"
        : `新增报告 ${fresh
            .map((report) => `${report.report_id}（${report.role}：${report.outcome}）`)
            .join("、")}`;
    const goal = objective.trim() === "" ? "" : `；本轮目标：${objective}`;
    return `第 ${round} 轮相对第 ${round - 1} 轮：${added}${goal}；索引中未变的内容不再重复。`;
  }

  /** The last message that the run wrote to a role. */
  private previousEnvelopeOf(run: RunRecord, role: WorkLoopRole): HostEnvelope | null {
    const dispatches = this.store
      .listDispatches(run.runId)
      .filter((dispatch) => dispatch.targetRole === role);
    const last = dispatches[dispatches.length - 1];
    if (!last) return null;
    const body = this.store.getDispatchBody(last.dispatchId);
    if (!body) return null;
    return decodeEnvelope(body);
  }

  /**
   * The path of a body, as the role reads it.
   *
   * A body that is inside the project is named by its path relative to the
   * root of the project, and a body that is outside it is named by its
   * absolute path: the role has to be able to open the file, and a
   * relative path of another root would not open it.
   */
  private displayPathOf(run: RunRecord, absolutePath: string): string {
    const root = resolve(run.projectDir);
    const target = resolve(absolutePath);
    const rel = relative(root, target);
    if (rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)) {
      return rel.split(sep).join("/");
    }
    return target.split(sep).join("/");
  }

  /**
   * The card of the task of the run, as the project rules delivered it.
   *
   * The card is the projection of the ledger of the project that the host
   * read: the acceptance criteria, the paths of the implementation, the
   * tests and the evidence of the task.
   */
  private taskCardOf(run: RunRecord): {
    readonly title: string;
    readonly acIds: readonly string[];
    readonly implementation: readonly string[];
    readonly tests: readonly string[];
    readonly evidence: readonly string[];
  } {
    const view = this.ruleViewsOf(run).find(
      (entry) => entry.kind === "task_ledger" && entry.scope === "task_card",
    );
    if (!view) {
      throw new WorkLoopError(
        "POLICY_VIOLATION",
        `the ledger of the project of the run ${run.runId} was not delivered to the roles; the task contract may not be built`,
        { runId: run.runId },
      );
    }
    let card: Record<string, unknown>;
    try {
      card = JSON.parse(view.content) as Record<string, unknown>;
    } catch (error) {
      throw new WorkLoopError(
        "POLICY_VIOLATION",
        `the card of the task of the run ${run.runId} is not JSON: ${String((error as Error | undefined)?.message ?? error)}`,
        { runId: run.runId },
      );
    }
    return {
      title: textsOf(card["title"])[0] ?? "",
      acIds: textsOf(card["ac_ids"]),
      implementation: textsOf(card["implementation"]),
      tests: textsOf(card["tests"]),
      evidence: textsOf(card["evidence"]),
    };
  }

  /**
   * The material that the task contract names as its input.
   *
   * The facts of the project and the documents of the project rules are the
   * input of the task: each of them is named with its path and with the
   * digest of the content that the host read.
   */
  private contractInputsOf(
    run: RunRecord,
    facts: FactAssembly,
  ): readonly TaskContractInputEntry[] {
    const entries: TaskContractInputEntry[] = [];
    for (const view of facts.current) {
      entries.push({
        path: view.source,
        sha256: view.sha256,
        media_type: "text/markdown",
        description: view.note,
      });
    }
    for (const view of this.ruleViewsOf(run)) {
      if (view.kind !== "document" || view.scope !== "document") continue;
      entries.push({
        path: view.source,
        sha256: view.sha256,
        media_type: "text/markdown",
        description: view.note,
      });
    }
    return entries;
  }

  /**
   * The profile of one role, as it is written into every message of it.
   *
   * The contract of the answer is the schema of the repository root and is
   * carried unchanged: the role receives the authority itself and not a
   * summary of it. The material of the project rules is delivered with
   * it: a role that has no tool may not read the rules of the project
   * itself. The facts of the project are delivered the same way and on the
   * same channel: the material of a fact is the content of its source, with
   * its digest and with its status and its version in words.
   */
  private roleProfile(
    role: WorkLoopRole,
    views: readonly ProjectRuleView[],
    factViews: readonly ProjectRuleView[] = [],
  ): RoleProfile {
    const name = this.baseline.outputSchemas[role];
    const document = this.registry.load(name);
    try {
      return roleProfileOf(
        role,
        roleBaselineView(this.baseline, role),
        document,
        [...views, ...factViews],
      );
    } catch (error) {
      throw new WorkLoopError(
        "SCHEMA_ERROR",
        `the contract of the ${role} may not be sent to a role: ${String((error as Error | undefined)?.message ?? error)}`,
        { role, schema: name },
      );
    }
  }

  /**
   * The profile of a role, as it is written into a message of this run.
   *
   * The material of the project rules is delivered **once** to every role
   * of a run: the first message of that role carries it, and the messages
   * after it carry none of it. A session is a session and not a mailbox:
   * a role that received the rules of the project keeps them, and a
   * message that carries them again is a message that is twice as long as
   * it has to be.
   *
   * The state of the delivery is not a new table of the store: it is
   * derived from the bodies that the run already sent. A restart finds
   * the same state, because the bodies are on the disk.
   *
   * Only a dispatch that **really left the host** counts as a delivery. A
   * dispatch that is still `prepared` — the crash window between the
   * writing of the body and the sending of it — carries the material of
   * the rules in its body, but nobody received it. Counting it would take
   * the rules away from that role for the rest of the run, on the strength
   * of a message that never arrived.
   */
  private deliveredRuleViews(run: RunRecord): Set<WorkLoopRole> {
    const delivered = new Set<WorkLoopRole>();
    for (const dispatch of this.store.listDispatches(run.runId)) {
      if (!DELIVERED_DISPATCH_STATUSES.includes(dispatch.status)) continue;
      const body = this.store.getDispatchBody(dispatch.dispatchId);
      if (!body) continue;
      const envelope = decodeEnvelope(body);
      if (!envelope) continue;
      const profile = envelope.role_profile as RoleProfile | undefined;
      if (!profile || !Array.isArray(profile.project_rule_views)) continue;
      if (profile.project_rule_views.length > 0) delivered.add(profile.role);
    }
    return delivered;
  }

  /**
   * The profile of a role, without the material that the role already has.
   *
   * The profile of a role that received the material of the project rules
   * carries neither the references of the rules nor their material: a
   * reference without its material is not a delivery, and the host may
   * not write one.
   */
  private profileFor(run: RunRecord, role: WorkLoopRole, profile: RoleProfile): RoleProfile {
    if (!this.deliveredRuleViews(run).has(role)) return profile;
    const delivered = new Set<string>();
    for (const dispatch of this.store.listDispatches(run.runId)) {
      if (dispatch.targetRole !== role || !DELIVERED_DISPATCH_STATUSES.includes(dispatch.status)) continue;
      const text = this.store.getDispatchBody(dispatch.dispatchId);
      const sent = text ? decodeEnvelope(text) : null;
      for (const view of sent?.role_profile.project_rule_views ?? []) delivered.add(`${view.id}:${view.sha256}`);
    }
    return { ...profile, project_rules: [], project_rule_views: profile.project_rule_views.filter(v => !delivered.has(`${v.id}:${v.sha256}`)) };
  }

  /**
   * The body of one message of the host.
   *
   * The body is checked against the contract of the envelopes in the
   * repository root before it is written: a message that the host cannot
   * explain is never sent to a role.
   *
   * The body is measured before it is written as well: a message that is
   * over the limit of the size is **not** sent. The host stops and lets a
   * human decide: it does not cut the message, does not shorten it and
   * does not send it anyway.
   */
  private envelopeBody(envelope: HostEnvelope, run: RunRecord): string {
    // The role ceilings are delivered once: the first message of the run
    // carries the whole projection of the grant, and a later message does
    // not repeat it. The grant of the run is the grant of the run, and a
    // role that asks twice for the same thing is a role that did not read
    // the first message.
    if (envelope.kind !== "assignment" && run.policy.roleWrites && !envelope.dispatch_scope) {
      const delivered = this.store.listDispatches(run.runId).some(d => {
        if (d.targetRole !== "orchestrator" || !DELIVERED_DISPATCH_STATUSES.includes(d.status)) return false;
        const body = this.store.getDispatchBody(d.dispatchId);
        return body ? decodeEnvelope(body)?.dispatch_scope !== undefined : false;
      });
      if (!delivered) {
        const max = Number((this.registry.load("work-loop-intent").properties as Record<string, {maxLength?: number}>)["instruction"]?.maxLength);
        envelope = { ...envelope, dispatch_scope: dispatchScopeOf(run.policy, max) };
      }
    }
    // The channel of the contract material of the round travels with every
    // message of the run, and not only with the first one: a role that
    // reads one message of the run has to know where the checklist of the
    // round and the workspace of the reviewer are, and it must not have to
    // ask a question to find out. The channel names a path and it grants
    // nothing.
    if (!envelope.contract_read_channel) {
      envelope = {
        ...envelope,
        contract_read_channel: this.contractReadPathMapOf(run),
      };
    }
    const problems = envelopeProblems(envelope);
    const schema = this.registry.load("work-loop-envelope");
    const violations = validateAgainstSchema(envelope, schema, {
      registry: this.registry,
      root: schema,
    });
    if (problems.length > 0 || violations.length > 0) {
      throw new WorkLoopError(
        "SCHEMA_ERROR",
        "the message of the host does not satisfy the contract of the envelopes",
        { problems, violations },
      );
    }
    const body = encodeEnvelope(envelope);
    checkEnvelopeLength(envelope, this.maxEnvelopeLength);
    // The volume ceiling of a run is the ceiling of the protocol plus what
    // a human granted to this run. The grant is the only way the ceiling
    // moves, and the grant is written into the policy of the run and into
    // the ledger of the run.
    const limit = this.maxRunEnvelopeLength + (run.policy.additionalEnvelopeCharacters ?? 0);
    const total = this.runEnvelopeLength(run) + body.length;
    if (total > limit) {
      throw new WorkLoopError(
        "BUDGET_EXCEEDED",
        `the messages of the run ${run.runId} would hold ${total} characters and do not fit into the limit of ${limit} characters; the message is not sent`,
        { total, limit, runId: run.runId },
      );
    }
    return body;
  }

  /**
   * The total of the messages that the run already sent.
   *
   * The total is the sum of the lengths of the bodies that are on the
   * disk: the host counts what it sent and not what it remembers.
   */
  private runEnvelopeLength(run: RunRecord): number {
    let total = 0;
    for (const dispatch of this.store.listDispatches(run.runId)) {
      const body = this.store.getDispatchBody(dispatch.dispatchId);
      if (!body) continue;
      total += body.length;
    }
    return total;
  }

  /**
   * The content of the reports of a run.
   *
   * The content is the report that the role handed back, after the
   * report was checked against its own contract. The host does not write
   * it and it does not shorten it.
   */
  private reportContents(run: RunRecord, extra?: ReportRecord): readonly ReportContent[] {
    const reports = [...this.store.listReports(run.runId)];
    if (extra && !reports.some((report) => report.reportId === extra.reportId)) {
      reports.push(extra);
    }
    return reports
      .filter((report) => report.role === "builder" || report.role === "guardian")
      .map((report) => contentOfReport(report));
  }

  /** The content of the reports that are named by their ids. */
  private contentsOfReports(runId: string, ids: readonly string[]): readonly ReportContent[] {
    const contents: ReportContent[] = [];
    for (const id of ids) {
      const report = this.store.getReport(id);
      if (!report || report.runId !== runId) continue;
      if (report.role !== "builder" && report.role !== "guardian") continue;
      contents.push(contentOfReport(report));
    }
    return contents;
  }

  private async step(runId: string): Promise<"progress" | "waiting" | "idle" | "stop"> {
    const run = this.store.getRun(runId);
    if (!run) {
      throw new WorkLoopError("NOT_FOUND", `the run ${runId} does not exist`, { runId });
    }
    if (run.state !== "active") return "stop";
    // The ledger of the reworks is repaired before the run goes on: a host
    // that crashed in the window between the commit of the intent and the
    // writing of the event reads the dispatch table and writes the event
    // that the table proves is missing.
    this.reconcileReworkDispatched(run);
    const mismatch = this.baselineMismatch(run);
    if (mismatch !== null) {
      // The rules of this run are the rules of the version that the run
      // was bound to. Another asset does not take the place of that one
      // silently: the run waits for a decision of a human and nothing is
      // sent under the rules of another version.
      this.pause(run, null, "baseline_version_mismatch", mismatch, [
        "the run keeps the version of the asset that it was bound to; a new version needs a decision of a human and a new run",
      ]);
      return "stop";
    }
    if (this.wallClockSpent(run)) {
      this.pause(
        run,
        null,
        "wall_clock_exhausted",
        `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
        [],
      );
      return "stop";
    }
    const dispatch = this.store.getLastDispatch(runId);
    if (!dispatch) return "stop";
    if (dispatch.status === "prepared") {
      if (dispatch.ownerEpoch !== this.store.epoch) {
        // The dispatch belongs to an owner that is not this one: the
        // host may not send it. It needs a reconciliation.
        this.markUnknown(run, dispatch, "owner_changed_before_send");
        return "stop";
      }
      return this.sendDispatch(run, dispatch);
    }
    if (dispatch.status === "claimed") {
      // The claim is on disk and the send may have reached the session.
      this.markUnknown(run, dispatch, "claim_not_finished");
      return "stop";
    }
    if (dispatch.status === "sent") return this.collectDispatch(run, dispatch);
    if (dispatch.status === "completed") {
      // The dispatch ended and the run has no next step on disk: the
      // local step is rebuilt from the stored intent or report.
      const rebuilt = this.planNext(run, dispatch);
      return rebuilt ? "progress" : "idle";
    }
    return "stop";
  }

  /**
   * Send one dispatch.
   *
   * The claim comes first: the dispatch is marked as "may have been sent"
   * in the authority of the run before the host talks to the session. A
   * crash after the claim never turns the dispatch back into a first
   * attempt, and a second caller cannot claim the same dispatch.
   */
  private async sendDispatch(run: RunRecord, dispatch: DispatchRecord): Promise<"progress" | "stop"> {
    if (this.wallClockSpent(run)) {
      this.pause(
        run,
        dispatch,
        "wall_clock_exhausted",
        `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
        [],
      );
      return "stop";
    }
    const body = this.store.getDispatchBody(dispatch.dispatchId);
    if (body === null) {
      this.markUnknown(run, dispatch, "body_missing");
      return "stop";
    }
    const claimed = this.store.claimDispatch(dispatch.dispatchId);
    if (!claimed) {
      const current = this.store.getDispatch(dispatch.dispatchId);
      if (current && current.status === "prepared" && current.ownerEpoch !== this.store.epoch) {
        this.markUnknown(run, current, "owner_changed_before_send");
      }
      return "stop";
    }
    const result = await withDeadlineAt(
      (signal) =>
        this.port.send({
          sessionId: dispatch.targetSessionId,
          messageKey: dispatch.messageKey,
          dispatchId: dispatch.dispatchId,
          text: body,
          signal,
        }),
      this.budget(run),
    );
    if (!result.ok) {
      if (result.timedOut) {
        if (result.reason === "run_deadline") {
          // The round had no time left: the message was never sent. The
          // dispatch is not sent again; a human has to look at it.
          this.markUnknown(
            run,
            dispatch,
            "deadline_exceeded",
            `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
          );
        } else {
          // The session may have taken the message: the dispatch stays
          // unknown and is never sent again.
          this.markUnknown(run, dispatch, "send_timeout");
        }
      } else {
        // The fault was reported by the instance of the round (the port
        // talks to the local instance and to nothing else), so it is
        // classified as an instance-side fault: the status code travels
        // with the reading and lands in the evidence.
        const failure = classifyModelFailure(result.error, { origin: "instance" });
        this.store.appendEvent(run.runId, "model.failure", { dispatch_id: dispatch.dispatchId, message_key: dispatch.messageKey, ...failure });
        this.markUnknown(run, dispatch, failure.category === "unknown" ? "send_failed" : `model_${failure.category}`, failure.description);
      }
      return "stop";
    }
    if (this.store.currentOwnerEpoch() !== this.store.epoch) {
      // The answer belongs to an owner that is not this one anymore.
      return "stop";
    }
    const ack = typeof result.value?.ackId === "string" ? result.value.ackId : null;
    if (ack !== dispatch.messageKey) {
      this.markUnknown(run, dispatch, "ack_mismatch", ack ?? "");
      return "stop";
    }
    const remaining = run.budgetTotal - run.budgetConsumed - run.budgetReserved;
    if (remaining <= 2 && !this.store.listEvents(run.runId).some(e => e.kind === "budget.warning" && e.detail["total"] === run.budgetTotal)) {
      this.store.appendEvent(run.runId, "budget.warning", { total: run.budgetTotal, consumed: run.budgetConsumed,
        reserved: run.budgetReserved, remaining, completed_reports: this.store.listReports(run.runId).length,
        completed_report_ids: this.store.listReports(run.runId).map(r => r.reportId),
        pending_dispatch_ids: this.store.listOpenDispatches(run.runId).map(d => d.dispatchId),
        choices: ["append_with_explicit_grant", "reduce_scope", "wait", "stop"],
        additional_dispatches_estimate: null, cost_estimate: null,
        next_action: "approaching limit; retain outputs and request an explicit bounded owner grant; no automatic extension" });
    }
    this.store.updateDispatch(dispatch.dispatchId, { status: "sent" });
    this.store.appendEvent(run.runId, "dispatch.sent", {
      dispatch_id: dispatch.dispatchId,
      message_key: dispatch.messageKey,
      target_role: dispatch.targetRole,
    });
    return "progress";
  }

  private async collectDispatch(
    run: RunRecord,
    dispatch: DispatchRecord,
  ): Promise<"progress" | "waiting" | "idle" | "stop"> {
    const attribution = await this.attribute(run, dispatch);
    if (attribution.kind === "waiting") {
      this.store.appendEvent(run.runId, "dispatch.waiting", {
        dispatch_id: dispatch.dispatchId,
        reason: attribution.reason,
      });
      return "waiting";
    }
    if (attribution.kind === "unknown") {
      if (attribution.reason === "deadline_exceeded") {
        // The result came too late. It is an observation: the run waits
        // for a human and the message key stays what it was.
        this.store.appendEvent(run.runId, "dispatch.late_observation", {
          dispatch_id: dispatch.dispatchId,
          reason: attribution.reason,
          detail: attribution.detail,
        });
        this.pause(
          run,
          dispatch,
          "wall_clock_exhausted",
          `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
          [attribution.detail],
        );
        return "stop";
      }
      this.markUnknown(run, dispatch, attribution.reason, attribution.detail, {
        attempts: attribution.attempts ?? 1,
      });
      this.pauseOnReadFailure(run, dispatch, attribution);
      return "stop";
    }
    if (attribution.kind === "blocked") {
      if (attribution.reason.startsWith("model_")) this.store.appendEvent(run.runId, "model.failure", {
        dispatch_id: dispatch.dispatchId, message_key: dispatch.messageKey, reason: attribution.reason,
        description: attribution.detail, retry_at: null,
      });
      // A fault of the world outside the round is not a terminal failure:
      // the round may go on where it stopped. The dispatch is closed and
      // the run is paused all the same, so that the next round continues
      // THIS round instead of opening a new one.
      if (attribution.terminalFailure === true || attribution.resumable === true) this.store.commitPause(this.pauseRecord(run, dispatch, attribution.reason, attribution.detail, attribution.evidence), this.guard(run), dispatch.dispatchId);
      else this.pause(run, dispatch, attribution.reason, attribution.detail, attribution.evidence);
      return "stop";
    }
    // The progress notifications of the dispatch are written down before
    // anything else: they are a fact of what the role said, and they cost
    // no dispatch, no budget and no call of the Orchestrator.
    const notifications = this.recordProgressNotifications(run, dispatch, attribution);
    // The trigger of the checkpoint of this dispatch is decided here: a
    // compaction enters **only** by the explicit declaration of the role.
    // The checkpoint is written before the acknowledgements are read: a
    // role that takes over may write its acknowledgements in the same turn
    // in which it declares the compaction, and the host recognises an
    // acknowledgement only when the checkpoint it names is on the disk.
    this.writeCheckpointOfDispatch(run, dispatch, notifications);
    // The acknowledgements of a handover are read out of the same outputs:
    // they are a fact of what the role said as well, and they cost nothing
    // either.
    this.recordHandoffAcks(run, dispatch, [
      ...attribution.intermediates,
      attribution.message,
    ]);
    if (this.wallClockSpent(run)) {
      // The answer is complete, but the run ran out of its time while it
      // was read. The answer is an observation and not a decision.
      this.store.appendEvent(run.runId, "dispatch.late_observation", {
        dispatch_id: dispatch.dispatchId,
        message_id: attribution.message.id,
        reason: "deadline_exceeded",
      });
      this.pause(
        run,
        dispatch,
        "wall_clock_exhausted",
        `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
        [`the answer ${attribution.message.id} was not applied`],
      );
      return "stop";
    }
    if (dispatch.targetRole === "orchestrator") {
      return this.handleIntent(run, dispatch, attribution.message.text);
    }
    return this.handleReport(run, dispatch, attribution.message.text);
  }

  /**
   * The attribution of the output of one dispatch, under its deadline. */
  private async attribute(run: RunRecord, dispatch: DispatchRecord) {
    const body = this.store.getDispatchBody(dispatch.dispatchId);
    return attributeOutput(this.port, {
      sessionId: dispatch.targetSessionId,
      messageKey: dispatch.messageKey,
      role: dispatch.targetRole,
      dispatchId: dispatch.dispatchId,
      timeoutMs: run.policy.requestTimeoutMs,
      deadlineAt: Date.parse(run.deadlineAt),
      now: this.clock,
      // The host knows what it sent: the input of the session has to be
      // exactly this body.
      expectedBody: body ?? "",
      runId: run.runId,
      taskRef: run.taskRef,
    });
  }

  /**
   * Record the progress notifications of one dispatch.
   *
   * A progress notification is the third kind of message of a role: it is
   * neither a delivery nor a request for a pause. The host writes **one**
   * event for it and nothing else:
   *
   * - no dispatch is prepared, so the budget of the run does not move and
   *   the Orchestrator is not called;
   * - the same notification (the same dispatch and the same message) is
   *   written **once**, even when the host reads the output of the dispatch
   *   again.
   *
   * The recognition itself is a pure function of the outputs of the
   * dispatch: this method only writes down what that function found.
   */
  private recordProgressNotifications(
    run: RunRecord,
    dispatch: DispatchRecord,
    attribution: {
      readonly intermediates: readonly PortMessage[];
      readonly message: PortMessage;
    },
  ): readonly ProgressNotification[] {
    const notifications = progressNotificationsOf(
      [...attribution.intermediates, attribution.message],
      {
        role: dispatch.targetRole,
        dispatchId: dispatch.dispatchId,
        runId: run.runId,
        taskRef: run.taskRef,
      },
    );
    if (notifications.length === 0) return notifications;
    const written = new Set<string>();
    for (const event of this.store.listEvents(run.runId)) {
      if (event.kind !== "progress.notified") continue;
      written.add(
        `${String(event.detail["dispatch_id"])}\u0000${String(event.detail["message_id"])}`,
      );
    }
    for (const notification of notifications) {
      const key = `${notification.dispatchId}\u0000${notification.messageId}`;
      if (written.has(key)) continue;
      written.add(key);
      this.store.appendEvent(run.runId, "progress.notified", {
        role: notification.role,
        dispatch_id: notification.dispatchId,
        message_id: notification.messageId,
        channel: "progress",
        summary: notification.summary,
        ...(notification.checkpoint === undefined ? {} : { checkpoint: notification.checkpoint }),
      });
    }
    return notifications;
  }

  /**
   * Write the acknowledgements of a handover that the role wrote down.
   *
   * A role that takes over writes one `handoff_ack` object per item of the
   * checklist of the checkpoint. The host writes **one** event for every
   * acknowledgement it accepts and it accepts one only when it can be tied
   * to a checkpoint of this run:
   *
   * - the checkpoint has to be in the ledger of the run;
   * - the item has to be one of the items of the checklist of that
   *   checkpoint;
   * - the same checkpoint and the same item are written **once**, even when
   *   the host reads the output of the dispatch again.
   *
   * An acknowledgement that names a checkpoint that does not exist is not
   * written down at all: the host does not make a checkpoint up.
   */
  private recordHandoffAcks(
    run: RunRecord,
    dispatch: DispatchRecord,
    outputs: readonly PortMessage[],
  ): void {
    const acks = handoffAcksOf(outputs.map((output) => output.text));
    if (acks.length === 0) return;
    const written = new Set<string>();
    for (const event of this.store.listEvents(run.runId)) {
      if (event.kind !== "handoff.acknowledged") continue;
      written.add(
        `${String(event.detail["checkpoint_id"])}\u0000${String(event.detail["item_id"])}`,
      );
    }
    for (const ack of acks) {
      const record = this.store.getCheckpoint(ack.checkpoint_id);
      if (!record || record.run_id !== run.runId) continue;
      const pack = handoffPackOf(this.checkpointOf(record));
      if (!pack.checklist.some((item) => item.id === ack.item_id)) continue;
      const key = `${ack.checkpoint_id}\u0000${ack.item_id}`;
      if (written.has(key)) continue;
      written.add(key);
      this.store.appendEvent(run.runId, "handoff.acknowledged", {
        checkpoint_id: ack.checkpoint_id,
        item_id: ack.item_id,
        role: dispatch.targetRole,
        ok: ack.ok,
      });
    }
  }

  /**
   * Write the checkpoint of a dispatch, when its trigger was decided.
   *
   * The trigger is decided by a **pure** function of the observations of the
   * dispatch:
   *
   * - a compaction enters **only** by the explicit declaration of the role:
   *   the role wrote a `checkpoint` field in one of its progress
   *   notifications;
   * - a model switch and the end of a session are **never** inferred: the
   *   port says nothing about them, and the host does not guess;
   * - a fault enters when the outcome of the dispatch is not known.
   *
   * Two observations at the same time are an ambiguity and the host fails
   * closed: no checkpoint is written and the ambiguity is recorded as an
   * observation.
   */
  private writeCheckpointOfDispatch(
    run: RunRecord,
    dispatch: DispatchRecord,
    notifications: readonly ProgressNotification[],
  ): void {
    const decision = decideTrigger({
      compaction_declared: notifications.some((entry) => entry.checkpoint !== undefined),
      model_switched: false,
      session_ended: false,
      faulted: false,
    });
    if (decision.kind === "none") return;
    if (decision.kind === "ambiguous") {
      this.store.appendEvent(run.runId, "checkpoint.ambiguous", {
        dispatch_id: dispatch.dispatchId,
        triggers: [...decision.triggers],
      });
      return;
    }
    this.writeCheckpoint(run, dispatch, decision.trigger);
  }

  /**
   * Write the checkpoint of a run, its row and its event.
   *
   * The write is idempotent: the id of the checkpoint is decided by the run,
   * the dispatch and the trigger, so a host that settles the same dispatch
   * twice writes one row and one event and not two of them.
   *
   * The checkpoint costs **nothing**: it prepares no dispatch, it reserves
   * no budget and it calls nobody.
   */
  private writeCheckpoint(
    run: RunRecord,
    dispatch: DispatchRecord | null,
    trigger: CheckpointTrigger,
  ): void {
    const dispatchId = dispatch?.dispatchId ?? null;
    const checkpointId = checkpointIdOf(run.runId, dispatchId, trigger);
    const built = buildCheckpoint({
      checkpoint_id: checkpointId,
      run_id: run.runId,
      dispatch_id: dispatchId,
      role: dispatch?.targetRole ?? "orchestrator",
      created_at: this.now(),
      trigger,
      task_ref: run.taskRef,
      rules_digest: run.baselineSha256,
      code_version: run.baselineVersion,
      done: this.doneOf(run),
      open: this.openOf(run),
      blocked: this.blockedOf(run),
      unknown: this.unknownOf(run),
      artifacts: this.artifactsOf(run),
    });
    if (!built.ok) {
      // The checkpoint is refused and nothing is written: the host does not
      // guess a value of its own for a field that is missing.
      this.store.appendEvent(run.runId, "checkpoint.refused", {
        dispatch_id: dispatchId,
        trigger,
        problems: [...built.problems],
      });
      return;
    }
    this.store.commitCheckpoint({
      checkpointId: built.checkpoint.checkpoint_id,
      runId: built.checkpoint.run_id,
      dispatchId: built.checkpoint.dispatch_id,
      role: built.checkpoint.role,
      trigger: built.checkpoint.trigger,
      digest: built.checkpoint.digest,
      createdAt: built.checkpoint.created_at,
      body: built.checkpoint,
    });
  }

  /** The work that is done: the reports the host accepted. */
  private doneOf(run: RunRecord): string[] {
    return this.store
      .listReports(run.runId)
      .map((report) => `${report.role}:${report.reportId}`);
  }

  /** The work that is open: the dispatches that did not end. */
  private openOf(run: RunRecord): string[] {
    return this.store
      .listOpenDispatches(run.runId)
      .filter((dispatch) => dispatch.status !== "unknown")
      .map((dispatch) => dispatch.dispatchId);
  }

  /** The reason the run cannot go on, when it cannot. */
  private blockedOf(run: RunRecord): string | null {
    const pauses = this.store.listPauses(run.runId);
    if (pauses.length === 0) return null;
    return pauses[pauses.length - 1]!.reason;
  }

  /** The dispatches whose outcome the host does not know. */
  private unknownOf(run: RunRecord): string[] {
    return this.store
      .listOpenDispatches(run.runId)
      .filter((dispatch) => dispatch.status === "unknown")
      .map((dispatch) => dispatch.dispatchId);
  }

  /**
   * The artifacts that were delivered.
   *
   * Only an artifact that carries a digest of 64 hexadecimal characters is
   * an artifact of a checkpoint: a path without a digest says where a file
   * is but not what its bytes are.
   */
  private artifactsOf(run: RunRecord): { readonly path: string; readonly sha256: string }[] {
    const artifacts: { readonly path: string; readonly sha256: string }[] = [];
    for (const report of this.store.listReports(run.runId)) {
      const list = report.body["artifacts"];
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
        const artifact = entry as Record<string, unknown>;
        const path = artifact["path"];
        const digest = artifact["digest"];
        if (typeof path !== "string" || path === "") continue;
        if (typeof digest !== "string" || !isSha256(digest)) continue;
        artifacts.push({ path, sha256: digest });
      }
    }
    return artifacts;
  }

  /** The checkpoint of a row of the ledger, as the object of the contract. */
  private checkpointOf(record: CheckpointRecord): Checkpoint {
    return record.body as unknown as Checkpoint;
  }

  /**
   * The handover pack of one checkpoint.
   *
   * The pack is read out of the ledger and it is a pure function of the
   * checkpoint: it adds no fact of its own.
   */
  handoffPack(checkpointId: string): HandoffPack | null {
    const record = this.store.getCheckpoint(checkpointId);
    if (!record) return null;
    return handoffPackOf(this.checkpointOf(record));
  }

  /**
   * Whether every item of the checklist of a checkpoint was checked.
   *
   * The judgement reads the acknowledgements of the run: every item of the
   * checklist needs one acknowledgement with `ok = true`. A missing item
   * means that the handover was **not** checked, and the host does not
   * guess and does not judge for the role.
   */
  handoffAcknowledged(checkpointId: string): boolean {
    const record = this.store.getCheckpoint(checkpointId);
    if (!record) return false;
    const pack = handoffPackOf(this.checkpointOf(record));
    const acks: HandoffAck[] = [];
    for (const event of this.store.listEvents(record.run_id)) {
      if (event.kind !== "handoff.acknowledged") continue;
      const checkpoint = String(event.detail["checkpoint_id"]);
      if (checkpoint !== checkpointId) continue;
      const item = String(event.detail["item_id"]);
      const ok = event.detail["ok"];
      if (typeof item !== "string" || item === "") continue;
      acks.push({ checkpoint_id: checkpoint, item_id: item, ok: ok === true });
    }
    return allAcknowledged(checkpointId, pack.checklist, acks);
  }

  private handleIntent(
    run: RunRecord,
    dispatch: DispatchRecord,
    body: string,
  ): "progress" | "stop" {
    // The guard of the binding, the one of every entry that may settle an
    // answer. A decision is never accepted under rules that the run never
    // received, whatever entry brought it here.
    const mismatch = this.baselineMismatch(run);
    if (mismatch !== null) {
      this.pause(run, dispatch, "baseline_version_mismatch", mismatch, [
        "the decision of the Orchestrator is not applied under rules that the run never received",
      ]);
      return "stop";
    }
    const parsed = parseIntent(body, this.registry);
    if (!parsed.ok) {
      return this.requestRepair(
        run,
        dispatch,
        "invalid_intent",
        `the Orchestrator did not answer with an intent: ${describeViolations(parsed.violations)}`,
        parsed.dropped ?? [],
        { rejectedBody: body },
      );
    }
    const required = this.requiredReportsOf(dispatch);
    const intent = this.normalizedIntent(run, dispatch, parsed.value, required);
    // The refusals that are about the meaning of the decision come first.
    // A proposal outside the grant is refused as a whole before any worker
    // runs it. Morgan may correct the proposal, never the grant. Missing
    // report identities and invalid stages keep their own guards.
    const targetRole = intent.target_role;
    // The files of the boundary are refused before the other problems of
    // the scope: a file that no role may write is refused with its own
    // reason, and not with the reason of a path that is outside the grant.
    const authorizationProblems = targetRole
      ? authorizationFileProblems(intent.files ?? [])
      : [];
    const scopeProblems = [
      ...authorizationProblems,
      ...(targetRole ? readReferenceProblems(run.policy, targetRole, intent.read_files ?? []) : []),
      ...(targetRole && run.policy.roleWrites ? checkScopeSubset("files", intent.files ?? [], run.policy.roleWrites[targetRole] ?? []) : []),
      ...(targetRole && run.policy.roleCommands ? checkScopeSubset("commands", intent.commands ?? [], run.policy.roleCommands[targetRole] ?? []) : []),
      ...checkScopeSubset("files", intent.files ?? [], run.policy.files),
      ...checkScopeSubset("commands", intent.commands ?? [], run.policy.commands),
      ...checkScopeSubset("network", intent.network ?? [], run.policy.network),
    ];
    if (scopeProblems.length > 0) {
      // Correct a read/write mix-up without widening either permission.
      const readOnlyReview = targetRole === "guardian" && run.policy.roleWrites?.guardian?.length === 0
        && (intent.files?.length ?? 0) > 0
        && authorizationProblems.length === 0
        && readReferenceProblems(run.policy, "guardian", intent.files ?? []).length === 0
        && checkScopeSubset("commands", intent.commands ?? [], run.policy.roleCommands?.guardian ?? run.policy.commands).length === 0
        && checkScopeSubset("network", intent.network ?? [], run.policy.network).length === 0
        && readReferenceProblems(run.policy, "guardian", intent.read_files ?? []).length === 0;
      if (readOnlyReview) return this.requestRepair(run, dispatch, "invalid_intent",
        "Claire本轮只读复核：files仅申请写入，必须为[]；把待审源码放入read_files，使用原有读权限。只纠正派工，不重做已交付工作，不扩大命令或写面。",
        [], { rejectedBody: body, repairClass: "meaning" });
      // This is a proposal, not a tool execution. Reject it before any
      // worker receives it, then let Morgan correct it within the SAME
      // policy and bounded repair budget. Never silently trim or grant it.
      // The boundary of the permissions is not relaxed by the machine: the
      // list of the owner says that the machine never relaxes it, and the
      // correction stays inside the grant the owner wrote down.
      this.consultSelfDecision(run, {
        kind: "isolation_boundary_relaxation",
        conditionsHold: false,
        action:
          "the machine refuses the proposal, relaxes no boundary, and asks the role to correct it inside the same grant",
        stoppedAt: `the run ${run.runId} refuses a proposal that leaves the grant`,
        question: "may the boundary of the permissions of this round be widened?",
      });
      return this.requestRepair(run, dispatch, "policy_violation",
        `派工申请未执行。请在原授权内修改申请，不重复已有工作、不扩大权限；无法完成则 decision=pause 说明需要的决定。拒绝原因：${describePolicy(scopeProblems)}`,
        [],
        {
          rejectedBody: body,
          ...(targetRole === "builder" || targetRole === "guardian"
            ? { checklistRole: targetRole }
            : {}),
        });
    }
    if (intent.decision === "dispatch" && intent.knowledge_refs !== undefined) {
      // A fact that the run may not use is a mistake of the shape of the
      // answer and not a decision that leaves the scope. The host knows
      // the facts that may be named, so it asks the Orchestrator for its
      // answer again and the run goes on. The refusal of the meaning of
      // an answer still pauses the run.
      try { this.factViewsOf(run, intent.knowledge_refs); }
      catch {
        const failure = this.knowledgeReferenceFailure(run, intent.knowledge_refs);
        this.store.appendEvent(run.runId, "model.failure", {
          dispatch_id: dispatch.dispatchId,
          message_key: dispatch.messageKey,
          ...failure,
        });
        return this.requestRepair(run, dispatch, "knowledge_reference_invalid", failure.description,
          [], { rejectedBody: body });
      }
    }
    const stale = this.findStaleReports(run, intent);
    if (stale.length > 0) {
      this.pause(run, dispatch, "stale_reference", stale.join("; "), []);
      return "stop";
    }
    if (intent.decision === "dispatch") {
      const refusal = this.checkStage(run, intent);
      if (refusal !== null) {
        if (refusal.reason === "rework_exhausted") {
          // The round may not pay for one more rework: the run waits for
          // a human, and the ledger says why.
          this.store.appendEvent(run.runId, "rework.exhausted", {
            dispatch_id: dispatch.dispatchId,
            target_role: intent.target_role ?? null,
            rounds_used: this.reworkRoundsOf(run).length,
            max_rounds: MAX_REWORK_ROUNDS,
            detail: refusal.detail,
          });
        }
        this.pause(run, dispatch, refusal.reason, refusal.detail, [], refusal.nextSteps);
        return "stop";
      }
    }
    // The refusals that are about the form of the answer come after them.
    // An answer that does not carry what its contract asks for is not a
    // decision: the host asks the Orchestrator for the answer again, and
    // the run goes on.
    const problems = checkIntent(intent, {
      runId: run.runId,
      taskRef: run.taskRef,
      requirePriorReports: required.length > 0,
    });
    const cited = new Set(intent.prior_reports ?? []);
    for (const reportId of required) {
      if (!cited.has(reportId)) {
        problems.push(`the decision does not name the report ${reportId} that the host asked for`);
      }
    }
    if (problems.length > 0) {
      return this.requestRepair(run, dispatch, "invalid_intent", problems.join("; "), [], { rejectedBody: body });
    }
    if (this.wallClockSpent(run)) {
      this.pause(
        run,
        dispatch,
        "wall_clock_exhausted",
        `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
        [`the decision ${intent.decision} was not applied`],
      );
      return "stop";
    }

    const intentId = newId("int");
    const transition = this.transitionOfIntent(run, dispatch, intent, intentId);
    if (transition === null) {
      this.pause(
        run,
        dispatch,
        "invalid_intent",
        `the decision ${intent.decision} has no next step that the host may write`,
        [],
      );
      return "stop";
    }
    try {
      // The intent, the end of the dispatch, the settlement of the budget
      // and the next step of the run are one transaction. The fact that the
      // run sent the Builder back to its work belongs to the same
      // transaction: a crash between the two writes may not lose it.
      this.store.commitIntent({
        runId: run.runId,
        dispatchId: dispatch.dispatchId,
        intentId,
        intent,
        transition,
        guard: this.guard(run),
        events: [
          () => this.reworkEventOf(run, transition, intent.prior_reports ?? []),
        ],
      });
    } catch (error) {
      if (isWorkLoopError(error) && error.code === "DEADLINE_EXCEEDED") {
        this.pause(
          run,
          dispatch,
          "wall_clock_exhausted",
          `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
          [error.message],
        );
        return "stop";
      }
      throw error;
    }
    return "progress";
  }

  /**
   * The intent with the facts of the host written back into it.
   *
   * The host knows the run, the task and the version of the contract; the
   * Orchestrator copies them from the envelope of the host. When it copies
   * one of them wrong, the host writes the truth back and records what it
   * changed. The decision itself is never touched.
   *
   * The reports the decision is based on are a fact of the host as well:
   * the host delivered them and named them in `required_reports`. A
   * decision that names none of them is completed by the host, and the run
   * records the citation the host wrote.
   */
  private normalizedIntent(
    run: RunRecord,
    dispatch: DispatchRecord,
    intent: IntentDocument,
    required: readonly string[],
  ): IntentDocument {
    const intentSchema = this.registry.load(INTENT_SCHEMA_NAME);
    const normalized = normalizeIntent(
      intent,
      { runId: run.runId, taskRef: run.taskRef },
      answerSchemaVersion(intentSchema),
      answerSchemaVersions(intentSchema),
    );
    const changed: Record<string, ChangedField> = { ...normalized.changed };
    const value = normalized.value as unknown as Record<string, unknown>;
    const cited = value["prior_reports"];
    const names = Array.isArray(cited)
      ? cited.filter((entry): entry is string => typeof entry === "string")
      : [];
    if (names.length === 0 && required.length > 0) {
      changed["prior_reports"] = { was: cited ?? null, now: [...required] };
      value["prior_reports"] = [...required];
    }
    this.recordNormalization(run, dispatch, [], changed);
    return value as unknown as IntentDocument;
  }

  /**
   * Write down what the host changed in the answer of a role.
   *
   * The run has to say what the host did to the answer of a role: a field
   * that was dropped and a field that was written back are both facts of
   * the run, not of the role.
   */
  private recordNormalization(
    run: RunRecord,
    dispatch: DispatchRecord,
    dropped: readonly string[],
    changed: Readonly<Record<string, ChangedField>>,
  ): void {
    if (dropped.length === 0 && Object.keys(changed).length === 0) return;
    const fields: Record<string, { readonly was: unknown; readonly now: unknown }> = {};
    for (const [field, entry] of Object.entries(changed)) {
      fields[field] = { was: entry.was ?? null, now: entry.now ?? null };
    }
    this.store.appendEvent(run.runId, "answer.normalized", {
      dispatch_id: dispatch.dispatchId,
      role: dispatch.targetRole,
      dropped: [...dropped],
      changed: fields,
    });
  }

  /**
   * Ask a role to give its answer again.
   *
   * An answer that does not satisfy the form of the contract of the role is
   * not a decision: the host asks the same role for the answer again and
   * the run goes on. The host asks for the answer and not for the work
   * again: the note says so, and the note carries no judgment of the role.
   *
   * Scope proposals can be corrected before worker execution; correction
   * never grants the requested scope. Unknown execution results, invented
   * report identities and forbidden stage transitions are not this path.
   *
   * The repair costs one dispatch of the budget of the run, like any other
   * message. A role may ask for two repairs in one run; the third refusal
   * pauses the run as it did before, so that a run cannot ask forever.
   *
   * The **shape** of an answer and the **meaning** of an answer are
   * counted apart (the reading of the round of 2026-12-05): a form that is
   * wrong has its own allowance of one repair, and it does not take the
   * allowance of a request that left the scope. A pure form that is wrong
   * may not push a real violation out of the round.
   *
   * The **contract** envelope is the first message of a run, and it is the
   * one message of the host that carries no answer of a role. It is asked
   * for again like every other message: the host sends the same contract
   * with a new id of a dispatch and with the note that says what the host
   * refused. A first answer that does not fit the contract is a mistake of
   * the shape of the answer and not the end of the round.
   */
  private requestRepair(
    run: RunRecord,
    dispatch: DispatchRecord,
    reason: "invalid_intent" | "invalid_report" | "stale_reference" | "stage_violation" | "knowledge_reference_invalid" | "policy_violation",
    detail: string,
    dropped: readonly string[] = [],
    options: {
      /** The answer that was refused; the ledger keeps it. */
      readonly rejectedBody?: string;
      /** The role whose scope the note has to spell out. */
      readonly checklistRole?: "builder" | "guardian";
      /**
       * The class of this refusal, decided at the place of the refusal.
       *
       * The reason names the kind of the refusal, and most reasons name
       * one class only. The reason `invalid_intent` and `invalid_report`
       * cover both classes, so the place of the refusal decides.
       */
      readonly repairClass?: RepairClass;
    } = {},
  ): "progress" | "stop" {
    const repairClass = options.repairClass ?? repairClassOfReason(reason);
    const shapeReason = repairClass === "shape";
    const attempts = this.store
      .listEvents(run.runId)
      .filter(
        (event) =>
          event.kind === "answer.repair_requested" &&
          event.detail["role"] === dispatch.targetRole &&
          repairClassOfEvent(event.detail) === repairClass,
      ).length;
    const previous = this.store.getDispatchBody(dispatch.dispatchId);
    const envelope = previous ? decodeEnvelope(previous) : null;
    if (
      attempts >= (shapeReason ? MAX_SHAPE_REPAIRS_PER_ROLE : MAX_REPAIRS_PER_ROLE) ||
      envelope === null ||
      !this.budgetAllows(run, 1) ||
      this.wallClockSpent(run)
    ) {
      this.pause(
        run,
        dispatch,
        reason,
        detail,
        [
          ...this.selfDecisionEvidence(),
          ...(options.rejectedBody === undefined || options.rejectedBody === ""
            ? []
            : [`the answer that was refused: ${redactedExcerpt(options.rejectedBody)}`]),
        ],
      );
      return "stop";
    }
    const dispatchId = newId("dsp");
    // The Orchestrator needs the reading of the stage on **every** message
    // it receives: the message that asks for its answer again is the one
    // on which it decides whether to send the Builder or the Guardian. The
    // reading travels in the `note` of the contract envelope, whose task
    // input is the text of the human and may not carry it, and in the task
    // input of the control envelope.
    const stageReading =
      envelope.kind === "contract" ? this.stageNoteOf(run) : "";
    const note = this.repairNote(
      run,
      dispatch,
      dispatchId,
      detail,
      dropped,
      stageReading.length > 0 ? MAX_NOTE_LENGTH - stageReading.length - 1 : MAX_NOTE_LENGTH,
      { ...options, shapeReason },
    );
    let next: HostEnvelope;
    if (envelope.kind === "assignment") {
      next = { ...envelope, dispatch_id: dispatchId, note };
    } else if (envelope.kind === "control") {
      next = { ...envelope, note };
    } else {
      // The contract envelope is the first message of a run: the host
      // asks the Orchestrator for its first answer again, and it sends the
      // same contract with a note that says what the host refused. The
      // kind of the message stays `contract` and no field of the contract
      // of the envelopes is new: the id of the dispatch and the note are
      // declared at the top level of that contract.
      next = {
        ...envelope,
        dispatch_id: dispatchId,
        note: `${note}\n${stageReading}`,
      } as CorrectedContractEnvelope;
    }
    // The repair is a round of its own: the task input of the message says
    // so, and the material of the project rules is not delivered again to
    // a role that already has it.
    const role: WorkLoopRole =
      envelope.kind === "assignment" ? envelope.target_role : "orchestrator";
    let taskInput: string;
    if (envelope.kind === "assignment") {
      taskInput = this.taskInputOf(
        run,
        envelope.target_role,
        envelope.instruction,
        dispatchId,
        envelope.files,
        envelope.commands,
        envelope.reports,
      );
    } else if (envelope.kind === "control") {
      taskInput = this.taskInputFor(
        run,
        "orchestrator",
        "",
        envelope.reports,
        [],
        this.stageNoteOf(run),
      );
    } else {
      // The contract keeps the task of the human as it was written: the
      // host transmits it and never writes a task of a role.
      taskInput = envelope.task_input;
    }
    next = {
      ...next,
      task_input: taskInput,
      role_profile: this.profileFor(run, role, envelope.role_profile),
    };
    const body = this.envelopeBody(next, run);
    // The attempt is over before the next one is written: one session has
    // one open dispatch at a time, and the budget of the attempt is spent
    // whether the answer was accepted or not.
    // The refusal of the host is written on the dispatch itself: the
    // fixed code of the reason, and nothing else. The output of the child
    // process is never copied into a reason: the code says what was
    // refused, and the event of the repair carries the detail.
    this.store.updateDispatch(dispatch.dispatchId, {
      status: "rejected",
      rejectReason: reason,
    });
    this.store.prepareDispatch({
      runId: run.runId,
      dispatchId,
      source: dispatch.source,
      targetRole: dispatch.targetRole,
      targetSessionId: dispatch.targetSessionId,
      messageKey: newId("msg"),
      body,
      budgetCost: 1,
    });
    this.store.appendEvent(run.runId, "answer.repair_requested", {
      dispatch_id: dispatch.dispatchId,
      repair_dispatch_id: dispatchId,
      role: dispatch.targetRole,
      attempt: attempts + 1,
      reason,
      detail,
      dropped: [...dropped],
      // The answer that was refused is kept in the ledger of the run, so
      // that nobody has to dig it out of the instance of a session later:
      // the reading of the round of 2026-12-05 had to do exactly that.
      repair_kind: shapeReason ? "shape" : "meaning",
      ...(options.rejectedBody === undefined || options.rejectedBody === ""
        ? {}
        : { rejected_body: redactedExcerpt(options.rejectedBody) }),
    });
    return "progress";
  }

  /**
   * The note that asks a role for its answer again.
   *
   * The note says what the host rejected, what the answer has to carry and
   * that the work is not to be done again. It carries no judgment of the
   * role: it is a note of the host about the form of the answer.
   *
   * The note is written for the version of the contract the role has to
   * answer with. A contract that declares the version 0.2.0 asks for fields
   * that the contract of the version 0.1.0 does not have, and a note that
   * forbids them would send the role into a repair that never ends: the
   * role would be told to write a report without the fields the contract
   * requires, and it would be refused again and again.
   *
   * The list of the fields is the one of `answer-shape.ts`: the same
   * generator that writes it into the first message of a role writes it
   * here, so that the two messages cannot disagree about the shape of an
   * answer.
   *
   * The repair that is about the **meaning** of an answer carries the
   * checklist of the scope as well: the role that asked for something
   * outside its scope gets the scope it may ask for, in the form a request
   * may take. The repair that is about the **shape** of an answer does not
   * carry it: a form that is wrong does not need the scope of a role.
   */
  private repairNote(
    run: RunRecord,
    dispatch: DispatchRecord,
    nextDispatchId: string,
    detail: string,
    dropped: readonly string[] = [],
    maxLength = MAX_NOTE_LENGTH,
    options: {
      readonly checklistRole?: "builder" | "guardian";
      readonly shapeReason?: boolean;
    } = {},
  ): string {
    const schema = this.registry.load(
      dispatch.targetRole === "orchestrator" ? INTENT_SCHEMA_NAME : REPORT_SCHEMA_NAME,
    );
    const reason = detail.length > 600 ? `${detail.slice(0, 600)}…` : detail;
    const required = this.requiredReportsOf(dispatch);
    const template = answerShapeTemplate({
      role: dispatch.targetRole,
      schema,
      runId: run.runId,
      taskRef: run.taskRef,
      ...(dispatch.targetRole === "orchestrator" ? {} : { dispatchId: nextDispatchId }),
      requiredReports: required,
    });
    const checklistRole =
      options.checklistRole ??
      (dispatch.targetRole === "orchestrator" ? undefined : dispatch.targetRole);
    const checklist =
      options.shapeReason === true || checklistRole === undefined
        ? []
        : [scopeChecklist(run.policy, checklistRole)];
    const note = [
      "【宿主：请只重新给出你的回答，不要重做已经完成的工作】",
      `宿主拒绝了你的上一条回答，原文：${reason}`,
      ...(dropped.length > 0
        ? [`你的回答里有契约之外的顶层字段：${dropped.join("、")}；请去掉它们。`]
        : []),
      template,
      // The checklist comes after the template on purpose: a note that is
      // cut in the middle keeps its tail, and the tail is where the scope
      // that the role may copy stands.
      ...checklist,
      ANSWER_SHAPE_REQUIREMENT,
    ].join("\n");
    return note.length <= maxLength ? note : truncateMiddle(note, maxLength);
  }

  /**
   * The next step of a run after the intent of the Orchestrator was
   * accepted.
   *
   * The step is one of three: the assignment of a role, the pause of the
   * Orchestrator, or the end of the run. A run whose budget does not pay
   * for the next dispatch pauses instead.
   */
  private transitionOfIntent(
    run: RunRecord,
    dispatch: DispatchRecord,
    intent: IntentDocument,
    intentId: string,
  ): RunTransition | null {
    if (intent.decision === "summarize") {
      const closure = this.checkClosure(run);
      if (!closure.ok) {
        // The run is not closed: the host does not write a completion.
        return {
          kind: "pause",
          pause: this.pauseRecord(
            run,
            dispatch,
            "closure_incomplete",
            closure.reason,
            [],
          ),
        };
      }
      // The closure of the round is the judgement of the machine: the
      // Builder delivered and the Guardian approved. It is **not** a human
      // acceptance, and the list of the owner says that the machine never
      // signs one: the judgement of the machine and the signature of the
      // owner are two different things and they never replace each other.
      this.consultSelfDecision(run, {
        kind: "human_acceptance_signature",
        conditionsHold: false,
        action:
          "the machine closes the round with its own judgement and does not sign a human acceptance",
        stoppedAt: `the run ${run.runId} is closed by the judgement of the machine`,
        question: "the round is closed by the machine: the human acceptance of the owner is still open.",
      });
      return {
        kind: "complete",
        reason: "the Builder delivered and the Guardian approved",
        detail: {
          intent_id: intentId,
          builder_report: closure.builderReport,
          guardian_report: closure.guardianReport,
        },
      };
    }
    if (intent.decision === "pause") {
      return { kind: "pause", pause: this.pauseRecordOfIntent(run, dispatch, intent) };
    }
    const target = intent.target_role as "builder" | "guardian";
    const session = this.sessionOfRole(run.runId, target);
    if (!session) {
      return null;
    }
    if (!this.budgetAllows(run, 1)) {
      return {
        kind: "pause",
        pause: this.pauseRecord(
          run,
          dispatch,
          this.selfDecisionPauseReason("budget_exhausted"),
          `the run ${run.runId} spent ${run.budgetConsumed + run.budgetReserved} of its ${run.budgetTotal} dispatches`,
          this.selfDecisionEvidence(),
        ),
      };
    }
    const dispatchId = newId("dsp");
    const handed = this.contentsOfReports(run.runId, intent.prior_reports ?? []);
    const assignment = this.envelopeBody(
      {
        schema_version: ENVELOPE_SCHEMA_VERSION,
        kind: "assignment",
        run_id: run.runId,
        task_ref: run.taskRef,
        dispatch_id: dispatchId,
        target_role: target,
        // The instruction travels as the Orchestrator wrote it. The host
        // does not rewrite it: the correction of the command list belongs
        // to the contract of the assignment, not to the text of a role.
        instruction: intent.instruction as string,
        files: intent.files ?? [],
        ...(intent.read_files ? { read_files: intent.read_files } : {}),
        commands: intent.commands ?? [],
        network: intent.network ?? [],
        prior_reports: intent.prior_reports ?? [],
        task_input: this.taskInputOf(
          run,
          target,
          intent.instruction as string,
          dispatchId,
          intent.files ?? [],
          intent.commands ?? [],
          handed,
        ),
        reports: handed,
        // The first message of the role carries the shape of its answer:
        // the role does not have to spend a repair of the round on a form
        // of the answer that nobody told it.
        note: this.shapeNoteOf(run, target, { dispatchId }),
        role_profile: this.profileFor(
          run,
          target,
          this.roleProfile(target, this.ruleViewsOf(run), this.factViewsOf(run, intent.knowledge_refs)),
        ),
      },
      run,
    );
    return {
      kind: "dispatch",
      dispatch: {
        runId: run.runId,
        dispatchId,
        source: "orchestrator",
        targetRole: target,
        targetSessionId: session,
        messageKey: newId("msg"),
        body: assignment,
        budgetCost: 1,
      },
    };
  }

  private handleReport(
    run: RunRecord,
    dispatch: DispatchRecord,
    body: string,
  ): "progress" | "idle" | "stop" {
    // The guard of the binding, the one of every entry that may settle an
    // answer. A report is never accepted under rules that the run never
    // received, whatever entry brought it here.
    const mismatch = this.baselineMismatch(run);
    if (mismatch !== null) {
      this.pause(run, dispatch, "baseline_version_mismatch", mismatch, [
        `the report of the ${dispatch.targetRole} is not accepted under rules that the run never received`,
      ]);
      return "stop";
    }
    const parsed = parseReport(body, this.registry);
    if (!parsed.ok) {
      return this.requestRepair(
        run,
        dispatch,
        "invalid_report",
        `the ${dispatch.targetRole} did not answer with a report: ${describeViolations(parsed.violations)}`,
        parsed.dropped ?? [],
        { rejectedBody: body },
      );
    }
    const reportContext = {
      runId: run.runId,
      dispatchId: dispatch.dispatchId,
      role: dispatch.targetRole,
      sessionId: dispatch.targetSessionId,
    };
    const reportSchema = this.registry.load(REPORT_SCHEMA_NAME);
    const normalized = normalizeReport(
      parsed.value,
      reportContext,
      answerSchemaVersion(reportSchema),
      answerSchemaVersions(reportSchema),
    );
    this.recordNormalization(run, dispatch, parsed.dropped ?? [], normalized.changed);
    const problems = checkReport(normalized.value, reportContext);
    if (problems.length > 0) {
      // A report that speaks for another role is refused as a whole: the
      // host does not ask a role again for an answer that is not its own.
      if (normalized.value.role !== reportContext.role) {
        this.pause(run, dispatch, "invalid_report", problems.join("; "), []);
        return "stop";
      }
      return this.requestRepair(run, dispatch, "invalid_report", problems.join("; "), [], { rejectedBody: body });
    }
    if (this.faults.failNextReportCommit === true) {
      // The host was asked to fail its own write: the output stays in the
      // session and the dispatch stays sent, so that the next attempt
      // writes the report once and not twice.
      this.faults.failNextReportCommit = false;
      this.store.appendEvent(run.runId, "report.commit_failed", {
        dispatch_id: dispatch.dispatchId,
        role: dispatch.targetRole,
      });
      return "idle";
    }
    if (this.wallClockSpent(run)) {
      this.pause(
        run,
        dispatch,
        "wall_clock_exhausted",
        `the run ${run.runId} reached its deadline at ${run.deadlineAt}`,
        ["the report was not applied"],
      );
      return "stop";
    }
    const reportId = newId("rpt");
    const report: ReportRecord = {
      reportId,
      runId: run.runId,
      dispatchId: dispatch.dispatchId,
      role: dispatch.targetRole,
      sessionId: dispatch.targetSessionId,
      body: normalized.value as unknown as Record<string, unknown>,
      createdAt: this.now(),
    };
    const transition = this.transitionOfReport(run, report);
    // The report, the end of the dispatch, the settlement of the budget
    // and the next control message are one transaction.
    this.store.commitReport({
      runId: run.runId,
      dispatchId: dispatch.dispatchId,
      report,
      transition,
      guard: this.guard(run),
    });
    this.recordCommandRequests(run, dispatch, normalized.value);
    this.recordReadingDestinations(run, dispatch, normalized.value);
    return "progress";
  }

  /**
   * Record the requests of the reviewer for the commands that are not on
   * the approved verification list.
   *
   * A request is recorded, never run and never granted: the event is the
   * place where the request reaches the owner, and the owner decides on it
   * by amending the grant of the round. The host writes no permission rule
   * out of a request, it runs nothing because of one, and it does not
   * treat the round as approved because of one: a request that is not
   * granted is a limitation of the review and it stays one.
   */
  private recordCommandRequests(
    run: RunRecord,
    dispatch: DispatchRecord,
    report: ReportDocument,
  ): void {
    const requests = report.command_requests ?? [];
    for (const request of requests) {
      this.store.appendEvent(run.runId, "role.command_requested", {
        dispatch_id: dispatch.dispatchId,
        role: dispatch.targetRole,
        command: request.command,
        purpose: request.purpose,
        ...(request.expected_outputs ? { expected_outputs: [...request.expected_outputs] } : {}),
      });
    }
    if (requests.length === 0) return;
    // A request for a command that is not on the approved list is a
    // request to accept a risk or a dependency exception. The machine
    // records the request and grants nothing: the acceptance of a risk
    // belongs to the owner, and the list of the owner says that the
    // machine never takes it.
    this.consultSelfDecision(run, {
      kind: "risk_or_dependency_exception",
      conditionsHold: false,
      action:
        "the machine records the requests of the role, grants no command, and does not accept any risk",
      stoppedAt: `the run ${run.runId} waits for the owner on ${requests.length} requested commands`,
      question: "may the commands that the role asked for run outside the approved list?",
    });
  }

  /**
   * Register where the readings of a role landed.
   *
   * The register is the ledger of the machine itself: the event is written
   * into the store of the run, and the host writes nothing into the
   * `.sop/` of a project. The ledger of the machine stays in the data root
   * of the machine, and a reading that is not written down is a reading
   * that nobody may check.
   *
   * The event says which field of the channel the reading came from, which
   * path it came from, whether that path was carried in the message, and
   * where the reading landed.
   */
  private recordReadingDestinations(
    run: RunRecord,
    dispatch: DispatchRecord,
    report: ReportDocument,
  ): void {
    const destinations = report.reading_destinations ?? [];
    if (destinations.length === 0) return;
    const channel = this.contractReadPathMapOf(run);
    for (const destination of destinations) {
      const field = fieldOfDestination(channel, destination.destination);
      this.store.appendEvent(run.runId, "role.contract_read", {
        dispatch_id: dispatch.dispatchId,
        role: dispatch.targetRole,
        field,
        path: field === null ? null : channel[field],
        inline:
          field === null
            ? false
            : !this.channelFieldIsReadable(run, dispatch.targetRole, field),
        destination: destination.destination,
        ...(destination.finding_id === "" ? {} : { finding_id: destination.finding_id }),
        ...(destination.note === undefined ? {} : { note: destination.note }),
      });
    }
  }

  /**
   * The next step of a run after the report of a role was accepted.
   *
   * The Orchestrator gets a control message that names the reports it has
   * to base its decision on. A run whose budget does not pay for that
   * message pauses instead.
   */
  private transitionOfReport(run: RunRecord, report: ReportRecord): RunTransition | null {
    const orchestrator = this.sessionOfRole(run.runId, "orchestrator");
    if (!orchestrator) return null;
    if (!this.budgetAllows(run, 1)) {
      return {
        kind: "pause",
        pause: this.pauseRecord(
          run,
          null,
          this.selfDecisionPauseReason("budget_exhausted"),
          `the run ${run.runId} spent ${run.budgetConsumed + run.budgetReserved} of its ${run.budgetTotal} dispatches`,
          this.selfDecisionEvidence(),
        ),
      };
    }
    const contents = this.reportContents(run, report);
    const body = this.envelopeBody(
      {
        schema_version: ENVELOPE_SCHEMA_VERSION,
        kind: "control",
        run_id: run.runId,
        task_ref: run.taskRef,
        task_input: this.taskInputFor(
          run,
          "orchestrator",
          "",
          contents,
          [],
          this.stageNoteOf(run),
        ),
        prior_reports: this.reportHistory(run, report),
        required_reports: this.requiredReports(run, report),
        reports: contents,
        // A control message carries no note: the shape of the answer
        // travels in the contract message and in the first message of
        // every dispatch, and the note of a control message is reserved
        // for the words of the owner.
        role_profile: this.profileFor(
          run,
          "orchestrator",
          this.roleProfile("orchestrator", this.ruleViewsOf(run)),
        ),
      },
      run,
    );
    return {
      kind: "dispatch",
      dispatch: {
        runId: run.runId,
        source: report.role,
        targetRole: "orchestrator",
        targetSessionId: orchestrator,
        messageKey: newId("msg"),
        body,
        budgetCost: 1,
      },
    };
  }

  /**
   * Write the next dispatch of a run whose last dispatch already ended.
   *
   * A crash between the end of a dispatch and the writing of the next one
   * leaves the run without a next step. The plan is rebuilt from the
   * stored intent or from the stored report; nothing is sent again.
   *
   * The rebuild covers the three decisions of the Orchestrator: the
   * assignment of a role, the pause of the run and the end of the run. A
   * rebuild that cannot decide leaves the run where it is; the advance
   * then says that the run cannot go on.
   */
  private planNext(run: RunRecord, dispatch: DispatchRecord): boolean {
    // A run that is over is not rebuilt: the state of a finished run is
    // final and no dispatch of it is written any more.
    if (run.state === "completed" || run.state === "failed") return false;
    if (this.store.listOpenDispatches(run.runId).length > 0) return false;
    const mismatch = this.baselineMismatch(run);
    if (mismatch !== null) {
      // The rules of this run are the rules of the version that the run
      // was bound to. Another asset does not take the place of that one
      // silently: the run waits for a decision of a human.
      this.pause(run, dispatch, "baseline_version_mismatch", mismatch, [
        "the run keeps the version of the asset that it was bound to; a new version needs a decision of a human and a new run",
      ]);
      return true;
    }
    if (dispatch.targetRole === "orchestrator") {
      const intent = this.store
        .listIntents(run.runId)
        .find((entry) => entry.dispatchId === dispatch.dispatchId);
      if (!intent) return false;
      const document = intent.body as unknown as IntentDocument;
      if (document.decision === "dispatch") {
        const target = document.target_role;
        if (!target) return false;
        const session = this.sessionOfRole(run.runId, target);
        if (!session) return false;
        if (!this.budgetAllows(run, 1)) {
          this.pause(
            run,
            dispatch,
            this.selfDecisionPauseReason("budget_exhausted"),
            `the run ${run.runId} spent ${run.budgetConsumed + run.budgetReserved} of its ${run.budgetTotal} dispatches`,
            this.selfDecisionEvidence(),
          );
          return true;
        }
        const dispatchId = newId("dsp");
        const handed = this.contentsOfReports(run.runId, document.prior_reports ?? []);
        const assignment = this.envelopeBody(
          {
            schema_version: ENVELOPE_SCHEMA_VERSION,
            kind: "assignment",
            run_id: run.runId,
            task_ref: run.taskRef,
            dispatch_id: dispatchId,
            target_role: target,
            // The instruction travels as the Orchestrator wrote it; see the
            // other dispatch of an assignment.
            instruction: document.instruction ?? "",
            files: document.files ?? [],
            ...(document.read_files ? { read_files: document.read_files } : {}),
            commands: document.commands ?? [],
            network: document.network ?? [],
            prior_reports: document.prior_reports ?? [],
            task_input: this.taskInputOf(
              run,
              target,
              document.instruction ?? "",
              dispatchId,
              document.files ?? [],
              document.commands ?? [],
              handed,
            ),
            reports: handed,
            // The first message of the role carries the shape of its answer;
            // see the other dispatch of an assignment.
            note: this.shapeNoteOf(run, target, { dispatchId }),
            role_profile: this.profileFor(
              run,
              target,
              this.roleProfile(target, this.ruleViewsOf(run), this.factViewsOf(run, document.knowledge_refs)),
            ),
          },
          run,
        );
        this.store.prepareDispatch({
          runId: run.runId,
          dispatchId,
          source: "orchestrator",
          targetRole: target,
          targetSessionId: session,
          messageKey: newId("msg"),
          body: assignment,
          budgetCost: 1,
        });
        // The rebuild of a rework says so in the ledger as well: the run
        // dispatched a rework, and a host that restarts does not lose that
        // fact.
        if (target === "builder") {
          const review = this.reworkReviewOf(run, document.prior_reports ?? []);
          if (review !== null) this.recordReworkDispatched(run, dispatchId, review);
        }
        return true;
      }
      if (document.decision === "summarize") {
        const closure = this.checkClosure(run);
        if (!closure.ok) {
          this.pause(run, dispatch, "closure_incomplete", closure.reason, []);
          return true;
        }
        // The closure of the round is the judgement of the machine, and
        // not a human acceptance: the two are registered apart and the
        // machine never signs one.
        this.consultSelfDecision(run, {
          kind: "human_acceptance_signature",
          conditionsHold: false,
          action:
            "the machine closes the round with its own judgement and does not sign a human acceptance",
          stoppedAt: `the run ${run.runId} is closed by the judgement of the machine`,
          question: "the round is closed by the machine: the human acceptance of the owner is still open.",
        });
        this.store.finishRun(
          run.runId,
          "completed",
          "the Builder delivered and the Guardian approved",
          {
            intent_id: dispatch.intentRef,
            builder_report: closure.builderReport,
            guardian_report: closure.guardianReport,
          },
        );
        return true;
      }
      if (document.decision === "pause") {
        const already = this.store
          .listPauses(run.runId)
          .some((entry) => entry.dispatchId === dispatch.dispatchId);
        if (already) return false;
        this.store.commitPause(this.pauseRecordOfIntent(run, dispatch, document));
        return true;
      }
      return false;
    }
    if (!dispatch.reportRef) return false;
    const report = this.store.getReport(dispatch.reportRef);
    if (!report) return false;
    const transition = this.transitionOfReport(run, report);
    if (transition === null) return false;
    if (transition.kind === "dispatch") {
      this.store.prepareDispatch(transition.dispatch);
      return true;
    }
    if (transition.kind === "pause") {
      this.store.commitPause(transition.pause);
      return true;
    }
    return false;
  }

  /**
   * The stage of the run: which role may the Orchestrator speak to.
   *
   * The Guardian reviews a delivery, so the Guardian may only be sent to
   * when there is a delivery that no Guardian looked at yet. The Builder
   * may only be sent to when there is no delivery that waits for a
   * review, or when a Guardian asked for a rework.
   *
   * The refusal says **which** rule the decision broke: a decision that
   * asks for a step the run may not take is a `stage_violation`, and a
   * decision that asks for a rework after the last rework of the round is
   * a `rework_exhausted`.
   */
  private checkStage(run: RunRecord, intent: IntentDocument): StageRefusal | null {
    const target = intent.target_role;
    if (target !== "builder" && target !== "guardian") return null;
    const reports = this.store.listReports(run.runId);
    const deliveries = reports.filter((report) => report.role === "builder");
    const reviews = reports.filter((report) => report.role === "guardian");
    if (target === "guardian") {
      if (deliveries.length === 0) {
        return {
          reason: "stage_violation",
          detail: "the Guardian may not be sent to before the Builder delivered something",
          nextSteps: [
            "the next dispatch of the run goes to the Builder: the Builder delivers first and the Guardian reviews what the Builder delivered",
            "a change that the Builder already made outside the run does not count as a delivery: the run needs a report of the Builder",
          ],
        };
      }
      const newest = deliveries[deliveries.length - 1]!;
      const reviewed = reviews.some((review) =>
        this.reviewedReports(review.dispatchId).includes(newest.reportId),
      );
      if (!reviewed) return null;
      return {
        reason: "stage_violation",
        detail: "the newest delivery was already reviewed; the run needs a new decision",
        nextSteps: [
          "the next step of the run is a decision and not another dispatch: the run closes the round or asks for another delivery",
          "the Guardian may not review the same delivery twice",
        ],
      };
    }
    // The Builder: a delivery that waits for a review may not be replaced
    // by another one without a review.
    const newest = deliveries[deliveries.length - 1];
    if (!newest) return null;
    const reviewed = reviews.some((review) =>
      this.reviewedReports(review.dispatchId).includes(newest.reportId),
    );
    if (!reviewed) {
      return {
        reason: "stage_violation",
        detail: "the newest delivery waits for a review; the Builder may not be sent to again before it",
        nextSteps: [
          "the next dispatch of the run goes to the Guardian: the Guardian reviews the delivery that waits for a review",
          "the Builder may not deliver a second time before the Guardian reviewed the first one",
        ],
      };
    }
    // The newest delivery was reviewed: the newest review of the Guardian
    // decides whether the Builder may be sent to again. A review that
    // found a defect asks for the Builder; a review that approved the
    // delivery asks for a decision of the run and not for another
    // delivery.
    const latest = reviews[reviews.length - 1];
    if (!latest) return null;
    if (!this.isReworkOutcome(latest)) {
      return {
        reason: "stage_violation",
        detail: `the newest review of the Guardian is ${String(latest.body["outcome"])}; the Builder may not be sent to again before a new decision`,
        nextSteps: [
          "the next step of the run is a decision and not another dispatch: the run closes the round when the review approved the delivery",
          "the Builder may not be sent to again after a review that found no defect",
        ],
      };
    }
    // The review asks for a rework: the round may pay for it as long as
    // the round has rework left.
    const spent = this.reworkRoundsOf(run).length;
    if (spent >= MAX_REWORK_ROUNDS) {
      return {
        reason: "rework_exhausted",
        detail: `the run ${run.runId} already spent ${spent} rework rounds of the ${MAX_REWORK_ROUNDS} it may spend; the Builder may not be sent to again for a rework`,
        nextSteps: [
          "the run has no rework round left: a human decides whether the round is closed as it is or whether a new round is opened with a new budget",
          "the Builder may not be sent to again for a rework in this round",
        ],
      };
    }
    return null;
  }

  /**
   * The host asks the rule of the stage whether it refuses.
   *
   * The question is the one the real round `meetus-004-r8` could not
   * answer: whether a decision that breaks the rule of the stage is
   * refused may not depend on the order the Orchestrator chooses. The
   * host therefore asks the rule itself, once, at the start of the run:
   * a decision that sends the Guardian before the Builder delivered
   * anything is refused, and the verdict is written into the ledger of
   * the run as the event `stage.refusal_probe`.
   *
   * The probe asks the **same** check that refuses an illegal dispatch
   * (`checkStage`), so that there is one rule and not two.
   */
  private probeStageRefusal(run: RunRecord): void {
    const probe = {
      schema_version: "0.1.0",
      run_id: run.runId,
      task_ref: run.taskRef,
      decision: "dispatch",
      target_role: "guardian",
      reason: "the host asks the rule of the stage whether it refuses",
    } as unknown as IntentDocument;
    const refusal = this.checkStage(run, probe);
    this.store.appendEvent(run.runId, "stage.refusal_probe", {
      target_role: "guardian",
      refused: refusal !== null,
      reason: refusal === null ? null : refusal.reason,
      detail: refusal === null ? "" : refusal.detail,
      note:
        "the host asked the rule itself; the refusal of the stage does not depend on the order the orchestrator chooses",
    });
  }

  /**
   * Whether the report of a review asks for a rework.
   */
  private isReworkOutcome(report: ReportRecord): boolean {
    return REWORK_OUTCOMES.includes(String(report.body["outcome"]));
  }

  /**
   * The rework rounds of a run, as the ledger of the run holds them.
   *
   * A rework round is a dispatch to the Builder that was made because a
   * review asked for a rework: the assignment names that review among the
   * reports it is based on. The count is read out of the dispatches of the
   * run and not out of the memory of the process, so that it survives a
   * restart and so that it is written in the same transaction as the
   * intent that made the dispatch.
   *
   * A dispatch that is a **repair** of another dispatch is not a rework
   * round: it asks the same role for its answer again and it does not ask
   * for any new work. The repairs of the run are told apart by the events
   * that name them.
   */
  private reworkRoundsOf(run: RunRecord): DispatchRecord[] {
    const repairs = new Set<string>();
    for (const event of this.store.listEvents(run.runId)) {
      if (event.kind !== "answer.repair_requested") continue;
      const id = event.detail["repair_dispatch_id"];
      if (typeof id === "string" && id !== "") repairs.add(id);
    }
    const reviews = this.store
      .listReports(run.runId)
      .filter((report) => report.role === "guardian" && this.isReworkOutcome(report));
    const reworkReviews = new Set(reviews.map((report) => report.reportId));
    const rounds: DispatchRecord[] = [];
    for (const dispatch of this.store.listDispatches(run.runId)) {
      if (dispatch.targetRole !== "builder") continue;
      if (dispatch.source !== "orchestrator") continue;
      if (repairs.has(dispatch.dispatchId)) continue;
      const body = this.store.getDispatchBody(dispatch.dispatchId);
      const envelope = body ? decodeEnvelope(body) : null;
      if (!envelope || envelope.kind !== "assignment") continue;
      if (!envelope.prior_reports.some((id) => reworkReviews.has(id))) continue;
      rounds.push(dispatch);
    }
    return rounds;
  }

  /**
   * The review that asks for the rework of a decision, if there is one.
   *
   * The decision names the reports it is based on: the rework is the
   * **newest** review among them that asked for a rework. The newest one
   * is the one that matters: a decision that is based on two reviews of
   * the same round is based on the later one, and the ledger has to name
   * the review that asked for the rework that is being dispatched.
   */
  private reworkReviewOf(run: RunRecord, priorReports: readonly string[]): ReportRecord | null {
    const reviews = this.store.listReports(run.runId).filter((report) => report.role === "guardian");
    for (let index = reviews.length - 1; index >= 0; index -= 1) {
      const report = reviews[index]!;
      if (!priorReports.includes(report.reportId)) continue;
      if (!this.isReworkOutcome(report)) continue;
      return report;
    }
    return null;
  }

  /**
   * Write down that the run dispatched a rework.
   *
   * The event is written once for every review that asked for a rework: a
   * host that restarts and rebuilds the dispatch of the same review does
   * not write a second event for it.
   */
  private recordReworkDispatched(run: RunRecord, dispatchId: string, review: ReportRecord): void {
    const known = this.store
      .listEvents(run.runId)
      .some(
        (event) =>
          event.kind === "rework.dispatched" &&
          event.detail["review_report_id"] === review.reportId,
      );
    if (known) return;
    this.store.appendEvent(run.runId, "rework.dispatched", this.reworkEventDetail(run, dispatchId, review));
  }

  /**
   * The event of a rework that the intent of the run brought about.
   *
   * The maker is called inside the transaction of the intent, so that the
   * event and the dispatch it names are written together or not at all.
   * It returns `null` when the run did not send the Builder back to its
   * work, or when the event is already on the ledger.
   */
  private reworkEventOf(
    run: RunRecord,
    transition: RunTransition,
    priorReports: readonly string[],
  ): { readonly kind: string; readonly detail: Record<string, unknown> } | null {
    if (transition.kind !== "dispatch") return null;
    if (transition.dispatch.targetRole !== "builder") return null;
    const dispatchId = transition.dispatch.dispatchId;
    if (dispatchId === undefined) return null;
    const review = this.reworkReviewOf(run, priorReports);
    if (review === null) return null;
    const known = this.store
      .listEvents(run.runId)
      .some(
        (event) =>
          event.kind === "rework.dispatched" &&
          event.detail["review_report_id"] === review.reportId,
      );
    if (known) return null;
    return { kind: "rework.dispatched", detail: this.reworkEventDetail(run, dispatchId, review) };
  }

  /** The detail of the event of a rework. */
  private reworkEventDetail(
    run: RunRecord,
    dispatchId: string,
    review: ReportRecord,
  ): Record<string, unknown> {
    return {
      dispatch_id: dispatchId,
      target_role: "builder",
      review_report_id: review.reportId,
      review_outcome: review.body["outcome"] ?? null,
      rounds_used: this.reworkRoundsOf(run).length,
      max_rounds: MAX_REWORK_ROUNDS,
    };
  }

  /**
   * The repair of the ledger of the reworks of a run.
   *
   * The dispatch table is the truth of what the run did: a Builder that was
   * sent back to its work after a review that asked for a rework is a
   * dispatch of the run whose envelope names that review. A host that
   * crashed in the window between the commit of the intent and the writing
   * of the event may recompute the missing event from the table, and the
   * event that is already on the ledger is never written twice.
   *
   * The repair writes nothing but the events that the table proves are
   * missing: it never removes an event and it never changes one.
   */
  private reconcileReworkDispatched(run: RunRecord): void {
    const known = new Set<string>();
    for (const event of this.store.listEvents(run.runId)) {
      if (event.kind !== "rework.dispatched") continue;
      const review = event.detail["review_report_id"];
      if (typeof review === "string" && review !== "") known.add(review);
    }
    for (const dispatch of this.store.listDispatches(run.runId)) {
      if (dispatch.targetRole !== "builder") continue;
      if (dispatch.source !== "orchestrator") continue;
      const body = this.store.getDispatchBody(dispatch.dispatchId);
      const envelope = body ? decodeEnvelope(body) : null;
      if (!envelope || envelope.kind !== "assignment") continue;
      const review = this.reworkReviewOf(run, envelope.prior_reports);
      if (review === null) continue;
      if (known.has(review.reportId)) continue;
      this.store.appendEvent(
        run.runId,
        "rework.dispatched",
        this.reworkEventDetail(run, dispatch.dispatchId, review),
      );
      known.add(review.reportId);
    }
  }

  /**
   * The closure of a run: a delivery of the Builder and a review of the
   * Guardian that belongs to it.
   *
   * A round that needs no delivery closes like any other round: the
   * Builder hands back the declaration of the round and the Guardian
   * reviews that declaration and the state it points at. The stage rule
   * stays the same — there is a delivery in front of the review — and the
   * only difference is the form the delivery takes.
   */
  private checkClosure(
    run: RunRecord,
  ): { ok: boolean; reason: string; builderReport?: string; guardianReport?: string } {
    const reports = this.store.listReports(run.runId);
    const deliveries = reports.filter((report) => report.role === "builder");
    const reviews = reports.filter((report) => report.role === "guardian");
    if (deliveries.length === 0) {
      return { ok: false, reason: "the run has no delivery of the Builder" };
    }
    const delivery = deliveries[deliveries.length - 1]!;
    const outcome = String(delivery.body["outcome"]);
    const declared = outcome === NO_DELIVERY_OUTCOME;
    if (outcome !== "delivered" && !declared) {
      return { ok: false, reason: `the newest delivery of the Builder is ${outcome}` };
    }
    if (reviews.length === 0) {
      return { ok: false, reason: "the run has no review of the Guardian" };
    }
    const review = reviews[reviews.length - 1]!;
    if (review.body["outcome"] !== "approved") {
      return { ok: false, reason: `the newest review of the Guardian is ${String(review.body["outcome"])}` };
    }
    if (!this.reviewedReports(review.dispatchId).includes(delivery.reportId)) {
      return { ok: false, reason: "the newest review does not belong to the newest delivery" };
    }
    return {
      ok: true,
      reason: declared
        ? "the Builder declared that this round needs no delivery and the Guardian approved that declaration"
        : "the Builder delivered and the Guardian approved this delivery",
      builderReport: delivery.reportId,
      guardianReport: review.reportId,
    };
  }

  /** The reports that one dispatch of a Guardian was about. */
  private reviewedReports(dispatchId: string): readonly string[] {
    const body = this.store.getDispatchBody(dispatchId);
    if (!body) return [];
    const envelope = decodeEnvelope(body);
    if (!envelope || envelope.kind !== "assignment") return [];
    return envelope.prior_reports;
  }

  /** Every report of the run, as history. */
  private reportHistory(run: RunRecord, extra?: ReportRecord): readonly string[] {
    const history = this.store.listReports(run.runId).map((report) => report.reportId);
    if (extra && !history.includes(extra.reportId)) history.push(extra.reportId);
    return history;
  }

  /**
   * The reports the next decision has to be based on.
   *
   * The newest report of every role that spoke in this run. An older
   * report of the same role is history, not a proof.
   */
  private requiredReports(run: RunRecord, extra?: ReportRecord): readonly string[] {
    const reports = [...this.store.listReports(run.runId)];
    if (extra && !reports.some((report) => report.reportId === extra.reportId)) {
      reports.push(extra);
    }
    const required: string[] = [];
    for (const role of ["builder", "guardian"] as const) {
      const newest = reports.filter((report) => report.role === role).pop();
      if (newest) required.push(newest.reportId);
    }
    return required;
  }

  /** The reports the dispatch of the Orchestrator has to name. */
  private requiredReportsOf(dispatch: DispatchRecord): readonly string[] {
    const body = this.store.getDispatchBody(dispatch.dispatchId);
    if (!body) return [];
    const envelope = decodeEnvelope(body);
    if (!envelope || envelope.kind !== "control") return [];
    return envelope.required_reports ?? [];
  }

  /**
   * Pause the run and write the record of the pause.
   *
   * The `nextSteps` are the steps that belong to this refusal: they are
   * written before the general ones, so that the reader of the pause sees
   * first what this run may do next.
   */
  private pause(
    run: RunRecord,
    dispatch: DispatchRecord | null,
    reason: string,
    detail: string,
    evidence: readonly string[],
    nextSteps: readonly string[] = [],
  ): void {
    this.store.commitPause(this.pauseRecord(run, dispatch, reason, detail, evidence, nextSteps));
  }

  /** The record of a pause; it is not written yet. */
  private pauseRecord(
    run: RunRecord,
    dispatch: DispatchRecord | null,
    reason: string,
    detail: string,
    evidence: readonly string[],
    nextSteps: readonly string[] = [],
  ): PauseRecord {
    const used = run.budgetConsumed + run.budgetReserved;
    return {
      pauseId: newId("pau"),
      runId: run.runId,
      dispatchId: dispatch?.dispatchId ?? null,
      reason,
      knownState: dispatch
        ? `the dispatch ${dispatch.dispatchId} to the ${dispatch.targetRole} is ${dispatch.status}; the run ${run.runId} used ${used} of ${run.budgetTotal} dispatches`
        : `the run ${run.runId} used ${used} of ${run.budgetTotal} dispatches`,
      unknownEffects: [
        "the role may have worked on this dispatch without the host seeing the result",
        "the host cannot tell whether the role changed anything outside the project",
      ],
      nextSteps: [
        ...nextSteps,
        "a human reads the session of the role and decides whether the dispatch may be tried again",
        "an explicit resume is needed; the message key of the old dispatch is never sent again",
        // The guard of the binding is the first thing that a resume runs:
        // a round that is paused because its binding does not hold is
        // refused by the resume as well. The pause says so, so that a human
        // does not spend an attempt on a resume that cannot work.
        ...(reason === "baseline_version_mismatch"
          ? [
              "this run may not be continued: the resume runs the same guard of the binding and is refused as well; a new run and a decision of a human are needed",
            ]
          : []),
      ],
      evidence: [detail, ...evidence],
      inputRefs: [
        { kind: "task", ref: run.taskRef, version: null },
        ...(dispatch ? [{ kind: "message", ref: dispatch.messageKey, version: null }] : []),
      ],
      createdAt: this.now(),
    };
  }

  /** The record of the pause that the Orchestrator asked for. */
  private pauseRecordOfIntent(
    run: RunRecord,
    dispatch: DispatchRecord,
    intent: IntentDocument,
  ): PauseRecord {
    return {
      pauseId: newId("pau"),
      runId: run.runId,
      dispatchId: dispatch.dispatchId,
      reason: "orchestrator_pause",
      knownState: intent.known_state ?? "the Orchestrator paused the run",
      unknownEffects: intent.unknown_effects ?? [],
      nextSteps: intent.next_steps ?? [],
      evidence: intent.evidence ?? [],
      inputRefs: [
        { kind: "task", ref: run.taskRef, version: null },
        { kind: "message", ref: dispatch.messageKey, version: null },
      ],
      createdAt: this.now(),
    };
  }

  private findStaleReports(run: RunRecord, intent: IntentDocument): string[] {
    const problems: string[] = [];
    for (const reference of intent.prior_reports ?? []) {
      const report = this.store.getReport(reference);
      if (!report) {
        problems.push(`the decision names the report ${reference}, which does not exist`);
        continue;
      }
      if (report.runId !== run.runId) {
        problems.push(`the decision names the report ${reference} of another run`);
      }
    }
    return problems;
  }

  /**
   * Ask the list of the owner about one situation, and leave the trace.
   *
   * The rules are the ones of the list itself:
   *
   * - a list that is not there, or that the owner has not confirmed, is
   *   **not consulted at all**: the caller keeps the behaviour it had, and
   *   not one word of it changes;
   * - the list is a **whitelist**: a situation that the list does not name
   *   is not decided by the machine, and the caller stops the run and asks
   *   the owner;
   * - the four kinds that belong to the owner are refused by the code
   *   itself, whatever the file says;
   * - every decision leaves a trace in the ledger of the run.
   */
  private consultSelfDecision(run: RunRecord, request: SelfDecisionRequest): SelfDecisionVerdict {
    const list = this.selfDecisionList;
    if (list === null || !isSelfDecisionListConfirmed(list)) {
      // The list of the owner is not there, or the owner has not confirmed
      // it: the machine decides nothing that the list would have decided,
      // and the caller keeps its own behaviour. The verdict is computed
      // anyway, so that the code that reads it never has to know whether
      // the list is there.
      return decideSelfDecision(null, request);
    }
    const verdict = decideSelfDecision(list, request);
    this.lastSelfDecision = verdict;
    if (verdict.outcome === "not_consulted") return verdict;
    // The trace says what was decided, the entry of the list it rests on,
    // and where the run stopped: a reader of the round sees the judgement
    // and not only its effect.
    this.store.appendEvent(run.runId, "self_decision.recorded", {
      kind: request.kind,
      item_id: verdict.trace?.itemId ?? "—",
      scenario: verdict.trace?.scenario ?? "—",
      outcome: verdict.outcome,
      decided: verdict.trace?.decided ?? request.action,
      basis: verdict.trace?.basis ?? "",
      stopped_at: request.stoppedAt,
      reason: verdict.reason,
    });
    return verdict;
  }

  /**
   * The lines that a pause carries when the list of the owner refused.
   *
   * A run that stops because the list of the owner says so says **why**:
   * the reader of the round sees the entry of the list and not only the
   * fact that the round stopped.
   */
  private selfDecisionEvidence(): readonly string[] {
    const verdict = this.lastSelfDecision;
    if (verdict === null) return [];
    if (verdict.outcome === "self_decided" || verdict.outcome === "not_consulted") return [];
    return [`the list of the owner: ${verdict.reason}`];
  }

  /**
   * The reason of a pause that follows a refusal of the list.
   *
   * A run that stops because the list of the owner does not name the
   * situation says **that**: the reason of the pause is not the budget and
   * not the clock, it is the list of the owner. A run that stops because
   * the situation belongs to the owner says that too.
   */
  private selfDecisionPauseReason(fallback: string): string {
    const verdict = this.lastSelfDecision;
    if (verdict === null) return fallback;
    if (verdict.outcome === "must_ask_human") return "self_decision_outside_list";
    if (verdict.outcome === "never_self_decided") return "self_decision_belongs_to_owner";
    return fallback;
  }

  /** Mark a dispatch as unknown: its outcome is not known and it stays. */
  private markUnknown(
    run: RunRecord,
    dispatch: DispatchRecord,
    reason: string,
    detail = "",
    extra: Record<string, unknown> = {},
  ): void {
    if (dispatch.status === "unknown") return;
    this.store.updateDispatch(dispatch.dispatchId, { status: "unknown" });
    this.store.appendEvent(run.runId, "dispatch.unknown", {
      dispatch_id: dispatch.dispatchId,
      reason,
      detail,
      ...extra,
    });
    // The list of the owner is asked about this situation. The machine
    // does the two fixed things of the entry and nothing else: it does not
    // send the message again, it does not change the model, and the
    // dispatch stays unknown. Whether the message may be released again is
    // a decision of the owner.
    this.consultSelfDecision(run, {
      kind: "unknown_dispatch_result",
      conditionsHold: true,
      action:
        "the machine does not send the message again, does not change the model, and leaves the dispatch unknown",
      stoppedAt: `the dispatch ${dispatch.dispatchId} to the ${dispatch.targetRole} stays unknown`,
      question: "may the message of this dispatch be released again?",
    });
  }

  /**
   * The pause of a run whose session could not be read.
   *
   * The role did its work and the host could not read the answer back: the
   * report of the role was never written down, and the dispatch stays
   * unknown, because the host cannot tell whether the role worked on it.
   *
   * That is a state a reader has to be able to act on, so the run pauses
   * with a reason of its own and says what a human may do next. Before
   * this pause the run stayed **active** with an unknown dispatch: a reader
   * could not tell whether the round was still running or whether it was
   * over, and the report of the role was nowhere to be found.
   */
  private pauseOnReadFailure(
    run: RunRecord,
    dispatch: DispatchRecord,
    attribution: {
      readonly reason: string;
      readonly detail: string;
      readonly attempts?: number;
    },
  ): void {
    if (attribution.reason !== "read_failed" && attribution.reason !== "input_lookup_failed") return;
    const attempts = attribution.attempts ?? 1;
    // The dispatch was marked unknown a moment ago: the row of the pause
    // has to say so, and not the state it had before.
    const current = this.store.getDispatch(dispatch.dispatchId) ?? dispatch;
    this.pause(
      run,
      current,
      "session_read_failed",
      `the session of the ${dispatch.targetRole} could not be read after ${attempts} attempts: the report of the role was not submitted`,
      [attribution.detail],
      [
        "the dispatch stays unknown: the host cannot tell whether the role worked on it",
        "a new dispatch of this role needs a new run and a decision of a human; the message key of this dispatch is never sent again",
      ],
    );
  }

  private sessionOfRole(runId: string, role: WorkLoopRole): string | null {
    const owner = this.store.listSessionOwners(runId).find((entry) => entry.role === role);
    return owner ? owner.sessionId : null;
  }

  /**
   * Whether the run may spend one more dispatch.
   *
   * The list of the owner is asked about this situation. When the owner
   * confirmed the list, the machine decides by itself that the grant pays
   * for the dispatch, and it records that decision. When the grant does
   * not pay for it, the machine does not decide: the caller stops the run
   * and asks the owner, and the pause says that the list of the owner
   * refused.
   */
  private budgetAllows(run: RunRecord, cost: number): boolean {
    const fits = run.budgetConsumed + run.budgetReserved + cost <= run.budgetTotal;
    const verdict = this.consultSelfDecision(run, {
      kind: "budget_sufficiency",
      conditionsHold: fits,
      action: `the machine spends ${cost} of the ${run.budgetTotal} dispatches that the owner granted`,
      stoppedAt: `the run ${run.runId} spends the grant of the owner`,
      question: "the grant of the owner does not pay for this dispatch: may it be spent anyway?",
    });
    if (verdict.outcome === "not_consulted") return fits;
    if (verdict.outcome === "self_decided") return true;
    // The machine does not decide this: the run stops and asks the owner.
    return false;
  }

  /** Whether the run ran out of its wall clock. */
  private wallClockSpent(run: RunRecord): boolean {
    return this.clock() >= Date.parse(run.deadlineAt);
  }

  /** The deadline of one request of this run. */
  private requestTimeout(run: RunRecord): number {
    return run.policy.requestTimeoutMs;
  }

  /** The time budget of the calls of this run. */
  private budget(run: RunRecord): DeadlineBudget {
    return {
      timeoutMs: this.requestTimeout(run),
      deadlineAt: Date.parse(run.deadlineAt),
      now: this.clock,
    };
  }

  /** The deadline that a local step of this run has to respect. */
  private guard(run: RunRecord): TransitionGuard {
    return { deadlineAt: Date.parse(run.deadlineAt), nowMs: this.clock() };
  }

  /** The time of the host. */
  private now(): string {
    return new Date(this.clock()).toISOString();
  }

  /**
   * Run one step of a run without another step of the same run.
   *
   * The lock is per run and lives in this process: two calls of advance,
   * reconcile or resume never drive one run at the same time. The claim of
   * the dispatch in the authority of the run is what holds across
   * processes.
   */
  private async withRunLock<T>(runId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(runId) ?? Promise.resolve();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => gate, () => gate);
    this.locks.set(runId, chained);
    await previous.catch(() => undefined);
    try {
      return await work();
    } finally {
      release();
      queueMicrotask(() => {
        if (this.locks.get(runId) === chained) this.locks.delete(runId);
      });
    }
  }

  /** The lock of a run for a step that does not wait. */
  private withRunLockSync<T>(runId: string, work: () => T): T {
    const previous = this.locks.get(runId);
    if (!previous) return work();
    throw new WorkLoopError(
      "INVALID_INPUT",
      "the run is busy with another step of the host",
      { runId },
    );
  }
}

/**
 * Check the request of a resume.
 *
 * The request comes from a host and may be anything at runtime: the
 * types of TypeScript do not check a value that came from the outside.
 * The action has to be one of the three of the contract, the fields have
 * to be of their kind, and no other field may be in the request.
 */
export function parseResumeRequest(request: unknown): ResumeRequest {
  const problems: string[] = [];
  if (!isRecord(request)) {
    throw new WorkLoopError("INVALID_INPUT", "the request of a resume is not an object", {
      problems: ["the request is not an object"],
    });
  }
  const action = hasOwn(request, "action") ? request["action"] : undefined;
  if (typeof action !== "string") {
    problems.push("the action of the resume is not a string");
  } else if (!RESUME_ACTIONS.includes(action as ResumeAction)) {
    problems.push(`the action ${action} is not one of ${RESUME_ACTIONS.join(", ")}`);
  }
  const dispatchId = hasOwn(request, "dispatchId") ? request["dispatchId"] : undefined;
  if (dispatchId !== undefined && typeof dispatchId !== "string") {
    problems.push("the dispatch of the resume is not a string");
  }
  const note = hasOwn(request, "note") ? request["note"] : undefined;
  if (note !== undefined && typeof note !== "string") {
    problems.push("the note of the resume is not a string");
  }
  for (const key of Object.keys(request)) {
    if (key !== "action" && key !== "dispatchId" && key !== "note") {
      problems.push(`the field ${key} is not part of a resume`);
    }
  }
  if (problems.length > 0) {
    throw new WorkLoopError("INVALID_INPUT", problems.join("; "), { problems });
  }
  return {
    action: action as ResumeAction,
    ...(dispatchId === undefined ? {} : { dispatchId: dispatchId as string }),
    ...(note === undefined ? {} : { note: note as string }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describeViolations(violations: readonly SchemaViolation[]): string {
  return violations.map((violation) => `${violation.path} ${violation.message}`).join("; ");
}

function describePolicy(violations: readonly PolicyViolation[]): string {
  return violations
    .map((violation) => `${violation.field} ${violation.value}: ${violation.reason}`)
    .join("; ");
}

/**
 * The content of one report, as the host hands it on.
 *
 * The host takes the fields of the report that the role wrote. It does
 * not write a summary of its own and it does not leave a field out that
 * the role filled in.
 *
 * It is exported because the handover of a delivery is a fact of the
 * framework and not a detail of a method: the structured artifacts of the
 * version 0.2.0 of the report have to reach the next role as they are.
 *
 * **This is an intentional public API.** The function is pure, it widens
 * no permission and it has no side effect, and it is the one place where
 * the handover of a delivery can be observed: a test or a reviewer outside
 * the package has to be able to see that the artifacts of a delivery keep
 * their structure on the way from one role to the next one.
 */
export function contentOfReport(report: ReportRecord): ReportContent {
  const body = report.body;
  return {
    report_id: report.reportId,
    role: report.role === "guardian" ? "guardian" : "builder",
    dispatch_id: report.dispatchId,
    outcome: String(body["outcome"] ?? ""),
    summary: String(body["summary"] ?? ""),
    artifacts: artifactListOf(body["artifacts"]),
    findings: findingListOf(body["findings"]),
    ...verifiableFieldsOf(body),
    ...verificationPlanOf(body),
    ...commandRequestListOf(body["command_requests"]),
    ...noDeliveryOf(body),
    ...readingDestinationListOf(body["reading_destinations"]),
  };
}

/**
 * The declaration of a round that needs no delivery, as the role wrote it.
 *
 * The declaration is the object of the review of such a round, so the
 * host hands it on as it is. A report that carries no declaration carries
 * no key: a key with an empty value would be read by the next role as a
 * declaration that says nothing.
 */
function noDeliveryOf(body: Record<string, unknown>): { no_delivery?: ReportNoDelivery } {
  const declaration = body["no_delivery"];
  if (typeof declaration !== "object" || declaration === null || Array.isArray(declaration)) return {};
  const record = declaration as Record<string, unknown>;
  const reason = record["reason"];
  const reviewTarget = record["review_target"];
  const acceptanceBasis = record["acceptance_basis"];
  if (
    typeof reason !== "string" ||
    typeof reviewTarget !== "string" ||
    typeof acceptanceBasis !== "string"
  ) {
    return {};
  }
  return {
    no_delivery: {
      reason,
      review_target: reviewTarget,
      acceptance_basis: acceptanceBasis,
    },
  };
}

/**
 * The findings of a report, as the role wrote them.
 *
 * The versions 0.1.0 and 0.2.0 of the report write them as texts, and the
 * version 0.3.0 writes them as objects. Both are carried on as they are:
 * the host does not press a structured finding into a text, because the
 * next role has to be able to read the criteria the finding belongs to.
 */
function findingListOf(value: unknown): (string | ReportFinding)[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry === "string") return entry;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return String(entry);
    const finding = entry as Record<string, unknown>;
    // Only the keys that carry a value are written: a key that is not there
    // is not written at all, and not written as a key whose value is
    // undefined, because the contract of the envelopes reads a key of the
    // wrong type as a refusal of the whole message of the host.
    const evidence = finding["evidence"];
    const evidenceObject =
      typeof evidence === "object" && evidence !== null && !Array.isArray(evidence)
        ? (evidence as Record<string, unknown>)
        : null;
    return {
      ...(typeof finding["summary"] === "string" ? { summary: finding["summary"] } : {}),
      ...(typeof finding["reviewed_version"] === "string"
        ? { reviewed_version: finding["reviewed_version"] }
        : {}),
      ...(Array.isArray(finding["ac_refs"])
        ? { ac_refs: finding["ac_refs"].map((item) => String(item)) }
        : {}),
      ...(typeof finding["severity"] === "string" ? { severity: finding["severity"] } : {}),
      ...(evidenceObject !== null
        ? {
            evidence: {
              ...(typeof evidenceObject["reproduction"] === "string"
                ? { reproduction: evidenceObject["reproduction"] }
                : {}),
              ...(typeof evidenceObject["observed"] === "string"
                ? { observed: evidenceObject["observed"] }
                : {}),
              ...(typeof evidenceObject["command"] === "string"
                ? { command: evidenceObject["command"] }
                : {}),
            },
          }
        : {}),
      ...(typeof finding["recommended_action"] === "string"
        ? { recommended_action: finding["recommended_action"] }
        : {}),
      ...(typeof finding["status"] === "string" ? { status: finding["status"] } : {}),
    };
  });
}

/**
 * The verification plan of a report, as the role wrote it.
 *
 * The key is written when the report carries the field: a report of the
 * version 0.1.0 carries no plan at all, and the key is then not written
 * and not even written as an empty plan.
 */
function verificationPlanOf(body: Record<string, unknown>): { readonly verification_plan?: ReportVerificationPlan } {
  const plan = body["verification_plan"];
  if (typeof plan !== "object" || plan === null || Array.isArray(plan)) return {};
  const source = plan as Record<string, unknown>;
  const routes = Array.isArray(source["routes"]) ? source["routes"] : [];
  return {
    verification_plan: {
      ...(Array.isArray(source["assumptions"])
        ? { assumptions: source["assumptions"].map((entry) => String(entry)) }
        : {}),
      routes: routes.map((entry) => {
        const route = typeof entry === "object" && entry !== null && !Array.isArray(entry)
          ? (entry as Record<string, unknown>)
          : {};
        return {
          ...(typeof route["purpose"] === "string" ? { purpose: route["purpose"] } : {}),
          ...(typeof route["route"] === "string" ? { route: route["route"] } : {}),
          ...(typeof route["command"] === "string" ? { command: route["command"] } : {}),
          ...(Array.isArray(route["covers"])
            ? { covers: route["covers"].map((item) => String(item)) }
            : {}),
        };
      }),
    },
  };
}

/**
 * The requests of the reviewer, as the role wrote them.
 *
 * The key is written when the report carries the requests: a report that
 * asks for no command carries no key at all. The host hands the requests
 * on as they are and never runs one of them: a request is a request, and
 * the owner decides on it.
 */
function commandRequestListOf(value: unknown): { readonly command_requests?: readonly ReportCommandRequest[] } {
  if (!Array.isArray(value)) return {};
  return {
    command_requests: value.map((entry) => {
      const request = typeof entry === "object" && entry !== null && !Array.isArray(entry)
        ? (entry as Record<string, unknown>)
        : {};
      return {
        command: String(request["command"] ?? ""),
        purpose: String(request["purpose"] ?? ""),
        ...(Array.isArray(request["expected_outputs"])
          ? { expected_outputs: request["expected_outputs"].map((item) => String(item)) }
          : {}),
      };
    }),
  };
}

/**
 * The readings of the role and where they landed, as the role wrote them.
 *
 * The key is written when the report carries the readings: a role that read
 * nothing of the contract material of the round writes no key at all. The
 * host hands the readings on as they are and registers them in the ledger
 * of the machine itself.
 */
function readingDestinationListOf(value: unknown): {
  readonly reading_destinations?: readonly ReportReadingDestination[];
} {
  if (!Array.isArray(value)) return {};
  return {
    reading_destinations: value.map((entry) => {
      const record = typeof entry === "object" && entry !== null && !Array.isArray(entry)
        ? (entry as Record<string, unknown>)
        : {};
      return {
        finding_id: String(record["finding_id"] ?? ""),
        destination: String(record["destination"] ?? ""),
        ...(typeof record["note"] === "string" ? { note: record["note"] } : {}),
      };
    }),
  };
}

/**
 * The four fields that make a delivery verifiable, before they are written.
 *
 * They are written one by one, so they are not read-only while the host
 * builds them.
 */
type VerifiableFields = {
  -readonly [Key in "ac_refs" | "test_evidence" | "limitations" | "open_items"]?: ReportContent[Key];
};

/**
 * The four fields that make a delivery verifiable, as the role wrote them.
 *
 * The host does not write these fields, does not shorten them and does not
 * write a summary of them: the criteria the delivery answers, the evidence
 * of the tests, the limitations and the open items reach the next role as
 * they are, so that the next role may read the same facts.
 *
 * A report of the version 0.1.0 carries none of them. The keys are then
 * not written at all and not even as empty lists: the contract of the
 * envelopes asks for at least one criterion, and a message that carries an
 * empty list of criteria would have the whole message of the host refused.
 * The same rule holds for the three other fields: an empty list is a legal
 * way of saying "there is none", but it is only written when the report
 * itself carries the field.
 */
function verifiableFieldsOf(body: Record<string, unknown>): VerifiableFields {
  const fields: VerifiableFields = {};
  const acRefs = body["ac_refs"];
  if (Array.isArray(acRefs) && acRefs.length > 0) {
    fields.ac_refs = acRefs.map((entry) => String(entry));
  }
  const evidence = body["test_evidence"];
  if (Array.isArray(evidence)) {
    fields.test_evidence = evidence.map((entry) => testEvidenceOf(entry));
  }
  const limitations = body["limitations"];
  if (Array.isArray(limitations)) {
    fields.limitations = limitations.map((entry) => String(entry));
  }
  const openItems = body["open_items"];
  if (Array.isArray(openItems)) {
    fields.open_items = openItems.map((entry) => String(entry));
  }
  return fields;
}

/**
 * One piece of test evidence, as the role wrote it.
 *
 * The command and the exit code are facts of the delivery and they are
 * carried on as they are; the entries that cover something are carried on
 * too.
 */
function testEvidenceOf(value: unknown): ReportTestEvidence {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { command: String(value), exit_code: 0 };
  }
  const entry = value as Record<string, unknown>;
  const covers = entry["covers"];
  return {
    command: typeof entry["command"] === "string" ? entry["command"] : String(entry["command"] ?? ""),
    exit_code: typeof entry["exit_code"] === "number" ? entry["exit_code"] : 0,
    ...(Array.isArray(covers) ? { covers: covers.map((item) => String(item)) } : {}),
  };
}

/**
 * The artifacts of a report, as the role wrote them.
 *
 * The artifacts of the version 0.2.0 of the report are objects: the path,
 * the kind and the version of an artifact are facts of the delivery, and
 * the host hands them on as they are. The artifacts of the version 0.1.0
 * are paths, and they stay paths. Nothing is pressed into a text on the
 * way from one role to the next one.
 */
function artifactListOf(value: unknown): (string | ReportArtifact)[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry === "string") return entry;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return String(entry);
    const artifact = entry as Record<string, unknown>;
    // Only the keys that carry a value are written: a key that is not there
    // is not written at all, and not written as a key whose value is
    // undefined. The contract of the envelopes asks for the path, the kind
    // and the version of an artifact and lets the digest be missing, so a
    // report without a digest has to be handed on as it is: a key with the
    // value undefined would be read as a key of the wrong type and the host
    // would refuse its own envelope.
    return {
      ...(typeof artifact["kind"] === "string" ? { kind: artifact["kind"] } : {}),
      ...(typeof artifact["path"] === "string" ? { path: artifact["path"] } : {}),
      ...(typeof artifact["version"] === "string" ? { version: artifact["version"] } : {}),
      ...(typeof artifact["digest"] === "string" ? { digest: artifact["digest"] } : {}),
    };
  });
}

/** Wait for a moment; the host keeps the process alive while it waits. */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * The facts of a start that do not depend on the team.
 *
 * They are the references of the task and of the project, the identity
 * of the Core, the text of the task and the scope of the task.
 */
export interface WorkLoopStartFacts {
  readonly taskRef: string;
  readonly projectRef: string;
  readonly coreStoreId: string;
  readonly coreEpoch: string;
  readonly taskInput: string;
  readonly policy: TaskPolicy;
  /**
   * The directory of the project that a human authorized.
   *
   * It is optional here and checked when it is named: a host that only
   * asks for the verdict of the facts of the start does not have to know
   * the directory of the project, but a run that is started needs it.
   */
  readonly projectDir?: string;
}

/**
 * Check the facts of a start that do not depend on the team.
 *
 * This is the check of the start itself and not a copy of it: a host
 * that wants to know whether a run may begin before it creates
 * anything reaches the same verdict as the start would. The rules are
 * the rules of the fixed contract: a reference is a reference, and the
 * scope of the task has to hold.
 */
export function checkStartFacts(facts: WorkLoopStartFacts): string[] {
  const problems: string[] = [];
  if (!IDENTIFIER.test(facts.taskRef)) problems.push("the task reference is not a reference");
  if (!IDENTIFIER.test(facts.projectRef)) problems.push("the project reference is not a reference");
  if (facts.taskInput.trim() === "") problems.push("the task input is empty");
  if (facts.coreStoreId.trim() === "") problems.push("the Core store is not named");
  if (facts.coreEpoch.trim() === "") problems.push("the Core epoch is not named");
  if (facts.projectDir !== undefined && facts.projectDir.trim() === "") {
    problems.push("the directory of the project is not named");
  }
  for (const violation of validateTaskPolicy(facts.policy)) {
    problems.push(`${violation.field}: ${violation.reason} (${violation.value})`);
  }
  return problems;
}
