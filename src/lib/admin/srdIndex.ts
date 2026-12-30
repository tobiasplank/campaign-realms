/**
 * The list of SRD entries for the admin area: what `/api/admin/srd` answers,
 * and the pictures of its entries. Shared by the list and the editor, which
 * loads on its own.
 */
import type { IconName } from '../../components/base/Icon';
import type { SrdIndexEntry } from '../campaignContent/resolve';
import { CONTENT_KINDS, type ContentKind, type LocalizedText, type SrdLocalizedText } from '../srd/content';
import type { SrdName } from '../srd/load';
import { parseSrdImage, type SrdImage } from '../srd/overrides';
import { isObject } from '../validate';

export const KIND_ICONS: Record<ContentKind, IconName> = {
  class: 'shield',
  subclass: 'layers',
  species: 'footprints',
  background: 'scroll-text',
  feat: 'star',
  spell: 'wand',
  item: 'package',
  language: 'globe',
  monster: 'skull',
};

interface OverrideSummary {
  kind: ContentKind;
  slug: string;
  name: boolean;
  description: boolean;
  data: boolean;
  image: SrdImage | null;
}

export interface IndexData {
  entries: SrdIndexEntry[];
  languages: SrdName[];
  overrides: Map<string, OverrideSummary>;
  /** Versions of the painted pictures entries show without an own one */
  painted: Map<string, string>;
}

export const keyOf = (kind: string, slug: string) => `${kind}:${slug}`;

/** Address of an entry's painted picture; null when it has none. Only the console loads them one by one, members get packs ([SEC-1]) */
export function paintedUrl({ painted }: IndexData, kind: ContentKind, slug: string): string | null {
  const version = painted.get(keyOf(kind, slug));
  return version ? `/api/admin/srd?kind=${kind}&slug=${encodeURIComponent(slug)}&painted=${version}` : null;
}

/** Narrows the list answer of /api/admin/srd */
export function parseIndex(body: unknown): IndexData | null {
  if (!isObject(body)) return null;
  const { entries, languages, overrides, painted } = body;
  if (!Array.isArray(entries) || !Array.isArray(languages) || !Array.isArray(overrides) || !Array.isArray(painted)) return null;
  const map = new Map<string, OverrideSummary>();
  for (const item of overrides) {
    if (!isObject(item)) continue;
    const record = item;
    if (!(CONTENT_KINDS as readonly unknown[]).includes(record.kind) || typeof record.slug !== 'string') continue;
    const image = record.image === null ? null : parseSrdImage(record.image);
    map.set(keyOf(String(record.kind), record.slug), {
      kind: record.kind as ContentKind,
      slug: record.slug,
      name: record.name === true,
      description: record.description === true,
      data: record.data === true,
      image,
    });
  }
  const versions = new Map<string, string>();
  for (const item of painted) {
    if (isObject(item) && typeof item.kind === 'string' && typeof item.slug === 'string' && typeof item.version === 'string') versions.set(keyOf(item.kind, item.slug), item.version);
  }
  // Entries and languages come from the server's own loaders (already narrowed there)
  return { entries: entries as SrdIndexEntry[], languages: languages as SrdName[], overrides: map, painted: versions };
}

/** Languages admins edit; English is the SRD's reference language */
export const EDIT_LANGUAGES = ['de', 'en'] as const;
export type EditLanguage = (typeof EDIT_LANGUAGES)[number];

/** Texts per edit language: the original with the override's languages */
export const textsOf = (original: SrdLocalizedText, override: LocalizedText | null): Record<EditLanguage, string> =>
  Object.fromEntries(EDIT_LANGUAGES.map((language) => [language, override?.[language]?.trim() ? override[language] : (original[language] ?? '')])) as Record<EditLanguage, string>;

/** The languages that differ from the original, null when none does. A stored text never lacks English (`private.is_localized_text`): where only another language changed it stays empty, which readers take for the original (`mergeLocalizedText`), so a later SRD text shows */
export function changedTexts(texts: Record<EditLanguage, string>, original: SrdLocalizedText): LocalizedText | null {
  const changed = Object.fromEntries(EDIT_LANGUAGES.filter((language) => texts[language].trim() && texts[language] !== (original[language] ?? '')).map((language) => [language, texts[language]]));
  return Object.keys(changed).length > 0 ? { en: '', ...changed } : null;
}
