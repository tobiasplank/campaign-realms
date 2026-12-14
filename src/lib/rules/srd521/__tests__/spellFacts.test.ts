import { describe, expect, it } from 'vitest';
import { srd, ref } from './fixtures';
import { addDice, spellAt, spellFacts } from '../spellFacts';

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
