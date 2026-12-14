/**
 * The SRD overlay (plan 20261214_plan_content_images_and_srd_editing.md,
 * phase I1): admin changes above the seeded SRD rows, stored in
 * `srd_overrides` and merged on the server whenever SRD content is read.
 * Pure functions; the routes and loaders call them.
 *
 * - name and description: the languages of the override replace the
 *   original's, the others stay;
 * - data: replaces the original's mechanics (the admin editor merges edited
 *   localized strings into the full data before saving, see `mergeEditedData`);
 * - image: added to the entry.
 */
import { parseImageCrops, type ImageCrops } from '../images/crop';
import { CONTENT_KINDS, isSlug, type ContentKind, type SrdData, type SrdLocalizedText } from './content';
import type { LocalizedText } from './content';

/** Crops kept for an SRD image: round avatars, portrait cards and wide cards */
export const SRD_IMAGE_USES = ['avatar', 'portrait', 'card'] as const;
export type SrdImageUse = (typeof SRD_IMAGE_USES)[number];
export const SRD_IMAGE_CREDIT_MAX = 200;
const IMAGE_PATH = /^[a-z0-9-]+\/[a-z0-9-]+\/[0-9a-f-]{36}\.(webp|jpg)$/;

/** An image of an SRD entry in the `srd-images` bucket */
export interface SrdImage {
  path: string;
  width: number;
  height: number;
  crops?: ImageCrops<SrdImageUse>;
  /** Artist and license, shown beside the image */
  credit?: string;
}

export interface SrdOverride {
  kind: ContentKind;
  slug: string;
  name: LocalizedText | null;
  description: LocalizedText | null;
  data: SrdData | null;
  image: SrdImage | null;
  revision: number;
  updatedAt: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Storage path of a new SRD image: `<kind>/<slug>/<uuid>.<ext>` */
export const srdImagePath = (kind: ContentKind, slug: string, id: string, extension: 'webp' | 'jpg') => `${kind}/${slug}/${id}.${extension}`;
export const isSrdImagePath = (value: unknown): value is string => typeof value === 'string' && value.length <= 200 && IMAGE_PATH.test(value);

export function parseSrdImage(value: unknown): SrdImage | null {
  if (!isObject(value)) return null;
  const { path, width, height, crops, credit, ...rest } = value;
  if (Object.keys(rest).length > 0 || !isSrdImagePath(path)) return null;
  if (!Number.isInteger(width) || !Number.isInteger(height) || (width as number) < 1 || (height as number) < 1 || (width as number) > 8192 || (height as number) > 8192) return null;
  if (credit !== undefined && (typeof credit !== 'string' || credit.length > SRD_IMAGE_CREDIT_MAX)) return null;
  const parsedCrops = crops === undefined ? undefined : parseImageCrops(crops, SRD_IMAGE_USES);
  return {
    path,
    width: width as number,
    height: height as number,
    ...(parsedCrops && Object.keys(parsedCrops).length > 0 ? { crops: parsedCrops } : {}),
    ...(typeof credit === 'string' && credit.trim() ? { credit: credit.trim() } : {}),
  };
}

/** Partial localized text of an override: any languages, no English needed */
export function parseOverrideText(value: unknown): LocalizedText | null {
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || !entries.every(([lang, text]) => /^[a-z]{2}$/.test(lang) && typeof text === 'string')) return null;
  return value as LocalizedText;
}

/** Narrows a row of `srd_overrides` (from the database or as the admin API sends it); null when malformed */
export function parseSrdOverride(value: unknown): SrdOverride | null {
  if (!isObject(value)) return null;
  const row = value as { kind?: unknown; slug?: unknown; name?: unknown; description?: unknown; data?: unknown; image?: unknown; revision?: unknown; updated_at?: unknown };
  if (typeof row.kind !== 'string' || !(CONTENT_KINDS as readonly string[]).includes(row.kind) || !isSlug(row.slug)) return null;
  if (!Number.isInteger(row.revision) || (row.revision as number) < 1 || typeof row.updated_at !== 'string') return null;
  if (row.name === undefined || row.description === undefined || row.data === undefined || row.image === undefined) return null;
  const name = row.name === null ? null : parseOverrideText(row.name);
  const description = row.description === null ? null : parseOverrideText(row.description);
  const image = row.image === null ? null : parseSrdImage(row.image);
  if ((row.name !== null && !name) || (row.description !== null && !description) || (row.image !== null && !image)) return null;
  if (row.data !== null && !isObject(row.data)) return null;
  return { kind: row.kind as ContentKind, slug: row.slug, name, description, data: (row.data as SrdData | null) ?? null, image, revision: row.revision as number, updatedAt: row.updated_at };
}

/** Languages of `override` replace those of `original`; empty strings remove nothing */
export function mergeLocalizedText(original: SrdLocalizedText, override: LocalizedText | null): SrdLocalizedText {
  if (!override) return original;
  const merged: Record<string, string> = { ...original };
  for (const [lang, text] of Object.entries(override)) if (text.trim()) merged[lang] = text;
  return merged as SrdLocalizedText;
}

export interface OverlaidEntry {
  name: SrdLocalizedText;
  description: SrdLocalizedText;
  data: SrdData;
  /** Name, description or mechanics differ from the SRD (CC-BY: changes are marked) */
  modified: boolean;
  image: SrdImage | null;
}

/** The entry as readers see it */
export function applySrdOverride(entry: { name: SrdLocalizedText; description: SrdLocalizedText; data: SrdData }, override: SrdOverride | undefined): OverlaidEntry {
  if (!override) return { ...entry, modified: false, image: null };
  const name = mergeLocalizedText(entry.name, override.name);
  const description = mergeLocalizedText(entry.description, override.description);
  const data = override.data ?? entry.data;
  const modified = JSON.stringify(name) !== JSON.stringify(entry.name) || JSON.stringify(description) !== JSON.stringify(entry.description) || JSON.stringify(data) !== JSON.stringify(entry.data);
  return { name, description, data, modified, image: override.image };
}

const isLocalizedObject = (value: unknown): value is Record<string, string> => {
  if (!isObject(value)) return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((key) => /^[a-z]{2}$/.test(key) && typeof value[key] === 'string');
};

/**
 * Edited mechanics merged into the full data: the editor works in one
 * language, so localized strings in `edited` keep the other languages of the
 * same place in `base` (arrays by position, objects by key). Everything else
 * comes from `edited`.
 */
export function mergeEditedData(base: unknown, edited: unknown): unknown {
  if (isLocalizedObject(edited)) return isLocalizedObject(base) ? { ...base, ...edited } : edited;
  if (Array.isArray(edited)) return edited.map((item, index) => mergeEditedData(Array.isArray(base) ? base[index] : undefined, item));
  if (isObject(edited)) return Object.fromEntries(Object.entries(edited).map(([key, value]) => [key, mergeEditedData(isObject(base) ? base[key] : undefined, value)]));
  return edited;
}

/**
 * Whether an override changes the entry's texts or data (not only its
 * image), for lists that don't load the original to compare (audit WP-07, F-A9a-2)
 */
export const overrideChangesEntry = (override: SrdOverride | undefined): boolean => !!override && (override.name !== null || override.description !== null || override.data !== null);

/**
 * List facts of an index row with an override's data winning (audit WP-07,
 * F-A9a-3): spell level and school and challenge rating live in `data` too.
 */
export function overriddenFacts<T extends { level?: number; school?: string; challengeRating?: number }>(facts: T, data: SrdData | null | undefined): T {
  if (!data) return facts;
  const result = { ...facts };
  if (typeof data.level === 'number' && Number.isInteger(data.level)) result.level = data.level;
  if (typeof data.school === 'string' && data.school) result.school = data.school;
  if (typeof data.challengeRating === 'number' && Number.isFinite(data.challengeRating)) result.challengeRating = data.challengeRating;
  return result;
}

/** Overrides by `<kind>:<slug>` */
export type OverrideMap = ReadonlyMap<string, SrdOverride>;
export const overrideKey = (kind: ContentKind, slug: string) => `${kind}:${slug}`;

/** WebP (RIFF....WEBP) or JPEG (FF D8 FF) by content, never by the declared type */
export function imageFormat(bytes: Uint8Array): 'webp' | 'jpg' | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}
