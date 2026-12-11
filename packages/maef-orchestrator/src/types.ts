/**
 * The types of the work loop.
 *
 * A work loop runs one task through three independent roles: the
 * Orchestrator decides, the Builder delivers, the Guardian reviews. The
 * host never writes a role's task text: it executes the decisions that the
 * Orchestrator made and that the policy allows.
 */

export const WORK_LOOP_ROLES = ["orchestrator", "builder", "guardian"] as const;
export type WorkLoopRole = (typeof WORK_LOOP_ROLES)[number];

/** Who a dispatch comes from. The contract is the human task input. */
export type DispatchSource = "contract" | WorkLoopRole;

/**
 * The states of one run.
 *
 * A run that cannot go on waits for a human: it is "paused", not
 * "terminated". A run that is over is "completed" or "failed".
 */
export type RunState = "active" | "paused" | "completed" | "failed";

/**
 * The states of one dispatch.
 *
 * "claimed" is the state that is written before the host talks to the
 * session: from that moment on the dispatch may have reached the role, so
 * a crash never turns it back into a first attempt.
 */
export type DispatchStatus =
  | "prepared"
  | "claimed"
  | "sent"
  | "acknowledged"
  | "unknown"
  | "completed"
  | "failed"
  | "rejected";

/** The scope a human granted to one task. */
export interface TaskPolicy {
  readonly roleWrites?: Partial<Record<WorkLoopRole, readonly string[]>>;
  readonly roleCommands?: Partial<Record<WorkLoopRole, readonly string[]>>;
  /** The paths the roles may write, relative to the project root. */
  readonly files: readonly string[];
  /** The commands the roles may run. */
  readonly commands: readonly string[];
  /** The hosts the roles may reach. */
  readonly network: readonly string[];
  /**
   * The paths each role may read, relative to the project root.
   *
   * A path rule is a prefix rule: `docs` covers `docs/a.md` and
   * `docs/b/c.md`. The grant is per role, because a role may read the
   * rules of the project and not the material of another role.
   *
   * The grant is what the host checks the extra index bodies against:
   * a body that no role of the run may read is refused, not written.
   */
  readonly read?: Partial<Record<WorkLoopRole, readonly string[]>>;
  /** The number of dispatches the run may spend. */
  readonly budget: number;
  /**
   * The wall-clock budget of the run, in milliseconds.
   *
   * The budget covers the whole life of the run, the time it spends paused
   * included. A restart does not give the run a new budget: the deadline
   * is written on disk when the run starts.
   */
  readonly wallClockMs: number;
  /**
   * The deadline of one request to the port, in milliseconds.
   *
   * Every call to the port is bounded. A call that does not answer in
   * time leaves the dispatch unknown, never half done.
   */
  readonly requestTimeoutMs: number;
  /**
   * The characters a human granted to this run on top of the volume cap of
   * the protocol.
   *
   * The cap of the protocol is the default and it stays the default: only
   * an explicit, recorded owner grant raises the room of one run, and the
   * grant is the only thing that put the value here.
   */
  readonly additionalEnvelopeCharacters?: number;
}

/**
 * The proof that one native binding was checked.
 *
 * A native binding is not a fact of the model and not a fact of the
 * runtime: it is a fact of a read-back of the session that the host made
 * itself. The proof says what was read and what was expected, so that a
 * reader may check it.
 */
export interface NativeBindingProof {
  /** The moment the proof was made. */
  readonly verifiedAt: string;
  /** The directory the session was read back at. */
  readonly directory: string;
  /** The agent of the session, as the runtime names it. */
  readonly agent: string;
  /** The session is a top-level session and not a child of another one. */
  readonly topLevel: true;
  /** The model of the session, when the runtime carries one. */
  readonly model?: { readonly providerId: string; readonly modelId: string };
  /** What was read back and what was expected. */
  readonly evidence: readonly string[];
}

/** One confirmed role binding of the host. */
export interface RoleBinding {
  readonly role: WorkLoopRole;
  readonly sessionId: string;
  /**
   * Whether this binding is a synthetic stand-in.
   *
   * A binding that is not synthetic is a native binding, and it has to
   * carry the proof of its read-back. A synthetic binding may not carry
   * one: a stand-in may not pretend to be a native session.
   */
  readonly synthetic: boolean;
  /** The proof of the read-back; a native binding carries one. */
  readonly nativeProof?: NativeBindingProof;
}

/**
 * The states of one persisted binding.
 *
 * The states tell apart a step that was **not** attempted from a step that
 * may have reached the runtime:
 *
 * - "planned": the host intends to bind the role to the session and has
 *   not called the runtime yet. Only this state may lead to a create.
 * - "creating": the host called the runtime and does not know the answer.
 *   The session may exist all the same.
 * - "unknown": the answer of the runtime was lost or refused and the
 *   read-back did not show the session. The session may exist all the
 *   same, so the host does not create it again.
 * - "ready": the session was read back and matched what the host expected.
 * - "conflict": the session is not the session the host asked for. A
 *   human decides; the host does not repair a conflict by itself.
 * - "recheck": a human decided that the host may **look at the session
 *   that is already there** once more. It is not a permission to create:
 *   the host reads the session back, and a session that is not there
 *   keeps the binding blocked.
 */
export type BindingState =
  | "planned"
  | "creating"
  | "ready"
  | "unknown"
  | "conflict"
  | "recheck";

/** One persisted binding of a team. */
export interface BindingRecord {
  /** The key of the team the binding belongs to. */
  readonly teamKey: string;
  readonly role: WorkLoopRole;
  readonly sessionId: string;
  readonly state: BindingState;
  readonly directory: string;
  readonly agent: string;
  /** The model of the session, as the text of the read-back. */
  readonly model: string;
  /** What was read back and what was expected. */
  readonly evidence: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}


/**
 * The paths of the contract material of one round.
 *
 * The material of the contract of a round is not inside the project of the
 * round: the workspace of the reviewer and the checklist of the round are
 * files of the machine, and the ledger of the tasks and the ledger of the
 * rounds are files of the project that the read face of a role does not
 * cover. A path that is not there is a field that does not exist for the
 * round, and the host writes `null` for it.
 *
 * The paths are absolute paths or paths relative to the project. The host
 * writes them into the channel of the run in the form a role may open them
 * in: a path inside the project is written relative to the project, and a
 * path outside it is written as it is.
 */
export interface ContractReadPaths {
  /** The workspace of the reviewer of the round. */
  readonly reviewer_workspace?: string;
  /** The checklist that the round has to verify. */
  readonly acceptance_checklist?: string;
  /** The ledger of the tasks of the project, which holds the card of the task. */
  readonly task_card?: string;
  /** The ledger of the real rounds of the project. */
  readonly round_registry?: string;
  /** The register of the readings, in the data root of the machine. */
  readonly reading_register?: string;
}

export interface WorkLoopStartInput {
  /** The task contract a human provided. */
  readonly taskRef: string;
  /** The project the task belongs to. */
  readonly projectRef: string;
  /**
   * The directory of the project that a human authorized.
   *
   * The host reads the project rules of the run inside this directory
   * and hands them to the roles. A run without this directory may not
   * be started: a role that has no tool may not read the rules of the
   * project itself.
   */
  readonly projectDir: string;
  /**
   * The directory in which the state of the runtime lives.
   *
   * The state of the runtime is the lease of the team, the progress
   * snapshot and the file of the work loop. It is the project directory
   * itself when the field is absent, and a run that keeps the code of the
   * product apart from MAEF names it explicitly.
   */
  readonly stateDir?: string;
  /** The Core store and epoch the host is bound to. */
  readonly coreStoreId: string;
  readonly coreEpoch: string;
  /** The task text a human provided. */
  readonly taskInput: string;
  /** The three confirmed role bindings. */
  readonly roles: readonly RoleBinding[];
  /** The scope a human granted. */
  readonly policy: TaskPolicy;
  /**
   * Extra index bodies that the host writes into the run.
   *
   * A body is a path relative to the project directory. The host reads
   * it, writes it into the run directory and puts a row for it into the
   * index of the run, so that the roles may read the material that the
   * task named and the host did not put into the project rules.
   *
   * A body that is outside the read surface of the roles of the run is
   * refused: the host writes no body it may not hand out.
   */
  readonly extraIndexBodies?: readonly string[];
  /**
   * The paths of the contract material of the round.
   *
   * The host writes them into the channel of the run, and the channel
   * travels with every message of the run: a role that reads one message
   * knows where the material of the contract of the round is, and it does
   * not have to ask for it.
   *
   * The paths grant nothing: a path that lies outside the read face of a
   * role is carried in the message itself, and the read face of the role
   * is not widened by it.
   */
  readonly contractReadPaths?: ContractReadPaths;
}

export interface RunRecord {
  readonly runId: string;
  /**
   * The id of the normative asset that this run is bound to.
   *
   * A run is bound to one version and one digest of the asset: the rules
   * of the roles of this run are the rules of that version and not of
   * another one.
   */
  readonly baselineId: string;
  /** The version of the normative content that this run is bound to. */
  readonly baselineVersion: string;
  /** The digest of the bytes of the asset that this run is bound to. */
  readonly baselineSha256: string;
  readonly taskRef: string;
  /** The task text a human provided; the host carries it over to the roles. */
  readonly taskInput: string;
  readonly projectRef: string;
  /**
   * The directory of the project that a human authorized.
   *
   * The rules of the project are read inside it. A file of an older
   * version carries no directory and stays empty: the run of such a file
   * is blocked by the check of the views.
   */
  readonly projectDir: string;
  /**
   * The directory in which the state of the runtime lives.
   *
   * A run of an older version carries no state directory and keeps the
   * state in the project directory, which is where it always was.
   */
  readonly stateDir: string;
  readonly coreStoreId: string;
  readonly coreEpoch: string;
  /** The scope a human granted to this task. */
  readonly policy: TaskPolicy;
  /**
   * The paths of the contract material of the round.
   *
   * They are kept with the run, so that a host that restarts writes the
   * same channel as the host that started the run. A run of an older file
   * carries none of them, and its channel is empty.
   */
  readonly contractReadPaths?: ContractReadPaths;
  readonly state: RunState;
  readonly budgetTotal: number;
  readonly budgetReserved: number;
  readonly budgetConsumed: number;
  /** The moment the run started; the wall clock starts here. */
  readonly startedAt: string;
  /** The moment the run runs out of wall clock. */
  readonly deadlineAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * The content identity of the view of one role of a run.
 *
 * A run binds the contract and the view that its roles were given: the
 * digest of the contract document that the host parsed and the digest of
 * the profile that the host wrote. A restart that finds another content
 * blocks the run instead of sending another format under the same
 * binding.
 *
 * The view of a role has **two tracks**, and they are told apart on
 * purpose:
 *
 * - The **rule track** holds the authoritative material of the project:
 *   the constitution and the card of the task, as they were when the run
 *   was bound. A rule track that changed is a refusal: the run keeps the
 *   rules that its roles were given.
 * - The **derived track** holds what the implementation derives from that
 *   material: the facts that the host assembled into the view and the set
 *   of fields that the contract of the version of the role names. A
 *   derived track that changed is not a refusal: an implementation that
 *   changed its own assembly may not take away the right of a run to go
 *   on. The change is written into the ledger of the run, item by item,
 *   so that a human can read it afterwards.
 */
export interface RoleViewRecord {
  readonly role: WorkLoopRole;
  /** The name of the contract of the root that the role answers with. */
  readonly contractSchema: string;
  /** The digest of the contract document that the host parsed. */
  readonly contractSha256: string;
  /** The digest of the profile of the role that the host wrote. */
  readonly viewSha256: string;
  /** The digest of the rule track of the view of the role. */
  readonly ruleSha256: string;
  /** The rule track itself, as canonical JSON; it names what changed. */
  readonly ruleJson: string;
  /** The digest of the derived track of the view of the role. */
  readonly derivedSha256: string;
  /** The derived track itself, as canonical JSON; it names what changed. */
  readonly derivedJson: string;
}

/**
 * The content identity of the facts of one role of a run.
 *
 * The facts of a project are checked by the host and delivered to every
 * role of the run. The row is the binding of the run to that material: the
 * digest of the manifest that was checked and the digest of the views that
 * were delivered. A run whose manifest or whose sources changed since the
 * run was bound to them is blocked and not continued with another version
 * of the facts.
 */
export interface FactViewRecord {
  readonly role: WorkLoopRole;
  /** The name of the document of the facts that the host checked. */
  readonly contractSchema: string;
  /** The digest of the bytes of the manifest of the facts. */
  readonly contractSha256: string;
  /** The digest of the views of the facts that the host delivered. */
  readonly viewSha256: string;
}

export interface DispatchRecord {
  readonly dispatchId: string;
  readonly runId: string;
  readonly seq: number;
  readonly source: DispatchSource;
  readonly targetRole: WorkLoopRole;
  readonly targetSessionId: string;
  readonly messageKey: string;
  /** The epoch of the owner that prepared the dispatch. */
  readonly ownerEpoch: string;
  readonly status: DispatchStatus;
  readonly intentRef: string | null;
  readonly reportRef: string | null;
  /**
   * Why the host refused the answer of this dispatch.
   *
   * A dispatch that is rejected without a reason is a dispatch that
   * cannot be read afterwards: nobody can tell whether the role answered
   * badly or the host refused a good answer. The reason is the fixed
   * code of the refusal and never the output of the child process.
   */
  readonly rejectReason: string | null;
  readonly budgetCost: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ReportRecord {
  readonly reportId: string;
  readonly runId: string;
  readonly dispatchId: string;
  readonly role: WorkLoopRole;
  readonly sessionId: string;
  readonly body: Record<string, unknown>;
  readonly createdAt: string;
}

export interface PauseRecord {
  readonly pauseId: string;
  readonly runId: string;
  readonly dispatchId: string | null;
  readonly reason: string;
  readonly knownState: string;
  readonly unknownEffects: readonly string[];
  readonly nextSteps: readonly string[];
  readonly evidence: readonly string[];
  readonly inputRefs: readonly { readonly kind: string; readonly ref: string; readonly version: string | null }[];
  readonly createdAt: string;
}

export interface EventRecord {
  readonly seq: number;
  readonly kind: string;
  readonly detail: Record<string, unknown>;
  readonly createdAt: string;
}

/**
 * The shape of a progress notification, as the contract of the task names it.
 *
 * A progress notification is a JSON object that a role writes into the body
 * of one of its outputs while it is at work. The object carries a `kind`
 * that is `progress` and a `summary` that is a text that says something; the
 * optional `checkpoint` names the point of the task card the role reached.
 *
 * The string is the **one** shape of the contract of the task: the condition
 * of the progress trigger of the contract carries it word for word, so that
 * a role that reads the contract reads the shape it has to write, and so
 * that a test may compare the two byte for byte.
 */
export const PROGRESS_NOTIFICATION_SHAPE =
  '{"kind":"progress","summary":"<a non-empty text>","checkpoint":"<an optional non-empty text>"}';

/**
 * One progress notification of a role.
 *
 * A progress notification is not a delivery and not a request for a pause:
 * it is the third kind of message of a role, and it costs no dispatch, no
 * budget and no call of the Orchestrator. The host writes one event for it
 * (`progress.notified`) and nothing else.
 */
export interface ProgressNotification {
  /** The role that wrote the notification. */
  readonly role: WorkLoopRole;
  /** The dispatch the notification belongs to. */
  readonly dispatchId: string;
  /** The message of the session that carries the notification. */
  readonly messageId: string;
  /** The channel of the notification; it is always `progress`. */
  readonly channel: "progress";
  /** What the role says it did, in its own words. */
  readonly summary: string;
  /** The checkpoint of the task card the role reached, when it named one. */
  readonly checkpoint?: string;
}

/**
 * The four triggers of a checkpoint, word for word.
 *
 * A trigger says **why** a checkpoint was written:
 *
 * - `compaction`: the context of the role was compressed. It enters **only**
 *   by an explicit declaration of the role and never by an inference of the
 *   host.
 * - `model_switch`: the session of the role runs on another model.
 * - `session_end`: the session of the role is over.
 * - `fault`: the outcome of the dispatch is not known.
 */
export const CHECKPOINT_TRIGGERS = ["compaction", "model_switch", "session_end", "fault"] as const;
export type CheckpointTrigger = (typeof CHECKPOINT_TRIGGERS)[number];

/**
 * One artifact of a checkpoint.
 *
 * The path and the digest are the two facts of a delivered file: the path
 * says where it is and the digest says what its bytes are.
 */
export interface CheckpointArtifact {
  readonly path: string;
  /** The digest of the bytes of the file: 64 hexadecimal characters. */
  readonly sha256: string;
}

/**
 * One checkpoint of a run.
 *
 * A checkpoint is the state of a run at a moment, written down so that
 * another hand may take it over: the rules, the task, the code version, what
 * is done, what is open, what is blocked, what is unknown and what was
 * delivered.
 *
 * The field names are the ones of the contract of the task and they are not
 * changed here. The `digest` is the digest of the object itself: it is
 * computed over every other field, so that a reader may check that the
 * checkpoint was not touched after it was written.
 */
export interface Checkpoint {
  readonly checkpoint_id: string;
  readonly run_id: string;
  /** The dispatch the checkpoint belongs to; it may be `null`. */
  readonly dispatch_id: string | null;
  readonly role: WorkLoopRole;
  readonly created_at: string;
  readonly trigger: CheckpointTrigger;
  readonly task_ref: string;
  readonly rules_digest: string;
  readonly code_version: string;
  /** What is done. */
  readonly done: readonly string[];
  /** What is still open. */
  readonly open: readonly string[];
  /** What is blocked, when something is. */
  readonly blocked: string | null;
  /** What is not known. */
  readonly unknown: readonly string[];
  /** What was delivered. */
  readonly artifacts: readonly CheckpointArtifact[];
  /** The digest of the object itself, over every other field. */
  readonly digest: string;
}

/**
 * One checkpoint, as the ledger holds it.
 *
 * The row of the ledger carries the fields the events carry and the body of
 * the checkpoint itself: a reader may check the body against the digest
 * without opening another file.
 */
export interface CheckpointRecord {
  readonly checkpoint_id: string;
  readonly run_id: string;
  readonly dispatch_id: string | null;
  readonly role: string;
  readonly trigger: string;
  readonly digest: string;
  readonly created_at: string;
  readonly body: Record<string, unknown>;
}

/**
 * One item of the checklist of a handover.
 *
 * The item names one fact of the handover and asks the new hand to confirm
 * it. The `source` is the name of the item of the pack the question is
 * about.
 */
export interface HandoffChecklistItem {
  /** The id of the item: `h1` up to `h8`. */
  readonly id: string;
  /** The question the new hand answers; it is never empty. */
  readonly question: string;
  /** The name of the item of the pack the question is about. */
  readonly source: string;
}

/**
 * The handover pack of one checkpoint.
 *
 * The pack holds the eight facts a new hand needs and the checklist of the
 * eight questions it has to answer before it goes on. It is a **copy** of
 * the facts of the checkpoint: the pack adds no fact of its own.
 */
export interface HandoffPack {
  readonly rules_digest: string;
  readonly task_ref: string;
  readonly code_version: string;
  /** The delivered artifacts; they come from the `artifacts` of the checkpoint. */
  readonly delivered: readonly CheckpointArtifact[];
  readonly done: readonly string[];
  readonly open: readonly string[];
  readonly blocked: string | null;
  readonly unknown: readonly string[];
  readonly checklist: readonly HandoffChecklistItem[];
}

/**
 * One acknowledgement of one item of a checklist.
 *
 * The role that takes over writes them: one object per item, and the item
 * is confirmed with `ok = true` or refused with `ok = false`.
 */
export interface HandoffAck {
  readonly checkpoint_id: string;
  readonly item_id: string;
  readonly ok: boolean;
}

/** What a host sees when it asks about one run. */
export interface RunStatus {
  readonly run: RunRecord;
  readonly dispatches: readonly DispatchRecord[];
  readonly reports: readonly ReportRecord[];
  readonly pauses: readonly PauseRecord[];
  readonly events: readonly EventRecord[];
  /** The dispatches that are still open. */
  readonly outstanding: readonly DispatchRecord[];
  /** The reason the run cannot continue on its own, if it cannot. */
  readonly blockedReason: string | null;
}
