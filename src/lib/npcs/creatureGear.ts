/**
 * What a stat block carries and which attack is made with it (plan
 * 20261229_plan_npc_like_characters.md, section 4). The SRD names the gear
 * of a creature in its Gear line; attacks are linked with it by name, so
 * nobody links monsters by hand. The values of an attack always come from
 * the stat block, the link only says which item it needs.
 *
 * SRD 5.2.1: equipment that is not in the Gear line is supernatural or
 * highly specialized and useless once the monster is defeated. Those attacks
 * are `crumbles` (Frost Axe); no name tells them apart from a bite, so
 * `CRUMBLING` lists them. The test beside this file goes through every
 * attack of every SRD monster and fails for one that is in none of the groups.
 *
 * What an entry says itself (`item`, `crumbles`) counts before its name.
 */
import { gearItems, slugOf } from '../encounters/gear';
import type { LootLine } from '../encounters/prepared';
import { itemUse } from '../items/use';
import { creatureAttack } from '../play/companions';
import { MONSTER_SECTIONS, type ItemData, type ItemSlot, type MonsterData, type MonsterSection } from '../srd/schema';

/** Attacks with a weapon that falls apart with its bearer, by monster and English name */
export const CRUMBLING: Readonly<Record<string, readonly string[]>> = {
  'azer-sentinel': ['Burning Hammer'],
  balor: ['Flame Whip', 'Lightning Blade'],
  'bearded-devil': ['Infernal Glaive'],
  'chain-devil': ['Chain'],
  'cloud-giant': ['Thunderous Mace'],
  'cultist-fanatic': ['Pact Blade'],
  deva: ['Holy Mace'],
  djinni: ['Storm Blade'],
  druid: ['Vine Staff'],
  efreeti: ['Heated Blade'],
  erinyes: ['Withering Sword'],
  'fire-giant': ['Flame Sword', 'Hammer Throw'],
  'frost-giant': ['Frost Axe', 'Great Bow'],
  'gnoll-warrior': ['Bone Bow'],
  grimlock: ['Bone Cudgel'],
  'hill-giant': ['Tree Club'],
  'horned-devil': ['Searing Fork'],
  'ice-devil': ['Ice Spear'],
  marilith: ['Pact Blade'],
  'merfolk-skirmisher': ['Ocean Spear'],
  merrow: ['Harpoon'],
  'minotaur-of-baphomet': ['Abyssal Glaive'],
  'pit-fiend': ['Fiery Mace'],
  planetar: ['Radiant Sword'],
  salamander: ['Flame Spear'],
  solar: ['Flying Sword'],
  sprite: ['Needle Sword', 'Enchanting Bow'],
  'stone-giant': ['Stone Club'],
  'storm-giant': ['Storm Sword'],
  wight: ['Necrotic Sword', 'Necrotic Bow'],
};

/** SRD 5.1 has no Gear line; ordinary weapons our line for these creatures leaves out */
export const UNLISTED: Readonly<Record<string, readonly LootLine[]>> = {
  'srd51-deep-gnome': [{ ref: 'srd:item:dart', quantity: 1 }],
  'srd51-lizardfolk': [{ ref: 'srd:item:club', quantity: 1 }],
};

export interface CarriedItem extends LootLine {
  /** Where one piece is worn or held; null for what is only carried. The rest of the quantity is carried */
  slot: ItemSlot | null;
}

export interface AttackLink {
  section: MonsterSection;
  /** The attack's English name, unique in a stat block */
  name: string;
  /** The item the attack is made with, written like the stat block's `gear` ("scimitar"); absent for the body, spells and what crumbles */
  item?: string;
  /** Made with a weapon that falls apart when the creature is defeated: never loot, never missing */
  crumbles?: true;
}

export interface CreatureGear {
  items: CarriedItem[];
  /** Every attack with an attack roll, in the order of the stat block */
  attacks: AttackLink[];
}

type Block = Pick<MonsterData, 'sections'> & Partial<Pick<MonsterData, 'details' | 'gear'>>;

const SRD_ITEM = 'srd:item:';

/** The reference of an item as inventories name it, from the way stat blocks write it */
export const gearRef = (value: string) => (value.startsWith('campaign:') ? value : `${SRD_ITEM}${value}`);
const gearValue = (ref: string) => (ref.startsWith(SRD_ITEM) ? ref.slice(SRD_ITEM.length) : ref);

/** The gear an attack's name speaks of, written like `gear`: "Scimitar", "Ritual Sickle", "Tusk" none */
export function itemOfAttack(name: string, gear: readonly { ref: string }[]): string | null {
  const words = slugOf(name.replace(/\([^)]*\)/g, ''));
  const fits = gear.filter(({ ref }) => {
    const slug = ref.startsWith(SRD_ITEM) ? ref.slice(SRD_ITEM.length) : '';
    return slug !== '' && (words === slug || words === `${slug}s` || words.endsWith(`-${slug}`) || words.startsWith(`${slug}-`));
  });
  // "Light Hammer" before "Hammer"
  const best = fits.sort((a, b) => b.ref.length - a.ref.length)[0];
  return best ? gearValue(best.ref) : null;
}

/** The gear lines of a stat block: its references when it has them (campaign creatures), else the printed line */
function linesOf(slug: string | null, data: Block, known: (slug: string) => boolean): LootLine[] {
  const counted = new Map<string, number>();
  for (const value of data.gear ?? []) {
    const ref = gearRef(value);
    counted.set(ref, (counted.get(ref) ?? 0) + 1);
  }
  const printed = data.details?.gear?.en;
  const lines = counted.size > 0 ? [...counted].map(([ref, quantity]) => ({ ref, quantity })) : printed ? gearItems(printed, { has: known }).lines : [];
  const unlisted = slug && Object.hasOwn(UNLISTED, slug) ? UNLISTED[slug] : [];
  return [...lines, ...unlisted.filter((extra) => !lines.some((line) => line.ref === extra.ref))];
}

/**
 * Armor and Shield first, then the weapon of the first attack that leaves
 * the Shield in its hand, single ones before stacks, then foci and the like where a place is free.
 * Every other weapon is carried.
 */
function placed(lines: readonly LootLine[], attacks: readonly AttackLink[], itemOf: (ref: string) => ItemData | null): CarriedItem[] {
  const slots = new Map<string, ItemSlot>();
  const taken = new Set<ItemSlot>();
  const isWeapon = (ref: string) => Boolean(itemOf(ref)?.weapon);
  const twoHanded = (ref: string) => itemOf(ref)?.weapon?.properties.includes('two-handed') ?? false;
  const put = (ref: string, slot: ItemSlot | undefined) => {
    if (!slot || taken.has(slot)) return;
    slots.set(ref, slot);
    taken.add(slot);
  };
  for (const { ref } of lines) if (itemOf(ref)?.armor) put(ref, itemUse({ ref, data: itemOf(ref)! }).slots?.[0]);
  const weapons = attacks.flatMap(({ item }) => (item && isWeapon(gearRef(item)) && lines.some(({ ref }) => ref === gearRef(item)) ? [gearRef(item)] : []));
  const fitting = weapons.filter((ref) => !taken.has('offHand') || !twoHanded(ref));
  // Several of a kind are there to be thrown (Javelins): the blade beside them is what the hand holds
  const held = fitting.find((ref) => lines.some((line) => line.ref === ref && line.quantity === 1)) ?? fitting[0];
  if (held) put(held, 'mainHand');
  if (held && twoHanded(held)) taken.add('offHand');
  for (const { ref } of lines) {
    const data = itemOf(ref);
    if (!data || slots.has(ref) || data.weapon || data.armor) continue;
    put(ref, itemUse({ ref, data }).slots?.find((slot) => !taken.has(slot)));
  }
  return lines.map((line) => ({ ...line, slot: slots.get(line.ref) ?? null }));
}

/** The attacks of a stat block with the items they need; `slug` as below, `known` tells the SRD items there are */
export const attackLinks = (slug: string | null, data: Block, known: (slug: string) => boolean): AttackLink[] => linked(slug, data, linesOf(slug, data, known));

/**
 * Items and links of a stat block. `slug` is the SRD monster it is or was
 * copied from, null for others: without it nothing is known to crumble.
 * `itemOf` answers null for items the reader doesn't have.
 */
export function creatureGear(slug: string | null, data: Block, itemOf: (ref: string) => ItemData | null): CreatureGear {
  const lines = linesOf(slug, data, (item) => itemOf(`${SRD_ITEM}${item}`) !== null);
  const attacks = linked(slug, data, lines);
  return { items: placed(lines, attacks, itemOf), attacks };
}

function linked(slug: string | null, data: Block, lines: readonly LootLine[]): AttackLink[] {
  const crumbling = slug && Object.hasOwn(CRUMBLING, slug) ? CRUMBLING[slug] : [];
  return MONSTER_SECTIONS.flatMap((section) =>
    (data.sections[section]?.entries ?? []).flatMap((entry): AttackLink[] => {
      const name = entry.name.en ?? '';
      if (entry.crumbles) return [{ section, name, crumbles: true }];
      if (entry.item) return [{ section, name, item: entry.item }];
      if (!creatureAttack(entry.text.en ?? '')) return [];
      if (crumbling.includes(name)) return [{ section, name, crumbles: true }];
      const item = itemOfAttack(name, lines);
      return [{ section, name, ...(item ? { item } : {}) }];
    }),
  );
}

/** The stat block with the links of its attacks written into its entries, as the sheet of an NPC stores them; what they say already stays */
export function withAttackLinks(data: MonsterData, attacks: readonly AttackLink[]): MonsterData {
  const sections = Object.fromEntries(
    Object.entries(data.sections).map(([key, section]) => [
      key,
      {
        ...section,
        entries: section.entries.map((entry) => {
          const link = attacks.find((attack) => attack.section === key && attack.name === (entry.name.en ?? ''));
          if (!link || entry.item || entry.crumbles) return entry;
          return { ...entry, ...(link.crumbles ? { crumbles: true as const } : link.item ? { item: link.item } : {}) };
        }),
      },
    ]),
  );
  return { ...data, sections };
}
