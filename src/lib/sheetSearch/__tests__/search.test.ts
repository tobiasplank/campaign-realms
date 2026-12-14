import { describe, expect, it } from 'vitest';
import { normalizeSearch, searchSheet, textsMatch, searchTerm, searchWords, wordMatches, type SearchIndex } from '../search';

const index: SearchIndex = {
  modules: [
    { id: 'skills', tab: 'abilities', terms: [searchTerm('Skills', 'en'), searchTerm('Fertigkeiten', 'de'), searchTerm('check roll', 'en'), searchTerm('Wurf Probe', 'de')] },
    { id: 'saves', tab: 'abilities', terms: [searchTerm('Saving throws', 'en'), searchTerm('Rettungswürfe', 'de')] },
    { id: 'spells', tab: 'spells', terms: [searchTerm('Spellbook', 'en'), searchTerm('Zauberbuch', 'de')] },
  ],
  entries: [
    { id: 'skill:investigation', tab: 'abilities', module: 'skills', terms: [searchTerm('Investigation', 'en'), searchTerm('Nachforschungen', 'de')] },
    { id: 'skill:insight', tab: 'abilities', module: 'skills', terms: [searchTerm('Insight', 'en'), searchTerm('Motiv erkennen', 'de')] },
    { id: 'save:dex', tab: 'abilities', module: 'saves', terms: [searchTerm('Dexterity', 'en'), searchTerm('DEX', 'en'), searchTerm('Geschicklichkeit', 'de'), searchTerm('GES', 'de')] },
    { id: 'save:str', tab: 'abilities', module: 'saves', terms: [searchTerm('Strength', 'en'), searchTerm('Stärke', 'de')] },
    { id: 'spell:bless', tab: 'spells', module: 'spells', terms: [searchTerm('Bless', 'en'), searchTerm('Segnen', 'de')] },
    { id: 'notes', tab: 'persona', module: 'notes', terms: [searchTerm('Owes the innkeeper twelve gold', null)] },
  ],
};

describe('normalizeSearch', () => {
  it('drops case and diacritics and equals written umlauts', () => {
    expect(normalizeSearch('Stärke')).toBe('starke');
    expect(normalizeSearch('Staerke')).toBe('starke');
    expect(normalizeSearch('Rettungswürfe')).toBe(normalizeSearch('Rettungswuerfe'));
    expect(normalizeSearch('Größe')).toBe('grosse');
  });

  it('splits words on anything but letters and digits', () => {
    expect(searchWords('Rettungswurf: Geschick-lichkeit +3')).toEqual(['rettungswurf', 'geschick', 'lichkeit', '3']);
  });

  it('matches prefixes, and inside words from four letters on', () => {
    expect(wordMatches('inv', 'investigation')).toBe(true);
    expect(wordMatches('wurf', 'rettungswurf')).toBe(true);
    expect(wordMatches('ion', 'investigation')).toBe(false);
  });
});

describe('searchSheet', () => {
  it('is inactive without words', () => {
    expect(searchSheet(index, '  ', 'en').active).toBe(false);
  });

  it('finds an entry by its name in another language and reports the alias', () => {
    const result = searchSheet(index, 'Nachforschungen', 'en');
    expect([...result.hits.keys()]).toEqual(['skill:investigation']);
    expect(result.hits.get('skill:investigation')?.alias).toBe('Nachforschungen');
    expect(result.tabCounts.get('abilities')).toBe(1);
    expect(result.modules.has('skills')).toBe(true);
  });

  it('has no alias when the interface language matched', () => {
    expect(searchSheet(index, 'invest', 'en').hits.get('skill:investigation')?.alias).toBeNull();
    expect(searchSheet(index, 'Nachforschungen', 'de').hits.get('skill:investigation')?.alias).toBeNull();
  });

  it('needs every word, from the entry or its module', () => {
    expect([...searchSheet(index, 'Nachforschungen Wurf', 'en').hits.keys()]).toEqual(['skill:investigation']);
    expect([...searchSheet(index, 'investigation check', 'de').hits.keys()]).toEqual(['skill:investigation']);
    expect(searchSheet(index, 'investigation spellbook', 'en').hits.size).toBe(0);
  });

  it('shows a whole module when only its name matches', () => {
    const result = searchSheet(index, 'saving throws', 'en');
    expect([...result.hits.keys()].sort()).toEqual(['save:dex', 'save:str']);
    expect(result.hits.get('save:dex')?.alias).toBeNull();
  });

  it('combines languages and short forms in one query', () => {
    expect([...searchSheet(index, 'rettungswurf dex', 'en').hits.keys()]).toEqual(['save:dex']);
    expect([...searchSheet(index, 'save ges', 'en').hits.keys()]).toEqual([]);
    expect([...searchSheet(index, 'rettungswurfe ges', 'en').hits.keys()]).toEqual(['save:dex']);
  });

  it('searches free text without a language', () => {
    const result = searchSheet(index, 'innkeeper', 'de');
    expect([...result.hits.keys()]).toEqual(['notes']);
    expect(result.hits.get('notes')?.alias).toBeNull();
  });

  it('accepts umlauts typed as plain vowels', () => {
    expect([...searchSheet(index, 'starke', 'en').hits.keys()]).toEqual(['save:str']);
  });
});

describe('textsMatch', () => {
  it('matches every query word in any text, like the sheet search', () => {
    expect(textsMatch('', ['Alert'])).toBe(true);
    expect(textsMatch('ale', ['Alert', 'Wachsam'])).toBe(true);
    expect(textsMatch('wach', ['Alert', 'Wachsam'])).toBe(true);
    expect(textsMatch('werkzeug', ['Diebeswerkzeug'])).toBe(true);
    expect(textsMatch('heavy armor', ['Heavy Armor Master', null])).toBe(true);
    expect(textsMatch('heavy shield', ['Heavy Armor Master'])).toBe(false);
  });
});
