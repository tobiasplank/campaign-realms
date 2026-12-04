/**
 * Where a character already has a proficiency or spell from (feedback 3.4).
 * The wizard greys out options that are taken and names the source; the
 * validator reports the same cases as errors.
 */
import { alwaysPreparedSpells, type ResolvedBuild } from './choices';
import type { RulesContent } from './content';
import type { ChoiceSlot } from './types';

/** A fixed grant (class, species, background, feat) or a pick in another slot */
export type TakenSource = { kind: 'grant'; ref: string } | { kind: 'slot'; slotId: string } | { kind: 'always-prepared' };

export const PROFICIENCY_SLOT_KINDS: readonly ChoiceSlot['kind'][] = ['skill', 'skill-or-tool', 'tool', 'language'];
export const SPELL_SLOT_KINDS: readonly ChoiceSlot['kind'][] = ['cantrip', 'spell'];

function add(map: Map<string, TakenSource[]>, value: string, source: TakenSource): void {
  const list = map.get(value);
  if (list) list.push(source);
  else map.set(value, [source]);
}

/**
 * Proficiencies (skills, tools, languages) and spells the character has,
 * with every source. Fixed grants come first, then picks in slot order.
 */
export function takenOptions(resolved: ResolvedBuild, content: RulesContent): Map<string, TakenSource[]> {
  const taken = new Map<string, TakenSource[]>();
  for (const { grant, ref } of resolved.grants) {
    if (grant.type !== 'proficiency') continue;
    for (const skill of grant.skills ?? []) add(taken, skill, { kind: 'grant', ref });
    for (const tool of grant.tools ?? []) add(taken, content.resolve('item', tool) ?? tool, { kind: 'grant', ref });
    for (const language of grant.languages ?? []) add(taken, content.resolve('language', language) ?? language, { kind: 'grant', ref });
  }
  for (const spell of alwaysPreparedSpells(resolved, content)) add(taken, spell, { kind: 'always-prepared' });
  for (const slot of resolved.slots) {
    if (!PROFICIENCY_SLOT_KINDS.includes(slot.kind) && !SPELL_SLOT_KINDS.includes(slot.kind)) continue;
    for (const value of resolved.picks.get(slot.id) ?? []) add(taken, value, { kind: 'slot', slotId: slot.id });
  }
  return taken;
}

/**
 * The source that blocks `value` in `slot`, or null when it is free there.
 * A pick in the slot itself never blocks; proficiencies and spells only
 * block options of their own family.
 */
export function blockingSource(taken: Map<string, TakenSource[]>, slot: ChoiceSlot, value: string): TakenSource | null {
  const spellSlot = SPELL_SLOT_KINDS.includes(slot.kind);
  if (!spellSlot && !PROFICIENCY_SLOT_KINDS.includes(slot.kind)) return null;
  for (const source of taken.get(value) ?? []) {
    if (source.kind === 'slot' && source.slotId === slot.id) continue;
    if (source.kind === 'always-prepared' && !spellSlot) continue;
    return source;
  }
  return null;
}
