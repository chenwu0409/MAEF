import { describe, expect, it } from "vitest";
import { buildStatusView, renderStatusView, type StatusPayload } from "../src/index.js";

const core = {
  storeId: "store_gui",
  executionEpoch: "epoch_now",
  adapter: {
    name: "fake",
    version: "0.0.0",
    datastoreIdentity: { status: "unproven" as const, detail: "the fake runtime has no persistent datastore identity" },
  },
};

const project = {
  projectId: "proj_gui",
  root: "F:\\projects\\MAEF",
  name: "MAEF",
  createdAt: "2026-11-16T00:00:00.000Z",
};

function teamPayload(overrides: Partial<StatusPayload> = {}): StatusPayload {
  return {
    project,
    core,
    operation: {
      operationId: "op_team",
      projectId: project.projectId,
      mode: "team",
      status: "succeeded",
      executionEpoch: "epoch_now",
      steps: [
        { role: "orchestrator", status: "completed", nativeSessionId: "ses_o", updatedAt: "2026-11-16T00:00:01.000Z" },
        { role: "builder", status: "completed", nativeSessionId: "ses_b", updatedAt: "2026-11-16T00:00:02.000Z" },
        { role: "guardian", status: "completed", nativeSessionId: "ses_g", updatedAt: "2026-11-16T00:00:03.000Z" },
      ],
    },
    binding: {
      projectId: project.projectId,
      mode: "team",
      operationId: "op_team",
      status: "succeeded",
      bindings: {
        orchestrator: { sessionId: "ses_o", agent: "plan", directory: "F:\\projects\\MAEF", bindingStatus: "verified" },
        builder: { sessionId: "ses_b", agent: "build", directory: "F:\\projects\\MAEF", bindingStatus: "verified" },
        guardian: { sessionId: "ses_g", agent: "test", directory: "F:\\projects\\MAEF", bindingStatus: "verified" },
      },
    },
    ...overrides,
  };
}

describe("the team status view model", () => {
  it("shows the project, the mode and the three bound roles of a team", () => {
    const view = buildStatusView(teamPayload());
    expect(view.mode).toBe("team");
    expect(view.state).toBe("ready");
    expect(view.project).toEqual({ projectId: "proj_gui", name: "MAEF", root: "F:\\projects\\MAEF" });
    expect(view.roles.map((role) => role.role)).toEqual(["orchestrator", "builder", "guardian"]);
    expect(view.roles.every((role) => role.state === "bound")).toBe(true);
    expect(view.roles.map((role) => role.boundSessionId)).toEqual(["ses_o", "ses_b", "ses_g"]);
    expect(view.roles.map((role) => role.agent)).toEqual(["plan", "build", "test"]);
    expect(view.recovered).toBe(false);
  });

  it("shows one ordinary agent in the simple mode", () => {
    const view = buildStatusView({
      project,
      core,
      operation: {
        operationId: "op_simple",
        projectId: project.projectId,
        mode: "simple",
        status: "succeeded",
        steps: [{ role: "ordinary_agent", status: "completed", nativeSessionId: "ses_a" }],
      },
      binding: {
        projectId: project.projectId,
        mode: "simple",
        operationId: "op_simple",
        status: "succeeded",
        bindings: {
          ordinary_agent: { sessionId: "ses_a", agent: "build", directory: "F:\\projects\\MAEF", bindingStatus: "verified" },
        },
      },
    });
    expect(view.mode).toBe("simple");
    expect(view.roles).toHaveLength(1);
    expect(view.roles[0]?.role).toBe("ordinary_agent");
    expect(view.state).toBe("ready");
  });

  it("reports an initialization that is still running as initializing", () => {
    const view = buildStatusView(
      teamPayload({
        operation: {
          operationId: "op_team",
          projectId: project.projectId,
          mode: "team",
          status: "in_progress",
          steps: [
            { role: "orchestrator", status: "completed", nativeSessionId: "ses_o" },
            { role: "builder", status: "in_progress", nativeSessionId: "ses_b" },
            { role: "guardian", status: "not_started" },
          ],
        },
        binding: null,
      }),
    );
    expect(view.state).toBe("initializing");
    expect(view.roles.find((role) => role.role === "builder")?.state).toBe("pending");
    expect(view.roles.find((role) => role.role === "guardian")?.state).toBe("pending");
  });

  it("reports a failed role with the reason the Core recorded", () => {
    const view = buildStatusView(
      teamPayload({
        operation: {
          operationId: "op_team",
          projectId: project.projectId,
          mode: "team",
          status: "failed",
          steps: [
            { role: "orchestrator", status: "completed", nativeSessionId: "ses_o" },
            { role: "builder", status: "explicitly_failed", error: "the native runtime refused the create" },
            { role: "guardian", status: "not_started" },
          ],
        },
        binding: null,
      }),
    );
    expect(view.state).toBe("failed");
    expect(view.errors).toEqual(["builder: the native runtime refused the create"]);
    expect(view.roles.find((role) => role.role === "builder")?.state).toBe("failed");
  });

  it("shows a partial operation with a bound role as partially completed", () => {
    const view = buildStatusView(
      teamPayload({
        operation: {
          operationId: "op_team",
          projectId: project.projectId,
          mode: "team",
          status: "partial",
          steps: [
            { role: "orchestrator", status: "completed", nativeSessionId: "ses_o" },
            { role: "builder", status: "explicitly_failed", error: "the native runtime refused the create" },
            { role: "guardian", status: "not_started" },
          ],
        },
        binding: {
          projectId: project.projectId,
          mode: "team",
          operationId: "op_team",
          status: "partial",
          bindings: {
            orchestrator: { sessionId: "ses_o", agent: "plan", directory: "F:\\projects\\MAEF", bindingStatus: "verified" },
          },
        },
      }),
    );
    expect(view.state).toBe("partial");
    expect(view.operationStatus).toBe("partial");
    expect(view.roles.find((role) => role.role === "orchestrator")?.state).toBe("bound");
    expect(view.roles.find((role) => role.role === "builder")?.state).toBe("failed");
    expect(renderStatusView(view)).toContain("state: partial");
  });

  it("shows a partial operation without any bound role as failed", () => {
    const view = buildStatusView(
      teamPayload({
        operation: {
          operationId: "op_team",
          projectId: project.projectId,
          mode: "team",
          status: "partial",
          steps: [
            { role: "orchestrator", status: "explicitly_failed", error: "the native runtime refused the create" },
            { role: "builder", status: "not_started" },
            { role: "guardian", status: "not_started" },
          ],
        },
        binding: null,
      }),
    );
    expect(view.state).toBe("failed");
    expect(view.operationStatus).toBe("partial");
    expect(view.roles.every((role) => role.state !== "bound")).toBe(true);
    expect(renderStatusView(view)).toContain("state: failed");
  });

  it("reports a pending reconciliation instead of a success", () => {
    const view = buildStatusView(
      teamPayload({
        operation: {
          operationId: "op_team",
          projectId: project.projectId,
          mode: "team",
          status: "reconciliation_required",
          steps: [
            { role: "orchestrator", status: "completed", nativeSessionId: "ses_o" },
            { role: "builder", status: "unknown" },
            { role: "guardian", status: "unknown" },
          ],
        },
        binding: null,
        problems: ["the session ses_b could not be read back"],
      }),
    );
    expect(view.state).toBe("needs_reconciliation");
    expect(view.problems).toContain("the session ses_b could not be read back");
    expect(view.roles.find((role) => role.role === "builder")?.state).toBe("unknown");
    expect(view.unknown.some((entry) => entry.includes("builder"))).toBe(true);
  });

  it("marks a binding that was not read back as unverified", () => {
    const payload = teamPayload();
    const binding = payload.binding!;
    binding.bindings.builder = { ...binding.bindings.builder!, bindingStatus: "unverified" };
    const view = buildStatusView(payload);
    expect(view.roles.find((role) => role.role === "builder")?.state).toBe("unverified");
    expect(view.state).toBe("needs_reconciliation");
  });

  it("prefers the pause of the current binding over a historical success", () => {
    const payload = teamPayload();
    payload.binding!.status = "reconciliation_required";
    const view = buildStatusView(payload);

    expect(view.state).toBe("needs_reconciliation");
    expect(view.bindingStatus).toBe("reconciliation_required");
    expect(view.operationStatus).toBe("succeeded");
    expect(view.problems.some((entry) => entry.includes("waiting for a reconciliation"))).toBe(true);
    expect(renderStatusView(view)).toContain("binding: reconciliation_required");
  });

  it("marks a project without an initialization as not initialized", () => {
    const view = buildStatusView({ project, core, operation: null, binding: null });
    expect(view.state).toBe("not_initialized");
    expect(view.mode).toBe("unknown");
    expect(view.roles).toEqual([]);
    expect(view.unknown.some((entry) => entry.includes("mode is unknown"))).toBe(true);
  });

  it("marks an operation of an earlier Core process as recovered", () => {
    const view = buildStatusView(
      teamPayload({
        operation: {
          operationId: "op_team",
          projectId: project.projectId,
          mode: "team",
          status: "succeeded",
          executionEpoch: "epoch_before_restart",
          steps: [{ role: "orchestrator", status: "completed", nativeSessionId: "ses_o" }],
        },
      }),
    );
    expect(view.recovered).toBe(true);
  });

  it("states that the native datastore identity is unproven", () => {
    const view = buildStatusView(teamPayload());
    expect(view.unknown.some((entry) => entry.includes("unproven"))).toBe(true);
  });
});

describe("the shared renderer", () => {
  it("renders the project, the mode, the roles and the unknown markers", () => {
    const text = renderStatusView(buildStatusView(teamPayload()));
    expect(text).toContain("project: MAEF (proj_gui)");
    expect(text).toContain("mode: team");
    expect(text).toContain("state: ready");
    expect(text).toContain("orchestrator");
    expect(text).toContain("ses_o");
    expect(text).toContain("unknown:");
  });

  it("renders the same text for the same view", () => {
    const view = buildStatusView(teamPayload());
    expect(renderStatusView(view)).toBe(renderStatusView(buildStatusView(teamPayload())));
  });
});
