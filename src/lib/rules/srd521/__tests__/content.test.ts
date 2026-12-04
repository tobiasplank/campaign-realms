import { describe, expect, it } from 'vitest';
import { createRulesContent, refKey, resolveRef } from '../content.ts';
import { pickLanguages } from '../../../srd/load.ts';
import { loadSrdSources, srd } from './fixtures.ts';

describe('rules content', () => {
  it('accepts every SRD entry', () => {
    expect(srd.rejected).toEqual([]);
    expect(srd.list('class')).toHaveLength(12);
    expect(srd.list('subclass')).toHaveLength(12);
    expect(srd.list('spell')).toHaveLength(339);
    for (const entry of srd.list('class')) expect(entry.data.levels).toHaveLength(20);
    expect(srd.list('item').length).toBeGreaterThan(150);
  });

  it('accepts content reduced to one language per text (wizard payload)', () => {
    const german = createRulesContent(
      loadSrdSources().map((source) => ({
        ...source,
        name: pickLanguages(source.name, ['de', 'en']) as typeof source.name,
        data: pickLanguages(source.data, ['de', 'en']),
      })),
    );
    expect(german.rejected).toEqual([]);
    expect(german.get('spell', 'fireball')?.data.range).toEqual({ de: '45 Meter' });
  });

  it('resolves slugs and references', () => {
    expect(resolveRef('class', 'fighter')).toBe('srd:class:fighter');
    expect(resolveRef('class', 'srd:class:fighter')).toBe('srd:class:fighter');
    expect(resolveRef('class', 'srd:feat:alert')).toBeNull();
    expect(resolveRef('class', 'Not A Slug')).toBeNull();
    const campaign = 'campaign:0190f5f4-1c2b-7cde-8f00-0123456789ab@3';
    expect(resolveRef('class', campaign)).toBe(campaign);
    expect(refKey(campaign)).toBe('0190f5f4-1c2b-7cde-8f00-0123456789ab');
    expect(srd.get('class', 'fighter')?.ref).toBe('srd:class:fighter');
    expect(srd.get('feat', 'srd:class:fighter')).toBeNull();
  });

  it('rejects malformed homebrew instead of trusting it', () => {
    const content = createRulesContent([
      ...loadSrdSources(),
      {
        kind: 'class',
        ref: 'campaign:0190f5f4-1c2b-7cde-8f00-0123456789ab@1',
        name: { de: 'Kaputt' },
        data: { hitDie: 7 },
      },
      { kind: 'class', slug: 'Bad Slug', name: { en: 'x' }, data: {} },
    ]);
    expect(content.rejected.map((entry) => entry.ref)).toEqual([
      'campaign:0190f5f4-1c2b-7cde-8f00-0123456789ab@1',
      'Bad Slug',
    ]);
    expect(content.get('class', 'campaign:0190f5f4-1c2b-7cde-8f00-0123456789ab@1')).toBeNull();
  });
});
