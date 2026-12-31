/**
 * Rules content the engine works with: SRD entries plus campaign content
 * (homebrew) unlocked for the character, all in the same `data` format.
 *
 * Every entry is addressed by its full reference (`srd:class:fighter`,
 * `campaign:<id>@<revision>`). References inside SRD `data` are plain slugs
 * of the same ruleset; `resolve` turns both forms into full references.
 * Campaign references resolve by content id: a build or a subclass that
 * names an older revision finds the current one.
 *
 * Entries are checked with `validateContentData` when the index is built, so
 * the engine can rely on the shapes from schema.ts. Malformed entries (for
 * example broken homebrew) are left out and listed in `rejected`.
 */
import { isSlug, parseContentRef, srdRef, type ContentKind, type LocalizedText } from '../../srd/content.ts';
import { validateContentData } from '../../srd/schema.ts';
import { mapTraining } from './references.ts';
import type { CharacterBuild, ContentEntry } from './types.ts';
import type { AiStage } from '../../campaignContent/aiMark.ts';

/** Input for the index: an SRD row (slug) or campaign content (full reference) */
export interface ContentSource {
  kind: ContentKind;
  /** SRD slug; used when `ref` is missing */
  slug?: string;
  ref?: string;
  name: LocalizedText;
  description?: LocalizedText;
  category?: string;
  /** Campaign content the DM wants to approve explicitly (plan section 7.9) */
  requiresApproval?: boolean;
  /** The campaign disabled it: only those who hold it still use it */
  disabled?: true;
  /** Campaign content: lineage across campaigns and copies (plan section 7.9) */
  lineageId?: string;
  /** SRD entries a platform admin changed: shown with the adaptation note (audit WP-07) */
  modified?: true;
  /** Campaign content the assistant worked on: readers see the AI tag with the content (plan MCP server) */
  ai?: AiStage;
  /** SRD spells on pages without the English text: what the server read from it, parsed by `entryTextFacts` */
  textFacts?: unknown;
  /** SRD entries with a picture, parsed by `entryImage` (srd/entryImage.ts) */
  image?: unknown;
  data: unknown;
}

export interface RulesContent {
  get<K extends ContentKind>(kind: K, value: string | null | undefined): ContentEntry<K> | null;
  /** What can be chosen; `get` also finds disabled entries */
  list<K extends ContentKind>(kind: K): ContentEntry<K>[];
  /** Every entry, disabled ones too: for names and for what counts, never to choose from */
  all<K extends ContentKind>(kind: K): ContentEntry<K>[];
  readonly disabled: readonly ContentEntry[];
  /** Full reference for a slug or reference found in content data */
  resolve(kind: ContentKind, value: string): string | null;
  /** A campaign reference moved to the revision in the index; anything else unchanged */
  current(value: string): string;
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
  /** Campaign entries by content id, for references to older revisions */
  const byContentId = new Map<string, ContentEntry>();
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
      ...(source.requiresApproval ? { requiresApproval: true } : {}),
      ...(source.disabled ? { disabled: true } : {}),
      ...(source.lineageId ? { lineageId: source.lineageId } : {}),
      ...(source.modified ? { modified: true } : {}),
      ...(source.ai ? { ai: source.ai } : {}),
      ...(source.textFacts !== undefined ? { textFacts: source.textFacts } : {}),
      ...(source.image !== undefined ? { image: source.image } : {}),
      data: source.data,
    } as ContentEntry;
    byRef.set(ref, entry);
    const parsed = parseContentRef(ref);
    if (parsed?.source === 'campaign') byContentId.set(parsed.contentId, entry);
    const list = byKind.get(source.kind) ?? [];
    list.push(entry);
    byKind.set(source.kind, list);
  }

  const disabled = [...byRef.values()].filter((entry) => entry.disabled);
  const offered = new Map([...byKind].map(([kind, entries]) => [kind, disabled.some((entry) => entry.kind === kind) ? entries.filter((entry) => !entry.disabled) : entries]));

  /** Full reference, with campaign references moved to the revision in the index */
  const resolve = (kind: ContentKind, value: string): string | null => {
    const ref = resolveRef(kind, value);
    const parsed = ref ? parseContentRef(ref) : null;
    if (parsed?.source !== 'campaign') return ref;
    const current = byContentId.get(parsed.contentId);
    return current && current.kind === kind ? current.ref : ref;
  };

  return {
    get<K extends ContentKind>(kind: K, value: string | null | undefined) {
      if (!value) return null;
      const ref = resolve(kind, value);
      const entry = ref ? byRef.get(ref) : undefined;
      return entry && entry.kind === kind ? (entry as ContentEntry<K>) : null;
    },
    list<K extends ContentKind>(kind: K) {
      return (offered.get(kind) ?? []) as ContentEntry<K>[];
    },
    all<K extends ContentKind>(kind: K) {
      return (byKind.get(kind) ?? []) as ContentEntry<K>[];
    },
    disabled,
    resolve,
    current(value: string) {
      const parsed = parseContentRef(value);
      return parsed?.source === 'campaign' ? (byContentId.get(parsed.contentId)?.ref ?? value) : value;
    },
    rejected,
  };
}

/**
 * The content as a character with this build may choose from it: disabled
 * entries the build already names stay among the options, so they remain
 * valid and can be kept. The same object when it names none.
 */
export function withHeld(content: RulesContent, build: CharacterBuild): RulesContent {
  if (content.disabled.length === 0) return content;
  const stored = JSON.stringify(withCurrentRefs(build, content));
  const held = content.disabled.filter((entry) => stored.includes(`"${entry.ref}"`));
  if (held.length === 0) return content;
  return {
    ...content,
    list<K extends ContentKind>(kind: K) {
      const offered = content.list(kind);
      const more = held.filter((entry): entry is ContentEntry<K> => entry.kind === kind && !offered.some(({ ref }) => ref === entry.ref));
      return more.length > 0 ? [...offered, ...more] : offered;
    },
  };
}

/**
 * The build with every campaign reference moved to the revision in the
 * index, so picks compare equal to the options the engine offers. Returns
 * the same object when nothing changes.
 */
export function withCurrentRefs(build: CharacterBuild, content: RulesContent): CharacterBuild {
  const move = (value: string | null): string | null => (value === null ? null : content.current(value));
  let changed = false;
  const choices: Record<string, string[]> = {};
  for (const [slot, picks] of Object.entries(build.choices)) {
    choices[slot] = picks.map((pick) => {
      const next = content.current(pick);
      if (next !== pick) changed = true;
      return next;
    });
  }
  const purchases = build.purchases.map((purchase) => {
    const item = content.current(purchase.item);
    if (item !== purchase.item) changed = true;
    return item === purchase.item ? purchase : { ...purchase, item };
  });
  const top = { class: move(build.class), background: move(build.background), species: move(build.species) };
  if (top.class !== build.class || top.background !== build.background || top.species !== build.species) changed = true;
  const multiclass = build.multiclass?.map((entry) => {
    const ref = content.current(entry.class);
    if (ref !== entry.class) changed = true;
    return ref === entry.class ? entry : { ...entry, class: ref };
  });
  const levelOrder = build.levelOrder?.map((ref) => {
    const next = content.current(ref);
    if (next !== ref) changed = true;
    return next;
  });
  const training = build.training && mapTraining(build.training, content.current);
  if (JSON.stringify(training) !== JSON.stringify(build.training)) changed = true;
  return changed ? { ...build, ...(training ? { training } : {}), ...top, ...(multiclass ? { multiclass } : {}), ...(levelOrder ? { levelOrder } : {}), choices, purchases } : build;
}
