/**
 * Homebrew species options (plan 20261215_plan_homebrew_mechanics_and_reserve.md,
 * phase M4, D): options with mechanics, options that change after a Long
 * Rest, save DCs. "Test species" and its options are invented.
 */
import { describe, expect, it } from 'vitest';
import { createRulesContent } from '../content.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { resolveBuild } from '../choices.ts';
import { restSwapSlots, withRestChoices } from '../restChoices.ts';
import { fighterBuild, loadSrdSources } from './fixtures.ts';
import { validateContentData, type SpeciesOption } from '../../../srd/schema.ts';

const text = (en: string) => ({ en });
const options: SpeciesOption[] = [
  { key: 'spring', name: text('Test spring'), grants: [{ type: 'save-dc', name: text('Test step'), ability: 'con' }] },
  { key: 'winter', name: text('Test winter'), grants: [{ type: 'resistance', damageTypes: ['cold'] }] },
];

/** The SRD with Human replaced by a species whose trait offers `options` */
function contentWith(restOptions?: string[]) {
  const sources = loadSrdSources().map((source) => {
    if (source.kind !== 'species' || source.slug !== 'human' || !source.data || typeof source.data !== 'object') return source;
    const data = {
      creatureType: 'humanoid',
      sizes: ['medium'],
      height: text('Test height'),
      speed: 30,
      traits: [{ key: 'mood', level: 1, name: text('Test mood'), description: text('Test mood text.') }],
      options: { mood: options },
      ...(restOptions ? { restOptions } : {}),
    };
    return { ...source, name: text('Test species'), data };
  });
  return createRulesContent(sources);
}

/** The fighter build with the Human choices replaced by the mood pick */
const buildWith = (mood: string) => {
  const build = fighterBuild();
  const choices = Object.fromEntries(Object.entries(build.choices).filter(([id]) => !id.startsWith('species.')));
  return { ...build, choices: { ...choices, 'species.option.mood': [mood] } };
};

describe('parser', () => {
  const base = { creatureType: 'humanoid', sizes: ['medium'], height: text('x'), speed: 30, traits: [{ key: 'mood', level: 1, name: text('x'), description: text('x') }] };
  const check = (data: Record<string, unknown>) => validateContentData('species', data, ['en']);

  it('accepts option mechanics, rest options and save DCs', () => {
    expect(check({ ...base, options: { mood: options }, restOptions: ['mood'] })).toEqual([]);
  });

  it('rejects rest options without options, bad save DCs and unknown keys', () => {
    expect(check({ ...base, restOptions: ['mood'] })).not.toEqual([]);
    expect(check({ ...base, options: { mood: options }, restOptions: ['other'] })).not.toEqual([]);
    expect(check({ ...base, options: { mood: options }, restOptions: ['mood', 'mood'] })).not.toEqual([]);
    expect(check({ ...base, options: { mood: options }, restOptions: [] })).not.toEqual([]);
    const bad = (grant: Record<string, unknown>) => check({ ...base, options: { mood: [options[1], { key: 'x', name: text('x'), grants: [grant] }] } });
    expect(bad({ type: 'save-dc', name: text('x'), ability: 'luck' })).not.toEqual([]);
    expect(bad({ type: 'save-dc', ability: 'cha' })).not.toEqual([]);
    expect(bad({ type: 'save-dc', name: text('x'), ability: 'cha', bonus: 2 })).not.toEqual([]);
  });
});

describe('engine', () => {
  it('applies the mechanics of the picked option and shows it on the trait', () => {
    const content = contentWith();
    const spring = deriveCharacterSheet(buildWith('spring'), content);
    // 8 + Proficiency Bonus 2 + Constitution modifier (13 + 1 from the background = 14: +2)
    expect(spring.traits?.saveDcs).toEqual([{ name: text('Test step'), ability: 'con', dc: 12 }]);
    expect(spring.resistances).not.toContain('cold');
    expect(spring.features.find((feature) => feature.key === 'mood')?.option).toBe('spring');
    const winter = deriveCharacterSheet(buildWith('winter'), content);
    expect(winter.resistances).toContain('cold');
    expect(winter.traits?.saveDcs ?? []).toEqual([]);
  });

  it('lets marked traits change their option after a Long Rest', () => {
    const fixed = contentWith();
    expect(restSwapSlots(resolveBuild(buildWith('spring'), fixed), fixed, 'long').some((swap) => swap.slot.id === 'species.option.mood')).toBe(false);

    const content = contentWith(['mood']);
    const resolved = resolveBuild(buildWith('spring'), content);
    const swap = restSwapSlots(resolved, content, 'long').find((entry) => entry.slot.id === 'species.option.mood');
    expect(swap?.picks).toEqual(['spring']);
    expect(swap?.limit).toBe(1);
    expect(restSwapSlots(resolved, content, 'short').some((entry) => entry.slot.id === 'species.option.mood')).toBe(false);

    const changed = withRestChoices(buildWith('spring'), { 'species.option.mood': ['winter'] }, content);
    expect(deriveCharacterSheet(changed, content).resistances).toContain('cold');
    // Values the trait doesn't offer are ignored
    expect(withRestChoices(buildWith('spring'), { 'species.option.mood': ['summer'] }, content).choices['species.option.mood']).toEqual(['spring']);
  });
});
