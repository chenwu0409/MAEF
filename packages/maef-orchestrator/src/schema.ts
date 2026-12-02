/**
 * The schema reader of the work loop.
 *
 * The contracts of a run live in the repository root, in `schemas/`. This
 * module reads them and checks documents against them, so the package does
 * not keep a second copy of a contract that could drift away from the
 * authority.
 *
 * The validator covers the subset of JSON Schema that the MAEF contracts
 * use. A keyword that the validator does not know is an error, not a
 * silently ignored rule: a contract that grows a new rule must grow the
 * reader with it.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WorkLoopError } from "./errors.js";

export type JsonSchema = Record<string, unknown>;

export interface SchemaViolation {
  readonly path: string;
  readonly message: string;
}

const IGNORED_KEYWORDS = new Set([
  "$schema",
  "$id",
  "$comment",
  "title",
  "description",
  "examples",
  "default",
  "deprecated",
]);

const SUPPORTED_KEYWORDS = new Set([
  "type",
  "const",
  "enum",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "allOf",
  "if",
  "then",
  "else",
  "not",
  "$ref",
  "$defs",
  "definitions",
]);

const DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Whether a key is an own property of an object.
 *
 * The inherited properties of `Object.prototype` are not part of a
 * document and not part of a contract: a JSON document that carries
 * "__proto__", "constructor" or "toString" as an own field must be
 * refused by a strict contract, not accepted because the name happens to
 * exist somewhere on the prototype chain.
 */
export function hasOwn(target: unknown, key: string): boolean {
  if (!isPlainObject(target)) return false;
  return Object.prototype.hasOwnProperty.call(target, key);
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every((key, index) => key === rightKeys[index] && deepEqual(left[key], right[rightKeys[index]]))
    );
  }
  return false;
}

function matchesType(value: unknown, expected: string): boolean {
  switch (expected) {
    case "object":
      return isPlainObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    default:
      return false;
  }
}

/** Whether a date-time string is a real instant with an offset. */
export function isDateTime(value: unknown): boolean {
  if (typeof value !== "string") return false;
  if (!DATE_TIME_PATTERN.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

/**
 * Fail loudly on a keyword the validator does not implement.
 *
 * A contract that uses an unknown rule would otherwise pass without that
 * rule being checked, which is the worst possible outcome for a validator.
 */
export function assertSupported(schema: JsonSchema, path = "#"): void {
  for (const [keyword, value] of Object.entries(schema)) {
    if (IGNORED_KEYWORDS.has(keyword)) continue;
    if (!SUPPORTED_KEYWORDS.has(keyword)) {
      throw new WorkLoopError("SCHEMA_ERROR", `the schema keyword ${keyword} is not implemented`, {
        path: `${path}/${keyword}`,
      });
    }
    if (keyword === "properties" || keyword === "$defs" || keyword === "definitions") {
      if (!isPlainObject(value)) continue;
      for (const [name, child] of Object.entries(value)) {
        if (isPlainObject(child)) assertSupported(child, `${path}/${keyword}/${name}`);
      }
    }
    if (keyword === "items" && isPlainObject(value)) assertSupported(value, `${path}/items`);
    if (keyword === "additionalProperties" && isPlainObject(value)) {
      assertSupported(value, `${path}/additionalProperties`);
    }
    if (keyword === "allOf" && Array.isArray(value)) {
      value.forEach((entry, index) => {
        if (isPlainObject(entry)) assertSupported(entry, `${path}/allOf/${index}`);
      });
    }
    for (const branch of ["if", "then", "else", "not"] as const) {
      const child = schema[branch];
      if (isPlainObject(child)) assertSupported(child, `${path}/${branch}`);
    }
  }
}

/** The directory of the repository schemas. */
export function resolveSchemaDir(explicit?: string): string {
  if (explicit && explicit.trim() !== "") return explicit;
  const fromEnvironment = process.env["MAEF_SCHEMA_DIR"];
  if (fromEnvironment && fromEnvironment.trim() !== "") return fromEnvironment;
  let current = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = join(current, "schemas");
    if (existsSync(join(candidate, "work-loop-intent.schema.json"))) return candidate;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new WorkLoopError(
    "SCHEMA_ERROR",
    "the MAEF schema directory could not be found; set MAEF_SCHEMA_DIR",
  );
}

/** The schemas of one directory, read once and kept. */
export class SchemaRegistry {
  private readonly cache = new Map<string, JsonSchema>();

  constructor(readonly dir: string) {}

  /** Read one schema by its file name or by its short name. */
  load(name: string): JsonSchema {
    const file = name.endsWith(".schema.json") ? name : `${name}.schema.json`;
    const cached = this.cache.get(file);
    if (cached) return cached;
    const path = join(this.dir, file);
    if (!existsSync(path)) {
      throw new WorkLoopError("SCHEMA_ERROR", `the schema ${file} does not exist`, { path });
    }
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!isPlainObject(parsed)) {
      throw new WorkLoopError("SCHEMA_ERROR", `the schema ${file} is not an object`, { path });
    }
    assertSupported(parsed, file);
    this.cache.set(file, parsed);
    return parsed;
  }
}

function pointerWalk(root: JsonSchema, pointer: string): JsonSchema {
  if (pointer === "" || pointer === "/") return root;
  const parts = pointer.split("/").filter((part) => part !== "");
  let current: unknown = root;
  for (const part of parts) {
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!isPlainObject(current) || !hasOwn(current, key)) {
      throw new WorkLoopError("SCHEMA_ERROR", `the schema reference ${pointer} cannot be resolved`);
    }
    current = current[key];
  }
  if (!isPlainObject(current)) {
    throw new WorkLoopError("SCHEMA_ERROR", `the schema reference ${pointer} is not an object`);
  }
  return current;
}

export interface ValidationContext {
  readonly registry: SchemaRegistry;
  readonly root: JsonSchema;
}

function resolveReference(
  reference: string,
  context: ValidationContext,
): { schema: JsonSchema; root: JsonSchema } {
  const [filePart = "", pointerPart = ""] = reference.split("#");
  if (filePart === "") return { schema: pointerWalk(context.root, pointerPart), root: context.root };
  const otherRoot = context.registry.load(filePart);
  return { schema: pointerWalk(otherRoot, pointerPart), root: otherRoot };
}

/**
 * Check a document against one schema.
 *
 * The result is the list of violations; an empty list means the document
 * satisfies the contract.
 */
export function validateAgainstSchema(
  value: unknown,
  schema: JsonSchema,
  context: ValidationContext,
  path = "$",
): SchemaViolation[] {
  const violations: SchemaViolation[] = [];

  const reference = schema["$ref"];
  if (typeof reference === "string") {
    const resolved = resolveReference(reference, context);
    violations.push(
      ...validateAgainstSchema(value, resolved.schema, { registry: context.registry, root: resolved.root }, path),
    );
  }

  // The rules that depend on the value of the document: every branch of
  // `allOf` has to hold, `not` has to fail, and the branch of `if` that
  // matches the document decides whether `then` or `else` holds. A
  // contract that says "a report of this version may write this value"
  // says it here, and not only in the code of the host.
  const branches = schema["allOf"];
  if (Array.isArray(branches)) {
    branches.forEach((branch, index) => {
      if (!isPlainObject(branch)) return;
      violations.push(
        ...validateAgainstSchema(value, branch, context, `${path}/allOf/${index}`),
      );
    });
  }
  const negated = schema["not"];
  if (isPlainObject(negated)) {
    if (validateAgainstSchema(value, negated, context, path).length === 0) {
      violations.push({ path, message: "the document must not match the rule it may not match" });
    }
  }
  const condition = schema["if"];
  if (isPlainObject(condition)) {
    const matched = validateAgainstSchema(value, condition, context, path).length === 0;
    const branch = matched ? schema["then"] : schema["else"];
    if (isPlainObject(branch)) {
      violations.push(...validateAgainstSchema(value, branch, context, path));
    }
  }

  const expectedType = schema["type"];
  if (expectedType !== undefined) {
    const expected = Array.isArray(expectedType) ? expectedType.map(String) : [String(expectedType)];
    if (!expected.some((candidate) => matchesType(value, candidate))) {
      violations.push({ path, message: `expected ${expected.join(" or ")}` });
      return violations;
    }
  }

  if ("const" in schema && !deepEqual(value, schema["const"])) {
    violations.push({ path, message: `expected the constant ${JSON.stringify(schema["const"])}` });
  }

  const allowed = schema["enum"];
  if (Array.isArray(allowed) && !allowed.some((entry) => deepEqual(value, entry))) {
    violations.push({
      path,
      message: `expected one of ${allowed.map((entry) => JSON.stringify(entry)).join(", ")}`,
    });
  }

  if (isPlainObject(value)) {
    const required = schema["required"];
    if (Array.isArray(required)) {
      for (const name of required) {
        if (typeof name === "string" && !hasOwn(value, name)) {
          violations.push({ path: `${path}.${name}`, message: "the required property is missing" });
        }
      }
    }
    const properties = isPlainObject(schema["properties"]) ? schema["properties"] : {};
    for (const [name, child] of Object.entries(value)) {
      const childSchema = hasOwn(properties, name) ? properties[name] : undefined;
      if (isPlainObject(childSchema)) {
        violations.push(
          ...validateAgainstSchema(
            child,
            childSchema,
            context,
            `${path}.${name}`,
          ),
        );
        continue;
      }
      const additional = schema["additionalProperties"];
      if (additional === false) {
        violations.push({ path: `${path}.${name}`, message: "the property is not part of the contract" });
      } else if (isPlainObject(additional)) {
        violations.push(...validateAgainstSchema(child, additional, context, `${path}.${name}`));
      }
    }
  }

  if (Array.isArray(value)) {
    const items = schema["items"];
    if (isPlainObject(items)) {
      value.forEach((item, index) => {
        violations.push(...validateAgainstSchema(item, items, context, `${path}[${index}]`));
      });
    }
    const minItems = schema["minItems"];
    if (typeof minItems === "number" && value.length < minItems) {
      violations.push({ path, message: `expected at least ${minItems} entries` });
    }
    const maxItems = schema["maxItems"];
    if (typeof maxItems === "number" && value.length > maxItems) {
      violations.push({ path, message: `expected at most ${maxItems} entries` });
    }
    if (schema["uniqueItems"] === true) {
      value.forEach((item, index) => {
        const firstDuplicate = value.findIndex((other) => deepEqual(other, item));
        if (firstDuplicate !== index) {
          violations.push({ path: `${path}[${index}]`, message: "the entries must be unique" });
        }
      });
    }
  }

  if (typeof value === "string") {
    const minLength = schema["minLength"];
    if (typeof minLength === "number" && value.length < minLength) {
      violations.push({ path, message: `expected at least ${minLength} characters` });
    }
    const maxLength = schema["maxLength"];
    if (typeof maxLength === "number" && value.length > maxLength) {
      // The length that the answer has is named with the length that the
      // contract allows: the role that reads the refusal knows how much it
      // has to cut, and not only that it is too long.
      violations.push({
        path,
        message: `expected at most ${maxLength} characters, it has ${value.length}`,
      });
    }
    const pattern = schema["pattern"];
    if (typeof pattern === "string" && !new RegExp(pattern).test(value)) {
      violations.push({ path, message: `does not match ${pattern}` });
    }
    const format = schema["format"];
    if (format === "date-time" && !isDateTime(value)) {
      violations.push({ path, message: "is not a date-time with an offset" });
    }
  }

  if (typeof value === "number") {
    const minimum = schema["minimum"];
    if (typeof minimum === "number" && value < minimum) {
      violations.push({ path, message: `expected at least ${minimum}` });
    }
    const maximum = schema["maximum"];
    if (typeof maximum === "number" && value > maximum) {
      violations.push({ path, message: `expected at most ${maximum}` });
    }
  }

  return violations;
}
