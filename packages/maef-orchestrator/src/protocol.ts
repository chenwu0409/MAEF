import { emptyContractReadPathMap, type ContractReadPathMap, type DispatchScope } from "./dispatch-scope.js";
/**
 * What the host sends to a role.
 *
 * The host writes three kinds of messages and nothing else:
 *
 * 1. The contract: the task input a human wrote, to the Orchestrator.
 * 2. The control message: the reports that came before, to the
 *    Orchestrator. It carries no task text of its own: the host does not
 *    write the review or the rework task, the Orchestrator does.
 * 3. The assignment: the instruction the Orchestrator decided, to the
 *    Builder or to the Guardian.
 *
 * Every message is JSON so that a role can read it and so that a test can
 * assert on it.
 *
 * The version of the contract of a message is `0.3.0`. The host writes
 * this version and refuses a message of another version; there is no
 * earlier version of a host envelope, because the envelope was not a
 * published contract before it was written down in `schemas/`.
 *
 * The version `0.2.0` added the **role profile**: every envelope carries
 * the fixed duty of the role it is written to, the things that role may
 * not do and the authoritative contract of the answer that role has to
 * give. The version `0.1.0` carried the task and the reports but not the
 * rules of the role, so a role had to know its own output format from
 * somewhere else. The host refuses `0.1.0` and every other version:
 * a message that does not name the rules of its role is not sent.
 *
 * The version `0.3.0` binds the profile to the **one normative asset**:
 * the profile names the id, the version and the digest of
 * `policies/coding-team.json` and carries the common rules of the team
 * next to the text of the role. The rules of a role are no longer
 * constants of this file; they are read from the asset, and the asset is
 * the only place where they may be edited.
 *
 * The version `0.4.0` delivers the **project rules** and not only their
 * reference: every project rule that the asset declares carries the
 * material that the host read inside the authorized project scope, with
 * its source and its digest. A role that has no tool may not read a
 * file, so a reference alone was not a delivery.
 *
 * Two rules of the content of a message are the reason the envelope
 * carries more than a reference:
 *
 * - A report is handed over with its content. A report id without the
 *   text of the report is a reference, not a handover: the Orchestrator
 *   and the Guardian cannot judge what they cannot read.
 * - The task text of a human is carried over as it was written when it is
 *   one sentence, and it is **indexed** when it is a document. The task
 *   input of a message is one sentence, an index and the increment of the
 *   round: the host writes the task book and the contract of the
 *   assignment as real files and names them with their size and their
 *   digest, and the role opens the files itself. The host transmits the
 *   text of the human; it never writes a task of a role, a review or a
 *   conclusion.
 */

import type { JsonSchema } from "./schema.js";
import { resolveSchemaDir, SchemaRegistry, validateAgainstSchema } from "./schema.js";
import { WorkLoopError } from "./errors.js";
import type { WorkLoopRole } from "./types.js";
import { intentVersionRules, reportVersionRules } from "./contracts.js";
import type { ReportArtifact, ReportCommandRequest, ReportFinding, ReportNoDelivery, ReportReadingDestination, ReportTestEvidence, ReportVerificationPlan } from "./contracts.js";
import { roleBaselineView, type CodingTeamBaseline, type RoleBaselineView } from "./baseline.js";
import type { ProjectRuleView } from "./project-rules.js";

/**
 * The version of the contract of the envelopes of the host.
 *
 * The version `0.8.0` gives every message of the run the **channel of
 * the contract material of the round**: the paths of the workspace of the
 * reviewer, of the checklist of the round, of the card of the task and of
 * the ledger of the rounds. The channel travels with every message and
 * not only with the first one, and it grants nothing: a path that lies
 * outside the read face of the role is carried in the message itself.
 *
 * The version `0.7.0` gives the projection of the scope the form of a
 * request: it says how a command request has to be written (a whole
 * command with its own arguments, never the wildcard of a grant), how a
 * read reference has to be written (inside the read face of the role that
 * is dispatched) and which files no role may write (the files of the
 * boundary of the round). It also lets the note of a message carry the
 * shape of the answer and the checklist of the scope.
 *
 * The version `0.6.0` gives the report that a handover carries the
 * structured findings of the version 0.3.0: a finding of that version is
 * an object that names the version it reviewed, the criteria it belongs
 * to, how severe it is, how it may be reproduced, what is asked of the
 * next role and where it stands, and the handover carries the verification
 * plan of the role as well. The version `0.5.0` gave the report that a
 * handover carries the structured artifacts of the version 0.2.0, and the
 * version `0.4.0` carried the artifacts as paths only.
 */
export const ENVELOPE_SCHEMA_VERSION = "0.8.0";

/**
 * The length of the note of a message of the host.
 *
 * The note carries the shape of the answer and, when a role asked for
 * something outside its scope, the checklist of the scope it may copy. The
 * limit is the one of the contract of the messages, and it is written down
 * there: this constant only names it.
 */
export const MAX_NOTE_LENGTH = 4000;

/**
 * The contract of the answer that a role has to give.
 *
 * The document is the schema of the repository root, unchanged: the
 * profile does not keep a second copy of a contract, it carries the
 * authority itself to the role that has to obey it.
 */
export interface RoleOutputContract {
  /** The id of the schema of the root that is authoritative. */
  readonly schema_id: string;
  /** The version of that contract. */
  readonly schema_version: string;
  /** The fields that the answer has to carry. */
  readonly required_fields: readonly string[];
  /**
   * The character limit of every field that has one.
   *
   * A role used to learn the limit of a field only by being refused: the
   * refusal said "expected at most 4000 characters" after the answer was
   * written. The limit is now in the contract, so that the role knows it
   * before it answers.
   */
  readonly field_limits: Readonly<Record<string, number>>;
  /**
   * The values that a field may take, when the schema says so.
   *
   * The same reason: a field with a fixed set of values used to be
   * refused after the fact.
   */
  readonly enums: Readonly<Record<string, readonly string[]>>;
  /** The contract itself, as the root writes it. */
  readonly document: JsonSchema;
}

export interface ProfileCommonRule {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

/** One project rule that the baseline refers to. */
export interface ProfileProjectRule {
  readonly id: string;
  readonly reference: string;
  readonly note: string;
  readonly kind: string;
}

/**
 * The material of one project rule, as the role receives it.
 *
 * The view carries the source of the material and the digest of what was
 * delivered, so that the role may say where the rule came from.
 */
export interface ProfileProjectRuleView {
  readonly id: string;
  readonly reference: string;
  readonly note: string;
  readonly kind: string;
  /** The path of the material, relative to the root of the project. */
  readonly source: string;
  /** The digest of the delivered content. */
  readonly sha256: string;
  /** What part of the material was delivered. */
  readonly scope: string;
  /** The delivered content. */
  readonly content: string;
}

/**
 * What a role has to know before it answers.
 *
 * The profile is written by the host into every message of that role. It
 * carries the identity of the normative asset that the rules come from,
 * the common rules of the team, the text of the role and the contract of
 * its answer.
 *
 * The rules are the rules of the asset and not of this file: the profile
 * is built from `policies/coding-team.json` and from nothing else.
 */
export interface RoleProfile {
  readonly role: WorkLoopRole;
  /** The id of the normative asset that the rules come from. */
  readonly baseline_id: string;
  /** The version of the normative content. */
  readonly baseline_version: string;
  /** The digest of the bytes of the asset. */
  readonly baseline_sha256: string;
  /** The common bottom line that applies to every role. */
  readonly common_rules: readonly ProfileCommonRule[];
  /** The title of the role, in the words of the asset. */
  readonly title: string;
  /** The duty of the role, in fixed words. */
  readonly duty: string;
  /** The things the role may not do. */
  readonly must_do: readonly string[];
  /** The things that the role may not do. */
  readonly forbidden: readonly string[];
  /** The contract of the answer of the role. */
  readonly minimum_delivery: string;
  /** The project rules that apply, by reference. */
  readonly project_rules: readonly ProfileProjectRule[];
  /**
   * The material of the project rules that apply.
   *
   * A role that has no tool may not read a file: the host reads the
   * material inside the authorized project scope and delivers it here,
   * with its source and its digest.
   */
  readonly project_rule_views: readonly ProfileProjectRuleView[];
  /** The contract of the answer of the role. */
  readonly output_contract: RoleOutputContract;
}

/**
 * Build the profile of a role.
 *
 * The rules come from the view of the normative asset, the contract
 * is the document of the root and the project rules are the material
 * that the host read inside the project scope; the profile carries the
 * contract unchanged. A document without a `$id` or without required
 * fields is refused: a profile that carries no contract is no contract.
 */
export function roleProfileOf(
  role: WorkLoopRole,
  view: RoleBaselineView,
  document: JsonSchema,
  ruleViews: readonly ProjectRuleView[] = [],
): RoleProfile {
  const schemaId = typeof document["$id"] === "string" ? document["$id"] : "";
  const required = document["required"];
  const schemaRequired = Array.isArray(required)
    ? required.filter((entry): entry is string => typeof entry === "string")
    : [];
  if (schemaId === "" || schemaRequired.length === 0) {
    throw new Error(
      `the contract of the ${role} carries no id or no required fields and may not be sent to a role`,
    );
  }
  const version = schemaId.split("/").slice(-2, -1)[0] ?? "";
  // The fields that the answer has to carry are the fields of the version
  // of the contract that the role is given: the required set of the schema
  // and the set of that version, filtered by the properties the schema
  // declares. A contract of the version 0.1.0 keeps its six fields, and a
  // contract of the version 0.2.0 names the eleven of that version.
  const requiredFields = requiredFieldsOf(document, schemaRequired, version, role);
  const limits = limitsAndEnumsOf(document);
  return {
    role,
    baseline_id: view.baselineId,
    baseline_version: view.baselineVersion,
    baseline_sha256: view.baselineSha256,
    common_rules: view.commonRules.map((rule) => ({
      id: rule.id,
      title: rule.title,
      text: rule.text,
    })),
    title: view.title,
    duty: view.duty,
    must_do: [...view.mustDo],
    forbidden: [...view.forbidden],
    minimum_delivery: view.minimumDelivery,
    project_rules: view.projectRules.map((rule) => ({
      id: rule.id,
      reference: rule.reference,
      note: rule.note,
      kind: rule.kind,
    })),
    project_rule_views: ruleViews.map((rule) => ({
      id: rule.id,
      reference: rule.reference,
      note: rule.note,
      kind: rule.kind,
      source: rule.source,
      sha256: rule.sha256,
      scope: rule.scope,
      content: rule.content,
    })),
    output_contract: {
      schema_id: schemaId,
      schema_version: version,
      required_fields: [...requiredFields],
      field_limits: limits.limits,
      enums: limits.enums,
      document,
    },
  };
}

/**
 * The fields that the answer of a role has to carry.
 *
 * The list is the required set of the schema and the set of the version of
 * the contract, filtered by the properties that the schema declares. The
 * order is the order of the schema and then the order of the version: the
 * list is read by a role and it has to be stable.
 *
 * A contract of the version 0.1.0 has no set of a version of its own: its
 * list stays the six fields of the schema, word for word. The rules of the
 * version are the rules of the contract of the role: the Orchestrator
 * answers with an intent and the rules of the intent are its own, and the
 * Builder and the Guardian answer with a report and the rules of the
 * report are its own. A version of one contract is never read with the
 * rules of the other one.
 */
function requiredFieldsOf(
  document: JsonSchema,
  schemaRequired: readonly string[],
  version: string,
  role: WorkLoopRole,
): string[] {
  const fields = [...schemaRequired];
  const properties = document["properties"];
  const declared =
    properties !== null && typeof properties === "object" && !Array.isArray(properties)
      ? (properties as Record<string, unknown>)
      : {};
  // The Orchestrator is told about the fields its version adds, and the
  // Builder and the Guardian are told about the fields their version
  // requires: the plan of the round is asked of the Orchestrator when it
  // dispatches, and the five fields that make a delivery verifiable are
  // asked of the two other roles.
  const added =
    role === "orchestrator"
      ? (intentVersionRules(version)?.fields ?? [])
      : (reportVersionRules(version)?.required ?? []);
  for (const field of added) {
    if (fields.includes(field)) continue;
    if (!Object.prototype.hasOwnProperty.call(declared, field)) continue;
    fields.push(field);
  }
  return fields;
}

/**
 * The character limits and the fixed values of the fields of a contract.
 *
 * The limits come from the schema itself: a field that says `maxLength`
 * has a limit, and a field that says `enum` has a fixed set of values.
 * The path of a field is the path in the schema, so that the role can
 * read it: `artifacts[].kind` is the kind of one artifact.
 *
 * Only the fields that the schema really declares are listed. A schema
 * that says nothing about a field gives nothing here, and the contract
 * stays as it was.
 */
function limitsAndEnumsOf(document: JsonSchema): {
  limits: Record<string, number>;
  enums: Record<string, readonly string[]>;
} {
  const limits: Record<string, number> = {};
  const enums: Record<string, readonly string[]> = {};
  const visit = (node: unknown, path: string): void => {
    if (node === null || typeof node !== "object" || Array.isArray(node)) return;
    const record = node as Record<string, unknown>;
    const maxLength = record["maxLength"];
    if (typeof maxLength === "number" && Number.isInteger(maxLength) && maxLength > 0) {
      limits[path] = maxLength;
    }
    const values = record["enum"];
    if (Array.isArray(values) && values.length > 0 && values.every((v) => typeof v === "string")) {
      enums[path] = values as string[];
    }
    const properties = record["properties"];
    if (properties !== null && typeof properties === "object" && !Array.isArray(properties)) {
      for (const [name, child] of Object.entries(properties as Record<string, unknown>)) {
        visit(child, path === "" ? name : `${path}.${name}`);
      }
    }
    const items = record["items"];
    if (items !== undefined) visit(items, `${path}[]`);
  };
  visit(document, "");
  return { limits, enums };
}

/**
 * The content of one report of a role.
 *
 * The host does not write this content: it takes the report that the
 * role handed back, after the report was checked against its own
 * contract, and carries it on unchanged.
 */
export interface ReportContent {
  readonly report_id: string;
  readonly role: "builder" | "guardian";
  readonly dispatch_id: string;
  readonly outcome: string;
  readonly summary: string;
  /**
   * The artifacts of the report, as the role wrote them.
   *
   * The version 0.1.0 of the report carries paths and the version 0.2.0
   * carries objects: the host hands both on as they are and never presses
   * a structured artifact into a text.
   */
  readonly artifacts: readonly (string | ReportArtifact)[];
  /**
   * The findings of the role, as the role wrote them.
   *
   * The versions 0.1.0 and 0.2.0 write them as texts, and the version
   * 0.3.0 writes them as objects. The host hands both on as they are and
   * never presses a structured finding into a text.
   */
  readonly findings: readonly (string | ReportFinding)[];
  /**
   * The verification plan of the role, as the version 0.3.0 declares it.
   *
   * The key is written when the report carries it: the report of the
   * Guardian of the version 0.3.0 always carries one, and the report of
   * the Builder of that version may carry one.
   */
  readonly verification_plan?: ReportVerificationPlan;
  /**
   * The requests of the reviewer for the commands that are not on the
   * approved verification list.
   *
   * The key is written when the report carries the requests. The host
   * hands them on as they are: a request is a request and it is not a
   * grant, and the host never runs a requested command.
   */
  readonly command_requests?: readonly ReportCommandRequest[];
  /**
   * The acceptance criteria and the requirements the delivery answers.
   *
   * The report of the version 0.1.0 carries no criterion at all: the key
   * is not written in that case and not even as an empty list, since the
   * contract of the envelopes asks for at least one criterion and an empty
   * list would have the whole message of the host refused.
   */
  readonly ac_refs?: readonly string[];
  /**
   * The commands that were run, with their exit code.
   *
   * The list may be empty: that is the way a report says that there was
   * nothing to run again. The key is written when the report carries it.
   */
  readonly test_evidence?: readonly ReportTestEvidence[];
  /**
   * The things the delivery did not cover.
   *
   * The list may be empty: that is the way a report says that there is no
   * limitation. The key is written when the report carries it.
   */
  readonly limitations?: readonly string[];
  /**
   * The things that are still open and who owns them.
   *
   * The list may be empty: that is the way a report says that nothing is
   * open. The key is written when the report carries it.
   */
  readonly open_items?: readonly string[];
  /**
   * The declaration of a round that needs no delivery, as the role wrote
   * it.
   *
   * The key is written when the report carries it: the report of the
   * Builder of the version 0.4.0 that declares that the round needs no
   * delivery carries it, and every other report carries no key.
   */
  readonly no_delivery?: ReportNoDelivery;
  /**
   * Where the readings of the role landed, as the role wrote them.
   *
   * The key is written when the report carries it: a role that read
   * nothing of the contract material of the round writes no key at all.
   * The host registers every entry in the ledger of the machine itself and
   * writes nothing into the `.sop/` of a project.
   */
  readonly reading_destinations?: readonly ReportReadingDestination[];
}

export interface ContractEnvelope {
  readonly dispatch_scope?: DispatchScope;
  /**
   * Where the material of the contract of the round is.
   *
   * The channel travels with every message of the run and not only with
   * the first one: a role that reads one message of the run has to know
   * where the checklist of the round and the workspace of the reviewer
   * are, and it must not have to ask a question to find out.
   *
   * A path in the channel is a reference and not a grant: a path that
   * lies outside the read face of the role that reads the message is
   * carried in the message itself, and the read face of the role is not
   * widened by the channel.
   */
  readonly contract_read_channel?: ContractReadPathMap;
  readonly read_files?: readonly string[];
  readonly schema_version: string;
  readonly kind: "contract";
  readonly run_id: string;
  readonly task_ref: string;
  /**
   * The task of the human, as it was written.
   *
   * The text of a human is carried over when it is one sentence. A task
   * book is a document: the host writes it into the run directory and
   * names it in the index of the task input.
   */
  readonly task_input: string;
  /**
   * A note of the host.
   *
   * The note of the contract envelope carries what the Orchestrator has to
   * know before its first decision: the stage rule of the run and the
   * state of the stage. It never contains the judgment of a role.
   */
  readonly note?: string;
  /** The rules of the Orchestrator, which is the role of this message. */
  readonly role_profile: RoleProfile;
}

export interface ControlEnvelope {
  readonly dispatch_scope?: DispatchScope;
  /** Where the material of the contract of the round is; see the contract. */
  readonly contract_read_channel?: ContractReadPathMap;
  readonly read_files?: readonly string[];
  readonly schema_version: string;
  readonly kind: "control";
  readonly run_id: string;
  readonly task_ref: string;
  /**
   * The task of the human, as the round sees it.
   *
   * The task input of a message is one sentence, the index of the bodies
   * that the role has to read and the increment of the round. The control
   * message may be the first message of a session that was continued by a
   * human; then the role has to know the task it decides about, and the
   * index says where the task book is.
   */
  readonly task_input: string;
  /**
   * The reports of the run so far, as history.
   *
   * The history is context, not a proof: a report that is named here may
   * be old and superseded.
   */
  readonly prior_reports: readonly string[];
  /**
   * The reports the next decision has to be based on.
   *
   * The host names the newest report of every role that spoke in this
   * run. The Orchestrator has to cite exactly these reports; a decision
   * that leans on an older report alone is refused.
   */
  readonly required_reports: readonly string[];
  /**
   * The content of the reports of the run.
   *
   * The Orchestrator decides on the reports that really came back, not on
   * their numbers.
   */
  readonly reports: readonly ReportContent[];
  /** A note of the host; it never contains task text. */
  readonly note?: string;
  /** The rules of the Orchestrator, which is the role of this message. */
  readonly role_profile: RoleProfile;
}

export interface AssignmentEnvelope {
  readonly dispatch_scope?: DispatchScope;
  /** Where the material of the contract of the round is; see the contract. */
  readonly contract_read_channel?: ContractReadPathMap;
  readonly read_files?: readonly string[];
  readonly schema_version: string;
  readonly kind: "assignment";
  readonly run_id: string;
  readonly task_ref: string;
  readonly dispatch_id: string;
  readonly target_role: "builder" | "guardian";
  readonly instruction: string;
  readonly files: readonly string[];
  readonly commands: readonly string[];
  readonly network: readonly string[];
  readonly prior_reports: readonly string[];
  /**
   * The task of the human, as the round sees it.
   *
   * The Guardian reviews the delivery against the task, so it has to read
   * the task. The task input of a message is one sentence, the index of
   * the bodies that the role has to read and the increment of the round:
   * the task book and the contract of the assignment are files of the run,
   * and the index names them with their size and their digest.
   */
  readonly task_input: string;
  /**
   * The content of the reports that are named in `prior_reports`.
   *
   * The Guardian reviews the product that the Builder really delivered,
   * so the assignment carries the report of the Builder with its content.
   */
  readonly reports: readonly ReportContent[];
  /**
   * A note of the host.
   *
   * The note never contains the judgment of a role. The host uses it when
   * it asks a role to give its answer again: the note says what the host
   * rejected and what the answer has to carry, and it asks the role to
   * give the answer and not to do the work again.
   */
  readonly note?: string;
  /** The rules of the role that this message is written to. */
  readonly role_profile: RoleProfile;
}

export type HostEnvelope = ContractEnvelope | ControlEnvelope | AssignmentEnvelope;

/** The fields that every kind of envelope has to carry. */
const COMMON_FIELDS = ["schema_version", "kind", "run_id", "task_ref"] as const;

/**
 * Check the contract of the messages of the host before anything is sent.
 *
 * The check reads the contract of the repository root and judges a
 * message of every kind against it: a run whose contract does not hold
 * is refused before a session is created and before a dispatch is
 * written.
 */
export function checkEnvelopeContract(
  schemaDir: string | undefined,
  input: { readonly taskRef: string; readonly taskInput: string },
  baseline: CodingTeamBaseline,
  ruleViews: readonly ProjectRuleView[] = [],
): string[] {
  const registry = new SchemaRegistry(resolveSchemaDir(schemaDir));
  const problems: string[] = [];
  const profile = (role: WorkLoopRole) =>
    roleProfileOf(
      role,
      roleBaselineView(baseline, role),
      registry.load(baseline.outputSchemas[role]),
      ruleViews,
    );
  const kinds: HostEnvelope[] = [
    {
      schema_version: ENVELOPE_SCHEMA_VERSION,
      kind: "contract",
      run_id: "run_probe",
      task_ref: input.taskRef,
      task_input: input.taskInput,
      contract_read_channel: emptyContractReadPathMap(),
      role_profile: profile("orchestrator"),
    },
    {
      schema_version: ENVELOPE_SCHEMA_VERSION,
      kind: "control",
      run_id: "run_probe",
      task_ref: input.taskRef,
      task_input: input.taskInput,
      prior_reports: [],
      required_reports: [],
      reports: [],
      contract_read_channel: emptyContractReadPathMap(),
      role_profile: profile("orchestrator"),
    },
    {
      schema_version: ENVELOPE_SCHEMA_VERSION,
      kind: "assignment",
      run_id: "run_probe",
      task_ref: input.taskRef,
      dispatch_id: "dsp_probe",
      target_role: "builder",
      instruction: "probe",
      files: [],
      commands: [],
      network: [],
      prior_reports: [],
      task_input: input.taskInput,
      reports: [],
      contract_read_channel: emptyContractReadPathMap(),
      role_profile: profile("builder"),
    },
  ];
  const schema = registry.load("work-loop-envelope");
  for (const envelope of kinds) {
    problems.push(...envelopeProblems(envelope));
    for (const violation of validateAgainstSchema(envelope, schema, {
      registry,
      root: schema,
    })) {
      problems.push(`${envelope.kind}: ${violation.path}: ${violation.message}`);
    }
  }
  return problems;
}

/**
 * Check that an envelope carries the fields of its kind.
 *
 * The contract in `schemas/` names the fields; the rule that a kind
 * carries its own fields is here, because the validator of the package
 * does not know a conditional rule. An envelope that does not match its
 * kind is refused: the host does not send a message it cannot explain.
 */
export function envelopeProblems(envelope: HostEnvelope): string[] {
  const problems: string[] = [];
  if (envelope.schema_version !== ENVELOPE_SCHEMA_VERSION) {
    problems.push(`the envelope has the version ${envelope.schema_version} and not ${ENVELOPE_SCHEMA_VERSION}`);
  }
  for (const field of COMMON_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(envelope, field)) {
      problems.push(`the envelope has no ${field}`);
    }
  }
  problems.push(...profileProblems(envelope));
  if (envelope.kind === "contract") {
    if (typeof envelope.task_input !== "string" || envelope.task_input === "") {
      problems.push("the contract carries no task input");
    }
  }
  if (envelope.kind === "control") {
    if (!Array.isArray(envelope.prior_reports)) problems.push("the control carries no history");
    if (!Array.isArray(envelope.required_reports)) problems.push("the control names no required report");
    if (!Array.isArray(envelope.reports)) problems.push("the control carries no report content");
  }
  if (envelope.kind === "assignment") {
    if (typeof envelope.instruction !== "string" || envelope.instruction === "") {
      problems.push("the assignment carries no instruction");
    }
    if (!Array.isArray(envelope.reports)) problems.push("the assignment carries no report content");
    if (typeof envelope.task_input !== "string" || envelope.task_input === "") {
      problems.push("the assignment carries no task input");
    }
  }
  return problems;
}

/**
 * The checks on the profile of the role.
 *
 * The profile has to name a role that exists, has to carry the duty of
 * that role and the things it may not do, and has to carry the contract
 * of its answer. The profile also has to be the profile of the role the
 * message is written to: a contract for the Orchestrator may not travel
 * to the Guardian.
 */
export function profileProblems(envelope: HostEnvelope): string[] {
  const problems: string[] = [];
  const profile = envelope.role_profile as RoleProfile | undefined;
  if (profile === null || typeof profile !== "object") {
    return ["the envelope carries no profile of its role"];
  }
  if (profile.role !== "orchestrator" && profile.role !== "builder" && profile.role !== "guardian") {
    problems.push(`the profile names the role ${String(profile.role)}`);
  }
  if (typeof profile.duty !== "string" || profile.duty.trim() === "") {
    problems.push("the profile carries no duty");
  }
  if (
    !Array.isArray(profile.forbidden) ||
    profile.forbidden.length === 0 ||
    profile.forbidden.some((entry) => typeof entry !== "string" || entry.trim() === "")
  ) {
    problems.push("the profile carries no prohibitions");
  }
  const contract = profile.output_contract as RoleOutputContract | undefined;
  if (contract === null || typeof contract !== "object") {
    problems.push("the profile carries no contract of the answer");
  } else {    if (typeof contract.schema_id !== "string" || contract.schema_id.trim() === "") {
      problems.push("the contract of the answer names no schema");
    }
    if (typeof contract.schema_version !== "string" || contract.schema_version.trim() === "") {
      problems.push("the contract of the answer names no version");
    }
    if (
      !Array.isArray(contract.required_fields) ||
      contract.required_fields.length === 0 ||
      contract.required_fields.some((entry) => typeof entry !== "string" || entry.trim() === "")
    ) {
      problems.push("the contract of the answer names no required fields");
    }
    if (contract.document === null || typeof contract.document !== "object") {
      problems.push("the contract of the answer carries no document");
    }
  }
  const expected =
    envelope.kind === "assignment" ? envelope.target_role : ("orchestrator" as WorkLoopRole);
  if (profile.role !== expected) {
    problems.push(`the profile is the profile of the ${String(profile.role)} and not of the ${expected}`);
  }
  // The material of every project rule that the profile declares has to
  // be delivered: a reference alone is not a delivery, and a role that
  // has no tool may not read the file itself.
  if (!Array.isArray(profile.project_rules)) {
    problems.push("the profile carries no project rules");
  }
  if (!Array.isArray(profile.project_rule_views)) {
    problems.push("the profile carries no material of the project rules");
  }
  const declared = Array.isArray(profile.project_rules) ? profile.project_rules : [];
  const delivered = Array.isArray(profile.project_rule_views) ? profile.project_rule_views : [];
  for (const rule of declared) {
    const id = String(rule?.id ?? "");
    const view = delivered.find((entry) => String(entry?.id ?? "") === id);
    if (!view) {
      problems.push(`the profile delivers no material of the project rule ${id}`);
      continue;
    }
    if (typeof view.content !== "string" || view.content.trim() === "") {
      problems.push(`the material of the project rule ${id} is empty`);
    }
    if (typeof view.source !== "string" || view.source.trim() === "") {
      problems.push(`the material of the project rule ${id} names no source`);
    }
    if (typeof view.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(view.sha256)) {
      problems.push(`the material of the project rule ${id} carries no digest`);
    }
  }
  return problems;
}

export function encodeEnvelope(envelope: HostEnvelope): string {
  return JSON.stringify(envelope);
}

/**
 * The largest message of the host, in characters.
 *
 * The message of the host is written to a session and not to a file that a
 * human reads: a message that grows without a bound is a message that the
 * session cannot hold and that a role cannot read. The limit is a **hard**
 * one: the host measures the message it is about to send and refuses to
 * send it when it is over the limit. It does not shorten it, it does not
 * cut it and it does not send it and apologize afterwards: an oversized
 * message stops the run, and a human decides what to do with it.
 *
 * The limit is a number with a name on purpose: a limit that is written
 * down in one place is a limit that a test can hold the host to, and a
 * limit that is written down in one place is a limit that a reader can
 * find without reading the whole host.
 *
 * The value is **not** the size that the task sheet of the round asks for
 * (26 000 characters). That size is not reachable without compressing the
 * material of the project rules — the `content` of every
 * `project_rule_views` entry — and compressing it would break the binding
 * of F-10 between the view and its source; that gap is `R-FIX-91` and it
 * is a decision of the owner, not of the implementer.
 *
 * The value is measured instead, on the **measured baseline of run-36**,
 * and not on an estimate. The baselines are:
 *
 * - the biggest single envelope of run-36: **62 029** characters;
 * - the projected total of one whole round after F-21 (the index plus the
 *   increment instead of the text of the task book): **214 000** characters;
 * - the measured total of one whole round of run-36: **390 776** characters.
 *
 * The multiplier is **1.3**: one envelope of this host may be 30% bigger
 * than the biggest envelope that was really measured, and no more.
 *
 * The baselines of **2026-12-03** replaced the ones of run-36, because
 * the host changed what a message carries: the task book of the round now
 * travels **inside** the message (the read face of a role is a set of
 * paths inside the project, the book of the round lives outside it, and a
 * book that is only named is a book that no role ever sees). The round
 * `meetus-004-r9` measured the change on itself:
 *
 * - the biggest single envelope of that round: **69 633** characters;
 * - the book of that round: **8 736** characters, carried by every
 *   message;
 * - the biggest single envelope with the book carried in it:
 *   **78 369** characters;
 * - the measured total of one whole round with the book carried in it
 *   (**6** messages): **324 692** characters.
 *
 * The arithmetic: `78 369 × 1.3 = 101 879.7`, rounded **up** to
 * **101 880** characters — the limit of one message.
 *
 * The bound of the round is chosen from the **total** baseline, because a
 * limit of one message is a limit of one message and the run is paid for
 * by its total: `324 692 × 1.3 = 422 099.6`, rounded **up** to
 * **422 100** characters. The limit of the round stays at the bigger
 * value of run-36 (`508 009` characters), because that value still holds
 * the measured total of the new baseline: `422 100 ≤ 508 009`.
 *
 * The limits are bounded on purpose: a single envelope may not be above
 * **130 000** characters and a whole round may not be above **600 000**
 * characters. An unbounded limit is not a limit.
 *
 * The old value was 48 000 and it was **below the measured envelope of
 * run-36**: a normal round of this implementation was stopped by its own
 * gate around the seventh message. That was defect `D1` of the review of
 * run-36.
 *
 * **改了上限的轮次看不到自己的效果** — the round that changes these
 * constants runs against the *old* limit: the value that is written here
 * is the value that the *next* round runs with. A round that raises the
 * limit does not get the room it asked for; the room shows up in the round
 * after it, and only there the effect of the change can be observed.
 */
export const MAX_ENVELOPE_LENGTH = 101_880;

/**
 * The largest total of the messages of one run, in characters.
 *
 * The second bound of the host: a run of twelve messages of thirty
 * thousand characters is a run of three hundred and sixty thousand
 * characters, and a run like that is a run that no role reads. The total
 * of a run is measured the same way as the message: the host adds up the
 * messages it already sent and refuses to send one more when the sum
 * would be over the limit.
 *
 * The value is measured like the limit of one message, on the same
 * measured baselines of run-36: the biggest single envelope **62 029**
 * characters, the projected total of one round after F-21 **214 000**
 * characters and the measured total of one round **390 776** characters.
 *
 * The multiplier is **1.3** and the arithmetic is
 * `390 776 × 1.3 = 508 008.8`, rounded **up** to **508 009** characters.
 * The floor that the projection alone would ask for is
 * `214 000 × 1.3 = 278 200` characters; the limit is above that floor
 * because the *measured* total of run-36 was bigger than the projection,
 * and a limit that stops a round that was really measured is the defect
 * `D1` of the review of run-36.
 *
 * The baseline of **2026-12-03** (the task book carried inside every
 * message) measured **324 692** characters for a whole round of six
 * messages: `324 692 × 1.3 = 422 099.6`, rounded **up** to
 * **422 100** characters. The limit of the round stays at **508 009**
 * characters, because that value still holds the new baseline
 * (`422 100 ≤ 508 009`): a limit that is raised without a measurement
 * behind it is not a measurement.
 *
 * The limit is bounded: a whole round may not be above **600 000**
 * characters, and the old value of 160 000 was below the measured total
 * of run-36, so a normal round of this implementation was stopped by its
 * own gate.
 *
 * **改了上限的轮次看不到自己的效果** — the round that changes these
 * constants runs against the *old* limit; the value written here is the
 * value the *next* round runs with.
 */
export const MAX_RUN_ENVELOPE_LENGTH = 508_009;

/**
 * The length of one message of the host, in characters.
 *
 * The length is the length of the text that goes to the session and not
 * the length of the object: the session reads the text.
 */
export function envelopeLength(envelope: HostEnvelope): number {
  return encodeEnvelope(envelope).length;
}

/**
 * The check of the size of one message of the host.
 *
 * The check is **fail-closed**: a message that is over the limit is
 * refused with an error and the host stops. The message is never
 * shortened, never cut and never sent anyway.
 */
export function checkEnvelopeLength(
  envelope: HostEnvelope,
  limit: number = MAX_ENVELOPE_LENGTH,
): number {
  const length = envelopeLength(envelope);
  if (length > limit) {
    throw new WorkLoopError(
      "BUDGET_EXCEEDED",
      `the message of the host holds ${length} characters and does not fit into the limit of ${limit} characters; it is not sent`,
      { length, limit },
    );
  }
  return length;
}

/** Read an envelope of the host, or null when the body is not one. */
export function decodeEnvelope(text: string): HostEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const kind = (parsed as { kind?: unknown }).kind;
  if (kind === "contract" || kind === "control" || kind === "assignment") {
    return parsed as HostEnvelope;
  }
  return null;
}

/** The role a session of an assignment belongs to. */
export function envelopeRole(envelope: HostEnvelope): WorkLoopRole | null {
  if (envelope.kind === "assignment") return envelope.target_role;
  return "orchestrator";
}

/**
 * The actions of the host.
 *
 * The host does three things inside a round and one thing between rounds.
 *
 * Inside a round the **Orchestrator** decides: it dispatches, it pauses,
 * it summarizes. Those three are the decisions of a role, they are the
 * answer of the Orchestrator, and they live in the contract of the
 * intent (`schemas/work-loop-intent.schema.json`).
 *
 * Between rounds the **host** advances the batch: it reads the next task
 * out of the plan of the batch and starts it. That is not a decision of a
 * role, so it is not in the contract of the intent — a role may not
 * answer with it, and the contract of the intent refuses an answer that
 * claims it.
 *
 * The four actions are written here so that the actions of the host are
 * one fact and not four: the three of a round and the one between rounds
 * are read out of one list, and the fact that the fourth one is not a
 * decision of a role is written down next to it.
 */
export const HOST_ACTIONS = ["dispatch", "pause", "summarize", "advance_batch"] as const;

/** One action of the host. */
export type HostAction = (typeof HOST_ACTIONS)[number];

/**
 * The action of the host that advances a batch.
 *
 * It is the fourth action of the host, and the first one that the host
 * takes by itself: the three others are the decisions of the
 * Orchestrator inside a round, and this one is the host reading the next
 * task of the plan of a batch, checking the countable stop conditions and
 * starting the task that follows.
 *
 * The next task is **derived** and not chosen: it comes out of the plan
 * of the batch (`batch-plan.ts`), and the host may only take this action
 * when the approval of the owner covers that plan.
 */
export const ADVANCE_BATCH_ACTION = "advance_batch";

/**
 * Whether a value is one of the actions of the host.
 *
 * The check is the whole list and nothing else: an action that is not
 * written down is not an action of the host, and the host does not take
 * an action it cannot name.
 */
export function isHostAction(value: unknown): value is HostAction {
  return typeof value === "string" && (HOST_ACTIONS as readonly string[]).includes(value);
}
