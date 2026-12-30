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
 * Only content the character's player and the DM roles both read counts:
 * 'party' content, and 'selected' content unlocked for parties or single
 * characters (its key goes to the players of those characters). DM-only
 * content never counts, or the review would differ from the wizard.
 */
import { isObject } from '../validate';
import { parseContentRef, type ContentKind } from '../srd/content';
import type { ContentSource, RulesContent } from '../rules/srd521/content';
import type { CharacterBuild, ContentEntry } from '../rules/srd521/types';
import type { CampaignContentKind } from '../../types/database.types';
import type { CharacterOptionRule, RulesetManifest } from './payload';
import { srdKey, type OpenEntry } from './resolve';

/** Campaign content kinds characters can use */
export const CHARACTER_OPTION_KINDS = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item', 'language'] as const satisfies readonly (ContentKind &
  CampaignContentKind)[];
export type CharacterOptionKind = (typeof CHARACTER_OPTION_KINDS)[number];

export const isCharacterOptionKind = (kind: string): kind is CharacterOptionKind => (CHARACTER_OPTION_KINDS as readonly string[]).includes(kind);

/** SRD kinds a campaign can remove from character building */
const REMOVABLE_KINDS: ReadonlySet<string> = new Set(['class', 'subclass', 'species', 'background', 'feat', 'spell', 'language']);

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
    ...(row.payload.ai ? { ai: row.payload.ai } : {}),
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
  const party = new Map(rows.filter((row) => row.visibility === 'party').map((row) => [row.id, row]));
  const unlockable = new Map(rows.filter((row) => row.visibility === 'party' || row.visibility === 'selected').map((row) => [row.id, row]));
  const result: ContentSource[] = [];

  for (const source of srd) {
    const key = source.slug ? srdKey(source.kind, source.slug) : null;
    if (!key) {
      result.push(source);
      continue;
    }
    if (excluded.has(key) && REMOVABLE_KINDS.has(source.kind)) continue;
    const overrideId = manifest.overrides[key];
    const variant = overrideId ? party.get(overrideId) : undefined;
    // A variant the party can't read leaves the original in place
    result.push(variant && variant.kind === source.kind && isCharacterOptionKind(variant.kind) ? { ...toSource(variant, variant.kind, source), slug: source.slug } : source);
  }

  for (const [id, rule] of Object.entries(manifest.characterOptions)) {
    const row = unlockable.get(id);
    const revision = revisions.get(id);
    if (!row || !revision || !isCharacterOptionKind(row.kind) || !ruleApplies(rule, scope)) continue;
    // Variants already stand in for their original
    if (parseContentRef(row.payload.lineageId)?.source === 'srd') continue;
    result.push({
      ...toSource(row, row.kind),
      ref: campaignRef(row, revision),
      lineageId: row.payload.lineageId,
      ...(rule.requiresApproval ? { requiresApproval: true } : {}),
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Unlocking (pure; the caller seals and stores the manifest)
// ---------------------------------------------------------------------------

/** Keys whose references name something the entry works without: spell lists of a class */
const LOOSE_KEYS: ReadonlySet<string> = new Set(['spellList', 'restSwap', 'wearers']);

/** Every campaign reference inside `data`, however deep (grants, options, equipment, gifts) */
function campaignRefsIn(value: unknown, found: Set<string>): void {
  if (typeof value === 'string') {
    const ref = parseContentRef(value);
    if (ref?.source === 'campaign') found.add(ref.contentId);
  } else if (Array.isArray(value)) value.forEach((entry) => campaignRefsIn(entry, found));
  else if (isObject(value)) for (const [key, entry] of Object.entries(value)) if (!LOOSE_KEYS.has(key)) campaignRefsIn(entry, found);
}

/**
 * Campaign content an entry needs to be usable: the class of a subclass, the
 * feats of a background, items among tools and starting equipment, and the
 * spells, languages, items and feats its effects name. Spells and items need
 * nothing (a spell only names the classes that may learn it).
 */
export function contentDependencies(row: Pick<OpenEntry, 'kind' | 'payload'>): string[] {
  if (!['class', 'subclass', 'species', 'background', 'feat'].includes(row.kind)) return [];
  const found = new Set<string>();
  campaignRefsIn(row.payload.data, found);
  return [...found];
}

/** Unlocks content for all characters of the campaign; existing rules stay as they are */
export function unlockForCharacters(manifest: RulesetManifest, ids: readonly string[]): RulesetManifest {
  const characterOptions = { ...manifest.characterOptions };
  for (const id of ids) if (!Object.hasOwn(characterOptions, id)) characterOptions[id] = { scope: 'all' };
  return { ...manifest, characterOptions };
}

/** Sets the unlock rule of entries (and their dependencies); null locks them */
export function setCharacterOption(manifest: RulesetManifest, ids: readonly string[], rule: CharacterOptionRule | null): RulesetManifest {
  const characterOptions = { ...manifest.characterOptions };
  for (const id of ids) {
    if (rule) characterOptions[id] = rule;
    else delete characterOptions[id];
  }
  return { ...manifest, characterOptions };
}

/** A character of the campaign and its player */
export interface CampaignCharacterOwner {
  characterId: string;
  ownerId: string;
}

/**
 * Players who need the key of content unlocked for parties or single
 * characters: the owners of the named characters and of the accepted members
 * of the named parties. DM roles get the key through the DM key.
 */
export function unlockRecipients(
  rule: CharacterOptionRule,
  characters: readonly CampaignCharacterOwner[],
  memberships: readonly { partyId: string; characterId: string; status: string }[],
): Set<string> {
  if (rule.scope === 'all') return new Set();
  const { parties, characters: named } = rule.scope;
  const inScope = new Set(named);
  for (const row of memberships) if (row.status === 'active' && parties.includes(row.partyId)) inScope.add(row.characterId);
  return new Set(characters.filter((character) => inScope.has(character.characterId)).map((character) => character.ownerId));
}

/** The visibility unlocked content needs: 'party' for everyone, 'selected' for parties or characters */
export const unlockVisibility = (rule: CharacterOptionRule): 'party' | 'selected' => (rule.scope === 'all' ? 'party' : 'selected');

/**
 * Campaign content in a build that the DM wants to approve explicitly
 * (`requiresApproval`), for the review. Scans every reference of the build.
 */
export function approvalRequiredPicks(build: CharacterBuild, content: RulesContent): ContentEntry[] {
  const refs = new Set<string>([build.class, ...(build.multiclass ?? []).map((entry) => entry.class), build.background, build.species, ...Object.values(build.choices).flat(), ...build.purchases.map((purchase) => purchase.item)].filter((value): value is string => typeof value === 'string'));
  const found = new Map<string, ContentEntry>();
  for (const ref of refs) {
    if (parseContentRef(ref)?.source !== 'campaign') continue;
    for (const kind of CHARACTER_OPTION_KINDS) {
      const entry = content.get(kind, ref);
      if (entry?.requiresApproval) found.set(entry.ref, entry);
    }
  }
  return [...found.values()];
}

/**
 * Sources for a commoner with class levels (plan section 7.2): commoners are DM
 * content, so every campaign option counts as unlocked, whatever its
 * visibility, and no unlock is stored.
 */
export function commonerContentSources(
  srd: readonly ContentSource[],
  manifest: RulesetManifest,
  rows: readonly OpenEntry[],
  revisions: ReadonlyMap<string, number>,
): ContentSource[] {
  const characterOptions: RulesetManifest['characterOptions'] = {};
  for (const row of rows) {
    // Variants stand in for their SRD original already
    if (isCharacterOptionKind(row.kind) && parseContentRef(row.payload.lineageId)?.source !== 'srd') characterOptions[row.id] = { scope: 'all' };
  }
  const visible = rows.map((row) => ({ ...row, visibility: 'party' as const }));
  return characterContentSources(srd, { ...manifest, characterOptions }, visible, revisions, { characterId: null });
}
