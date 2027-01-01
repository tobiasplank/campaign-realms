/**
 * Swapping picks one for one, as the player sees it after a rest and in
 * "Prepare spells": each place of the slot with what stands there now and
 * what it replaced. Something goes only when something else comes, so there
 * are no half swaps. Pure.
 */
import { blockingSource, SPELL_SLOT_KINDS, type TakenSource } from './sources';
import type { ChoiceSlot, SpellcastingInfo, CharacterSheet } from './types';

export interface SwapPlace {
  /** What stands there now */
  value: string;
  /** What it replaced, null when nothing changed or the place was free */
  before: string | null;
  /** Took a place that was free */
  added: boolean;
}

/** The places of a slot in the order of the start: a pick that is new stands where the one it replaced stood */
export function swapPlaces(start: readonly string[], picks: readonly string[]): SwapPlace[] {
  const gone = new Set(start.filter((value) => !picks.includes(value)));
  const comes = new Map<string, string>();
  const fresh = picks.filter((value) => !start.includes(value));
  // A swap keeps the place in the list, so the same place tells who replaced whom
  for (const value of fresh) {
    const old = start[picks.indexOf(value)];
    if (old !== undefined && gone.delete(old)) comes.set(old, value);
  }
  const loose = fresh.filter((value) => ![...comes.values()].includes(value));
  for (const old of gone) {
    const value = loose.shift();
    if (value !== undefined) comes.set(old, value);
  }
  return [
    ...start.flatMap((old): SwapPlace[] => {
      if (picks.includes(old)) return [{ value: old, before: null, added: false }];
      const value = comes.get(old);
      return value === undefined ? [] : [{ value, before: old, added: false }];
    }),
    ...loose.map((value) => ({ value, before: null, added: true })),
  ];
}

export const replacePick = (picks: readonly string[], remove: string, add: string): string[] => picks.map((value) => (value === remove ? add : value));

/** The picks with one change taken back */
export const takeBack = (picks: readonly string[], { value, before }: SwapPlace): string[] => (before === null ? picks.filter((pick) => pick !== value) : replacePick(picks, value, before));

/** Swaps made since the start; filling a place that was free is none */
export const swapCount = (start: readonly string[], picks: readonly string[]): number => swapPlaces(start, picks).filter(({ before }) => before !== null).length;

/** Whether the rules allow these picks: no more swaps than `limit` since the start (null = any number) */
export const allowsPicks = (start: readonly string[], picks: readonly string[], count: number, limit: number | null): boolean => picks.length <= count && (limit === null || swapCount(start, picks) <= limit);

/**
 * Where the character has `value` from already, so that choosing it in `slot`
 * too would waste the place: another slot that is swapped beside this one
 * (the High Elf cantrip is no slot of the build), always prepared spells, or
 * any other pick of the build.
 */
export function heldBeside(taken: Map<string, TakenSource[]>, slot: ChoiceSlot, value: string, all: readonly { slot: ChoiceSlot; picks: readonly string[] }[]): TakenSource | 'beside' | null {
  const spells = SPELL_SLOT_KINDS.includes(slot.kind);
  if (spells && all.some((other) => other.slot.id !== slot.id && SPELL_SLOT_KINDS.includes(other.slot.kind) && other.picks.includes(value))) return 'beside';
  return blockingSource(taken, slot, value);
}

/** The spell slots of a character when rested: shared ones by level (index 0 = level 1), and the Warlock's, which are all of one level */
export interface SpellSlots {
  shared: readonly number[];
  pact: { count: number; level: number } | null;
  /** Several classes cast with the shared ones: they stand at each class, but are there only once */
  joint: boolean;
  /** Highest level each class may prepare, by its spell slot (`class.spells`): with several classes the slots can go higher */
  highest: Readonly<Record<string, number>>;
}

export const spellSlotsOf = (classes: readonly SpellcastingInfo[]): SpellSlots => ({
  shared: classes.find(({ kind }) => kind === 'prepared')?.spellSlots ?? [],
  pact: classes.find(({ pactSlots }) => pactSlots)?.pactSlots ?? null,
  joint: classes.length > 1 && classes.some(({ spellSlots }) => spellSlots.some((count) => count > 0)),
  highest: Object.fromEntries(classes.map(({ prefix, maxSpellLevel }) => [`${prefix}.spells`, maxSpellLevel])),
});

/** Leveled spells the character can cast without choosing them (class, subclass, feat, species): choosing one would waste the place. Spells of worn items are not among them, they cost charges */
export const alwaysReady = ({ spellcastingClasses, spellGroups }: Pick<CharacterSheet, 'spellcastingClasses' | 'spellGroups'>): ReadonlySet<string> =>
  new Set([...spellcastingClasses.flatMap(({ alwaysPrepared, featureSpells }) => [...alwaysPrepared, ...featureSpells]), ...spellGroups.flatMap(({ spells }) => spells)]);

/** A spell among those a class prepares that is ready without it, through the species or a feat: its place is free for another one */
export const readyAnyway = ({ id }: Pick<ChoiceSlot, 'id'>, value: string, always: ReadonlySet<string>): boolean => id.endsWith('.spells') && always.has(value);

/** Spells by level. `slots`: levels with slots stand there without a spell too, so a gap shows; not above `highest`, where nothing could fill it */
export function byLevel<T extends { level: number }>(options: readonly T[], slots: readonly number[] = [], highest = Infinity): { level: number; options: T[] }[] {
  const levels = new Set([...options.map(({ level }) => level), ...slots.flatMap((count, index) => (count > 0 && index < highest ? [index + 1] : []))]);
  return [...levels].sort((a, b) => a - b).map((level) => ({ level, options: options.filter((option) => option.level === level) }));
}
