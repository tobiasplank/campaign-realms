/**
 * Backgrounds that offer a feat choice (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, phase M4). "Test
 * background" is invented; it lists SRD feats only.
 */
import { describe, expect, it } from 'vitest';
import { createRulesContent } from '../content.ts';
import { backgroundFeatOptions, resolveBuild } from '../choices.ts';
import { fighterBuild, loadSrdSources, ref } from './fixtures.ts';
import { validateContentData } from '../../../srd/schema.ts';
import type { BackgroundFeatChoice } from '../../../srd/schema.ts';

/** The SRD with the Soldier background offering `featChoice` instead of its feat */
function contentWith(featChoice: BackgroundFeatChoice) {
  const sources = loadSrdSources().map((source) => {
    if (source.kind !== 'background' || source.slug !== 'soldier' || !source.data || typeof source.data !== 'object') return source;
    const { feat: _fixed, ...rest } = source.data as Record<string, unknown>;
    return { ...source, name: { en: 'Test background' }, data: { ...rest, featChoice } };
  });
  return createRulesContent(sources);
}

describe('parser', () => {
  const soldier = loadSrdSources().find((source) => source.kind === 'background' && source.slug === 'soldier')!.data as Record<string, unknown>;
  const { feat, ...withoutFeat } = soldier;
  const check = (data: Record<string, unknown>) => validateContentData('background', data, ['en']);

  it('accepts a fixed feat or a feat choice', () => {
    expect(check(soldier)).toEqual([]);
    expect(check({ ...withoutFeat, featChoice: { feats: ['alert'] } })).toEqual([]);
    expect(check({ ...withoutFeat, featChoice: { category: 'general' } })).toEqual([]);
    expect(check({ ...withoutFeat, featChoice: { feats: ['alert', 'campaign:0193a1b2-0000-7000-8000-0000000000b4@1'], category: 'origin' } })).toEqual([]);
  });

  it('rejects both, neither, empty, duplicate and unknown entries', () => {
    expect(check({ ...soldier, featChoice: { feats: ['alert'] } })).not.toEqual([]);
    expect(check(withoutFeat)).not.toEqual([]);
    expect(check({ ...withoutFeat, featChoice: {} })).not.toEqual([]);
    expect(check({ ...withoutFeat, featChoice: { feats: [] } })).not.toEqual([]);
    expect(check({ ...withoutFeat, featChoice: { feats: ['alert', 'alert'] } })).not.toEqual([]);
    expect(check({ ...withoutFeat, featChoice: { feats: ['Not a slug'] } })).not.toEqual([]);
    expect(check({ ...withoutFeat, featChoice: { category: 'legendary' } })).not.toEqual([]);
    expect(check({ ...withoutFeat, featChoice: { feats: ['alert'], count: 2 } })).not.toEqual([]);
    expect(feat).toBeDefined();
  });
});

describe('resolver', () => {
  it('offers the listed feats and every feat of the category', () => {
    const content = contentWith({ feats: ['alert'] });
    expect(backgroundFeatOptions(content, { feats: ['alert', 'unknown-feat'] })).toEqual([ref('feat', 'alert')]);
    const general = content.list('feat').filter((entry) => entry.category === 'general').map((entry) => entry.ref);
    expect(general.length).toBeGreaterThan(0);
    expect(backgroundFeatOptions(content, { feats: ['alert'], category: 'general' })).toEqual([ref('feat', 'alert'), ...general]);
  });

  it('asks for the feat and applies the pick', () => {
    const content = contentWith({ feats: ['alert', 'savage-attacker'] });
    const build = fighterBuild();
    const open = resolveBuild(build, content);
    const slot = open.slots.find((candidate) => candidate.id === 'background.feat');
    expect(slot?.kind).toBe('feat');
    expect(slot?.source).toBe('background');
    expect(slot?.options).toEqual([ref('feat', 'alert'), ref('feat', 'savage-attacker')]);
    expect(open.feats.some((entry) => entry.via === 'background')).toBe(false);

    const picked = resolveBuild({ ...build, choices: { ...build.choices, 'background.feat': [ref('feat', 'savage-attacker')] } }, content);
    expect(picked.feats.find((entry) => entry.via === 'background')?.ref).toBe(ref('feat', 'savage-attacker'));
    // A feat the choice doesn't offer counts for nothing
    const other = resolveBuild({ ...build, choices: { ...build.choices, 'background.feat': [ref('feat', 'grappler')] } }, content);
    expect(other.feats.some((entry) => entry.via === 'background')).toBe(false);
  });
});
