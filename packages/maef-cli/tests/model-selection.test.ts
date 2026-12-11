/**
 * The model of the three roles, as the host checks it.
 *
 * The owner names the provider and the model once, and the host writes
 * that selection into the create of every session of the three roles.
 * The write is not the proof: the proof is what the runtime answers when
 * the host reads the session back. The tests below are pure: they say
 * what the instance answers and they read the verdict of the check. No
 * instance of the runtime is needed and none is started.
 */

import { describe, expect, it } from "vitest";
import type { NativeTeamGateway } from "@maef/adapter-opencode";
import { verifyTeamModels } from "@maef/cli";
import type { RoleBinding } from "@maef/orchestrator";

/** The provider and the model that the run selected. */
const SELECTION = {
  providerId: "minimax-cn-coding-plan-go",
  modelId: "MiniMax-M2.7-highspeed",
};

/** The three bindings of a team. */
const BINDINGS: readonly RoleBinding[] = [
  { role: "orchestrator", sessionId: "ses_orchestrator", synthetic: false },
  { role: "builder", sessionId: "ses_builder", synthetic: false },
  { role: "guardian", sessionId: "ses_guardian", synthetic: false },
];

/**
 * The instance that answers with the models that a test writes down.
 *
 * A model that is `null` is a session whose model the runtime does not
 * name, and a session that is missing is a session that could not be
 * read at all.
 */
function gatewayOf(
  answers: Readonly<Record<string, { providerId: string; modelId: string } | null>>,
  unreadable: readonly string[] = [],
): NativeTeamGateway {
  return {
    read: async (sessionId: string) => {
      if (unreadable.includes(sessionId)) throw new Error("the instance did not answer");
      const answer = answers[sessionId];
      if (answer === undefined) return null;
      return {
        sessionId,
        parentId: null,
        directory: "F:/projects/MAEF",
        agent: "",
        ...(answer === null ? {} : { model: answer }),
        createdAt: new Date().toISOString(),
      };
    },
  } as unknown as NativeTeamGateway;
}

describe("the model of the three roles", () => {
  it("accepts three sessions that run the model of the run", async () => {
    const problems = await verifyTeamModels(
      gatewayOf({
        ses_orchestrator: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
        ses_builder: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
        ses_guardian: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
      }),
      BINDINGS,
      SELECTION,
    );
    expect(problems).toEqual([]);
  });

  it("refuses a session that runs another model", async () => {
    const problems = await verifyTeamModels(
      gatewayOf({
        ses_orchestrator: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
        ses_builder: { providerId: SELECTION.providerId, modelId: "another-model" },
        ses_guardian: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
      }),
      BINDINGS,
      SELECTION,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("builder");
    expect(problems[0]).toContain("another-model");
  });

  it("refuses a session whose model the runtime does not name", async () => {
    const problems = await verifyTeamModels(
      gatewayOf({
        ses_orchestrator: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
        ses_builder: null,
        ses_guardian: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
      }),
      BINDINGS,
      SELECTION,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("does not say which model");
  });

  it("refuses a session that could not be read at all", async () => {
    const problems = await verifyTeamModels(
      gatewayOf(
        {
          ses_orchestrator: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
          ses_builder: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
          ses_guardian: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
        },
        ["ses_guardian"],
      ),
      BINDINGS,
      SELECTION,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("could not be read");
  });

  it("reads every session of the team and not only the first one", async () => {
    const problems = await verifyTeamModels(
      gatewayOf({
        ses_orchestrator: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
        ses_builder: { providerId: SELECTION.providerId, modelId: SELECTION.modelId },
        ses_guardian: { providerId: "another-provider", modelId: SELECTION.modelId },
      }),
      BINDINGS,
      SELECTION,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("guardian");
  });
});
