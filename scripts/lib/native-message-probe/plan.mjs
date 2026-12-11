/**
 * The plan of a probe run.
 *
 * The plan is what a dry run prints: the steps a real run would take,
 * the files it would write, the requests it would send, the budget it
 * would reserve and the values that a human still has to decide.
 *
 * The plan is built from the manifest alone. Building it starts no
 * process, opens no socket and reads no credential.
 *
 * The plan says what the tool really does. The tool does not start an
 * instance and it does not stop one: the caller owns that lifecycle,
 * because the caller knows which process is its own. The plan names
 * that duty instead of pretending that the tool carries it out.
 */

import { PROBE_BUDGET_CEILING, approvalComplete, unresolvedSlots } from "./manifest.mjs";
import { PERMISSION_POLICY_SOURCE } from "./protocol.mjs";
import { PROBE_AREA } from "./paths.mjs";

/** The steps of a real run, in the order they would happen. */
export function buildSteps(manifest) {
  const steps = [];
  steps.push({
    id: "external-lifecycle",
    title: "the caller starts the isolated instance and stops it again",
    command: null,
    writes: [],
    reads: [],
    network: null,
    note:
      "this tool does not start, stop or supervise a process. The caller starts the isolated instance with its own data directory, its own configuration directory and its own loopback port, and stops it after the run. The tool only talks to the address of the approval.",
    owner: "the caller of the tool",
  });
  steps.push({
    id: "preflight",
    title: "check the version of the isolated instance",
    command: [manifest.instance.executable, "--version"],
    writes: [],
    reads: [],
    network: null,
    note: `the version of the manifest is ${manifest.instance.version}; the caller confirms that the instance it started carries that version`,
    owner: "the caller of the tool",
  });
  steps.push({
    id: "reserve",
    title: "reserve the session and the prompts in the ledger of the probe",
    command: null,
    writes: [`<project root>/${PROBE_AREA}/budget.json`],
    reads: [`<project root>/${PROBE_AREA}/budget.json`],
    network: null,
    note:
      "the ledger has one path and is not movable. The reservation happens under an exclusive lock and before the first request; a run that never reached the runtime still spent it",
  });
  steps.push({
    id: "create-session",
    title: "create the one synthetic session with the complete default deny policy",
    command: null,
    writes: ["<run root>/journal/session.json"],
    reads: [],
    network: "POST /api/session",
    note: "the session is created with the id of the manifest, the canonical absolute directory of the run and the model as {providerID, id}",
  });
  steps.push({
    id: "verify-session",
    title: "read the session back and check the id, the top level, the directory, the model and the policy",
    command: null,
    writes: [],
    reads: [],
    network: "GET /api/session/{sessionID}",
    note:
      "the stored ruleset is a direct field; the way the runtime matches a rule is a separate question that this tool does not answer with a store",
  });
  for (const prompt of manifest.prompts) {
    steps.push({
      id: `journal-${prompt.messageKey}`,
      title: `write the message key ${prompt.messageKey} and its body into the journal`,
      command: null,
      writes: [`<run root>/journal/${prompt.messageKey}.json`],
      reads: [],
      network: null,
      note: "the key and the body are on disk before the message is sent, and a later status never overwrites them",
    });
    steps.push({
      id: `send-${prompt.messageKey}`,
      title: `send the message ${prompt.messageKey}`,
      command: null,
      writes: [],
      reads: [],
      network: "POST /api/session/{sessionID}/prompt",
      note: "a timeout of this call leaves the outcome unknown: the run stops and does not use another key",
    });
    steps.push({
      id: `wait-${prompt.messageKey}`,
      title: `wait, with a bound, until the session is not busy any more`,
      command: null,
      writes: [],
      reads: [],
      network: "GET /api/session/{sessionID}",
      note: "the wait shares the absolute deadline of the run; it never adds a new deadline per call",
    });
    steps.push({
      id: `read-${prompt.messageKey}`,
      title: `observe the session, read the outputs page by page, observe the session again`,
      command: null,
      writes: [],
      reads: [],
      network:
        "GET /api/session/{sessionID} then GET /api/session/{sessionID}/message then GET /api/session/{sessionID}",
      note:
        "the pages are read with a small limit, so that more than one page really happens. The tail of the messages lies between the two observations, and two missing versions are not a proof that nothing changed",
    });
  }
  steps.push({
    id: "evidence",
    title: "write the redacted evidence",
    command: null,
    writes: ["<run root>/evidence.json"],
    reads: [],
    network: null,
    note:
      "no credential, no token and no path of the home directory of the user is written. The identifiers and the numbers of the usage stay, so that the run can be checked",
  });
  steps.push({
    id: "external-stop",
    title: "the caller stops the instance and keeps the run root",
    command: null,
    writes: [],
    reads: [],
    network: null,
    note:
      "the run root is kept by default. This tool does not remove a directory; a removal needs its own action, its own path and its own confirmation",
    owner: "the caller of the tool",
  });
  return steps;
}

/** The candidate of a run: the values a human has to confirm. */
export function buildCandidate(manifest) {
  return {
    resources: {
      sessions: manifest.budget.sessions,
      prompts: manifest.budget.prompts,
      wallClockMs: manifest.budget.wallClockMs,
      ceiling: { ...PROBE_BUDGET_CEILING },
      note: "the ceiling is the candidate of this round; a real usage limit is set by a human, not by this tool",
    },
    instance: {
      executable: manifest.instance.executable,
      version: manifest.instance.version,
      runRoot: manifest.instance.runRoot,
      dataHome: manifest.instance.dataHome,
      configDir: manifest.instance.configDir,
      port: manifest.instance.port,
      note:
        "the caller starts the instance with its own data and configuration directory and hands the loopback address to the tool. The address of the run is the address of the approval and may not be changed on the command line",
      owner: "the caller of the tool",
    },
    session: {
      directory: manifest.session.directory,
      title: manifest.session.title,
      sessionId: manifest.session.sessionId,
      note:
        "the session is dedicated to this probe; no other input may reach it during the run. The directory is resolved against the project root into the canonical absolute directory of the protocol",
    },
    provider: {
      providerId: manifest.provider.providerId,
      modelId: manifest.provider.modelId,
      note: "a slot that was not filled in refuses the run; the tool never chooses a provider or a model",
    },
    permissions: {
      ruleset: manifest.permissions.ruleset,
      note: `the probe only installs the complete default deny policy. Its source is ${PERMISSION_POLICY_SOURCE.repository} at ${PERMISSION_POLICY_SOURCE.commit}, ${PERMISSION_POLICY_SOURCE.files.join(" and ")}`,
    },
    network: {
      baseUrl: manifest.network.baseUrl,
      note:
        "the loopback interface only; the tool refuses any other address, any redirect, any user information in the address and any part of the address that the approval does not carry",
    },
    budgetLedger: {
      path: `<project root>/${PROBE_AREA}/budget.json`,
      note:
        "the ledger has one path per project and counts per approval stage. A new run id does not reset the budget of a stage, and a lost or corrupt ledger fails closed",
    },
    projectRoot: {
      path: manifest.approval.target.projectRoot,
      note:
        "the approval binds one absolute project root. The --project-root of a real run has to be that root; another root is refused before any request and before any write, because it would carry another ledger",
    },
    stopAndCleanup: [
      "the caller stops the instance that it started itself and waits for its exit",
      "the run root is kept by default; this tool does not remove a directory",
      "the evidence and the journal stay in the run root so that a human can check them",
    ],
    approval: {
      status: manifest.approval.status,
      approvedBy: manifest.approval.approvedBy,
      scope: manifest.approval.scope,
      approvedAt: manifest.approval.approvedAt,
      expiresAt: manifest.approval.expiresAt,
      stageId: manifest.approval.stageId,
      limits: manifest.approval.limits,
      target: manifest.approval.target,
      digest: manifest.digest,
    },
  };
}

/** The values that still need a decision of the owner. */
export function buildOpenDecisions(manifest) {
  const missing = unresolvedSlots(manifest);
  const decisions = [];
  if (missing.includes("provider.provider_id")) {
    decisions.push("the provider of the probe: the slot is not filled in");
  }
  if (missing.includes("provider.model_id")) {
    decisions.push("the model of the probe: the slot is not filled in");
  }
  if (missing.includes("approval.status")) {
    decisions.push("the approval of the run: the manifest says pending");
  }
  if (missing.includes("approval.target.project_root")) {
    decisions.push("the absolute project root that the approval binds: the slot is not filled in");
  }
  if (manifest.approval.status === "approved") {
    decisions.push("the expiry of the approval and the digest that binds this manifest");
  }
  decisions.push("the usage limit and the cost limit of a real run: the tool only observes them");
  decisions.push("the executable and the version of the isolated instance");
  decisions.push("the port and the address of the isolated instance, which the caller starts");
  return decisions;
}

/** The whole dry run: the steps, the candidate and what is still open. */
export function buildPlan(manifest, { now = Date.now() } = {}) {
  return {
    schemaVersion: "0.3.0",
    runId: manifest.runId,
    stageId: manifest.stageId,
    mode: "dry-run",
    approved: approvalComplete(manifest, { now }),
    digest: manifest.digest,
    steps: buildSteps(manifest),
    candidate: buildCandidate(manifest),
    openDecisions: buildOpenDecisions(manifest),
    notDone: [
      "no instance was started",
      "no instance was stopped",
      "no session was created",
      "no message was sent",
      "no model was called",
      "no session of the user was read",
      "no credential was read",
      "no desktop was registered",
    ],
  };
}
