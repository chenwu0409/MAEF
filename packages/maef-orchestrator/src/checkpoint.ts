/**
 * The checkpoints of a run and the handover of a checkpoint.
 *
 * This module holds the **pure** part of the context lifecycle of a run:
 * what a checkpoint is, when one is written, what the handover of a
 * checkpoint carries and how the new hand says that it checked the handover.
 *
 * Every function here is a pure function:
 *
 * - it reads the arguments it is given and it writes nothing;
 * - it does not open a file, it does not look at the state of a run, it does
 *   not call a model and it does not change an argument;
 * - the same arguments always give the same answer.
 *
 * A test may therefore call them directly, and a reviewer outside the
 * package may read the rule and not only the outcome of a run.
 *
 * The rules they hold:
 *
 * - the fields of a checkpoint are the ones of the contract of the task and
 *   they are not renamed here;
 * - a checkpoint that misses one of its required fields is **not** built:
 *   the host fails closed and it does not guess a default;
 * - the trigger of a checkpoint is one of the four of the contract, and the
 *   decision is **at most one** trigger: two observations at the same time
 *   are an ambiguity, and an ambiguity is refused;
 * - the `compaction` trigger enters **only** by an explicit declaration of
 *   the role; the host never infers a compaction from another signal;
 * - the handover carries eight facts and eight questions, one question per
 *   fact, and the new hand has to answer every one of them before the run
 *   goes on.
 */

import { sha256, stableStringify } from "@maef/core";
import { jsonObjectsOf } from "./attribution.js";
import {
  CHECKPOINT_TRIGGERS,
  WORK_LOOP_ROLES,
  type Checkpoint,
  type CheckpointArtifact,
  type CheckpointTrigger,
  type HandoffAck,
  type HandoffChecklistItem,
  type HandoffPack,
  type WorkLoopRole,
} from "./types.js";

/**
 * The observations the host may make about the context of a role.
 *
 * Every observation is a **fact** and not an inference:
 *
 * - `compaction_declared`: the role wrote a `checkpoint` field in one of
 *   its progress notifications. It is the only way into the trigger
 *   `compaction`.
 * - `model_switched`: the runtime told the host that the session runs on
 *   another model.
 * - `session_ended`: the runtime told the host that the session is over.
 * - `faulted`: the host does not know the outcome of the dispatch.
 */
export interface TriggerObservations {
  readonly compaction_declared: boolean;
  readonly model_switched: boolean;
  readonly session_ended: boolean;
  readonly faulted: boolean;
}

/**
 * The answer of the trigger decision.
 *
 * - `none`: no observation is true, so no checkpoint is written.
 * - `trigger`: exactly one observation is true and it names the trigger.
 * - `ambiguous`: more than one observation is true at the same time. The
 *   host fails closed: no checkpoint is written and the ambiguity is
 *   named.
 */
export type TriggerDecision =
  | { readonly kind: "none" }
  | { readonly kind: "trigger"; readonly trigger: CheckpointTrigger }
  | { readonly kind: "ambiguous"; readonly triggers: readonly CheckpointTrigger[] };

/**
 * The decision of the trigger, as a pure function of the observations.
 *
 * The function never guesses: an observation that is not true does not
 * enter, and two observations that are true at the same time are an
 * ambiguity instead of a choice.
 */
export function decideTrigger(observations: TriggerObservations): TriggerDecision {
  const found: CheckpointTrigger[] = [];
  if (observations.compaction_declared) found.push("compaction");
  if (observations.model_switched) found.push("model_switch");
  if (observations.session_ended) found.push("session_end");
  if (observations.faulted) found.push("fault");
  if (found.length === 0) return { kind: "none" };
  if (found.length > 1) return { kind: "ambiguous", triggers: found };
  return { kind: "trigger", trigger: found[0]! };
}

/**
 * The id of a checkpoint.
 *
 * The id is **decided** by the facts of the checkpoint and not drawn at
 * random: the same run, the same dispatch and the same trigger always give
 * the same id. A host that settles the same dispatch twice therefore writes
 * one checkpoint and not two, and the ledger may tell the two apart.
 */
export function checkpointIdOf(
  runId: string,
  dispatchId: string | null,
  trigger: CheckpointTrigger,
): string {
  const material = `${runId}|${dispatchId ?? ""}|${trigger}`;
  return `ckpt_${sha256(material).slice(0, 32)}`;
}

/** The fields of a checkpoint, without its digest. */
export type CheckpointFields = Omit<Checkpoint, "digest">;

/**
 * What the host has at hand when it builds a checkpoint.
 *
 * The arrays may be empty and the `blocked` may be `null`: an empty array
 * is a fact and not a missing field.
 */
export interface CheckpointInput {
  readonly checkpoint_id: string;
  readonly run_id: string;
  readonly dispatch_id: string | null;
  readonly role: string;
  readonly created_at: string;
  readonly trigger: string;
  readonly task_ref: string;
  readonly rules_digest: string;
  readonly code_version: string;
  readonly done?: unknown;
  readonly open?: unknown;
  readonly blocked?: unknown;
  readonly unknown?: unknown;
  readonly artifacts?: unknown;
}

/**
 * The answer of the construction of a checkpoint.
 *
 * The construction fails closed: a field that is missing or that has the
 * wrong shape is a refusal with the reason of it, and **no** checkpoint is
 * built. The host never fills a field of its own.
 */
export type CheckpointBuild =
  | { readonly ok: true; readonly checkpoint: Checkpoint }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * Build one checkpoint, or refuse to build it.
 *
 * The function is pure: it reads the fields it is given and it writes
 * nothing. The digest of the checkpoint is computed here, over every field
 * but the digest itself, in the fixed order of the keys.
 */
export function buildCheckpoint(input: CheckpointInput): CheckpointBuild {
  const problems: string[] = [];
  const runId = requiredText(input.run_id, "run_id", problems);
  const role = requiredText(input.role, "role", problems);
  const trigger = requiredText(input.trigger, "trigger", problems);
  const taskRef = requiredText(input.task_ref, "task_ref", problems);
  const rulesDigest = requiredText(input.rules_digest, "rules_digest", problems);
  const codeVersion = requiredText(input.code_version, "code_version", problems);
  const checkpointId = requiredText(input.checkpoint_id, "checkpoint_id", problems);
  const createdAt = requiredText(input.created_at, "created_at", problems);

  if (role !== "" && !WORK_LOOP_ROLES.includes(role as WorkLoopRole)) {
    problems.push(`the role ${role} is not one of ${WORK_LOOP_ROLES.join(", ")}`);
  }
  if (trigger !== "" && !CHECKPOINT_TRIGGERS.includes(trigger as CheckpointTrigger)) {
    problems.push(`the trigger ${trigger} is not one of ${CHECKPOINT_TRIGGERS.join(", ")}`);
  }
  if (input.dispatch_id !== null && typeof input.dispatch_id !== "string") {
    problems.push("the dispatch of a checkpoint is a text or null");
  }

  const done = textArrayOf(input.done, "done", problems);
  const open = textArrayOf(input.open, "open", problems);
  const unknown = textArrayOf(input.unknown, "unknown", problems);
  const artifacts = artifactArrayOf(input.artifacts, problems);

  let blocked: string | null = null;
  if (input.blocked === undefined || input.blocked === null) {
    blocked = null;
  } else if (typeof input.blocked === "string") {
    blocked = input.blocked;
  } else {
    problems.push("the blocked field of a checkpoint is a text or null");
  }

  if (problems.length > 0) return { ok: false, problems };

  const fields: CheckpointFields = {
    checkpoint_id: checkpointId,
    run_id: runId,
    dispatch_id: input.dispatch_id,
    role: role as WorkLoopRole,
    created_at: createdAt,
    trigger: trigger as CheckpointTrigger,
    task_ref: taskRef,
    rules_digest: rulesDigest,
    code_version: codeVersion,
    done,
    open,
    blocked,
    unknown,
    artifacts,
  };
  return { ok: true, checkpoint: { ...fields, digest: digestOfCheckpoint(fields) } };
}

/**
 * The digest of a checkpoint, over every field but the digest itself.
 *
 * The fields are written in a fixed order, so that the digest of the same
 * checkpoint is always the same text and a reader may recompute it.
 */
export function digestOfCheckpoint(fields: CheckpointFields): string {
  return sha256(
    stableStringify({
      checkpoint_id: fields.checkpoint_id,
      run_id: fields.run_id,
      dispatch_id: fields.dispatch_id,
      role: fields.role,
      created_at: fields.created_at,
      trigger: fields.trigger,
      task_ref: fields.task_ref,
      rules_digest: fields.rules_digest,
      code_version: fields.code_version,
      done: fields.done,
      open: fields.open,
      blocked: fields.blocked,
      unknown: fields.unknown,
      artifacts: fields.artifacts,
    }),
  );
}

/** A text that has to be there and has to say something. */
function requiredText(value: unknown, name: string, problems: string[]): string {
  if (typeof value !== "string") {
    problems.push(`the field ${name} of a checkpoint is missing or is not a text`);
    return "";
  }
  if (value.trim() === "") {
    problems.push(`the field ${name} of a checkpoint says nothing`);
    return "";
  }
  return value;
}

/**
 * A list of texts: it may be empty and it may not hold anything else.
 *
 * A list that is not there is an empty list: the fields of a checkpoint
 * that hold a list may be empty, and an empty list is a fact. A list that
 * holds something else than texts is a refusal.
 */
function textArrayOf(value: unknown, name: string, problems: string[]): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push(`the field ${name} of a checkpoint is not a list`);
    return [];
  }
  const texts: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") {
      problems.push(`the field ${name} of a checkpoint holds something that is not a text`);
      continue;
    }
    texts.push(entry);
  }
  return texts;
}

/**
 * A list of artifacts: every one of them has a path and a digest.
 *
 * A list that is not there is an empty list: an empty list of artifacts is
 * a fact and not a missing field. An artifact that has no path or no
 * digest of 64 hexadecimal characters is a refusal.
 */
function artifactArrayOf(value: unknown, problems: string[]): CheckpointArtifact[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push("the field artifacts of a checkpoint is not a list");
    return [];
  }
  const artifacts: CheckpointArtifact[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      problems.push("an artifact of a checkpoint is not an object");
      continue;
    }
    const artifact = entry as Record<string, unknown>;
    const path = artifact["path"];
    const digest = artifact["sha256"];
    if (typeof path !== "string" || path.trim() === "") {
      problems.push("an artifact of a checkpoint has no path");
      continue;
    }
    if (typeof digest !== "string" || !isSha256(digest)) {
      problems.push(`the artifact ${path} of a checkpoint has no digest of 64 hexadecimal characters`);
      continue;
    }
    artifacts.push({ path, sha256: digest });
  }
  return artifacts;
}

/** Whether a text is the digest of 64 hexadecimal characters. */
export function isSha256(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

/**
 * The eight names of the items of a handover pack.
 *
 * The names are the keys of the pack and the sources of the checklist, and
 * they are written here once so that the pack and the checklist cannot
 * disagree about them.
 */
export const HANDOFF_ITEM_NAMES = [
  "rules_digest",
  "task_ref",
  "code_version",
  "delivered",
  "done",
  "open",
  "blocked",
  "unknown",
] as const;

/**
 * The questions of the checklist, one per item of the pack.
 *
 * Every question is a text that says something and every source is one of
 * the eight names of the pack.
 */
const HANDOFF_QUESTIONS: readonly { readonly id: string; readonly question: string; readonly source: string }[] = [
  {
    id: "h1",
    question: "Do the rules of the run carry the digest rules_digest, and did you read them?",
    source: "rules_digest",
  },
  {
    id: "h2",
    question: "Is the task of the run the task task_ref, and did you read it?",
    source: "task_ref",
  },
  {
    id: "h3",
    question: "Is the code of the run the version code_version, and did you look at it?",
    source: "code_version",
  },
  {
    id: "h4",
    question: "Did you find the delivered artifacts, and are they the ones you need?",
    source: "delivered",
  },
  {
    id: "h5",
    question: "Did you check the work that is done, and does it hold?",
    source: "done",
  },
  {
    id: "h6",
    question: "Do you know what is still open, and did you take it over?",
    source: "open",
  },
  {
    id: "h7",
    question: "Do you know what is blocked, and did you see the reason of it?",
    source: "blocked",
  },
  {
    id: "h8",
    question: "Do you know what is not known, and did you keep it unknown?",
    source: "unknown",
  },
];

/**
 * The handover pack of one checkpoint.
 *
 * The pack is a **copy** of the facts of the checkpoint: it holds no fact
 * of its own and it invents none. The checklist has one question per item
 * of the pack, and the id of an item is `h1` up to `h8`.
 */
export function handoffPackOf(checkpoint: Checkpoint): HandoffPack {
  const checklist: HandoffChecklistItem[] = HANDOFF_QUESTIONS.map((entry) => ({
    id: entry.id,
    question: entry.question,
    source: entry.source,
  }));
  return {
    rules_digest: checkpoint.rules_digest,
    task_ref: checkpoint.task_ref,
    code_version: checkpoint.code_version,
    delivered: checkpoint.artifacts,
    done: checkpoint.done,
    open: checkpoint.open,
    blocked: checkpoint.blocked,
    unknown: checkpoint.unknown,
    checklist,
  };
}

/**
 * The acknowledgements of a role, as they are found in a text.
 *
 * A role that takes over writes one JSON object per item of the checklist:
 * the kind is `handoff_ack`, the `checkpoint_id` names the checkpoint it
 * checked, the `item_id` is the id of the item and `ok` says whether the
 * role confirmed it.
 *
 * The function is pure: it reads the texts it is given and it writes
 * nothing. An object that does not carry the four fields is not an
 * acknowledgement and it is left out: the host does not repair it and it
 * does not guess what it meant.
 */
export function handoffAcksOf(texts: readonly string[]): HandoffAck[] {
  const acks: HandoffAck[] = [];
  for (const text of texts) {
    for (const candidate of jsonObjectsOf(text)) {
      const ack = handoffAckOf(candidate);
      if (ack !== null) acks.push(ack);
    }
  }
  return acks;
}

/**
 * One acknowledgement, when the object is one.
 *
 * The object has to carry the kind `handoff_ack`, a `checkpoint_id` that
 * says something, an `item_id` that says something and an `ok` that is a
 * boolean. Everything else is refused.
 */
export function handoffAckOf(candidate: Record<string, unknown>): HandoffAck | null {
  if (candidate["kind"] !== "handoff_ack") return null;
  const checkpointId = candidate["checkpoint_id"];
  const itemId = candidate["item_id"];
  const ok = candidate["ok"];
  if (typeof checkpointId !== "string" || checkpointId.trim() === "") return null;
  if (typeof itemId !== "string" || itemId.trim() === "") return null;
  if (typeof ok !== "boolean") return null;
  return { checkpoint_id: checkpointId, item_id: itemId, ok };
}

/**
 * Whether every item of the checklist was checked.
 *
 * The judgement is a pure function of the checklist and of the
 * acknowledgements: every item of the checklist needs one acknowledgement
 * with `ok = true`. A missing item means that the handover was **not**
 * checked, and the host does not guess and does not judge for the role.
 *
 * The acknowledgements of another checkpoint do not count: an item is
 * checked for the checkpoint it was written for.
 */
export function allAcknowledged(
  checkpointId: string,
  checklist: readonly HandoffChecklistItem[],
  acks: readonly HandoffAck[],
): boolean {
  if (checklist.length === 0) return false;
  const confirmed = new Set(
    acks
      .filter((ack) => ack.checkpoint_id === checkpointId && ack.ok)
      .map((ack) => ack.item_id),
  );
  return checklist.every((item) => confirmed.has(item.id));
}
