import { describe, expect, it } from 'vitest';
import { parseCharacterBuild, parseCharacterCard, parseCharacterSheet, parseCharacterStory } from '../parse.ts';
import { fighterBuild } from './fixtures.ts';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const KEY = 'A'.repeat(43) + '=';

describe('parseCharacterBuild', () => {
  const valid = fighterBuild();

  it('accepts a valid build and returns a copy', () => {
    const parsed = parseCharacterBuild(clone(valid));
    expect(parsed).toEqual(valid);
    expect(parsed).not.toBe(valid);
  });

  /** A cloned build as loose JSON, so the cases can break it in any way */
  type LooseBuild = Record<string, unknown> & { abilities: Record<string, unknown> & { base: Record<string, unknown> }; choices: Record<string, unknown> };
  const broken: [string, (build: LooseBuild) => void][] = [
    ['wrong version', (b) => (b.version = 2)],
    ['level 0', (b) => (b.level = 0)],
    ['level 21', (b) => (b.level = 21)],
    ['fractional level', (b) => (b.level = 1.5)],
    ['level as string', (b) => (b.level = '1')],
    ['extra key', (b) => (b.admin = true)],
    ['missing key', (b) => delete b.purchases],
    ['class of another kind', (b) => (b.class = 'srd:feat:alert')],
    ['class as free text', (b) => (b.class = 'Fighter')],
    ['ability score 31', (b) => (b.abilities.base.str = 31)],
    ['ability score 0', (b) => (b.abilities.base.dex = 0)],
    ['missing ability', (b) => delete b.abilities.base.cha],
    ['unknown method', (b) => (b.abilities.method = 'cheat')],
    ['die of 7', (b) => (b.abilities.rolls = [[7, 1, 1, 1]])],
    ['seven rolls', (b) => (b.abilities.rolls = Array.from({ length: 7 }, () => [1, 1, 1, 1]))],
    ['bonus of 3', (b) => (b.backgroundBonus = { str: 3 })],
    ['bonus on unknown ability', (b) => (b.backgroundBonus = { luck: 1 })],
    ['choice id with spaces', (b) => (b.choices['class skills'] = ['arcana'])],
    ['pick with markup', (b) => (b.choices['class.skills'] = ['<script>'])],
    ['too many picks', (b) => (b.choices['class.skills'] = Array.from({ length: 257 }, () => 'arcana'))],
    ['too many choices', (b) => (b.choices = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`c${i}`, []])))],
    ['choices as array', (b) => (b.choices = [] as never)],
    ['hit die roll 13', (b) => (b.hitPoints = { method: 'rolled', rolls: [13] })],
    ['20 hit die rolls', (b) => (b.hitPoints = { method: 'rolled', rolls: Array.from({ length: 20 }, () => 1) })],
    ['unknown alignment', (b) => (b.alignment = 'chaotic-stupid')],
    ['purchase of 1000', (b) => (b.purchases = [{ item: 'srd:item:torch', quantity: 1000 }])],
    ['purchase without reference', (b) => (b.purchases = [{ item: 'torch', quantity: 1 }])],
    ['purchase with negative quantity', (b) => (b.purchases = [{ item: 'srd:item:torch', quantity: -1 }])],
  ];

  it.each(broken)('rejects %s', (_, mutate) => {
    const build = clone(valid);
    mutate(build as never);
    expect(parseCharacterBuild(build)).toBeNull();
  });

  it('rejects values that are not objects', () => {
    for (const value of [null, undefined, 1, 'build', [], () => {}]) expect(parseCharacterBuild(value)).toBeNull();
  });

  it('accepts campaign references and an empty build', () => {
    const build = clone(valid);
    build.class = 'campaign:0190f5f4-1c2b-7cde-8f00-0123456789ab@2';
    build.choices['class.skills'] = ['campaign:0190f5f4-1c2b-7cde-8f00-0123456789ab@1'];
    expect(parseCharacterBuild(build)).not.toBeNull();
    expect(parseCharacterBuild({ ...clone(valid), abilities: null, class: null, choices: {} })).not.toBeNull();
  });
});

describe('section parsers', () => {
  it('sheet: build plus notes', () => {
    const sheet = { version: 1, build: fighterBuild(), notes: 'Owes the guild 10 gp.\nDo not trust Varis.' };
    expect(parseCharacterSheet(clone(sheet))).toEqual(sheet);
    expect(parseCharacterSheet({ ...sheet, notes: 'x'.repeat(20_001) })).toBeNull();
    expect(parseCharacterSheet({ ...sheet, notes: 'bell\u0007' })).toBeNull();
    expect(parseCharacterSheet({ ...sheet, build: { ...sheet.build, level: 99 } })).toBeNull();
  });

  it('card: name, portrait and labels', () => {
    const card = {
      version: 1,
      name: 'Aldric',
      portrait: { path: '0190f5f4-1c2b-7cde-8f00-0123456789ab/portrait.bin', key: KEY },
      classLabel: 'Fighter',
      speciesLabel: 'Human',
      level: 1,
    };
    expect(parseCharacterCard(clone(card))).toEqual(card);
    expect(parseCharacterCard({ ...card, portrait: null })).not.toBeNull();
    expect(parseCharacterCard({ ...card, name: '   ' })).toBeNull();
    expect(parseCharacterCard({ ...card, name: 'A\nB' })).toBeNull();
    expect(parseCharacterCard({ ...card, name: 'x'.repeat(81) })).toBeNull();
    expect(parseCharacterCard({ ...card, portrait: { ...card.portrait, path: '../other/portrait.bin' } })).toBeNull();
    expect(parseCharacterCard({ ...card, portrait: { ...card.portrait, path: 'https://evil.example/p.bin' } })).toBeNull();
    expect(parseCharacterCard({ ...card, portrait: { ...card.portrait, key: 'short' } })).toBeNull();
    expect(parseCharacterCard({ ...card, level: 0 })).toBeNull();
    // NPCs: a picture of the campaign, and the assistant's mark
    const shared = { ...card, portrait: { ...card.portrait, shared: true }, ai: 'assisted' };
    expect(parseCharacterCard(clone(shared))).toEqual(shared);
    expect(parseCharacterCard({ ...card, portrait: { ...card.portrait, shared: false } })).toBeNull();
    expect(parseCharacterCard({ ...card, ai: 'magic' })).toBeNull();
    // Plan 20261220 phase 8: an optional painted species portrait; cards without one still parse
    expect(parseCharacterCard({ ...card, art: 'species-dwarf-2' })).toEqual({ ...card, art: 'species-dwarf-2' });
    expect(parseCharacterCard({ ...card, art: 'species-half-orc' })).toEqual({ ...card, art: 'species-half-orc' });
    expect(parseCharacterCard({ ...card, art: 'species-half-elf-3' })).toEqual({ ...card, art: 'species-half-elf-3' });
    expect(parseCharacterCard({ ...card, art: 'class-wizard' })).toBeNull();
    expect(parseCharacterCard({ ...card, art: 'species-dwarf-4' })).toBeNull();
    expect(parseCharacterCard({ ...card, art: '/art/species-dwarf.webp' })).toBeNull();
    expect(parseCharacterCard({ ...card, art: 7 })).toBeNull();
    expect(parseCharacterCard({ ...card, art: `species-${'a'.repeat(40)}` })).toBeNull();
    expect(parseCharacterCard({ ...card, extra: true })).toBeNull();
    // Phase F8: the chosen square of the portrait
    const cropped = { ...card, portrait: { ...card.portrait, crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 } } };
    expect(parseCharacterCard(clone(cropped))).toEqual(cropped);
    expect(parseCharacterCard({ ...card, portrait: { ...card.portrait, crop: { x: 0.8, y: 0, width: 0.5, height: 0.5 } } })).toBeNull();
    expect(parseCharacterCard({ ...card, portrait: { ...card.portrait, crop: 'center' } })).toBeNull();
    expect(parseCharacterCard({ ...card, portrait: { ...card.portrait, extra: 1 } })).toBeNull();
  });

  it('story: known fields only, missing fields are empty', () => {
    const parsed = parseCharacterStory({ version: 1, fields: { backstory: 'Born in a lighthouse.' } });
    expect(parsed?.fields.backstory).toBe('Born in a lighthouse.');
    expect(parsed?.fields.secrets).toBe('');
    expect(parseCharacterStory({ version: 1, fields: { password: 'x' } })).toBeNull();
    expect(parseCharacterStory({ version: 1, fields: { flaws: 42 } })).toBeNull();
    expect(parseCharacterStory({ version: 1, fields: { flaws: 'x'.repeat(20_001) } })).toBeNull();
    expect(parseCharacterStory({ version: 2, fields: {} })).toBeNull();
  });

  it('reads the optional profile and rejects malformed ones', () => {
    const profile = { age: '34', gender: 'female', height: '1.70 m', weight: '60 kg', eyes: 'grey', hair: 'black', skin: 'tanned', lifestyle: 'modest', faith: 'The Old Faith' };
    expect(parseCharacterStory({ version: 1, fields: {}, profile })?.profile).toEqual(profile);
    // Empty texts are dropped; an empty profile is left out
    expect(parseCharacterStory({ version: 1, fields: {}, profile: { age: ' ', hair: 'red' } })?.profile).toEqual({ hair: 'red' });
    expect(parseCharacterStory({ version: 1, fields: {}, profile: { age: '' } })).toEqual(parseCharacterStory({ version: 1, fields: {} }));
    expect(parseCharacterStory({ version: 1, fields: {}, profile: { shoeSize: '42' } })).toBeNull();
    expect(parseCharacterStory({ version: 1, fields: {}, profile: { lifestyle: 'lavish' } })).toBeNull();
    expect(parseCharacterStory({ version: 1, fields: {}, profile: { age: 'x'.repeat(121) } })).toBeNull();
    expect(parseCharacterStory({ version: 1, fields: {}, profile: { hair: 'red\nblack' } })).toBeNull();
    expect(parseCharacterStory({ version: 1, fields: {}, profile: 'tall' })).toBeNull();
  });
});

describe('companions in the sheet section', () => {
  const base = { version: 1, build: fighterBuild(), notes: '' };
  const horse = { id: 'abc', creature: 'srd:monster:riding-horse', name: 'Storm' };

  it('reads a companion list and rejects an empty or malformed one', () => {
    expect(parseCharacterSheet({ ...base, companions: [horse] })?.companions).toEqual([horse]);
    expect(parseCharacterSheet(base)).not.toHaveProperty('companions');
    expect(parseCharacterSheet({ ...base, companions: [] })).toBeNull();
    expect(parseCharacterSheet({ ...base, companions: [{ ...horse, creature: 'srd:class:fighter' }] })).toBeNull();
  });
});
