/**
 * A small validator of JSON Schema (draft 2020-12).
 *
 * The runner validates the round spec against the contract of the
 * repository (`schemas/round-spec.schema.json`), so that the file that the
 * owner reads and the file that the runner obeys are the same contract.
 *
 * The subset that is implemented is the subset that the contracts of this
 * repository use: `type`, `const`, `enum`, `required`, `properties`,
 * `additionalProperties`, `items`, `minItems`, `maxItems`, `minLength`,
 * `maxLength`, `pattern`, `minimum`, `maximum`, `allOf`, `anyOf`, `oneOf`,
 * `not` and the local references of `$defs`.
 */

/** One error of the validation. */
export interface SchemaError {
  path: string;
  message: string;
}

type SchemaNode = Record<string, unknown>;

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

function matchesType(value: unknown, expected: string): boolean {
  const actual = typeOf(value);
  if (expected === "number") return actual === "number" || actual === "integer";
  if (expected === "integer") return actual === "integer";
  return actual === expected;
}

function resolveRef(ref: string, root: SchemaNode): SchemaNode {
  if (!ref.startsWith("#/")) {
    throw new Error(`only local references are supported: ${ref}`);
  }
  const parts = ref
    .slice(2)
    .split("/")
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
  let current: unknown = root;
  for (const part of parts) {
    if (current === null || typeof current !== "object") {
      throw new Error(`the reference does not resolve: ${ref}`);
    }
    current = (current as Record<string, unknown>)[part];
  }
  if (current === null || typeof current !== "object") {
    throw new Error(`the reference does not resolve: ${ref}`);
  }
  return current as SchemaNode;
}

function checkNode(
  value: unknown,
  schema: SchemaNode,
  root: SchemaNode,
  path: string,
  errors: SchemaError[],
): void {
  const raw = schema as unknown;
  if (raw === true) return;
  if (raw === false) {
    errors.push({ path, message: "no value is allowed here" });
    return;
  }
  if (Object.keys(schema).length === 0) return;
  if (typeof schema["$ref"] === "string") {
    checkNode(value, resolveRef(schema["$ref"], root), root, path, errors);
    return;
  }
  if (Array.isArray(schema["allOf"])) {
    for (const part of schema["allOf"] as SchemaNode[]) {
      checkNode(value, part, root, path, errors);
    }
  }
  if (Array.isArray(schema["anyOf"])) {
    const branches = schema["anyOf"] as SchemaNode[];
    const ok = branches.some((branch) => {
      const inner: SchemaError[] = [];
      checkNode(value, branch, root, path, inner);
      return inner.length === 0;
    });
    if (!ok) errors.push({ path, message: "the value matches none of the allowed shapes" });
  }
  if (Array.isArray(schema["oneOf"])) {
    const branches = schema["oneOf"] as SchemaNode[];
    const matched = branches.filter((branch) => {
      const inner: SchemaError[] = [];
      checkNode(value, branch, root, path, inner);
      return inner.length === 0;
    }).length;
    if (matched !== 1) {
      errors.push({ path, message: `the value matches ${matched} of the allowed shapes, exactly one is required` });
    }
  }
  if (schema["not"] !== undefined) {
    const inner: SchemaError[] = [];
    checkNode(value, schema["not"] as SchemaNode, root, path, inner);
    if (inner.length === 0) errors.push({ path, message: "the value is not allowed here" });
  }
  if (typeof schema["type"] === "string") {
    if (!matchesType(value, schema["type"])) {
      errors.push({ path, message: `the type must be ${schema["type"]}, it is ${typeOf(value)}` });
      return;
    }
  } else if (Array.isArray(schema["type"])) {
    const types = schema["type"] as string[];
    if (!types.some((type) => matchesType(value, type))) {
      errors.push({ path, message: `the type must be one of ${types.join(", ")}` });
      return;
    }
  }
  if ("const" in schema && JSON.stringify(value) !== JSON.stringify(schema["const"])) {
    errors.push({ path, message: `the value must be ${JSON.stringify(schema["const"])}` });
  }
  if (Array.isArray(schema["enum"])) {
    const values = schema["enum"] as unknown[];
    if (!values.some((entry) => JSON.stringify(entry) === JSON.stringify(value))) {
      errors.push({ path, message: "the value is not one of the allowed values" });
    }
  }
  if (typeof value === "string") {
    if (typeof schema["minLength"] === "number" && value.length < schema["minLength"]) {
      errors.push({ path, message: `the text is shorter than ${schema["minLength"]} characters` });
    }
    if (typeof schema["maxLength"] === "number" && value.length > schema["maxLength"]) {
      errors.push({ path, message: `the text is longer than ${schema["maxLength"]} characters` });
    }
    if (typeof schema["pattern"] === "string" && !new RegExp(schema["pattern"]).test(value)) {
      errors.push({ path, message: `the text does not match ${schema["pattern"]}` });
    }
  }
  if (typeof value === "number") {
    if (typeof schema["minimum"] === "number" && value < schema["minimum"]) {
      errors.push({ path, message: `the number is smaller than ${schema["minimum"]}` });
    }
    if (typeof schema["maximum"] === "number" && value > schema["maximum"]) {
      errors.push({ path, message: `the number is greater than ${schema["maximum"]}` });
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema["minItems"] === "number" && value.length < schema["minItems"]) {
      errors.push({ path, message: `the list holds less than ${schema["minItems"]} entries` });
    }
    if (typeof schema["maxItems"] === "number" && value.length > schema["maxItems"]) {
      errors.push({ path, message: `the list holds more than ${schema["maxItems"]} entries` });
    }
    if (schema["items"] !== undefined) {
      value.forEach((entry, index) => {
        checkNode(entry, schema["items"] as SchemaNode, root, `${path}[${index}]`, errors);
      });
    }
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(schema["required"])) {
      for (const name of schema["required"] as string[]) {
        if (!Object.prototype.hasOwnProperty.call(record, name)) {
          errors.push({ path, message: `the field ${name} is required` });
        }
      }
    }
    const properties = (schema["properties"] ?? {}) as Record<string, SchemaNode>;
    for (const [name, entry] of Object.entries(record)) {
      const propertySchema = properties[name];
      if (propertySchema !== undefined) {
        checkNode(entry, propertySchema, root, path === "" ? name : `${path}.${name}`, errors);
        continue;
      }
      if (schema["additionalProperties"] === false) {
        errors.push({ path, message: `the field ${name} is not part of the contract` });
      } else if (
        schema["additionalProperties"] !== undefined &&
        typeof schema["additionalProperties"] === "object"
      ) {
        checkNode(entry, schema["additionalProperties"] as SchemaNode, root, path, errors);
      }
    }
  }
}

/**
 * Validate a value against a schema.
 *
 * The answer is the list of the errors: an empty list means that the value
 * obeys the contract.
 */
export function validateAgainstSchema(schema: SchemaNode, value: unknown): SchemaError[] {
  const errors: SchemaError[] = [];
  checkNode(value, schema, schema, "", errors);
  return errors;
}

/** One line of an error, for a message or for a report. */
export function describeSchemaError(error: SchemaError): string {
  const where = error.path === "" ? "the document" : `the field ${error.path}`;
  return `${where}: ${error.message}`;
}
