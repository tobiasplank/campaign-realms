import { describe, expect, it } from 'vitest';
import { diffBuilds, diffSheets } from '../diff.ts';
import { fighterBuild, ref } from './fixtures.ts';

describe('sheet diff', () => {
  it('finds no changes in an identical build', () => {
    expect(diffBuilds(fighterBuild(), fighterBuild())).toEqual([]);
  });

  it('lists changed decisions', () => {
    const before = fighterBuild();
    const after = fighterBuild();
    after.level = 2;
    after.species = ref('species', 'dwarf');
    after.abilities = { method: 'point-buy', base: { ...before.abilities!.base, str: 14 } };
    after.backgroundBonus = { str: 1, con: 1, dex: 1 };
    after.choices['class.skills'] = ['perception', 'athletics'];
    after.hitPoints = { method: 'rolled', rolls: [7] };
    after.purchases = [{ item: ref('item', 'rope'), quantity: 2 }];
    expect(diffBuilds(before, after)).toEqual([
      { field: 'level', before: 1, after: 2 },
      { field: 'species', before: ref('species', 'human'), after: ref('species', 'dwarf') },
      { field: 'abilityMethod', before: 'standard-array', after: 'point-buy' },
      { field: 'ability', ability: 'str', before: 15, after: 14 },
      { field: 'backgroundBonus', ability: 'str', before: 2, after: 1 },
      { field: 'backgroundBonus', ability: 'dex', before: 0, after: 1 },
      { field: 'choice', slot: 'class.skills', added: ['athletics'], removed: ['insight'] },
      { field: 'hitPoints', before: [], after: [7] },
      { field: 'purchase', item: ref('item', 'rope'), before: 0, after: 2 },
    ]);
  });

  it('reports removed slots and changed notes', () => {
    const before = fighterBuild();
    const after = fighterBuild();
    delete after.choices.languages;
    const changes = diffSheets({ version: 1, build: before, notes: 'a' }, { version: 1, build: after, notes: 'b' });
    expect(changes).toEqual([
      { field: 'choice', slot: 'languages', added: [], removed: [ref('language', 'elvish'), ref('language', 'dwarvish')] },
      { field: 'notes' },
    ]);
  });
});

describe('companion diff', () => {
  const sheet = (companions?: { id: string; creature: string; name: string }[]) => ({ version: 1 as const, build: fighterBuild(), notes: '', ...(companions ? { companions } : {}) });
  const horse = { id: 'abc', creature: 'srd:monster:riding-horse', name: 'Storm' };

  it('lists added, renamed and removed companions', () => {
    expect(diffSheets(sheet(), sheet([horse]))).toEqual([{ field: 'companion', creature: horse.creature, before: null, after: 'Storm' }]);
    expect(diffSheets(sheet([horse]), sheet([{ ...horse, name: 'Thunder' }]))).toEqual([{ field: 'companion', creature: horse.creature, before: 'Storm', after: 'Thunder' }]);
    expect(diffSheets(sheet([horse]), sheet())).toEqual([{ field: 'companion', creature: horse.creature, before: 'Storm', after: null }]);
    expect(diffSheets(sheet([horse]), sheet([horse]))).toEqual([]);
  });
});
