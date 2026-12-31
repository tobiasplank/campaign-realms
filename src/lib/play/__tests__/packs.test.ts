import { describe, expect, it } from 'vitest';
import { arrivesLoose, assignPack, containersOf, contentsOf, moveToPack, packedCount, packItem, packsNow, parsePacks, renamePack, unpackItem } from '../packs';
import { canRefuel, refuel } from '../equipment';
import { itemUse } from '../../items/use';
import { ref, srd } from '../../rules/srd521/__tests__/fixtures';

const itemOf = (id: string) => srd.get('item', id);
const backpack = ref('item', 'backpack');
const rope = ref('item', 'rope');
const torch = ref('item', 'torch');

describe('packs', () => {
  const containers = containersOf([{ ref: backpack, quantity: 2 }, { ref: rope, quantity: 1 }, { ref: torch, quantity: 5 }], itemOf);

  it('finds one pack per container', () => {
    expect(containers.map((container) => container.key)).toEqual([`${backpack}#1`, `${backpack}#2`]);
  });

  it('says when a container arrives with other things beside it', () => {
    expect(arrivesLoose([{ ref: backpack }, { ref: torch }], itemOf)).toBe(true);
    // A text item counts as something beside it
    expect(arrivesLoose([{ ref: backpack }, { name: 'A letter' }], itemOf)).toBe(true);
    expect(arrivesLoose([{ ref: backpack }], itemOf)).toBe(false);
    expect(arrivesLoose([{ ref: rope }, { ref: torch }], itemOf)).toBe(false);
  });

  it('packs, moves and unpacks without packing more than is held', () => {
    let packs = packItem({}, `${backpack}#1`, { ref: torch }, 3, 5);
    expect(packedCount(packs, { ref: torch })).toBe(3);
    // Five held, three packed: asking for five more moves the loose two and two from pack 1
    packs = packItem(packs, `${backpack}#2`, { ref: torch }, 4, 5);
    expect(packs[`${backpack}#2`].items).toEqual([{ ref: torch, quantity: 4 }]);
    expect(packedCount(packs, { ref: torch })).toBe(5);
    packs = unpackItem(packs, `${backpack}#2`, { ref: torch }, 4);
    expect(packedCount(packs, { ref: torch })).toBe(1);
    // Containers don't go into themselves
    expect(packItem(packs, `${backpack}#1`, { ref: backpack }, 1, 2)).toBe(packs);
  });

  it('never packs a piece that is worn', () => {
    const dagger = { ref: ref('item', 'dagger') };
    const [a, b] = [`${backpack}#1`, `${backpack}#2`];
    const quantities = (packs: ReturnType<typeof moveToPack>) => [a, b].map((key) => packs[key]?.items[0]?.quantity ?? 0);
    // Three held: one in hand, two in the first backpack
    let packs = moveToPack({}, a, dagger, 3, 1);
    expect(quantities(packs)).toEqual([2, 0]);
    packs = moveToPack(packs, b, dagger, 3, 1);
    expect(quantities(packs)).toEqual([0, 2]);
    packs = moveToPack(packs, a, dagger, 3, 1);
    expect(quantities(packs)).toEqual([2, 0]);
    // Dragged from the pack: all of it there; from the hand: that one
    expect(quantities(moveToPack(packs, b, { ...dagger, from: a }, 3, 1))).toEqual([0, 2]);
    expect(quantities(moveToPack(packs, b, { ...dagger, fromSlot: 'mainHand' }, 3, 1))).toEqual([2, 1]);
    // All of them worn: nothing moves
    expect(moveToPack({}, a, dagger, 1, 1)).toEqual({});
  });

  it('knows the condition of each container', () => {
    expect(containersOf([{ ref: backpack, quantity: 1, condition: 'worn' }, { ref: backpack, quantity: 1 }], itemOf).map(({ key, condition }) => [key, condition])).toEqual([
      [`${backpack}#1`, 'worn'],
      [`${backpack}#2`, undefined],
    ]);
  });

  it('drops packs of lost containers and clamps to holdings', () => {
    const packs = renamePack(assignPack(packItem({}, `${backpack}#2`, { ref: torch }, 5, 5), `${backpack}#2`, 'pony'), `${backpack}#2`, ' Mule bags ');
    expect(packs[`${backpack}#2`]).toMatchObject({ name: 'Mule bags', companion: 'pony' });
    const now = packsNow(packs, containers.slice(0, 1), () => 5);
    expect(now[`${backpack}#2`]).toBeUndefined();
    expect(packsNow(packs, containers, () => 2)[`${backpack}#2`].items).toEqual([{ ref: torch, quantity: 2 }]);
    expect(parsePacks(packs)).toEqual(packs);
    expect(parsePacks({ nope: { items: [] } })).toBeNull();
  });

  it('tells what goes along with a container', () => {
    const packs = { [`${backpack}#1`]: { items: [{ ref: rope, quantity: 1 }, { ref: torch, quantity: 3 }] }, [`${backpack}#2`]: { items: [{ ref: torch, quantity: 2 }] } };
    const both = [1, 2].map((index) => ({ key: `${backpack}#${index}`, ref: backpack, index, capacity: 30 }));
    expect(contentsOf(packs, both, { ref: backpack }, 0)).toEqual([]);
    expect(contentsOf(packs, both, { ref: backpack }, 1)).toEqual([{ ref: torch, quantity: 2 }]);
    expect(contentsOf(packs, both, { ref: backpack }, 2)).toEqual([{ ref: rope, quantity: 1 }, { ref: torch, quantity: 5 }]);
    expect(contentsOf(packs, both, { ref: backpack, condition: 'worn' }, 1)).toEqual([]);
  });
});

describe('item use', () => {
  it('sorts SRD items into roleplay items and items with an effect', () => {
    expect(itemUse(itemOf(ref('item', 'ink')))).toEqual({ category: 'gear' });
    expect(itemUse(itemOf(ref('item', 'rations'))).consume?.verb).toBe('eat');
    expect(itemUse(itemOf(ref('item', 'oil'))).consume).toBeUndefined();
    expect(itemUse(itemOf(ref('item', 'robe'))).slots).toEqual(['cloak']);
    expect(itemUse({ data: { use: { category: 'consumable', consume: { verb: 'eat' } } } }).consume?.verb).toBe('eat');
  });

  it('refills a lantern in hand with Oil only', () => {
    const lantern = ref('item', 'hooded-lantern');
    const worn = { offHand: { ref: lantern } };
    expect(canRefuel(worn, 'offHand', itemOf(ref('item', 'oil')), itemOf)).toBe(true);
    expect(canRefuel(worn, 'offHand', itemOf(rope), itemOf)).toBe(false);
    expect(canRefuel({ offHand: { ref: torch } }, 'offHand', itemOf(ref('item', 'oil')), itemOf)).toBe(false);
    expect(refuel(worn, 'offHand', itemOf).offHand).toEqual({ ref: lantern, fuel: 6 });
  });
});
