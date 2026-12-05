/**
 * Differences between two character sheets (plan section 6.5): what a DM
 * sees when a character changed since the last approval. Pure data; the UI
 * turns references and keys into display texts.
 */
import { ABILITIES, type Ability } from '../../srd/schema.ts';
import type { AbilityMethod, Alignment, CharacterBuild } from './types.ts';
import type { CharacterSheetSection } from './parse.ts';

export type SheetChange =
  | { field: 'level'; before: number; after: number }
  | { field: 'class' | 'background' | 'species'; before: string | null; after: string | null }
  /** Level of a further class; 0 when the class was added or removed */
  | { field: 'multiclass'; class: string; before: number; after: number }
  | { field: 'abilityMethod'; before: AbilityMethod | null; after: AbilityMethod | null }
  | { field: 'ability'; ability: Ability; before: number | null; after: number | null }
  | { field: 'backgroundBonus'; ability: Ability; before: number; after: number }
  | { field: 'choice'; slot: string; added: string[]; removed: string[] }
  | { field: 'hitPoints'; before: number[]; after: number[] }
  | { field: 'alignment'; before: Alignment | null; after: Alignment | null }
  | { field: 'purchase'; item: string; before: number; after: number }
  | { field: 'notes' };

const sameList = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((value, index) => value === b[index]);

function quantities(build: CharacterBuild): Map<string, number> {
  const result = new Map<string, number>();
  for (const purchase of build.purchases) result.set(purchase.item, (result.get(purchase.item) ?? 0) + purchase.quantity);
  return result;
}

/** Removed or added picks per slot; repeated picks count separately */
function pickDelta(before: readonly string[], after: readonly string[]): { added: string[]; removed: string[] } {
  const remaining = [...before];
  const added: string[] = [];
  for (const pick of after) {
    const index = remaining.indexOf(pick);
    if (index >= 0) remaining.splice(index, 1);
    else added.push(pick);
  }
  return { added, removed: remaining };
}

export function diffBuilds(before: CharacterBuild, after: CharacterBuild): SheetChange[] {
  const changes: SheetChange[] = [];
  if (before.level !== after.level) changes.push({ field: 'level', before: before.level, after: after.level });
  for (const field of ['class', 'background', 'species'] as const) {
    if (before[field] !== after[field]) changes.push({ field, before: before[field], after: after[field] });
  }

  const levelsBefore = new Map((before.multiclass ?? []).map((entry) => [entry.class, entry.level]));
  const levelsAfter = new Map((after.multiclass ?? []).map((entry) => [entry.class, entry.level]));
  for (const ref of [...new Set([...levelsBefore.keys(), ...levelsAfter.keys()])]) {
    const levelBefore = levelsBefore.get(ref) ?? 0;
    const levelAfter = levelsAfter.get(ref) ?? 0;
    if (levelBefore !== levelAfter) changes.push({ field: 'multiclass', class: ref, before: levelBefore, after: levelAfter });
  }

  const methodBefore = before.abilities?.method ?? null;
  const methodAfter = after.abilities?.method ?? null;
  if (methodBefore !== methodAfter) changes.push({ field: 'abilityMethod', before: methodBefore, after: methodAfter });
  for (const ability of ABILITIES) {
    const scoreBefore = before.abilities?.base[ability] ?? null;
    const scoreAfter = after.abilities?.base[ability] ?? null;
    if (scoreBefore !== scoreAfter) changes.push({ field: 'ability', ability, before: scoreBefore, after: scoreAfter });
  }
  for (const ability of ABILITIES) {
    const bonusBefore = before.backgroundBonus[ability] ?? 0;
    const bonusAfter = after.backgroundBonus[ability] ?? 0;
    if (bonusBefore !== bonusAfter) changes.push({ field: 'backgroundBonus', ability, before: bonusBefore, after: bonusAfter });
  }

  const slots = [...new Set([...Object.keys(before.choices), ...Object.keys(after.choices)])].sort();
  for (const slot of slots) {
    const delta = pickDelta(before.choices[slot] ?? [], after.choices[slot] ?? []);
    if (delta.added.length > 0 || delta.removed.length > 0) changes.push({ field: 'choice', slot, ...delta });
  }

  if (before.hitPoints.method !== after.hitPoints.method || !sameList(before.hitPoints.rolls, after.hitPoints.rolls)) {
    changes.push({ field: 'hitPoints', before: before.hitPoints.rolls, after: after.hitPoints.rolls });
  }
  if (before.alignment !== after.alignment) changes.push({ field: 'alignment', before: before.alignment, after: after.alignment });

  const itemsBefore = quantities(before);
  const itemsAfter = quantities(after);
  for (const item of [...new Set([...itemsBefore.keys(), ...itemsAfter.keys()])].sort()) {
    const countBefore = itemsBefore.get(item) ?? 0;
    const countAfter = itemsAfter.get(item) ?? 0;
    if (countBefore !== countAfter) changes.push({ field: 'purchase', item, before: countBefore, after: countAfter });
  }
  return changes;
}

export function diffSheets(before: CharacterSheetSection, after: CharacterSheetSection): SheetChange[] {
  const changes = diffBuilds(before.build, after.build);
  if (before.notes !== after.notes) changes.push({ field: 'notes' });
  return changes;
}
