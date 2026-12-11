/**
 * The command surface of a round, read for the owner and for the roles.
 *
 * The command surface of a role is the list of commands the round granted
 * it. A grant of one line is a command with its arguments, and the
 * arguments are checked on their own shape. This module is the fixed
 * entry that answers one question: **is this command inside the command
 * surface of this round, and which line of the grant covers it?**
 *
 * It reads the frozen spec of the round and it writes nothing. It grants
 * nothing and it runs nothing: a command that is not covered is not a
 * refusal of the round, it is a fact that the owner decides on, by
 * amending the standing grant of the round.
 *
 * The reading has two levels, and the difference matters:
 *
 * - the command is covered by a line of the grant (the line is named);
 * - the command is covered by a line of the grant **once its arguments are
 *   allowed** (the line is named, and the arguments that made it fit are
 *   named too). A request that is refused because the arguments could not
 *   be written is a different fact from a request that names a command
 *   that was never granted, and the owner reads them differently.
 */

import { isInsideScope, isSafeCommand, parseCommandRule } from "@maef/orchestrator";
import { readRoundSpec, type RoundSpec } from "../../maef-runner/dist/round-spec.js";

/** The three roles of a round. */
export const ROLES = ["orchestrator", "builder", "guardian"] as const;
export type Role = (typeof ROLES)[number];

/** How one command sits against the command surface of one role. */
export interface CommandScopeVerdict {
  readonly role: Role;
  /** The command itself is on the list of the grant of the role. */
  readonly granted: boolean;
  /** The line of the grant that covers the command, when one does. */
  readonly covered_by: string | null;
  /** Why the command is not covered, when it is not. */
  readonly reason: string | null;
  /**
   * The grant that would cover the command if its arguments were written
   * in the shape the arguments allow.
   *
   * This is the fact that makes the request channel readable: a command
   * that is on the list but whose parameters cannot be written is one
   * amendment of one line away, and not a new command.
   */
  readonly needs_arguments_shape: string | null;
}

export interface CommandScopeReading {
  readonly ok: boolean;
  readonly problem: "invalid_spec" | "missing_command" | null;
  readonly round_id: string | null;
  readonly command: string | null;
  readonly roles: readonly CommandScopeVerdict[];
  readonly note: string;
}

/**
 * Read the command surface of a round against one command.
 *
 * The function is pure: it reads a spec and a command and it writes
 * nothing. A spec that cannot be read is not a reading.
 */
export function readCommandScope(
  specFile: string,
  command: string,
  roleFilter?: Role,
): CommandScopeReading {
  const note =
    "只读读数：没有运行任何命令，没有改授权档，也没有代替负责人裁定；未覆盖的命令由负责人修改常设授权档后生效。";
  if (typeof command !== "string" || command.trim() === "") {
    return { ok: false, problem: "missing_command", round_id: null, command: null, roles: [], note };
  }
  let spec: RoundSpec;
  try {
    spec = readRoundSpec(specFile);
  } catch {
    return { ok: false, problem: "invalid_spec", round_id: null, command, roles: [], note };
  }
  const roles = ROLES.filter((role) => roleFilter === undefined || role === roleFilter).map((role) =>
    verdictOf(spec, role, command),
  );
  return { ok: true, problem: null, round_id: spec.run_id, command, roles, note };
}

/** The verdict of one role against one command. */
function verdictOf(spec: RoundSpec, role: Role, command: string): CommandScopeVerdict {
  const granted = spec.roles[role].commands;
  if (!isSafeCommand(command)) {
    return {
      role,
      granted: false,
      covered_by: null,
      reason: "这条命令自身不安全：它把别的命令串了进来，或者有重定向、变量展开。",
      needs_arguments_shape: null,
    };
  }
  for (const line of granted) {
    if (isInsideScope("commands", command, line)) {
      return { role, granted: true, covered_by: line, reason: null, needs_arguments_shape: null };
    }
  }
  // The command is not covered. The question that helps the owner is
  // whether it would be covered by a line of the grant once its arguments
  // are written in a shape the arguments allow.
  for (const line of granted) {
    const rule = parseCommandRule(line);
    if (rule === null || rule.kind !== "with_arguments") continue;
    if (!command.startsWith(`${rule.base} `)) continue;
    return {
      role,
      granted: false,
      covered_by: null,
      reason: "命令本身在授权行里，但参数写法不被这一行允许。",
      needs_arguments_shape: line,
    };
  }
  return {
    role,
    granted: false,
    covered_by: null,
    reason: "授权档里没有覆盖这条命令的行。",
    needs_arguments_shape: null,
  };
}

/** The reading as text, for the owner. */
export function renderCommandScope(reading: CommandScopeReading): string {
  if (!reading.ok) {
    return reading.problem === "missing_command"
      ? "maef work-loop command-scope --spec <file> --command \"<整串命令>\"\n"
      : "这一轮的 spec 读不出来；没有取得任何读数。\n";
  }
  const lines: string[] = [`轮次 ${reading.round_id} 的命令面读数：`, `命令：${reading.command}`];
  for (const verdict of reading.roles) {
    if (verdict.granted) {
      lines.push(`· ${verdict.role}：已授权，由这一行覆盖 → ${verdict.covered_by}`);
    } else if (verdict.needs_arguments_shape !== null) {
      lines.push(
        `· ${verdict.role}：未覆盖；命令在授权行里，参数写法不被允许 → 需修改的行：${verdict.needs_arguments_shape}（${verdict.reason}）`,
      );
    } else {
      lines.push(`· ${verdict.role}：未覆盖（${verdict.reason}）`);
    }
  }
  lines.push(reading.note);
  return `${lines.join("\n")}\n`;
}
