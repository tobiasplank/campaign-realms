import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LocalizedText } from '../../srd/content';
import { validateContentData, type ItemData, type MonsterData, type SpellData } from '../../srd/schema';
import { createEmptyBuild } from '../../rules/srd521/index';
import { parseContentPayload } from '../payload';
import {
  averageOfDice,
  blankCreature,
  blankItem,
  blankNpc,
  challengeDefaults,
  creatureFromMonster,
  creatureToMonster,
  itemFromData,
  itemToData,
  npcFromData,
  npcGmData,
  npcProfileData,
  speedLine,
  spellFromData,
  spellToData,
} from '../drafts';

const load = <T,>(table: string): { slug: string; name: LocalizedText; data: T }[] =>
  JSON.parse(readFileSync(new URL(`../../../data/srd/5.2.1/${table}.json`, import.meta.url), 'utf8'));
const monsters = load<MonsterData>('monsters');
const spells = load<SpellData>('spells');
const items = load<ItemData>('items');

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
  it('round-trips every SRD stat block in each language', () => {
    for (const lang of ['en', 'de']) {
      for (const { slug, data } of monsters) {
        const single = only(data, lang);
        expect(creatureToMonster(creatureFromMonster(single, lang), lang), `${slug} ${lang}`).toEqual(single);
      }
    }
  });

  it('turns a blank form into a valid stat block once the type line is filled in', () => {
    const form = { ...blankCreature('de'), typeLine: 'Mittelgroßer Humanoide, neutral' };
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

  it('round-trips every SRD item, keeping the fields the wizard does not edit', () => {
    for (const { slug, data } of items) {
      const single = only(data, 'en');
      expect(itemToData(itemFromData(single, 'en'), 'en'), slug).toEqual(single);
    }
  });

  it('writes magic items the schema accepts', () => {
    const form = { ...blankItem(), magic: true, rarity: 'rare' as const, attunement: true, attunementNote: 'by a Wizard', costGp: 2.5 };
    const data = itemToData(form, 'en');
    expect(data).toEqual({ cost: 250, magic: { rarity: 'rare', attunement: true, attunementNote: { en: 'by a Wizard' } } });
    expect(validateContentData('item', data, ['en'])).toEqual([]);
    expect(validateContentData('item', { magic: { rarity: 'rare', attunement: false, attunementNote: { en: 'x' } } }, ['en'])).not.toEqual([]);
  });
});

describe('NPC forms', () => {
  it('leaves blank texts out', () => {
    const form = { ...blankNpc(), role: 'Wirtin', secrets: '  ' };
    expect(npcProfileData(form, 'de')).toEqual({ part: 'profile', role: { de: 'Wirtin' } });
    expect(npcGmData(form, '0193a1b2-0000-7000-8000-0000000000b1', 'de')).toEqual({ part: 'gm', profile: '0193a1b2-0000-7000-8000-0000000000b1' });
  });

  it('stores class levels with the strict build parser', () => {
    const profile = '0193a1b2-0000-7000-8000-0000000000b1';
    const build = { ...createEmptyBuild(3), class: 'srd:class:fighter' };
    const data = npcGmData({ ...blankNpc(), build }, profile, 'en');
    expect(data.build).toEqual(build);
    expect(npcFromData(null, data, null, 'en').build).toEqual(build);
    const payload = (gm: object) => parseContentPayload('npc', { v: 1, lineageId: profile, name: { en: 'Sergeant' }, description: { en: '' }, data: gm });
    expect(payload(data).ok).toBe(true);
    expect(payload({ ...data, build: { ...build, level: 99 } }).ok).toBe(false);
    expect(payload({ ...data, statBlock: {} }).ok).toBe(false);
  });
});
