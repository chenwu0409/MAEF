/** Mechanical capabilities, generated from the approved run policy, not role norms. */
import type { TaskPolicy } from "./types.js";
import { checkScopeSubset } from "./policy.js";
import {
  COMMAND_REQUEST_FORM_RULE,
  READ_REFERENCE_FORM_RULE,
  commandBaselinesOf,
} from "./answer-shape.js";
import { authorizationFilePaths } from "./authorization-files.js";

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
     * one whole string.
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

export function dispatchScopeOf(policy: TaskPolicy, instructionMax: number): DispatchScope {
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
