import { describe, expect, it } from 'vitest';
import { de as german } from '../../../i18n/de';
import { en as english } from '../../../i18n/en';
import { SKILL_ABILITY } from '../../srd/vocabulary';
import { checkEntries, checkGroups, creatureChecks, findChecks } from '../checks';

const names = (query: string, dictionary = german, locale = 'de') => findChecks(checkEntries(null, dictionary, SKILL_ABILITY, locale), query).map((entry) => entry.key);

describe('the search for checks', () => {
  it('lists 18 skills, six ability checks and six saving throws', () => {
    expect(names('')).toHaveLength(30);
  });

  it('finds a check by the word people use for it', () => {
    expect(names('versteck')).toEqual(['skill:stealth']);
    expect(names('schleichen')).toEqual(['skill:stealth']);
    expect(names('klettern')).toEqual(['skill:athletics']);
    expect(names('hide', english, 'en')).toEqual(['skill:stealth']);
  });

  it('finds saving throws by ability and kind', () => {
    expect(names('rettungswurf weisheit')).toEqual(['save:wis']);
    expect(names('gibt es nicht')).toEqual([]);
  });

  it('takes the checks of a creature from its stat block', () => {
    const chase = { run: 3, stealth: 6, perception: 9, speed: 30, conSave: 0, mods: { str: -1, dex: 2, con: 0, int: 0, wis: -1, cha: -1 }, skills: { stealth: 6 } };
    const values = creatureChecks({ chase, saves: { dex: 4 } }, SKILL_ABILITY);
    const of = (key: string) => checkEntries(values, german, SKILL_ABILITY, 'de').find((entry) => entry.key === key)?.modifier;
    expect(['skill:stealth', 'skill:acrobatics', 'check:str', 'save:dex', 'save:wis'].map(of)).toEqual([6, 2, -1, 4, -1]);
    expect(creatureChecks({ chase: { ...chase, mods: undefined }, saves: {} }, SKILL_ABILITY)).toBeNull();
    expect(creatureChecks({ chase: { ...chase, mods: { str: 1 } }, saves: {} }, SKILL_ABILITY)).toBeNull();
    expect(creatureChecks({ chase: null, saves: {} }, SKILL_ABILITY)).toBeNull();
  });

  it('puts the skills of a fight first, and a search under one heading', () => {
    const all = checkEntries(null, german, SKILL_ABILITY, 'de');
    const groups = (query: string) => checkGroups(findChecks(all, query)).map(({ group, entries }) => [group, entries.length]);
    expect(groups('')).toEqual([['often', 6], ['more', 12], ['check', 6], ['save', 6]]);
    expect(groups('klettern')).toEqual([['skill', 1]]);
  });
});
