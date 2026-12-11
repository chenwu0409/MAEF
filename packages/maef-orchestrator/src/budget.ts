import { SchemaRegistry, resolveSchemaDir, validateAgainstSchema } from "./schema.js";
/** Explicit, bounded owner grants. Dispatches, tokens, money and time remain separate. */
import { WorkLoopError } from "./errors.js";
export interface BudgetGrant {
  schema_version: "0.1.0";
  id: string; run_id: string; approved_by: string; source: string; note: string; expires_at: string;
  expected_total: number; expected_deadline: string; additional_dispatches: number; extend_ms: number;
  /**
   * The characters the owner grants on top of the volume cap of the run.
   *
   * The dispatch budget and the wall clock of a run have a grant of their
   * own: a human may give a run more dispatches or more time, and the
   * grant is written into the ledger of the run. The volume of the
   * messages of a run is a third ceiling, and it had no grant of its own
   * until this one: a run that reached the ceiling stopped with an error
   * and the human had no way to continue it but a change of the code.
   */
  additional_characters?: number;
}
export function parseBudgetGrant(value: unknown, now = Date.now()): BudgetGrant {
  const registry = new SchemaRegistry(resolveSchemaDir()), schema = registry.load("budget-grant");
  if (validateAgainstSchema(value, schema, {registry, root:schema}).length) throw new WorkLoopError("INVALID_INPUT", "budget grant does not match the authoritative contract");
  const grant = value as BudgetGrant;
  const characters = grant.additional_characters ?? 0;
  if (!Number.isInteger(characters) || characters < 0) {
    throw new WorkLoopError("INVALID_INPUT", "the granted characters of a run are not a number of characters");
  }
  if (Date.parse(grant.expires_at) <= now || grant.additional_dispatches + grant.extend_ms + characters === 0)
    throw new WorkLoopError("INVALID_INPUT", "budget grant is expired or adds no limits");
  return grant;
}
