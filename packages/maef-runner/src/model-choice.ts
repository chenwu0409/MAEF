import { parseRoleModels } from "../../maef-adapter-opencode/dist/role-models.js";
/** Project-scoped model preferences. These are defaults, never execution approvals. */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { verifyRootChain } from "./lib/workspace.js";

export interface OwnerModelChoice {
  providerId: string;
  modelId: string;
  /** Reference to the owner's actual reply, transcribed by the Build operator. */
  source: string;
  reuse: "once" | "project";
}

export const MODEL_CHOICE_QUESTION = "请分别指定 Morgan、Leo、Claire 的 provider 和模型；也可明确指定三人相同。默认仅本次，项目沿用需明确授权。";

export function validModelChoice(value: unknown): value is OwnerModelChoice {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).every((key) => ["providerId", "modelId", "source", "reuse"].includes(key))
    && typeof v.providerId === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(v.providerId)
    && typeof v.modelId === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(v.modelId)
    && typeof v.source === "string" && v.source.trim().length > 0 && v.source.length <= 300
    && (v.reuse === "once" || v.reuse === "project");
}

function projectIdentity(projectRoot: string): string {
  const root = realpathSync(projectRoot);
  return process.platform === "win32" ? root.toLowerCase() : root;
}

/**
 * The directory of the model preferences of a machine.
 *
 * The preferences are the state of the machine, not the knowledge of the
 * business: they live in the runtime data root. A round of the older
 * releases keeps them where they were, under the framework root.
 */
export function modelPreferenceRoot(runtimeRoot: string, legacyLayout: boolean): string {
  return legacyLayout ? join(runtimeRoot, ".maef") : join(runtimeRoot, "core");
}

/** The file of the model preferences of one project. */
export function modelPreferenceFile(preferenceRoot: string, projectRoot: string): string {
  const key = createHash("sha256").update(projectIdentity(projectRoot)).digest("hex");
  return join(preferenceRoot, "preferences", "models", `${key}.json`);
}

/** Missing, revoked, damaged or linked preferences all require asking the owner again. */
export function readProjectModelChoice(preferenceRoot: string, projectRoot: string): OwnerModelChoice | null {
  try {
    const file = modelPreferenceFile(preferenceRoot, projectRoot);
    if (!existsSync(file) || !verifyRootChain(file).ok) return null;
    const record: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!record || typeof record !== "object" || Array.isArray(record)) return null;
    const r = record as Record<string, unknown>;
    if (r.schema === "maef.model-preference/2") {
      const roleChoice = readProjectRoleModelChoice(preferenceRoot, projectRoot);
      if (!roleChoice) return null;
      const first = roleChoice.roles.orchestrator;
      if (!Object.values(roleChoice.roles).every(m => m.provider_id === first.provider_id && m.model_id === first.model_id)) return null;
      return { providerId: first.provider_id, modelId: first.model_id, source: roleChoice.source, reuse: roleChoice.reuse };
    }
    return r.schema === "maef.model-preference/1" && r.project === projectIdentity(projectRoot)
      && r.reuse_authorized === true && validModelChoice(r.choice) && r.choice.reuse === "project"
      ? r.choice : null;
  } catch { return null; }
}

/** Only an explicit project-reuse choice is saved. A one-off choice leaves the prior default intact. */
export function saveProjectModelChoice(preferenceRoot: string, projectRoot: string, choice: OwnerModelChoice | null): void {
  if (choice !== null && (!validModelChoice(choice) || choice.reuse !== "project")) throw new Error("invalid reuse choice");
  const file = modelPreferenceFile(preferenceRoot, projectRoot);
  if (!verifyRootChain(file).ok) throw new Error("unusable preference path");
  mkdirSync(dirname(file), { recursive: true });
  if (!verifyRootChain(file).ok) throw new Error("unusable preference path");
  const temp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify({
    schema: "maef.model-preference/1", project: projectIdentity(projectRoot),
    reuse_authorized: choice !== null, choice, updated_at: new Date().toISOString(),
  }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  if (!verifyRootChain(file).ok) throw new Error("unusable preference path");
  renameSync(temp, file);
}

export interface OwnerRoleModelChoice {
  roles: import("../../maef-adapter-opencode/dist/role-models.js").RoleModels;
  source: string;
  reuse: "once" | "project";
}
export function validRoleModelChoice(value: unknown): value is OwnerRoleModelChoice {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 3 && parseRoleModels(v.roles) !== null
    && typeof v.source === "string" && v.source.trim().length > 0 && v.source.length <= 300
    && (v.reuse === "once" || v.reuse === "project");
}
export function readProjectRoleModelChoice(preferenceRoot: string, project: string): OwnerRoleModelChoice | null {
  try {
    const file = modelPreferenceFile(preferenceRoot, project);
    if (!verifyRootChain(file).ok) return null;
    const r = JSON.parse(readFileSync(file, "utf8"));
    return r.schema === "maef.model-preference/2" && r.project === projectIdentity(project)
      && r.reuse_authorized === true && validRoleModelChoice(r.choice) && r.choice.reuse === "project" ? r.choice : null;
  } catch { return null; }
}
export function saveProjectRoleModelChoice(preferenceRoot: string, project: string, choice: OwnerRoleModelChoice): void {
  if (!validRoleModelChoice(choice) || choice.reuse !== "project") throw new Error("invalid role choice");
  const file = modelPreferenceFile(preferenceRoot, project);
  if (!verifyRootChain(file).ok) throw new Error("unusable preference path");
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  if (!verifyRootChain(file).ok) throw new Error("unusable preference path");
  writeFileSync(temp, JSON.stringify({ schema: "maef.model-preference/2", project: projectIdentity(project),
    reuse_authorized: true, choice, updated_at: new Date().toISOString() }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  if (!verifyRootChain(file).ok) throw new Error("unusable preference path");
  renameSync(temp, file);
}
