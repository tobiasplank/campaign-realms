/**
 * Rules content of a character in a campaign (phase 10.5b): the SRD as the
 * campaign changed it, plus the campaign content the DM unlocked.
 *
 * - SRD entries the campaign removed are left out (character options and
 *   spells; items stay, because class and background equipment names them).
 * - A variant takes its original's place under the SRD reference, so builds
 *   keep naming `srd:<kind>:<slug>`.
 * - Unlocked campaign content joins as `campaign:<id>@<revision>`.
 *
 * Only content the whole party can read counts: players, DMs and the
 * review must see the same options, or the rules check would differ
 * between them.
 */
import { parseContentRef, type ContentKind } from '../srd/content';
import type { ContentSource } from '../rules/srd521/content';
import type { CampaignContentKind } from '../../types/database.types';
import type { CharacterOptionRule, RulesetManifest } from './payload';
import { srdKey, type OpenEntry } from './resolve';

/** Campaign content kinds characters can use */
export const CHARACTER_OPTION_KINDS = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item'] as const satisfies readonly (ContentKind &
  CampaignContentKind)[];
export type CharacterOptionKind = (typeof CHARACTER_OPTION_KINDS)[number];

export const isCharacterOptionKind = (kind: string): kind is CharacterOptionKind => (CHARACTER_OPTION_KINDS as readonly string[]).includes(kind);

/** SRD kinds a campaign can remove from character building */
const REMOVABLE_KINDS: ReadonlySet<string> = new Set(['class', 'subclass', 'species', 'background', 'feat', 'spell']);

/** Whom an unlock applies to */
export interface CharacterScope {
  characterId: string | null;
  partyIds?: readonly string[];
}

export function ruleApplies(rule: CharacterOptionRule, scope: CharacterScope): boolean {
  if (rule.scope === 'all') return true;
  if (scope.characterId && rule.scope.characters.includes(scope.characterId)) return true;
  return (scope.partyIds ?? []).some((party) => rule.scope !== 'all' && rule.scope.parties.includes(party));
}

const campaignRef = (row: Pick<OpenEntry, 'id'>, revision: number): string => `campaign:${row.id}@${revision}`;

/** A campaign row as a rules content source */
function toSource(row: OpenEntry, kind: CharacterOptionKind, original?: ContentSource): Omit<ContentSource, 'ref' | 'slug'> {
  const data = row.payload.data;
  const category = typeof data.category === 'string' ? data.category : original?.category;
  return {
    kind,
    name: row.payload.name,
    description: row.payload.description,
    ...(category ? { category } : {}),
    data,
  };
}

/**
 * Sources for `createRulesContent`. `revisions` maps content ids to their
 * current revision (from the content handles).
 */
export function characterContentSources(
  srd: readonly ContentSource[],
  manifest: RulesetManifest,
  rows: readonly OpenEntry[],
  revisions: ReadonlyMap<string, number>,
  scope: CharacterScope,
): ContentSource[] {
  const excluded = new Set(manifest.excluded);
  const readable = new Map(rows.filter((row) => row.visibility === 'party').map((row) => [row.id, row]));
  const result: ContentSource[] = [];

  for (const source of srd) {
    const key = source.slug ? srdKey(source.kind, source.slug) : null;
    if (!key) {
      result.push(source);
      continue;
    }
    if (excluded.has(key) && REMOVABLE_KINDS.has(source.kind)) continue;
    const overrideId = manifest.overrides[key];
    const variant = overrideId ? readable.get(overrideId) : undefined;
    // A variant the party can't read leaves the original in place
    result.push(variant && variant.kind === source.kind && isCharacterOptionKind(variant.kind) ? { ...toSource(variant, variant.kind, source), slug: source.slug } : source);
  }

  for (const [id, rule] of Object.entries(manifest.characterOptions)) {
    const row = readable.get(id);
    const revision = revisions.get(id);
    if (!row || !revision || !isCharacterOptionKind(row.kind) || !ruleApplies(rule, scope)) continue;
    // Variants already stand in for their original
    if (parseContentRef(row.payload.lineageId)?.source === 'srd') continue;
    result.push({ ...toSource(row, row.kind), ref: campaignRef(row, revision) });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Unlocking (pure; the caller seals and stores the manifest)
// ---------------------------------------------------------------------------

/** Campaign content an entry needs to be usable: the class of a subclass, the origin feat of a background */
export function contentDependencies(row: Pick<OpenEntry, 'kind' | 'payload'>): string[] {
  const data = row.payload.data;
  const refs: unknown[] = [];
  if (row.kind === 'subclass') refs.push(data.class);
  if (row.kind === 'background' && typeof data.feat === 'object' && data.feat !== null) refs.push((data.feat as { feat?: unknown }).feat);
  return refs.flatMap((value) => {
    const ref = parseContentRef(value);
    return ref?.source === 'campaign' ? [ref.contentId] : [];
  });
}

/** Unlocks content for all characters of the campaign; existing rules stay as they are */
export function unlockForCharacters(manifest: RulesetManifest, ids: readonly string[]): RulesetManifest {
  const characterOptions = { ...manifest.characterOptions };
  for (const id of ids) if (!Object.hasOwn(characterOptions, id)) characterOptions[id] = { scope: 'all' };
  return { ...manifest, characterOptions };
}

export function lockForCharacters(manifest: RulesetManifest, id: string): RulesetManifest {
  return { ...manifest, characterOptions: Object.fromEntries(Object.entries(manifest.characterOptions).filter(([key]) => key !== id)) };
}
