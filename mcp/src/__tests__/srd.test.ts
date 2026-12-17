import { describe, expect, it } from 'vitest';
import { dataText, factsText, searchSrd, type SrdHit } from '../tools/srd';

const hits: SrdHit[] = [
  { kind: 'spell', slug: 'fireball', names: ['Fireball', 'Feuerball'], facts: 'level 3, evocation' },
  { kind: 'spell', slug: 'fire-bolt', names: ['Fire Bolt', 'Feuerpfeil'], facts: 'cantrip, evocation' },
  { kind: 'monster', slug: 'fire-elemental', names: ['Fire Elemental', 'Feuerelementar'], facts: 'CR 5' },
  { kind: 'class', slug: 'wizard', names: ['Wizard', 'Magier'], facts: '' },
];

describe('SRD lookups (plan MCP server, rules)', () => {
  it('finds entries by every word of a name in any language, exact names first', () => {
    expect(searchSrd(hits, 'fire', null, 10).map((hit) => hit.slug)).toEqual(['fire-bolt', 'fire-elemental', 'fireball']);
    expect(searchSrd(hits, 'Feuerball', null, 10).map((hit) => hit.slug)).toEqual(['fireball']);
    expect(searchSrd(hits, 'fire', 'monster', 10).map((hit) => hit.slug)).toEqual(['fire-elemental']);
    expect(searchSrd(hits, 'fire bolt', null, 10).map((hit) => hit.slug)).toEqual(['fire-bolt']);
    expect(searchSrd(hits, 'magier', null, 10).map((hit) => hit.slug)).toEqual(['wizard']);
    expect(searchSrd(hits, 'beholder', null, 10)).toEqual([]);
    expect(searchSrd(hits, 'fire', null, 1)).toHaveLength(1);
  });

  it('names list facts and cuts long data', () => {
    expect(factsText({ level: 0, school: 'evocation' })).toBe('cantrip, evocation');
    expect(factsText({ challengeRating: 0.25 })).toBe('CR 0.25');
    expect(factsText({})).toBe('');
    expect(dataText({ ac: 12 })).toBe('{"ac":12}');
    expect(dataText({ text: 'x'.repeat(9000) })).toMatch(/\.\.\. \(cut\)$/);
  });
});

describe('rules_lookup (plan MCP server, rules)', () => {
  it('explains conditions and standard actions as the sheet does, in both languages', async () => {
    const { ruleEntries, findRules } = await import('../tools/srd');
    const { en } = await import('../../../src/i18n/en');
    const { de } = await import('../../../src/i18n/de');
    const english = ruleEntries(en);
    expect(findRules(english, 'prone')).toEqual([{ kind: 'condition', key: 'prone', name: 'Prone', text: en.characters.conditions.rules.prone }]);
    expect(findRules(english, 'dodge').map((entry) => entry.key)).toEqual(['dodge']);
    expect(findRules(english, 'exhaustion')[0]?.name).toBe('Exhaustion');
    expect(findRules(ruleEntries(de), 'liegend').map((entry) => entry.key)).toEqual(['prone']);
    expect(findRules(english, 'beholder')).toEqual([]);
    expect(findRules(english, '').length).toBe(english.length);
  });
});
