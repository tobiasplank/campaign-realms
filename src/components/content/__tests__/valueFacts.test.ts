import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadTranslations } from '../../../i18n';
import { srd } from '../../../lib/rules/srd521/__tests__/fixtures';
import { spellEffectFacts, weaponFacts } from '../valueFacts';

const weapon = async (slug: string, lang: 'de' | 'en', rolled?: { damage: string; versatile: string | null }) => {
  const rules = srd.get('item', `srd:item:${slug}`)?.data.weapon;
  if (!rules) throw new Error(slug);
  return weaponFacts(rules, await loadTranslations(lang), lang, rolled);
};
const spell = async (slug: string, lang: 'de' | 'en', caster?: { level: number; modifier: number | null }) => {
  const entry = srd.get('spell', `srd:spell:${slug}`);
  if (!entry) throw new Error(slug);
  return spellEffectFacts(entry, await loadTranslations(lang), caster);
};

afterEach(() => vi.unstubAllGlobals());

describe('values of a weapon', () => {
  it('names damage and range with the unit of the language', async () => {
    expect(await weapon('longbow', 'de')).toEqual([['Schaden', '1W8 Stich'], ['Reichweite', '45 m / 180 m']]);
    expect(await weapon('longbow', 'en')).toEqual([['Damage', '1d8 Piercing'], ['Range', '150 ft. / 600 ft.']]);
    expect(await weapon('blowgun', 'de')).toEqual([['Schaden', '1 Stich'], ['Reichweite', '7,5 m / 30 m']]);
  });

  it('follows the units the campaign chose', async () => {
    vi.stubGlobal('document', { documentElement: { lang: 'de', dataset: { units: 'imperial' } } });
    expect(await weapon('longbow', 'de')).toContainEqual(['Reichweite', '150 Fuß / 600 Fuß']);
  });

  it('shows both grips and what a character rolls', async () => {
    expect(await weapon('longsword', 'en')).toEqual([['Damage', '1d8 Slashing'], ['With two hands', '1d10 Slashing'], ['Range', 'Melee']]);
    expect(await weapon('longsword', 'en', { damage: '1d8+3', versatile: '1d10+3' })).toContainEqual(['Damage', '1d8+3 Slashing']);
  });
});

describe('effect of a spell', () => {
  it('names damage at the level of the spell, for cantrips at that of the caster', async () => {
    expect(await spell('fireball', 'de')).toEqual([['Schaden', '8W6 Feuer']]);
    expect(await spell('fire-bolt', 'en', { level: 5, modifier: 3 })).toEqual([['Damage', '2d10 Fire']]);
  });

  it('names healing with the modifier of the caster where it is known', async () => {
    expect(await spell('cure-wounds', 'en', { level: 1, modifier: 3 })).toEqual([['Healing', '2d8+3']]);
    expect(await spell('cure-wounds', 'de')).toEqual([['Heilung', '2W8 + Modifikator des Zauberattributs']]);
  });

  it('stays silent about spells without numbers', async () => {
    expect(await spell('light', 'en')).toEqual([]);
  });
});
