/**
 * The contracts of the roles.
 *
 * A role answers with a body. The body of the Orchestrator is an intent,
 * the body of the Builder and of the Guardian is a report. Both are checked
 * against the contracts in the repository root, so the package and the
 * published schemas cannot disagree.
 */

import type { JsonSchema, SchemaRegistry, SchemaViolation } from "./schema.js";
import { hasOwn, validateAgainstSchema } from "./schema.js";
import type { WorkLoopRole } from "./types.js";

export interface IntentDocument {
  readonly schema_version: string;
  readonly run_id: string;
  readonly task_ref: string;
  readonly decision: "dispatch" | "pause" | "summarize";
  readonly knowledge_refs?: readonly string[];
  readonly target_role?: "builder" | "guardian";
  readonly instruction?: string;
  readonly files?: readonly string[];
  readonly read_files?: readonly string[];
  readonly commands?: readonly string[];
  readonly network?: readonly string[];
  readonly prior_reports?: readonly string[];
  readonly reason?: string;
  readonly known_state?: string;
  readonly unknown_effects?: readonly string[];
  readonly next_steps?: readonly string[];
  readonly evidence?: readonly string[];
  /**
   * The plan of the round, as the version 0.2.0 of the intent declares it.
   *
   * The plan is the route and the split of the Orchestrator: the goal as it
   * was understood, the tasks the decision is split into, the routes that
   * verify them and the artifacts that are expected. It says nothing about
   * the design of the target role: the design belongs to that role and is
   * stated in the artifacts of its own report.
   */
  readonly plan?: IntentPlan;
}

/**
 * The plan of the round, as the version 0.2.0 of the intent declares it.
 */
export interface IntentPlan {
  readonly goal?: string;
  readonly tasks?: readonly IntentPlanTask[];
  readonly verification?: readonly IntentPlanVerification[];
  readonly expected_artifacts?: readonly IntentPlanArtifact[];
}

/** One task of the plan of the round. */
export interface IntentPlanTask {
  readonly role?: string;
  readonly objective?: string;
  readonly depends_on?: readonly string[];
}

/** One route of the verification of the plan of the round. */
export interface IntentPlanVerification {
  readonly route?: string;
  readonly command?: string;
  readonly covers?: readonly string[];
}

/** One artifact that the round is expected to produce. */
export interface IntentPlanArtifact {
  readonly kind?: string;
  readonly path?: string;
  readonly purpose?: string;
}

/**
 * One artifact of a delivery, as the version 0.2.0 of the report declares it.
 *
 * The path, the kind and the version of an artifact are facts of the
 * delivery itself: the host hands them on as they are and never presses
 * them into a text.
 */
export interface ReportArtifact {
  readonly kind?: string;
  readonly path?: string;
  readonly version?: string;
  readonly digest?: string;
}

/**
 * One piece of test evidence, as the version 0.2.0 of the report declares it.
 */
export interface ReportTestEvidence {
  readonly command?: string;
  readonly exit_code?: number;
  readonly covers?: readonly string[];
}

/**
 * The evidence of one finding, as the version 0.3.0 of the report declares it.
 *
 * The finding may be reproduced: the way it is reproduced and what was
 * observed are facts of the review and not of the judgment of the host.
 */
export interface ReportFindingEvidence {
  readonly reproduction?: string;
  readonly observed?: string;
  readonly command?: string;
}

/**
 * One finding of the review, as the version 0.3.0 of the report declares it.
 *
 * The finding names the version of the delivery that it is about, the
 * acceptance criteria it belongs to, how severe it is, how it may be
 * reproduced, what is asked of the next role and where it stands. The
 * classification drives the next step and never the verdict of the round:
 * a report with findings is a report of a review that found something, and
 * the host does not read the number of the findings as a verdict.
 */
export interface ReportFinding {
  readonly summary?: string;
  readonly reviewed_version?: string;
  readonly ac_refs?: readonly string[];
  readonly severity?: string;
  readonly evidence?: ReportFindingEvidence;
  readonly recommended_action?: string;
  readonly status?: string;
}

/**
 * One request for a command that is not on the approved list.
 *
 * The reviewer of the round may only walk the approved verification list.
 * When a route of the review needs a command that is not on that list, the
 * reviewer does not run it and does not pretend that it ran it: it writes
 * the request down. The request names the command and the purpose of the
 * run, and the host records it for the owner.
 *
 * A request is not a grant. The host never runs a requested command, never
 * writes a permission rule out of it, and never treats the round as
 * approved because of it: only the owner decides, and the owner decides by
 * amending the grant of the round.
 */
export interface ReportCommandRequest {
  /** The command, the whole string, as it would be run. */
  readonly command: string;
  /** Why the review needs it: the question it answers. */
  readonly purpose: string;
  /** The paths the command would write, as the reviewer declares them. */
  readonly expected_outputs?: readonly string[];
}

/**
 * One reading of a role and the place where it landed.
 *
 * The material of the contract of the round is read by the roles of the
 * round, and a reading that is not written down is a reading that nobody
 * may check. The role writes down where its reading landed: the finding
 * that the reading belongs to, the place where the reading is, and a note
 * of its own.
 *
 * The host registers every entry in the ledger of the machine itself. It
 * writes nothing into the `.sop/` of a project: the ledger of the machine
 * stays in the data root of the machine.
 */
export interface ReportReadingDestination {
  /** The finding that the reading belongs to. */
  readonly finding_id: string;
  /** Where the reading landed. */
  readonly destination: string;
  /** What the reading was, in the words of the role. */
  readonly note?: string;
}

/**
 * The field of the report that carries the readings of the role.
 *
 * The name is one fact and it is written down here, because the contract
 * of the answer and the contract of the envelopes both name it.
 */
export const READING_DESTINATION_FIELD = "reading_destinations";

/**
 * The field of the report that carries the requests of the reviewer.
 *
 * The name is one fact and it is written down here, because three places
 * name it: the contract of the answer, the contract of the assignment and
 * the refusal of the runtime. A channel that is named in three places with
 * three names is not a channel.
 */
export const COMMAND_REQUEST_FIELD = "command_requests";

/**
 * The rule of the channel of the requests.
 *
 * It is the same text in the contract of the answer and in the contract of
 * the assignment: the reviewer reads it in the contract it answers with and
 * it reads it in the contract of its assignment.
 */
export const COMMAND_REQUEST_RULE =
  "a command that is not on the approved verification list is not granted and is not run; " +
  `the reviewer writes the request in the ${COMMAND_REQUEST_FIELD} field of its report, ` +
  "naming the command and the purpose of the run; the host records the request for the owner, " +
  "runs nothing and grants nothing, and only the owner decides, by amending the grant of the round";

/**
 * The verification plan of a role, as the version 0.3.0 of the report
 * declares it: the hypotheses it attacks and the routes it walks besides
 * the ones of the round.
 */
export interface ReportVerificationPlan {
  readonly assumptions?: readonly string[];
  readonly routes?: readonly ReportVerificationRoute[];
}

/** One route of the verification plan of a role. */
export interface ReportVerificationRoute {
  readonly purpose?: string;
  readonly route?: string;
  readonly command?: string;
  readonly covers?: readonly string[];
}

/**
 * The declaration of a round that needs no delivery.
 *
 * The report of the version 0.4.0 carries it when the outcome of the
 * Builder is `no_delivery_required`: it names why the round needs no
 * delivery, what the reviewer is to look at and how the acceptance
 * entries of the round are judged. It is the object of the review of such
 * a round, so that the review is not a review of nothing.
 */
export interface ReportNoDelivery {
  readonly reason: string;
  readonly review_target: string;
  readonly acceptance_basis: string;
}

export interface ReportDocument {
  readonly schema_version: string;
  readonly run_id: string;
  readonly dispatch_id: string;
  readonly role: WorkLoopRole;
  readonly session_id?: string;
  readonly outcome:
    | "delivered"
    | "approved"
    | "defect_found"
    | "needs_rework"
    | "blocked"
    | "no_delivery_required";
  readonly summary: string;
  /**
   * The artifacts of the delivery.
   *
   * The version 0.1.0 of the report carries paths, the version 0.2.0
   * carries objects. Both are carried as they are: the host does not
   * press a structured artifact into a string.
   */
  readonly artifacts?: readonly (string | ReportArtifact)[];
  /**
   * The findings of the role.
   *
   * The version 0.1.0 and the version 0.2.0 of the report write them as
   * texts, and the version 0.3.0 writes them as objects. Both are carried
   * as they are: the host does not press a structured finding into a text.
   */
  readonly findings?: readonly (string | ReportFinding)[];
  /**
   * The requests of the reviewer for the commands that are not on the
   * approved verification list.
   *
   * The version 0.3.0 of the report carries them; the earlier versions do
   * not, and a report of one of them that carries them is refused: the
   * shape of the answer is decided by the version the report names.
   */
  readonly command_requests?: readonly ReportCommandRequest[];
  /** The verification plan of the role, as the version 0.3.0 declares it. */
  readonly verification_plan?: ReportVerificationPlan;
  /** The acceptance criteria or the requirements this delivery answers. */
  readonly ac_refs?: readonly string[];
  /**
   * The declaration of a round that needs no delivery.
   *
   * The version 0.4.0 of the report carries it, and only when the outcome
   * is `no_delivery_required`; the earlier versions do not carry it.
   */
  readonly no_delivery?: ReportNoDelivery;
  /** The commands that were run, with their exit code. */
  readonly test_evidence?: readonly ReportTestEvidence[];
  /** The things this delivery did not cover. */
  readonly limitations?: readonly string[];
  /** The things that are still open. */
  readonly open_items?: readonly string[];
  /**
   * Where the readings of the role landed.
   *
   * The field is optional, and it is optional in every version of the
   * report: a report of a version that does not name it still holds, and
   * the host reads the field when the report carries it.
   */
  readonly reading_destinations?: readonly ReportReadingDestination[];
}

/**
 * The result of reading the answer of a role.
 *
 * The fields that the contract does not declare are dropped before the
 * answer is checked; the result says which ones were dropped, so that the
 * run can record what the role wrote beyond its contract.
 */
export type ParseResult<T> =
  | { readonly ok: true; readonly value: T; readonly dropped?: readonly string[] }
  | {
      readonly ok: false;
      readonly violations: readonly SchemaViolation[];
      /**
       * The names of the fields the answer carried and the contract does
       * not have. They are not dropped: they are reported, so that the run
       * can say what the role wrote beyond its contract.
       */
      readonly dropped?: readonly string[];
    };

/**
 * The name of the contract that the Orchestrator answers with.
 *
 * The host parses the answer of the Orchestrator with this contract and
 * with no other one. The baseline may only name this contract for the
 * Orchestrator: a contract that the host does not parse would be a
 * contract that the role never has to obey.
 */
export const INTENT_SCHEMA_NAME = "work-loop-intent";

/**
 * The name of the contract that the Builder and the Guardian answer with.
 *
 * The host parses the answer of the Builder and of the Guardian with this
 * contract and with no other one.
 */
export const REPORT_SCHEMA_NAME = "work-loop-report";

/**
 * The candidates of the JSON object of a body.
 *
 * A role may wrap its answer in a code fence, in a short sentence, or in a
 * sentence that carries an object of its own before the answer. The reader
 * of the host used to take the **first** `{` and the **last** `}` of the
 * body, so a body that carried a second object was read as one broken
 * object and the run spent one of its repairs on a form of the answer.
 *
 * The candidates are the forms a body may take, in the order in which they
 * are read:
 *
 * 1. the content of a code fence;
 * 2. every **balanced** object of the body, in the order of the body;
 * 3. the whole body.
 *
 * The caller reads the candidates one after the other and keeps the first
 * one that satisfies the contract of the role.
 */
export function extractJsonCandidates(text: string): readonly string[] {
  const trimmed = text.trim();
  if (trimmed === "") return [];
  const candidates: string[] = [];
  const push = (value: string): void => {
    const candidate = value.trim();
    if (candidate === "") return;
    if (!candidates.includes(candidate)) candidates.push(candidate);
  };
  for (const match of trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)) {
    push(match[1] ?? "");
  }
  for (const balanced of balancedObjectsOf(trimmed)) push(balanced);
  push(trimmed);
  return candidates;
}

/**
 * The balanced objects of a text, from the first one to the last one.
 *
 * The reader counts the braces and it reads the strings of the object, so
 * that a brace inside a string is not a brace.
 */
function balancedObjectsOf(text: string): readonly string[] {
  const found: string[] = [];
  let index = 0;
  while (index < text.length && found.length < 8) {
    const start = text.indexOf("{", index);
    if (start < 0) break;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let position = start; position < text.length; position += 1) {
      const character = text[position];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (character === "\\") {
        escaped = true;
        continue;
      }
      if (character === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (character === "{") depth += 1;
      else if (character === "}") {
        depth -= 1;
        if (depth === 0) {
          end = position;
          break;
        }
      }
    }
    if (end < 0) break;
    found.push(text.slice(start, end + 1));
    index = end + 1;
  }
  return found;
}

/**
 * Read the JSON object of a body.
 *
 * A role may wrap its answer in a code fence or in a short sentence. Only
 * the object inside is read; a body without an object is not a decision.
 * The first candidate that is an object is the object of the body.
 */
export function extractJsonObject(text: string): unknown | null {
  for (const candidate of extractJsonCandidates(text)) {
    const parsed = parseJsonObject(candidate);
    if (parsed !== null) return parsed;
  }
  return null;
}

/** The object of a text, when the text is one object of JSON. */
function parseJsonObject(candidate: string): unknown | null {
  try {
    const parsed: unknown = JSON.parse(candidate);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseIntent(text: string, registry: SchemaRegistry): ParseResult<IntentDocument> {
  const schema = registry.load(INTENT_SCHEMA_NAME);
  // The candidates are read one after the other, and the first one that
  // satisfies the contract is the answer of the role. A body that carries
  // an object of its own before its answer is therefore read as its answer
  // and not as a broken answer.
  let failure: ParseResult<IntentDocument> | null = null;
  for (const candidate of extractJsonCandidates(text)) {
    const parsed = parseJsonObject(candidate);
    if (parsed === null) continue;
    // The version of the intent decides whether the decision carries the plan
    // of the round, and that is decided **before** the shape of the intent is
    // checked against the schema: the host has to say what is missing instead
    // of saying that a type does not fit.
    const versioned = checkVersionedIntent(parsed);
    if (versioned.length > 0) {
      failure ??= { ok: false, violations: versioned };
      continue;
    }
    // The intent is read as it is written. A field that the contract of the
    // Orchestrator does not have is not a field the host may drop and read
    // past: the decision stays unreadable, and the Orchestrator is asked for
    // the decision again.
    const violations = validateAgainstSchema(parsed, schema, { registry, root: schema });
    const dropped = dropUnknownFields(parsed, schema).dropped;
    if (violations.length > 0) {
      failure ??= { ok: false, violations, dropped };
      continue;
    }
    return { ok: true, value: parsed as unknown as IntentDocument };
  }
  return failure ?? {
    ok: false,
    violations: [{ path: "$", message: "the body is not a JSON object" }],
  };
}

export function parseReport(text: string, registry: SchemaRegistry): ParseResult<ReportDocument> {
  const schema = registry.load(REPORT_SCHEMA_NAME);
  let failure: ParseResult<ReportDocument> | null = null;
  for (const candidate of extractJsonCandidates(text)) {
    const parsed = parseJsonObject(candidate);
    if (parsed === null) continue;
    // A report that is only off in its shape is normalized before it is
    // checked, and not refused: the role that spent a round of work on a
    // verdict of the review does not lose it because one entry of its
    // evidence carries a field of its own, or because it named a kind of
    // artifact the contract does not know. What the host changed is
    // recorded, and the run says so.
    const lenient = lenientReport(parsed, schema);
    // The version of the report decides which fields it has to carry, and
    // that is decided **before** the shape of the report is checked against
    // the schema: the schema of the version 0.1.0 refuses the artifacts of
    // the version 0.2.0 with a message about a type, and the host has to
    // say what is missing instead.
    const versioned = checkVersionedReport(lenient.value);
    if (versioned.length > 0) {
      failure ??= { ok: false, violations: versioned, dropped: lenient.dropped };
      continue;
    }
    const pruned = dropUnknownFields(lenient.value, schema);
    const violations = validateAgainstSchema(pruned.value, schema, { registry, root: schema });
    if (violations.length > 0) {
      failure ??= {
        ok: false,
        violations,
        dropped: [...lenient.dropped, ...pruned.dropped],
      };
      continue;
    }
    return {
      ok: true,
      value: pruned.value as unknown as ReportDocument,
      dropped: [...lenient.dropped, ...pruned.dropped],
    };
  }
  return failure ?? {
    ok: false,
    violations: [{ path: "$", message: "the body is not a JSON object" }],
  };
}

/**
 * The kinds of artifact the contract of the report declares.
 *
 * A role that names a kind of its own is not refused: the kind becomes
 * `other`, and the run records that the host changed it. The path of the
 * artifact and its digest still say what the delivery is.
 */
const ARTIFACT_KINDS: readonly string[] = ["file", "dir", "test", "other"];

/**
 * A report with the deviations of its shape taken out.
 *
 * Two deviations are taken out, and only two:
 *
 * 1. A field of its own inside a field the contract declares as closed.
 *    The field is dropped and the path of it is recorded.
 * 2. A kind of artifact the contract does not know. The kind becomes
 *    `other` and the change is recorded. An artifact that names no
 *    version is given the version that says "unspecified", and the change
 *    is recorded.
 *
 * What is **not** taken out: a report of another role, a report that names
 * another run or another dispatch, a summary that is too long, a finding
 * that names no criterion, a verification plan of the Guardian that is
 * missing, and a field of the version 0.2.0 or of the version 0.3.0 that
 * the role did not write at all. Those are facts about the work, and the
 * host refuses them: the contract of the versioned report asks for those
 * fields, and a report that leaves one of them out has to be asked for
 * again.
 *
 * The function is pure: it reads a report and a schema and it writes
 * nothing but the reading.
 */
export function lenientReport(
  report: unknown,
  schema: JsonSchema,
): { readonly value: unknown; readonly dropped: readonly string[] } {
  const dropped: string[] = [];
  const value = dropClosedUnknownKeys(report, schema, "$", dropped);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { value, dropped };
  }
  const body = value as Record<string, unknown>;
  const version = typeof body["schema_version"] === "string" ? body["schema_version"] : "";
  const rules = reportVersionRules(version);
  if (rules?.structuredArtifacts === true) {
    const artifacts = body["artifacts"];
    if (Array.isArray(artifacts)) {
      body["artifacts"] = artifacts.map((entry, index) => {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return entry;
        const artifact = entry as Record<string, unknown>;
        const kind = artifact["kind"];
        if (typeof kind === "string" && !ARTIFACT_KINDS.includes(kind)) {
          dropped.push(`$.artifacts[${index}].kind`);
          artifact["kind"] = "other";
        }
        if (typeof artifact["version"] !== "string" || artifact["version"] === "") {
          dropped.push(`$.artifacts[${index}].version`);
          artifact["version"] = "unspecified";
        }
        return artifact;
      });
    }
  }
  return { value: body, dropped };
}

/**
 * Drop the fields that the contract does not declare, inside the fields
 * that the contract declares as closed.
 *
 * The walk reads the value and the schema together. A field that the
 * schema declares is walked with the schema of that field. A field that
 * the schema does not declare is dropped **only** where the schema says
 * that no other field is allowed: there the contract is strict, and the
 * answer of the role is off in its shape. Where the schema allows other
 * fields, the field stays and the schema decides.
 *
 * The function is pure: it reads a value and a schema and it writes
 * nothing but the value and the list of the paths it dropped.
 */
function dropClosedUnknownKeys(
  value: unknown,
  schema: JsonSchema,
  path: string,
  dropped: string[],
): unknown {
  if (Array.isArray(value)) {
    const items = (schema["items"] ?? {}) as JsonSchema;
    return value.map((entry, index) => dropClosedUnknownKeys(entry, items, `${path}[${index}]`, dropped));
  }
  if (typeof value !== "object" || value === null) return value;
  const source = value as Record<string, unknown>;
  const properties = schema["properties"];
  if (typeof properties !== "object" || properties === null) return value;
  const declared = properties as Record<string, JsonSchema>;
  const closed = schema["additionalProperties"] === false;
  const kept: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(source)) {
    if (!hasOwn(declared, key)) {
      // The fields of the answer itself are dropped by the reader of the
      // contract, and they are reported with their own names. The walk
      // here is about the fields **inside** the fields.
      if (closed && path !== "$") {
        dropped.push(`${path}.${key}`);
        continue;
      }
      kept[key] = entry;
      continue;
    }
    kept[key] = dropClosedUnknownKeys(entry, declared[key] ?? {}, `${path}.${key}`, dropped);
  }
  return kept;
}

/**
 * The names of the fields the contract of an answer declares.
 *
 * The schema of the repository root is the authority; the host reads the
 * names of the fields it declares and knows no other one.
 */
export function answerFieldNames(schema: JsonSchema): readonly string[] {
  const properties = schema["properties"];
  if (typeof properties !== "object" || properties === null) return [];
  return Object.keys(properties as Record<string, unknown>);
}

/**
 * The answer without the fields the contract does not declare.
 *
 * A role may copy a field of the envelope of the host into its answer:
 * `task_ref` belongs to an intent and not to a report, and the envelope
 * carries it in every kind. Such a field is not a field of the answer: it
 * is dropped before the answer is checked, and the run records what was
 * dropped. The values of the fields that stay are never rewritten.
 */
export function dropUnknownFields(
  value: unknown,
  schema: JsonSchema,
): { readonly value: unknown; readonly dropped: readonly string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { value, dropped: [] };
  }
  const known = new Set(answerFieldNames(schema));
  const source = value as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  const dropped: string[] = [];
  for (const [key, entry] of Object.entries(source)) {
    if (known.has(key)) kept[key] = entry;
    else dropped.push(key);
  }
  return { value: kept, dropped };
}

/**
 * The version of the contract of an answer, as the schema declares it.
 *
 * The host tells the role which version it has to write; it never writes
 * the version of the contract for the role, it only knows it.
 */
export function answerSchemaVersion(schema: JsonSchema): string {
  const versions = answerSchemaVersions(schema);
  if (versions.length === 0) return "";
  // A contract that carries more than one version names them in an enum.
  // The host tells the role which version it has to write, and it never
  // tells it an empty version: a role that is refused and asked again
  // with an empty version is refused for ever. The newest version the
  // contract declares is the one the host asks for.
  return versions.reduce((newest, entry) => (compareVersions(entry, newest) > 0 ? entry : newest));
}

/**
 * The versions of the contract of an answer, as the schema declares them.
 *
 * A contract that carries one version declares it with `const`; a contract
 * that carries more than one declares them with `enum`. The host reads
 * both, and it reads nothing else.
 *
 * **This is an intentional public API.** The versions a contract declares
 * are a fact that the host, the tests and a reviewer outside the package
 * have to be able to read: the repair note is written for the version the
 * contract declares, and reading the version is what keeps a refused role
 * from being sent into a repair that never ends. The function is pure: it
 * reads one schema and it writes nothing.
 */
export function answerSchemaVersions(schema: JsonSchema): readonly string[] {
  const properties = schema["properties"];
  if (typeof properties !== "object" || properties === null) return [];
  const version = (properties as Record<string, unknown>)["schema_version"];
  if (typeof version !== "object" || version === null) return [];
  const declared = version as Record<string, unknown>;
  const constant = declared["const"];
  if (typeof constant === "string") return [constant];
  const allowed = declared["enum"];
  if (!Array.isArray(allowed)) return [];
  return allowed.filter((entry): entry is string => typeof entry === "string");
}

/** The order of two versions of a contract. */
function compareVersions(left: string, right: string): number {
  const parts = (value: string): number[] =>
    value.split(".").map((part) => {
      const number = Number.parseInt(part, 10);
      return Number.isNaN(number) ? -1 : number;
    });
  const first = parts(left);
  const second = parts(right);
  const length = Math.max(first.length, second.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (first[index] ?? 0) - (second[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export interface IntentContext {
  readonly runId: string;
  readonly taskRef: string;
  /** Whether the intent has to name the reports it is based on. */
  readonly requirePriorReports: boolean;
}

/**
 * The rules of an intent that the schema cannot express.
 *
 * The schema describes the shape; these rules describe the meaning: an
 * intent of a run belongs to that run, and a dispatch names a role and an
 * instruction.
 */
export function checkIntent(intent: IntentDocument, context: IntentContext): string[] {
  const problems: string[] = [];
  if (intent.run_id !== context.runId) {
    problems.push(`the intent names the run ${intent.run_id} instead of ${context.runId}`);
  }
  if (intent.task_ref !== context.taskRef) {
    problems.push(`the intent names the task ${intent.task_ref} instead of ${context.taskRef}`);
  }
  if (intent.decision === "dispatch") {
    if (intent.target_role !== "builder" && intent.target_role !== "guardian") {
      problems.push("a dispatch must name the Builder or the Guardian as its target");
    }
    if (typeof intent.instruction !== "string" || intent.instruction.trim() === "") {
      problems.push("a dispatch must carry the instruction of the target role");
    }
    if (context.requirePriorReports && (intent.prior_reports ?? []).length === 0) {
      problems.push("the decision names no report of the work that came before");
    }
  }
  if (intent.decision === "pause") {
    if (typeof intent.reason !== "string" || intent.reason.trim() === "") {
      problems.push("a pause must say why it pauses");
    }
    if ((intent.unknown_effects ?? []).length === 0) {
      problems.push("a pause must say which effects are unknown");
    }
    if ((intent.next_steps ?? []).length === 0) {
      problems.push("a pause must say what comes next");
    }
    if ((intent.evidence ?? []).length === 0) {
      problems.push("a pause must carry its evidence");
    }
  }
  if (intent.decision === "summarize" && (typeof intent.reason !== "string" || intent.reason.trim() === "")) {
    problems.push("a summary must say what it summarises");
  }
  return problems;
}

/**
 * The rules of one version of the intent.
 *
 * The version of the intent decides whether the decision carries the plan
 * of the round. The rules live in the host and not in the schema: the
 * validator of the host knows one set of keywords, and a keyword that
 * decides a field by the version of another field is not one of them.
 */
interface IntentVersionRules {
  /** The fields the intent of this version has to carry. */
  readonly required: readonly string[];
  /**
   * Whether a dispatch of this version has to carry the plan.
   *
   * A pause and a summary decide nothing that is carried out, and they ask
   * for no plan. A dispatch is carried out by the role it names, and the
   * route and the split of that work are the plan of the decision.
   */
  readonly planForDispatch: boolean;
  /**
   * The fields the version adds to the answer.
   *
   * The list is what the role is told about: the role reads it in the
   * contract of its answer and it writes the plan of the round when it
   * dispatches.
   */
  readonly fields: readonly string[];
}

/**
 * The rules of the versions of the intent that this host knows.
 *
 * The version 0.1.0 carries no plan, and the schema is the authority of
 * that. The version 0.2.0 carries the plan of the round when the decision
 * is a dispatch.
 */
const INTENT_VERSION_RULES: Readonly<Record<string, IntentVersionRules>> = {
  "0.2.0": {
    required: [],
    planForDispatch: true,
    fields: ["plan"],
  },
};

/**
 * The rules of the version of an intent, when this host knows them.
 *
 * **This is an intentional public API.** The rule of a version decides
 * whether an intent of that version has to carry the plan of the round, and
 * a reviewer or a test outside the package has to be able to read the rule
 * itself and not only the refusal that follows from it. The function is
 * pure: it reads its argument and it writes nothing.
 */
export function intentVersionRules(schemaVersion: string): IntentVersionRules | null {
  return INTENT_VERSION_RULES[schemaVersion] ?? null;
}

/**
 * The problems of an intent that the version of the intent decides.
 *
 * The version of the intent is read out of the intent itself: a dispatch
 * of the version 0.2.0 has to carry the plan of the round, and a pause
 * and a summary of that version carry no plan. The problems are written
 * the way the host writes them: the path of the field, and the reason the
 * field is not there.
 *
 * **This is an intentional public API.** The function is pure: it reads one
 * intent and it writes nothing.
 */
export function checkVersionedIntent(intent: unknown): SchemaViolation[] {
  const violations: SchemaViolation[] = [];
  if (typeof intent !== "object" || intent === null || Array.isArray(intent)) return violations;
  const body = intent as Record<string, unknown>;
  const version = body["schema_version"];
  if (typeof version !== "string") return violations;
  const rules = intentVersionRules(version);
  if (rules === null) return violations;
  for (const field of rules.required) {
    if (!hasOwn(body, field)) {
      violations.push({ path: `$.${field}`, message: "the required property is missing" });
    }
  }
  if (rules.planForDispatch && body["decision"] === "dispatch" && !hasOwn(body, "plan")) {
    violations.push({ path: "$.plan", message: "the required property is missing" });
  }
  return violations;
}

export interface ReportContext {
  readonly runId: string;
  readonly dispatchId: string;
  /** The role the session of the dispatch is bound to. */
  readonly role: WorkLoopRole;
  readonly sessionId: string;
}

/**
 * The relation between the artifacts the plan of the round expects and the
 * artifacts the delivery produced.
 *
 * The relation is a fact and not a verdict: it says which expected artifact
 * the delivery did not write and which artifact the delivery wrote that
 * the plan did not name. The host does not refuse a round because of it,
 * and the number of the missing artifacts is never a pass condition.
 */
export interface PlanArtifactRelation {
  /** The paths the plan expects. */
  readonly expected: readonly string[];
  /** The paths the delivery produced. */
  readonly delivered: readonly string[];
  /** The expected paths that the delivery did not produce. */
  readonly missing: readonly string[];
  /** The produced paths that the plan did not name. */
  readonly unexpected: readonly string[];
}

/**
 * The relation between the artifacts of the plan of the round and the
 * artifacts of the delivery.
 *
 * An expected path is covered when the delivery wrote that path or wrote a
 * path inside it: a plan that expects a directory is covered by the files
 * of that directory. Everything else that the delivery wrote is a path the
 * plan did not name.
 *
 * **This is an intentional public API.** The function is pure: it reads a
 * plan and a report and it writes nothing.
 */
export function planArtifactRelationOf(plan: unknown, report: unknown): PlanArtifactRelation {
  const expected = expectedArtifactPathsOf(plan);
  const delivered = deliveredArtifactPathsOf(report);
  const missing = expected.filter(
    (path) => !delivered.some((entry) => entry === path || entry.startsWith(`${path}/`)),
  );
  const unexpected = delivered.filter(
    (path) => !expected.some((entry) => path === entry || path.startsWith(`${entry}/`)),
  );
  return { expected, delivered, missing, unexpected };
}

/** The paths the plan of the round expects, as the Orchestrator wrote them. */
function expectedArtifactPathsOf(plan: unknown): string[] {
  if (typeof plan !== "object" || plan === null || Array.isArray(plan)) return [];
  const artifacts = (plan as Record<string, unknown>)["expected_artifacts"];
  if (!Array.isArray(artifacts)) return [];
  const paths: string[] = [];
  for (const entry of artifacts) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const path = (entry as Record<string, unknown>)["path"];
    if (typeof path === "string" && path !== "") paths.push(path);
  }
  return paths;
}

/** The paths the delivery produced, as the role wrote them. */
function deliveredArtifactPathsOf(report: unknown): string[] {
  if (typeof report !== "object" || report === null || Array.isArray(report)) return [];
  const artifacts = (report as Record<string, unknown>)["artifacts"];
  if (!Array.isArray(artifacts)) return [];
  const paths: string[] = [];
  for (const entry of artifacts) {
    if (typeof entry === "string") {
      paths.push(entry);
      continue;
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const path = (entry as Record<string, unknown>)["path"];
    if (typeof path === "string" && path !== "") paths.push(path);
  }
  return paths;
}

/**
 * The rules of one version of the report.
 *
 * The version of the report decides the fields the report has to carry
 * beside the six that every version carries. The rules live in the host
 * and not in the schema: the validator of the host knows one set of
 * keywords, and a keyword that decides a field by the version of
 * another field is not one of them.
 */
interface ReportVersionRules {
  /** The fields the report of this version has to carry. */
  readonly required: readonly string[];
  /** Whether the artifacts of this version are objects and not paths. */
  readonly structuredArtifacts: boolean;
  /**
   * Whether the report of this version has to carry at least one artifact.
   *
   * A delivery of the version 0.2.0 that names no artifact is not a
   * delivery: the four fields that make a delivery verifiable are there
   * for that. The version 0.1.0 does not ask for it, and a report of that
   * version stays readable.
   */
  readonly atLeastOneArtifact: boolean;
  /**
   * Whether the findings of this version are objects and not texts.
   *
   * The version 0.3.0 asks the review to write every finding as an object
   * that names the version it reviewed, the acceptance criteria it belongs
   * to, how severe it is, how it may be reproduced, what is asked of the
   * next role and where it stands. The earlier versions write texts, and a
   * report of one of them that carries an object is refused: the shape of
   * a finding is decided by the version the report names.
   */
  readonly structuredFindings: boolean;
  /**
   * Whether the Guardian of this version has to carry a verification plan.
   *
   * The plan is the place where the review states the hypotheses it
   * attacks and the routes it walks besides the ones of the round: it is
   * the trace of the route of the review that the role chose itself. The
   * schema does not ask for it, and the host asks for it of the Guardian.
   */
  readonly verificationPlanForGuardian: boolean;
  /**
   * Whether the report of this version may carry the requests of the
   * reviewer for the commands that are not on the approved list.
   *
   * The version 0.3.0 opens the channel; the earlier versions do not, and
   * a report of one of them that carries a request is refused: the host
   * does not accept a field that the version of the contract does not
   * declare.
   */
  readonly commandRequests: boolean;
  /**
   * Whether the report of this version may carry the declaration of a
   * round that needs no delivery.
   *
   * The version 0.4.0 opens the form: the Builder may write the outcome
   * `no_delivery_required` and carries the declaration in the field
   * `no_delivery`. The earlier versions do not know the form, and a report
   * of one of them that writes it is refused.
   */
  readonly noDeliveryDeclaration: boolean;
}

/**
 * The rules of the versions of the report that this host knows.
 *
 * The version 0.1.0 carries the six fields the schema requires and nothing
 * more, and the schema is the authority of that. The version 0.2.0 carries
 * those six and the five fields that make a delivery verifiable. The
 * version 0.3.0 carries the same eleven fields and writes the findings as
 * objects, so that a finding may be read against the acceptance criteria
 * it belongs to. The version 0.4.0 carries the same fields and opens the
 * one form of a round that needs no delivery.
 */
const REPORT_VERSION_RULES: Readonly<Record<string, ReportVersionRules>> = {
  "0.1.0": {
    required: [],
    structuredArtifacts: false,
    atLeastOneArtifact: false,
    structuredFindings: false,
    verificationPlanForGuardian: false,
    commandRequests: false,
    noDeliveryDeclaration: false,
  },
  "0.2.0": {
    required: ["artifacts", "ac_refs", "test_evidence", "limitations", "open_items"],
    structuredArtifacts: true,
    atLeastOneArtifact: true,
    structuredFindings: false,
    verificationPlanForGuardian: false,
    commandRequests: false,
    noDeliveryDeclaration: false,
  },
  "0.3.0": {
    required: ["artifacts", "ac_refs", "test_evidence", "limitations", "open_items"],
    structuredArtifacts: true,
    atLeastOneArtifact: true,
    structuredFindings: true,
    verificationPlanForGuardian: true,
    commandRequests: true,
    noDeliveryDeclaration: false,
  },
  "0.4.0": {
    required: ["artifacts", "ac_refs", "test_evidence", "limitations", "open_items"],
    structuredArtifacts: true,
    atLeastOneArtifact: true,
    structuredFindings: true,
    verificationPlanForGuardian: true,
    commandRequests: true,
    noDeliveryDeclaration: true,
  },
};

/**
 * The rules of the version of a report, when this host knows them.
 *
 * **This is an intentional public API.** The rule of a version decides
 * which fields a report of that version has to carry, and a reviewer or a
 * test outside the package has to be able to read the rule itself and not
 * only the refusal that follows from it. The function is pure: it reads
 * its argument and it writes nothing.
 */
export function reportVersionRules(schemaVersion: string): ReportVersionRules | null {
  return REPORT_VERSION_RULES[schemaVersion] ?? null;
}

/**
 * The fields a finding of the version 0.3.0 has to carry.
 *
 * They are the fields the schema declares for a finding, and the host
 * checks them itself, because the host knows which version of the contract
 * the report names and the schema does not.
 */
const FINDING_FIELDS: readonly string[] = [
  "summary",
  "reviewed_version",
  "ac_refs",
  "severity",
  "evidence",
  "recommended_action",
  "status",
];

/**
 * The fields that a request of the reviewer has to carry.
 *
 * A request names the command and the purpose of the run. A request that
 * names neither is not a request that the owner can decide on.
 */
const COMMAND_REQUEST_FIELDS: readonly string[] = ["command", "purpose"];

/**
 * The outcome of a report that declares that the round needs no delivery.
 *
 * It is the one outcome of the version 0.4.0: the Builder writes it, and
 * the report carries the declaration of the round in the field
 * `no_delivery`.
 */
export const NO_DELIVERY_OUTCOME = "no_delivery_required";

/**
 * The fields that the declaration of a round that needs no delivery has to
 * carry.
 *
 * They are the fields the schema declares for the declaration, and the
 * host checks them itself, because the host knows which version of the
 * contract the report names and the schema does not.
 */
const NO_DELIVERY_FIELDS: readonly string[] = ["reason", "review_target", "acceptance_basis"];

/**
 * The problems of a report that the version of the report decides.
 *
 * The version of the report is read out of the report itself: a report
 * of the version 0.2.0 has to carry the artifacts, the acceptance
 * criteria, the test evidence, the limitations and the open items, and a
 * report of the version 0.1.0 has to carry none of them. The problems
 * are written the way the host writes them: the path of the field, and
 * the reason the field is not there.
 *
 * The shape of a finding is decided by the version as well: the finding
 * of the version 0.3.0 is an object that names the version it reviewed,
 * the criteria it belongs to, how severe it is, how it may be reproduced,
 * what is asked of the next role and where it stands, and the finding of
 * an earlier version is a text.
 *
 * **This is an intentional public API.** The refusal of a report of the
 * version 0.2.0 is a fixed text that the task sheet states word for word,
 * and the check and that wording are one fact: a check that only the host
 * may call cannot be asserted from the outside, and the wording may not
 * drift away from the check that produces it. The function is pure: it
 * reads one report and it writes nothing.
 */
export function checkVersionedReport(report: unknown): SchemaViolation[] {
  const violations: SchemaViolation[] = [];
  if (typeof report !== "object" || report === null || Array.isArray(report)) return violations;
  const body = report as Record<string, unknown>;
  const version = body["schema_version"];
  if (typeof version !== "string") return violations;
  const rules = reportVersionRules(version);
  if (rules === null) return violations;
  for (const field of rules.required) {
    if (!hasOwn(body, field)) {
      violations.push({ path: `$.${field}`, message: "the required property is missing" });
    }
  }
  if (rules.structuredArtifacts) {
    const artifacts = body["artifacts"];
    // The declaration of a round that needs no delivery names no artifact:
    // the round delivers nothing, and a report that claims a delivery in
    // the same breath hides what the round is.
    const declaration = rules.noDeliveryDeclaration && body["outcome"] === NO_DELIVERY_OUTCOME;
    if (Array.isArray(artifacts)) {
      if (rules.atLeastOneArtifact && artifacts.length === 0 && !declaration) {
        // The delivery of the version 0.2.0 names at least one artifact.
        // The refusal is written in the words of the host: the path of the
        // field and the reason the field is not there.
        violations.push({ path: "$.artifacts", message: "at least one artifact is required" });
      }
      if (declaration && artifacts.length > 0) {
        violations.push({
          path: "$.artifacts",
          message: "a declaration of a round that needs no delivery names no artifact",
        });
      }
      artifacts.forEach((entry, index) => {
        const path = `$.artifacts[${index}].path`;
        const isObject = typeof entry === "object" && entry !== null && !Array.isArray(entry);
        if (!isObject || !hasOwn(entry as Record<string, unknown>, "path")) {
          violations.push({ path, message: "the required property is missing" });
        }
      });
    }
  }
  // The declaration of a round that needs no delivery: the version that
  // opens the form carries it when the outcome asks for it, and no report
  // of another version and no report with another outcome carries it.
  if (rules.noDeliveryDeclaration) {
    const declaration = body["outcome"] === NO_DELIVERY_OUTCOME;
    if (declaration) {
      const field = body["no_delivery"];
      if (!hasOwn(body, "no_delivery")) {
        violations.push({ path: "$.no_delivery", message: "the required property is missing" });
      } else if (typeof field !== "object" || field === null || Array.isArray(field)) {
        violations.push({ path: "$.no_delivery", message: "the declaration is an object" });
      } else {
        for (const name of NO_DELIVERY_FIELDS) {
          if (!hasOwn(field as Record<string, unknown>, name)) {
            violations.push({ path: `$.no_delivery.${name}`, message: "the required property is missing" });
          }
        }
      }
    } else if (hasOwn(body, "no_delivery")) {
      violations.push({
        path: "$.no_delivery",
        message: `the report of the version ${version} does not carry the declaration of a round that needs no delivery`,
      });
    }
  } else if (hasOwn(body, "no_delivery")) {
    violations.push({
      path: "$.no_delivery",
      message: `the report of the version ${version} does not carry the declaration of a round that needs no delivery`,
    });
  }
  const findings = body["findings"];
  if (Array.isArray(findings)) {
    findings.forEach((entry, index) => {
      const isObject = typeof entry === "object" && entry !== null && !Array.isArray(entry);
      if (!rules.structuredFindings) {
        if (isObject) {
          violations.push({
            path: `$.findings[${index}]`,
            message: `a finding of the version ${version} is a text and not an object`,
          });
        }
        return;
      }
      if (!isObject) {
        violations.push({
          path: `$.findings[${index}]`,
          message: `a finding of the version ${version} is an object and not a text`,
        });
        return;
      }
      for (const field of FINDING_FIELDS) {
        if (!hasOwn(entry as Record<string, unknown>, field)) {
          violations.push({
            path: `$.findings[${index}].${field}`,
            message: "the required property is missing",
          });
        }
      }
    });
  }
  // The requests of the reviewer are the channel of the commands that are
  // not on the approved list. A version that does not open the channel
  // does not carry the field, and a request that names no command or no
  // purpose is not a request: it is a note without an address.
  if (hasOwn(body, COMMAND_REQUEST_FIELD)) {
    if (!rules.commandRequests) {
      violations.push({
        path: `$.${COMMAND_REQUEST_FIELD}`,
        message: `the report of the version ${version} does not carry the requests of the reviewer`,
      });
    } else {
      const requests = body[COMMAND_REQUEST_FIELD];
      if (!Array.isArray(requests)) {
        violations.push({
          path: `$.${COMMAND_REQUEST_FIELD}`,
          message: "the requests of the reviewer are a list",
        });
      } else {
        requests.forEach((entry, index) => {
          const path = `$.${COMMAND_REQUEST_FIELD}[${index}]`;
          const isObject = typeof entry === "object" && entry !== null && !Array.isArray(entry);
          if (!isObject) {
            violations.push({ path, message: "the request of a command is an object" });
            return;
          }
          const record = entry as Record<string, unknown>;
          for (const field of COMMAND_REQUEST_FIELDS) {
            const value = record[field];
            if (typeof value !== "string" || value.trim() === "") {
              violations.push({ path: `${path}.${field}`, message: "the required property is missing" });
            }
          }
          const outputs = record["expected_outputs"];
          if (outputs !== undefined) {
            if (!Array.isArray(outputs) || outputs.some((entry) => typeof entry !== "string" || entry.trim() === "")) {
              violations.push({
                path: `${path}.expected_outputs`,
                message: "the expected outputs of a request are a list of paths",
              });
            }
          }
        });
      }
    }
  }
  return violations;
}

/**
 * The rules of a report that the schema cannot express.
 *
 * The role in the report must be the role of the session that sent it: a
 * Builder cannot speak for the Guardian, and no role can sign for a human.
 *
 * The fields the version of the report decides are checked here as well:
 * the report that the host reads is the report of the version it names.
 */
export function checkReport(report: ReportDocument, context: ReportContext): string[] {
  const problems: string[] = [];
  if (report.role !== context.role) {
    problems.push(`the report speaks for the ${report.role} but the session is bound to the ${context.role}`);
  }
  if (report.run_id !== context.runId) {
    problems.push(`the report names the run ${report.run_id} instead of ${context.runId}`);
  }
  if (report.dispatch_id !== context.dispatchId) {
    problems.push(`the report names the dispatch ${report.dispatch_id} instead of ${context.dispatchId}`);
  }
  if (report.session_id !== undefined && report.session_id !== context.sessionId) {
    problems.push(`the report names the session ${report.session_id} instead of ${context.sessionId}`);
  }
  const rules = reportVersionRules(report.schema_version);
  if (
    rules?.verificationPlanForGuardian === true &&
    context.role === "guardian" &&
    !hasOwn(report as unknown as Record<string, unknown>, "verification_plan")
  ) {
    // The verification plan of the Guardian is the trace of the route of the
    // review that the role chose itself. The host asks for it, and it asks
    // for it of the Guardian only: the Builder answers the questions of
    // the round and does not have to state a route of its own.
    problems.push("$.verification_plan the required property is missing");
  }
  for (const violation of checkVersionedReport(report)) {
    problems.push(`${violation.path} ${violation.message}`);
  }
  return problems;
}

/**
 * One field of an answer that the host changed.
 *
 * The host knows the run, the dispatch, the session and the version of the
 * contract; the role cannot know the session of its own dispatch, and it
 * copies the other values from the envelope. When it copies one of them
 * wrong, the host writes the truth and says which field it changed. The
 * host never writes the judgment of a role: `outcome`, `summary`,
 * `artifacts`, `findings`, `decision`, `instruction` and `reason` are never
 * touched.
 */
export interface ChangedField {
  readonly was: unknown;
  readonly now: unknown;
}

/**
 * The report with the facts of the host written back into it.
 *
 * The role may not know the session id of its own dispatch, and it may
 * copy the run or the dispatch wrong. Those are facts of the host: the
 * host writes them back and records what it changed. The answer itself is
 * not touched.
 */
export function normalizeReport(
  report: ReportDocument,
  context: ReportContext,
  schemaVersion: string,
  acceptedVersions: readonly string[] = [],
): { readonly value: ReportDocument; readonly changed: Readonly<Record<string, ChangedField>> } {
  const value = { ...report } as Record<string, unknown>;
  const changed: Record<string, ChangedField> = {};
  const set = (field: string, next: unknown): void => {
    const was = value[field];
    if (was === next) return;
    changed[field] = { was, now: next };
    value[field] = next;
  };
  set("run_id", context.runId);
  set("dispatch_id", context.dispatchId);
  if (report.session_id !== undefined) set("session_id", context.sessionId);
  if (schemaVersion !== "") {
    // The host writes the version of the contract back into the report,
    // but it does not rewrite a version the contract itself accepts: a
    // report of the version 0.1.0 stays a report of the version 0.1.0,
    // and it is not asked for the fields of a version it does not name.
    const accepted = acceptedVersions.length > 0 ? acceptedVersions : [schemaVersion];
    const written =
      typeof report.schema_version === "string" && accepted.includes(report.schema_version)
        ? report.schema_version
        : schemaVersion;
    set("schema_version", written);
  }
  return { value: value as unknown as ReportDocument, changed };
}

/**
 * The intent with the facts of the host written back into it.
 *
 * The same rule as for a report: the host knows the run, the task and the
 * version of the contract, and it writes them back. The decision of the
 * Orchestrator is never touched.
 *
 * The version of the intent is the one thing the host does not rewrite: an
 * intent of the version 0.1.0 stays an intent of the version 0.1.0, and
 * it is not asked for the plan of the version 0.2.0.
 */
export function normalizeIntent(
  intent: IntentDocument,
  context: { readonly runId: string; readonly taskRef: string },
  schemaVersion: string,
  acceptedVersions: readonly string[] = [],
): { readonly value: IntentDocument; readonly changed: Readonly<Record<string, ChangedField>> } {
  const value = { ...intent } as Record<string, unknown>;
  const changed: Record<string, ChangedField> = {};
  const set = (field: string, next: unknown): void => {
    const was = value[field];
    if (was === next) return;
    changed[field] = { was, now: next };
    value[field] = next;
  };
  set("run_id", context.runId);
  set("task_ref", context.taskRef);
  if (schemaVersion !== "") {
    const accepted = acceptedVersions.length > 0 ? acceptedVersions : [schemaVersion];
    const written =
      typeof intent.schema_version === "string" && accepted.includes(intent.schema_version)
        ? intent.schema_version
        : schemaVersion;
    set("schema_version", written);
  }
  return { value: value as unknown as IntentDocument, changed };
}
