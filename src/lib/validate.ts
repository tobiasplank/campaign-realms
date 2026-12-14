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

/** One of the listed strings */
export const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** `text` with the LIKE wildcards escaped, so `ilike` matches it literally */
export const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/** Trims and cuts a text to `max` characters, trimming again so the cut never ends in whitespace (strict parsers reject that) */
export const clip = (text: string, max: number): string => text.trim().slice(0, max).trimEnd();
