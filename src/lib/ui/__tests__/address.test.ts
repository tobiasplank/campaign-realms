import { describe, expect, it } from 'vitest';
import { de } from '../../../i18n/de';
import { en } from '../../../i18n/en';
import { addressed, readerOf, sayTo } from '../address';

const names: Record<string, string> = { m: 'Mira', g: 'Grim', w: 'Guard 1' };
const nameOf = (id: string) => names[id] ?? 'someone';

describe('readerOf', () => {
  it('is the one own character among those taking part', () => {
    expect(readerOf(['m', 'w', 'm'], (id) => id === 'm')).toBe('m');
    expect(readerOf(['w'], (id) => id === 'm')).toBeNull();
  });
  it('is nobody with two own characters', () => {
    expect(readerOf(['m', 'g', 'w'], (id) => id !== 'w')).toBeNull();
  });
});

describe('addressed', () => {
  const attack = { other: '{attacker} attacks {target}: {total}.', attacker: 'You attack {target}: {total}.', target: '{attacker} attacks you: {total}.', attackerTarget: 'You attack yourself: {total}.' };
  const say = (attacker: string, target: string, you: string | null) => addressed(attack, { attacker, target }, { total: 14 }, you, nameOf);
  it('takes the sentence for the role of the reader', () => {
    expect(say('w', 'm', 'm')).toBe('Guard 1 attacks you: 14.');
    expect(say('m', 'w', 'm')).toBe('You attack Guard 1: 14.');
    expect(say('m', 'm', 'm')).toBe('You attack yourself: 14.');
  });
  it('names everyone for others', () => {
    expect(say('w', 'm', null)).toBe('Guard 1 attacks Mira: 14.');
    expect(say('w', 'm', 'g')).toBe('Guard 1 attacks Mira: 14.');
    expect(addressed('{name} shows up.', { name: 'm' }, {}, 'm', nameOf)).toBe('Mira shows up.');
  });
  it('names the others of a list after the reader, never the reader', () => {
    const escaped = { other: 'Escaped: {names}.', names: 'You escaped.', namesAlso: 'You escaped. Also escaped: {names}.' };
    expect(addressed(escaped, { names: ['m'] }, {}, 'm', nameOf)).toBe('You escaped.');
    expect(addressed(escaped, { names: ['g', 'm', 'w'] }, {}, 'm', nameOf)).toBe('You escaped. Also escaped: Grim, Guard 1.');
    expect(addressed(escaped, { names: ['g', 'w'] }, {}, 'm', nameOf)).toBe('Escaped: Grim, Guard 1.');
  });
  it('has a sentence for the actor of a line that stands under its name', () => {
    const sprints = { other: 'Sprints {distance}.', name: 'You sprint {distance}.' };
    expect(addressed(sprints, { name: 'm' }, { distance: '60 ft' }, 'm', nameOf)).toBe('You sprint 60 ft.');
    expect(addressed(sprints, { name: 'w' }, { distance: '60 ft' }, 'm', nameOf)).toBe('Sprints 60 ft.');
  });
  it('joins lists as running text for a view', () => {
    expect(sayTo('m', nameOf, 'de')({ other: 'Gefasst: {names}.' }, { names: ['m', 'g', 'w'] })).toBe('Gefasst: Mira, Grim und Guard 1.');
  });
  it('counts only roles the sentence names and takes the first with a version', () => {
    const handed = { other: '{actor} handed {character} over to {member}.', actor: 'You handed {character} over to {member}.', member: '{actor} handed {character} over to you.' };
    const people = { actor: 'w', member: 'u', character: 'm' };
    const everyone: Record<string, string> = { ...names, u: 'Ann' };
    expect(addressed(handed, people, {}, new Set(['u', 'm']), (id) => everyone[id])).toBe('Guard 1 handed Mira over to you.');
    expect(addressed({ other: '{member} joined.', member: 'You joined.' }, { actor: 'u', member: 'u' }, {}, 'u', (id) => everyone[id])).toBe('You joined.');
  });
  it('falls back to names where a version is missing', () => {
    expect(addressed({ other: '{name} grabs {target}.', name: 'You grab {target}.' }, { name: 'w', target: 'm' }, {}, 'm', nameOf)).toBe('Guard 1 grabs Mira.');
  });
});

/** Every entry of a dictionary that has versions for the reader */
function versions(value: unknown, path = ''): { path: string; texts: Record<string, string> }[] {
  if (!value || typeof value !== 'object') return [];
  if ('other' in value && Object.keys(value).some((key) => /^(name|names|attacker|target|targets|actor|member|character|by|pursuers|quarry)$/.test(key))) return [{ path, texts: value as Record<string, string> }];
  return Object.entries(value).flatMap(([key, child]) => versions(child, path ? `${path}.${key}` : key));
}

describe.each([['English', en], ['German', de]] as const)('sentences for the reader: %s', (_language, dictionary) => {
  const entries = versions(dictionary);
  it('never name the reader in the own role', () => {
    expect(entries.length).toBeGreaterThan(30);
    const wrong = entries.flatMap(({ path, texts }) =>
      Object.entries(texts).flatMap(([key, text]) => {
        if (key === 'other') return [];
        // "attackerTarget" holds two roles; every one of them is in the sentence that names everyone
        const roles = key.replace(/Also$/, '').split(/(?=[A-Z])/).map((role) => role.toLowerCase());
        if (roles.some((role) => !texts.other.includes(`{${role}}`))) return [`${path}.${key}`];
        // A list keeps the others in it, one person can't
        return roles.some((role) => text.includes(`{${role}}`)) === key.endsWith('Also') ? [] : [`${path}.${key}`];
      }),
    );
    expect(wrong).toEqual([]);
  });
  it('have a version for every role of lists', () => {
    const missing = entries.flatMap(({ path, texts }) => ['names', 'targets'].flatMap((role) => (texts.other.includes(`{${role}}`) && !(`${role}Also` in texts) ? [`${path}.${role}Also`] : [])));
    expect(missing).toEqual([]);
  });
});
