import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { de as german } from '../../../i18n/de';
import { en as english } from '../../../i18n/en';
import { sheetAttackOptions } from '../../encounters/npcCombat';
import { opensSecond, weaponFacts } from '../../encounters/weaponFacts';
import { parsePremade, type PremadeRow } from '../../premade/premade';
import { srd } from '../../rules/srd521/__tests__/fixtures';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import type { CharacterSheet } from '../../rules/srd521/types';
import { ownTerm } from '../ownTerms';
import { parseTerm, plainTerm, termName, termParts, termText, type TermId } from '../terms';

const rows = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
const sheetOf = (slug: string, masteries: string[] = [], items: string[] = []): CharacterSheet => {
  const sheet = deriveCharacterSheet(parsePremade(rows.find((row) => row.slug === slug)!)!.build, srd);
  return { ...sheet, weaponMasteries: masteries, carried: [...sheet.equipment.items, ...items.map((item) => ({ item, quantity: 1 }))] };
};
const SECOND = '{weapon}, Zweitwaffe';
const own = (id: TermId, sheet: CharacterSheet) =>
  ownTerm(id, { dictionary: german, locale: 'de', sheet, content: srd, weapons: [...weaponFacts(sheet, srd, 'de', 'Waffenloser Schlag', SECOND).values()] });
const SCIMITAR = 'srd:item:scimitar';
const SHORTSWORD = 'srd:item:shortsword';

describe('the second attack with a Light weapon (SRD 5.2.1 Light and Nick)', () => {
  const second = (sheet: CharacterSheet, name: string) => sheetAttackOptions(sheet, srd, 'de', 'Waffenloser Schlag', SECOND).find((option) => option.name === name);

  it('costs the Bonus Action, and the explanation says so', () => {
    const sheet = sheetOf('halfling-rogue', [SHORTSWORD], [SCIMITAR]);
    expect(second(sheet, 'Krummsäbel, Zweitwaffe')?.cost).toBe('bonus');
    expect(own('light', sheet)).toContain('kostet deine Bonusaktion');
    expect(own('nick', sheet)).toContain('noch nicht gelernt');
  });

  it('belongs to the action with the mastery Nick, and the explanation says so', () => {
    const sheet = sheetOf('halfling-rogue', [SCIMITAR], [SCIMITAR]);
    expect(second(sheet, 'Krummsäbel, Zweitwaffe')).not.toHaveProperty('cost');
    // Only the weapon with Nick makes the extra attack part of the action
    expect(second(sheet, 'Kurzschwert, Zweitwaffe')?.cost).toBe('bonus');
    expect(own('light', sheet)).toContain('Der zweite Angriff mit Krummsäbel gehört zu deiner Aktion');
    expect(own('nick', sheet)).toContain('steht bei der Aktion');
  });

  it('follows another Light weapon, or the same kind with two of it', () => {
    const opens = (items: string[]) => {
      const facts = weaponFacts({ ...sheetOf('halfling-rogue'), carried: items.map((item) => ({ item, quantity: 1 })) }, srd, 'de', 'Waffenloser Schlag', SECOND);
      return opensSecond(facts, facts.get('Kurzschwert, Zweitwaffe')!);
    };
    expect(opens([SHORTSWORD, SCIMITAR])).toEqual(['Krummsäbel']);
    expect(opens([SHORTSWORD, SHORTSWORD])).toEqual(['Kurzschwert']);
  });
});

describe('what a word means for the character', () => {
  const rogue = sheetOf('halfling-rogue', [SHORTSWORD]);

  it('names the weapons with the better ability', () => {
    expect(own('finesse', rogue)).toMatch(/Kurzschwert.*Geschicklichkeit \+3/);
    expect(own('ranged', rogue)).toContain('Kurzbogen');
    expect(own('reach', rogue)).toBe('keine deiner Waffen.');
  });

  it('counts the arrows left', () => {
    expect(own('ammunition', rogue)).toMatch(/Kurzbogen: noch \d+/);
    expect(own('ammunition', { ...rogue, carried: rogue.carried!.filter((line) => line.item !== 'srd:item:arrows') })).toContain('noch 0');
  });

  it('tells a learned mastery from one that waits', () => {
    expect(own('vex', rogue)).toBe('mit Kurzschwert.');
    expect(own('vex', { ...rogue, weaponMasteries: [] })).toContain('noch nicht gelernt');
  });

  it('names the Sneak Attack dice only for Rogues', () => {
    expect(own('sneak', rogue)).toMatch(/^1W6 mehr Schaden mit /);
    expect(own('sneak', sheetOf('human-fighter'))).toBeNull();
  });
});

describe.each([['en', english] as const, ['de', german] as const])('the texts (%s)', (locale, dictionary) => {
  const ids = [...Object.keys(dictionary.terms.weapon), ...Object.keys(dictionary.terms.mastery), ...Object.keys(dictionary.terms.more)].map((id) => parseTerm(id, dictionary)!);

  it('have a name, no open placeholder and only marks that lead somewhere', () => {
    for (const id of ids) {
      const text = termText(id, dictionary, undefined, locale);
      expect(termName(id, dictionary), id).not.toBe(id);
      expect(text, id).not.toMatch(/[{}]/);
      expect(plainTerm(text), id).not.toMatch(/[[\]|]/);
      for (const part of termParts(text, dictionary)) if (typeof part !== 'string') expect(part.term, id).not.toBe(id);
      expect(termParts(text, dictionary).filter((part) => typeof part !== 'string')).toHaveLength(text.split('|').length - 1);
    }
  });
});

it('keeps the word of an unknown mark as plain text', () => {
  expect(termParts('a [nothing|word] b', english)).toEqual(['a ', 'word', ' b']);
  expect(parseTerm('constructor', english)).toBeNull();
});
