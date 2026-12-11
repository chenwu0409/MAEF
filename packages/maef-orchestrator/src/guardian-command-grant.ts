/**
 * The command list of the reviewer, projected by the host.
 *
 * The commands of the reviewer come from the standing grant of the owner.
 * A round may not write that list by hand: a list that is written by hand
 * drifts away from the grant, and then the reviewer reads two lists in one
 * message -- one that says "only these five" and the grant that allows
 * seven -- and it asks for commands the owner already granted. That is
 * what happened in the real round `meetus-004-r7` (R-FIX-264).
 *
 * The host projects the grant, and the projection is what travels: the
 * contract of the assignment carries the list in `allowed_commands` and
 * `verification_commands`, and the guidance of the index says which list is
 * the one.
 *
 * What the host does **not** do is rewrite the instruction of the
 * Orchestrator. The instruction is the Orchestrator's own text, and the
 * host that rewrites it writes the task of a role -- and it breaks the
 * length of the instruction that the owner approved. The correction goes
 * into the channels the host owns: the contract and the guidance of the
 * index.
 */

/**
 * The commands of the reviewer, as the grant of the owner names them.
 *
 * The per-role list of the grant comes first; the ceiling of the round is
 * the fallback for a grant that names no list of its own. The list is
 * copied, trimmed and de-duplicated: two places that name the same
 * command are one command.
 */
export function guardianCommandGrantOf(
  roleCommands: readonly string[] | undefined,
  ceiling: readonly string[],
): readonly string[] {
  const list = roleCommands && roleCommands.length > 0 ? roleCommands : ceiling;
  const seen = new Set<string>();
  for (const command of list) {
    const trimmed = command.trim();
    if (trimmed.length > 0) seen.add(trimmed);
  }
  return [...seen];
}

/**
 * The guidance of the index that says which list of commands is the one.
 *
 * The guidance is one cell of the index of the task input: it tells the
 * reviewer which parts of the contract of the assignment to read, and it
 * says that the list of the contract is the list of the grant. A list of
 * commands that a text carries -- in the instruction of the Orchestrator or
 * in the envelope -- is not the list, and it does not narrow the grant.
 *
 * The guidance names the count of the list so that a reviewer that reads
 * two lists can see at once that they are not the same list.
 */
export function guardianCommandGuidance(commands: readonly string[]): string {
  return (
    "读 objective、allowed_commands、verification_commands 三段；" +
    `复核者可用命令清单以本契约的 allowed_commands 为准（宿主按负责人的常设授权档投影，共 ${commands.length} 条）；` +
    "指令正文与派工信封里自己写的命令清单不作数，也不收窄授权档"
  );
}
