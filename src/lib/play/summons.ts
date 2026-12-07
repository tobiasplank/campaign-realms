/**
 * Creatures a spell summons (plan sheet tabs, section 6: spells that summon
 * a companion create an entry). The spell is part of the approved sheet, so
 * a summoned creature lives in the play state like hit points: no DM
 * approval, gone when the player dismisses it.
 *
 * Only spells whose creature uses an SRD monster stat block summon here:
 * Find Familiar (a Challenge Rating 0 Beast) and Animate Dead (Skeleton or
 * Zombie). Spells with stat blocks that grow with the spell slot (Find
 * Steed, Giant Insect, Summon Dragon) are rules text for now.
 */
import { parseContentRef } from '../srd/content.ts';
import { isCompanionCreature, isCompanionId, isCompanionName, creatureSlug, newCompanionId } from '../rules/srd521/companions.ts';

export interface Summon {
  /** Stable id, the key of the creature's play state (same space as companion ids) */
  id: string;
  /** Stat block: `srd:monster:<slug>` */
  creature: string;
  name: string;
  /** Slug of the SRD spell that summoned it (`find-familiar`) */
  spell: SummonSpell;
}

export interface SummonRule {
  /** Creatures the spell allows */
  creatures: { type: string; maxCr: number } | { slugs: readonly string[] };
  /** Casting again replaces the creature instead of adding one */
  single: boolean;
  /** The creature may make attacks */
  canAttack: boolean;
}

export const SUMMON_RULES = {
  // SRD 5.2.1, Find Familiar: a Beast of Challenge Rating 0; one familiar at a time; it can't attack
  'find-familiar': { creatures: { type: 'beast', maxCr: 0 }, single: true, canAttack: false },
  // SRD 5.2.1, Animate Dead: a Skeleton (bones) or a Zombie (corpse)
  'animate-dead': { creatures: { slugs: ['skeleton', 'zombie'] }, single: false, canAttack: true },
} as const satisfies Record<string, SummonRule>;

export type SummonSpell = keyof typeof SUMMON_RULES;

export const SUMMON_LIMITS = { count: 10 } as const;

export const isSummonSpell = (value: unknown): value is SummonSpell => typeof value === 'string' && Object.hasOwn(SUMMON_RULES, value);

/** The summon spell a spell reference names (SRD only), or null */
export function summonSpellOf(ref: string): SummonSpell | null {
  const parsed = parseContentRef(ref);
  return parsed?.source === 'srd' && parsed.kind === 'spell' && isSummonSpell(parsed.slug) ? parsed.slug : null;
}

/** Whether a monster from the index fits the spell */
export function summonAllows(spell: SummonSpell, monster: { slug: string; challengeRating: number; creatureType: string | null }): boolean {
  const rule: SummonRule = SUMMON_RULES[spell];
  if ('slugs' in rule.creatures) return rule.creatures.slugs.includes(monster.slug);
  return monster.creatureType === rule.creatures.type && monster.challengeRating <= rule.creatures.maxCr;
}

/** Strict parser of the summon list in the decrypted play state; null when malformed */
export function parseSummons(value: unknown): Summon[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > SUMMON_LIMITS.count) return null;
  const ids = new Set<string>();
  const result: Summon[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
    const record = entry as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length !== 4 || !['id', 'creature', 'name', 'spell'].every((key) => Object.hasOwn(record, key))) return null;
    if (!isCompanionId(record.id) || ids.has(record.id) || !isCompanionCreature(record.creature) || !isCompanionName(record.name) || !isSummonSpell(record.spell)) return null;
    // A single creature per spell where the spell allows only one
    if (SUMMON_RULES[record.spell].single && result.some((summon) => summon.spell === record.spell)) return null;
    ids.add(record.id);
    result.push({ id: record.id, creature: record.creature, name: record.name, spell: record.spell });
  }
  return result;
}

/**
 * The list with a newly summoned creature. A spell that allows one creature
 * replaces the earlier one, keeping its id, so its notes stay. Unchanged
 * when the input is invalid or the list is full.
 */
export function addSummon(list: readonly Summon[], spell: SummonSpell, creature: string, name: string, id: string = newCompanionId()): Summon[] {
  const trimmed = name.trim();
  const slug = creatureSlug(creature);
  if (!slug || !isCompanionName(trimmed) || !isCompanionId(id)) return [...list];
  const rule: SummonRule = SUMMON_RULES[spell];
  if ('slugs' in rule.creatures && !rule.creatures.slugs.includes(slug)) return [...list];
  const earlier = rule.single ? list.find((summon) => summon.spell === spell) : undefined;
  if (earlier) return list.map((summon) => (summon === earlier ? { ...summon, creature, name: trimmed } : summon));
  if (list.length >= SUMMON_LIMITS.count || list.some((summon) => summon.id === id)) return [...list];
  return [...list, { id, creature, name: trimmed, spell }];
}

export function renameSummon(list: readonly Summon[], id: string, name: string): Summon[] {
  const trimmed = name.trim();
  if (!isCompanionName(trimmed)) return [...list];
  return list.map((summon) => (summon.id === id ? { ...summon, name: trimmed } : summon));
}
