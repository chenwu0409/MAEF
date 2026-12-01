import { describe, expect, it } from "vitest";
import { WorkLoopService } from "../src/service.js";
import type { RunStatus } from "../src/types.js";

/**
 * The tests of the progress callback of the advance.
 *
 * The advance is driven with a service whose own steps are replaced: the
 * test decides what every step of the run is, so that the rules of the
 * advance — the budget of the steps, the bound of the waits, the return of
 * the run — can be watched without a runtime and without a ledger.
 *
 * The rules that are watched here are the rules that existed before the
 * callback was added: a wait for a role that is at work does not spend the
 * budget of the steps, a host that does not wait returns as soon as a role
 * waits, and the advance returns the state of the run.
 */

type StepOutcome = "progress" | "waiting" | "idle" | "stop";

/** A state of a run that the advance may return. */
function statusOf(state: string): RunStatus {
  return {
    run: { runId: "run_progress", state },
    dispatches: [],
    reports: [],
    pauses: [],
    events: [],
    outstanding: [],
    blockedReason: null,
  } as unknown as RunStatus;
}

/**
 * The parts of the service that the test replaces.
 *
 * The advance of the real service calls them, so the stand-in has the same
 * shape: the run of the test keeps the real advance and only gives it its
 * own steps, its own state and its own pauses.
 */
interface ServiceStub {
  advance: WorkLoopService["advance"];
  withRunLock: (runId: string, work: () => Promise<unknown>) => Promise<unknown>;
  step: () => Promise<StepOutcome>;
  status: () => RunStatus;
  pause: () => undefined;
}

/** A service whose steps are decided by the test. */
function serviceWith(outcomes: StepOutcome[], status: RunStatus) {
  const steps: StepOutcome[] = [...outcomes];
  const service = Object.create(WorkLoopService.prototype) as unknown as ServiceStub;
  service.withRunLock = async (_runId: string, work: () => Promise<unknown>) => work();
  service.step = async () => steps.shift() ?? "stop";
  service.status = () => status;
  service.pause = () => undefined;
  return { service: service as unknown as WorkLoopService, steps };
}

describe("the progress callback of the advance", () => {
  it("hands the state of the run to the observer", async () => {
    const status = statusOf("completed");
    const { service } = serviceWith(["progress"], status);
    const seen: RunStatus[] = [];

    const result = await service.advance("run_progress", {
      maxSteps: 1,
      onProgress: (current) => {
        seen.push(current);
      },
    });

    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]?.run.runId).toBe("run_progress");
    expect(result).toBe(status);
  });

  it("does not change the run when the observer throws", async () => {
    const status = statusOf("completed");
    const { service } = serviceWith(["progress", "progress"], status);

    const result = await service.advance("run_progress", {
      maxSteps: 1,
      onProgress: () => {
        throw new Error("the observer of the host is broken");
      },
    });

    // The advance returns what it returns without an observer.
    expect(result).toBe(status);
    expect(result.run.state).toBe("completed");
  });

  it("does not change the run when the observer throws and the run waits", async () => {
    const status = statusOf("active");
    const { service } = serviceWith(["waiting", "progress"], status);

    const result = await service.advance("run_progress", {
      maxSteps: 1,
      waitForRoles: true,
      pollIntervalMs: 1,
      onProgress: () => {
        throw new Error("the observer of the host is broken");
      },
    });

    expect(result).toBe(status);
    expect(result.run.state).toBe("active");
  });

  it("does not spend the budget of the steps on a wait", async () => {
    const status = statusOf("completed");
    const { service, steps } = serviceWith(["waiting", "progress", "progress"], status);
    const seen: RunStatus[] = [];

    await service.advance("run_progress", {
      maxSteps: 2,
      waitForRoles: true,
      pollIntervalMs: 1,
      onProgress: (current) => {
        seen.push(current);
      },
    });

    // The wait is not a step: the run took the third step before it left.
    // A wait that spent the budget would have left the run after two.
    expect(steps).toHaveLength(0);
    expect(seen.length).toBe(3);
  });

  it("returns as soon as a role waits when the host does not wait", async () => {
    const status = statusOf("active");
    const { service } = serviceWith(["waiting", "progress"], status);

    const result = await service.advance("run_progress", {
      maxSteps: 5,
      waitForRoles: false,
      onProgress: () => undefined,
    });

    expect(result).toBe(status);
    expect(result.run.state).toBe("active");
  });
});
