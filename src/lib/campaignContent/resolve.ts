/**
 * Effective content of a campaign (plan section 7.5, phase 10.3):
 * the SRD without removed and overridden entries, plus the campaign's own
 * content. Variants of SRD entries take the place of their original.
 *
 * Everything here works on data the browser has already decrypted; the
 * server never learns which SRD entries a campaign removed or changed.
 * The DM area, the wizard, the rules engine and the catalog share this
 * function, so they always agree on what a campaign contains.
 */
import { parseContentRef, type ContentKind, type LocalizedText } from '../srd/content';
import type { CampaignContentKind, CampaignContentVisibility } from '../../types/database.types';
import type { EntryKind, EntryPayload, RulesetManifest } from './payload';

/** Kinds of the effective content: SRD kinds (creatures count as monsters) and commoners */
export const LIBRARY_KINDS = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item', 'language', 'monster', 'commoner'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

/** Kinds of SRD entries a campaign can remove or override */
export const SRD_LIBRARY_KINDS = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item', 'language', 'monster'] as const satisfies readonly (LibraryKind &
  ContentKind)[];
export type SrdLibraryKind = (typeof SRD_LIBRARY_KINDS)[number];

/** Small facts for lists and filters, without the full data */
export interface EntryFacts {
  /** Spells: 0 for cantrips */
  level?: number;
  school?: string;
  /** Monsters and creatures */
  challengeRating?: number;
  /** Feats and items */
  category?: string;
}

/** An SRD entry as the list needs it (src/lib/srd/load.ts, loadSrdIndex) */
export interface SrdIndexEntry {
  kind: SrdLibraryKind;
  slug: string;
  name: LocalizedText;
  facts: EntryFacts;
  /** A platform admin changed the entry (audit WP-07) */
  modified?: true;
}

/** A decrypted content row of an entry kind */
export interface OpenEntry {
  id: string;
  kind: EntryKind;
  visibility: CampaignContentVisibility;
  payload: EntryPayload;
  updatedAt: string;
}

export type ResolvedSource = 'srd' | 'campaign' | 'variant';

export interface ResolvedEntry {
  /** `srd:<kind>:<slug>` for SRD entries, the content id otherwise */
  key: string;
  kind: LibraryKind;
  source: ResolvedSource;
  name: LocalizedText;
  facts: EntryFacts;
  /** SRD entries and variants: the SRD key the entry stands for */
  srdKey?: string;
  /** Campaign content and variants */
  contentId?: string;
  visibility?: CampaignContentVisibility;
  updatedAt?: string;
  /** Commoners: the DM part that belongs to this profile, if the caller can open it */
  gmContentId?: string;
}

export interface ResolvedContent {
  entries: ResolvedEntry[];
  /** SRD entries the campaign removed, for "restore" */
  removed: SrdIndexEntry[];
  /** Manifest overrides whose variant the caller can't open (deleted, no key or damaged) */
  missingOverrides: string[];
}

export const srdKey = (kind: ContentKind, slug: string): string => `srd:${kind}:${slug}`;

/** Library kind of a campaign content kind; null for notes and the ruleset */
export function libraryKindOf(kind: CampaignContentKind): LibraryKind | null {
  if (kind === 'creature') return 'monster';
  return (LIBRARY_KINDS as readonly string[]).includes(kind) ? (kind as LibraryKind) : null;
}

/** Facts of a campaign entry, read from its (already validated) data */
export function entryFacts(kind: LibraryKind, data: Record<string, unknown>): EntryFacts {
  if (kind === 'spell') return { level: Number(data.level), school: String(data.school) };
  if (kind === 'monster') return { challengeRating: Number(data.challengeRating) };
  return {};
}

export function resolveCampaignContent(srd: readonly SrdIndexEntry[], manifest: RulesetManifest, content: readonly OpenEntry[]): ResolvedContent {
  const excluded = new Set(manifest.excluded);
  const byId = new Map(content.map((entry) => [entry.id, entry]));
  const variantIds = new Set<string>();
  const missingOverrides: string[] = [];
  const entries: ResolvedEntry[] = [];
  const removed: SrdIndexEntry[] = [];

  const toEntry = (row: OpenEntry, kind: LibraryKind, source: ResolvedSource, srdRef?: string): ResolvedEntry => ({
    key: row.id,
    kind,
    source,
    name: row.payload.name,
    facts: entryFacts(kind, row.payload.data),
    contentId: row.id,
    visibility: row.visibility,
    updatedAt: row.updatedAt,
    ...(srdRef ? { srdKey: srdRef } : {}),
  });

  for (const entry of srd) {
    const key = srdKey(entry.kind, entry.slug);
    if (excluded.has(key)) {
      removed.push(entry);
      continue;
    }
    const overrideId = manifest.overrides[key];
    const variant = overrideId ? byId.get(overrideId) : undefined;
    if (variant && libraryKindOf(variant.kind) === entry.kind) {
      variantIds.add(variant.id);
      entries.push(toEntry(variant, entry.kind, 'variant', key));
      continue;
    }
    // Without a readable variant the original stays in use, so a lost key never hides an entry
    if (overrideId) missingOverrides.push(key);
    entries.push({ key, kind: entry.kind, source: 'srd', name: entry.name, facts: entry.facts, srdKey: key });
  }

  // Commoners: the DM part is listed with its profile; without a readable profile it stands alone
  const gmParts = new Map<string, OpenEntry>();
  for (const row of content) {
    if (row.kind === 'commoner' && row.payload.data.part === 'gm' && typeof row.payload.data.profile === 'string') gmParts.set(row.payload.data.profile, row);
  }
  const attached = new Set<string>();
  for (const row of content) {
    if (row.kind !== 'commoner' || row.payload.data.part !== 'profile') continue;
    const gm = gmParts.get(row.id);
    if (gm) attached.add(gm.id);
  }

  for (const row of content) {
    if (variantIds.has(row.id) || attached.has(row.id)) continue;
    const kind = libraryKindOf(row.kind);
    if (!kind) continue;
    const entry = toEntry(row, kind, 'campaign');
    const gm = row.kind === 'commoner' ? gmParts.get(row.id) : undefined;
    entries.push(gm ? { ...entry, gmContentId: gm.id } : entry);
  }

  return { entries, removed, missingOverrides };
}

// ---------------------------------------------------------------------------
// Manifest changes (pure; the caller seals and stores the result)
// ---------------------------------------------------------------------------

/** Removes SRD entries from the campaign; a variant of a removed entry is no longer used */
export function excludeSrdEntries(manifest: RulesetManifest, keys: readonly string[]): RulesetManifest {
  const valid = keys.filter((key) => parseContentRef(key)?.source === 'srd');
  const overrides = Object.fromEntries(Object.entries(manifest.overrides).filter(([key]) => !valid.includes(key)));
  return { ...manifest, excluded: [...new Set([...manifest.excluded, ...valid])], overrides };
}

/** Brings removed SRD entries back */
export function restoreSrdEntries(manifest: RulesetManifest, keys: readonly string[]): RulesetManifest {
  return { ...manifest, excluded: manifest.excluded.filter((key) => !keys.includes(key)) };
}

/** Forgets a campaign content row everywhere in the manifest (after deleting it) */
export function forgetContent(manifest: RulesetManifest, contentId: string): RulesetManifest {
  const overrides = Object.fromEntries(Object.entries(manifest.overrides).filter(([, id]) => id !== contentId));
  const characterOptions = Object.fromEntries(Object.entries(manifest.characterOptions).filter(([id]) => id !== contentId));
  return { ...manifest, overrides, characterOptions };
}

/** Whether a manifest change actually changes anything */
export const manifestEquals = (a: RulesetManifest, b: RulesetManifest): boolean => JSON.stringify(a) === JSON.stringify(b);
