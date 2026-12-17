import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FeatCategory, LocalizedText } from '../../srd/content';
import { validateContentData, type BackgroundData, type ClassData, type FeatData, type SpeciesData, type SubclassData } from '../../srd/schema';
import {
  backgroundFromData,
  backgroundToData,
  blankBackground,
  blankClass,
  blankFeat,
  blankSpecies,
  blankSubclass,
  classFromData,
  classToData,
  featFromData,
  featToData,
  FULL_CASTER_SLOTS,
  gearProblem,
  HALF_CASTER_SLOTS,
  PACT_SLOTS,
  parseLevels,
  slugify,
  blankSpeciesOption,
  speciesFromData,
  speciesToData,
  subclassFromData,
  subclassToData,
  withKeys, blankLanguage, languageFromData, languageToData } from '../optionDrafts';

const load = <T,>(table: string): { slug: string; category?: FeatCategory; name: LocalizedText; data: T }[] =>
  JSON.parse(readFileSync(new URL(`../../../data/srd/5.2.1/${table}.json`, import.meta.url), 'utf8'));
const classes = load<ClassData>('classes');
const subclasses = load<SubclassData>('subclasses');
const species = load<SpeciesData>('species');
const backgrounds = load<BackgroundData>('backgrounds');
const feats = load<FeatData>('feats');

/** Keeps only `lang` in every localized text, like a payload written in one language */
const only = <T,>(value: T, lang: string): T =>
  JSON.parse(JSON.stringify(value), (_key, entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.en === 'string' && typeof entry.de === 'string' ? { [lang]: entry[lang] } : entry,
  );

const byClass = (slug: string) => classes.find((entry) => entry.slug === slug)!.data;

describe('class tables', () => {
  it('match the spell slots of the SRD classes', () => {
    expect(byClass('wizard').levels.map((level) => level.spellSlots)).toEqual(FULL_CASTER_SLOTS);
    expect(byClass('paladin').levels.map((level) => level.spellSlots)).toEqual(HALF_CASTER_SLOTS);
    expect(byClass('warlock').levels.map((level) => [level.pactSlots?.count, level.pactSlots?.level])).toEqual(PACT_SLOTS);
  });
});

describe('option forms round-trip the SRD', () => {
  for (const lang of ['en', 'de']) {
    it(`classes (${lang})`, () => {
      for (const { slug, data } of classes) {
        const single = only(data, lang);
        expect(classToData(classFromData(single, lang), lang), slug).toEqual(single);
      }
    });

    it(`subclasses, species and backgrounds (${lang})`, () => {
      for (const { slug, data } of subclasses) expect(subclassToData(subclassFromData(only(data, lang), lang), lang), slug).toEqual(only(data, lang));
      for (const { slug, data } of species) expect(speciesToData(speciesFromData(only(data, lang), lang), lang), slug).toEqual(only(data, lang));
      for (const { slug, data } of backgrounds) expect(backgroundToData(backgroundFromData(only(data, lang))), slug).toEqual(only(data, lang));
    });

    it(`feats keep their category in the data (${lang})`, () => {
      for (const { slug, category, data } of feats) {
        const single = only(data, lang);
        const result = featToData(featFromData(single, category!, lang), lang);
        expect(result, slug).toEqual({ category, ...single });
        expect(validateContentData('feat', result, [lang]), slug).toEqual([]);
      }
    });
  }
});

describe('blank option forms', () => {
  it('become valid entries once the texts are filled in', () => {
    const named = { key: '', levels: [1], name: 'Wütender Schlag', text: 'Einmal pro Zug ...' };
    const klass = { ...blankClass(), features: [named, { ...named, levels: [4, 8], name: 'Wütender Schlag' }] };
    const data = classToData(klass, 'de');
    expect(validateContentData('class', data, ['de'])).toEqual([]);
    expect(data.features.map((feature) => feature.key)).toEqual(['wutender-schlag', 'wutender-schlag-2']);
    expect(data.levels[3].features).toEqual(['wutender-schlag-2']);
    expect(data.startingEquipment).toEqual([{ key: 'a', items: [], coins: 10000 }]);

    const caster = classToData({ ...klass, casting: 'pact', castingAbility: 'cha', slotTable: 'pact', cantrips: Array(20).fill(2) }, 'de');
    expect(validateContentData('class', caster, ['de'])).toEqual([]);
    expect(caster.levels[19].pactSlots).toEqual({ count: 4, level: 5 });

    expect(validateContentData('subclass', subclassToData({ ...blankSubclass(), classRef: 'fighter', features: [{ ...named, levels: [3] }] }, 'de'), ['de'])).toEqual([]);
    expect(validateContentData('subclass', subclassToData({ ...blankSubclass(), classRef: 'campaign:0193a1b2-0000-7000-8000-0000000000c1@2', features: [{ ...named, levels: [3] }] }, 'de'), ['de'])).toEqual([]);
    expect(validateContentData('species', speciesToData({ ...blankSpecies(), height: 'etwa 1,5 m', traits: [named] }, 'de'), ['de'])).toEqual([]);
    expect(validateContentData('background', backgroundToData({ ...blankBackground(), skills: ['stealth', 'insight'] }), ['de'])).toEqual([]);
    // A feat choice replaces the fixed feat and keeps its lists
    const choice = backgroundToData({ ...blankBackground(), skills: ['stealth'], featMode: 'choice', choiceFeats: ['alert', 'magic-initiate'], choiceCategory: 'general' });
    expect(choice.feat).toBeUndefined();
    expect(choice.featChoice).toEqual({ feats: ['alert', 'magic-initiate'], category: 'general' });
    expect(validateContentData('background', choice, ['de'])).toEqual([]);
    expect(backgroundToData(backgroundFromData(choice))).toEqual(choice);
    expect(backgroundToData({ ...backgroundFromData(choice), featMode: 'fixed' }).featChoice).toBeUndefined();
    // Mechanics of a background keep through the form; an empty list leaves no key
    const withGrants = backgroundToData({ ...blankBackground(), skills: ['stealth'], grants: [{ type: 'drawback', text: { de: 'Test-Nachteil' } }] });
    expect(validateContentData('background', withGrants, ['de'])).toEqual([]);
    expect(backgroundToData(backgroundFromData(withGrants))).toEqual(withGrants);
    expect('grants' in backgroundToData(blankBackground())).toBe(false);
    expect(validateContentData('feat', featToData({ ...blankFeat(), benefits: [named] }, 'de'), ['de'])).toEqual([]);
  });

  it('stores trait options with mechanics and the Long Rest change', () => {
    const named = { key: '', levels: [1], name: 'Testlaune', text: 'Testtext.' };
    const option = (name: string) => ({ ...blankSpeciesOption(), name, text: `${name} text`, grants: [{ type: 'save-dc' as const, name: { de: 'Test DC' }, ability: 'cha' as const }] });
    const trait = { ...named, choice: { options: [option('Test spring'), option('Test winter'), blankSpeciesOption()], rest: true } };
    const data = speciesToData({ ...blankSpecies(), height: 'etwa 1,5 m', traits: [trait] }, 'de');
    const key = data.traits[0].key;
    // Blank options are left out, new options get keys from their names
    expect(data.options?.[key]?.map((entry) => entry.key)).toEqual(['test-spring', 'test-winter']);
    expect(data.restOptions).toEqual([key]);
    expect(validateContentData('species', data, ['de'])).toEqual([]);
    expect(speciesToData(speciesFromData(data, 'de'), 'de')).toEqual(data);
    // A choice with fewer than two named options stores nothing
    const single = speciesToData({ ...blankSpecies(), height: 'x', traits: [{ ...trait, choice: { options: [option('Test spring')], rest: true } }] }, 'de');
    expect(single.options).toBeUndefined();
    expect(single.restOptions).toBeUndefined();
  });

  it('drops species options and class option lists whose trait or feature was removed', () => {
    const dragonborn = only(species.find((entry) => entry.slug === 'dragonborn')!.data, 'en');
    const form = speciesFromData(dragonborn, 'en');
    const data = speciesToData({ ...form, traits: form.traits.filter((trait) => trait.key !== 'draconic-ancestry') }, 'en');
    expect(data.options).toBeUndefined();
    const warlock = classFromData(only(byClass('warlock'), 'en'), 'en');
    const without = classToData({ ...warlock, features: warlock.features.filter((feature) => feature.key !== 'eldritch-invocations') }, 'en');
    expect(without.optionLists).toBeUndefined();
  });
});

describe('tools and starting equipment', () => {
  const ITEM = 'campaign:0193a1b2-0000-7000-8000-0000000000d1@2';

  it('store tool choices and A/B options with items, groups and campaign items', () => {
    const form = {
      ...blankBackground(),
      skills: ['stealth' as const, 'insight' as const],
      tools: { fixed: ['thieves-tools', ITEM, 'thieves-tools'], choices: [{ count: 1, groups: ['musical-instrument' as const] }] },
      equipment: [
        { key: 'x', items: [{ item: 'dagger', quantity: 2 }, { item: ITEM, quantity: 1 }, { groups: ['musical-instrument' as const], quantity: 1, matchesToolChoice: true }], coins: 800 },
        { key: 'y', items: [], coins: 5000 },
      ],
    };
    const data = backgroundToData(form);
    expect(validateContentData('background', data, ['de'])).toEqual([]);
    expect(data.tools).toEqual({ fixed: ['thieves-tools', ITEM], choices: [{ count: 1, groups: ['musical-instrument'] }] });
    expect(data.startingEquipment.map((option) => option.key)).toEqual(['a', 'b']);
    expect(data.startingEquipment[0].items[2]).toEqual({ groups: ['musical-instrument'], quantity: 1, matchesToolChoice: true });
    expect(backgroundToData(backgroundFromData(data))).toEqual(data);

    // Without a tool choice a group line can't reuse it
    const plain = backgroundToData({ ...form, tools: { fixed: [], choices: [] } });
    expect(plain.startingEquipment[0].items[2]).toEqual({ groups: ['musical-instrument'], quantity: 1 });
  });

  it('names the first problem', () => {
    const tools = { fixed: [], choices: [] };
    expect(gearProblem(tools, [])).toBe('noOption');
    expect(gearProblem(tools, [{ key: 'a', items: [{ item: '', quantity: 1 }], coins: 0 }])).toBe('emptyLine');
    expect(gearProblem(tools, [{ key: 'a', items: [{ groups: [], quantity: 1 }], coins: 0 }])).toBe('emptyLine');
    expect(gearProblem({ fixed: [], choices: [{ count: 1, groups: [] }] }, [{ key: 'a', items: [], coins: 0 }])).toBe('emptyChoice');
    expect(gearProblem(tools, [{ key: 'a', items: [], coins: 5000 }])).toBeNull();
  });

  it('keep the equipment of SRD classes and backgrounds editable', () => {
    for (const entry of load<BackgroundData>('backgrounds')) {
      const form = backgroundFromData(entry.data);
      expect(form.equipment.length).toBe(entry.data.startingEquipment.length);
      expect(gearProblem(form.tools, form.equipment)).toBeNull();
    }
    for (const entry of load<ClassData>('classes')) {
      const form = classFromData(entry.data, 'en');
      expect(classToData(form, 'en').startingEquipment).toEqual(entry.data.startingEquipment);
      expect(classToData(form, 'en').tools).toEqual(entry.data.tools);
    }
  });

  it('refuses an item that is neither a slug nor a campaign reference', () => {
    const data = backgroundToData({ ...blankBackground(), skills: ['stealth'], equipment: [{ key: 'a', items: [{ item: 'world:abc', quantity: 1 }], coins: 0 }] });
    expect(validateContentData('background', data, ['de'])).not.toEqual([]);
  });
});

describe('helpers', () => {
  it('builds keys and parses levels', () => {
    expect(slugify('Straße der Äxte!')).toBe('strasse-der-axte');
    expect(withKeys([{ key: '', levels: [1], name: '', text: 'x' }])[0].key).toBe('feature-1');
    expect(parseLevels('3, 6,10 6')).toEqual([3, 6, 10]);
    expect(parseLevels('0')).toBeNull();
    expect(parseLevels('')).toBeNull();
  });
});

describe('rest swap rules', () => {
  const wizard = only(byClass('wizard'), 'en');
  it('accept the rest and class level of a rule', () => {
    expect(validateContentData('class', wizard, ['en'])).toEqual([]);
    expect(validateContentData('class', { ...wizard, restSwaps: [{ slot: 'spells', rest: 'nap' }] }, ['en']).join()).toMatch(/restSwaps.*rest/);
    expect(validateContentData('class', { ...wizard, restSwaps: [{ slot: 'spells', level: 21 }] }, ['en']).join()).toMatch(/restSwaps.*level/);
  });

  it('refuse a second rule for the same slot and rest', () => {
    expect(validateContentData('class', { ...wizard, restSwaps: [{ slot: 'spells' }, { slot: 'spells', count: 1 }] }, ['en']).join()).toMatch(/same slot and rest/);
    expect(validateContentData('class', { ...wizard, restSwaps: [{ slot: 'spells' }, { slot: 'spells', rest: 'short' }] }, ['en'])).toEqual([]);
  });
});

describe('language drafts (plan M7)', () => {
  it('keeps texts in other languages, the 1d12 range and drops blank dialects', () => {
    // An invented language
    const data = { rarity: 'rare' as const, roll: [3, 4] as const, dialects: [{ en: 'Reef', de: 'Riff' }], script: { en: 'Shell notches', de: 'Muschelkerben' } };
    const form = languageFromData(data, 'de');
    expect(form).toMatchObject({ rarity: 'rare', dialects: ['Riff'], script: 'Muschelkerben' });
    const back = languageToData({ ...form, dialects: ['Riffland', ' '], script: 'Kerben' }, 'de');
    expect(back).toEqual({ rarity: 'rare', roll: [3, 4], dialects: [{ en: 'Reef', de: 'Riffland' }], script: { en: 'Shell notches', de: 'Kerben' } });
    expect(validateContentData('language', back)).toEqual([]);
    expect(languageToData(blankLanguage(), 'en')).toEqual({ rarity: 'standard' });
    expect(validateContentData('language', { rarity: 'standard', speakers: 'x' }).length).toBeGreaterThan(0);
  });
});
