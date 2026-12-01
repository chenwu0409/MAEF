/** Mechanical capabilities, generated from the approved run policy, not role norms. */
import type { TaskPolicy } from "./types.js";
import { checkScopeSubset } from "./policy.js";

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
  readonly roles: Readonly<Record<"builder" | "guardian", {
    readonly read: readonly string[];
    readonly write: readonly string[];
    readonly commands: readonly string[];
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
  const role = (name: "builder" | "guardian") => ({
    read: [...(policy.read?.[name] ?? [])],
    write: [...(policy.roleWrites?.[name] ?? policy.files)],
    commands: [...(policy.roleCommands?.[name] ?? policy.commands)],
    // The grant of the round is one grant: every role of the run reaches
    // the hosts the policy names, and no host that it does not name.
    network: [...policy.network],
  });
  return { files_meaning: "write_requests_only", read_files_meaning: "references_within_existing_read_grant",
    instruction_target: 4000, instruction_max: instructionMax, network_meaning: "granted_hosts_only",
    roles: { builder: role("builder"), guardian: role("guardian") } };
}

/** References never add a native read permission or a write permission. */
export function readReferenceProblems(policy: TaskPolicy, role: "builder" | "guardian", files: readonly string[]) {
  return checkScopeSubset("files", files, policy.read?.[role] ?? []);
}
