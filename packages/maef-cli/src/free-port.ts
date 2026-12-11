/**
 * The free ports of a round.
 *
 * The ports of a round used to be typed in by hand, and two rounds of the
 * same machine took the same one: the second round then died before it
 * began, with an error that said nothing about the port. The port is a
 * mechanical fact of the machine, so the machine finds one.
 *
 * What this module does **not** do: it does not hold a port. It binds a
 * port for a moment to learn whether the port is free, lets go of it, and
 * hands the number over. The round that takes the number binds it again,
 * and the race that remains is the race of every program that asks for a
 * port this way.
 *
 * The ports of the platform that no round may take are reserved here: the
 * well-known port 4096 belongs to the proxy of the machine, and a round
 * that takes it makes the round of the proxy fail in a way that has
 * nothing to do with the round.
 */

import { createServer } from "node:net";

/** The ports that no round may take. */
export const RESERVED_PORTS: readonly number[] = Object.freeze([4096]);

/** The range of the ports that a round may take when no other range is named. */
export interface PortRange {
  readonly start: number;
  readonly end: number;
}

/**
 * The default range of the ports of a round.
 *
 * The range sits above the well-known ports and below the range that the
 * platform reserves for itself, and it is far away from the ports of the
 * services that a machine usually runs.
 */
export const DEFAULT_PORT_RANGE: PortRange = Object.freeze({ start: 45100, end: 45999 });

/**
 * Whether a port can be bound on the loopback right now.
 *
 * The answer is a reading of the machine at this moment, and nothing more:
 * a port that is free now may be taken a second later.
 */
export function isPortFree(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      resolve(false);
      return;
    }
    if (RESERVED_PORTS.includes(port)) {
      resolve(false);
      return;
    }
    const server = createServer();
    let settled = false;
    const done = (value: boolean): void => {
      if (settled) return;
      settled = true;
      try {
        server.close();
      } catch {
        // The server was never opened: there is nothing to close.
      }
      resolve(value);
    };
    server.once("error", () => done(false));
    server.once("listening", () => done(true));
    try {
      server.listen(port, host);
    } catch {
      done(false);
    }
  });
}

/**
 * The ports of a round: two of them, and they are not the same one.
 *
 * The instance of the round and the Core of the round listen at the same
 * time, so the two ports have to be different from each other.
 */
export interface RoundPorts {
  readonly instancePort: number;
  readonly corePort: number;
}

/**
 * Take two free ports out of the range.
 *
 * The ports are taken one after the other, and the second one is never the
 * first one: the round holds both at the same time.
 *
 * The holders of the excluded ports may be named: a round that finds no
 * port left has to say **who** holds the ports of the range, otherwise the
 * person who reads the error has to go looking for it.
 */
export async function allocateRoundPorts(options?: {
  readonly range?: PortRange;
  readonly exclude?: readonly number[];
  readonly holders?: readonly { readonly port: number; readonly holder: string }[];
}): Promise<RoundPorts> {
  const range = options?.range ?? DEFAULT_PORT_RANGE;
  const taken = new Set<number>([...(options?.exclude ?? []), ...RESERVED_PORTS]);
  const found: number[] = [];
  for (let port = range.start; port <= range.end && found.length < 2; port += 1) {
    if (taken.has(port)) continue;
    if (!(await isPortFree(port))) continue;
    taken.add(port);
    found.push(port);
  }
  if (found.length < 2) {
    const held = (options?.holders ?? [])
      .filter((entry) => entry.port >= range.start && entry.port <= range.end)
      .map((entry) => `${entry.port} is held by ${entry.holder}`);
    throw new Error(
      `no two free ports are left in the range ${range.start}-${range.end}${held.length === 0 ? "" : ` (${held.join("; ")})`}`,
    );
  }
  return { instancePort: found[0]!, corePort: found[1]! };
}
