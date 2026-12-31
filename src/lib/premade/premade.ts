/**
 * Premade characters (phase 12, plan table row 12): global, plaintext
 * templates of complete level 1 builds from SRD content, stored in
 * `public.premade_characters` and seeded from
 * `src/data/premade/characters.json` (pnpm premade:seed).
 *
 * Choosing a template copies its build, name and story into the character
 * wizard. From then on it is an ordinary character: encrypted in the
 * browser, owned by the player, with no link back to the template.
 */
import type { Json } from '../../types/database.types';
import { portraitArt, type ArtId } from '../art';
import { localize, parseSrdLocalizedText, type SrdLocalizedText } from '../srd/content';
import { LIMITS, parseCharacterBuild, STORY_FIELDS, type StoryField } from '../rules/srd521/parse';
import type { AbilityMethod, CharacterBuild } from '../rules/srd521/types';

/** The painted portrait each template begins with; players change it in the wizard like any other */
const PORTRAITS: Readonly<Record<string, ArtId>> = {
  'goliath-barbarian': 'species-goliath-2',
  'elf-wizard': 'species-elf',
  'dwarf-cleric': 'species-dwarf-3',
  'halfling-rogue': 'species-halfling',
  'dragonborn-paladin': 'species-dragonborn',
  'human-fighter': 'species-human',
};

export const premadePortrait = (slug: string): ArtId | null => (Object.hasOwn(PORTRAITS, slug) ? portraitArt(PORTRAITS[slug]) : null);

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface PremadeCharacter {
  slug: string;
  name: SrdLocalizedText;
  summary: SrdLocalizedText;
  story: Partial<Record<StoryField, SrdLocalizedText>>;
  build: CharacterBuild;
}

export interface PremadeRow {
  slug: string;
  name: Json;
  summary: Json;
  story: Json;
  build: Json;
}

const isObject = (value: unknown): value is Record<string, Json | undefined> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Checks a database row (or a source entry); null if anything is malformed */
export function parsePremade(row: PremadeRow): PremadeCharacter | null {
  if (typeof row.slug !== 'string' || !SLUG.test(row.slug) || row.slug.length > 64) return null;
  const name = parseSrdLocalizedText(row.name);
  const summary = parseSrdLocalizedText(row.summary);
  if (!name || !summary || Object.values(name).some((value) => value.length > LIMITS.name)) return null;
  if (!isObject(row.story)) return null;
  const story: Partial<Record<StoryField, SrdLocalizedText>> = {};
  for (const [field, value] of Object.entries(row.story)) {
    if (!(STORY_FIELDS as readonly string[]).includes(field)) return null;
    const text = parseSrdLocalizedText(value);
    if (!text || Object.values(text).some((entry) => entry.length > LIMITS.storyField)) return null;
    story[field as StoryField] = text;
  }
  const build = parseCharacterBuild(row.build);
  if (!build) return null;
  return { slug: row.slug, name, summary, story, build };
}

/**
 * Ability method for a campaign: templates use the standard array, which
 * costs exactly 27 points, so a campaign that allows only point buy gets the
 * same scores as point buy.
 */
function methodFor(build: CharacterBuild, allowed: readonly AbilityMethod[] | undefined): CharacterBuild {
  if (!build.abilities || !allowed || allowed.includes(build.abilities.method)) return build;
  if (build.abilities.method === 'standard-array' && allowed.includes('point-buy')) {
    return { ...build, abilities: { ...build.abilities, method: 'point-buy' } };
  }
  return build;
}

export interface PremadeDraftValues {
  build: CharacterBuild;
  name: string;
  art?: string;
  story: Record<StoryField, string>;
}

/** Wizard values of a template in the user's language */
export function premadeDraftValues(premade: PremadeCharacter, locale: string, abilityMethods?: readonly AbilityMethod[]): PremadeDraftValues {
  const story = Object.fromEntries(
    STORY_FIELDS.map((field) => [field, premade.story[field] ? localize(premade.story[field], locale) : '']),
  ) as Record<StoryField, string>;
  // A deep copy: the wizard edits the build, the template stays as loaded.
  const build = methodFor(structuredClone(premade.build), abilityMethods);
  const art = premadePortrait(premade.slug);
  return { build, name: localize(premade.name, locale), ...(art ? { art } : {}), story };
}
