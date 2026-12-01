/**
 * The runtime of a round, by role — the counting itself, without any I/O.
 *
 * The panel shows how long the three roles worked. The rule it uses is:
 *
 *   - one dispatch is one run of one role: it starts when the host sends
 *     the task out (`dispatch.sent`) and it ends when the host records the
 *     end of it (`dispatch.updated` with `completed`, `rejected` or
 *     `failed`);
 *   - a dispatch without an end record is still running: it is counted up
 *     to the current time, but when the round itself stopped long ago the
 *     last record of that round is the end of the evidence, so a round
 *     that died on the 18th is not a role that has been working until
 *     today;
 *   - the total of a role is the sum of its runs over every round, and a
 *     round whose ledger cannot be read is left out and counted apart
 *     rather than guessed.
 *
 * The counting lives here, apart from the file that reads the disk, so
 * that it can be checked by a test instead of by a look at the page.
 */

/** The states of a dispatch that mean it is over. */
export const END_STATUS = new Set(["completed", "rejected", "failed"]);

/** Parses a piece of text as JSON, and answers an empty object when it is not JSON. */
export function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/**
 * The runtime of every dispatch of one round, by role.
 *
 * The ledger of the host holds both moments, so a round is counted
 * whether or not its instance is still on the disk.
 */
export function splitRuntime(ledger) {
  const sentAt = new Map();
  const endAt = new Map();
  for (const event of ledger.events) {
    const detail = safeParse(event.detail);
    const id = detail.dispatch_id;
    if (typeof id !== "string") continue;
    if (event.kind === "dispatch.sent") {
      if (!sentAt.has(id)) sentAt.set(id, event.created_at);
    } else if (event.kind === "dispatch.updated" && END_STATUS.has(detail.status)) {
      endAt.set(id, event.created_at);
    }
  }
  const bound = ledger.lastEventAt ? Date.parse(ledger.lastEventAt) : null;
  const closed = new Map();
  const open = [];
  for (const dispatch of ledger.dispatches) {
    const role = dispatch.target_role;
    // A dispatch that was never sent (the host stopped before it left)
    // starts at the moment it was prepared.
    const start = Date.parse(sentAt.get(dispatch.dispatch_id) ?? dispatch.created_at);
    if (!Number.isFinite(start)) continue;
    const endRaw = endAt.get(dispatch.dispatch_id);
    if (endRaw === undefined) {
      open.push({ role, start, bound });
      continue;
    }
    const end = Date.parse(endRaw);
    const ms = Number.isFinite(end) ? Math.max(0, end - start) : 0;
    const cur = closed.get(role) ?? { ms: 0, count: 0 };
    cur.ms += ms;
    cur.count += 1;
    closed.set(role, cur);
  }
  return { closed, open };
}

/**
 * The runtime of a round at a given moment.
 *
 * The closed dispatches are a fact of the past and never change. The
 * dispatches that are still running grow with the clock, so they are
 * added at the moment the panel is asked.
 */
export function materialize(runtime, now) {
  const perRole = new Map();
  const add = (role, ms, count, open) => {
    const cur = perRole.get(role) ?? { ms: 0, count: 0, open: 0 };
    cur.ms += ms;
    cur.count += count;
    cur.open += open;
    perRole.set(role, cur);
  };
  for (const [role, value] of runtime.closed) add(role, value.ms, value.count, 0);
  let open = 0;
  for (const item of runtime.open) {
    const end = item.bound === null ? now : Math.min(now, item.bound);
    add(item.role, Math.max(0, end - item.start), 1, 1);
    open += 1;
  }
  return { perRole, open };
}

/**
 * The runtime of one role over the rounds that came before this one.
 *
 * `rounds` is a list of `{ name, runtime }`, where `runtime` is what
 * `materialize` answered (or `null` for a round whose ledger cannot be
 * read). The rounds that cannot be read are not guessed: they are left
 * out and counted apart.
 */
export function mergeRuntimes(rounds) {
  const perRole = new Map();
  let counted = 0;
  let unreadable = 0;
  let open = 0;
  for (const round of rounds) {
    if (round.runtime === null || round.runtime === undefined) {
      unreadable += 1;
      continue;
    }
    counted += 1;
    open += round.runtime.open;
    for (const [role, value] of round.runtime.perRole) {
      const cur = perRole.get(role) ?? { ms: 0, count: 0, open: 0 };
      cur.ms += value.ms;
      cur.count += value.count;
      cur.open += value.open;
      perRole.set(role, cur);
    }
  }
  return { perRole, counted, unreadable, open };
}

/**
 * The runtime of one role: this round, the rounds before it, and the sum.
 *
 * The sum is what the panel calls the total runtime of the role: the
 * duration of every run of that role, one dispatch at a time.
 */
export function roleRuntime(here, before, role) {
  const round = here.perRole.get(role) ?? { ms: 0, count: 0, open: 0 };
  const past = before.perRole.get(role) ?? { ms: 0, count: 0, open: 0 };
  return {
    roundMs: round.ms,
    totalMs: round.ms + past.ms,
    roundCount: round.count,
    totalCount: round.count + past.count,
    open: round.open + past.open,
  };
}
