import { describe, expect, it } from 'vitest';
import itemTable from '../../../data/srd/5.2.1/items.json';
import monsterTable from '../../../data/srd/5.2.1/monsters.json';
import { attackOptionsOf } from '../../encounters/sources';
import { blockAttacks } from '../../encounters/blockAttacks';
import { createRulesContent } from '../../rules/srd521/content';
import type { SheetContext } from '../../rules/srd521/derive';
import { parseContentData, type NpcBlock } from '../../srd/schema';
import { recordOf } from '../../validate';
import { blockSheet } from '../blockSheet';
import { activeBlock, allResting, blockWeapons, keepUses, withoutUses, withUse } from '../blockUses';
import { blockGear } from '../gearFill';
import { limitedEntries, npcStatBlockSheet, parseNpcStatBlockSheet } from '../statBlock';

const content = createRulesContent(itemTable.map((row) => ({ kind: 'item' as const, slug: row.slug, name: row.name, data: row.data })));
const monster = (slug: string) => parseContentData('monster', monsterTable.find((row) => row.slug === slug)!.data)!;
const captain: NpcBlock = monster('bandit-captain');
const own = (name: string) => name;
const weaponsOf = (data: NpcBlock, ...carried: string[]) =>
  blockWeapons(data, blockSheet(data, { skill: own, sense: own }), blockGear(data, content), { carried: carried.map((slug) => ({ item: `srd:item:${slug}`, quantity: 1 })) } as SheetContext, [], content);
const nameOf = (ref: string) => content.get('item', ref)?.name;
const at = (data: NpcBlock, name: string) => `actions:${data.sections.actions!.entries.findIndex((entry) => entry.name.en === name)}`;
const [scimitar, pistol, multi] = ['Scimitar', 'Pistol', 'Multiattack'].map((name) => at(captain, name));

describe('what an NPC does with an entry', () => {
  it('stands in its copy and leaves the values alone', () => {
    const changed = withUse(withUse(captain, pistol, 'rest'), scimitar, 'weapon');
    expect(withoutUses(changed)).toEqual(captain);
    expect(withUse(withUse(changed, pistol, undefined), scimitar, undefined)).toEqual(captain);
    expect(captain).toEqual(monster('bandit-captain'));
  });

  it('is read back, and nothing else is', () => {
    const sheet = (use: unknown) => JSON.parse(JSON.stringify(npcStatBlockSheet({ en: 'Captain' }, withUse(captain, scimitar, use as 'rest'), 'srd')));
    for (const use of ['rest', 'weapon']) expect(parseNpcStatBlockSheet(sheet(use))).toEqual(sheet(use));
    for (const use of ['asleep', 1, true]) expect(parseNpcStatBlockSheet(sheet(use))).toBeNull();
  });

  it('goes on with new values of the same creature, by name', () => {
    const changed = withUse(withUse(captain, pistol, 'rest'), scimitar, 'weapon');
    const [first, ...others] = captain.sections.actions!.entries;
    const next = { ...captain, armorClass: 17, sections: { ...captain.sections, actions: { entries: [...others, first, { name: { en: 'Kick' }, text: { en: 'Kicks.' } }] } } };
    const kept = keepUses(changed, next);
    expect(kept.armorClass).toBe(17);
    expect(kept.sections.actions!.entries.map(({ name, use }) => [name.en, use])).toEqual([...others, first].map(({ name }) => [name.en, { Pistol: 'rest', Scimitar: 'weapon' }[name.en!]]).concat([['Kick', undefined]]));
  });

  it('leaves out what rests, and the uses of the rest keep their names', () => {
    expect(activeBlock(captain)).toEqual(captain);
    expect(activeBlock(allResting(captain)).sections).toEqual({});
    const dragon = monster('adult-red-dragon');
    const active = activeBlock(withUse(dragon, 'actions:0', 'rest'));
    expect(active.sections.actions!.entries).toHaveLength(dragon.sections.actions!.entries.length - 1);
    expect(limitedEntries(active).map(({ key }) => key)).toEqual(limitedEntries(dragon).map(({ key }) => key));
  });
});

describe('attacks with what an NPC carries', () => {
  it('have the plain values of the weapon, with the abilities of the stat block', () => {
    // Strength +2, Proficiency Bonus +2
    expect(weaponsOf(captain, 'club').own).toMatchObject([{ ref: 'srd:item:club', attackBonus: 4, damage: '1d4+2', damageType: 'bludgeoning' }]);
  });

  it('are no attack of their own while the stat block has one with that weapon', () => {
    const { own: extra, linked } = weaponsOf(captain, 'club', 'scimitar');
    expect(extra.map(({ ref }) => ref)).toEqual(['srd:item:club']);
    expect(linked.get(scimitar)).toMatchObject({ held: true, attack: { attackBonus: 5, damage: '1d6+3' } });
    expect(linked.get(pistol)).toMatchObject({ held: false });
    const resting = weaponsOf(withUse(captain, scimitar, 'rest'), 'club', 'scimitar');
    expect(resting.own.map(({ ref }) => ref)).toEqual(expect.arrayContaining(['srd:item:club', 'srd:item:scimitar']));
    expect(resting.linked.has(scimitar)).toBe(false);
  });

  it('are none for what is no weapon', () => {
    expect(weaponsOf(captain, 'shield').own).toEqual([]);
  });
});

describe('the same in a fight', () => {
  const plain = attackOptionsOf(recordOf(captain), 'en');
  const names = (data: NpcBlock, ...carried: string[]) => blockAttacks(data, weaponsOf(data, ...carried), nameOf, 'en').attacks?.map(({ name }) => name);

  it('changes nothing without weapons of their own', () => {
    expect(blockAttacks(captain, null, nameOf, 'en')).toEqual(plain);
    expect(blockAttacks(captain, weaponsOf(captain, 'scimitar', 'pistol'), nameOf, 'en')).toEqual(plain);
  });

  it('leaves out what rests and brings the carried weapon', () => {
    expect(names(captain, 'club')).toEqual([...plain.attacks!.map(({ name }) => name), 'Club']);
    const freed = withUse(allResting(captain), multi, 'rest');
    expect(blockAttacks(freed, weaponsOf(freed, 'club'), nameOf, 'en')).toEqual({ attacks: [expect.objectContaining({ name: 'Club', toHit: 4, damage: '1d4+2' })] });
    expect(blockAttacks(freed, weaponsOf(freed), nameOf, 'en')).toEqual({});
  });

  it('keeps Multiattack with the attack that is left', () => {
    const multiOf = (data: NpcBlock) => blockAttacks(data, null, nameOf, 'en').multi;
    expect(multiOf(captain)).toEqual(['Scimitar', 'Scimitar']);
    expect(multiOf(withUse(captain, scimitar, 'rest'))).toEqual(['Pistol', 'Pistol']);
    const bugbear: NpcBlock = monster('bugbear-stalker');
    expect(multiOf(bugbear)).toEqual(['Javelin', 'Javelin']);
    expect(multiOf(withUse(bugbear, at(bugbear, 'Javelin'), 'rest'))).toEqual(['Morningstar', 'Morningstar']);
    expect(multiOf(withUse(withUse(bugbear, at(bugbear, 'Javelin'), 'rest'), at(bugbear, 'Morningstar'), 'rest'))).toBeUndefined();
  });

  it('gives an attack the values of its weapon only when asked', () => {
    const strong = { ...captain, sections: { ...captain.sections, actions: { ...captain.sections.actions!, entries: captain.sections.actions!.entries.map((entry) => (entry.name.en === 'Scimitar' ? { ...entry, text: { en: 'Melee Attack Roll: +9, reach 5 ft. Hit: 20 (3d10 + 4) Slashing damage.' } } : entry)) } } };
    const hit = (data: NpcBlock) => blockAttacks(data, weaponsOf(data, 'scimitar'), nameOf, 'en').attacks?.find(({ name }) => name === 'Scimitar');
    expect(hit(strong)).toMatchObject({ toHit: 9 });
    expect(hit(withUse(strong, scimitar, 'weapon'))).toMatchObject({ toHit: 5, damage: '1d6+3' });
  });
});
