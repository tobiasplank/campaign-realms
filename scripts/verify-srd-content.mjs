// @ts-check
import assert from 'node:assert';
import {
  campaignRef,
  localize,
  parseContentRef,
  parseLocalizedText,
  parseSrdLocalizedText,
  srdRef,
  parseRows,
  parseSrdEntry,
  parseSrdFeat,
  parseSrdItem,
  parseSrdMonster,
  parseSrdSpell,
  toSpellSchool,
} from '../src/lib/srd/content.ts';
import { referencedSlugs, validateContentData } from '../src/lib/srd/schema.ts';
import { joinText, toMarkdown } from './srd/lib/pdfxml.mjs';

console.log('Starting SRD content parser verification...');

// 1. Localized text; SRD text mirrors private.is_localized_text
console.log('1. Verifying localized text parsing...');
assert.deepStrictEqual(parseLocalizedText({ en: 'Fighter', de: 'Kämpfer' }), { en: 'Fighter', de: 'Kämpfer' });
assert.deepStrictEqual(parseLocalizedText({ de: 'Schattenklinge' }), { de: 'Schattenklinge' }, 'campaign text needs no English');
assert.strictEqual(parseLocalizedText({}), null, 'at least one language');
assert.strictEqual(parseSrdLocalizedText({ de: 'Kämpfer' }), null, 'SRD text requires English');
assert.ok(parseSrdLocalizedText({ en: 'Fighter' }));
const manyLanguages = Object.fromEntries('abcdefghijklmnopq'.split('').map((c) => [`a${c}`, 'x']));
assert.strictEqual(parseLocalizedText(manyLanguages), null, 'language count is bounded');
assert.strictEqual(parseLocalizedText({ en: 'Fighter', DE: 'x' }), null, 'language codes are lowercase');
assert.strictEqual(parseLocalizedText({ en: 'Fighter', deu: 'x' }), null, 'language codes have two letters');
assert.strictEqual(parseLocalizedText({ en: 'Fighter', de: 5 }), null, 'values are strings');
assert.strictEqual(parseLocalizedText({ en: null }), null);
assert.strictEqual(parseLocalizedText(['en']), null);
assert.strictEqual(parseLocalizedText('Fighter'), null);
assert.strictEqual(parseLocalizedText(null), null);
assert.strictEqual(parseLocalizedText(undefined), null);
console.log('  [ok] Localized text parsing verified.');

// 2. Language selection: user, campaign fallbacks, English, any
console.log('2. Verifying language selection...');
const text = { en: 'Fighter', de: 'Kämpfer', fr: 'Guerrier' };
assert.strictEqual(localize(text, 'de'), 'Kämpfer');
assert.strictEqual(localize(text, 'es', ['fr']), 'Guerrier');
assert.strictEqual(localize(text, 'es'), 'Fighter');
assert.strictEqual(localize({ en: '', de: 'Nur Deutsch' }, 'fr'), 'Nur Deutsch');
assert.strictEqual(localize({ en: '' }, 'de'), '');
assert.strictEqual(localize({ de: 'Nur Deutsch' }, '__proto__'), 'Nur Deutsch');
console.log('  [ok] Language selection verified.');

// 3. Rows
console.log('3. Verifying row parsing...');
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
assert.ok(parseSrdEntry(base));
assert.strictEqual(parseSrdEntry({ ...base, data: [] }), null, 'data must be an object');
assert.strictEqual(parseSrdEntry({ ...base, name: { de: 'x' } }), null);

const spell = parseSrdSpell({ ...base, level: 0, school: 'evocation' });
assert.strictEqual(spell?.school, 'evocation');
assert.strictEqual(parseSrdSpell({ ...base, level: 10, school: 'evocation' }), null);
assert.strictEqual(parseSrdSpell({ ...base, level: 1.5, school: 'evocation' }), null);
assert.strictEqual(parseSrdSpell({ ...base, level: 1, school: 'chronomancy' }), null);
assert.strictEqual(toSpellSchool('__proto__'), null);

assert.strictEqual(parseSrdFeat({ ...base, category: 'origin' })?.category, 'origin');
assert.strictEqual(parseSrdFeat({ ...base, category: 'mythic' }), null);
assert.strictEqual(parseSrdItem({ ...base, category: 'weapon' })?.category, 'weapon');
assert.strictEqual(parseSrdItem({ ...base, category: 'spaceship' }), null);

assert.strictEqual(parseSrdMonster({ ...base, challenge_rating: 0.125 })?.challengeRating, 0.125);
// @ts-expect-error numeric columns can arrive as strings
assert.strictEqual(parseSrdMonster({ ...base, challenge_rating: '0.250' })?.challengeRating, 0.25);
assert.strictEqual(parseSrdMonster({ ...base, challenge_rating: 31 }), null);
assert.strictEqual(parseSrdMonster({ ...base, challenge_rating: Number.NaN }), null);

const parsed = parseRows([base, { ...base, data: 'broken' }], parseSrdEntry);
assert.strictEqual(parsed.length, 1, 'malformed rows are dropped');
assert.deepStrictEqual(parseRows(null, parseSrdEntry), []);
console.log('  [ok] Row parsing verified.');

// 4. References
console.log('4. Verifying content references...');
assert.strictEqual(srdRef('spell', 'fire-bolt'), 'srd:spell:fire-bolt');
assert.deepStrictEqual(parseContentRef('srd:spell:fire-bolt'), { source: 'srd', kind: 'spell', slug: 'fire-bolt' });
const id = '01900000-0000-7000-8000-000000000000';
assert.deepStrictEqual(parseContentRef(campaignRef(id, 3)), { source: 'campaign', contentId: id, revision: 3 });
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
  assert.strictEqual(parseContentRef(bad), null, `rejects ${String(bad).slice(0, 40)}`);
}
console.log('  [ok] Content references verified.');

// 5. Data schema shared by SRD and campaign content
console.log('5. Verifying content data schema...');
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
assert.deepStrictEqual(validateContentData('item', dagger), []);
assert.ok(validateContentData('item', { ...dagger, weapon: { ...dagger.weapon, distance: undefined } }).length, 'thrown needs a range');
assert.ok(validateContentData('item', { ...dagger, weapon: { ...dagger.weapon, mastery: 'smash' } }).length);
assert.ok(validateContentData('item', { ...dagger, groups: ['laser-weapon'] }).length);
assert.deepStrictEqual(validateContentData('item', []), ['data: not an object']);
const language = { rarity: 'rare', dialects: [{ en: 'Aquan', de: 'Aqual' }] };
assert.deepStrictEqual(validateContentData('language', language, ['en', 'de']), []);
assert.ok(validateContentData('language', { ...language, dialects: [{ en: 'Aquan' }] }, ['en', 'de']).length, 'texts need every required language');
assert.deepStrictEqual(validateContentData('language', { ...language, dialects: [{ de: 'Aqual' }] }, ['de']), [], 'campaign content may be German only');
assert.ok(validateContentData('language', { rarity: 'standard', roll: [5, 2] }).length, 'roll range must be ordered');
assert.deepStrictEqual(referencedSlugs('item', { contents: [{ item: 'rope', quantity: 1 }] }), [['item', 'rope']]);
console.log('  [ok] Content data schema verified.');

// 6. PDF text normalization used by the SRD import
console.log('6. Verifying PDF text normalization...');
assert.strictEqual(joinText('Mar-', 'tial'), 'Martial', 'removes hyphenation');
assert.strictEqual(joinText('Half-', 'Orc'), 'Half-Orc', 'keeps compound hyphens');
assert.strictEqual(joinText('Stich\u2011', 'und Wucht'), 'Stich- und Wucht', 'keeps German suspended hyphens');
assert.strictEqual(toMarkdown(joinText('<i>Presti-</i>', '<i>digitation</i> cantrips')), '*Prestidigitation* cantrips');
assert.strictEqual(toMarkdown('<b>Darkvision.</b> You'), '**Darkvision.** You');
console.log('  [ok] PDF text normalization verified.');

console.log('All SRD content verification tests passed successfully!');
