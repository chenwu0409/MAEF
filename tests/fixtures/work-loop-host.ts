/**
 * The work-loop host as a separate process.
 *
 * The fixture exists so that two real processes can contend for one
 * work-loop file. Everything it uses is synthetic: the sessions are files
 * in a temporary directory, not native sessions, and the answers come from
 * the scripts of the stand-in.
 *
 * The command is one JSON object in the first argument:
 *
 *   { "kind": "hold",       ... }  start a run and stay alive
 *   { "kind": "try-start",  ... }  try to become the owner and to start a run
 *   { "kind": "takeover",   ... }  take the file over and reconcile the run
 *   { "kind": "stale-write",... }  try to write with an epoch that is not the owner
 *   { "kind": "claim",      ... }  try to claim one dispatch of the file
 *   { "kind": "finish",     ... }  start a run and drive it to its end
 *   { "kind": "advance-one",... }  start a run, take one step and die
 *   { "kind": "drive",      ... }  take a run over and drive it to its end
 *
 * Every command prints one JSON line on the standard output.
 */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  WorkLoopService,
  WorkLoopStore,
  contextOf,
  directPassScript,
  isWorkLoopError,
  type PortMessage,
  type PortPage,
  type PortSendRequest,
  type PortSendResult,
  type HostEnvelope,
  type WorkLoopPort,
  type WorkLoopRole,
  type WorkLoopStartInput,
} from "../../packages/maef-orchestrator/src/index.js";

interface SessionFile {
  readonly id: string;
  readonly role: WorkLoopRole;
  messages: PortMessage[];
  keys: Record<string, string>;
  turns: number;
}

type SessionState = Record<string, SessionFile>;

const BASE_TIME = Date.parse("2026-01-01T00:00:00.000Z");

/**
 * A stand-in whose sessions live in a file.
 *
 * The file is shared by the processes, so a test can see what one process
 * sent and what another one did with it.
 */
class FileBackedPort implements WorkLoopPort {
  private counter = 0;

  constructor(
    private readonly statePath: string,
    private readonly sendsPath: string,
    private readonly roleBySession: Record<string, WorkLoopRole>,
  ) {}

  private read(): SessionState {
    if (!existsSync(this.statePath)) return {};
    return JSON.parse(readFileSync(this.statePath, "utf8")) as SessionState;
  }

  private write(state: SessionState): void {
    writeFileSync(this.statePath, JSON.stringify(state, null, 2));
  }

  async send(request: PortSendRequest): Promise<PortSendResult> {
    const state = this.read();
    const session = state[request.sessionId];
    if (!session) throw new Error(`the session ${request.sessionId} is not known`);
    const envelope = JSON.parse(request.text) as HostEnvelope;
    if (envelope.kind === "contract") {
      // A new task starts the script of every role again: the sessions of
      // a task are the sessions of the next task.
      for (const other of Object.values(state)) {
        other.turns = 0;
      }
    }
    // The input of a key is the message with that key as its id: the host
    // finds exactly that message again and attributes the output to it.
    const input = this.makeMessage(session, "user", request.text, null, true, request.messageKey);
    session.messages.push(input);
    session.keys[request.messageKey] = input.id;

    const turns = directPassScript.turns[session.role];
    const turn = turns[session.turns];
    session.turns += 1;
    if (turn) {
      const response = turn.respond(contextOf(envelope, session.turns - 1));
      const text =
        typeof response.body === "string" ? response.body : JSON.stringify(response.body);
      session.messages.push(
        this.makeMessage(session, "assistant", text, response.finish ?? "stop", response.complete ?? true),
      );
    }
    this.write(state);
    appendFileSync(
      this.sendsPath,
      `${JSON.stringify({
        sessionId: request.sessionId,
        messageKey: request.messageKey,
        dispatchId: request.dispatchId,
      })}\n`,
    );
    return { ackId: request.messageKey };
  }

  async findInput(sessionId: string, messageKey: string): Promise<PortMessage | null> {
    const session = this.read()[sessionId];
    if (!session) return null;
    const id = session.keys[messageKey];
    if (!id) return null;
    return session.messages.find((message) => message.id === id) ?? null;
  }

  async readMessages(
    sessionId: string,
    options: { readonly afterId?: string; readonly limit: number },
  ): Promise<PortPage> {
    const session = this.read()[sessionId];
    if (!session) throw new Error(`the session ${sessionId} is not known`);
    const start = options.afterId
      ? session.messages.findIndex((message) => message.id === options.afterId) + 1
      : 0;
    const page = session.messages.slice(start, start + options.limit);
    const more = start + options.limit < session.messages.length;
    const last = page[page.length - 1];
    return { messages: page, cursor: more && last ? last.id : null, complete: !more };
  }

  async executionState(sessionId: string): Promise<{ state: "idle" | "running" | "unknown" }> {
    if (!this.read()[sessionId]) throw new Error(`the session ${sessionId} is not known`);
    return { state: "idle" };
  }

  private makeMessage(
    session: SessionFile,
    kind: PortMessage["kind"],
    text: string,
    finish: string | null,
    complete: boolean,
    id?: string,
  ): PortMessage {
    this.counter += 1;
    // The id of a message is unique in the file of the session: two
    // processes write into it, so the count of the messages is part of it.
    const sequence = session.messages.length;
    return {
      id: id ?? `syn-msg-${session.id}-${sequence}-${this.counter}`,
      role: session.role,
      sessionId: session.id,
      kind,
      text,
      finish,
      complete,
      // The time of a message follows the count of the messages of the
      // session: two processes write into the same file, and the order of
      // the messages may not change.
      createdAt: new Date(BASE_TIME + sequence * 1000).toISOString(),
    };
  }
}

interface Command {
  readonly kind: string;
  readonly runDir: string;
  readonly projectRef: string;
  readonly taskRef?: string;
  /**
   * The directory of the project that the roles receive the rules of.
   *
   * The fixture of the test writes the constitution and the ledger of the
   * project there before the process starts.
   */
  readonly projectDir: string;
  readonly epoch: string;
  readonly ownerId: string;
  readonly statePath: string;
  readonly sendsPath: string;
  readonly sessions: Record<string, WorkLoopRole>;
}

function portOf(command: Command): FileBackedPort {
  const port = new FileBackedPort(command.statePath, command.sendsPath, command.sessions);
  if (!existsSync(command.statePath)) {
    const state: SessionState = {};
    for (const [sessionId, role] of Object.entries(command.sessions)) {
      state[sessionId] = { id: sessionId, role, messages: [], keys: {}, turns: 0 };
    }
    writeFileSync(command.statePath, JSON.stringify(state, null, 2));
  }
  return port;
}

function inputOf(command: Command): WorkLoopStartInput {
  return {
    taskRef: command.taskRef ?? "task_process",
    projectRef: command.projectRef,
    projectDir: command.projectDir,
    coreStoreId: "store_process",
    coreEpoch: "epoch_core_process",
    taskInput: "Deliver the agreed change inside the granted scope and review it.",
    roles: Object.entries(command.sessions).map(([sessionId, role]) => ({
      role,
      sessionId,
      synthetic: true,
    })),
    policy: {
      files: ["packages/maef-orchestrator/src"],
      commands: ["pnpm run test"],
      network: [],
      budget: 12,
      wallClockMs: 900_000,
      requestTimeoutMs: 5_000,
    },
  };
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

async function main(): Promise<void> {
  const command = JSON.parse(process.argv[2] ?? "{}") as Command;

  if (command.kind === "stale-write") {
    // The store is opened without the lifecycle lock and without a claim on
    // purpose: the epoch of the database is the authority, not the lock.
    // A writer with an old epoch must be refused.
    const store = new WorkLoopStore(join(command.runDir, "work-loop.db"), command.epoch);
    try {
      try {
        store.createRun({
          runId: "run_stale",
          taskRef: "task_stale",
          projectRef: `${command.projectRef}_stale`,
          projectDir: command.projectDir,
          coreStoreId: "store_process",
          coreEpoch: "epoch_core_process",
          policy: {
            files: [],
            commands: [],
            network: [],
            budget: 1,
            wallClockMs: 900_000,
            requestTimeoutMs: 5_000,
          },
          state: "active",
          budgetTotal: 1,
          budgetReserved: 0,
          budgetConsumed: 0,
          startedAt: "2026-11-16T10:00:00.000Z",
          deadlineAt: "2026-11-16T10:15:00.000Z",
          createdAt: "2026-11-16T10:00:00.000Z",
          updatedAt: "2026-11-16T10:00:00.000Z",
        });
        print({ ok: true, code: "WRITTEN" });
      } catch (error) {
        print({
          ok: false,
          code: isWorkLoopError(error) ? error.code : "UNKNOWN",
          message: String((error as Error | undefined)?.message ?? error),
        });
      }
    } finally {
      store.close();
    }
    return;
  }

  if (command.kind === "claim") {
    // The store is opened without the lifecycle lock on purpose: the claim
    // of a dispatch is a compare and set in the file, not a promise of the
    // memory of one process. Two processes that use the same epoch may
    // claim the same dispatch; exactly one of them wins.
    const store = new WorkLoopStore(join(command.runDir, "work-loop.db"), command.epoch);
    try {
      store.claim(command.ownerId);
      const run = store.getActiveRunByProject(command.projectRef);
      const dispatch = run ? store.getLastDispatch(run.runId) : null;
      const claimed = dispatch ? store.claimDispatch(dispatch.dispatchId) : null;
      print({
        ok: claimed !== null,
        dispatches: [
          {
            dispatchId: dispatch?.dispatchId ?? "",
            messageKey: dispatch?.messageKey ?? "",
            status: claimed?.status ?? dispatch?.status ?? "unknown",
          },
        ],
      });
    } finally {
      store.close();
    }
    return;
  }

  let service: WorkLoopService;
  try {
    service = WorkLoopService.open({
      runDir: command.runDir,
      port: portOf(command),
      epoch: command.epoch,
      ownerId: command.ownerId,
    });
  } catch (error) {
    print({
      ok: false,
      code: isWorkLoopError(error) ? error.code : "UNKNOWN",
      message: String((error as Error | undefined)?.message ?? error),
    });
    process.exitCode = 2;
    return;
  }

  try {
    if (command.kind === "hold") {
      const started = service.start(inputOf(command));
      print({
        ok: true,
        runId: started.run.runId,
        dispatches: started.dispatches.map((dispatch) => ({
          dispatchId: dispatch.dispatchId,
          messageKey: dispatch.messageKey,
          status: dispatch.status,
        })),
      });
      // The process stays alive and holds the lock of the directory. The
      // timer keeps the event loop busy: a promise that never settles would
      // let node end the process on its own.
      await new Promise<void>((resolve) => {
        const timer = setInterval(() => {}, 1000);
        const stop = () => {
          clearInterval(timer);
          resolve();
        };
        process.on("SIGTERM", stop);
        process.on("SIGINT", stop);
      });
      return;
    }
    if (command.kind === "try-start") {
      try {
        const started = service.start(inputOf(command));
        print({ ok: true, runId: started.run.runId });
      } catch (error) {
        print({
          ok: false,
          code: isWorkLoopError(error) ? error.code : "UNKNOWN",
          message: String((error as Error | undefined)?.message ?? error),
        });
        process.exitCode = 3;
      }
      return;
    }
    if (command.kind === "finish") {
      // Start a run and drive it to its end. The team is released with the
      // terminal state of the run, so the next task may use the same three
      // sessions.
      const started = service.start(inputOf(command));
      const status = await service.advance(started.run.runId);
      print({
        ok: true,
        runId: started.run.runId,
        state: status.run.state,
        dispatches: status.dispatches.map((dispatch) => ({
          dispatchId: dispatch.dispatchId,
          messageKey: dispatch.messageKey,
          status: dispatch.status,
        })),
        sessions: service.database.listSessionOwners(started.run.runId),
      });
      return;
    }
    if (command.kind === "advance-one") {
      // Start a run and take one step. The process ends right after that:
      // the file of the run keeps the state of the step, and the lock of
      // the directory is released by the operating system.
      const started = service.start(inputOf(command));
      const status = await service.advance(started.run.runId, { maxSteps: 1 });
      print({
        ok: true,
        runId: started.run.runId,
        state: status.run.state,
        dispatches: status.dispatches.map((dispatch) => ({
          dispatchId: dispatch.dispatchId,
          messageKey: dispatch.messageKey,
          status: dispatch.status,
        })),
      });
      return;
    }
    if (command.kind === "drive") {
      // Take a run over and drive it to its end. The reconciliation comes
      // first: it reads the sessions of the roles and converges the
      // dispatch that the dead owner had sent.
      const run = service.database.getActiveRunByProject(command.projectRef);
      if (!run) {
        print({ ok: false, code: "NO_RUN" });
        process.exitCode = 4;
        return;
      }
      const reconciled = await service.reconcile(run.runId);
      const status = await service.advance(run.runId);
      print({
        ok: true,
        runId: run.runId,
        outcome: reconciled.outcome,
        state: status.run.state,
        dispatches: status.dispatches.map((dispatch) => ({
          dispatchId: dispatch.dispatchId,
          messageKey: dispatch.messageKey,
          status: dispatch.status,
        })),
        sessions: service.database.listSessionOwners(run.runId),
      });
      return;
    }
    if (command.kind === "takeover") {
      const run = service.database.getActiveRunByProject(command.projectRef);
      if (!run) {
        print({ ok: false, code: "NO_RUN" });
        process.exitCode = 4;
        return;
      }
      const reconciled = await service.reconcile(run.runId);
      const status = service.status(run.runId);
      print({
        ok: true,
        runId: run.runId,
        outcome: reconciled.outcome,
        dispatches: status.dispatches.map((dispatch) => ({
          dispatchId: dispatch.dispatchId,
          messageKey: dispatch.messageKey,
          status: dispatch.status,
          ownerEpoch: dispatch.ownerEpoch,
        })),
        events: status.events.map((event) => ({
          kind: event.kind,
          detail: event.detail,
        })),
      });
      return;
    }
    print({ ok: false, code: "UNKNOWN_COMMAND" });
    process.exitCode = 5;
  } finally {
    service.close();
  }
}

await main();
