import { describe, expect, it } from 'vitest';
import { srd, ref } from './fixtures';
import { addDice, readSpellFacts, spellAt, spellFacts, timesDice } from '../spellFacts';
import { spellAction } from '../../../encounters/spellActions';
import { validateContentData } from '../../../srd/schema';
import { parseWire } from '../../../api/wire';
import { spellFactsWire } from '../../../srd/spellFactsWire';

const facts = (slug: string) => spellFacts(srd.get('spell', ref('spell', slug))?.description.en);

describe('spell facts from the rules text', () => {
  it('reads saves, damage, areas and the higher-level dice', () => {
    expect(facts('fireball')).toMatchObject({ save: 'dex', damage: [{ dice: '8d6', type: 'fire' }], area: { shape: 'sphere', size: 20 }, upcast: { kind: 'dice', dice: '1d6', target: 'damage' } });
    expect(facts('lightning-bolt').area).toEqual({ shape: 'line', size: 100, width: 5 });
    expect(facts('burning-hands').area).toEqual({ shape: 'cone', size: 15 });
    expect(facts('hold-person')).toMatchObject({ save: 'wis', conditions: ['paralyzed'], upcast: { kind: 'targets', count: 1, noun: 'target' } });
  });

  it('reads spell attacks, healing and damage of a chosen type', () => {
    expect(facts('guiding-bolt')).toMatchObject({ attack: 'ranged', damage: [{ dice: '4d6', type: 'radiant' }] });
    expect(facts('cure-wounds')).toMatchObject({ heal: { dice: '2d8', modifier: true }, upcast: { kind: 'dice', dice: '2d8', target: 'healing' } });
    expect(facts('chromatic-orb').damage).toEqual([{ dice: '3d8' }]);
  });

  it('computes higher slots and cantrip levels', () => {
    expect(spellAt(facts('fireball'), 3, 5, 9).damage[0].dice).toBe('10d6');
    expect(spellAt(facts('cure-wounds'), 1, 3, 5).heal?.dice).toBe('6d8');
    expect(spellAt(facts('magic-missile'), 1, 3, 5).more).toEqual({ count: 2, noun: 'dart' });
    expect(spellAt(facts('fog-cloud'), 1, 2, 5).area?.size).toBe(40);
    expect(spellAt(facts('heal'), 6, 8, 11).heal?.dice).toBe('90');
    expect(spellAt(facts('fire-bolt'), 0, 0, 11).damage[0].dice).toBe('3d10');
    expect(spellAt(facts('fire-bolt'), 0, 0, 4).damage[0].dice).toBe('1d10');
    expect(spellAt(facts('eldritch-blast'), 0, 0, 17).more).toEqual({ count: 3, noun: 'beam' });
  });

  it('adds dice', () => {
    expect(addDice('3d6', '1d6', 2)).toBe('5d6');
    expect(addDice('1d4 + 1', '1d4', 1)).toBe('2d4 + 1');
    expect(addDice('3d6', '1d8', 2)).toBe('3d6 + 2d8');
  });
});

describe('stored facts of campaign spells (M5)', () => {
  // "Test frost" is invented; its text is German on purpose, the facts don't need it
  const text = 'Eine Kugel aus Testfrost mit 10 Fuß Radius.';
  const stored = { save: { ability: 'con' as const, half: true }, damage: [{ dice: '4d6', type: 'cold' as const }], conditions: ['restrained' as const], higher: { dice: '1d6', target: 'damage' as const } };

  it('prefers the stored facts over the text', () => {
    const facts = spellFacts(text, stored);
    expect(facts).toMatchObject({ save: 'con', half: true, damage: [{ dice: '4d6', type: 'cold' }], conditions: ['restrained'], upcast: { kind: 'dice', dice: '1d6', target: 'damage' } });
    expect(spellFacts(text).damage).toEqual([]);
    expect(spellAt(facts, 2, 4, 5).damage).toEqual([{ dice: '6d6', type: 'cold' }]);
    // The encounter action takes the save and half damage from the stored facts
    const stats = { key: 'class', kind: 'class' as const, ref: 'srd:class:wizard', saveDc: 13, attackBonus: 5, modifier: 3 };
    const action = spellAction(text, 2, 2, 5, stats, 2, 'Test frost', false, stored);
    expect(action.save).toMatchObject({ ability: 'con', dc: 13, half: true });
    expect(action.damage).toBe('4d6');
  });

  it('parses stored facts strictly', () => {
    const spell = { level: 2, school: 'evocation', classes: ['wizard'], castingTime: { en: 'Action' }, ritual: false, range: { en: '60 feet' }, components: ['V'], concentration: false, duration: { en: 'Instantaneous' } };
    const check = (facts: unknown) => validateContentData('spell', { ...spell, facts }, ['en']);
    expect(check(stored)).toEqual([]);
    expect(check({ attack: 'ranged', heal: { dice: '2d8', modifier: true } })).toEqual([]);
    expect(check({})).not.toEqual([]);
    expect(check({ damage: [{ dice: 'd6', type: 'cold' }] })).not.toEqual([]);
    expect(check({ damage: [{ dice: '2d6', type: 'cold' }, { dice: '2d6', type: 'fire' }, { dice: '1d6', type: 'acid' }] })).not.toEqual([]);
    expect(check({ save: { ability: 'con' } })).not.toEqual([]);
    expect(check({ attack: 'touch' })).not.toEqual([]);
    expect(check({ higher: { dice: '1d6', target: 'range' } })).not.toEqual([]);
    expect(check({ ...stored, area: 20 })).not.toEqual([]);
  });
});

describe('darts, rays and beams', () => {
  const factsOf = (slug: string) => readSpellFacts(srd.get('spell', ref('spell', slug))?.description?.en);

  it('counts them with their damage, also at higher levels', () => {
    const missile = factsOf('magic-missile');
    expect(spellAt(missile, 1, 1, 1).shots).toBe(3);
    expect(spellAt(missile, 1, 3, 5).shots).toBe(5);
    expect(spellAt(factsOf('scorching-ray'), 2, 3, 5).shots).toBe(4);
    expect(spellAt(factsOf('eldritch-blast'), 0, 0, 1).shots).toBeUndefined();
    expect(spellAt(factsOf('eldritch-blast'), 0, 0, 5).shots).toBe(2);
    expect(factsOf('fireball').shots).toBeUndefined();
  });

  it('rolls darts that hit together at once', () => {
    expect(timesDice('1d4 + 1', 3)).toBe('3d4 + 3');
    expect(timesDice('2d6', 1)).toBe('2d6');
  });

  it('comes through the wire', () => {
    expect(parseWire(spellFactsWire, JSON.parse(JSON.stringify(factsOf('magic-missile'))))?.shots).toBe(3);
  });
});
