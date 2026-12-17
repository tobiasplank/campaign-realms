/**
 * SRD content parsers: localized texts, language choice, row parsers, content
 * references and the shared data schema (moved from
 * scripts/verify-srd-content.mjs, audit fix plan WP-22, F-A10-9).
 */
import { describe, expect, it } from 'vitest';
import {
  campaignRef,
  localize,
  parseContentRef,
  parseLocalizedText,
  parseRows,
  parseSrdEntry,
  parseSrdFeat,
  parseSrdItem,
  parseSrdLocalizedText,
  parseSrdMonster,
  parseSrdSpell,
  srdRef,
  toSpellSchool,
} from '../content';
import { referencedSlugs, validateContentData } from '../schema';

describe('localized texts', () => {
  it('accept campaign texts in any language and SRD texts only with English', () => {
    expect(parseLocalizedText({ en: 'Fighter', de: 'Kämpfer' })).toEqual({ en: 'Fighter', de: 'Kämpfer' });
    expect(parseLocalizedText({ de: 'Schattenklinge' })).toEqual({ de: 'Schattenklinge' });
    expect(parseSrdLocalizedText({ de: 'Kämpfer' })).toBeNull();
    expect(parseSrdLocalizedText({ en: 'Fighter' })).toBeTruthy();
  });

  it('reject empty, oversized and malformed texts', () => {
    const manyLanguages = Object.fromEntries('abcdefghijklmnopq'.split('').map((c) => [`a${c}`, 'x']));
    for (const bad of [
      {},
      manyLanguages,
      { en: 'Fighter', DE: 'x' },
      { en: 'Fighter', deu: 'x' },
      { en: 'Fighter', de: 5 },
      { en: null },
      ['en'],
      'Fighter',
      null,
      undefined,
    ]) {
      expect(parseLocalizedText(bad)).toBeNull();
    }
  });
});

describe('localize', () => {
  it('prefers the user language, then campaign fallbacks, English and any text', () => {
    const text = { en: 'Fighter', de: 'Kämpfer', fr: 'Guerrier' };
    expect(localize(text, 'de')).toBe('Kämpfer');
    expect(localize(text, 'es', ['fr'])).toBe('Guerrier');
    expect(localize(text, 'es')).toBe('Fighter');
    expect(localize({ en: '', de: 'Nur Deutsch' }, 'fr')).toBe('Nur Deutsch');
    expect(localize({ en: '' }, 'de')).toBe('');
    expect(localize({ de: 'Nur Deutsch' }, '__proto__')).toBe('Nur Deutsch');
  });
});

describe('row parsers', () => {
  const base = {
    id: '01900000-0000-7000-8000-000000000000',
    ruleset: 'srd-5.2.1',
    slug: 'fire-bolt',
    name: { en: 'Fire Bolt', de: 'Feuerpfeil' },
    description: { en: 'A mote of fire.' },
    data: { range: 120 },
    created_at: '',
    updated_at: '',
  };

  it('check the common columns', () => {
    expect(parseSrdEntry(base)).toBeTruthy();
    expect(parseSrdEntry({ ...base, data: [] })).toBeNull();
    expect(parseSrdEntry({ ...base, name: { de: 'x' } })).toBeNull();
  });

  it('check the kind columns', () => {
    expect(parseSrdSpell({ ...base, level: 0, school: 'evocation' })?.school).toBe('evocation');
    expect(parseSrdSpell({ ...base, level: 10, school: 'evocation' })).toBeNull();
    expect(parseSrdSpell({ ...base, level: 1.5, school: 'evocation' })).toBeNull();
    expect(parseSrdSpell({ ...base, level: 1, school: 'chronomancy' })).toBeNull();
    expect(toSpellSchool('__proto__')).toBeNull();
    expect(parseSrdFeat({ ...base, category: 'origin' })?.category).toBe('origin');
    expect(parseSrdFeat({ ...base, category: 'mythic' })).toBeNull();
    expect(parseSrdItem({ ...base, category: 'weapon' })?.category).toBe('weapon');
    expect(parseSrdItem({ ...base, category: 'spaceship' })).toBeNull();
  });

  it('read challenge ratings, also from numeric strings', () => {
    expect(parseSrdMonster({ ...base, challenge_rating: 0.125 })?.challengeRating).toBe(0.125);
    expect(parseSrdMonster({ ...base, challenge_rating: '0.250' } as never)?.challengeRating).toBe(0.25);
    expect(parseSrdMonster({ ...base, challenge_rating: 31 })).toBeNull();
    expect(parseSrdMonster({ ...base, challenge_rating: Number.NaN })).toBeNull();
  });

  it('drop malformed rows', () => {
    expect(parseRows([base, { ...base, data: 'broken' }], parseSrdEntry)).toHaveLength(1);
    expect(parseRows(null, parseSrdEntry)).toEqual([]);
  });
});

describe('content references', () => {
  const id = '01900000-0000-7000-8000-000000000000';

  it('round-trip SRD and campaign references', () => {
    expect(srdRef('spell', 'fire-bolt')).toBe('srd:spell:fire-bolt');
    expect(parseContentRef('srd:spell:fire-bolt')).toEqual({ source: 'srd', kind: 'spell', slug: 'fire-bolt' });
    expect(parseContentRef(campaignRef(id, 3))).toEqual({ source: 'campaign', contentId: id, revision: 3 });
  });

  it('reject malformed references', () => {
    for (const bad of [
      'srd:spellbook:fire-bolt',
      'srd:spell:Fire Bolt',
      'srd:spell',
      'srd:spell:a:b',
      `campaign:${id}`,
      `campaign:${id}@0`,
      `campaign:${id}@-1`,
      'campaign:not-a-uuid@1',
      'other:spell:x',
      'x'.repeat(200),
      42,
      null,
    ]) {
      expect(parseContentRef(bad)).toBeNull();
    }
  });
});

describe('content data schema', () => {
  const dagger = {
    cost: 200,
    weight: 1,
    groups: ['simple-weapon'],
    weapon: {
      category: 'simple',
      range: 'melee',
      damage: { dice: '1d4', type: 'piercing' },
      properties: ['finesse', 'light', 'thrown'],
      distance: [20, 60],
      mastery: 'nick',
    },
  };

  it('accepts valid items and rejects broken ones', () => {
    expect(validateContentData('item', dagger)).toEqual([]);
    expect(validateContentData('item', { ...dagger, weapon: { ...dagger.weapon, distance: undefined } }).length).toBeGreaterThan(0);
    expect(validateContentData('item', { ...dagger, weapon: { ...dagger.weapon, mastery: 'smash' } }).length).toBeGreaterThan(0);
    expect(validateContentData('item', { ...dagger, groups: ['laser-weapon'] }).length).toBeGreaterThan(0);
    expect(validateContentData('item', [])).toEqual(['data: not an object']);
  });

  it('accepts the SRD 5.1 edition on species and items and rejects other editions', () => {
    const species = { creatureType: 'humanoid', sizes: ['medium'], height: { en: 'tall' }, speed: 30, traits: [] };
    expect(validateContentData('species', { ...species, edition: '5.1' })).toEqual([]);
    expect(validateContentData('species', { ...species, edition: '3.5' }).length).toBeGreaterThan(0);
    expect(validateContentData('item', { edition: '5.1', cost: 40000 })).toEqual([]);
    expect(validateContentData('item', { edition: '5.2.1' }).length).toBeGreaterThan(0);
  });

  it('accepts the category and type words of SRD magic items and rejects unknown ones', () => {
    const magic = { rarity: 'rare', attunement: true, kind: 'wondrous', type: { en: 'Wondrous Item', de: 'Wundersamer Gegenstand' } };
    expect(validateContentData('item', { cost: 400000, magic }, ['en', 'de'])).toEqual([]);
    expect(validateContentData('item', { magic: { ...magic, kind: 'trinket' } }).length).toBeGreaterThan(0);
    expect(validateContentData('item', { magic: { ...magic, type: 'Wondrous Item' } }).length).toBeGreaterThan(0);
    expect(validateContentData('item', { magic: { ...magic, type: { en: 'Wondrous Item' } } }, ['en', 'de']).length).toBeGreaterThan(0);
    expect(validateContentData('item', { magic: { ...magic, color: 'gold' } }).length).toBeGreaterThan(0);
  });

  it('requires texts in every required language', () => {
    const language = { rarity: 'rare', dialects: [{ en: 'Aquan', de: 'Aqual' }] };
    expect(validateContentData('language', language, ['en', 'de'])).toEqual([]);
    expect(validateContentData('language', { ...language, dialects: [{ en: 'Aquan' }] }, ['en', 'de']).length).toBeGreaterThan(0);
    expect(validateContentData('language', { ...language, dialects: [{ de: 'Aqual' }] }, ['de'])).toEqual([]);
    expect(validateContentData('language', { rarity: 'standard', roll: [5, 2] }).length).toBeGreaterThan(0);
  });

  it('lists referenced slugs', () => {
    expect(referencedSlugs('item', { contents: [{ item: 'rope', quantity: 1 }] })).toEqual([['item', 'rope']]);
  });
});
