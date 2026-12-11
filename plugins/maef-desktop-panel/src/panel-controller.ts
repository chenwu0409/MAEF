/**
 * The window-side control of the panel.
 *
 * The controller owns the rules that keep the panel honest:
 * - the session of the current route is captured synchronously, before any
 *   request, so a reply belongs to the project it was asked for,
 * - a change of the session clears the old text, the old timestamp and the
 *   old error at once,
 * - every request carries a generation; a late reply of an older generation
 *   is dropped,
 * - a reply that arrives after the panel went away is dropped.
 *
 * The controller holds no framework state on purpose: the panel binds it to
 * the view, and the tests drive it directly.
 */

import type {
  ProgressReplyValue,
  ProgressRoundsReplyValue,
  TeamStatusReplyValue,
} from "./contract";

export type PanelStatus =
  | "idle"
  | "loading"
  | "ready"
  | "unregistered"
  | "unauthorized"
  | "unavailable";

export interface PanelState {
  status: PanelStatus;
  /** The rendered status of the current project; empty unless ready. */
  text: string;
  /** Why the panel has no status; empty when it has one. */
  detail: string;
  /** The name of the current project, when the Core knows it. */
  projectName: string | null;
  /** When the status was read, or null when it was not read yet. */
  refreshedAt: number | null;
}

export interface TeamStatusClient {
  status(
    input: { sessionID: string },
    options?: { signal?: AbortSignal },
  ): Promise<TeamStatusReplyValue>;
}

export interface PanelControllerOptions {
  /** The client of the main process. */
  client: TeamStatusClient;
  /** The signal of the plugin; it aborts when the plugin goes away. */
  signal?: AbortSignal;
  /** The clock of the panel. */
  now?: () => number;
}

export interface PanelController {
  /** The state of the panel. */
  state(): PanelState;
  /** Follows the state; returns the function that stops following it. */
  subscribe(listener: (state: PanelState) => void): () => void;
  /** Tells the controller which session the current route has. */
  sync(sessionID: string | null): void;
  /** Reads the status of the current session again. */
  refresh(): Promise<void>;
  /** Ends the controller: later replies are dropped. */
  dispose(): void;
}

const EMPTY: PanelState = {
  status: "idle",
  text: "",
  detail: "",
  projectName: null,
  refreshedAt: null,
};

/**
 * Create the panel controller.
 */
export function createPanelController(options: PanelControllerOptions): PanelController {
  const now = options.now ?? (() => Date.now());
  const listeners = new Set<(state: PanelState) => void>();
  let state: PanelState = { ...EMPTY };
  let sessionID: string | null = null;
  let generation = 0;
  let disposed = false;

  function publish(next: PanelState): void {
    state = next;
    for (const listener of [...listeners]) listener(state);
  }

  function clear(): void {
    publish({ ...EMPTY });
  }

  async function read(target: string, gen: number): Promise<void> {
    try {
      const reply = await options.client.status(
        { sessionID: target },
        options.signal ? { signal: options.signal } : undefined,
      );
      if (disposed || gen !== generation) return;
      if (options.signal?.aborted) return;
      applyReply(reply);
    } catch (error) {
      if (disposed || gen !== generation) return;
      if (options.signal?.aborted) return;
      publish({
        status: "unavailable",
        text: "",
        detail: String((error as Error | undefined)?.message ?? error),
        projectName: null,
        refreshedAt: null,
      });
    }
  }

  function applyReply(reply: TeamStatusReplyValue): void {
    if (reply.kind === "ready") {
      publish({
        status: "ready",
        text: reply.text,
        detail: "",
        projectName: reply.project?.name ?? null,
        refreshedAt: reply.refreshedAt ?? now(),
      });
      return;
    }
    publish({
      status:
        reply.kind === "unregistered"
          ? "unregistered"
          : reply.kind === "unauthorized"
            ? "unauthorized"
            : "unavailable",
      text: "",
      detail: reply.detail ?? "",
      projectName: null,
      refreshedAt: null,
    });
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    sync(next) {
      if (disposed) return;
      if (next === sessionID) return;
      sessionID = next;
      // The old data belongs to the old project: it goes before the new
      // request starts, not after it answers.
      generation += 1;
      clear();
      if (next === null) return;
      publish({ ...state, status: "loading" });
      void read(next, generation);
    },
    async refresh() {
      if (disposed || sessionID === null) return;
      generation += 1;
      const gen = generation;
      publish({ ...state, status: "loading", detail: "" });
      await read(sessionID, gen);
    },
    dispose() {
      disposed = true;
      generation += 1;
      listeners.clear();
    },
  };
}

/**
 * The state of the progress board of the work loop.
 *
 * The window holds the **rendered** board and nothing else: it may not
 * name a path, it may not name a project and it never reads a file.
 *
 * It also holds the **structured** board of the same progress, when the
 * main process sent one. The two come from one source: the text was
 * rendered from the board. The older fields stay, so that a host that
 * answers with text alone still works.
 */
export type ProgressPanelStatus = "idle" | "loading" | "ready" | "unavailable";

export interface ProgressPanelState {
  status: ProgressPanelStatus;
  /** The rendered board of the work loop; empty when there is none. */
  text: string;
  /** Why the board has no progress; empty when it has one. */
  detail: string;
  /**
   * The structured board of the same progress, or null when the reply had
   * none. It is the board the text was rendered from.
   */
  board: ProgressReplyValue["board"] | null;
  /** The rounds of the project, newest first; empty when there are none. */
  rounds: readonly ProgressRoundSummaryView[];
  /** The round that runs now; null when nobody names one. */
  currentRunId: string | null;
  /** The round a human picked; null when the current round is shown. */
  selectedRunId: string | null;
  /** When the board was read; null when it was not read yet. */
  refreshedAt: number | null;
}

/** One round of the project, as the picker of the panel shows it. */
export interface ProgressRoundSummaryView {
  readonly runId: string;
  readonly label: string;
  readonly state: string;
  readonly writtenAt: string;
  readonly updatedAt: string;
  /** Whether this round is the one on the screen. */
  readonly selected: boolean;
}

/** The client of the main process for the progress board. */
export interface ProgressStatusClient {
  progress(
    input: { sessionID: string; roundId?: string },
    options?: { signal?: AbortSignal },
  ): Promise<ProgressReplyValue>;
  /** The list of the rounds; absent when the host does not have it. */
  rounds?(
    input: { sessionID: string },
    options?: { signal?: AbortSignal },
  ): Promise<ProgressRoundsReplyValue>;
}

/** The options of the controller of the progress board. */
export interface ProgressPanelControllerOptions {
  /** The client of the main process. */
  client: ProgressStatusClient;
  /** The signal of the plugin; it aborts when the plugin goes away. */
  signal?: AbortSignal;
  /** The clock of the panel. */
  now?: () => number;
}

/** The options of a refresh of the board of the work loop. */
export interface ProgressRefreshOptions {
  /**
   * Whether the refresh keeps the board on the screen while it reads.
   *
   * The poll of every two seconds is quiet: the board that is on the screen
   * stays there until the new one is there. A refresh that a human asked
   * for is not quiet: it says that it is loading.
   */
  readonly quiet?: boolean;
}

/** The controller of the progress board. */
export interface ProgressPanelController {
  /** The state of the board. */
  state(): ProgressPanelState;
  /** Follows the state; returns the function that stops following it. */
  subscribe(listener: (state: ProgressPanelState) => void): () => void;
  /** Tells the controller which session the current route has. */
  sync(sessionID: string | null): void;
  /** Reads the board of the current session again. */
  refresh(options?: ProgressRefreshOptions): Promise<void>;
  /** Reads the list of the rounds of the current session again. */
  listRounds(): Promise<void>;
  /** Shows one round instead of the current one. */
  selectRound(runId: string): void;
  /** Ends the controller: later replies are dropped. */
  dispose(): void;
}

const EMPTY_PROGRESS: ProgressPanelState = {
  status: "idle",
  text: "",
  detail: "",
  board: null,
  rounds: [],
  currentRunId: null,
  selectedRunId: null,
  refreshedAt: null,
};

/**
 * Create the controller of the progress board.
 *
 * The rules are the rules of the team status: the session of the current
 * route is captured synchronously, a change of the session clears the old
 * board at once, every request carries a generation and a late reply of an
 * older generation is dropped.
 */
export function createProgressPanelController(
  options: ProgressPanelControllerOptions,
): ProgressPanelController {
  const now = options.now ?? (() => Date.now());
  const listeners = new Set<(state: ProgressPanelState) => void>();
  let state: ProgressPanelState = { ...EMPTY_PROGRESS };
  let sessionID: string | null = null;
  let generation = 0;
  let roundsGeneration = 0;
  let selectedRunId: string | null = null;
  let disposed = false;

  function publish(next: ProgressPanelState): void {
    state = next;
    for (const listener of [...listeners]) listener(state);
  }

  function clear(): void {
    publish({ ...EMPTY_PROGRESS });
  }

  async function read(target: string, gen: number): Promise<void> {
    try {
      const reply =
        selectedRunId === null
          ? await options.client.progress(
              { sessionID: target },
              options.signal ? { signal: options.signal } : undefined,
            )
          : await options.client.progress(
              { sessionID: target, roundId: selectedRunId },
              options.signal ? { signal: options.signal } : undefined,
            );
      if (disposed || gen !== generation) return;
      if (options.signal?.aborted) return;
      applyReply(reply);
    } catch (error) {
      if (disposed || gen !== generation) return;
      if (options.signal?.aborted) return;
      publish({
        ...state,
        status: "unavailable",
        text: "",
        detail: String((error as Error | undefined)?.message ?? error),
        board: null,
      });
    }
  }

  /**
   * Read the list of the rounds of the project.
   *
   * The list has its own generation: choosing a round changes the board
   * and must not throw the list away, and a list of another project must
   * never land on the panel of this one.
   */
  async function listRounds(): Promise<void> {
    if (disposed || sessionID === null) return;
    const list = options.client.rounds;
    if (typeof list !== "function") return;
    const gen = roundsGeneration;
    const target = sessionID;
    try {
      const reply = await list.call(
        options.client,
        { sessionID: target },
        options.signal ? { signal: options.signal } : undefined,
      );
      if (disposed || gen !== roundsGeneration) return;
      if (options.signal?.aborted) return;
      applyRounds(reply);
    } catch {
      // The list of the rounds is an extra: a host that cannot answer it
      // leaves the panel with the rounds it already had.
    }
  }

  function applyRounds(reply: ProgressRoundsReplyValue): void {
    if (reply.kind !== "ready") {
      publish({ ...state, rounds: [], currentRunId: null, selectedRunId });
      return;
    }
    publish({
      ...state,
      // The round that is on the screen is the one a human picked, and the
      // round that runs now when nobody picked one: the two are the same
      // thing for the picker of the panel.
      rounds: reply.rounds.map((round) => ({
        ...round,
        selected: round.runId === (selectedRunId ?? reply.currentRunId),
      })),
      currentRunId: reply.currentRunId,
      selectedRunId,
    });
  }

  function applyReply(reply: ProgressReplyValue): void {
    if (reply.kind === "ready") {
      publish({
        ...state,
        status: "ready",
        text: reply.text,
        detail: "",
        board: reply.board ?? null,
        rounds: state.rounds.map((round) => ({
          ...round,
          // The round on the screen is the one a human picked, and the
          // round that runs now when nobody picked one.
          selected: round.runId === (selectedRunId ?? state.currentRunId),
        })),
        selectedRunId,
        refreshedAt: reply.refreshedAt ?? now(),
      });
      return;
    }
    publish({
      ...state,
      status: "unavailable",
      // The text of a board that could not be read is the board of the
      // missing progress itself; it says why.
      text: reply.text ?? "",
      detail: reply.detail ?? "",
      board: null,
      selectedRunId,
    });
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    sync(next) {
      if (disposed) return;
      if (next === sessionID) return;
      sessionID = next;
      // The old board belongs to the old project: it goes before the new
      // request starts, not after it answers.
      generation += 1;
      roundsGeneration += 1;
      // The round a human picked belongs to the old project as well: the
      // id of a round of another project means nothing here.
      selectedRunId = null;
      clear();
      if (next === null) return;
      publish({ ...state, status: "loading" });
      void read(next, generation);
      void listRounds();
    },
    async refresh(options?: ProgressRefreshOptions) {
      if (disposed || sessionID === null) return;
      generation += 1;
      const gen = generation;
      // A quiet refresh keeps the board of the screen while it reads the
      // file again; a refresh that a human asked for says that it loads.
      if (options?.quiet !== true) publish({ ...state, status: "loading", detail: "" });
      await read(sessionID, gen);
      await listRounds();
    },
    async listRounds() {
      await listRounds();
    },
    selectRound(runId: string) {
      if (disposed) return;
      selectedRunId = runId;
      generation += 1;
      const gen = generation;
      publish({
        ...state,
        status: "loading",
        selectedRunId,
        rounds: state.rounds.map((round) => ({ ...round, selected: round.runId === runId })),
      });
      if (sessionID === null) return;
      void read(sessionID, gen);
    },
    dispose() {
      disposed = true;
      generation += 1;
      roundsGeneration += 1;
      listeners.clear();
    },
  };
}
