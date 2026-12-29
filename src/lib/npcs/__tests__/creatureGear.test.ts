import { describe, expect, it } from 'vitest';
import itemTable from '../../../data/srd/5.2.1/items.json';
import monsterTable from '../../../data/srd/5.2.1/monsters.json';
import { itemUse } from '../../items/use';
import { creatureAttack } from '../../play/companions';
import { parseContentData, type ItemData, type MonsterData } from '../../srd/schema';
import { creatureGear, CRUMBLING, itemOfAttack, UNLISTED } from '../creatureGear';

const items = new Map<string, ItemData>(itemTable.map((row) => [`srd:item:${row.slug}`, parseContentData('item', row.data)!]));
const itemOf = (ref: string) => items.get(ref) ?? null;
const monsters = new Map<string, MonsterData>(monsterTable.map((row) => [row.slug, parseContentData('monster', row.data)!]));
const gearOf = (slug: string) => creatureGear(slug, monsters.get(slug)!, itemOf);
const all = [...monsters.keys()].map((slug) => ({ slug, ...gearOf(slug) }));
const ref = (slug: string) => `srd:item:${slug}`;

/**
 * Attacks with the body, with magic or with what lies around: never an item.
 * A new SRD attack belongs here, in `CRUMBLING` or to an item of the Gear line.
 */
const BODY = new Set(
  (
    'Arcane Burst|Attach|Beak|Beaks|Beard|Bite|Bites|Bladed Arm|Boulder|Burn|Channel Negative Energy|Charged Tendril|Claw|Claws|Crush|Cursed Touch|Devilish Claw|Dissolving Pseudopod|' +
    'Draining Swipe|Eldritch Burst|Fiendish Touch|Fiery Bolt|Fist|Force Bolt|Foreleg|Gore|Gouge|Grab|Grave Strike|Hail of Bark|Hooves|Hurl Flame|Infernal Sting|Life Drain|Necrotic Ray|' +
    'Nightmare Ray|Paralyzing Touch|Petrifying Bite|Pincer|Poison Burst|Poison Ray|Proboscis|Pseudopod|Radiant Flame|Radiant Horn|Rake|Ram|Rend|Restless Touch|Rock|Rock Launch|Rotting Fist|' +
    'Rotting Touch|Scratch|Shock|Shred|Slam|Slash|Smother|Snake Hair|Sting|Storm Bolt|Swarm of Grasping Hands|Tail|Tail Spike|Tail Stinger|Talons|Tentacle|Tentacles|Thorn Burst|Thunderbolt|' +
    'Thundercloud|Thunderous Slam|Touch|Trash Lob|Tusk|Verdant Wisp|Vile Slime|Vine Lash|Wind Swipe|Withering Touch'
  ).split('|'),
);

describe('gear of every SRD monster', () => {
  it('knows for every attack whether it needs an item', () => {
    const open = all.flatMap(({ slug, attacks }) =>
      // The flying sword is its Longsword
      attacks.filter(({ name, item, crumbles }) => !item && !crumbles && !BODY.has(name.replace(/\s*\(.*/, '')) && slug !== 'srd51-flying-sword').map(({ name }) => `${slug}: ${name}`),
    );
    expect(open).toEqual([]);
  });

  it('lists only attacks that exist and have no item in the Gear line', () => {
    const wrong = Object.entries(CRUMBLING).flatMap(([slug, names]) =>
      names.flatMap((name) => {
        const block = monsters.get(slug);
        const known = block && Object.values(block.sections).some((section) => section.entries.some((entry) => entry.name.en === name && creatureAttack(entry.text.en ?? '')));
        return known && !itemOfAttack(name, gearOf(slug).items) ? [] : [`${slug}: ${name}`];
      }),
    );
    expect(wrong).toEqual([]);
    expect(Object.keys(UNLISTED).filter((slug) => !monsters.has(slug))).toEqual([]);
  });

  it('names only items that exist, are carried and can be fought with', () => {
    for (const { slug, items: carried, attacks } of all) {
      const refs = carried.map((line) => line.ref);
      expect(new Set(refs).size, slug).toBe(refs.length);
      for (const line of carried) {
        expect(itemOf(line.ref), `${slug}: ${line.ref}`).not.toBeNull();
        expect(line.quantity, `${slug}: ${line.ref}`).toBeGreaterThan(0);
      }
      for (const { name, item } of attacks) {
        if (!item) continue;
        expect(refs, `${slug}: ${name}`).toContain(item);
        const data = itemOf(item)!;
        expect(Boolean(data.weapon) || data.armor?.training === 'shield', `${slug}: ${name}`).toBe(true);
      }
      expect(new Set(attacks.map(({ name }) => name)).size, slug).toBe(attacks.length);
    }
  });

  it('has an attack for every weapon of the Gear line', () => {
    const idle = all.flatMap(({ slug, items: carried, attacks }) => carried.filter((line) => itemOf(line.ref)!.weapon && !attacks.some(({ item }) => item === line.ref)).map((line) => `${slug}: ${line.ref}`));
    expect(idle).toEqual([]);
  });

  it('puts every item where it fits, one to a place', () => {
    for (const { slug, items: carried } of all) {
      const worn = carried.filter((line) => line.slot);
      expect(new Set(worn.map((line) => line.slot)).size, slug).toBe(worn.length);
      for (const line of worn) expect(itemUse({ ref: line.ref, data: itemOf(line.ref)! }).slots, `${slug}: ${line.ref}`).toContain(line.slot);
      for (const line of carried) if (itemOf(line.ref)!.armor) expect(line.slot, `${slug}: ${line.ref}`).not.toBeNull();
      const held = worn.find((line) => line.slot === 'mainHand');
      if (held && itemOf(held.ref)!.weapon?.properties.includes('two-handed')) expect(worn.some((line) => line.slot === 'offHand'), slug).toBe(false);
    }
  });

  it('covers the monsters the SRD gives gear', () => {
    expect(all.filter(({ items: carried }) => carried.length > 0)).toHaveLength(66);
    const attacks = all.flatMap((entry) => entry.attacks);
    expect(attacks).toHaveLength(477);
    expect(attacks.filter(({ item }) => item)).toHaveLength(97);
    expect(attacks.filter(({ crumbles }) => crumbles)).toHaveLength(35);
  });
});

describe('single creatures', () => {
  it('arms the goblin with scimitar and Shield and lets it carry the bow', () => {
    expect(gearOf('goblin-warrior')).toEqual({
      items: [
        { ref: ref('leather-armor'), quantity: 1, slot: 'chest' },
        { ref: ref('scimitar'), quantity: 1, slot: 'mainHand' },
        { ref: ref('shield'), quantity: 1, slot: 'offHand' },
        { ref: ref('shortbow'), quantity: 1, slot: null },
      ],
      attacks: [
        { section: 'actions', name: 'Scimitar', item: ref('scimitar') },
        { section: 'actions', name: 'Shortbow', item: ref('shortbow') },
      ],
    });
  });

  it('keeps counts, and links weapons with a name of their own', () => {
    expect(gearOf('ogre').items).toContainEqual({ ref: ref('javelin'), quantity: 3, slot: null });
    expect(gearOf('guard-captain').items).toEqual(
      expect.arrayContaining([
        { ref: ref('javelin'), quantity: 6, slot: null },
        { ref: ref('longsword'), quantity: 1, slot: 'mainHand' },
      ]),
    );
    expect(gearOf('goblin-minion').items).toEqual([{ ref: ref('dagger'), quantity: 3, slot: 'mainHand' }]);
    expect(gearOf('cultist').attacks).toContainEqual({ section: 'actions', name: 'Ritual Sickle', item: ref('sickle') });
    expect(gearOf('srd51-lizardfolk').attacks).toEqual(
      expect.arrayContaining([
        { section: 'actions', name: 'Bite' },
        { section: 'actions', name: 'Heavy Club', item: ref('club') },
        { section: 'actions', name: 'Spiked Shield', item: ref('shield') },
      ]),
    );
  });

  it('gives giants with special weapons and dragons nothing', () => {
    expect(gearOf('frost-giant')).toEqual({
      items: [],
      attacks: [
        { section: 'actions', name: 'Frost Axe', crumbles: true },
        { section: 'actions', name: 'Great Bow', crumbles: true },
      ],
    });
    expect(gearOf('adult-red-dragon')).toEqual({ items: [], attacks: [{ section: 'actions', name: 'Rend' }] });
  });

  it('reads the references of campaign creatures', () => {
    const block = monsters.get('goblin-warrior')!;
    const own = creatureGear(null, { ...block, gear: ['scimitar', 'campaign:a@1'] }, itemOf);
    expect(own.items).toEqual([
      { ref: ref('scimitar'), quantity: 1, slot: 'mainHand' },
      { ref: 'campaign:a@1', quantity: 1, slot: null },
    ]);
    expect(own.attacks).toEqual([
      { section: 'actions', name: 'Scimitar', item: ref('scimitar') },
      { section: 'actions', name: 'Shortbow' },
    ]);
  });
});
