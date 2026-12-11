/**
 * The runtime read-only switch of the round.
 *
 * While a round is alive the host must not write the repository: a write of
 * the host during the round is not a change of the product and it must not
 * be attributed to the roles. The switch refuses such a write and records
 * it, instead of letting it pass silently.
 *
 * The same holds for the commands of the host that write on the disk: the
 * gate commands of the SOP (`sync`, `check`, `audit`, `guard`) write
 * `.sop/sync.json` and `.sop/state.json`, and they are refused while the
 * round is alive as well.
 *
 * The record of the switch lives **outside** of the repository: a round
 * that has to record a fact must not write it into the repository that it
 * is watching.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { SAFETY_CODES } from "./contract.js";

/**
 * The commands of the host that write on the disk.
 *
 * The gate commands of the SOP write their state into `.sop/`, and the
 * commands that build the product write into `dist/` and `build/`. They
 * are refused while a round is alive.
 */
export const DISK_WRITING_COMMAND_PATTERNS: RegExp[] = [
  /(^|[\\/\s])sop\.py"?\s+(sync|check|audit|guard|verify|baseline|release|checkpoint)\b/i,
  /(^|[\\/\s])sop\.py"?\s+task\b/i,
  /(^|[\\/\s])pnpm(\.cmd)?\s+(run\s+)?(build|typecheck|test|lint)\b/i,
  /(^|[\\/\s])npm(\.cmd)?\s+(run\s+)?(build|test)\b/i,
  /(^|[\\/\s])(?:npx\s+)?tsc(\.cmd)?\b/i,
  /(^|[\\/\s])(?:npx\s+)?vitest(\.cmd)?\b/i,
];

/** True when the command writes on the disk. */
export function isDiskWritingCommand(command: string): boolean {
  const text = String(command ?? "");
  if (text.trim() === "") return false;
  return DISK_WRITING_COMMAND_PATTERNS.some((pattern) => pattern.test(text));
}

/** A write or a command that the switch refused. */
export interface RuntimeViolation {
  at: string;
  kind: "write" | "command";
  target: string;
  code: string;
  reason: string;
}

/** The answer of the switch to a request of the host. */
export interface GuardVerdict {
  allowed: boolean;
  code: string | null;
  reason: string;
}

/**
 * The runtime read-only switch.
 *
 * The switch is live between `start()` and `stop()`. While it is live,
 * every write into the repository and every disk writing command of the
 * host is refused and recorded.
 */
export class RuntimeReadOnlyGuard {
  readonly repoRoot: string;
  readonly stateFile: string | null;
  readonly runId: string | null;
  readonly now: () => number;
  private live = false;
  private readonly recorded: RuntimeViolation[] = [];

  constructor({
    repoRoot,
    stateFile = null,
    runId = null,
    now = () => Date.now(),
  }: {
    repoRoot: string;
    stateFile?: string | null;
    runId?: string | null;
    now?: () => number;
  }) {
    this.repoRoot = resolve(repoRoot);
    this.stateFile = stateFile;
    this.runId = runId;
    this.now = now;
  }

  /** True when the round is alive and the repository is read-only. */
  isLive(): boolean {
    return this.live;
  }

  /** Every violation that the switch refused, in the order of the refusals. */
  violations(): RuntimeViolation[] {
    return [...this.recorded];
  }

  /** Make the repository read-only for the host. */
  start(): GuardVerdict {
    if (this.live) {
      return { allowed: true, code: null, reason: "the switch is already live" };
    }
    this.live = true;
    return {
      allowed: true,
      code: null,
      reason: "the repository is read-only for the host while the round is alive",
    };
  }

  /** Let the host write the repository again. */
  stop(): GuardVerdict {
    if (!this.live) {
      return { allowed: true, code: null, reason: "the switch was not live" };
    }
    this.live = false;
    return { allowed: true, code: null, reason: "the round is over; the host may write the repository again" };
  }

  /**
   * Ask the switch whether the host may write a path.
   *
   * The answer is a refusal and a record when the round is alive and the
   * path lies inside the repository.
   */
  assertHostWrite(target: string): GuardVerdict {
    if (!this.live) {
      return { allowed: true, code: null, reason: "no round is alive" };
    }
    if (!this.isInsideRepository(target)) {
      return {
        allowed: true,
        code: null,
        reason: "the path lies outside the repository; the round does not watch it",
      };
    }
    const reason = `the host may not write the repository while the round is alive (${target})`;
    this.record({
      at: new Date(this.now()).toISOString(),
      kind: "write",
      target: String(target),
      code: SAFETY_CODES.runtime_write_violation,
      reason,
    });
    return { allowed: false, code: SAFETY_CODES.runtime_write_violation, reason };
  }

  /**
   * Ask the switch whether the host may run a command.
   *
   * The gate commands of the SOP are refused while the round is alive: they
   * write `.sop/sync.json` and `.sop/state.json` into the repository.
   */
  assertHostCommand(command: string): GuardVerdict {
    if (!this.live) {
      return { allowed: true, code: null, reason: "no round is alive" };
    }
    if (!isDiskWritingCommand(command)) {
      return { allowed: true, code: null, reason: "the command does not write the repository" };
    }
    const reason = `the host may not run a command that writes the repository while the round is alive (${String(command)})`;
    this.record({
      at: new Date(this.now()).toISOString(),
      kind: "command",
      target: String(command),
      code: SAFETY_CODES.runtime_write_violation,
      reason,
    });
    return { allowed: false, code: SAFETY_CODES.runtime_write_violation, reason };
  }

  /** True when a path lies inside the repository of the round. */
  isInsideRepository(target: string): boolean {
    const resolved = isAbsolute(target) ? resolve(target) : resolve(this.repoRoot, target);
    const rel = relative(this.repoRoot, resolved);
    if (rel === "") return true;
    if (rel.startsWith("..")) return false;
    return !rel.startsWith(`..${sep}`);
  }

  /** Record a violation, outside of the repository. */
  private record(violation: RuntimeViolation): void {
    this.recorded.push(violation);
    if (this.stateFile === null) return;
    try {
      mkdirSync(dirname(this.stateFile), { recursive: true });
      writeFileSync(
        this.stateFile,
        `${JSON.stringify({ run_id: this.runId, violations: this.recorded }, null, 2)}\n`,
        { encoding: "utf8" },
      );
    } catch {
      // The record of the switch is a convenience; a failure to write it
      // never changes the verdict of the switch.
    }
  }
}
