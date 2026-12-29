import { describe, expect, it } from 'vitest';
import itemTable from '../../../data/srd/5.2.1/items.json';
import monsterTable from '../../../data/srd/5.2.1/monsters.json';
import { defaultCurrencyBook } from '../../campaign/currency';
import { parseInventoryChange, type CountedChange } from '../../campaign/inventory';
import { emptyPlayState } from '../../play/state';
import { createRulesContent } from '../../rules/srd521/content';
import { parseContentData } from '../../srd/schema';
import { isUuid } from '../../validate';
import { withAttackLinks } from '../creatureGear';
import { attacksWithout, blockGear, declinedGear, gearChangeId, gearStep, goneItems, idOfGear, missingGear, withoutAssumed } from '../gearFill';

const NPC = '0193a1b2-0000-7000-8000-000000000001';
const ASSIGNED = '0193a1b2-0000-7000-8000-00000000c0de';
const content = createRulesContent(itemTable.map((row) => ({ kind: 'item' as const, slug: row.slug, name: row.name, data: row.data })));
const monster = (slug: string) => parseContentData('monster', monsterTable.find((row) => row.slug === slug)!.data)!;
const book = defaultCurrencyBook();
const change = (id: string, items: CountedChange['items']): CountedChange => ({ v: 1, id, characterId: NPC, coins: {}, items, reason: '' }) as unknown as CountedChange;
const item = (slug: string, quantity = 1) => ({ ref: `srd:item:${slug}`, quantity });

describe('the gear of a stat block', () => {
  it('is carried, with weapon and armor in their places', () => {
    const { items, equipped } = blockGear(monster('bandit-captain'), content);
    expect(items).toEqual(expect.arrayContaining([item('pistol'), item('scimitar'), item('studded-leather-armor')]));
    expect(items).toHaveLength(3);
    expect(equipped).toMatchObject({ chest: { ref: 'srd:item:studded-leather-armor' }, mainHand: { ref: 'srd:item:scimitar' } });
  });

  it('is nothing for a dragon, and leaves out what the campaign does not have', () => {
    expect(blockGear(monster('adult-red-dragon'), content)).toMatchObject({ items: [], equipped: {} });
    expect(blockGear(monster('bandit-captain'), createRulesContent([]))).toMatchObject({ items: [], equipped: {} });
  });

  it('brings the item of a linked attack the Gear line leaves out', () => {
    const data = monster('wolf');
    const linked = withAttackLinks(data, [{ section: 'actions', index: 0, name: 'Bite', item: 'dagger' }]);
    expect(blockGear(linked, content).items).toEqual([item('dagger')]);
  });

  it('is missing only as far as the NPC does not hold it', () => {
    const { items } = blockGear(monster('guard-captain'), content);
    const held = [change('a', [item('javelin', 4), item('longsword'), item('shield')]), change('b', [item('shield', -1)])];
    expect(missingGear(items, held, book)).toEqual(expect.arrayContaining([item('javelin', 2), item('shield')]));
    expect(missingGear(items, held, book).some((line) => 'ref' in line && line.ref.endsWith('longsword'))).toBe(false);
  });

  it('has one entry for each set of values, whoever adds it', async () => {
    const id = await gearChangeId(NPC, ASSIGNED);
    expect(isUuid(id)).toBe(true);
    expect(await gearChangeId(NPC.toUpperCase(), ASSIGNED)).toBe(id);
    expect(await gearChangeId(NPC, null)).not.toBe(id);
  });
});

describe('new values while the page is open', () => {
  it('never go under the id of the old ones', () => {
    const old = { npcId: NPC, assigned: ASSIGNED, id: 'old' };
    const next = '0193a1b2-0000-7000-8000-00000000c0df';
    expect(idOfGear(old, NPC, ASSIGNED)).toBe('old');
    expect(idOfGear(old, NPC, next)).toBeNull();
    expect(idOfGear({ ...old, assigned: null }, NPC, ASSIGNED)).toBeNull();
    expect(idOfGear(old, next, ASSIGNED)).toBeNull();
    expect(idOfGear(null, NPC, null)).toBeNull();
  });
});

describe('worn as the stat block has it', () => {
  const assumed = { mainHand: { ref: 'srd:item:scimitar' } };
  const play = emptyPlayState();
  it('is not stored with a change of something else', () => {
    expect(withoutAssumed(play, { ...play, notes: 'x', equipped: { ...assumed } }, assumed)).toEqual({ ...play, notes: 'x' });
  });
  it('is stored once somebody changed it, also when taken off', () => {
    expect(withoutAssumed(play, { ...play, equipped: {} }, assumed).equipped).toEqual({});
    const chosen = { ...play, equipped: assumed };
    expect(withoutAssumed(chosen, { ...chosen, notes: 'x' }, assumed).equipped).toEqual(assumed);
  });
});

describe('when it is added', () => {
  const missing = [item('scimitar')];
  it('comes by itself only with new values of an NPC that never had anything', () => {
    expect(gearStep(ASSIGNED, 'id', missing, { changes: [], unreadable: 0 })).toBe('fill');
    expect(gearStep(null, 'id', missing, { changes: [], unreadable: 0 })).toBe('offer');
    expect(gearStep(ASSIGNED, 'id', missing, { changes: [change('x', [item('rope')])], unreadable: 0 })).toBe('offer');
  });

  it('never comes back once it was added, nor beside entries nobody can read', () => {
    expect(gearStep(ASSIGNED, 'id', missing, { changes: [change('id', missing), change('x', [item('scimitar', -1)])], unreadable: 0 })).toBe('done');
    expect(gearStep(ASSIGNED, 'id', missing, { changes: [], unreadable: 1 })).toBe('done');
    expect(gearStep(ASSIGNED, 'id', [], { changes: [], unreadable: 0 })).toBe('done');
  });
});

describe('gear that is not wanted, and gear that is gone', () => {
  const missing = [item('scimitar'), item('javelin', 3)];
  const declined = change('id', declinedGear(missing));

  it('changes nothing and is not offered again', () => {
    expect(missingGear(missing, [declined], book)).toEqual(missing);
    expect(gearStep(ASSIGNED, 'id', missing, { changes: [declined], unreadable: 0 })).toBe('done');
    expect(goneItems([declined], book).size).toBe(0);
    const stored = { v: 2, id: ASSIGNED, characterId: NPC, coins: {}, items: declinedGear(missing), reason: '' };
    expect(parseInventoryChange(stored)).toEqual(stored);
  });

  it('marks the attacks made with it, also in values without stored links', () => {
    const data = monster('bandit-captain');
    expect(data.sections.actions!.entries.some((entry) => entry.item)).toBe(false);
    const at = data.sections.actions!.entries.findIndex((entry) => entry.name.en === 'Scimitar');
    expect([...attacksWithout(blockGear(data, content).attacks, new Set(['srd:item:scimitar']))]).toEqual([`actions:${at}`]);
  });

  it('is gone only once the last piece left', () => {
    const came = change('a', missing);
    expect(goneItems([came], book).size).toBe(0);
    expect([...goneItems([came, change('b', [item('scimitar', -1), item('javelin', -2)])], book)]).toEqual(['srd:item:scimitar']);
    expect(goneItems([came, change('b', [item('scimitar', -1)]), change('c', [item('scimitar')])], book).size).toBe(0);
  });
});
