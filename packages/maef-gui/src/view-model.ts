/**
 * The MAEF team status read model.
 *
 * The model is a pure projection of the payloads the control API returns. The
 * GUI panel and the CLI render the same model, so both show the same facts.
 * Nothing in this file writes, schedules or dispatches anything: it only
 * describes what the Core already persisted.
 *
 * Every value that could not be confirmed is marked as unknown. A missing
 * confirmation is never shown as a success.
 */

/** The two initialization modes of MAEF. */
export type MaefMode = "simple" | "team";

/** The roles of the two modes. */
export const SIMPLE_ROLE = "ordinary_agent";
export const TEAM_ROLES = ["orchestrator", "builder", "guardian"] as const;

/** How sure the Core is about one role binding. */
export type RoleBindingStatus = "verified" | "unverified" | "missing" | "unknown";

/** The state of one role inside the team. */
export type RoleState = "bound" | "unverified" | "pending" | "failed" | "unknown";

/** The state of the whole project. */
export type TeamState =
  | "not_initialized"
  | "initializing"
  | "ready"
  | "needs_reconciliation"
  /** The operation completed part of the team and at least one role is bound. */
  | "partial"
  | "failed"
  | "unknown";

export interface StatusProject {
  projectId: string;
  root: string;
  name: string;
  createdAt?: string;
}

export interface StatusStep {
  role: string;
  status: string;
  nativeSessionId?: string | null;
  sessionId?: string | null;
  error?: string | null;
  updatedAt?: string;
}

export interface StatusOperation {
  operationId: string;
  projectId: string;
  mode: MaefMode;
  status: string;
  steps: StatusStep[];
  executionEpoch?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface StatusSessionRef {
  sessionId: string;
  agent: string;
  directory: string;
  bindingStatus: "verified" | "unverified";
  parentId?: string | null;
}

export interface StatusBinding {
  projectId: string;
  mode: MaefMode;
  operationId: string;
  status: string;
  bindings: Record<string, StatusSessionRef>;
  bindingDigest?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface StatusAdapter {
  name: string;
  version: string;
  datastoreIdentity: { status: string; detail?: string };
}

export interface StatusCore {
  storeId: string;
  executionEpoch: string;
  adapter?: StatusAdapter;
}

/** Everything the read model is built from. */
export interface StatusPayload {
  project?: StatusProject | null;
  operation?: StatusOperation | null;
  binding?: StatusBinding | null;
  core?: StatusCore | null;
  /** Reconciliation problems, when the payload carries them. */
  problems?: string[];
}

/** One role of the team as the GUI shows it. */
export interface RoleView {
  role: string;
  /** Native agent name of the bound session, when it is known. */
  agent: string | null;
  /** The session id the Core actually bound. */
  boundSessionId: string | null;
  /** The session id the Core generated with the intent, even if unconfirmed. */
  intentSessionId: string | null;
  bindingStatus: RoleBindingStatus;
  stepStatus: string;
  state: RoleState;
  /** Why the role is not bound, when the Core said so. */
  note: string | null;
}

/** The team status as the GUI shows it. */
export interface TeamStatusView {
  project: { projectId: string; name: string; root: string } | null;
  mode: MaefMode | "unknown";
  state: TeamState;
  operationId: string | null;
  operationStatus: string | null;
  /**
   * The status of the current binding. It is the authority on a pause: a
   * historical operation may still say `succeeded` while the binding waits
   * for a reconciliation.
   */
  bindingStatus: string | null;
  executionEpoch: string | null;
  /**
   * True when the operation was persisted by an earlier Core process and the
   * running Core reconnected to it. The sessions were not created again.
   */
  recovered: boolean;
  roles: RoleView[];
  /** Reconciliation problems: the binding must be checked. */
  problems: string[];
  /** Errors the Core recorded for a step. */
  errors: string[];
  /** Everything that could not be confirmed. */
  unknown: string[];
  core: StatusCore | null;
}

function expectedRoles(mode: MaefMode | "unknown"): string[] {
  if (mode === "simple") return [SIMPLE_ROLE];
  if (mode === "team") return [...TEAM_ROLES];
  return [];
}

function roleStateFor(
  step: StatusStep | undefined,
  bindingStatus: RoleBindingStatus,
): { state: RoleState; note: string | null } {
  if (!step) {
    return { state: "unknown", note: "no step was recorded for this role" };
  }
  if (step.status === "explicitly_failed") {
    return { state: "failed", note: step.error ?? null };
  }
  if (step.status === "unknown") {
    return { state: "unknown", note: step.error ?? "the outcome was not confirmed" };
  }
  if (step.status === "not_started" || step.status === "in_progress") {
    return { state: "pending", note: step.error ?? null };
  }
  if (step.status === "completed") {
    if (bindingStatus === "verified") return { state: "bound", note: null };
    if (bindingStatus === "unverified") {
      return { state: "unverified", note: "the session exists but was not read back" };
    }
    return { state: "unknown", note: "the step completed but no binding was persisted" };
  }
  return { state: "unknown", note: `the step status ${step.status} is not understood` };
}

/**
 * Build the team status view from the payloads of the control API.
 *
 * The function is pure: the same payload always produces the same view, and
 * the view never contains a claim the Core did not make.
 */
export function buildStatusView(payload: StatusPayload): TeamStatusView {
  const operation = payload.operation ?? null;
  const binding = payload.binding ?? null;
  const project = payload.project ?? null;
  const core = payload.core ?? null;
  const problems = [...(payload.problems ?? [])];

  const mode: MaefMode | "unknown" = operation?.mode ?? binding?.mode ?? "unknown";
  const steps = operation?.steps ?? [];
  const boundRoles = Object.keys(binding?.bindings ?? {});
  const roles = expectedRoles(mode);
  const roleNames = roles.length > 0 ? roles : [...new Set([...steps.map((step) => step.role), ...boundRoles])];

  const roleViews: RoleView[] = roleNames.map((role) => {
    const step = steps.find((entry) => entry.role === role);
    const ref = binding?.bindings?.[role];
    const bindingStatus: RoleBindingStatus = ref
      ? ref.bindingStatus
      : step?.status === "completed"
        ? "missing"
        : "unknown";
    const { state, note } = roleStateFor(step, bindingStatus);
    return {
      role,
      agent: ref?.agent ?? null,
      boundSessionId: ref?.sessionId ?? null,
      intentSessionId: step?.nativeSessionId ?? null,
      bindingStatus,
      stepStatus: step?.status ?? "unknown",
      state,
      note,
    };
  });

  const errors = roleViews
    .map((role) => (role.state === "failed" && role.note ? `${role.role}: ${role.note}` : null))
    .filter((entry): entry is string => entry !== null);

  const unbound = roleViews.filter((role) => role.state !== "bound");
  const operationStatus = operation?.status ?? binding?.status ?? null;
  const bindingStatus = binding?.status ?? null;
  // The current binding owns the pause state: a historical operation that
  // succeeded must not hide a binding that is waiting for a reconciliation.
  const needsReconciliation =
    operationStatus === "reconciliation_required" ||
    bindingStatus === "reconciliation_required" ||
    problems.length > 0;

  let state: TeamState;
  if (!operation && !binding) {
    state = "not_initialized";
  } else if (needsReconciliation) {
    state = "needs_reconciliation";
    if (bindingStatus === "reconciliation_required") {
      problems.push("the current binding is waiting for a reconciliation");
    }
  } else if (operationStatus === "partial") {
    // A partial operation is a partial success only when at least one role is
    // really bound. Without a single bound role nothing of the operation
    // survived, so it stays a failure.
    state = roleViews.some((role) => role.state === "bound") ? "partial" : "failed";
  } else if (operationStatus === "failed" || roleViews.some((role) => role.state === "failed")) {
    state = "failed";
  } else if (operationStatus === "pending" || operationStatus === "in_progress") {
    state = "initializing";
  } else if (operationStatus === "succeeded" && unbound.length === 0) {
    state = "ready";
  } else if (operationStatus === "succeeded") {
    state = "needs_reconciliation";
    for (const role of unbound) {
      problems.push(`the binding of ${role.role} is ${role.bindingStatus} and needs a reconciliation`);
    }
  } else {
    state = "unknown";
  }

  const unknown: string[] = [];
  if (mode === "unknown") {
    unknown.push("the mode is unknown: no initialization was recorded");
  }
  if (core?.adapter?.datastoreIdentity?.status === "unproven") {
    const detail = core.adapter.datastoreIdentity.detail;
    unknown.push(
      `the native datastore identity is unproven${detail ? `: ${detail}` : "; the Core cannot attest it"}`,
    );
  }
  for (const role of roleViews) {
    if (role.state === "unknown") {
      unknown.push(`${role.role}: ${role.note ?? "the outcome was not confirmed"}`);
    }
  }
  if (state === "unknown") {
    unknown.push(`the operation status ${String(operationStatus)} is not understood`);
  }

  const executionEpoch = operation?.executionEpoch ?? null;
  const recovered =
    executionEpoch !== null && core !== null && executionEpoch !== core.executionEpoch;

  return {
    project: project ? { projectId: project.projectId, name: project.name, root: project.root } : null,
    mode,
    state,
    operationId: operation?.operationId ?? binding?.operationId ?? null,
    operationStatus,
    bindingStatus,
    executionEpoch,
    recovered,
    roles: roleViews,
    problems,
    errors,
    unknown,
    core,
  };
}
