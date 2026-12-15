/**
 * Shape checks for JSON the browser gets from our API routes (audit fix plan
 * WP-21, F-A5-11, [CODE-2]). Responses are parsed instead of trusted with
 * `as`: each field the client reads is checked for its type, so a changed or
 * broken response fails loudly in one place instead of deep inside a view.
 *
 * Parsers throw `WireError`; `parseWire` turns that into `null` for callers
 * that follow the `parse*` convention. Objects are strict by default (unknown
 * keys rejected); `looseObject` is for response envelopes, which carry
 * `success` and fields other callers of the same route read.
 */
import { isObject } from '../validate';

export class WireError extends Error {
  constructor(public readonly path: string) {
    super(`unexpected response at ${path || 'root'}`);
    this.name = 'WireError';
  }
}

export type Parser<T> = (value: unknown, path?: string) => T;

const fail = (path: string | undefined): never => {
  throw new WireError(path ?? '');
};

export const str: Parser<string> = (value, path) => (typeof value === 'string' ? value : fail(path));
export const num: Parser<number> = (value, path) => (typeof value === 'number' && Number.isFinite(value) ? value : fail(path));
export const int: Parser<number> = (value, path) => (typeof value === 'number' && Number.isInteger(value) ? value : fail(path));
export const bool: Parser<boolean> = (value, path) => (typeof value === 'boolean' ? value : fail(path));

/** Any JSON value, kept as `unknown` for a later, stricter parser (ciphertext payloads, rules data) */
export const raw: Parser<unknown> = (value) => value;

export const oneOf =
  <T extends string>(list: readonly T[]): Parser<T> =>
  (value, path) =>
    typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : fail(path);

/** A parser from a domain helper that returns null for anything it doesn't accept (`toCampaignRole`, ...) */
export const narrowed =
  <T>(narrow: (value: unknown) => T | null): Parser<T> =>
  (value, path) => {
    const result = narrow(value);
    return result === null ? fail(path) : result;
  };

export const nullable =
  <T>(parser: Parser<T>): Parser<T | null> =>
  (value, path) =>
    value === null ? null : parser(value, path);

export const arr =
  <T>(parser: Parser<T>): Parser<T[]> =>
  (value, path) =>
    Array.isArray(value) ? value.map((item, index) => parser(item, `${path ?? ''}[${index}]`)) : fail(path);

export const record =
  <T>(parser: Parser<T>): Parser<Record<string, T>> =>
  (value, path) => {
    if (!isObject(value)) return fail(path);
    const out: Record<string, T> = {};
    for (const [key, item] of Object.entries(value)) out[key] = parser(item, `${path ?? ''}.*`);
    return out;
  };

type Shape = Record<string, Parser<unknown>>;
type Parsed<S extends Shape> = { [K in keyof S]: ReturnType<S[K]> };
type WithOptional<S extends Shape, O extends Shape> = Parsed<S> & { [K in keyof O]?: ReturnType<O[K]> };

function objectOf<S extends Shape, O extends Shape>(required: S, optional: O | undefined, strict: boolean): Parser<WithOptional<S, O>> {
  return (value, path) => {
    if (!isObject(value)) return fail(path);
    const out: Record<string, unknown> = {};
    for (const [key, parser] of Object.entries(required)) out[key] = parser(value[key], `${path ?? ''}.${key}`);
    for (const [key, parser] of Object.entries(optional ?? {})) {
      if (value[key] !== undefined) out[key] = parser(value[key], `${path ?? ''}.${key}`);
    }
    if (strict) {
      for (const key of Object.keys(value)) if (!(key in required) && !(optional && key in optional)) fail(`${path ?? ''} (unknown key)`);
    }
    // Every key of the result went through its parser above
    return out as WithOptional<S, O>;
  };
}

/** An object with exactly these keys (`optional` may be missing) */
export const obj = <S extends Shape, O extends Shape = Record<never, Parser<unknown>>>(required: S, optional?: O): Parser<WithOptional<S, O>> =>
  objectOf(required, optional, true);

/** An object with at least these keys; other keys are dropped (response envelopes) */
export const looseObject = <S extends Shape, O extends Shape = Record<never, Parser<unknown>>>(required: S, optional?: O): Parser<WithOptional<S, O>> =>
  objectOf(required, optional, false);

/** `parser(value)`, or `null` when the value doesn't fit */
export function parseWire<T>(parser: Parser<T>, value: unknown): T | null {
  try {
    return parser(value);
  } catch (err) {
    if (err instanceof WireError) return null;
    throw err;
  }
}
