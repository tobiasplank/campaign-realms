/**
 * The spellbook tab's model: every spell of the character once, with all
 * the places it comes from (classes, subclass and features, feats, species,
 * worn or carried magic items), whether it is always prepared, and the ways
 * to cast it (at will, free casts, spell slots, item charges). Pure
 * functions; the tab renders them as cards.
 */
import type { CharacterSheet } from '../rules/srd521/types.ts';
import type { RulesContent } from '../rules/srd521/content.ts';
import { setSpentUses, type CharacterPlayState, type PlayLimits } from './state.ts';
import { castWithSlot, slotOptions, type SlotOption } from './spellSlots.ts';
import type { Equipped } from './equipment.ts';
import { itemUse } from '../items/use.ts';
import { itemChargesKey } from './itemCharges.ts';

export { itemChargesKey };

export type SpellOrigin = 'cantrip' | 'prepared' | 'always' | 'feature' | 'book' | 'item';

export interface SpellSource {
  /** What grants it */
  kind: 'class' | 'feat' | 'species' | 'item';
  /** Class, feat, species or item reference */
  ref: string;
  /** Casting key: the class's slot prefix, the group key or `item:<ref>` (save DC and attack) */
  key: string;
  origin: SpellOrigin;
  /** Item spells: at will, or the charges one cast spends, and the level it casts at */
  item?: { atWill: boolean; charges: number; level: number };
}

export interface SpellbookEntry {
  ref: string;
  level: number;
  sources: SpellSource[];
  /** Prepared by a feature, feat, species or item: can't be swapped in the spellbook */
  always: boolean;
  /** Prepared through the class's own list (can be swapped) */
  prepared: boolean;
  /** Only in the Wizard's spellbook, not prepared: no cast (rituals aside) */
  bookOnly: boolean;
  /** Key of the save DC and attack that apply (the first source with one) */
  statsKey: string;
}

/** Save DC and spell attack of a casting key */
export interface CastingStats {
  key: string;
  kind: SpellSource['kind'];
  ref: string;
  saveDc: number;
  attackBonus: number;
  /** Modifier of the spellcasting ability (healing and effects add it) */
  modifier: number;
}

/** A spell a worn or carried item grants */
export interface ItemSpellGrant {
  item: string;
  spell: string;
  atWill: boolean;
  charges: number;
  level: number | null;
}

/**
 * Spells of the character's items: an item with a slot only while worn or
 * held (paper doll), an item without one while carried.
 */
export function itemSpellGrants(carried: readonly { item: string; quantity: number }[], equipped: Equipped | undefined, content: RulesContent): ItemSpellGrant[] {
  const worn = new Set(Object.values(equipped ?? {}).flatMap((entry) => (entry ? [entry.ref] : [])));
  const grants: ItemSpellGrant[] = [];
  const seen = new Set<string>();
  for (const line of carried) {
    if (seen.has(line.item) || line.quantity <= 0) continue;
    seen.add(line.item);
    const item = content.get('item', line.item);
    const spells = item?.data.spells;
    if (!item || !spells?.length) continue;
    const needsSlot = (itemUse({ ref: line.item, data: item.data }).slots?.length ?? 0) > 0;
    if (needsSlot && !worn.has(line.item)) continue;
    for (const entry of spells) {
      const spell = content.resolve('spell', entry.spell);
      if (!spell) continue;
      grants.push({ item: line.item, spell, atWill: entry.atWill === true, charges: entry.charges ?? 0, level: entry.level ?? null });
    }
  }
  return grants;
}

/** Every save DC and spell attack of the sheet, by casting key */
export function castingStats(sheet: CharacterSheet): CastingStats[] {
  return [
    ...sheet.spellcastingClasses.map((casting) => ({
      key: casting.prefix,
      kind: 'class' as const,
      ref: casting.class,
      saveDc: casting.saveDc,
      attackBonus: casting.attackBonus,
      modifier: sheet.abilities[casting.ability].modifier,
    })),
    ...sheet.spellGroups.flatMap((group) =>
      group.ability && group.saveDc !== null && group.attackBonus !== null
        ? [{ key: group.key, kind: group.source, ref: group.ref, saveDc: group.saveDc, attackBonus: group.attackBonus, modifier: sheet.abilities[group.ability].modifier }]
        : [],
    ),
  ];
}

/** The distinct pairs of save DC and attack bonus (shown once when all casting uses the same) */
export function distinctStats(stats: readonly CastingStats[]): CastingStats[] {
  const result: CastingStats[] = [];
  for (const entry of stats) if (!result.some((other) => other.saveDc === entry.saveDc && other.attackBonus === entry.attackBonus)) result.push(entry);
  return result;
}

/** Every spell once, with its sources */
export function spellbookEntries(sheet: CharacterSheet, content: RulesContent, items: readonly ItemSpellGrant[] = []): SpellbookEntry[] {
  const byRef = new Map<string, SpellbookEntry>();
  const add = (ref: string, source: SpellSource) => {
    const level = content.get('spell', ref)?.data.level ?? 0;
    const entry = byRef.get(ref) ?? { ref, level, sources: [], always: false, prepared: false, bookOnly: true, statsKey: source.key };
    if (!entry.sources.some((other) => other.key === source.key && other.origin === source.origin && other.ref === source.ref)) entry.sources.push(source);
    if (source.origin === 'always' || source.origin === 'feature' || source.origin === 'item') entry.always = level > 0 || entry.always;
    if (source.origin === 'prepared') entry.prepared = true;
    if (source.origin !== 'book') entry.bookOnly = false;
    // The class's own DC wins over an item's
    if (entry.statsKey.startsWith('item:') && source.kind !== 'item') entry.statsKey = source.key;
    byRef.set(ref, entry);
  };
  for (const casting of sheet.spellcastingClasses) {
    const base = { kind: 'class' as const, ref: casting.class, key: casting.prefix };
    for (const ref of casting.knownCantrips) add(ref, { ...base, origin: 'cantrip' });
    for (const ref of casting.featureCantrips) add(ref, { ...base, origin: 'cantrip' });
    for (const ref of casting.preparedList) add(ref, { ...base, origin: 'prepared' });
    for (const ref of casting.alwaysPrepared) add(ref, { ...base, origin: 'always' });
    for (const ref of casting.featureSpells) add(ref, { ...base, origin: 'feature' });
    for (const ref of casting.spellbook ?? []) add(ref, { ...base, origin: 'book' });
  }
  for (const group of sheet.spellGroups) {
    const base = { kind: group.source, ref: group.ref, key: group.key };
    for (const ref of group.cantrips) add(ref, { ...base, origin: 'cantrip' });
    for (const ref of group.spells) add(ref, { ...base, origin: 'always' });
  }
  for (const grant of items) {
    const level = content.get('spell', grant.spell)?.data.level ?? 0;
    add(grant.spell, { kind: 'item', ref: grant.item, key: itemChargesKey(grant.item), origin: 'item', item: { atWill: grant.atWill, charges: grant.charges, level: grant.level ?? level } });
  }
  return [...byRef.values()];
}

/** Prepared spells against the limit, per class that prepares from its list */
export function preparedCounts(sheet: CharacterSheet): { key: string; ref: string; count: number; max: number }[] {
  return sheet.spellcastingClasses.filter((casting) => casting.preparedSpells > 0).map((casting) => ({ key: casting.prefix, ref: casting.class, count: casting.preparedList.length, max: casting.preparedSpells }));
}

/** A way to cast: a slot option, an item's charges, or an item's cast at will */
export type CastOption =
  | SlotOption
  | { kind: 'item'; key: string; item: string; cost: number; left: number; level: number }
  | { kind: 'at-will'; item: string; level: number };

/**
 * Ways to cast a spell: at will first, then free casts and spell slots
 * (lowest first), then item charges. Spells only in the spellbook get none.
 */
export function castOptions(entry: SpellbookEntry, state: CharacterPlayState, limits: PlayLimits): CastOption[] {
  if (entry.level < 1 || entry.bookOnly) return [];
  const options: CastOption[] = [];
  for (const source of entry.sources) if (source.item?.atWill) options.push({ kind: 'at-will', item: source.ref, level: source.item.level });
  const viaSlots = entry.sources.some((source) => source.kind !== 'item');
  if (viaSlots) options.push(...slotOptions(state, limits, entry.level, entry.ref));
  else {
    // Item-only spells may still have a free cast from the sheet
    options.push(...slotOptions(state, limits, entry.level, entry.ref).filter((option) => option.kind === 'free'));
  }
  for (const source of entry.sources) {
    if (!source.item || source.item.atWill || source.item.charges <= 0) continue;
    const resource = limits.uses.find((use) => use.key === source.key);
    if (!resource) continue;
    const left = resource.max - (state.spentUses[source.key] ?? 0);
    if (left >= source.item.charges) options.push({ kind: 'item', key: source.key, item: source.ref, cost: source.item.charges, left, level: source.item.level });
  }
  return options;
}

/** The state after casting with an option (at will spends nothing) */
export function castWith(state: CharacterPlayState, limits: PlayLimits, option: CastOption): CharacterPlayState {
  if (option.kind === 'at-will') return state;
  if (option.kind === 'item') return setSpentUses(state, limits, option.key, (state.spentUses[option.key] ?? 0) + option.cost);
  return castWithSlot(state, limits, option);
}
