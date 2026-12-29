/**
 * Field-level comparison of content payloads (plan sections 7.6 to 7.8):
 * version history, the catalog's side-by-side view and transferring
 * corrections all work on the same flattened fields.
 *
 * - Localized texts compare per language (`name.de`).
 * - Lists of objects with a `key` (features, traits, entries) align by key,
 *   so inserting a feature doesn't mark every later one as changed.
 * - Other lists align by position; lists of plain values are one field.
 * - The lists of "Only for" (src/lib/items/wearers.ts) are one field each: a
 *   reference and its name belong together.
 */
import { localize } from '../srd/content';
import type { WearerEntry } from '../srd/schema';
import { isObject } from '../validate';

export type FieldPath = string[];

/** A leaf value: plain values, plain lists and empty containers */
export type FieldValue = string | number | boolean | null | readonly (string | number | boolean | null)[] | readonly WearerEntry[] | Record<string, never>;

const isPlain = (value: unknown): value is string | number | boolean | null =>
  value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

/** Segment of a list element: `#<key>` for keyed objects, the position otherwise */
function listSegments(list: readonly unknown[]): string[] {
  const keys = list.map((item) => (isObject(item) && typeof item.key === 'string' ? item.key : null));
  const unique = keys.every((key) => key !== null) && new Set(keys).size === keys.length;
  return unique ? keys.map((key) => `#${key}`) : list.map((_item, index) => String(index));
}

/** A field of "Only for" (`.../wearers/<field>`) */
export const isWearerField = (path: FieldPath): boolean => path.at(-2) === 'wearers';

/** Path (joined with '/') to leaf value; key order of objects doesn't matter */
export function flattenFields(value: unknown, path: FieldPath = [], into = new Map<string, { path: FieldPath; value: FieldValue }>()) {
  const put = (leaf: FieldValue) => into.set(path.join('/'), { path, value: leaf });
  if (isPlain(value)) put(value);
  else if (Array.isArray(value)) {
    if (value.every(isPlain) || isWearerField(path)) put(value as FieldValue);
    else {
      const segments = listSegments(value);
      value.forEach((item, index) => flattenFields(item, [...path, segments[index]], into));
    }
  } else if (isObject(value)) {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined);
    if (keys.length === 0) put({});
    for (const key of keys) flattenFields(value[key], [...path, key], into);
  }
  return into;
}

/** Missing fields, null, empty texts and empty lists all read as "nothing" */
const isEmpty = (value: FieldValue | undefined) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0) || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);

export const sameValue = (a: FieldValue | undefined, b: FieldValue | undefined): boolean => (isEmpty(a) && isEmpty(b)) || JSON.stringify(a) === JSON.stringify(b);

export interface FieldChange {
  path: FieldPath;
  /** undefined: the field doesn't exist on that side */
  before: FieldValue | undefined;
  after: FieldValue | undefined;
}

/** Fields that differ between two values, in the order of `after`, then removed ones */
export function diffFields(before: unknown, after: unknown): FieldChange[] {
  const a = flattenFields(before);
  const b = flattenFields(after);
  const changes: FieldChange[] = [];
  for (const [key, field] of b) {
    const old = a.get(key);
    if (!sameValue(old?.value, field.value)) changes.push({ path: field.path, before: old?.value, after: field.value });
  }
  for (const [key, field] of a) if (!b.has(key) && !isEmpty(field.value)) changes.push({ path: field.path, before: field.value, after: undefined });
  return changes;
}

/** The stored name of an entry of "Only for"; null for anything else */
export const entryName = (item: unknown, lang: string): string | null => (isObject(item) && isObject(item.name) ? localize(textsOf(item.name), lang, ['en']) : null);
const textsOf = (name: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(name).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));

export interface FieldRow {
  path: FieldPath;
  /** One value per compared version; undefined where the field is missing */
  values: (FieldValue | undefined)[];
  differs: boolean;
}

/** Rows for a side-by-side view of several versions */
export function compareFields(versions: readonly unknown[]): FieldRow[] {
  const flat = versions.map((version) => flattenFields(version));
  const order = new Map<string, FieldPath>();
  for (const fields of flat) for (const [key, field] of fields) if (!order.has(key)) order.set(key, field.path);
  return [...order].map(([key, path]) => {
    const values = flat.map((fields) => fields.get(key)?.value);
    return { path, values, differs: values.some((value) => !sameValue(value, values[0])) };
  });
}

/** How many characters "Only for" names, whose ids nobody can read; null for any other field */
export const wearerCount = (value: FieldValue | undefined, path: FieldPath): string | null => (isWearerField(path) && path.at(-1) === 'characters' && Array.isArray(value) ? String(value.length) : null);

/** Display text of a leaf value; `lang` for the names in "Only for" */
export function fieldText(value: FieldValue | undefined, lang: string): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.map((item: unknown) => entryName(item, lang) ?? String(item ?? '')).join(', ');
  if (typeof value === 'object') return '';
  return String(value);
}
