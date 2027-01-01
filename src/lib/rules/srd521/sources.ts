/**
 * Where a character already has a proficiency, spell or feat from (feedback 3.4).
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
export const FEAT_SLOT_KINDS: readonly ChoiceSlot['kind'][] = ['feat'];

function add(map: Map<string, TakenSource[]>, value: string, source: TakenSource): void {
  const list = map.get(value);
  if (list) list.push(source);
  else map.set(value, [source]);
}

/**
 * Proficiencies (skills, tools, languages), spells and feats that can't be
 * taken twice the character has, with every source. Fixed grants come
 * first, then picks in slot order.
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
    if (!PROFICIENCY_SLOT_KINDS.includes(slot.kind) && !SPELL_SLOT_KINDS.includes(slot.kind) && slot.kind !== 'spellbook-copy') continue;
    for (const value of resolved.picks.get(slot.id) ?? []) add(taken, value, { kind: 'slot', slotId: slot.id });
  }
  for (const feat of resolved.feats) {
    if (feat.entry.data.repeatable) continue;
    if (feat.via !== 'background') add(taken, feat.ref, { kind: 'slot', slotId: feat.via });
    else if (resolved.background) add(taken, feat.ref, { kind: 'grant', ref: resolved.background.ref });
  }
  return taken;
}

/**
 * The source that blocks `value` in `slot`, or null when it is free there.
 * A pick in the slot itself never blocks; proficiencies, spells and feats
 * only block options of their own family (their values never overlap). A
 * spell copied into a spellbook blocks only the picks of that book: taking it
 * again would waste the pick and lose the copy.
 */
export function blockingSource(taken: Map<string, TakenSource[]>, slot: ChoiceSlot, value: string): TakenSource | null {
  const copiedId = `${slot.id}.copied`;
  if (slot.kind === 'spellbook') return (taken.get(value) ?? []).find((source) => source.kind === 'slot' && source.slotId === copiedId) ?? null;
  const spellSlot = SPELL_SLOT_KINDS.includes(slot.kind);
  if (!spellSlot && !PROFICIENCY_SLOT_KINDS.includes(slot.kind) && !FEAT_SLOT_KINDS.includes(slot.kind)) return null;
  for (const source of taken.get(value) ?? []) {
    if (source.kind === 'slot' && source.slotId === slot.id) continue;
    if (source.kind === 'always-prepared' && !spellSlot) continue;
    if (source.kind === 'slot' && source.slotId.endsWith('.spellbook.copied')) continue;
    return source;
  }
  return null;
}
