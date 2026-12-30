import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LocalizedText } from '../../srd/content';
import { validateContentData, type ItemData, type MonsterData, type SpellData } from '../../srd/schema';
import { createEmptyBuild } from '../../rules/srd521/index';
import { LIBRARY_CONTENT } from '../kinds';
import { parseContentPayload } from '../registry';
import {
  averageOfDice,
  blankCreature,
  blankItem,
  blankCommoner,
  challengeDefaults,
  creatureFromMonster,
  creatureToMonster,
  itemFromData,
  itemIsWorn,
  itemToData,
  itemTakesWeaponBonus,
  withItemBase,
  commonerFromData,
  commonerGmData,
  commonerProfileData,
  speedLine,
  blankSpellFacts,
  spellFactsProblem,
  spellFromData,
  spellToData,
  syncCreature,
  type StatBlockNames,
} from '../drafts';
import { typeLineOf, typeLineTags } from '../../srd/statBlockText';

const load = <T,>(table: string): { slug: string; name: LocalizedText; data: T }[] =>
  JSON.parse(readFileSync(new URL(`../../../data/srd/5.2.1/${table}.json`, import.meta.url), 'utf8'));
const monsters = load<MonsterData>('monsters');
const spells = load<SpellData>('spells');
const items = load<ItemData>('items');
const languages = load<unknown>('languages');

/** Names of SRD languages and items, as the wizard builds them from the index */
const srdNames: StatBlockNames = {
  name: (ref) => {
    const entry = [...languages, ...items].find((candidate) => candidate.slug === ref);
    return entry ? entry.name.en : null;
  },
  find: (line, name) => {
    const list = line === 'languages' ? languages : items;
    const lower = name.toLowerCase();
    return list.find((entry) => Object.values(entry.name).some((text) => text.toLowerCase() === lower))?.slug ?? null;
  },
};
const namesIn = (lang: 'en' | 'de'): StatBlockNames => ({
  ...srdNames,
  name: (ref) => [...languages, ...items].find((candidate) => candidate.slug === ref)?.name[lang] ?? null,
});

/** Keeps only `lang` in every localized text, like a payload written in one language */
const only = <T,>(value: T, lang: string): T =>
  JSON.parse(JSON.stringify(value), (_key, entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.en === 'string' && typeof entry.de === 'string' ? { [lang]: entry[lang] } : entry,
  );

describe('rules tables', () => {
  it('match the XP and proficiency bonus of every SRD monster', () => {
    for (const { slug, data } of monsters) {
      const expected = challengeDefaults(data.challengeRating);
      expect(expected.proficiencyBonus, slug).toBe(data.proficiencyBonus);
      // The PDF prints 8,000 XP once for CR 12 (Archmage), and CR 0 is worth 0 or 10 XP
      if (slug !== 'archmage') expect([expected.xp, ...(data.challengeRating === 0 ? [0] : [])], slug).toContain(data.xp);
    }
  });

  it('computes average hit points from hit dice', () => {
    expect(averageOfDice('18d12+126')).toBe(243);
    expect(averageOfDice('3d6')).toBe(10);
    expect(averageOfDice('1d4 - 1')).toBe(1);
    expect(averageOfDice('3x6')).toBeNull();
    for (const { slug, data } of monsters) expect(averageOfDice(data.hitPoints.formula), slug).toBe(data.hitPoints.average);
  });

  it('prints speed lines like the SRD in both languages', () => {
    let matched = 0;
    for (const { data } of monsters) {
      if (/form only|choice|Wahl|gestalt/i.test(data.speedText.en + data.speedText.de)) continue;
      expect(speedLine(data.speed, 'en')).toBe(data.speedText.en);
      expect(speedLine(data.speed, 'de')).toBe(data.speedText.de);
      matched += 1;
    }
    expect(matched).toBeGreaterThan(320);
  });
});

describe('creature forms', () => {
  it('round-trips every SRD stat block in each language, adding the structured values', () => {
    let structured = 0;
    for (const lang of ['en', 'de'] as const) {
      for (const { slug, data } of monsters) {
        const single = only(data, lang);
        const result = creatureToMonster(creatureFromMonster(single, lang, namesIn(lang)), lang);
        const { defenses, languages: languageRefs, gear, ...printed } = result;
        expect(printed, `${slug} ${lang}`).toEqual(single);
        expect(validateContentData('monster', result, [lang]), `${slug} ${lang}`).toEqual([]);
        if (defenses || languageRefs || gear) structured += 1;
      }
    }
    expect(structured).toBeGreaterThan(400);
  });

  it('generates the type line of every SRD stat block in both languages', () => {
    for (const lang of ['en', 'de']) {
      for (const { slug, data } of monsters) {
        const line = data.typeLine[lang];
        expect(typeLineOf({ ...data, tags: typeLineTags(line) }, lang), `${slug} ${lang}`).toBe(line);
      }
    }
  });

  it('reads defenses, languages and gear from printed lines and keeps lines that say more', () => {
    const lich = monsters.find((entry) => entry.slug === 'lich')!;
    const form = creatureFromMonster(only(lich.data, 'de'), 'de', namesIn('de'));
    const sorted = Object.fromEntries(Object.entries(form.defenses).map(([key, list]) => [key, [...list].sort()]));
    expect(sorted).toEqual({ resistances: ['cold', 'lightning'], vulnerabilities: [], immunities: ['necrotic', 'poison'], conditionImmunities: ['charmed', 'exhaustion', 'frightened', 'paralyzed', 'poisoned'] });
    expect(form.detailsEdited.immunities).toBe(false);
    const archmage = monsters.find((entry) => entry.slug === 'archmage')!;
    const mage = creatureFromMonster(only(archmage.data, 'en'), 'en', namesIn('en'));
    // "Charmed (with Mind Blank)" and "Common plus five other languages" stay as written
    expect(mage.detailsEdited.immunities).toBe(true);
    expect(mage.detailsEdited.languages).toBe(true);
    const bandit = creatureFromMonster(only(monsters.find((entry) => entry.slug === 'bandit')!.data, 'en'), 'en', namesIn('en'));
    expect(bandit.gear.sort()).toEqual(['leather-armor', 'light-crossbow', 'scimitar']);
    expect(bandit.languages.sort()).toEqual(['common', 'thieves-cant']);
  });

  it('regenerates printed lines from the choice until the DM edits them', () => {
    const names = namesIn('en');
    let form = syncCreature({ ...blankCreature('en'), languages: ['draconic', 'common'], defenses: { resistances: ['fire'], vulnerabilities: [], immunities: ['poison'], conditionImmunities: ['poisoned'] } }, 'en', names);
    expect(form.typeLine).toBe('Medium Humanoid, Neutral');
    expect(form.details.languages).toBe('Common, Draconic');
    expect(form.details.immunities).toBe('Poison; Poisoned');
    form = syncCreature({ ...form, typeTags: 'Wizard', sizes: ['medium', 'small'], details: { ...form.details, languages: 'Common, Draconic; telepathy 60 ft.' }, detailsEdited: { ...form.detailsEdited, languages: true } }, 'en', names);
    expect(form.typeLine).toBe('Medium or Small Humanoid (Wizard), Neutral');
    form = syncCreature({ ...form, languages: ['common'] }, 'en', names);
    expect(form.details.languages).toBe('Common, Draconic; telepathy 60 ft.');
    const data = creatureToMonster(form, 'en');
    expect(data.languages).toEqual(['common']);
    expect(data.defenses).toEqual({ resistances: ['fire'], immunities: ['poison'], conditionImmunities: ['poisoned'] });
    expect(validateContentData('monster', data, ['en'])).toEqual([]);
  });

  it('rejects unknown conditions and references in structured values', () => {
    const data = creatureToMonster(blankCreature('en'), 'en');
    expect(validateContentData('monster', { ...data, defenses: { conditionImmunities: ['sleepy'] } }, ['en'])).not.toEqual([]);
    expect(validateContentData('monster', { ...data, defenses: { armor: ['fire'] } }, ['en'])).not.toEqual([]);
    expect(validateContentData('monster', { ...data, gear: ['Not a slug!'] }, ['en'])).not.toEqual([]);
    expect(validateContentData('monster', { ...data, gear: ['dagger', 'dagger'] }, ['en'])).not.toEqual([]);
    expect(validateContentData('monster', { ...data, gear: ['campaign:01a240e4-26d7-79b3-b850-bfdd13a7bc1d@2'] }, ['en'])).toEqual([]);
  });

  it('keeps what an attack is made with while its text is edited', () => {
    const form = blankCreature('en');
    form.sections.actions.entries.push({ name: 'Axe', text: 'Hits.', item: 'greataxe' }, { name: 'Frost Axe', text: 'Hits.', crumbles: true }, { name: 'Bite', text: 'Bites.' });
    const again = creatureFromMonster(creatureToMonster(form, 'en'), 'en');
    again.sections.actions.entries[0] = { ...again.sections.actions.entries[0], text: 'Hits hard.' };
    expect(creatureToMonster(again, 'en').sections.actions?.entries).toEqual([
      { name: { en: 'Axe' }, text: { en: 'Hits hard.' }, item: 'greataxe' },
      { name: { en: 'Frost Axe' }, text: { en: 'Hits.' }, crumbles: true },
      { name: { en: 'Bite' }, text: { en: 'Bites.' } },
    ]);
  });

  it('turns a blank form into a valid stat block with a generated type line', () => {
    const form = blankCreature('de');
    expect(form.typeLine).toBe('Mittelgroßer Humanoide, neutral');
    form.sections.actions.entries.push({ name: 'Faust', text: '*Nahkampfangriffswurf:* +2' }, { name: ' ', text: '' });
    const data = creatureToMonster(form, 'de');
    expect(validateContentData('monster', data, ['de'])).toEqual([]);
    expect(data.speedText).toEqual({ de: '9 m' });
    expect(data.sections).toEqual({ actions: { entries: [{ name: { de: 'Faust' }, text: { de: '*Nahkampfangriffswurf:* +2' } }] } });
  });
});

describe('spell and item forms', () => {
  it('round-trips SRD spells', () => {
    for (const { slug, data } of spells) {
      const single = only(data, 'de');
      expect(spellToData(spellFromData(single, 'de'), 'de'), slug).toEqual(single);
    }
  });

  it('stores the numbers of campaign spells', () => {
    const { data } = spells[0];
    const form = { ...spellFromData(only(data, 'de'), 'de'), facts: { ...blankSpellFacts(), damage: [{ dice: '3d6', type: 'fire' as const }, { dice: '', type: 'cold' as const }], higherDice: '1d6' } };
    const stored = spellToData(form, 'de');
    expect(stored.facts).toEqual({ save: { ability: 'dex', half: true }, damage: [{ dice: '3d6', type: 'fire' }], higher: { dice: '1d6', target: 'damage' } });
    expect(validateContentData('spell', stored, ['de'])).toEqual([]);
    expect(spellToData(spellFromData(stored, 'de'), 'de')).toEqual(stored);
    expect(spellFactsProblem(form.facts)).toBeNull();
    expect(spellFactsProblem({ ...form.facts, higherDice: '1w6' })).toBe('dice');
    expect(spellFactsProblem({ ...blankSpellFacts(), roll: 'none', damage: [] })).toBe('empty');
  });

  it('keeps the repair power of campaign spells', () => {
    const { data } = spells[0];
    const single = { ...only(data, 'en'), repair: { stages: 2, aboveDefault: true, broken: false } };
    expect(spellToData(spellFromData(single, 'en'), 'en')).toEqual(single);
    expect(spellToData({ ...spellFromData(single, 'en'), repair: null }, 'en')).not.toHaveProperty('repair');
  });

  it('round-trips every SRD item, keeping the fields the wizard does not edit', () => {
    for (const { slug, data } of items) {
      const single = only(data, 'en');
      expect(itemToData(itemFromData(single, 'en'), 'en'), slug).toEqual(single);
    }
  });

  it('keeps who an item is for only on what is worn or held', () => {
    const wearers = { sizes: ['small' as const] };
    const worn = { ...blankItem(), useKind: 'wear' as const, useSlots: ['head' as const], wearers };
    expect(itemToData(worn, 'en').wearers).toEqual(wearers);
    expect(itemFromData(itemToData(worn, 'en'), 'en').wearers).toEqual(wearers);
    expect(itemToData({ ...blankItem(), wearers }, 'en')).not.toHaveProperty('wearers');
    expect(itemToData({ ...worn, wearers: {} }, 'en')).not.toHaveProperty('wearers');
    expect([itemIsWorn(worn), itemIsWorn(blankItem()), itemIsWorn({ ...blankItem(), itemKind: 'weapon' })]).toEqual([true, false, true]);
  });

  it('writes magic items the schema accepts', () => {
    const form = { ...blankItem(), magic: true, rarity: 'rare' as const, attunement: true, attunementNote: 'by a Wizard', costGp: 2.5 };
    const data = itemToData(form, 'en');
    expect(data).toEqual({ cost: 250, magic: { rarity: 'rare', attunement: true, attunementNote: { en: 'by a Wizard' } } });
    expect(validateContentData('item', data, ['en'])).toEqual([]);
    expect(validateContentData('item', { magic: { rarity: 'rare', attunement: false, attunementNote: { en: 'x' } } }, ['en'])).not.toEqual([]);
  });
});

describe('magic item bases', () => {
  const longsword = only(items.find((entry) => entry.slug === 'longsword')!.data, 'en');

  it('takes the weapon data and weight of the chosen base and stores its slug', () => {
    const form = withItemBase({ ...blankItem(), magic: true, rarity: 'rare' as const, magicKind: 'weapon' as const, bonusWeapon: 2 }, 'longsword', longsword, 'en');
    expect(itemTakesWeaponBonus(form)).toBe(true);
    const data = itemToData(form, 'en');
    expect(data).toMatchObject({ base: 'longsword', weapon: longsword.weapon, weight: longsword.weight, bonus: { weapon: 2 } });
    expect(validateContentData('item', data, ['en'])).toEqual([]);
    // No base: the slug goes, the weapon data stays to edit by hand
    expect(itemToData(withItemBase(form, null, null, 'en'), 'en')).not.toHaveProperty('base');
  });
});

describe('custom item rules', () => {
  it('stores doses and cured conditions of consumables', () => {
    const form = { ...blankItem(), useKind: 'consume' as const, useVerb: 'apply' as const, useHeal: '2d8+2', useDoses: '1d4 + 1', useCures: ['poisoned' as const] };
    const data = itemToData(form, 'en');
    expect(data.use?.consume).toEqual({ verb: 'apply', heal: '2d8+2', doses: '1d4+1', cures: ['poisoned'] });
    expect(validateContentData('item', data, ['en'])).toEqual([]);
    expect(itemFromData(data, 'en')).toMatchObject({ useDoses: '1d4+1', useCures: ['poisoned'] });
  });

  it('writes light sources, water vessels, liquids and lengths and reads them back', () => {
    const lantern = { ...blankItem(), weight: 2, costGp: 5, useKind: 'light' as const, useLightHours: 6, useLightFuel: 'oil' as const };
    const lanternData = itemToData(lantern, 'en');
    expect(lanternData.use).toEqual({ category: 'light', slots: ['mainHand', 'offHand'], light: { hours: 6, fuel: 'srd:item:oil' } });
    expect(itemFromData(lanternData, 'en')).toMatchObject({ useKind: 'light', useLightHours: 6, useLightFuel: 'oil' });
    expect(validateContentData('item', lanternData, ['en'])).toEqual([]);

    const flask = { ...blankItem(), weight: 0.5, useKind: 'vessel' as const, useLiquidCapacity: 2 };
    const flaskData = itemToData(flask, 'en');
    expect(flaskData.use).toEqual({ category: 'container', liquid: { capacity: 2 } });
    expect(itemFromData(flaskData, 'en')).toMatchObject({ useKind: 'vessel', useLiquidCapacity: 2 });
    expect(validateContentData('item', flaskData, ['en'])).toEqual([]);

    const cord = { ...blankItem(), weight: 3, useLength: 30 };
    expect(itemToData(cord, 'en').use).toEqual({ length: 30 });
    expect(itemFromData(itemToData(cord, 'en'), 'en')).toMatchObject({ useKind: 'none', useLength: 30 });

    const tonic = { ...blankItem(), useKind: 'consume' as const, useVerb: 'drink' as const, useWater: 0.25, useContains: 0.5 };
    expect(itemToData(tonic, 'en').use).toEqual({ category: 'consumable', consume: { verb: 'drink' }, nourish: { water: 0.25 }, liquid: { contains: 0.5 } });
  });
});

describe('commoner forms', () => {
  it('leaves blank texts out', () => {
    const form = { ...blankCommoner(), role: 'Wirtin', secrets: '  ' };
    expect(commonerProfileData(form, 'de')).toEqual({ part: 'profile', role: { de: 'Wirtin' } });
    expect(commonerGmData(form, '0193a1b2-0000-7000-8000-0000000000b1', 'de')).toEqual({ part: 'gm', profile: '0193a1b2-0000-7000-8000-0000000000b1' });
  });

  it('stores class levels with the strict build parser', () => {
    const profile = '0193a1b2-0000-7000-8000-0000000000b1';
    const build = { ...createEmptyBuild(3), class: 'srd:class:fighter' };
    const data = commonerGmData({ ...blankCommoner(), build }, profile, 'en');
    expect(data.build).toEqual(build);
    expect(commonerFromData(null, data, null, 'en').build).toEqual(build);
    const payload = (gm: object) => parseContentPayload(LIBRARY_CONTENT, 'commoner', { v: 1, lineageId: profile, name: { en: 'Sergeant' }, description: { en: '' }, data: gm });
    expect(payload(data).ok).toBe(true);
    expect(payload({ ...data, build: { ...build, level: 99 } }).ok).toBe(false);
    expect(payload({ ...data, statBlock: {} }).ok).toBe(false);
  });
});
