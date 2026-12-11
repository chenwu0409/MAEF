/** Mechanical capabilities, generated from the approved run policy, not role norms. */
import type { TaskPolicy } from "./types.js";
import { checkScopeSubset } from "./policy.js";
import {
  COMMAND_REQUEST_FORM_RULE,
  READ_REFERENCE_FORM_RULE,
  commandBaselinesOf,
} from "./answer-shape.js";
import { authorizationFilePaths } from "./authorization-files.js";

/**
 * The map of the paths of the contract material of one round.
 *
 * This is the machine side of the channel: the paths of the material that
 * this round has, in the form in which a role may open them. The channel
 * that the role reads is {@link ContractReadChannel}: it says the same
 * thing in the words of the host.
 *
 * Every field is a path or `null`. A field is `null` when the round has
 * no such material: the map never names a path that is not there.
 *
 * The shape of this map is the shape that the contract of the envelopes
 * (`schemas/work-loop-envelope.schema.json`) fixes for the field
 * `contract_read_channel`, and the host checks every message of a run
 * against it before it sends the message.
 *
 * The map is **not** part of the scope of the dispatch: the scope says
 * what a role may ask for, and it is delivered once; the map says where
 * the material of the contract of the round is, and it travels with every
 * message of the run.
 */
export interface ContractReadPathMap {
  /** The workspace of the reviewer of the round. */
  readonly reviewer_workspace: string | null;
  /** The checklist that the round has to verify. */
  readonly acceptance_checklist: string | null;
  /** The ledger of the tasks of the project, which holds the card of the task. */
  readonly task_card: string | null;
  /** The ledger of the real rounds of the project. */
  readonly round_registry: string | null;
  /** The register of the readings, in the data root of the machine. */
  readonly reading_register: string | null;
}

/**
 * The five fields of the map, in the order they are written.
 *
 * The order is the order of the round: the workspace of the reviewer and
 * the checklist of the round come first, and the register of the readings
 * comes last, because it is the only one that the host fills in itself.
 */
export const CONTRACT_READ_FIELDS = [
  "reviewer_workspace",
  "acceptance_checklist",
  "task_card",
  "round_registry",
  "reading_register",
] as const;

/** The name of one field of the map. */
export type ContractReadField = (typeof CONTRACT_READ_FIELDS)[number];

/**
 * The map of a round that has no contract material.
 *
 * Every field is `null`: the map says that the round has no such
 * material, and it does not say that the material is somewhere else.
 */
export function emptyContractReadPathMap(): ContractReadPathMap {
  return {
    reviewer_workspace: null,
    acceptance_checklist: null,
    task_card: null,
    round_registry: null,
    reading_register: null,
  };
}

/**
 * The channel of the read face of the roles.
 *
 * The scope says what a role may ask for; the channel says where the
 * material of the contract of the round is. A role that may not open a
 * path of that material finds the path in the channel and finds the
 * content of it in the message, and a role that may open it finds the
 * path and opens it itself.
 *
 * Every field of the channel is a short description, in the words of the
 * host, of where the material may be found. A round that has no such
 * material says so in the text of the field: the channel never leaves a
 * role to guess whether a material is missing or merely unnamed.
 *
 * The channel is **read-only**: it names material and it carries it, and
 * it grants nothing. It adds no write path, no command and no host to the
 * round, and it never writes a byte into the `.sop/` of a project.
 */
export interface ContractReadChannel {
  /** What the channel is. */
  meaning: "read_only_channel_to_the_key_fields_of_the_round_contract";
  /** The workspace of the reviewer of the round. */
  reviewer_workspace: string;
  /** The checklist that the round has to verify. */
  verification_checklist: string;
  /** The card of the task of the round. */
  task_card: string;
  /** The ledger of the rounds of the project. */
  round_ledger: string;
  /** The rule of the channel. */
  rule: string;
}

/** What the channel is, in the words of the contract. */
export const CONTRACT_READ_CHANNEL_MEANING =
  "read_only_channel_to_the_key_fields_of_the_round_contract" as const;

/**
 * The rule of the channel.
 *
 * The rule says what the channel does and what it does not do: it names
 * the material and it carries it, and it grants nothing at all.
 */
export const CONTRACT_READ_CHANNEL_RULE =
  "这条通道只读：它不增加任何写面、命令或主机。" +
  "读面之内的材料给你路径，你自己打开；读面之外的材料把内容随本条消息送到。" +
  "你读到哪儿、读数记到哪儿，写在你自己的报告里，宿主记在机器自己的账上，一个字节也不写进项目的 .sop/。";

/**
 * The four fields of the channel, in the order they are written.
 *
 * The order is the order of the round: the workspace of the reviewer and
 * the checklist of the round come first, and the ledger of the rounds
 * comes last.
 */
export const CONTRACT_READ_CHANNEL_FIELDS = [
  "reviewer_workspace",
  "verification_checklist",
  "task_card",
  "round_ledger",
] as const;

/** The name of one field of the channel. */
export type ContractReadChannelField = (typeof CONTRACT_READ_CHANNEL_FIELDS)[number];

/**
 * The name of every field of the channel, in the words of the host.
 *
 * The name is what the role reads; the field name is what the machine
 * reads, and the role may write the field name down in its report when it
 * writes down where its reading landed.
 */
export const CONTRACT_READ_CHANNEL_LABELS: Readonly<Record<ContractReadChannelField, string>> = {
  reviewer_workspace: "复核者工作区",
  verification_checklist: "要验清单",
  task_card: "任务卡",
  round_ledger: "轮次台账",
};

/**
 * The channel of a round, built out of the description of every field.
 *
 * The function is pure: it writes a channel and it writes nothing else.
 */
export function contractReadChannelOf(
  fields: Readonly<Record<ContractReadChannelField, string>>,
): ContractReadChannel {
  return {
    meaning: CONTRACT_READ_CHANNEL_MEANING,
    reviewer_workspace: fields.reviewer_workspace,
    verification_checklist: fields.verification_checklist,
    task_card: fields.task_card,
    round_ledger: fields.round_ledger,
    rule: CONTRACT_READ_CHANNEL_RULE,
  };
}

/**
 * The text of the channel that travels with the message of a role.
 *
 * The text is the channel itself: the four fields with the description of
 * where the material may be found, and the rule of the channel. It is
 * written for the role that reads it, and it says nothing that the scope
 * of the round does not say already.
 */
export function renderContractReadChannel(channel: ContractReadChannel): string {
  const lines = CONTRACT_READ_CHANNEL_FIELDS.map(
    (field) => `- ${CONTRACT_READ_CHANNEL_LABELS[field]}（${field}）：${channel[field]}`,
  );
  return [
    "--- 读面通道（只读）：这一轮契约的关键字段 ---",
    `含义（meaning）：${channel.meaning}`,
    ...lines,
    `规则：${channel.rule}`,
  ].join("\n");
}

export interface DispatchScope {
  readonly files_meaning: "write_requests_only";
  readonly read_files_meaning: "references_within_existing_read_grant";
  readonly instruction_target: number;
  readonly instruction_max: number;
  /**
   * What an empty `network` means.
   *
   * The scope used to carry read, write and commands, and not the hosts.
   * A role that asked for a host therefore could not tell "no host was
   * granted" from "the host was not mentioned", and asked every round.
   * The empty array now says it out loud: nothing was granted.
   */
  readonly network_meaning: "granted_hosts_only";
  /**
   * The form of a request of a command.
   *
   * The grant of a command may carry the marker of the arguments: it is a
   * pattern that says "this command with its arguments". A request is not a
   * pattern, and a request that carries the marker is refused. The scope
   * now says which of the two forms a request takes, and it says it next to
   * the commands of every role.
   */
  readonly command_request_meaning: "whole_command_with_its_own_arguments";
  /** The rule of a request of a command, in the words of the host. */
  readonly command_request_rule: string;
  /**
   * The form of a read reference.
   *
   * A read reference names a file that the **dispatched** role has to read,
   * so it lies inside the read face of that role and not inside the face of
   * the Orchestrator that asks for it.
   */
  readonly read_reference_meaning: "inside_the_read_list_of_the_role_that_is_dispatched";
  /** The rule of a read reference, in the words of the host. */
  readonly read_reference_rule: string;
  /**
   * The files that no role of the round may write.
   *
   * They are the boundary of the round itself, so they are named here
   * instead of being offered: a role that does not know that a file is out
   * of bounds asks for it, and a request that is refused for a reason
   * nobody could have known costs a repair of the round.
   */
  readonly authorization_files_meaning: "no_role_may_write_them";
  /** The files that no role of the round may write. */
  readonly authorization_files: readonly string[];
  readonly roles: Readonly<Record<"builder" | "guardian", {
    readonly read: readonly string[];
    readonly write: readonly string[];
    readonly commands: readonly string[];
    /**
     * The base of every command of the role.
     *
     * The base is the command without the marker of the arguments: the
     * request writes the base and its own arguments, and it writes them as
     * one whole string. A **script wildcard** is not a base and is not in
     * this list: it is a grant of the scripts of a directory, and the
     * request is one script of it with its own name. The wildcard is in
     * `commands`, and the rule of the request is in
     * `command_request_rule`.
     */
    readonly command_baselines: readonly string[];
    /**
     * The hosts this role may reach. It is empty when no host was granted.
     *
     * The list is the grant of the round, not a request: a host that is not
     * in it is outside the scope, whatever the role asks for.
     */
    readonly network: readonly string[];
  }>>;
}

export function dispatchScopeOf(
  policy: TaskPolicy,
  instructionMax: number,
): DispatchScope {
  const role = (name: "builder" | "guardian") => {
    const commands = [...(policy.roleCommands?.[name] ?? policy.commands)];
    return {
      read: [...(policy.read?.[name] ?? [])],
      write: [...(policy.roleWrites?.[name] ?? policy.files)],
      commands,
      command_baselines: [...commandBaselinesOf(commands)],
      // The grant of the round is one grant: every role of the run reaches
      // the hosts the policy names, and no host that it does not name.
      network: [...policy.network],
    };
  };
  return { files_meaning: "write_requests_only", read_files_meaning: "references_within_existing_read_grant",
    instruction_target: 4000, instruction_max: instructionMax, network_meaning: "granted_hosts_only",
    command_request_meaning: "whole_command_with_its_own_arguments",
    command_request_rule: COMMAND_REQUEST_FORM_RULE,
    read_reference_meaning: "inside_the_read_list_of_the_role_that_is_dispatched",
    read_reference_rule: READ_REFERENCE_FORM_RULE,
    authorization_files_meaning: "no_role_may_write_them",
    authorization_files: [...authorizationFilePaths()],
    roles: { builder: role("builder"), guardian: role("guardian") } };
}

/** References never add a native read permission or a write permission. */
export function readReferenceProblems(policy: TaskPolicy, role: "builder" | "guardian", files: readonly string[]) {
  return checkScopeSubset("files", files, policy.read?.[role] ?? []);
}
