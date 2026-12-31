/**
 * Choices the rules let a character change whenever it finishes a Long Rest
 * (SRD 5.2.1): prepared spells of Clerics, Druids and Wizards (any), of
 * Paladins and Rangers (one), one Wizard cantrip, Weapon Mastery, the land
 * of the Circle of the Land, the High Elf cantrip, and the option of a
 * homebrew species trait marked `restOptions`. After a Short Rest:
 * one prepared Wizard spell from level 5 (Memorize Spell).
 *
 * Such a change needs no DM approval: it is stored in the play state as an
 * override of the build's picks (`restChoices`), and the sheet at the table
 * is derived from the build with the overrides applied. The approved build
 * stays as it is.
 */
import type { RulesContent } from './content.ts';
import { resolveBuild, spellRefs, type ResolvedBuild } from './choices.ts';
import { subclassFeaturePrefix } from './multiclass.ts';
import type { RestKind, RestSwapRule } from '../../srd/schema.ts';
import type { CharacterBuild, ChoiceSlot } from './types.ts';

/** A slot the character may change after a Long Rest */
export interface RestSwap {
  slot: ChoiceSlot;
  /** Picks that may change per Long Rest; null for any number */
  limit: number | null;
  /** Current picks (with the overrides applied) */
  picks: string[];
}

/** Id of the High Elf cantrip override: `species.option.<trait>.cantrip` */
export const speciesCantripId = (trait: string): string => `species.option.${trait}.cantrip`;

/**
 * Species cantrips that may be replaced after a Long Rest: the picked
 * species option's spell with `restSwap`, as a slot of its own (it never
 * appears among the build's slots).
 */
function speciesCantripSlots(resolved: ResolvedBuild, content: RulesContent): { slot: ChoiceSlot; fallback: string }[] {
  const species = resolved.species;
  if (!species) return [];
  const result: { slot: ChoiceSlot; fallback: string }[] = [];
  for (const [trait, options] of Object.entries(species.data.options ?? {})) {
    const key = resolved.picks.get(`species.option.${trait}`)?.[0];
    const option = options.find((candidate) => candidate.key === key);
    for (const entry of option?.spells ?? []) {
      if (!entry.restSwap || entry.level > resolved.build.level) continue;
      const fallback = content.resolve('spell', entry.spell);
      if (!fallback) continue;
      result.push({
        slot: {
          id: speciesCantripId(trait),
          kind: 'cantrip',
          count: 1,
          options: spellRefs(content, entry.restSwap, 0, 0),
          source: 'species',
          label: option!.name,
          spellList: entry.restSwap,
          spellLevel: 0,
        },
        fallback,
      });
      break;
    }
  }
  return result;
}

/** The replacement of a species cantrip, if the override names a valid one */
export function speciesCantrip(resolved: ResolvedBuild, content: RulesContent, trait: string): string | null {
  const found = speciesCantripSlots(resolved, content).find((entry) => entry.slot.id === speciesCantripId(trait));
  if (!found) return null;
  const value = resolved.build.choices[found.slot.id]?.[0];
  return value && found.slot.options?.includes(value) ? value : found.fallback;
}

/**
 * Rules of the classes and subclasses for a rest, by slot id: the limit per
 * rest (null = any). Rules for a higher class level don't count yet.
 */
function restSwapRules(resolved: ResolvedBuild, rest: RestKind): Map<string, number | null> {
  const rules = new Map<string, number | null>();
  const add = (prefix: string, list: readonly RestSwapRule[] | undefined, level: number) => {
    for (const rule of list ?? []) {
      if ((rule.rest ?? 'long') !== rest || (rule.level ?? 1) > level) continue;
      rules.set(`${prefix}.${rule.slot}`, rule.count ?? null);
    }
  };
  for (const cls of resolved.classes) {
    add(cls.prefix, cls.entry.data.restSwaps, cls.level);
    add(subclassFeaturePrefix(cls.prefix), cls.subclass?.data.restSwaps, cls.level);
  }
  // Homebrew species traits whose option changes after a Long Rest (plan 20261215_plan_homebrew_mechanics_and_reserve.md, D)
  if (rest === 'long') for (const trait of resolved.species?.data.restOptions ?? []) rules.set(`species.option.${trait}`, 1);
  return rules;
}

/**
 * The slots the character may change after a rest, with their current
 * picks. Without `rest`, every slot any rest may change (the overrides of
 * the play state apply to all of them).
 */
export function restSwapSlots(resolved: ResolvedBuild, content: RulesContent, rest?: RestKind): RestSwap[] {
  if (!rest) {
    const long = restSwapSlots(resolved, content, 'long');
    return [...long, ...restSwapSlots(resolved, content, 'short').filter((swap) => !long.some((other) => other.slot.id === swap.slot.id))];
  }
  const rules = restSwapRules(resolved, rest);
  const result: RestSwap[] = [];
  for (const slot of resolved.slots) {
    if (!rules.has(slot.id) || !slot.options || slot.options.length === 0) continue;
    result.push({ slot, limit: rules.get(slot.id) ?? null, picks: resolved.picks.get(slot.id) ?? [] });
  }
  for (const { slot } of rest === 'long' ? speciesCantripSlots(resolved, content) : []) {
    const trait = slot.id.split('.')[2];
    const current = speciesCantrip(resolved, content, trait);
    result.push({ slot, limit: 1, picks: current ? [current] : [] });
  }
  return result;
}

/** Slots of prepared spells, which the spellbook fills at the table: free places there are up to the player, no open point of the sheet */
export const preparedSpellSlots = (resolved: ResolvedBuild, content: RulesContent): ReadonlySet<string> =>
  new Set(restSwapSlots(resolved, content, 'long').flatMap(({ slot }) => (slot.kind === 'spell' ? [slot.id] : [])));

/**
 * The build with the overrides from the play state applied. Only slots the
 * rules let change after a Long Rest take an override, and only options of
 * the slot. When the build has more picks than the override (a new level
 * brought one), the newest picks of the build join it, so a level up never
 * leaves the slot short; places the build leaves free too stay free, or a
 * spell put back would return at once.
 */
export function withRestChoices(build: CharacterBuild, overrides: Readonly<Record<string, readonly string[]>> | undefined, content: RulesContent): CharacterBuild {
  if (!overrides || Object.keys(overrides).length === 0) return build;
  const resolved = resolveBuild(build, content);
  const choices = { ...build.choices };
  let changed = false;
  for (const { slot } of restSwapSlots(resolved, content)) {
    const override = overrides[slot.id];
    if (!override) continue;
    const valid = [...new Set(override)].filter((value) => slot.options?.includes(value));
    const own = slot.source === 'species' ? [] : (resolved.picks.get(slot.id) ?? []);
    const missing = Math.min(own.length, slot.count) - valid.length;
    const merged = [...valid, ...(missing > 0 ? own.filter((value) => !valid.includes(value)).slice(-missing) : [])].slice(0, slot.count);
    if (merged.length === 0) continue;
    choices[slot.id] = merged;
    changed = true;
  }
  return changed ? { ...build, choices } : build;
}

/**
 * Picks of `after` that `before` didn't have: the changes one Long Rest made.
 * The first ones fill the places that were free before (`count` places in
 * all), which replaces nothing.
 */
export const restChanges = (before: readonly string[], after: readonly string[], count = before.length): number =>
  Math.max(0, after.filter((value) => !before.includes(value)).length - Math.max(0, count - before.length));

/**
 * The picks to store while a slot is short: a place left free keeps one of
 * the `previous` picks, so nothing chosen so far is lost when the player
 * stops here
 */
export function filledPicks(picks: readonly string[], previous: readonly string[], count: number): string[] {
  const full = Math.max(picks.length, Math.min(count, previous.length));
  return [...new Set([...picks, ...previous])].slice(0, full);
}

/** Whether two lists hold the same picks, in any order */
const samePicks = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((value) => b.includes(value));

/** The picks of each slot at the rest: the changes of this rest count against them */
export const picksAtRest = (swaps: readonly RestSwap[]): ReadonlyMap<string, string[]> => new Map(swaps.map(({ slot, picks }) => [slot.id, picks]));

/** Whether this rest changed anything that can be taken back: changes of earlier rests don't count, nor what was changed there and back */
export const changedAtRest = (atRest: ReadonlyMap<string, readonly string[]>, swaps: readonly RestSwap[]): boolean => swaps.some(({ slot, picks }) => !samePicks(atRest.get(slot.id) ?? [], picks));

/** Picks of a slot with a free place, and what counts meanwhile (`filledPicks`) */
export interface PickDraft {
  picks: string[];
  stored: string[];
}

/**
 * The picks of a draft while what it stored still counts. Once other picks
 * count (changed in another view, on another device or by a DM role) the
 * draft is over: going on with it would overwrite them.
 */
export const draftPicks = (draft: PickDraft | undefined, current: readonly string[]): string[] | null => (draft && samePicks(draft.stored, current) ? draft.picks : null);

/**
 * What fills the free places of a slot: the picks that count now, or with a
 * limit per rest first those from before it, so filling never adds a change
 */
export const picksToKeep = (current: readonly string[], before: readonly string[], limit: number | null): string[] =>
  limit === null ? [...current] : [...new Set([...current.filter((value) => before.includes(value)), ...before])];

/**
 * The override to store for a slot: null when the picks equal the build's
 * own picks (the play state stores nothing for unchanged slots)
 */
export function restOverride(base: readonly string[], picks: readonly string[]): string[] | null {
  return samePicks(base, picks) ? null : [...picks];
}
