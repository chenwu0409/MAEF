import {
  MaefError,
  type AdapterDescription,
  type AdapterProbe,
  type NativeSessionRef,
  type SessionAdapter,
} from "../src/index.js";

export interface FakeAdapterOptions {
  /** Fail the Nth create call (1-based). */
  failAtCall?: number;
  /** Create the session in the fake runtime but throw afterwards (response lost). */
  loseResponseAtCall?: number;
  /** Simulated directory canonicalization. */
  directoryFor?: (directory: string) => string;
  /** Pre-existing session records, keyed by their native session id. */
  preexisting?: NativeSessionRef[];
}

/**
 * Deterministic in-memory adapter used to test failure windows.
 *
 * The fake runtime mirrors the pinned native semantics that matter here: a
 * create with an id that already exists answers with the pre-existing record
 * and does not apply the new request. The number of distinct session records
 * is the observable side effect used by the tests: "create succeeded but the
 * response was lost" must leave exactly one extra record behind, proving the
 * Core did not silently create another one.
 */
export class FakeAdapter implements SessionAdapter {
  readonly created: NativeSessionRef[] = [];
  readonly rejected: number[] = [];
  readonly calls: string[] = [];
  /** Ids whose create request was answered with a pre-existing record. */
  readonly reusedIds: string[] = [];
  private readonly records = new Map<string, NativeSessionRef>();
  private counter = 0;
  private readonly options: FakeAdapterOptions;

  constructor(options: FakeAdapterOptions = {}) {
    this.options = options;
    for (const record of options.preexisting ?? []) {
      this.records.set(record.sessionId, { ...record });
    }
  }

  describe(): AdapterDescription {
    return {
      name: "fake",
      version: "0.0.0",
      datastoreIdentity: {
        status: "unproven",
        detail: "the fake runtime has no persistent datastore identity either",
      },
    };
  }

  async probe(): Promise<AdapterProbe> {
    return {
      ok: true,
      nativeVersion: "fake",
      datastoreIdentity: {
        status: "unproven",
        detail: "the fake runtime has no persistent datastore identity either",
      },
    };
  }

  async createTopLevelSession(input: {
    sessionId: string;
    directory: string;
    agent: string;
    title: string;
  }): Promise<NativeSessionRef> {
    this.counter += 1;
    const call = this.counter;
    this.calls.push(`create:${call}:${input.sessionId}`);

    if (this.options.failAtCall === call) {
      // The native call definitely did not create anything: the runtime
      // rejected the request before creating a session.
      this.rejected.push(call);
      throw new MaefError("INVALID_INPUT", `fake adapter rejected call ${call}`);
    }

    const existing = this.records.get(input.sessionId);
    if (existing) {
      // A duplicate id answers with the pre-existing record; the new request
      // is not applied.
      this.reusedIds.push(input.sessionId);
      return { ...existing };
    }

    const directory = this.options.directoryFor
      ? this.options.directoryFor(input.directory)
      : input.directory;
    const session: NativeSessionRef = {
      sessionId: input.sessionId,
      agent: input.agent,
      directory,
      parentId: null,
      nativeProjectId: `fake-project-${input.sessionId}`,
      nativeCreatedAt: `2026-11-16T00:00:0${call}.000Z`,
      bindingStatus: "unverified",
    };

    if (this.options.loseResponseAtCall === call) {
      // The session WAS created in the fake runtime, but the response is lost.
      // The Core cannot know this and must not retry.
      this.records.set(session.sessionId, session);
      this.created.push(session);
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        `fake adapter lost the response of call ${call}`,
      );
    }

    this.records.set(session.sessionId, session);
    this.created.push(session);
    return { ...session };
  }

  async getSession(sessionId: string): Promise<NativeSessionRef | null> {
    this.calls.push(`get:${sessionId}`);
    const record = this.records.get(sessionId);
    return record ? { ...record } : null;
  }

  /** Number of sessions that exist in the fake runtime. */
  get sideEffectCount(): number {
    return this.records.size;
  }

  /**
   * Remove a record from the fake runtime.
   *
   * Simulates a record that disappeared from the data domain the Core reads.
   */
  remove(sessionId: string): void {
    this.records.delete(sessionId);
  }

  /** Put a record back into the fake runtime. */
  add(record: NativeSessionRef): void {
    this.records.set(record.sessionId, record);
    if (!this.created.includes(record)) this.created.push(record);
  }
}
