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
import type { RestBase } from './parse.ts';
import type { CharacterBuild, ChoiceSlot } from './types.ts';

/** A slot the character may change after a Long Rest */
export interface RestSwap {
  slot: ChoiceSlot;
  /** Picks that may change per Long Rest; null for any number */
  limit: number | null;
  /** Current picks (with the overrides applied) */
  picks: string[];
  /** The picks as the build stores them, also those that take no place now (`ResolvedBuild.placeless`) */
  stored: string[];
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
    const picks = resolved.picks.get(slot.id) ?? [];
    const placeless = resolved.placeless.get(slot.id);
    // A spell that is always prepared anyway is nothing to choose
    const open = placeless ? { ...slot, options: slot.options.filter((value) => !placeless.spells.has(value)) } : slot;
    result.push({ slot: open, limit: rules.get(slot.id) ?? null, picks, stored: placeless?.stored ?? picks });
  }
  for (const { slot } of rest === 'long' ? speciesCantripSlots(resolved, content) : []) {
    const trait = slot.id.split('.')[2];
    const current = speciesCantrip(resolved, content, trait);
    const picks = current ? [current] : [];
    result.push({ slot, limit: 1, picks, stored: picks });
  }
  return result;
}

/** Slots of prepared spells, which the spellbook fills at the table: free places there are up to the player, no open point of the sheet */
export const preparedSpellSlots = (resolved: ResolvedBuild, content: RulesContent): ReadonlySet<string> =>
  new Set(restSwapSlots(resolved, content, 'long').flatMap(({ slot }) => (slot.kind === 'spell' ? [slot.id] : [])));

/**
 * The picks of a slot that count at the table. `override` was chosen at the
 * table when the sheet said `base`; what was edited on the sheet since then
 * came later and wins, pick by pick: what is new there joins, what is gone
 * there goes. Without a place left the picks give way that come from the
 * table alone. An override of a sheet newer than this page has (`sheet`)
 * already knows every edit seen here. One without a base says nothing about
 * edits: it only gains the newest picks where the sheet has more.
 */
export function restPicks({ slot, picks: own, stored }: RestSwap, override: readonly string[], base?: RestBase, sheet?: number): string[] {
  const chosen = [...new Set(override)].filter((value) => slot.options?.includes(value));
  const knows = base?.sheet !== undefined && sheet !== undefined && base.sheet > sheet;
  const added = base && !knows ? own.filter((value) => !base.picks.includes(value)) : [];
  const gone = base && !knows ? base.picks.filter((value) => !stored.includes(value)) : [];
  const picks = [...new Set([...chosen, ...added])].filter((value) => !gone.includes(value));
  const missing = base ? 0 : Math.min(own.length, slot.count) - picks.length;
  if (missing > 0) picks.push(...own.filter((value) => !picks.includes(value)).slice(-missing));
  const tooMany = picks.length - slot.count;
  const yielding = new Set(tooMany > 0 ? picks.filter((value) => !own.includes(value)).slice(-tooMany) : []);
  return picks.filter((value) => !yielding.has(value)).slice(0, slot.count);
}

/**
 * The build with the overrides from the play state applied (`restPicks`).
 * Only slots the rules let change after a rest take an override, and only
 * options of the slot. Places the build leaves free too stay free, or a
 * spell put back would return at once. `bases` and `sheet`: what the sheet
 * said when they were chosen, and the revision of the sheet `build` is from.
 */
export function withRestChoices(
  build: CharacterBuild,
  overrides: Readonly<Record<string, readonly string[]>> | undefined,
  content: RulesContent,
  bases?: Readonly<Record<string, RestBase>>,
  sheet?: number,
): CharacterBuild {
  if (!overrides || Object.keys(overrides).length === 0) return build;
  const resolved = resolveBuild(build, content);
  const choices = { ...build.choices };
  let changed = false;
  for (const swap of restSwapSlots(resolved, content)) {
    const { id } = swap.slot;
    if (!overrides[id]) continue;
    const picks = restPicks(swap, overrides[id], bases?.[id], sheet);
    if (picks.length === 0) continue;
    choices[id] = picks;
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

/** The choices of the play state that differ from the sheet */
export interface TableChoices {
  restChoices?: Readonly<Record<string, readonly string[]>>;
  restBase?: Readonly<Record<string, RestBase>>;
}

/**
 * The build a level up starts from: with the picks that count at the table,
 * so a new level neither offers a spell that is prepared already nor brings
 * one back that was replaced after a rest. The level up stores them with the
 * sheet; what is no slot of the build (the High Elf cantrip) stays with the play state.
 */
export function buildAtTable(build: CharacterBuild, { restChoices, restBase }: TableChoices, content: RulesContent, sheet: number): CharacterBuild {
  const ids = new Set(resolveBuild(build, content).slots.map(({ id }) => id));
  return withRestChoices(build, Object.fromEntries(Object.entries(restChoices ?? {}).filter(([id]) => ids.has(id))), content, restBase, sheet);
}

/** What the sheet says of a slot now, kept with an override of it */
export const restBaseOf = (picks: readonly string[], sheet: number | undefined): RestBase => ({ picks: [...picks], ...(sheet === undefined ? {} : { sheet }) });
