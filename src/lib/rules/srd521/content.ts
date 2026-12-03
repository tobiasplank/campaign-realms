/**
 * Rules content the engine works with: SRD entries plus campaign content
 * (homebrew) unlocked for the character, all in the same `data` format.
 *
 * Every entry is addressed by its full reference (`srd:class:fighter`,
 * `campaign:<id>@<revision>`). References inside SRD `data` are plain slugs
 * of the same ruleset; `resolve` turns both forms into full references.
 *
 * Entries are checked with `validateContentData` when the index is built, so
 * the engine can rely on the shapes from schema.ts. Malformed entries (for
 * example broken homebrew) are left out and listed in `rejected`.
 */
import { isSlug, parseContentRef, srdRef, type ContentKind, type LocalizedText } from '../../srd/content.ts';
import { validateContentData } from '../../srd/schema.ts';
import type { ContentEntry } from './types.ts';

/** Input for the index: an SRD row (slug) or campaign content (full reference) */
export interface ContentSource {
  kind: ContentKind;
  /** SRD slug; used when `ref` is missing */
  slug?: string;
  ref?: string;
  name: LocalizedText;
  description?: LocalizedText;
  category?: string;
  data: unknown;
}

export interface RulesContent {
  get<K extends ContentKind>(kind: K, value: string | null | undefined): ContentEntry<K> | null;
  list<K extends ContentKind>(kind: K): ContentEntry<K>[];
  /** Full reference for a slug or reference found in content data */
  resolve(kind: ContentKind, value: string): string | null;
  readonly rejected: { ref: string; problems: string[] }[];
}

/** Full reference for a value from content data or a build: a reference stays, a slug becomes an SRD reference. */
export function resolveRef(kind: ContentKind, value: string): string | null {
  const ref = parseContentRef(value);
  if (ref) return ref.source === 'srd' && ref.kind !== kind ? null : value;
  return isSlug(value) ? srdRef(kind, value) : null;
}

/** Short key of a reference for choice slot ids: the slug or the content id */
export function refKey(ref: string): string {
  const parsed = parseContentRef(ref);
  if (!parsed) return ref;
  return parsed.source === 'srd' ? parsed.slug : parsed.contentId;
}

export function createRulesContent(sources: Iterable<ContentSource>): RulesContent {
  const byRef = new Map<string, ContentEntry>();
  const byKind = new Map<ContentKind, ContentEntry[]>();
  const rejected: { ref: string; problems: string[] }[] = [];

  for (const source of sources) {
    const ref = source.ref ?? (source.slug && isSlug(source.slug) ? srdRef(source.kind, source.slug) : null);
    if (!ref || !parseContentRef(ref)) {
      rejected.push({ ref: String(source.ref ?? source.slug), problems: ['invalid reference'] });
      continue;
    }
    // Texts are not required in a particular language; campaign content may be in any language.
    const problems = validateContentData(source.kind, source.data, []);
    if (problems.length > 0) {
      rejected.push({ ref, problems });
      continue;
    }
    const entry = {
      ref,
      kind: source.kind,
      name: source.name,
      description: source.description ?? {},
      ...(source.category ? { category: source.category } : {}),
      data: source.data,
    } as ContentEntry;
    byRef.set(ref, entry);
    const list = byKind.get(source.kind) ?? [];
    list.push(entry);
    byKind.set(source.kind, list);
  }

  return {
    get<K extends ContentKind>(kind: K, value: string | null | undefined) {
      if (!value) return null;
      const ref = resolveRef(kind, value);
      const entry = ref ? byRef.get(ref) : undefined;
      return entry && entry.kind === kind ? (entry as ContentEntry<K>) : null;
    },
    list<K extends ContentKind>(kind: K) {
      return (byKind.get(kind) ?? []) as ContentEntry<K>[];
    },
    resolve: resolveRef,
    rejected,
  };
}
