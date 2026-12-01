import { describe, expect, it } from "vitest";
import type {
  ProgressReplyValue,
  ProgressRoundsReplyValue,
  TeamStatusReplyValue,
} from "../src/contract";
import { createPanelController, createProgressPanelController } from "../src/panel-controller";

/**
 * The window side of the panel: the control of the current session.
 *
 * The test drives the real controller with a stand-in for the main process,
 * so the rules that keep a reply bound to the project it was asked for are
 * the real ones.
 */

interface Pending {
  sessionID: string;
  resolve: (reply: TeamStatusReplyValue) => void;
  reject: (error: Error) => void;
}

class FakeClient {
  readonly pending: Pending[] = [];
  readonly asked: string[] = [];

  status(input: { sessionID: string }): Promise<TeamStatusReplyValue> {
    this.asked.push(input.sessionID);
    return new Promise<TeamStatusReplyValue>((resolve, reject) => {
      this.pending.push({ sessionID: input.sessionID, resolve, reject });
    });
  }
}

function ready(sessionID: string, text = `status of ${sessionID}`): TeamStatusReplyValue {
  return {
    kind: "ready",
    text,
    project: { projectId: "proj_a", name: "project-a", root: `F:\\projects\\${sessionID}` },
    refreshedAt: 1000,
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("the panel controller", () => {
  it("shows the status of the session it was given", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_a");
    expect(controller.state().status).toBe("loading");
    expect(client.asked).toEqual(["ses_a"]);

    client.pending[0]?.resolve(ready("ses_a"));
    await flush();

    expect(controller.state().status).toBe("ready");
    expect(controller.state().text).toContain("status of ses_a");
    expect(controller.state().refreshedAt).toBe(1000);
  });

  it("clears the old data as soon as the session changes to another project", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_a");
    client.pending[0]?.resolve(ready("ses_a"));
    await flush();
    expect(controller.state().status).toBe("ready");

    controller.sync("ses_b");

    // The data of A is gone before B answers.
    expect(controller.state().status).toBe("loading");
    expect(controller.state().text).toBe("");
    expect(controller.state().refreshedAt).toBeNull();
  });

  it("drops the reply of the previous project when the session changes", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_a");
    controller.sync("ses_b");

    client.pending[0]?.resolve(ready("ses_a"));
    await flush();

    expect(controller.state().text).toBe("");
    expect(controller.state().status).toBe("loading");
  });

  it("keeps the newest reply when the answers arrive out of order", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_a");
    controller.sync("ses_b");

    // B answers first, A answers later.
    client.pending[1]?.resolve(ready("ses_b", "status of B"));
    await flush();
    client.pending[0]?.resolve(ready("ses_a", "status of A"));
    await flush();

    expect(controller.state().text).toContain("status of B");
    expect(controller.state().text).not.toContain("status of A");
  });

  it("shows the newest answer of two consecutive refreshes", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_a");
    const first = client.pending[0];
    const second = controller.refresh();
    const latest = client.pending[1];

    latest?.resolve(ready("ses_a", "newest"));
    await second;
    first?.resolve(ready("ses_a", "oldest"));
    await flush();

    expect(controller.state().text).toContain("newest");
    expect(controller.state().text).not.toContain("oldest");
  });

  it("drops a reply that arrives after the panel went away", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_a");
    controller.dispose();
    const before = controller.state();

    client.pending[0]?.resolve(ready("ses_a"));
    await flush();

    expect(controller.state()).toEqual(before);
    expect(controller.state().text).toBe("");
  });

  it("drops a reply that arrives after the plugin was disabled", async () => {
    const client = new FakeClient();
    const abort = new AbortController();
    const controller = createPanelController({ client, signal: abort.signal });

    controller.sync("ses_a");
    abort.abort();

    client.pending[0]?.resolve(ready("ses_a"));
    await flush();

    expect(controller.state().status).toBe("loading");
    expect(controller.state().text).toBe("");
  });

  it("shows that the session is not a registered project and no team status", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_unknown");
    client.pending[0]?.resolve({
      kind: "unregistered",
      text: "",
      detail: "the directory of this session is not a registered MAEF project",
    });
    await flush();

    expect(controller.state().status).toBe("unregistered");
    expect(controller.state().text).toBe("");
    expect(controller.state().detail).toContain("not a registered MAEF project");
    expect(controller.state().projectName).toBeNull();
  });

  it("shows that the project is not authorized and no team status", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_a");
    client.pending[0]?.resolve({
      kind: "unauthorized",
      text: "",
      detail: "this project is not authorized for the desktop panel",
    });
    await flush();

    expect(controller.state().status).toBe("unauthorized");
    expect(controller.state().text).toBe("");
    expect(controller.state().detail).toContain("not authorized");
    expect(controller.state().projectName).toBeNull();
  });

  it("asks nothing when there is no session", () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync(null);

    expect(client.asked).toEqual([]);
    expect(controller.state().status).toBe("idle");
  });

  it("holds nothing but the status of the current project", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });

    controller.sync("ses_a");
    client.pending[0]?.resolve(ready("ses_a"));
    await flush();

    expect(Object.keys(controller.state()).sort()).toEqual([
      "detail",
      "projectName",
      "refreshedAt",
      "status",
      "text",
    ]);
  });

  it("tells the followers about every change of the state", async () => {
    const client = new FakeClient();
    const controller = createPanelController({ client });
    const seen: string[] = [];
    controller.subscribe((state) => seen.push(state.status));

    controller.sync("ses_a");
    client.pending[0]?.resolve(ready("ses_a"));
    await flush();

    expect(seen).toContain("loading");
    expect(seen).toContain("ready");
  });
});

/**
 * The controller of the board of the work loop (D-01).
 *
 * The board of the panel is asked for by the session of the current route,
 * and the round a human picked is a **name** that travels with the
 * request. The rules of the generation are the rules of the team status:
 * a late reply of an older generation is dropped, and a change of the
 * session clears the round that was picked.
 */
describe("the controller of the board of the work loop", () => {
  /** A client of the board that answers right away. */
  function clientOf(answers: string[] = []) {
    const asked: { sessionID: string; roundId?: string }[] = [];
    const client = {
      progress(input: { sessionID: string; roundId?: string }): Promise<ProgressReplyValue> {
        asked.push(input);
        const text = answers.length > 0 ? (answers.shift() ?? "") : "board";
        return Promise.resolve({ kind: "ready", text });
      },
    };
    return { asked, client };
  }

  it("asks for the board of the current round when nobody picked one", async () => {
    const { asked, client } = clientOf();
    const controller = createProgressPanelController({ client });

    controller.sync("ses_a");
    await flush();

    expect(asked).toHaveLength(1);
    expect(asked[0]?.sessionID).toBe("ses_a");
    expect(asked[0]?.roundId).toBeUndefined();
    expect(controller.state().selectedRunId).toBeNull();
  });

  it("asks for the round a human picked", async () => {
    const { asked, client } = clientOf();
    const controller = createProgressPanelController({ client });

    controller.sync("ses_a");
    await flush();
    controller.selectRound("run_x");
    await flush();

    expect(asked[asked.length - 1]?.roundId).toBe("run_x");
    expect(controller.state().selectedRunId).toBe("run_x");
  });

  it("drops the reply of the round that was left", async () => {
    const pending: { resolve: (reply: ProgressReplyValue) => void }[] = [];
    const client = {
      progress(input: { sessionID: string; roundId?: string }): Promise<ProgressReplyValue> {
        return new Promise<ProgressReplyValue>((resolve) => {
          pending.push({ resolve });
        });
      },
    };
    const controller = createProgressPanelController({ client });

    controller.sync("ses_a");
    controller.selectRound("run_x");

    // The reply of the board of the current round arrives after the human
    // picked another one: it belongs to a round that is not on the screen.
    pending[0]?.resolve({ kind: "ready", text: "the old board" });
    await flush();

    expect(controller.state().text).not.toContain("the old board");

    // The reply of the round that was picked does land: the drop is of the
    // late answer alone and not of the board of the round on the screen.
    pending[1]?.resolve({ kind: "ready", text: "the new board" });
    await flush();

    expect(controller.state().text).toContain("the new board");
    expect(controller.state().text).not.toContain("the old board");
    expect(controller.state().selectedRunId).toBe("run_x");
  });

  it("shows the round that runs now as the round on the screen when nobody picked one", async () => {
    const rounds: ProgressRoundsReplyValue = {
      kind: "ready",
      currentRunId: "run_b",
      rounds: [
        {
          runId: "run_b",
          label: "run_b",
          state: "active",
          writtenAt: "2026-11-19T11:00:00.000Z",
          updatedAt: "2026-11-19T11:00:00.000Z",
        },
        {
          runId: "run_a",
          label: "run_a",
          state: "completed",
          writtenAt: "2026-11-19T09:00:00.000Z",
          updatedAt: "2026-11-19T09:00:00.000Z",
        },
      ],
    };
    const client = {
      progress(): Promise<ProgressReplyValue> {
        return Promise.resolve({ kind: "ready", text: "the board of the current round" });
      },
      rounds(): Promise<ProgressRoundsReplyValue> {
        return Promise.resolve(rounds);
      },
    };
    const controller = createProgressPanelController({ client });

    controller.sync("ses_a");
    await flush();

    const state = controller.state();
    // Nobody picked a round: the round that runs now is the one on the
    // screen, and the picker of the panel shows it as the chosen one.
    expect(state.selectedRunId).toBeNull();
    expect(state.currentRunId).toBe("run_b");
    expect(state.rounds.find((round) => round.runId === "run_b")?.selected).toBe(true);
    expect(state.rounds.find((round) => round.runId === "run_a")?.selected).toBe(false);
  });

  it("keeps the round a human picked as the round on the screen", async () => {
    const rounds: ProgressRoundsReplyValue = {
      kind: "ready",
      currentRunId: "run_b",
      rounds: [
        {
          runId: "run_b",
          label: "run_b",
          state: "active",
          writtenAt: "2026-11-19T11:00:00.000Z",
          updatedAt: "2026-11-19T11:00:00.000Z",
        },
        {
          runId: "run_a",
          label: "run_a",
          state: "completed",
          writtenAt: "2026-11-19T09:00:00.000Z",
          updatedAt: "2026-11-19T09:00:00.000Z",
        },
      ],
    };
    const client = {
      progress(): Promise<ProgressReplyValue> {
        return Promise.resolve({ kind: "ready", text: "a board" });
      },
      rounds(): Promise<ProgressRoundsReplyValue> {
        return Promise.resolve(rounds);
      },
    };
    const controller = createProgressPanelController({ client });

    controller.sync("ses_a");
    await flush();
    controller.selectRound("run_a");
    await flush();

    const state = controller.state();
    expect(state.selectedRunId).toBe("run_a");
    // The round a human picked wins over the round that runs now.
    expect(state.rounds.find((round) => round.runId === "run_a")?.selected).toBe(true);
    expect(state.rounds.find((round) => round.runId === "run_b")?.selected).toBe(false);
  });

  it("keeps the round a human picked when the list of the rounds comes again", async () => {
    // The poll of every two seconds asks for the list of the rounds again.
    // That reply names the round that runs now, and it must not take the
    // round a human picked away from the screen: the two are the same
    // thing for the picker of the panel only when nobody picked one.
    const rounds: ProgressRoundsReplyValue = {
      kind: "ready",
      currentRunId: "run_b",
      rounds: [
        {
          runId: "run_b",
          label: "run_b",
          state: "active",
          writtenAt: "2026-11-19T11:00:00.000Z",
          updatedAt: "2026-11-19T11:00:00.000Z",
        },
        {
          runId: "run_a",
          label: "run_a",
          state: "completed",
          writtenAt: "2026-11-19T09:00:00.000Z",
          updatedAt: "2026-11-19T09:00:00.000Z",
        },
      ],
    };
    const client = {
      progress(): Promise<ProgressReplyValue> {
        return Promise.resolve({ kind: "ready", text: "a board" });
      },
      rounds(): Promise<ProgressRoundsReplyValue> {
        return Promise.resolve(rounds);
      },
    };
    const controller = createProgressPanelController({ client });

    controller.sync("ses_a");
    await flush();
    controller.selectRound("run_a");
    await flush();

    // The list of the rounds comes again, with the round that runs now in
    // it.
    await controller.listRounds();
    await flush();

    const state = controller.state();
    expect(state.selectedRunId).toBe("run_a");
    expect(state.currentRunId).toBe("run_b");
    expect(state.rounds.find((round) => round.runId === "run_a")?.selected).toBe(true);
    expect(state.rounds.find((round) => round.runId === "run_b")?.selected).toBe(false);
  });

  it("clears the round that was picked when the session changes", async () => {
    const { client } = clientOf();
    const controller = createProgressPanelController({ client });

    controller.sync("ses_a");
    await flush();
    controller.selectRound("run_x");
    await flush();
    expect(controller.state().selectedRunId).toBe("run_x");

    // The round of one project means nothing in another project.
    controller.sync("ses_b");
    expect(controller.state().selectedRunId).toBeNull();
    await flush();
  });
});
