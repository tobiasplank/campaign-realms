/**
 * Shared checks for values from outside a module (request bodies, URL parameters,
 * stored JSON), audit fix plan WP-11 / F-A10-10. Parsers build on these and return
 * `null` on anything unexpected ([CODE-2]).
 */

/** A UUID as Postgres prints it (any version, lower or upper case) */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Standard base64 with correct padding, at least one block */
export const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})$/;

export type PlainObject = Record<string, unknown>;

export const isObject = (value: unknown): value is PlainObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** A string of `min` to `max` characters after trimming */
export const isText = (value: unknown, max: number, min = 1): value is string =>
  typeof value === 'string' && value.trim().length >= min && value.length <= max;

/** True when `value` has no keys outside `keys` */
export const hasOnly = (value: PlainObject, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));

/**
 * `value` as an object that holds only the listed keys, or null: not an
 * object, an array, or an unknown key ([SEC-3]: unknown keys are rejected,
 * never dropped). The fields stay `unknown` until their own checks narrow them;
 * keys the value doesn't hold stay absent, so `'key' in result` still works.
 */
export function objectWith<K extends string>(value: unknown, keys: readonly K[]): Partial<Record<K, unknown>> | null {
  if (!isObject(value) || !hasOnly(value, keys)) return null;
  const fields: Partial<Record<K, unknown>> = {};
  for (const key of keys) if (Object.hasOwn(value, key)) fields[key] = value[key];
  return fields;
}

/**
 * A typed value of our own (an interface without an index signature) as a
 * plain record, for helpers that read fields by name. A shallow copy, so no
 * cast is needed; never use it to trust outside data (parse that instead).
 */
export const recordOf = (value: object): PlainObject => Object.fromEntries(Object.entries(value));

/** One of the listed strings */
export const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** `text` with the LIKE wildcards escaped, so `ilike` matches it literally */
export const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * Trims and cuts a text to `max` characters. The cut never ends in whitespace
 * (strict parsers reject that) or in half of a character that takes two places.
 */
export const clip = (text: string, max: number): string =>
  text
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd();
