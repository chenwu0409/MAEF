/** Per-role selections are complete, explicit and never filled from another role. */
export const MODEL_ROLES = ["orchestrator", "builder", "guardian"] as const;
export type ModelRole = typeof MODEL_ROLES[number];
export interface RoleModel { readonly provider_id: string; readonly model_id: string }
export type RoleModels = Readonly<Record<ModelRole, RoleModel>>;
export function parseRoleModels(value: unknown): RoleModels | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).length !== 3 || !MODEL_ROLES.every(r => Object.hasOwn(obj, r))) return null;
  for (const r of MODEL_ROLES) {
    const v = obj[r];
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const m = v as Record<string, unknown>;
    if (Object.keys(m).length !== 2 || typeof m.provider_id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(m.provider_id)
      || typeof m.model_id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(m.model_id)) return null;
  }
  return value as RoleModels;
}
export function sameRoleModels(a: RoleModels, b: RoleModels): boolean {
  return MODEL_ROLES.every(r => a[r].provider_id === b[r].provider_id && a[r].model_id === b[r].model_id);
}
