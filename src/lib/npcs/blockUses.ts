/**
 * What an NPC does with the entries of its stat block and the weapons it
 * carries (plan 20261229_plan_npc_like_characters.md, section 4.1): an entry
 * can rest, an attack can take the values of its weapon, and a carried weapon
 * no active attack is made with is an attack of its own. `use` stands only in
 * the NPC's copy, never in the creature it came from.
 */
import { gearRef } from './creatureGear';
import { entryKey, type BlockGear } from './gearFill';
import { UNARMED_STRIKE, weaponAttacks, type WeaponAttack } from '../play/attacks';
import { canonicalJson } from '../catalog/model';
import type { RulesContent } from '../rules/srd521/content';
import type { SheetContext } from '../rules/srd521/derive';
import type { CharacterSheet } from '../rules/srd521/types';
import type { EntryUse, MonsterData, MonsterSection, NpcBlock, NpcBlockEntry } from '../srd/schema';

const mapEntries = (data: NpcBlock, change: (entry: NpcBlockEntry, section: MonsterSection, index: number) => NpcBlockEntry): NpcBlock => ({
  ...data,
  sections: Object.fromEntries(Object.entries(data.sections).map(([key, section]) => [key, { ...section, entries: section.entries.map((entry, index) => change(entry, key as MonsterSection, index)) }])),
});

function used(entry: NpcBlockEntry, use: EntryUse | undefined): NpcBlockEntry {
  if (entry.use === use) return entry;
  const { use: _use, ...bare } = entry;
  return use ? { ...bare, use } : bare;
}

/** `use` undefined: as the stat block has it */
export const withUse = (data: NpcBlock, at: string, use: EntryUse | undefined): NpcBlock => mapEntries(data, (entry, section, index) => (entryKey(section, index) === at ? used(entry, use) : entry));

export const allResting = (data: NpcBlock): NpcBlock => mapEntries(data, (entry) => used(entry, 'rest'));

/** The values alone, as a creature has them */
export const withoutUses = (data: NpcBlock): MonsterData => mapEntries(data, (entry) => used(entry, undefined));

/** New values of the same creature: entries that stayed the same go on as they were */
export function keepUses(from: NpcBlock, to: MonsterData): NpcBlock {
  return mapEntries(to, (entry, section) => used(entry, from.sections[section]?.entries.find((before) => before.use && canonicalJson(before.name) === canonicalJson(entry.name))?.use));
}

/** Without what rests; a section nothing is left of goes, and with it its uses */
export const activeBlock = (data: NpcBlock): NpcBlock => ({
  ...data,
  sections: Object.fromEntries(
    Object.entries(data.sections).flatMap(([key, section]) => {
      const entries = section.entries.filter((entry) => entry.use !== 'rest');
      return entries.length > 0 ? [[key, { ...section, entries }]] : [];
    }),
  ),
});

export interface BlockWeapons {
  /** Carried weapons no active attack is made with */
  own: WeaponAttack[];
  /** By `entryKey`: what an active attack does with the values of its weapon; `held` while the NPC has it */
  linked: ReadonlyMap<string, { attack: WeaponAttack; held: boolean }>;
}

/** `sheet` as `blockSheet` reads it, `carried` from the inventory. Whoever has a stat block is proficient with every weapon they carry */
export function blockWeapons(data: NpcBlock, sheet: CharacterSheet, { attacks }: Pick<BlockGear, 'attacks'>, { carried = [], conditions = null }: SheetContext, attuned: readonly string[], content: RulesContent): BlockWeapons {
  const attacksWith = (items: NonNullable<SheetContext['carried']>) => {
    const weapons = items.flatMap(({ item }) => content.get('item', item)?.ref ?? []);
    return weaponAttacks({ ...sheet, carried: [...items], attuned: [...attuned], ...(conditions ? { itemConditions: conditions } : {}), proficiencies: { ...sheet.proficiencies, weapons } }, content).filter(({ ref, unusable }) => ref !== UNARMED_STRIKE && !unusable);
  };
  const held = attacksWith(carried);
  const linked = new Map<string, { attack: WeaponAttack; held: boolean }>();
  const inUse = new Set<string>();
  for (const { section, index, item } of attacks) {
    if (!item || data.sections[section]?.entries[index]?.use === 'rest') continue;
    const ref = gearRef(item);
    inUse.add(ref);
    const own = held.find((attack) => attack.ref === ref);
    const attack = own ?? attacksWith([{ item: ref, quantity: 1 }])[0];
    if (attack) linked.set(entryKey(section, index), { attack, held: own !== undefined });
  }
  return { own: held.filter(({ ref }) => !inUse.has(ref)), linked };
}
