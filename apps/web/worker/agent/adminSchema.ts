/**
 * JSON Schema for the admin controls of the access-token API
 * (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md).
 *
 * The schema that describes a request in the OpenAPI document is the one
 * that checks it here, so the document and the API cannot differ on what a
 * request may hold. Only the keywords the admin operations use are read
 * (`KEYWORDS`); apps/web/test/agentAdmin.test.ts refuses a schema that uses another.
 *
 * A request's objects are closed: a field the schema does not list is
 * refused, so a misspelled field is an error and not a change left out.
 */

export type Schema = Record<string, unknown>;

export const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
export const text = (description?: string, extra: Schema = {}): Schema => ({ type: 'string', ...(description ? { description } : {}), ...extra });
export const time = (description?: string): Schema => text(description, { format: 'date-time' });
export const int = (description?: string, extra: Schema = {}): Schema => ({ type: 'integer', ...(description ? { description } : {}), ...extra });
export const bool = (description?: string): Schema => ({ type: 'boolean', ...(description ? { description } : {}) });
export const list = (items: Schema, description?: string, extra: Schema = {}): Schema => ({ type: 'array', items, ...(description ? { description } : {}), ...extra });
export const nullable = (s: Schema): Schema =>
  '$ref' in s ? { oneOf: [s, { type: 'null' }] } : { ...s, type: [s['type'], 'null'], ...(s['enum'] ? { enum: [...(s['enum'] as unknown[]), null] } : {}) };
/** An object whose properties are all required except those named in `optional`. */
export const obj = (properties: Record<string, Schema>, optional: string[] = [], description?: string): Schema => ({
  type: 'object', ...(description ? { description } : {}), properties, required: Object.keys(properties).filter((k) => !optional.includes(k))
});
/** An object whose properties are all optional: a change that names only what it changes. */
export const patch = (properties: Record<string, Schema>, description?: string): Schema => ({
  ...obj(properties, Object.keys(properties), description), minProperties: 1
});

/** The keywords `problem` reads. `description` and `format` say something to a reader and are not checked. */
export const KEYWORDS = new Set([
  '$ref', 'type', 'enum', 'const', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'items', 'minItems', 'maxItems',
  'uniqueItems', 'properties', 'required', 'minProperties', 'additionalProperties', 'oneOf', 'description', 'format'
]);

const patterns = new Map<string, RegExp>();
const matches = (pattern: string, s: string) => {
  let re = patterns.get(pattern);
  if (!re) patterns.set(pattern, (re = new RegExp(pattern, 'u')));
  return re.test(s);
};

const typeOf = (v: unknown): string =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v;

const A_OR_AN: Record<string, string> = {
  string: 'text', integer: 'a whole number', number: 'a number', boolean: 'true or false', object: 'an object', array: 'a list', null: 'null'
};

/**
 * Why a value does not fit a schema, in words that name the field, or null
 * when it fits. `schemas` holds what `$ref` names. `at` is the field's name
 * so far ('' for the request itself).
 */
export function problem(schema: Schema, value: unknown, schemas: Record<string, Schema>, at = ''): string | null {
  const name = at ? `"${at}"` : 'The request';
  const target = schema['$ref'];
  if (typeof target === 'string') {
    const named = schemas[target.slice(target.lastIndexOf('/') + 1)];
    return named ? problem(named, value, schemas, at) : `${name} names a schema that is not here.`;
  }
  const options = schema['oneOf'] as Schema[] | undefined;
  if (options) {
    const problems = options.map((o) => problem(o, value, schemas, at));
    if (problems.filter((p) => p === null).length === 1) return null;
    // The closest option says most: the one whose problem is deepest in the value.
    const closest = problems.filter((p): p is string => p !== null).sort((a, b) => b.length - a.length)[0];
    return closest ?? `${name} fits more than one of the forms it may take.`;
  }
  const kind = typeOf(value);
  const wanted = schema['type'] === undefined ? null : ([] as unknown[]).concat(schema['type']) as string[];
  if (wanted && !wanted.includes(kind) && !(kind === 'integer' && wanted.includes('number'))) {
    return `${name} must be ${wanted.map((t) => A_OR_AN[t] ?? t).join(' or ')}.`;
  }
  if ('const' in schema && value !== schema['const']) return `${name} must be ${JSON.stringify(schema['const'])}.`;
  const allowed = schema['enum'] as unknown[] | undefined;
  if (allowed && !allowed.includes(value)) return `${name} must be one of ${allowed.filter((a) => a !== null).join(', ')}.`;

  if (typeof value === 'string') {
    const length = [...value].length;
    const min = schema['minLength'] as number | undefined;
    const max = schema['maxLength'] as number | undefined;
    if (min !== undefined && length < min) return min === 1 ? `${name} must not be empty.` : `${name} must be at least ${min} characters.`;
    if (max !== undefined && length > max) return `${name} must be at most ${max} characters.`;
    const pattern = schema['pattern'] as string | undefined;
    if (pattern !== undefined && !matches(pattern, value)) return `${name} is not in the form it must have${schema['description'] ? `: ${String(schema['description'])}` : '.'}`;
  }
  if (typeof value === 'number') {
    const min = schema['minimum'] as number | undefined;
    const max = schema['maximum'] as number | undefined;
    if (min !== undefined && value < min) return `${name} must be at least ${min}.`;
    if (max !== undefined && value > max) return `${name} must be at most ${max}.`;
  }
  if (Array.isArray(value)) {
    const min = schema['minItems'] as number | undefined;
    const max = schema['maxItems'] as number | undefined;
    if (min !== undefined && value.length < min) return min === 1 ? `${name} must not be empty.` : `${name} must have at least ${min} entries.`;
    if (max !== undefined && value.length > max) return `${name} must have at most ${max} entries.`;
    if (schema['uniqueItems'] === true && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) return `${name} must not repeat an entry.`;
    const items = schema['items'] as Schema | undefined;
    if (items) {
      for (const [i, v] of value.entries()) {
        const bad = problem(items, v, schemas, `${at}[${i}]`);
        if (bad) return bad;
      }
    }
  }
  if (kind === 'object') {
    const o = value as Record<string, unknown>;
    const properties = schema['properties'] as Record<string, Schema> | undefined;
    const more = schema['additionalProperties'];
    for (const k of (schema['required'] as string[] | undefined) ?? []) {
      if (o[k] === undefined) return `${at ? `"${at}.${k}"` : `"${k}"`} is required.`;
    }
    const min = schema['minProperties'] as number | undefined;
    if (min !== undefined && Object.keys(o).length < min) return `${name} must say what to change.`;
    for (const [k, v] of Object.entries(o)) {
      const field = at ? `${at}.${k}` : k;
      const known = properties?.[k];
      if (known) {
        const bad = problem(known, v, schemas, field);
        if (bad) return bad;
      } else if (more !== null && typeof more === 'object') {
        const bad = problem(more as Schema, v, schemas, field);
        if (bad) return bad;
      } else if (properties && more !== true) {
        return `"${field}" is not a field of this request.`;
      }
    }
  }
  return null;
}
