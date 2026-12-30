import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getTranslations, LOCALES } from '../../../../i18n';
import { parsePremade, type PremadeRow } from '../../../../lib/premade/premade';
import { playLimits } from '../../../../lib/play/state';
import { deriveCharacterSheet } from '../../../../lib/rules/srd521/derive';
import { srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import { searchSheet } from '../../../../lib/sheetSearch/search';
import { createRulesLabels } from '../../labels';
import { searchId } from '../searchContext';
import { buildSheetIndex } from '../searchIndex';

const premades = JSON.parse(readFileSync(new URL('../../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
const build = parsePremade(premades.find((row) => row.slug === 'dwarf-cleric')!)!.build;
const sheet = deriveCharacterSheet(build, srd);
const locales = LOCALES.map((locale) => ({ locale, dictionary: getTranslations(locale), labels: createRulesLabels(getTranslations(locale), locale, srd) }));
const index = buildSheetIndex({ sheet, content: srd, build, story: null, notes: 'Owes the innkeeper twelve gold', limits: playLimits(sheet, srd, null), locales });
const hits = (query: string, ui = 'en') => [...searchSheet(index, query, ui).hits.keys()];

describe('character sheet search index', () => {
  it('finds a skill by its German name in an English interface and names the match', () => {
    const result = searchSheet(index, 'Nachforschungen', 'en');
    expect(result.hits.get(searchId.skill('investigation'))?.alias).toBe('Nachforschungen');
    // Passive Investigation in German is "Passive Nachforschungen"
    expect(result.hits.has(searchId.sense('investigation'))).toBe(true);
    expect(result.tabCounts.get('abilities')).toBe(2);
  });

  it('finds the English name in a German interface', () => {
    expect(searchSheet(index, 'investigation check', 'de').hits.get(searchId.skill('investigation'))?.alias).toBe('Investigation');
  });

  it('narrows saving throws by ability in either language', () => {
    expect(hits('save dex')).toEqual([searchId.save('dex')]);
    expect(hits('rettungswurf ges')).toEqual([searchId.save('dex')]);
  });

  it('finds skills and abilities by other common names in both languages', () => {
    expect(hits('Medizin', 'de')).toContain(searchId.skill('medicine'));
    expect(hits('Einschüchterung', 'de')).toContain(searchId.skill('intimidation'));
    expect(hits('erste hilfe', 'de')).toEqual([searchId.skill('medicine')]);
    expect(hits('sneak')).toContain(searchId.skill('stealth'));
    expect(hits('endurance save')).toEqual([searchId.save('con')]);
    expect(hits('ausdauer rettungswurf', 'de')).toEqual([searchId.save('con')]);
    // An alias of the other language names only itself, not the whole list
    expect(searchSheet(index, 'Medizin', 'en').hits.get(searchId.skill('medicine'))?.alias).toBe('Medizin');
  });

  it('shows a whole module by its name', () => {
    expect(hits('Fertigkeiten').length).toBe(18);
  });

  it('covers every tab of a spellcaster', () => {
    const tabs = new Set(index.entries.map((entry) => entry.tab));
    expect([...tabs].sort()).toEqual(['abilities', 'actions', 'features', 'inventory', 'persona', 'spells']);
    expect(hits('spell slot')).toContain(searchId.slot(1));
    expect(hits('dodge', 'de')).toEqual([searchId.action('dodge')]);
    expect(hits('ausweichen', 'en')).toEqual([searchId.action('dodge')]);
  });

  it('searches the notes as free text', () => {
    expect(hits('innkeeper')).toEqual([searchId.notes]);
  });
});

describe('companions in the sheet search', () => {
  const withCompanion = buildSheetIndex({
    sheet,
    content: srd,
    build,
    story: null,
    notes: '',
    limits: playLimits(sheet, srd, null),
    locales,
    companions: [{ id: 'abc', names: ['Storm', 'Riding Horse', 'Reitpferd'], notes: 'Afraid of thunder' }],
  });

  it('finds a companion by its name, its creature in any language and its notes', () => {
    for (const query of ['storm', 'reitpferd', 'riding horse', 'thunder', 'begleiter']) {
      expect(searchSheet(withCompanion, query, 'en').hits.has(searchId.companion('abc'))).toBe(true);
    }
    expect(searchSheet(withCompanion, 'reitpferd', 'en').tabCounts.get('companions')).toBe(1);
  });
});
