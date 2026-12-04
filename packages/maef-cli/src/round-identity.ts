/**
 * The identity of a round that the request side does not have to type.
 *
 * A round needs a name, two ports, the installation of the runtime, the
 * data root of the machine and the model route of the three roles. All of
 * them are mechanical: the machine knows them, and the request side used
 * to type them in anyway. This module derives them, so that the request
 * side only has to say **what the round is about**.
 *
 * What this module does **not** derive: the acceptance of the owner, the
 * risks the owner accepts and the approval of the frozen digest. Those
 * are the owner's own words, and a program that wrote them down would
 * write down a permission that nobody gave.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  defaultRuntimeRoot,
  modelPreferenceRoot,
  readProjectRoleModelChoice,
  repositoryRoot,
} from "../../maef-runner/dist/index.js";
import { allocateRoundPorts, type RoundPorts } from "./free-port.js";

/** The name of a project or of a round inside the runtime data root. */
export function sanitizeRef(text: string): string {
  const cleaned = text.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned === "" ? "round" : cleaned;
}

/**
 * The name of the project inside the runtime data root.
 *
 * The name comes from the directory of the project, because the directory
 * is the one thing the request side always has. A host that wants a
 * different name says so.
 */
export function projectRefOf(projectDir: string): string {
  return sanitizeRef(basename(projectDir));
}

/** The date part of the name of a round. */
function datePart(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

/** A project name that is safe to put into a pattern. */
function escapeRef(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The numbers of the rounds of this project of this day that are taken.
 *
 * A round leaves its number in **three** places, and all three are read:
 * the directory of the round under `runs/`, the request that belongs to it
 * under `requests/`, and the claim that says the number is being taken.
 *
 * The request directory matters for two sessions that start at the same
 * moment: the first one writes its request, and the second one has to see
 * that the number is taken and take the next one. A program that only
 * counted the directories under `runs/` hands the same name to both, and
 * the second session writes into the round of the first one.
 */
export function usedRoundNumbers(options: {
  readonly projectRef: string;
  readonly runtimeRoot: string;
  readonly date?: Date;
}): readonly number[] {
  const projectRef = sanitizeRef(options.projectRef);
  const day = datePart(options.date ?? new Date());
  const numbers = new Set<number>();
  const runsDir = join(options.runtimeRoot, "projects", projectRef, "runs");
  const dirPattern = new RegExp(`^${escapeRef(projectRef)}-${day}-(\\d+)$`);
  try {
    for (const entry of readdirSync(runsDir)) {
      const match = dirPattern.exec(entry);
      if (match === null) continue;
      const number = Number(match[1]);
      if (Number.isInteger(number)) numbers.add(number);
    }
  } catch {
    // The data root holds no round of this project yet.
  }
  const requestsDir = join(options.runtimeRoot, "projects", projectRef, "requests");
  const requestPattern = new RegExp(`^${escapeRef(projectRef)}-${day}-(\\d+)-request\\.md$`);
  const claimPattern = new RegExp(`^${escapeRef(projectRef)}-${day}-(\\d+)\\.claim$`);
  try {
    for (const entry of readdirSync(requestsDir)) {
      const match = requestPattern.exec(entry);
      if (match === null) continue;
      const number = Number(match[1]);
      if (Number.isInteger(number)) numbers.add(number);
    }
  } catch {
    // The data root holds no request of this project yet.
  }
  // The claims of the rounds that are being named right now: they live in
  // a directory of their own, so that they do not look like requests.
  try {
    for (const entry of readdirSync(join(requestsDir, ".claims"))) {
      const match = claimPattern.exec(entry);
      if (match === null) continue;
      const number = Number(match[1]);
      if (Number.isInteger(number)) numbers.add(number);
    }
  } catch {
    // The data root holds no claim of this project yet.
  }
  return [...numbers].sort((left, right) => left - right);
}

/**
 * The name of a round: the project, the day, and the number of the round
 * of that day.
 *
 * The number is read out of the rounds that the data root already holds:
 * a round of the same day that is already there makes the number one
 * larger, so that two rounds of one day never take the same name.
 */
export function deriveRunId(options: {
  readonly projectRef: string;
  readonly runtimeRoot: string;
  readonly date?: Date;
  /** Numbers that are taken by something else and are not to be used. */
  readonly taken?: readonly number[];
}): string {
  const projectRef = sanitizeRef(options.projectRef);
  const day = datePart(options.date ?? new Date());
  const taken = new Set(options.taken ?? []);
  let next = 1;
  for (const number of usedRoundNumbers({
    projectRef,
    runtimeRoot: options.runtimeRoot,
    ...(options.date === undefined ? {} : { date: options.date }),
  })) {
    if (number >= next) next = number + 1;
  }
  while (taken.has(next)) next += 1;
  return `${projectRef}-${day}-${next}`;
}

/**
 * The directory that holds the claims of the rounds of one project.
 *
 * The claims live next to the requests of the project: a number that is
 * being taken and a request that is waiting for its round are two sides of
 * the same thing.
 */
export function claimsDirOf(runtimeRoot: string, projectRef: string): string {
  return join(runtimeRoot, "projects", sanitizeRef(projectRef), "requests", ".claims");
}

/**
 * What the claim of one round says.
 *
 * The claim of a round is written when the round is named, and it holds the
 * two ports of the round as soon as they are taken. A round that is still
 * being prepared has no spec yet, and the claim is the only place where
 * its two ports are written down.
 */
export function claimOfRound(options: {
  readonly runtimeRoot: string;
  readonly projectRef: string;
  readonly runId: string;
}): { readonly instance_port?: number; readonly core_port?: number } | null {
  const claimFile = join(claimsDirOf(options.runtimeRoot, options.projectRef), `${options.runId}.claim`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(claimFile, "utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  const instance = record["instance_port"];
  const core = record["core_port"];
  return {
    ...(typeof instance === "number" && Number.isInteger(instance) ? { instance_port: instance } : {}),
    ...(typeof core === "number" && Number.isInteger(core) ? { core_port: core } : {}),
  };
}

/**
 * The lock of the rounds of one project.
 *
 * The lock is a file that is created with the exclusive flag: the first
 * session that creates it holds it, and the second one waits. A lock that
 * is older than a minute belongs to a session that died, and it is taken
 * over.
 *
 * The lock is what makes the name and the two ports one step: two sessions
 * of the same project that start at the same moment would otherwise take
 * the same number and the same two ports.
 */
async function acquireProjectLock(runtimeRoot: string, projectRef: string): Promise<() => void> {
  const lockFile = join(runtimeRoot, "projects", sanitizeRef(projectRef), ".round-claim.lock");
  mkdirSync(dirname(lockFile), { recursive: true });
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      writeFileSync(lockFile, `${process.pid}\n`, { encoding: "utf8", flag: "wx" });
      return () => {
        try {
          unlinkSync(lockFile);
        } catch {
          // The lock is gone already: nothing to undo.
        }
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      try {
        if (Date.now() - statSync(lockFile).mtimeMs > 60000) {
          unlinkSync(lockFile);
          continue;
        }
      } catch {
        // The lock is gone: the next try takes it.
      }
      if (Date.now() > deadline) {
        throw new Error(
          `another session of this project holds the rounds of this project for longer than 30 seconds: ${lockFile}`,
        );
      }
      // The wait is a real wait: a wait that blocks the machine would also
      // block the session that holds the lock, and the two of them would
      // wait for each other.
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

/**
 * The name of a round and its two ports, taken in one exclusive step.
 *
 * Two sessions of the same project may start at the same moment, and both
 * of them need a name **and** two ports. The name alone is not enough: two
 * rounds of one project that take the same port die before they begin, with
 * an error that says nothing about the port.
 *
 * The whole step is therefore taken under the lock of the project, and the
 * claim file that is written holds the two ports as well as the name. A
 * session that comes later reads that file and leaves the two ports alone.
 */
export async function claimRoundWithPorts(options: {
  readonly projectRef: string;
  readonly runtimeRoot: string;
  readonly date?: Date;
  readonly excludePorts?: readonly number[];
}): Promise<{ runId: string; instancePort: number; corePort: number }> {
  const projectRef = sanitizeRef(options.projectRef);
  const runtimeRoot = options.runtimeRoot;
  const release = await acquireProjectLock(runtimeRoot, projectRef);
  try {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const runId = deriveRunId({
        projectRef,
        runtimeRoot,
        ...(options.date === undefined ? {} : { date: options.date }),
      });
      const claimsDir = claimsDirOf(runtimeRoot, projectRef);
      mkdirSync(claimsDir, { recursive: true });
      const claimFile = join(claimsDir, `${runId}.claim`);
      // The claim is written **before** the ports are taken, so that a
      // session that comes later sees the number as taken even when it
      // reads the claim before the ports are written into it.
      try {
        writeFileSync(claimFile, `${JSON.stringify({ run_id: runId })}\n`, { encoding: "utf8", flag: "wx" });
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "EEXIST") throw error;
        continue;
      }
      const machineClaims = claimedPortsOfMachine({ runtimeRoot });
      const ports = await allocateRoundPorts({
        exclude: [...machineClaims.map((claim) => claim.port), ...(options.excludePorts ?? [])],
        holders: machineClaims.map((claim) => ({
          port: claim.port,
          holder: `the round ${claim.runId} of the project ${claim.projectRef}`,
        })),
      });
      writeFileSync(
        claimFile,
        `${JSON.stringify({
          run_id: runId,
          instance_port: ports.instancePort,
          core_port: ports.corePort,
        })}\n`,
        { encoding: "utf8" },
      );
      return { runId, instancePort: ports.instancePort, corePort: ports.corePort };
    }
    throw new Error("the rounds of this project of this day cannot be named any further");
  } finally {
    release();
  }
}

/**
 * The name of the round that a request file already belongs to.
 *
 * The request of a round is written by the program itself, at
 * `<data root>/projects/<project>/requests/<round>-request.md`. When that
 * file is handed back to the program, the round it belongs to is named by
 * the file: a round that is prepared in two steps is **one** round, not
 * two. A program that counts the rounds of the data root again on the
 * second step gives the round a new name, and the plan that the owner
 * filled in is then a plan of a round that nobody reads.
 *
 * The name is taken only when the file really is a request of a round of
 * this project — its name carries the project and the round — and only
 * when it is the request of a round of this data root (the file sits in
 * the requests directory of this project, or the round of that name is
 * already there).
 */
export function runIdOfRequestFile(options: {
  readonly requestFile: string;
  readonly projectRef: string;
  readonly runtimeRoot: string;
}): string | null {
  const projectRef = sanitizeRef(options.projectRef);
  const base = basename(options.requestFile);
  const pattern = new RegExp(`^${projectRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d{8})-(\\d+)-request\\.md$`);
  const match = pattern.exec(base);
  if (match === null) return null;
  const runId = `${projectRef}-${match[1]}-${match[2]}`;
  const requestsDir = join(options.runtimeRoot, "projects", projectRef, "requests");
  const ofThisRoot = resolve(dirname(resolve(options.requestFile))).startsWith(resolve(requestsDir));
  const roundIsThere = existsSync(join(options.runtimeRoot, "projects", projectRef, "runs", runId));
  if (!ofThisRoot && !roundIsThere) return null;
  return runId;
}

/**
 * The name of the round that a request belongs to, read out of the
 * requests of the data root.
 *
 * A request that the owner wrote somewhere else does not carry the name of
 * its round in its file name. Its **content** does: the program copies the
 * request of every round into the requests directory of the data root,
 * under the name of that round, and a request that comes back unchanged is
 * the request of the round whose copy it is.
 *
 * A request that matches more than one round is not matched at all: the
 * program would have to guess which of them the owner meant, and a guess
 * here would freeze the wrong round.
 */
export function runIdOfRequestContent(options: {
  readonly runtimeRoot: string;
  readonly projectRef: string;
  readonly requestText: string;
}): string | null {
  const projectRef = sanitizeRef(options.projectRef);
  const requestsDir = join(options.runtimeRoot, "projects", projectRef, "requests");
  const pattern = new RegExp(`^${projectRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d{8})-(\\d+)-request\\.md$`);
  const wanted = options.requestText.replace(/\r\n/g, "\n").trim();
  const matches: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(requestsDir);
  } catch {
    return null;
  }
  for (const entry of entries) {
    const match = pattern.exec(entry);
    if (match === null) continue;
    let text: string;
    try {
      text = readFileSync(join(requestsDir, entry), "utf8");
    } catch {
      continue;
    }
    if (text.replace(/\r\n/g, "\n").trim() === wanted) matches.push(`${projectRef}-${match[1]}-${match[2]}`);
  }
  if (matches.length !== 1) return null;
  return matches[0]!;
}

/**
 * The installation of the runtime: the program that runs this command.
 *
 * The installation is read only, and the round holds it away for its
 * duration.
 */
export function installRootOf(): string {
  return repositoryRoot();
}

/** The data root of the machine: where the round lives. */
export function runtimeRootOf(): string {
  return defaultRuntimeRoot();
}

/**
 * The binary of the runtime, read out of the machine.
 *
 * The places that are read are, in this order: the name the environment
 * gives, the `bin` directory of the installation of MAEF, the global
 * directory of the npm packages, and the `PATH` of the machine. The
 * shims of npm (`.cmd` on Windows) are **not** taken: the round starts
 * the binary as a process, and a shim is not a program.
 */
export function findNativeBinary(options?: {
  readonly installRoot?: string;
  readonly env?: NodeJS.ProcessEnv;
}): string | null {
  const env = options?.env ?? process.env;
  const names = process.platform === "win32" ? ["opencode.exe"] : ["opencode"];
  const candidates: string[] = [];
  const named = env["MAEF_OPENCODE_BINARY"];
  if (typeof named === "string" && named.trim() !== "") candidates.push(named.trim());
  const installRoot = options?.installRoot ?? installRootOf();
  for (const name of names) candidates.push(join(installRoot, "bin", name));
  const appData = env["APPDATA"];
  if (typeof appData === "string" && appData.trim() !== "") {
    for (const name of names) {
      candidates.push(join(appData, "npm", "node_modules", "@opencode", "cli", "bin", name));
    }
  }
  const pathValue = env["PATH"] ?? env["Path"] ?? "";
  for (const entry of pathValue.split(process.platform === "win32" ? ";" : ":")) {
    const dir = entry.trim();
    if (dir === "") continue;
    for (const name of names) candidates.push(join(dir, name));
  }
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // The candidate is not there: the next one is tried.
    }
  }
  return null;
}

/** The model route of the three roles, when the project already holds one. */
export interface ReusedRoleModelChoice {
  readonly providerId: string;
  readonly modelId: string;
  readonly source: string;
}

/**
 * The model route that the project already chose.
 *
 * The choice is read out of the preferences of the machine, and only a
 * choice that the owner gave for this project and that the owner allowed
 * to be used again counts. A project that holds no such choice has none:
 * the round then asks the owner, and the refusal of the round says so.
 */
export function readReusedRoleModelChoice(options: {
  readonly projectDir: string;
  readonly runtimeRoot?: string;
}): ReusedRoleModelChoice | null {
  const runtimeRoot = options.runtimeRoot ?? runtimeRootOf();
  const preferenceRoot = modelPreferenceRoot(runtimeRoot, false);
  const choice = readProjectRoleModelChoice(preferenceRoot, options.projectDir);
  if (choice === null) return null;
  const first = choice.roles.orchestrator;
  if (first === undefined) return null;
  return { providerId: first.provider_id, modelId: first.model_id, source: choice.source };
}

/** Everything that the request side does not have to type in. */
export interface RoundIdentity {
  readonly runId: string;
  readonly projectRef: string;
  readonly instancePort: number;
  readonly corePort: number;
  readonly nativeBinaryPath: string;
  readonly installRoot: string;
  readonly runtimeRoot: string;
  readonly providerId: string;
  readonly modelId: string;
  /** Whether the model route comes from a choice the owner already gave. */
  readonly modelReused: boolean;
}

/**
 * The ports that the rounds of this project have already claimed.
 *
 * A port that is free right now may be the port of a round that is still
 * alive: the isolated instance of that round holds it, and the round that
 * takes it dies before it begins. This is the port collision that the
 * rounds of this installation hit (the run whose two ports were the same
 * is refused by the contract of the spec, and the round that took the
 * port of a running round failed with an error that said nothing about
 * the port).
 *
 * The ports are read out of the frozen spec of every round of the
 * project. A round that is over still has its spec, and its ports are
 * free again — but a port of a spec is only excluded while that spec is
 * there, and the machine's own answer decides the rest.
 */
export function claimedPortsOfProject(options: {
  readonly projectRef: string;
  readonly runtimeRoot: string;
}): readonly number[] {
  return claimedPortsOfRuns({ runtimeRoot: options.runtimeRoot, projectRef: options.projectRef });
}

/** One port that a round holds, and who holds it. */
export interface ClaimedPort {
  readonly port: number;
  readonly projectRef: string;
  readonly runId: string;
}

/**
 * The ports that the rounds of the machine have already claimed.
 *
 * The table of claims used to be kept per project: each project read its
 * own rounds and its own claims, and a round of one project could take
 * the port of a round of **another** project. That is what happened in
 * the third round of the demo: the demo froze the ports 45104 and 45105,
 * and a round of the business project took them as soon as the instance of
 * the demo stopped — so the demo could not be continued, and the error
 * said nothing about the port.
 *
 * The ports of a machine are a fact of the machine and not of a project:
 * the table is therefore read across every project of the data root, and
 * the port that another project holds is excluded as well.
 */
export function claimedPortsOfMachine(options: {
  readonly runtimeRoot: string;
}): readonly ClaimedPort[] {
  const runtimeRoot = options.runtimeRoot;
  const projectsDir = join(runtimeRoot, "projects");
  let projects: string[];
  try {
    projects = readdirSync(projectsDir);
  } catch {
    return [];
  }
  const claims: ClaimedPort[] = [];
  for (const projectRef of projects) {
    const runsDir = join(projectsDir, projectRef, "runs");
    for (const [runId, port] of portsOfRuns(runsDir)) {
      claims.push({ port, projectRef, runId });
    }
    const claimsDir = join(projectsDir, projectRef, "requests", ".claims");
    for (const [runId, port] of portsOfClaims(claimsDir)) {
      claims.push({ port, projectRef, runId });
    }
  }
  return claims;
}

/** The ports that the rounds of every project of the machine hold. */
export function claimedPortsAcrossProjects(options: {
  readonly runtimeRoot: string;
}): readonly number[] {
  return [...new Set(claimedPortsOfMachine(options).map((claim) => claim.port))].sort((left, right) => left - right);
}

/**
 * The ports of the rounds of one project, read out of the specs and the
 * claims of that project.
 */
function claimedPortsOfRuns(options: {
  readonly runtimeRoot: string;
  readonly projectRef: string;
}): readonly number[] {
  const runsDir = join(options.runtimeRoot, "projects", options.projectRef, "runs");
  const ports: number[] = [];
  for (const [, port] of portsOfRuns(runsDir)) ports.push(port);
  for (const [, port] of portsOfClaims(claimsDirOf(options.runtimeRoot, options.projectRef))) ports.push(port);
  return ports;
}

/**
 * The ports of the rounds that are there, read out of their specs.
 *
 * A round of this machine keeps its spec in two places: the draft one
 * under `materials/spec/`, and the frozen one under `materials/managed/`.
 * The old layout put it directly under the round; that place is read as
 * well, so that a round that was prepared by an older version of the
 * program is not forgotten.
 */
function portsOfRuns(runsDir: string): readonly (readonly [string, number])[] {
  const found: (readonly [string, number])[] = [];
  let entries: string[];
  try {
    entries = readdirSync(runsDir);
  } catch {
    return found;
  }
  for (const entry of entries) {
    const specFiles = [
      join(runsDir, entry, "materials", "spec", "round-spec.json"),
      join(runsDir, entry, "materials", "managed", "round-spec.json"),
      join(runsDir, entry, "spec", "round-spec.json"),
    ];
    for (const specFile of specFiles) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(specFile, "utf8"));
      } catch {
        continue;
      }
      if (typeof parsed !== "object" || parsed === null) continue;
      const record = parsed as Record<string, unknown>;
      const runId = typeof record["run_id"] === "string" ? record["run_id"] : entry;
      for (const key of ["instance_port", "core_port"]) {
        const value = record[key];
        if (typeof value === "number" && Number.isInteger(value)) found.push([runId, value]);
      }
    }
  }
  return found;
}

/**
 * The ports of the rounds that are being named right now: their ports are
 * taken before the spec of the round is written, and a round that takes
 * them dies before it begins.
 */
function portsOfClaims(claimsDir: string): readonly (readonly [string, number])[] {
  const found: (readonly [string, number])[] = [];
  let entries: string[];
  try {
    entries = readdirSync(claimsDir);
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!entry.endsWith(".claim")) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(claimsDir, entry), "utf8"));
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null) continue;
    const record = parsed as Record<string, unknown>;
    const runId =
      typeof record["run_id"] === "string" ? record["run_id"] : entry.replace(/\.claim$/, "");
    for (const key of ["instance_port", "core_port"]) {
      const value = record[key];
      if (typeof value === "number" && Number.isInteger(value)) found.push([runId, value]);
    }
  }
  return found;
}

/**
 * Derive the identity of a round.
 *
 * The ports are asked of the machine at this moment: two free ones, never
 * the same, never a reserved one, and never the port of a round of the
 * same project that is still there.
 */
export async function deriveRoundIdentity(options: {
  readonly projectDir: string;
  readonly projectRef?: string;
  readonly runtimeRoot?: string;
  readonly installRoot?: string;
  readonly providerId?: string;
  readonly modelId?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** The ports that the round may not take, on top of the reserved ones. */
  readonly excludePorts?: readonly number[];
  /**
   * The name of the round, when the round already has one.
   *
   * A round that is prepared in two steps is one round: the second step
   * takes the name of the first one, and the ports of the first one as
   * well. Without this, the second step counts the rounds of the data
   * root again, gives the round a new name, and the plan that the owner
   * filled in belongs to a round that nobody reads.
   */
  readonly runId?: string;
  /** The two ports of a round that is already there. */
  readonly ports?: { readonly instancePort: number; readonly corePort: number };
}): Promise<RoundIdentity> {
  const runtimeRoot = options.runtimeRoot ?? runtimeRootOf();
  const installRoot = options.installRoot ?? installRootOf();
  const projectRef = options.projectRef ?? projectRefOf(options.projectDir);
  const claimed = claimedPortsAcrossProjects({ runtimeRoot });
  let runId: string;
  let ports: RoundPorts;
  if (options.ports !== undefined) {
    // The round is already there: it keeps its two ports.
    runId = options.runId ?? deriveRunId({ projectRef, runtimeRoot });
    ports = { instancePort: options.ports.instancePort, corePort: options.ports.corePort };
  } else if (options.runId !== undefined) {
    // The round has its name already, but its spec is not written yet: the
    // claim of that round holds the two ports that were taken for it.
    runId = options.runId;
    const claim = claimOfRound({ runtimeRoot, projectRef, runId });
    ports =
      claim?.instance_port !== undefined && claim.core_port !== undefined
        ? { instancePort: claim.instance_port, corePort: claim.core_port }
        : await allocateRoundPorts({ exclude: [...claimed, ...(options.excludePorts ?? [])] });
  } else {
    // A round that is being named right now: its name and its two ports
    // are taken in one exclusive step, so that two sessions of the same
    // project that start at the same moment do not take the same ones.
    const claimedRound = await claimRoundWithPorts({
      projectRef,
      runtimeRoot,
      ...(options.excludePorts === undefined ? {} : { excludePorts: options.excludePorts }),
    });
    runId = claimedRound.runId;
    ports = { instancePort: claimedRound.instancePort, corePort: claimedRound.corePort };
  }
  const binary = findNativeBinary({ installRoot, ...(options.env === undefined ? {} : { env: options.env }) });
  if (binary === null) {
    throw new Error(
      "the installation of the runtime cannot be found: name it with MAEF_OPENCODE_BINARY or install the @opencode/cli package",
    );
  }
  const reused = readReusedRoleModelChoice({ projectDir: options.projectDir, runtimeRoot });
  const providerId = options.providerId ?? reused?.providerId ?? "";
  const modelId = options.modelId ?? reused?.modelId ?? "";
  return {
    runId,
    projectRef,
    instancePort: ports.instancePort,
    corePort: ports.corePort,
    nativeBinaryPath: binary,
    installRoot,
    runtimeRoot,
    providerId,
    modelId,
    modelReused: options.providerId === undefined && reused !== null,
  };
}

/**
 * The files of a project that a host may look at when it looks for the
 * grant of the owner.
 *
 * The order is the order of the closeness: the file of the project itself
 * comes first, and the file of the preparation of a round comes second.
 */
export function standingGrantCandidates(projectDir: string): readonly string[] {
  return Object.freeze([
    join(projectDir, "maef", "standing-grants.json"),
    join(projectDir, "maef-data", "prep", "standing-grants-v1.json"),
    join(projectDir, "maef-data", "prep", "standing-grants.json"),
  ]);
}

/** The grant of the owner that the project holds, when it holds one. */
export function findStandingGrant(projectDir: string): string | null {
  for (const candidate of standingGrantCandidates(projectDir)) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}
