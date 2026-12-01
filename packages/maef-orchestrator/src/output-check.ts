/** Uses the same root contracts and parser as delivery; never prints output content. */
import { SchemaRegistry, type JsonSchema } from "./schema.js";
import { parseIntent, parseReport, extractJsonObject } from "./contracts.js";
import type { WorkLoopRole } from "./types.js";
export function checkRoleOutput(text: string, role: WorkLoopRole, schemaDir: string) {
  const registry = new SchemaRegistry(schemaDir), name = role === "orchestrator" ? "work-loop-intent" : "work-loop-report";
  const result = role === "orchestrator" ? parseIntent(text, registry) : parseReport(text, registry);
  const parsed = extractJsonObject(text);
  const fields: { path: string; characters: number; code_points: number; limit: number | null; over: boolean }[] = [];
  function measure(value: unknown, schema: JsonSchema, path: string): void {
    if (typeof value === "string") {
      const limit = typeof schema.maxLength === "number" ? schema.maxLength : null;
      fields.push({ path, characters: value.length, code_points: [...value].length, limit, over: limit !== null && value.length > limit });
    } else if (Array.isArray(value)) {
      value.forEach((v, i) => measure(v, (schema.items ?? {}) as JsonSchema, `${path}[${i}]`));
    } else if (value && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) {
        const props = schema.properties as Record<string, JsonSchema> | undefined;
        // Unknown key text is not echoed: it can contain private data.
        measure(v, props?.[key] ?? {}, props && Object.hasOwn(props, key) ? `${path}.${key}` : `${path}.<unknown>`);
      }
    }
  }
  measure(parsed, registry.load(name), "$");
  return { valid: result.ok && (role === "orchestrator" || (result.ok && "role" in result.value && result.value.role === role)),
    role, schema: name, characters: text.length, code_points: [...text].length, utf8_bytes: Buffer.byteLength(text), fields,
    violation_count: result.ok ? 0 : result.violations.length,
    // The violations are named, so that the role that checks its own
    // answer before it sends it knows what to change and does not spend a
    // dispatch of the run on a form of the answer.
    violations: result.ok ? [] : result.violations.map((violation) => `${violation.path} ${violation.message}`),
    // The fields the host would take out of the answer before it checks
    // it: a field of its own inside a field that the contract declares as
    // closed, a kind of artifact the contract does not know, a field that
    // may be empty and that the role did not write.
    normalized: result.ok ? (result.dropped ?? []) : [],
    note: "字符数遵循宿主JS字符串长度；不修改内容，不截断，不自动发送；仍需交付前按相同契约核对" };
}
