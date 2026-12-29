import { describe, expect, it } from 'vitest';
import { de as german } from '../../../i18n/de';
import { en as english } from '../../../i18n/en';
import { SKILL_ABILITY } from '../../srd/vocabulary';
import { checkEntries, findChecks } from '../checks';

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
});
