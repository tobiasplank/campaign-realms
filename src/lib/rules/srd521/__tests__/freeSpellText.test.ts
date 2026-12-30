import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sheetSpellActions } from '../../../encounters/spellActions';
import { spellFactsForm, spellFactsProblem, spellFactsToData } from '../../../campaignContent/drafts';
import { entryTextFacts } from '../../../srd/spellFactsWire';
import { campaignSpellFacts, freeSpellFacts } from '../freeSpellText';
import { createRulesContent } from '../content';
import { deriveCharacterSheet } from '../derive';
import { readSpellFacts, spellFacts, withModifier } from '../spellFacts';
import { loadSrdSources, makeBuild, ref } from './fixtures';

interface SpellRow {
  slug: string;
  description: { en: string; de: string };
}
const spells = JSON.parse(readFileSync(new URL('../../../../data/srd/5.2.1/spells.json', import.meta.url), 'utf8')) as SpellRow[];

describe('spell texts written freely (session feedback of 2026-12-29)', () => {
  // Invented spells
  it.each([
    ['Das Ziel muss einen Rettungswurf auf Geschicklichkeit schaffen oder erleidet 3W6 Feuerschaden, bei Erfolg die Hälfte.', { save: 'dex', half: true, damage: [{ dice: '3d6', type: 'fire' }] }],
    ['GES-Rettungswurf, 2w8 Kälte', { save: 'dex', damage: [{ dice: '2d8', type: 'cold' }] }],
    ['Mach einen Zauberangriff. Bei einem Treffer 4W10 + 3 Punkte nekrotischer Schaden.', { attack: 'ranged', damage: [{ dice: '4d10 + 3', type: 'necrotic' }] }],
    ['Nahkampf-Zauberangriff: Das Ziel nimmt 1W8 plus deinen Zaubermodifikator Blitzschaden.', { attack: 'melee', damage: [{ dice: '1d8', type: 'lightning', modifier: true }] }],
    ['Alle im Umkreis erleiden 12 Feuerschaden.', { damage: [{ dice: '12', type: 'fire' }] }],
    ['Der Schaden beträgt 5W4.', { damage: [{ dice: '5d4' }] }],
    ['Ein Verbündeter erhält 2W8 + Zaubermodifikator Trefferpunkte zurück.', { damage: [], heal: { dice: '2d8', modifier: true } }],
    ['Heilt 10 TP.', { damage: [], heal: { dice: '10', modifier: false } }],
    ['make a dex save or take 2d6 fire damage, half on a success', { save: 'dex', half: true, damage: [{ dice: '2d6', type: 'fire' }] }],
  ])('reads %s', (text, facts) => {
    expect(freeSpellFacts(text)).toMatchObject(facts);
  });

  it('finds nothing where nothing is rolled', () => {
    for (const text of ['Verbündete haben einen Vorteil auf Weisheitsrettungswürfe.', 'Verringert erlittenen Schaden um 1W4.', 'Du erhältst 5 temporäre Trefferpunkte.', 'Du sprichst mit Pflanzen innerhalb von 9 Metern.', '']) {
      const facts = freeSpellFacts(text);
      expect([facts.attack, facts.save, facts.heal, facts.damage], text).toEqual([undefined, undefined, undefined, []]);
    }
  });

  it('reads higher slots and cantrips that grow', () => {
    expect(freeSpellFacts('3W6 Feuerschaden.\n\nAuf höheren Graden: +1W6 pro Grad.').upcast).toEqual({ kind: 'dice', dice: '1d6', target: 'damage' });
    expect(freeSpellFacts('1W6 Säureschaden.\n\n**Zaubertrick-Aufwertung:** auf Stufe 5 (2W6), 11 (3W6) und 17 (4W6).').cantrip).toEqual({ kind: 'dice', steps: ['2d6', '3d6', '4d6'] });
  });

  it('reads the German SRD texts as the English ones, with few exceptions', () => {
    const roll = (facts: ReturnType<typeof readSpellFacts>) => JSON.stringify([facts.attack, facts.save, facts.damage, facts.heal]);
    const different = spells.filter((spell) => roll(readSpellFacts(spell.description.en)) !== roll(freeSpellFacts(spell.description.de)));
    // Forms chosen on casting, areas that hurt later: 5 in 100 at most
    expect(different.length).toBeLessThan(spells.length * 0.05);
    for (const slug of ['fireball', 'fire-bolt', 'guiding-bolt', 'cure-wounds', 'magic-missile', 'hold-person', 'spiritual-weapon']) expect(different.map((spell) => spell.slug)).not.toContain(slug);
  });

  it('never takes long, whatever the text', () => {
    const start = performance.now();
    freeSpellFacts('1W6 plus '.repeat(2000));
    freeSpellFacts('Schaden 3 '.repeat(2000));
    freeSpellFacts('a'.repeat(20000));
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('keeps the fixed phrases first and gives the wizard a form that can be stored', () => {
    const english = spells.find((spell) => spell.slug === 'fireball')!.description.en;
    expect(campaignSpellFacts(english)).toEqual({ ...readSpellFacts(english) });
    const form = spellFactsForm(campaignSpellFacts('Rettungswurf auf Weisheit oder 2W6 psychischer Schaden.'));
    expect(spellFactsProblem(form)).toBeNull();
    expect(spellFactsToData(form)).toEqual({ save: { ability: 'wis', half: false }, damage: [{ dice: '2d6', type: 'psychic' }] });
  });
});

describe('what a spell does not do at once', () => {
  const damage = (text: string) => campaignSpellFacts(text).damage.map(({ dice }) => dice);
  const conditions = (text: string) => campaignSpellFacts(text).conditions;

  it('leaves out damage of a later turn', () => {
    expect(damage('Zu Beginn seines nächsten Zuges erleidet es 1W6 Giftschaden.')).toEqual([]);
    expect(damage('Das Ziel erleidet am Ende jedes seiner Züge 2W4 Feuerschaden.')).toEqual([]);
    expect(damage('Eine Kreatur, die ihren Zug in der Wolke beginnt, erleidet 2W6 Säureschaden.')).toEqual([]);
    expect(damage('At the start of its next turn it takes 1d6 Poison damage.')).toEqual([]);
    expect(damage('Das Ziel erleidet 2W6 Feuerschaden und zu Beginn seines nächsten Zuges weitere 1W6 Feuerschaden.')).toEqual(['2d6']);
  });

  it('keeps damage beside a duration or a later save', () => {
    expect(damage('Das Ziel erleidet 3W6 Giftschaden und ist bis zum Ende seines nächsten Zuges vergiftet.')).toEqual(['3d6']);
    expect(damage('It takes 2d8 Cold damage until the end of its turn.')).toEqual(['2d8']);
    expect(damage('Das Ziel erleidet 2W6 Feuerschaden und kann am Ende jedes seiner Züge den Rettungswurf wiederholen.')).toEqual(['2d6']);
  });

  it('leaves out what other attacks deal, not its own', () => {
    expect(damage('Deine Waffenangriffe verursachen zusätzlich 1W6 Feuerschaden.')).toEqual([]);
    expect(damage('Your weapon attacks deal an extra 1d6 Fire damage.')).toEqual([]);
    expect(damage('Die Waffe verursacht 1W8 zusätzlichen gleißenden Schaden.')).toEqual([]);
    expect(damage('Führe einen Fernkampf-Zauberangriff aus. Bei einem Treffer erleidet das Ziel 2W6 Kälteschaden und zusätzlich 1W6 Stichschaden.')).toEqual(['2d6', '1d6']);
    expect(damage('Waffen regnen herab: Rettungswurf auf Geschicklichkeit oder 3W6 Stichschaden.')).toEqual(['3d6']);
  });

  it('names only conditions somebody gets', () => {
    expect(conditions('Das Ziel kann nicht bezaubert werden.')).toEqual([]);
    expect(conditions('Das Ziel kann nicht bezaubert oder verängstigt werden.')).toEqual([]);
    expect(conditions("The target can't be charmed and is immune to the Frightened condition.")).toEqual([]);
    expect(conditions('Du bist immun gegen den Zustand Vergiftet.')).toEqual([]);
    expect(conditions('Das Ziel kann sich nicht bewegen und ist gelähmt.')).toEqual(['paralyzed']);
    expect(conditions('Wer den Rettungswurf nicht besteht, ist verängstigt und kann nicht bezaubert werden.')).toEqual(['frightened']);
  });
});

describe('damage plus the spellcasting ability modifier', () => {
  it('is read from the SRD text (Spiritual Weapon)', () => {
    const facts = spellFacts(spells.find((spell) => spell.slug === 'spiritual-weapon')!.description.en);
    expect(facts.damage).toEqual([{ dice: '1d8', type: 'force', modifier: true }]);
    expect([3, 0, -1].map((value) => withModifier(facts.damage[0], value))).toEqual(['1d8 + 3', '1d8', '1d8 - 1']);
  });
});

describe('a save the target has to make', () => {
  const save = (slug: string) => spellFacts(spells.find((spell) => spell.slug === slug)!.description.en).save;
  it('is not read from a spell that helps with saves', () => {
    expect(['haste', 'beacon-of-hope', 'gaseous-form'].map(save)).toEqual([undefined, undefined, undefined]);
    expect(['fireball', 'counterspell', 'conjure-animals'].map(save)).toEqual(['dex', 'con', 'dex']);
  });
});

describe('campaign spells in a fight', () => {
  const spell = (id: string, text: string, more: object = {}) => ({
    kind: 'spell' as const,
    ref: `campaign:01a25000-0000-7000-8000-00000000000${id}@1`,
    name: { de: `Zauber ${id}` },
    description: { de: text },
    data: { level: 1, school: 'evocation', classes: ['wizard'], castingTime: { de: 'Aktion' }, ritual: false, range: { de: '18 Meter' }, components: ['V'], concentration: false, duration: { de: 'Unmittelbar' }, ...more },
  });
  const own = [spell('1', 'Das Ziel legt einen Konstitutionsrettungswurf ab und erleidet 2W6 Kälteschaden, bei Erfolg die Hälfte.'), spell('2', 'Ein Licht erscheint.'), spell('3', 'Ein Licht erscheint.', { facts: { attack: 'ranged', damage: [{ dice: '1d6', type: 'radiant' }] } })];
  const content = createRulesContent([...loadSrdSources(), ...own]);

  it('take their targets and dice from a German text; stored facts win; one without numbers says so', () => {
    const build = makeBuild({ level: 3, class: ref('class', 'wizard'), abilities: { method: 'standard-array', base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } }, choices: { 'class.spellbook': own.map((entry) => entry.ref), 'class.spells': own.map((entry) => entry.ref) } });
    const actions = sheetSpellActions(deriveCharacterSheet(build, content), content, 'de');
    const of = (name: string) => actions.find((entry) => entry.name === name)!;
    expect(of('Zauber 1').at(1)).toMatchObject({ damage: '2d6', save: { ability: 'con', half: true } });
    expect(of('Zauber 1').unread).toBeUndefined();
    expect(of('Zauber 2')).toMatchObject({ unread: true });
    expect(of('Zauber 3').at(1)).toMatchObject({ damage: '1d6' });
    expect(of('Zauber 3').at(1).effect).toBeUndefined();
  });

  it('leaves SRD spells to the strict reading', () => {
    expect(entryTextFacts({ ref: ref('spell', 'fireball'), description: { de: '3W6 Feuerschaden' } })).toBeUndefined();
  });
});
