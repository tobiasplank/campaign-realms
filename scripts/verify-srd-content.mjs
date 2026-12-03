// @ts-check
import assert from 'node:assert';
import {
  localize,
  parseLocalizedText,
  parseRows,
  parseSrdEntry,
  parseSrdFeat,
  parseSrdItem,
  parseSrdMonster,
  parseSrdSpell,
  toSpellSchool,
} from '../src/lib/srd/content.ts';

console.log('Starting SRD content parser verification...');

// 1. Localized text mirrors private.is_localized_text
console.log('1. Verifying localized text parsing...');
assert.deepStrictEqual(parseLocalizedText({ en: 'Fighter', de: 'Kämpfer' }), { en: 'Fighter', de: 'Kämpfer' });
assert.strictEqual(parseLocalizedText({ de: 'Kämpfer' }), null, 'English is required');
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

console.log('All SRD content verification tests passed successfully!');
