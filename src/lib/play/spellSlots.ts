/**
 * Spell slots at the table: which slots can cast a spell, casting with one,
 * and the shape of a slot level on the character page (one corner per slot,
 * a circle for one or two slots).
 */
import { setSpentPact, setSpentSlots, setSpentUses, type CharacterPlayState, type PlayLimits } from './state.ts';

/** A way to cast a spell: a spell slot, a Pact Magic slot, or a cast without a slot (a feature, feat or species) */
export type SlotOption =
  | { kind: 'slot'; level: number; left: number }
  | { kind: 'pact'; level: number; left: number }
  | { kind: 'free'; key: string; left: number; level: number };

/**
 * Every way to cast a spell of the given level, spent ones included (left 0),
 * so the sheet can grey them out and the caster picks the level: the cast
 * without a spell slot first, then slots lowest level first; Pact Magic slots
 * after regular slots of the same level. Cantrips (level 0) need nothing.
 */
export function slotChoices(state: CharacterPlayState, limits: PlayLimits, spellLevel: number, spell?: string): SlotOption[] {
  if (spellLevel < 1) return [];
  const options: SlotOption[] = [];
  const free = spell ? limits.freeCasts.find((cast) => cast.spell === spell) : undefined;
  if (free) {
    // A class counter can be lower than the free casts the sheet names (a later level); the counter's own limit counts
    const max = limits.uses.find((use) => use.key === free.key)?.max ?? free.max;
    if (max > 0) options.push({ kind: 'free', key: free.key, left: Math.max(0, max - (state.spentUses[free.key] ?? 0)), level: spellLevel });
  }
  const slots: SlotOption[] = [];
  limits.slots.forEach((count, index) => {
    const level = index + 1;
    if (level >= spellLevel && count > 0) slots.push({ kind: 'slot', level, left: Math.max(0, count - (state.spentSlots[index] ?? 0)) });
  });
  const pact = limits.pact;
  if (pact && pact.level >= spellLevel && pact.count > 0) {
    slots.push({ kind: 'pact', level: pact.level, left: Math.max(0, pact.count - state.spentPact) });
  }
  slots.sort((a, b) => a.level - b.level || (a.kind === 'slot' ? -1 : 1));
  return [...options, ...slots];
}

/** Ways to cast a spell of the given level that have at least one use left (order of `slotChoices`) */
export function slotOptions(state: CharacterPlayState, limits: PlayLimits, spellLevel: number, spell?: string): SlotOption[] {
  return slotChoices(state, limits, spellLevel, spell).filter((option) => option.left > 0);
}

/** The state after spending one slot or one cast without a slot */
export function castWithSlot(state: CharacterPlayState, limits: PlayLimits, option: SlotOption): CharacterPlayState {
  if (option.kind === 'free') return setSpentUses(state, limits, option.key, (state.spentUses[option.key] ?? 0) + 1);
  if (option.kind === 'pact') return setSpentPact(state, limits, state.spentPact + 1);
  return setSpentSlots(state, limits, option.level, (state.spentSlots[option.level - 1] ?? 0) + 1);
}
