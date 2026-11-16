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
  /** Fail the native call after the fake session was created (commit path). */
  dataInstanceId?: string;
  /** Simulated directory canonicalization. */
  directoryFor?: (directory: string) => string;
}

/**
 * Deterministic in-memory adapter used to test failure windows.
 *
 * The counter of created sessions is the observable side effect used by the
 * tests: "create succeeded but the response was lost" must leave exactly one
 * extra session behind, proving the Core did not silently create another one.
 */
export class FakeAdapter implements SessionAdapter {
  readonly created: NativeSessionRef[] = [];
  readonly rejected: number[] = [];
  readonly calls: string[] = [];
  private counter = 0;
  private readonly options: FakeAdapterOptions;

  constructor(options: FakeAdapterOptions = {}) {
    this.options = options;
  }

  describe(): AdapterDescription {
    return {
      name: "fake",
      version: "0.0.0",
      dataInstanceId: this.options.dataInstanceId ?? "fake-data-instance",
    };
  }

  async probe(): Promise<AdapterProbe> {
    return { ok: true, nativeVersion: "fake", dataInstanceId: this.options.dataInstanceId ?? "fake-data-instance" };
  }

  async createTopLevelSession(input: {
    directory: string;
    agent: string;
    title: string;
  }): Promise<NativeSessionRef> {
    this.counter += 1;
    const call = this.counter;
    this.calls.push(`create:${call}`);
    const directory = this.options.directoryFor
      ? this.options.directoryFor(input.directory)
      : input.directory;
    const session: NativeSessionRef = {
      sessionId: `fake_ses_${call}`,
      agent: input.agent,
      directory,
      parentId: null,
      dataInstanceId: this.options.dataInstanceId ?? "fake-data-instance",
    };

    if (this.options.failAtCall === call) {
      // The native call definitely did not create anything: the runtime
      // rejected the request before creating a session.
      this.rejected.push(call);
      throw new MaefError("INVALID_INPUT", `fake adapter rejected call ${call}`);
    }

    if (this.options.loseResponseAtCall === call) {
      // The session WAS created in the fake runtime, but the response is lost.
      // The Core cannot know this and must not retry.
      this.created.push(session);
      throw new MaefError(
        "CAPABILITY_UNAVAILABLE",
        `fake adapter lost the response of call ${call}`,
      );
    }

    this.created.push(session);
    return session;
  }

  async getSession(sessionId: string): Promise<NativeSessionRef | null> {
    this.calls.push(`get:${sessionId}`);
    return this.created.find((session) => session.sessionId === sessionId) ?? null;
  }

  /** Number of sessions that exist in the fake runtime. */
  get sideEffectCount(): number {
    return this.created.length;
  }
}
