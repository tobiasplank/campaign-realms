/** Giving an NPC the values of a stat block: attacks are linked once, the creature is only told to DM roles */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import itemTable from '../../../data/srd/5.2.1/items.json';
import monsterTable from '../../../data/srd/5.2.1/monsters.json';
import { parseContentData, type MonsterData } from '../../srd/schema';

const srd = vi.hoisted(() => ({ items: new Map<string, unknown>(), fails: false }));
vi.mock('../../srd/entries', () => ({
  srdEntries: async () => {
    if (srd.fails) throw new Error('offline');
    return srd.items;
  },
}));

import { copyOf, givenValues, ownValues, valuesPrint } from '../given';
import { parseNpcBase } from '../secret';
import { parseNpcStatBlockSheet } from '../statBlock';

const ASSIGNED = '0193a1b2-0000-7000-8000-00000000c0de';
const NAME = { en: 'Goblin Warrior' };
const goblin = () => parseContentData('monster', monsterTable.find((row) => row.slug === 'goblin-warrior')!.data)!;
const links = (data: MonsterData) => (data.sections.actions?.entries ?? []).map((entry) => entry.item);
const bare = (data: MonsterData) => ({ ...data, sections: { ...data.sections, actions: { ...data.sections.actions, entries: (data.sections.actions?.entries ?? []).map(({ item: _item, ...entry }) => entry) } } }) as MonsterData;
/** As the creature editor stores it on a German page */
const german = (data: MonsterData): MonsterData => JSON.parse(JSON.stringify(data), (_key, value) => (value && typeof value === 'object' && 'en' in value && 'de' in value ? { de: value.de } : value)) as MonsterData;

beforeEach(() => {
  srd.items = new Map(itemTable.map((row) => [row.slug, row]));
  srd.fails = false;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('values an NPC is given', () => {
  it('links the attacks and tells only the note where they come from', async () => {
    const { sheet, base } = givenValues(await copyOf('srd:goblin-warrior', NAME, goblin()), 'srd', ASSIGNED);
    expect(links(sheet.statBlock)).toEqual(expect.arrayContaining(['scimitar', 'shortbow']));
    expect(parseNpcStatBlockSheet(sheet)).toEqual(sheet);
    expect(sheet.assigned).toBe(ASSIGNED);
    expect(JSON.stringify(sheet)).not.toContain('srd:goblin-warrior');
    expect(base).toEqual({ assigned: ASSIGNED, ref: 'srd:goblin-warrior', print: await valuesPrint(goblin()) });
    expect(parseNpcBase(base)).toEqual(base);
  });

  it('keeps a link away that was taken away before the values are stored', async () => {
    const copy = await copyOf('srd:goblin-warrior', NAME, goblin());
    const { sheet } = givenValues({ ...copy, data: bare(copy.data) }, 'srd', ASSIGNED);
    expect(links(sheet.statBlock).some(Boolean)).toBe(false);
  });

  it('has one fingerprint for equal values in any order, and another for others', async () => {
    const data = goblin();
    const turned = Object.fromEntries(Object.entries(data).reverse()) as unknown as MonsterData;
    expect(await valuesPrint(turned)).toBe(await valuesPrint(data));
    expect(await valuesPrint({ ...data, armorClass: data.armorClass + 1 })).not.toBe(await valuesPrint(data));
  });

  it('links values without a creature too, and marks them', async () => {
    const { sheet, base } = await ownValues(NAME, goblin(), 'new', ASSIGNED);
    expect(links(sheet.statBlock)).toContain('scimitar');
    expect([sheet.assigned, base]).toEqual([ASSIGNED, null]);
  });

  it('stores them unmarked when the items are out of reach, so the next edit links them', async () => {
    srd.fails = true;
    const { sheet, base } = await ownValues(NAME, goblin(), 'new', ASSIGNED);
    expect(sheet).not.toHaveProperty('assigned');
    expect([sheet.statBlock, base]).toEqual([goblin(), null]);
    await expect(copyOf('srd:goblin-warrior', NAME, goblin())).rejects.toThrow('offline');
  });

  it('links a creature that stands there in German only', async () => {
    const { sheet, base } = givenValues(await copyOf('campaign:0193a1b2-0000-7000-8000-00000000beef', { de: 'Goblin-Krieger' }, german(goblin())), 'creature', ASSIGNED);
    expect(links(sheet.statBlock)).toEqual(expect.arrayContaining(['scimitar', 'shortbow']));
    expect([sheet.assigned, base?.assigned]).toEqual([ASSIGNED, ASSIGNED]);
  });

  it('leaves one unmarked that can not be read here, so the next edit links it', async () => {
    srd.items = new Map(itemTable.map((row) => [row.slug, { ...row, name: { en: row.name.en } }]));
    const { sheet, base } = givenValues(await copyOf('campaign:0193a1b2-0000-7000-8000-00000000beef', { de: 'Goblin-Krieger' }, german(goblin())), 'creature', ASSIGNED);
    expect(sheet).not.toHaveProperty('assigned');
    expect(base).toBeNull();
    srd.items = new Map(itemTable.map((row) => [row.slug, row]));
    const again = await ownValues(sheet.name, sheet.statBlock, sheet.source, ASSIGNED);
    expect(links(again.sheet.statBlock)).toContain('scimitar');
    expect(again.sheet.assigned).toBe(ASSIGNED);
  });
});
