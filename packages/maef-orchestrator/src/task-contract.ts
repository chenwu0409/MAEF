/**
 * The task contract of one assignment.
 *
 * A role that receives an instruction without a contract has to guess what
 * the task is, what it may write, what it has to deliver and when it has
 * to report. The contract answers those questions in one document, and the
 * document is checked against the contract of the repository
 * (`schemas/task-contract.schema.json`) before it is delivered.
 *
 * The rules of this module:
 *
 * - **The contract is built by the host.** The host reads the card of the
 *   task, the scope a human granted and the material of the project, and it
 *   writes the contract itself. The role never writes its own contract.
 * - **The contract is checked before it is delivered.** A contract that does
 *   not satisfy the schema of the repository is never sent: a role that got
 *   a contract of another shape got a promise that nobody keeps.
 * - **The contract travels on its own channel.** It is written into the
 *   task input of the assignment. It is not a fact of the manifest of the
 *   project and it is not a project rule: the two channels have different
 *   rules, and a contract in the channel of the facts would be judged by
 *   the rules of the facts.
 * - **The three kinds of message are apart.** The contract names the three
 *   kinds of message a role may send: a progress notification, a request
 *   for a pause and a delivery. A progress notification costs no dispatch
 *   and no call of the Orchestrator; that is written in the contract and
 *   not only in a text.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { WorkLoopError } from "./errors.js";
import { validateAgainstSchema, type SchemaRegistry, type SchemaViolation } from "./schema.js";
import { PROGRESS_NOTIFICATION_SHAPE } from "./types.js";

/** The name of the schema of the task contract. */
export const TASK_CONTRACT_SCHEMA_NAME = "task-contract";

/**
 * The version of the contract of the task.
 *
 * The version `0.2.0` added the triggers of the reports: the conditions
 * under which a role reports in the middle of its work, and the fact that
 * a progress notification costs no dispatch. The version `0.3.0` added the
 * channel of the requests: a command that the contract does not grant may
 * be asked for, the request is written down and it reaches the owner, and
 * the host grants nothing because of it.
 */
export const TASK_CONTRACT_SCHEMA_VERSION = "0.3.0";

/** The three kinds of message a role may send. */
export const TASK_CONTRACT_CHANNELS = ["progress", "pause", "report"] as const;
export type TaskContractChannel = (typeof TASK_CONTRACT_CHANNELS)[number];

/** One trigger of a report of the middle of the work. */
export interface TaskContractTrigger {
  /** The kind of message the trigger asks for. */
  readonly channel: TaskContractChannel;
  /** The condition under which the role sends that message. */
  readonly condition: string;
  /**
   * Whether the message costs a new dispatch.
   *
   * A progress notification is written on the path of the progress of the
   * run and costs nothing: no dispatch, no budget and no call of the
   * Orchestrator. A request for a pause needs a decision of the
   * Orchestrator, and a decision is a dispatch.
   */
  readonly requires_new_dispatch: boolean;
}

/**
 * The triggers of the reports of the contract.
 *
 * The three kinds of message are written down and are apart: a role that
 * is at work writes a progress notification, a role that is blocked asks
 * for a pause, and a role that is done writes the delivery.
 *
 * The condition of the progress trigger carries the **shape** of the
 * notification, word for word as the code has it
 * ({@link PROGRESS_NOTIFICATION_SHAPE}): a role that reads the contract
 * reads the JSON object it has to write, and a test may compare the two
 * byte for byte. The shape travels on the channel of the contract only —
 * the task input of the assignment — and never as a project rule.
 */
export function reportingTriggers(): readonly TaskContractTrigger[] {
  return [
    {
      channel: "progress",
      condition:
        `the role reached a checkpoint of the task card and wants to say what it did; the notification is a JSON object in the body of an output of the session and it has this shape: ${PROGRESS_NOTIFICATION_SHAPE}; the notification is written on the progress path of the run and costs no dispatch and no call of the Orchestrator`,
      requires_new_dispatch: false,
    },
    {
      channel: "pause",
      condition:
        "the role needs a wider scope, an ambiguity that changes the result, or more time or budget than the contract grants; the request is a decision of the Orchestrator",
      requires_new_dispatch: true,
    },
    {
      channel: "report",
      condition:
        "the role wrote the expected outputs and ran the verification commands; the delivery is the report of the contract of the role",
      requires_new_dispatch: false,
    },
  ];
}

/** One input of the task contract. */
export interface TaskContractInputEntry {
  /** The path of the input, relative to the root of the project. */
  readonly path: string;
  /** The digest of the content of the input. */
  readonly sha256: string;
  /** The kind of the material of the input. */
  readonly media_type: string;
  /** What the input is. */
  readonly description: string;
}

/** What the host needs to build the contract of one assignment. */
export interface TaskContractInput {
  /** The id of the run the assignment belongs to. */
  readonly runId: string;
  /** The reference of the project. */
  readonly projectRef: string;
  /** The reference of the task. */
  readonly taskRef: string;
  /** The role the assignment is written to. */
  readonly role: "builder" | "guardian";
  /** The instruction of the Orchestrator. */
  readonly objective: string;
  /** The id of the dispatch the contract belongs to. */
  readonly dispatchId: string;
  /** The moment the contract was made. */
  readonly createdAt: string;
  /** The moment the contract is not valid any more. */
  readonly expiresAt: string;
  /** The acceptance criteria of the task. */
  readonly acIds: readonly string[];
  /** The material the role needs, with its digest. */
  readonly inputs: readonly TaskContractInputEntry[];
  /** The paths the role may write. */
  readonly allowedWritePaths: readonly string[];
  /** The commands the role may run, as argument lists. */
  readonly allowedCommands: readonly (readonly string[])[];
  /** Whether the role may reach a host. */
  readonly network: "deny" | "approved_endpoints_only";
  /** The outputs the role has to deliver. */
  readonly expectedOutputs: readonly string[];
  /** The commands that verify the delivery, as argument lists. */
  readonly verificationCommands: readonly (readonly string[])[];
  /**
   * The channel of the requests, when the role walks a limited list of
   * commands.
   *
   * The channel is written into the contract when it is open for the role:
   * the role reads how it asks for a command that the contract does not
   * grant, and it reads that the host grants nothing because of a request.
   */
  readonly commandRequestChannel?: {
    readonly available: boolean;
    readonly reportField: string;
    readonly rule: string;
  };
  /** The digest of the ledger of the tasks of the project. */
  readonly sopTaskSha256: string;
  /** The time one request to the role may take, in seconds. */
  readonly timeoutSeconds: number;
}

/**
 * The contract of one assignment.
 *
 * The contract is a plain object: it is the document of the schema of the
 * repository and nothing else.
 */
export function buildTaskContract(input: TaskContractInput): Record<string, unknown> {
  return {
    schema_version: TASK_CONTRACT_SCHEMA_VERSION,
    contract_id: `contract-${input.dispatchId}`,
    project_id: identifierOf(input.projectRef, "project"),
    task_id: identifierOf(input.taskRef, "task"),
    created_at: input.createdAt,
    expires_at: input.expiresAt,
    role: input.role,
    workspace_id: `workspace-${input.runId}`,
    sop_task_file: ".sop/tasks.json",
    sop_task_sha256: input.sopTaskSha256,
    objective: input.objective,
    ac_ids: uniqueIdentifiers(input.acIds, "AC-UNSPECIFIED"),
    inputs: input.inputs.map((entry) => ({ ...entry })),
    allowed_write_paths: [...input.allowedWritePaths],
    allowed_commands: input.allowedCommands.map((command) => [...command]),
    network: input.network,
    approval_ids: [],
    expected_outputs: [...input.expectedOutputs],
    verification_commands: input.verificationCommands.map((command) => [...command]),
    ...(input.commandRequestChannel
      ? {
          command_request_channel: {
            available: input.commandRequestChannel.available,
            report_field: input.commandRequestChannel.reportField,
            rule: input.commandRequestChannel.rule,
          },
        }
      : {}),
    budget: {
      timeout_seconds: input.timeoutSeconds,
      max_retries: 2,
    },
    security: {
      default_deny: true,
      production_access: false,
      deploy: false,
      publish: false,
      git_push: false,
      secrets_to_model: false,
      data: "synthetic_only",
    },
    reporting_triggers: reportingTriggers().map((trigger) => ({ ...trigger })),
  };
}

/**
 * Check a contract against the contract of the repository.
 *
 * The registry of the schemas is the only door the host has to the
 * contracts: the contract of the task is checked with the same reader that
 * checks every other document of the run.
 */
export function validateTaskContract(
  registry: SchemaRegistry,
  contract: unknown,
): SchemaViolation[] {
  const schema = registry.load(TASK_CONTRACT_SCHEMA_NAME);
  return validateAgainstSchema(contract, schema, { registry, root: schema });
}

/**
 * The text that carries the contract to the role.
 *
 * The text of the human comes first and the contract comes after it: the
 * role reads the task of the human and the terms of the task. The contract
 * is written as JSON, so that a role may read it and a test may find it.
 *
 * **This renderer is the one of the delivery of F-10 and it is not the one
 * of the host any more.** The host writes the contract to a file of the
 * run and names the file in the index of the task input
 * ({@link renderTaskInput}): a message that carries the whole contract as
 * a text carries the whole contract again for every role and every round.
 * The renderer stays here because it is the shape of a contract that a
 * reader of the repository expects, and because a host outside this
 * package may still read it.
 */
export function renderTaskContract(contract: Record<string, unknown>, taskInput: string): string {
  const body = JSON.stringify(contract, null, 2);
  const text = [
    taskInput,
    "",
    "--- task contract (built and checked by the host) ---",
    "The contract below is the task contract of this assignment. It is checked",
    "against schemas/task-contract.schema.json before it was written here.",
    body,
  ].join("\n");
  if (text.length > MAX_TASK_INPUT_LENGTH) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the task contract and the task text hold ${text.length} characters and do not fit into the task input of a message`,
      { length: text.length },
    );
  }
  return text;
}

/**
 * The largest text that the task input of a message may hold.
 *
 * The task input carries the task book of the round in it, so this limit
 * is the book plus the index and the readings of the host. The book
 * itself is bounded by the contract of the host
 * (`TASK_INPUT_MAX_CHARS` of the runner); this number is the room that
 * the rest of the task input needs around it.
 */
export const MAX_TASK_INPUT_LENGTH = 30_000;

/**
 * The longest text of a human that the host carries over as it is.
 *
 * The task text of a message is the text of a human, and the host
 * transmits it: the host never writes a task of a role, a review or a
 * conclusion of its own. A text that is **one sentence** is that: it is
 * carried over word for word, and the role reads it as it was written.
 *
 * A text that is longer than this is a **document** — a task book. A
 * document does not travel inside a message: the host writes it into the
 * run directory and the message names the file, its size and its digest in
 * the index of the task input. The role opens the file itself.
 */
export const MAX_TASK_SENTENCE_LENGTH = 400;

/**
 * One entry of the index of the task input.
 *
 * The entry names a body that the message does not carry: the path of the
 * body, one line that says what it is, how many characters it has, the
 * digest of its bytes and which part of it the role has to read. The five
 * elements are the whole contract of an entry: an index that names a body
 * without saying how big it is and what its digest is is a name that
 * nobody may check.
 */
export interface TaskInputIndexEntry {
  /**
   * The path of the body.
   *
   * The path is relative to the root of the project when the body is
   * inside the project, and absolute when it is not.
   */
  readonly path: string;
  /** One line that says what the body is. */
  readonly summary: string;
  /** The number of characters of the body. */
  readonly chars: number;
  /** The digest of the bytes of the body. */
  readonly sha256: string;
  /** Which part of the body the role has to read. */
  readonly section: string;
}

/**
 * One body that the message carries itself.
 *
 * A body that the role may not open is carried in the message: the index
 * alone would name a file that the role cannot read, and a task that a
 * role cannot read is a task that nobody has.
 */
export interface TaskInputInlineBody {
  /** What the body is, in one line. */
  readonly label: string;
  /** The content of the body, as the host read it. */
  readonly content: string;
}

/** What the host needs to write the task input of one message. */
export interface TaskInputRenderOptions {
  /** The one sentence that says what this round is about. */
  readonly sentence: string;
  /** The bodies that the message names and does not carry. */
  readonly entries: readonly TaskInputIndexEntry[];
  /**
   * The bodies that the message carries itself.
   *
   * A body is carried when the role may not open it: the read face of a
   * role is a set of paths **inside the project**, and the task book of a
   * round lives in the run directory of the round, which is outside the
   * project. The host therefore hands the book over in the message
   * instead of naming a file the runtime would refuse to open.
   */
  readonly inline?: readonly TaskInputInlineBody[];
  /** The number of this round for the role that the message is written to. */
  readonly round: number;
  /** What this round adds to the rounds before it. */
  readonly increment: string;
  /**
   * Where the window of the role stands, in one line.
   *
   * The line is the reading of the host and the action of the band: a
   * role that reads it knows whether it has to cut its payload, to hand
   * over or to wrap up. It is absent when the host has no reading.
   */
  readonly waterLevel?: string;
  /**
   * Where the role has read, and what changed since it read it.
   *
   * The section names the bodies that are new or that changed, and the
   * bodies that the role already has: a body that did not change is not
   * opened again.
   */
  readonly readPosition?: string;
  /**
   * Where the stage of the run stands, in the words of the host.
   *
   * The section is the reading of the host about the stage of the run: the
   * rule of the stage, the role that may be dispatched now and the ids
   * that a decision may name as its knowledge. It is absent when the host
   * has no reading, and it is written only for the role that decides.
   */
  readonly stageReading?: string;
  /**
   * The counts of the machine's own decisions, as the host read them.
   *
   * The section carries the four counts of the stage five (how many times
   * the machine decided on its own, how many times it stopped and asked the
   * owner, how many times it decided outside the list of the owner and how
   * many times the fallback rule really stopped the run). They live in the
   * ledger of the machine, and a role may not open that ledger: the host
   * therefore projects the numbers into the message, so that a role reads
   * a number and not a permission error.
   */
  readonly machineReading?: string;
}

/**
 * The task input of a message: one sentence, an index and the increment.
 *
 * The task input does **not** carry the text of the task book and does not
 * carry the contract of the assignment. It carries a sentence that says
 * what the round is about, an index that names the bodies that the role
 * may read (with the size and the digest of every one of them) and the
 * increment of the round: what this round adds to the rounds before it.
 *
 * The bodies of the index are real files: the host writes them before it
 * writes the message, and the digest of the index is the digest of the
 * bytes on the disk.
 *
 * One body does not travel by name: the task book of a round lives in the
 * run directory of the round, and the run directory is outside the project
 * of the round, while the read face of a role is a set of paths inside the
 * project. The runtime refuses to open a file outside the session
 * directory, so a book that is only named in the index is a book that no
 * role ever sees. The host therefore carries the book of the round **in**
 * the message, and the index still names the file and its digest, so that
 * the reader may check the two against each other.
 */
export function renderTaskInput(options: TaskInputRenderOptions): string {
  const lines: string[] = [];
  lines.push(options.sentence);
  lines.push("");
  lines.push("--- 索引：下面只给路径与摘要，正文在那些文件里 ---");
  lines.push("| # | 路径 | 一行摘要 | 字符数 | sha256 | 分段指引 |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  options.entries.forEach((entry, index) => {
    lines.push(
      [
        `| ${index + 1}`,
        ` | ${cellOf(entry.path)}`,
        ` | ${cellOf(entry.summary)}`,
        ` | ${entry.chars}`,
        ` | ${entry.sha256}`,
        ` | ${cellOf(entry.section)} |`,
      ].join(""),
    );
  });
  lines.push("");
  if (options.inline !== undefined && options.inline.length > 0) {
    lines.push("--- 正文随件送达（下面这些文件的路径不在你的读面里，原文随本条消息送达）---");
    for (const body of options.inline) {
      lines.push("");
      lines.push(`### ${body.label}`);
      lines.push(body.content);
    }
  }
  lines.push("");
  lines.push(`--- 本轮增量（第 ${options.round} 轮）---`);
  lines.push(options.increment);
  if (options.waterLevel !== undefined && options.waterLevel.trim() !== "") {
    lines.push("");
    lines.push("--- 水位（宿主自有读数）---");
    lines.push(options.waterLevel);
  }
  if (options.readPosition !== undefined && options.readPosition.trim() !== "") {
    lines.push("");
    lines.push("--- 已读位置 ---");
    lines.push(options.readPosition);
  }
  if (options.stageReading !== undefined && options.stageReading.trim() !== "") {
    lines.push("");
    lines.push("--- 阶段读数（宿主自有读数）---");
    lines.push(options.stageReading);
  }
  if (options.machineReading !== undefined && options.machineReading.trim() !== "") {
    lines.push("");
    lines.push("--- 机器读数（宿主自有读数）---");
    lines.push(options.machineReading);
  }
  const text = lines.join("\n");
  if (text.length > MAX_TASK_INPUT_LENGTH) {
    throw new WorkLoopError(
      "SCHEMA_ERROR",
      `the task input holds ${text.length} characters and does not fit into the task input of a message`,
      { length: text.length },
    );
  }
  return text;
}

/**
 * One cell of the table of the index.
 *
 * A cell is one line: a bar in the text of a cell would break the table,
 * and a line break in it would break the row.
 */
function cellOf(value: string): string {
  return value.replace(/[|\r\n]+/g, " ").trim();
}

/**
 * The entry of the index of one body.
 *
 * The digest is the digest of the bytes of the body and the number of
 * characters is the number of characters of the body: a reader may check
 * both against the file that the path names.
 */
export function indexEntryOf(
  displayPath: string,
  content: string,
  summary: string,
  section: string,
): TaskInputIndexEntry {
  return {
    path: displayPath,
    summary: cellOf(summary),
    chars: content.length,
    sha256: createHash("sha256").update(content, "utf8").digest("hex"),
    section: cellOf(section),
  };
}

/**
 * Write one body of the index of the task input on the disk.
 *
 * The body is written before the message that names it: an index that
 * names a file that is not there is an index of nothing. The directory of
 * the body is made when it is not there.
 */
export function writeTaskBody(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

/**
 * The digest of the ledger of the tasks of a project.
 *
 * The contract names the ledger of the project and its digest: a role that
 * reads the ledger may check that it reads the ledger of this run.
 */
export function sopTaskDigest(projectDir: string): string {
  const path = join(resolve(projectDir), ".sop", "tasks.json");
  if (!existsSync(path)) {
    throw new WorkLoopError(
      "POLICY_VIOLATION",
      `the ledger of the tasks ${path} is not there in the authorized project; the task contract may not name a digest of it`,
      { projectDir },
    );
  }
  const bytes = readFileSync(path);
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * The shape of an id of the contract.
 *
 * The schema of the repository names the shape of every id of the contract,
 * and the host does not write an id that does not fit it: a contract that
 * does not satisfy the schema is a contract that is never delivered.
 */
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9._-]{0,127}$/;

/**
 * An id that satisfies the schema.
 *
 * A reference that already fits is kept as it is. A reference that does not
 * fit is written down in a shape that does fit, so that the contract of a
 * run is always deliverable; the text of the reference itself stays in the
 * task text of the human and in the card of the task.
 */
export function identifierOf(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (IDENTIFIER.test(trimmed)) return trimmed;
  const cleaned = trimmed.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[^A-Za-z]+/, "");
  const candidate = cleaned === "" ? fallback : cleaned;
  return IDENTIFIER.test(candidate) ? candidate.slice(0, 128) : fallback;
}

/** A list of ids that satisfies the schema: unique and not empty. */
export function uniqueIdentifiers(values: readonly string[], fallback: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const id = identifierOf(value, fallback);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.length > 0 ? out : [fallback];
}

/**
 * The argument list of a command.
 *
 * The schema of the repository carries the commands of the contract as
 * argument lists. The host splits the command of the scope on its spaces
 * and keeps every part as it was written.
 */
export function argvOf(command: string): string[] {
  return command
    .trim()
    .split(/\s+/)
    .filter((part) => part !== "");
}
