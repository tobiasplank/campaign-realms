import { describe, expect, it } from 'vitest';
import monsters from '../../../data/srd/5.2.1/monsters.json';
import { emptyPlayState, heal, setCondition, setEquipped, setExhaustion, setPlayNotes, applyDamage } from '../../play/state';
import { parseContentData, type MonsterData } from '../../srd/schema';
import { asSheetPlay, blockLimits, blockSheet, fromSheetPlay, NO_VALUES, shortRestStatBlock, type PrintedNames } from '../blockSheet';
import { emptyStatBlockPlay, limitedEntries, setUsed, type NpcStatBlockPlay } from '../statBlock';

const monster = (slug: string): MonsterData => parseContentData('monster', monsters.find((entry) => entry.slug === slug)?.data)!;
const german: Record<string, string> = { athletics: 'Athletik', deception: 'Täuschen', 'animal-handling': 'Mit Tieren umgehen', darkvision: 'Dunkelsicht', blindsight: 'Blindsicht', tremorsense: 'Erschütterungssinn', truesight: 'Wahrblick' };
const names: PrintedNames = { skill: (skill) => german[skill] ?? skill, sense: (sense) => german[sense] };

describe('blockSheet', () => {
  it('takes the printed values as they are', () => {
    const sheet = blockSheet(monster('bandit-captain'), names);
    expect(sheet.armorClass.value).toBe(15);
    expect(sheet.initiative).toBe(3);
    expect(sheet.hitPoints.max).toBe(52);
    expect(sheet.abilities.str).toMatchObject({ score: 15, modifier: 2, save: 4, saveProficient: true });
    expect(sheet.abilities.con.saveProficient).toBe(false);
    expect(sheet.skills.athletics).toMatchObject({ bonus: 4, proficient: true, expertise: false });
    expect(sheet.skills.stealth).toMatchObject({ bonus: 3, proficient: false });
    expect(sheet.passivePerception).toBe(10);
    expect(sheet.size).toBe('medium');
  });

  it('reads senses, defenses and every way to move', () => {
    const sheet = blockSheet(monster('adult-red-dragon'), names);
    expect(sheet.darkvision).toBe(120);
    expect(sheet.creature?.senses).toEqual({ blindsight: 60 });
    expect(sheet.creature?.details.immunities?.en).toBe('Fire');
    expect(sheet.speeds).toEqual({ walk: 40, climb: 40, fly: 80 });
    expect(sheet.skills.perception).toMatchObject({ bonus: 13, proficient: true });
  });

  it('reads a creature whose lines are in the reader’s language only', () => {
    const data: MonsterData = { ...monster('bandit-captain'), details: { skills: { de: 'Athletik +7, Mit Tieren umgehen −1' }, senses: { de: 'Dunkelsicht 18 m; Passive Wahrnehmung 10' } } };
    const sheet = blockSheet(data, names);
    expect(sheet.skills.athletics).toMatchObject({ bonus: 7, expertise: true });
    expect(sheet.skills['animal-handling'].bonus).toBe(-1);
    expect(sheet.darkvision).toBe(60);
  });

  it('finds every printed skill of the SRD', () => {
    for (const { slug } of monsters) {
      const data = monster(slug);
      const listed = (data.details.skills?.en ?? '').split(',').filter((part) => /[+−–-]\d/.test(part)).length;
      const sheet = blockSheet(data, names);
      expect([slug, Object.values(sheet.skills).filter((skill) => skill.proficient).length]).toEqual([slug, listed]);
    }
  });
});

describe('the play state of a stat block on the sheet', () => {
  const data = monster('bandit-captain');
  const limits = blockLimits(data);
  const hurt: NpcStatBlockPlay = { ...emptyStatBlockPlay(), damage: 10, legendaryActions: 2, used: { 'actions:x': 1 }, encounter: { id: '018f0000-0000-7000-8000-000000000001', seq: 3 } };

  it('comes back unchanged', () => {
    const play: NpcStatBlockPlay = { ...hurt, conditions: ['prone'], notes: 'Hinkt. ', equipped: { mainHand: { ref: 'scimitar' } }, attuned: ['ring-of-protection'] };
    expect(fromSheetPlay(asSheetPlay(play), play)).toEqual(play);
  });

  it('takes damage, healing, conditions, worn items and notes over and keeps its own counters', () => {
    let next = applyDamage(asSheetPlay(hurt), limits, 5);
    next = heal(next, limits, 2);
    next = setCondition(next, 'poisoned', true);
    next = setEquipped(next, { chest: { ref: 'studded-leather-armor' } });
    next = setPlayNotes(next, 'Neu');
    expect(fromSheetPlay(next, hurt)).toEqual({ ...hurt, damage: 13, conditions: ['poisoned'], equipped: { chest: { ref: 'studded-leather-armor' } }, stowedFuel: {}, notes: 'Neu' });
  });

  it('leaves out what a stat block has no room for', () => {
    const next = applyDamage(applyDamage(setExhaustion(emptyPlayState(), 2), limits, 60), limits, 60);
    expect(fromSheetPlay(next, emptyStatBlockPlay())).toEqual({ ...emptyStatBlockPlay(), damage: 52 });
  });

  it('removes what is empty again', () => {
    const play: NpcStatBlockPlay = { ...emptyStatBlockPlay(), conditions: ['prone'], notes: 'Hinkt.' };
    expect(fromSheetPlay(setPlayNotes(setCondition(asSheetPlay(play), 'prone', false), ''), play)).toEqual(emptyStatBlockPlay());
  });
});

describe('shortRestStatBlock', () => {
  it('brings back only what a Short Rest brings back', () => {
    const data = monster('bandit-captain');
    const entry = (en: string) => ({ name: { en }, text: { en: 'Text.' } });
    const limited: MonsterData = { ...data, sections: { actions: { entries: [entry('Rally (Recharge after a Short or Long Rest)'), entry('Shout (2/Day)')] } } };
    const [rest, day] = limitedEntries(limited);
    const play = setUsed(setUsed(emptyStatBlockPlay(), rest.key, 1, rest.limit), day.key, 1, day.limit);
    expect(shortRestStatBlock(play, limited).used).toEqual({ [day.key]: 1 });
    expect(shortRestStatBlock(setUsed(emptyStatBlockPlay(), rest.key, 1, rest.limit), limited)).toEqual(emptyStatBlockPlay());
  });
});

it('has a sheet for someone without values', () => {
  expect(NO_VALUES.classes).toEqual([]);
  expect(NO_VALUES.creature).toBeUndefined();
});
