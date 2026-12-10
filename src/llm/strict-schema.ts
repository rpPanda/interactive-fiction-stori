// The schema a structured call sends, in the subset OpenAI's strict structured outputs accept, for every prompt, so that a
// prompt's own zod schema can be written the natural way (an optional field, a union) without a call being refused.
// The wire schema differs from the zod schema in three ways, and the answer is read back through the zod schema:
//   - every property is required; an optional one is also nullable, and a null in its place is dropped before the answer
//     is checked, so the code that reads the answer sees what it always did (the key absent);
//   - a union is `anyOf`, never `oneOf`, and every object is closed (`additionalProperties: false`);
//   - the keywords strict mode does not take (`default`, `examples`) are left out, and so are numeric bounds (`minimum`,
//     `maximum`), which some providers refuse on an integer; the answer is still checked against them.
// What cannot be said in the subset (a record, a tuple, an intersection, a reference) throws, so a prompt that cannot be
// asked is found when it is built, not by a refused call. `strictProblems` is the check of the subset itself, for tests.
import { jsonSchema, type Schema } from "ai";
import { z } from "zod";

type Json = { [key: string]: unknown };

const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const NULL: Json = { type: "null" };
/** Keywords of a schema that say nothing a strict call needs, and that strict mode may refuse. */
const DROPPED = new Set(["default", "examples", "$comment", "readOnly", "writeOnly", "deprecated", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"]);
/** What the subset has no way to say: refused here so that no call is made with it. */
const UNSUPPORTED = ["allOf", "not", "if", "then", "else", "dependentRequired", "dependentSchemas", "patternProperties", "propertyNames", "$ref", "$defs", "definitions", "uniqueItems", "prefixItems", "contains"];

const types = (node: Json): string[] => (Array.isArray(node.type) ? (node.type as string[]) : typeof node.type === "string" ? [node.type] : []);
const isObjectNode = (node: Json) => types(node).includes("object") || isObject(node.properties);
const allowsNull = (node: Json): boolean => types(node).includes("null") || node.const === null || (Array.isArray(node.enum) && node.enum.includes(null)) || (Array.isArray(node.anyOf) && node.anyOf.some((b) => isObject(b) && allowsNull(b)));

/** The node as a strict schema accepts it: its keywords kept, its unions as `anyOf`, its objects closed and every property required. */
function strict(node: unknown, path: string): Json {
  if (!isObject(node)) throw new Error(`${path}: not a schema`);
  if (isObject(node.additionalProperties)) throw new Error(`${path}: an object with keys of its own (a record) cannot be sent to a strict structured output`);
  for (const k of UNSUPPORTED) if (k in node) throw new Error(`${path}: ${k} cannot be sent to a strict structured output`);
  const out: Json = {};
  for (const [k, v] of Object.entries(node)) if (!DROPPED.has(k)) out[k] = v;
  if (Array.isArray(node.oneOf)) {
    delete out.oneOf;
    out.anyOf = [...((node.anyOf as unknown[] | undefined) ?? []), ...(node.oneOf as unknown[])];
  }
  if (Array.isArray(out.anyOf)) out.anyOf = out.anyOf.map((b, i) => strict(b, `${path}.anyOf[${i}]`));
  if (isObjectNode(node)) {
    if (!isObject(node.properties)) throw new Error(`${path}: an object with no named properties cannot be sent to a strict structured output`);
    const required = new Set((node.required as string[] | undefined) ?? []);
    const properties: Json = {};
    for (const [name, prop] of Object.entries(node.properties)) {
      const inner = strict(prop, `${path}.${name}`);
      properties[name] = required.has(name) || allowsNull(inner) ? inner : { anyOf: [inner, NULL] };
    }
    out.properties = properties;
    out.required = Object.keys(properties);
    out.additionalProperties = false;
  }
  if ("items" in node) {
    if (!isObject(node.items)) throw new Error(`${path}: an array of a tuple of schemas cannot be sent to a strict structured output`);
    out.items = strict(node.items, `${path}[]`);
  }
  return out;
}

/** Whether a value that fits `node` as the model sent it matches a branch of a union, by what a branch fixes: its constants and its keys. */
function fits(value: unknown, branch: Json): boolean {
  if (isObject(value)) {
    if (!isObjectNode(branch) || !isObject(branch.properties)) return false;
    const props = branch.properties as Record<string, Json>;
    if (Object.keys(value).some((k) => !(k in props))) return false;
    if (((branch.required as string[] | undefined) ?? []).some((k) => !(k in value))) return false;
    return Object.entries(props).every(([k, p]) => !isObject(p) || !("const" in p) || value[k] === p.const);
  }
  if (Array.isArray(value)) return types(branch).includes("array");
  return true;
}

/**
 * The model's answer with each null that stands in for an absent optional property removed, read against the schema as
 * the zod schema wrote it. A property that may itself be null keeps its null: that is an answer, not an absence.
 */
function dropAbsent(value: unknown, node: unknown): unknown {
  if (!isObject(node)) return value;
  const branches = [...((node.anyOf as unknown[] | undefined) ?? []), ...((node.oneOf as unknown[] | undefined) ?? [])].filter(isObject);
  if (branches.length) {
    const hit = branches.find((b) => fits(value, b));
    return hit ? dropAbsent(value, hit) : value;
  }
  if (Array.isArray(value)) return isObject(node.items) ? value.map((item) => dropAbsent(item, node.items)) : value;
  if (!isObject(value) || !isObject(node.properties)) return value;
  const required = new Set((node.required as string[] | undefined) ?? []);
  const out: Json = {};
  for (const [k, v] of Object.entries(value)) {
    const prop = (node.properties as Json)[k];
    if (v === null && !required.has(k) && isObject(prop) && !allowsNull(prop)) continue;
    out[k] = dropAbsent(v, prop);
  }
  return out;
}

export interface StrictSchema<O> {
  /** What is sent: the strict JSON schema. */
  wire: Json;
  /** What the AI SDK takes: the wire schema, and an answer read back through the zod schema. */
  schema: Schema<O>;
}

const made = new WeakMap<object, StrictSchema<never>>();

/** The zod schema as a strict structured-output schema and the reader of its answers. */
export function strictSchema<O>(zod: z.ZodType<O>): StrictSchema<O> {
  const known = made.get(zod);
  if (known) return known as StrictSchema<O>;
  const original = z.toJSONSchema(zod, { target: "draft-7", io: "input", reused: "inline" }) as Json;
  const wire = strict(original, "schema");
  const schema = jsonSchema<O>(wire as never, {
    validate: async (value) => {
      const result = await zod.safeParseAsync(dropAbsent(value, original));
      return result.success ? { success: true, value: result.data } : { success: false, error: result.error };
    },
  });
  made.set(zod, { wire, schema } as StrictSchema<never>);
  return { wire, schema };
}

const FORMATS = new Set(["date-time", "time", "date", "duration", "email", "hostname", "ipv4", "ipv6", "uuid"]);
const KEYWORDS = new Set([
  "$schema", "type", "properties", "required", "additionalProperties", "items", "anyOf", "enum", "const", "description", "title",
  "pattern", "format", "minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minItems", "maxItems",
]);
const TYPES = new Set(["string", "number", "boolean", "integer", "object", "array", "null"]);
/** The limits OpenAI states for a schema (https://platform.openai.com/docs/guides/structured-outputs#supported-schemas). */
const LIMITS = { properties: 5000, depth: 10, enumValues: 1000, nameChars: 120_000 };

/**
 * Why a schema is not one a strict structured output takes, by the rules OpenAI documents: an object at the root, every
 * property required, every object closed, `anyOf` and never `oneOf`, only the keywords of the subset, and its limits on
 * size and depth. Empty when it is valid.
 */
export function strictProblems(root: unknown): string[] {
  const problems: string[] = [];
  const totals = { properties: 0, enumValues: 0, nameChars: 0 };
  const walk = (node: unknown, path: string, depth: number, top: boolean) => {
    if (!isObject(node)) return void problems.push(`${path}: not a schema`);
    for (const k of Object.keys(node)) if (!KEYWORDS.has(k)) problems.push(`${path}: ${k} is not in the subset`);
    for (const t of types(node)) if (!TYPES.has(t)) problems.push(`${path}: type ${t} is not in the subset`);
    if (!types(node).length && !("anyOf" in node) && !("enum" in node) && !("const" in node)) problems.push(`${path}: says nothing of what it is (a type, an enum, a const or anyOf)`);
    if (top && (!types(node).includes("object") || "anyOf" in node)) problems.push(`${path}: the root must be an object, not anyOf`);
    if (typeof node.format === "string" && !FORMATS.has(node.format)) problems.push(`${path}: format ${node.format} is not in the subset`);
    if (Array.isArray(node.enum)) {
      totals.enumValues += node.enum.length;
      totals.nameChars += node.enum.reduce<number>((n, v) => n + String(v).length, 0);
    }
    if (typeof node.const === "string") totals.nameChars += node.const.length;
    if (Array.isArray(node.anyOf)) {
      if (!node.anyOf.length) problems.push(`${path}: an empty anyOf`);
      node.anyOf.forEach((b, i) => walk(b, `${path}.anyOf[${i}]`, depth, false));
    }
    if (types(node).includes("object")) {
      if (depth > LIMITS.depth) problems.push(`${path}: nested deeper than ${LIMITS.depth} levels`);
      const props = isObject(node.properties) ? node.properties : undefined;
      if (!props) return void problems.push(`${path}: an object with no properties`);
      if (node.additionalProperties !== false) problems.push(`${path}: additionalProperties must be false`);
      const required = Array.isArray(node.required) ? (node.required as string[]) : [];
      for (const name of Object.keys(props)) {
        if (!required.includes(name)) problems.push(`${path}.${name}: required must list every property (missing ${name})`);
        totals.nameChars += name.length;
        walk(props[name], `${path}.${name}`, depth + 1, false);
      }
      for (const name of required) if (!(name in props)) problems.push(`${path}: required names ${name}, which is not a property`);
      totals.properties += Object.keys(props).length;
    }
    if (types(node).includes("array")) {
      if (node.items === undefined) problems.push(`${path}: an array with no items`);
      else walk(node.items, `${path}[]`, depth, false);
    }
  };
  walk(root, "schema", 1, true);
  if (totals.properties > LIMITS.properties) problems.push(`schema: ${totals.properties} properties, over the ${LIMITS.properties} allowed`);
  if (totals.enumValues > LIMITS.enumValues) problems.push(`schema: ${totals.enumValues} enum values, over the ${LIMITS.enumValues} allowed`);
  if (totals.nameChars > LIMITS.nameChars) problems.push(`schema: ${totals.nameChars} characters of names and values, over the ${LIMITS.nameChars} allowed`);
  return problems;
}
