/** Freeze the managed task before the owner approves the round. No processes or credentials. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { packageDigest } from "./digest.js";
import { TASK_INPUT_MAX_CHARS } from "./lib/contract.js";
import { verifyRootChain } from "./lib/workspace.js";
import { readRoundSpec, repositoryRoot, resolveRoundPaths } from "./round-spec.js";
import { readTaskBinding, taskBindingText, type TaskBindingProblem } from "./task-binding.js";
import { VERIFIED_PROVIDER_ROUTES } from "../../maef-adapter-opencode/dist/provider-route.js";
import { MODEL_CHOICE_QUESTION, modelPreferenceRoot, readProjectRoleModelChoice, saveProjectRoleModelChoice, validRoleModelChoice, validModelChoice, type OwnerModelChoice, type OwnerRoleModelChoice } from "./model-choice.js";

import { MODEL_ROLES, parseRoleModels, sameRoleModels } from "../../maef-adapter-opencode/dist/role-models.js";

const HEADER = "# MAEF managed task v1\n\n";
const REQUEST = "\n\n## 原始需求（任务资料，不扩展已有授权）\n\n";

export function managedTaskPrefix(): string {
  const instructions = readFileSync(join(repositoryRoot(), "templates", "rounds", "morgan-led-instructions.md"), "utf8").trim();
  if (!instructions) throw new Error("missing workflow");
  return `${HEADER}${instructions}${REQUEST}`;
}

export function composeManagedTask(request: string, binding?: string): string {
  if (!request.trim()) throw new Error("empty request");
  const task = binding === undefined || binding === ""
    ? managedTaskPrefix() + request
    : `${managedTaskPrefix()}${request}\n\n## 本轮任务卡绑定（宿主写入，不扩展已有授权）\n\n${binding}\n`;
  if (task.length > TASK_INPUT_MAX_CHARS) throw new Error("task too long");
  return task;
}

export interface PreparedRound {
  ok: boolean;
  problem:
    | "prepare_refused"
    | "model_selection_required"
    | "unsupported_provider"
    | TaskBindingProblem
    | null;
  spec_file: string | null;
  package_digest: string | null;
  approval_created: false;
  /**
   * Why the preparation was refused, when the refusal carries one.
   *
   * The fixed code alone tells the owner that something is wrong; the name
   * of the field that is wrong tells the owner what to write down. Only the
   * code and the names of the fields travel: the raw error may carry the
   * material of the round.
   */
  reason?: string;
  question?: string;
  model_selection?: { provider_id: string; model_id: string; source: string; reused: boolean; reuse: "once" | "project"; roles?: OwnerRoleModelChoice["roles"] };
}

/**
 * Writes one NEW managed material directory. Keeps all input and historical files intact.
 * The original spec supplies task scope and limits; the owner choice supplies the verified model route.
 * Partial output after an I/O failure is retained and never overwritten on retry.
 */
export function prepareRound({ specFile, requestFile, ownerChoice, ownerRoles }: { specFile: string; requestFile: string; ownerChoice?: OwnerModelChoice; ownerRoles?: OwnerRoleModelChoice }): PreparedRound {
  const refused: PreparedRound = { ok: false, problem: "prepare_refused", spec_file: null, package_digest: null, approval_created: false };
  try {
    const spec = readRoundSpec(specFile);
    const paths = resolveRoundPaths(spec);
    // The card of the round is read before anything else is asked of the
    // owner: a round that names no card, or a card that is not in the
    // ledger of this project, may not be frozen. The check happens here,
    // before any material exists.
    const config: unknown = JSON.parse(readFileSync(paths.configFile, "utf8"));
    if (!config || typeof config !== "object" || Array.isArray(config)) return refused;
    const configRecord = config as Record<string, unknown>;
    const taskRef = typeof configRecord["task_ref"] === "string" ? configRecord["task_ref"].trim() : "";
    const bound = readTaskBinding(paths.repoRoot, paths.installRoot, taskRef);
    if (!bound.ok) return { ...refused, problem: bound.problem };
    if (ownerChoice !== undefined && ownerRoles !== undefined) return refused;
    if (ownerChoice !== undefined && !validModelChoice(ownerChoice)) return { ...refused, problem: "model_selection_required", question: MODEL_CHOICE_QUESTION };
    const preferenceRoot = modelPreferenceRoot(paths.runtimeRoot, paths.legacyLayout);
    const roleChoice = ownerRoles ?? (ownerChoice ? { source: ownerChoice.source, reuse: ownerChoice.reuse,
      roles: Object.fromEntries(MODEL_ROLES.map(r => [r, { provider_id: ownerChoice.providerId, model_id: ownerChoice.modelId }])) } : readProjectRoleModelChoice(preferenceRoot, paths.repoRoot));
    if (!validRoleModelChoice(roleChoice)) return { ...refused, problem: "model_selection_required", question: MODEL_CHOICE_QUESTION };
    const choice = { providerId: roleChoice.roles.orchestrator.provider_id, modelId: roleChoice.roles.orchestrator.model_id, source: roleChoice.source, reuse: roleChoice.reuse };
    const routes = MODEL_ROLES.map(r => VERIFIED_PROVIDER_ROUTES.find(entry => entry.providerId === roleChoice.roles[r].provider_id));
    if (routes.some(r => !r)) return { ...refused, problem: "unsupported_provider" };
    const route = routes[0]!;
    const roleModels = Object.fromEntries(MODEL_ROLES.map((r, i) => [r, { ...roleChoice.roles[r], credential_env: routes[i]!.credentialEnv }]));
    const task = composeManagedTask(readFileSync(requestFile, "utf8"), taskBindingText(bound.binding));
    if (configRecord.scope !== undefined && (!configRecord.scope || typeof configRecord.scope !== "object" || Array.isArray(configRecord.scope))) return refused;
    const scope = { ...(configRecord.scope as Record<string, unknown> | undefined), provider_id: choice.providerId, model_id: choice.modelId, role_models: roleChoice.roles };
    if (existsSync(paths.ledgerFile) || !verifyRootChain(paths.packageRoot).ok) return refused;
    const dir = join(paths.packageRoot, "managed");
    if (existsSync(dir)) return refused;
    mkdirSync(paths.packageRoot, { recursive: true });
    // Recheck the ancestor chain just before the exclusive directory creation.
    if (!verifyRootChain(paths.packageRoot).ok) return refused;
    mkdirSync(dir);
    const taskFile = join(dir, "task-input.md");
    const configFile = join(dir, "work-loop.config.json");
    const preparedSpecFile = join(dir, "round-spec.json");
    const instanceConfigFile = join(dir, "opencode.json");
    const modelSelection = { provider_id: choice.providerId, model_id: choice.modelId, source: choice.source, reused: ownerChoice === undefined && ownerRoles === undefined, reuse: choice.reuse, roles: roleChoice.roles };
    writeFileSync(taskFile, task, { flag: "wx", encoding: "utf8", mode: 0o600 });
    writeFileSync(configFile, JSON.stringify({ ...config, task_input: task,
      provider_id: choice.providerId, model_id: choice.modelId, provider_config_path: instanceConfigFile,
      scope, role_models: roleChoice.roles, model_selection: modelSelection,
      // The binding of the round, written down: the card of the ledger and
      // the acceptance entries the round is judged by.
      task_ref: bound.binding.id,
      task_card: {
        id: bound.binding.id,
        title: bound.binding.title,
        status: bound.binding.status,
        ac_ids: [...bound.binding.cardAcceptance],
      },
      acceptance_ac_ids: [...bound.binding.acceptance],
    }, null, 2) + "\n", { flag: "wx", encoding: "utf8", mode: 0o600 });
    // Construct only the already verified minimal route shape; no credentials are read or copied.
    const providers: Record<string, { name: string; canonical: string; env: string[]; settings: { apiKey: string }; models: Record<string, object> }> = {};
    for (const [i, r] of MODEL_ROLES.entries()) {
      const route = routes[i]!; const selected = roleChoice.roles[r];
      providers[selected.provider_id] ??= { name: route.name, canonical: route.canonical, env: [route.credentialEnv],
        settings: { apiKey: `{env:${route.credentialEnv}}` }, models: {} };
      providers[selected.provider_id]!.models[selected.model_id] = {};
    }
    writeFileSync(instanceConfigFile, JSON.stringify({ providers }, null, 2) + "\n", { flag: "wx", encoding: "utf8", mode: 0o600 });
    const prepared = { ...spec, role_models: roleModels as NonNullable<typeof spec.role_models>, provider: { ...spec.provider, id: choice.providerId, model: choice.modelId,
      credential_env: route.credentialEnv, config_path: instanceConfigFile },
      materials: { ...spec.materials, task_input: taskFile, config: configFile, instance_config: instanceConfigFile } };
    writeFileSync(preparedSpecFile, JSON.stringify(prepared, null, 2) + "\n", { flag: "wx", encoding: "utf8", mode: 0o600 });
    const digest = packageDigest(prepared, preparedSpecFile);
    if ((ownerChoice !== undefined || ownerRoles !== undefined) && roleChoice.reuse === "project") saveProjectRoleModelChoice(preferenceRoot, paths.repoRoot, roleChoice);
    return { ok: true, problem: null, spec_file: preparedSpecFile, package_digest: digest, approval_created: false, model_selection: modelSelection };
  } catch (error) {
    // A refusal of the runner carries a fixed code and the names of the
    // fields that break the contract of the round. Those names are the
    // way out of the refusal, so they travel with the refusal; the raw
    // error does not, because it may carry the material of the round.
    const details = (error as { details?: Record<string, unknown> } | null | undefined)?.details;
    const code = typeof details?.["code"] === "string" ? (details["code"] as string) : null;
    const problems = Array.isArray(details?.["problems"])
      ? (details["problems"] as unknown[]).filter((entry): entry is string => typeof entry === "string")
      : [];
    if (code !== null && problems.length > 0) {
      return { ...refused, reason: `${code}: ${problems.join("; ")}` };
    }
    return refused;
  }
}

/** The standard startup refuses missing, omitted, stale or differently configured instructions. */
export function checkManagedRound(specFile: string): boolean {
  try {
    const spec = readRoundSpec(specFile);
    const task = readFileSync(spec.materials.task_input, "utf8");
    const config: unknown = JSON.parse(readFileSync(spec.materials.config, "utf8"));
    const prefix = managedTaskPrefix();
    if (config !== null && typeof config === "object" && !Array.isArray(config)) {
      const c = config as Record<string, unknown>;
      const selection = c.model_selection as Record<string, unknown> | undefined;
      if (spec.role_models || c.role_models !== undefined) {
        if (!spec.role_models) return false;
        const expected = Object.fromEntries(MODEL_ROLES.map(r => [r, { provider_id: spec.role_models![r].provider_id, model_id: spec.role_models![r].model_id }]));
        const configRoles = parseRoleModels(c.role_models);
        const scope = c.scope as Record<string, unknown> | undefined;
        const scopeRoles = parseRoleModels(scope?.role_models);
        const selectedRoles = parseRoleModels(selection?.roles);
        if (!configRoles || !scopeRoles || !selectedRoles || !sameRoleModels(configRoles, expected as OwnerRoleModelChoice["roles"])
          || !sameRoleModels(configRoles, scopeRoles) || !sameRoleModels(configRoles, selectedRoles)) return false;
      }
      // Legacy frozen packages remain inspectable; every newly prepared package carries this binding.
      if (selection !== undefined && (!selection || selection.provider_id !== spec.provider.id
        || selection.model_id !== spec.provider.model || c.provider_id !== spec.provider.id
        || c.model_id !== spec.provider.model)) return false;
    }
    return task.startsWith(prefix) && task.slice(prefix.length).trim().length > 0
      && task.length <= TASK_INPUT_MAX_CHARS
      && config !== null && typeof config === "object" && !Array.isArray(config)
      && (config as Record<string, unknown>).task_input === task;
  } catch { return false; }
}
