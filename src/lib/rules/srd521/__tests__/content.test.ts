import { describe, expect, it } from 'vitest';
import { createRulesContent, refKey, resolveRef } from '../content.ts';
import { pickLanguages } from '../../../srd/load.ts';
import { loadSrdSources, srd } from './fixtures.ts';
import { spellRefs } from '../choices.ts';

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

  it('lists campaign spells on campaign class spell lists, any class revision', () => {
    const classId = '0190f5f4-1c2b-7cde-8f00-0123456789ab';
    const guidance = srd.get('spell', 'guidance')!;
    const spellRef = 'campaign:0190f5f4-1c2b-7cde-8f00-0123456789ac@1';
    const content = createRulesContent([
      ...loadSrdSources(),
      { kind: 'spell', ref: spellRef, name: { en: 'Hearth Light' }, data: { ...guidance.data, classes: ['cleric', `campaign:${classId}@1`] } },
    ]);
    expect(content.rejected).toEqual([]);
    expect(spellRefs(content, classId, 0, 0)).toEqual([spellRef]);
    expect(spellRefs(content, 'cleric', 0, 0)).toContain(spellRef);
    expect(spellRefs(content, 'wizard', 0, 0)).not.toContain(spellRef);
  });
});
