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
