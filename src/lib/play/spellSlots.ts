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
 * Ways to cast a spell of the given level, the cast without a spell slot
 * first (when the spell has one with uses left), then slots with at least
 * one left, lowest level first; Pact Magic slots after regular slots of the
 * same level. Cantrips (level 0) need nothing.
 */
export function slotOptions(state: CharacterPlayState, limits: PlayLimits, spellLevel: number, spell?: string): SlotOption[] {
  if (spellLevel < 1) return [];
  const options: SlotOption[] = [];
  const free = spell ? limits.freeCasts.find((cast) => cast.spell === spell) : undefined;
  if (free) {
    // A class counter can be lower than the free casts the sheet names (a later level); the counter's own limit counts
    const max = limits.uses.find((use) => use.key === free.key)?.max ?? free.max;
    const left = max - (state.spentUses[free.key] ?? 0);
    if (left > 0) options.push({ kind: 'free', key: free.key, left, level: spellLevel });
  }
  const slots: SlotOption[] = [];
  limits.slots.forEach((count, index) => {
    const level = index + 1;
    const left = count - (state.spentSlots[index] ?? 0);
    if (level >= spellLevel && left > 0) slots.push({ kind: 'slot', level, left });
  });
  const pact = limits.pact;
  if (pact && pact.level >= spellLevel && pact.count - state.spentPact > 0) {
    slots.push({ kind: 'pact', level: pact.level, left: pact.count - state.spentPact });
  }
  slots.sort((a, b) => a.level - b.level || (a.kind === 'slot' ? -1 : 1));
  return [...options, ...slots];
}

/** The state after spending one slot or one cast without a slot */
export function castWithSlot(state: CharacterPlayState, limits: PlayLimits, option: SlotOption): CharacterPlayState {
  if (option.kind === 'free') return setSpentUses(state, limits, option.key, (state.spentUses[option.key] ?? 0) + 1);
  if (option.kind === 'pact') return setSpentPact(state, limits, state.spentPact + 1);
  return setSpentSlots(state, limits, option.level, (state.spentSlots[option.level - 1] ?? 0) + 1);
}

/** Corners of the shape of a slot level: 0 (circle) for one or two slots, else one per slot, at most 12 */
export function slotShapeCorners(count: number): number {
  return count < 3 ? 0 : Math.min(count, 12);
}

export interface SlotShape {
  /** clip-path of the shape */
  outer: string;
  /** clip-path of the face inside the frame */
  inner: string;
  /** Center of the shape in its box, in percent */
  center: { x: number; y: number };
  /** Direction of the first corner in degrees, clockwise from the top, for conic gradients */
  from: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Geometry of a slot level's shape in a square box (all values in percent of
 * the box). Polygons are regular, stand on a flat side and fill the box as
 * far as they can; the frame keeps the same width on every side. Every side
 * spans the same angle from the center, so a conic gradient starting at the
 * first corner (`from`) fills one side per slot.
 */
export function slotShape(count: number, frame = 6): SlotShape {
  const corners = slotShapeCorners(count);
  if (corners === 0) {
    return { outer: 'circle(50% at 50% 50%)', inner: `circle(${50 - frame}% at 50% 50%)`, center: { x: 50, y: 50 }, from: 0 };
  }
  // Odd polygons stand on a side with a corner at the top; even ones turn by half a side
  const start = -Math.PI / 2 + (corners % 2 === 0 ? Math.PI / corners : 0);
  const angles = Array.from({ length: corners }, (_, index) => start + (index * 2 * Math.PI) / corners);
  const xs = angles.map(Math.cos);
  const ys = angles.map(Math.sin);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  const radius = 100 / Math.max(width, height);
  const x = 50 - ((Math.max(...xs) + Math.min(...xs)) / 2) * radius;
  const y = 50 - ((Math.max(...ys) + Math.min(...ys)) / 2) * radius;
  const polygon = (r: number) => `polygon(${angles.map((angle) => `${round(x + r * Math.cos(angle))}% ${round(y + r * Math.sin(angle))}%`).join(', ')})`;
  return {
    outer: polygon(radius),
    inner: polygon(radius - frame / Math.cos(Math.PI / corners)),
    center: { x: round(x), y: round(y) },
    from: round(((start + Math.PI / 2) * 180) / Math.PI),
  };
}
