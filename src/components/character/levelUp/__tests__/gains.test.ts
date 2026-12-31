/** What the level-up wizard and the "Done" dialog say a level brings */
import { describe, expect, it } from 'vitest';
import { getTranslations, LOCALES } from '../../../../i18n';
import { fighterBuild, ref, srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import { createRulesLabels } from '../../labels';
import { countOf, isLong, newGains, valueChanges, type GainTexts } from '../gains';
import { fitPlan, levelsOf, type LevelUpData } from '../plan';

const textsOf = (locale: 'en' | 'de'): GainTexts => {
  const dictionary = getTranslations(locale);
  return { content: srd, labels: createRulesLabels(dictionary, locale, srd), dictionary };
};
const texts = textsOf('en');
const base = fighterBuild();
const planned = (count: number, patch: Partial<LevelUpData['plan']> = {}): LevelUpData => {
  const plan = fitPlan({ classes: [], hitPoints: [], choices: {} }, count, base);
  return { count, plan: { ...plan, hitPoints: plan.hitPoints.map(() => 'fixed' as const), ...patch } };
};
const ends = (data: LevelUpData) => {
  const levels = levelsOf(base, data, srd);
  return [levels[0].resolvedBefore, levels[levels.length - 1].resolvedAfter] as const;
};

describe('fitPlan', () => {
  it('gives new levels the class of the level before and keeps what was decided', () => {
    const two = fitPlan({ classes: [ref('class', 'rogue')], hitPoints: ['fixed'], choices: {} }, 2, base);
    expect(two.classes).toEqual([ref('class', 'rogue'), ref('class', 'rogue')]);
    expect(two.hitPoints).toEqual(['fixed', null]);
  });

  it('drops levels and their swaps when fewer are taken', () => {
    const swap = { level: 1, slot: 'a', remove: 'b', add: 'c' };
    const one = fitPlan({ classes: [ref('class', 'fighter'), ref('class', 'fighter')], hitPoints: ['fixed', 7], choices: {}, swaps: [{ ...swap, level: 0 }, swap] }, 1, base);
    expect(one.classes).toHaveLength(1);
    expect(one.hitPoints).toEqual(['fixed']);
    expect(one.swaps).toEqual([{ ...swap, level: 0 }]);
  });
});

describe('levelsOf', () => {
  it('builds every level on the one before', () => {
    const levels = levelsOf(base, planned(3), srd);
    expect(levels.map(({ level }) => level)).toEqual([2, 3, 4]);
    expect(levels[1].before).toBe(levels[0].after);
  });
});

describe('valueChanges', () => {
  it('names hit points first and counts every value once', () => {
    for (const locale of LOCALES) {
      const values = valueChanges(...ends(planned(4)), textsOf(locale), true);
      const names = getTranslations(locale).levelUp.levelStep.values;
      expect(values.slice(0, 3).map(({ label }) => label)).toEqual([names['max-hp'], names['proficiency-bonus'], names['hit-dice']]);
      expect(new Set(values.map(({ label }) => label)).size).toBe(values.length);
      expect(values.every(({ before, after }) => before !== after)).toBe(true);
    }
  });

  it('shows attacks only when asked, since a campaign character may carry other weapons', () => {
    const label = texts.labels.entry('item', ref('item', 'greatsword'));
    const [before, after] = ends(planned(4));
    expect(valueChanges(before, after, texts, true).map((value) => value.label)).toContain(label);
    expect(valueChanges(before, after, texts, false).map((value) => value.label)).not.toContain(label);
  });
});

describe('countOf', () => {
  it('counts plain and signed numbers and leaves other texts alone', () => {
    expect(countOf({ label: '', before: '12', after: '20' })).toEqual({ sign: '', from: 12, to: 20 });
    expect(countOf({ label: '', before: '+2', after: '+3' })).toEqual({ sign: '+', from: 2, to: 3 });
    expect(countOf({ label: '', before: '4 / 2', after: '4 / 3' })).toBeNull();
    expect(countOf({ label: '', before: 'none', after: '2' })).toBeNull();
    expect(countOf({ label: '', before: '-1', after: '+1' })).toBeNull();
  });
});

describe('isLong', () => {
  it('sets only long texts below their name', () => {
    expect(isLong({ before: '+2', after: '+3' })).toBe(false);
    expect(isLong({ before: '4 / 3', after: '4 / 3 / 3 / 2' })).toBe(true);
  });
});

describe('newGains', () => {
  const subclass = ref('subclass', 'champion');
  it('puts the subclass first, then the features, each name once', () => {
    const levels = levelsOf(base, planned(3), srd);
    const slots = levels[2].resolvedAfter.slots;
    const slot = slots.find(({ kind }) => kind === 'subclass');
    const feat = slots.find(({ kind }) => kind === 'feat' && !levels[0].resolvedBefore.slots.some(({ id }) => id === slots.find((entry) => entry.kind === 'feat')?.id));
    expect(slot).toBeDefined();
    const choices = { [slot?.id ?? '']: [subclass], ...(feat ? { [feat.id]: [ref('feat', 'ability-score-improvement')] } : {}) };
    const [before, after] = ends(planned(3, { choices }));
    const gains = newGains(before, after, texts);
    expect(gains[0].entry).toEqual({ kind: 'subclass', ref: subclass });
    expect(gains.some(({ feature }) => feature)).toBe(true);
    expect(gains.some(({ feature }) => feature?.key === 'fighter-subclass')).toBe(false);
    expect(new Set(gains.map(({ name }) => name)).size).toBe(gains.length);
    expect(newGains(before, after, texts, new Set([subclass])).some(({ entry }) => entry?.ref === subclass)).toBe(false);
  });

  it('leaves out that a feat may be taken again', () => {
    const levels = levelsOf(base, planned(3), srd);
    const slot = levels[2].resolvedAfter.slots.find(({ id, kind }) => kind === 'feat' && !levels[0].resolvedBefore.slots.some((before) => before.id === id));
    const [before, after] = ends(planned(3, { choices: { [slot?.id ?? '']: [ref('feat', 'ability-score-improvement')] } }));
    const gains = newGains(before, after, texts);
    expect(gains.some(({ entry }) => entry?.ref === ref('feat', 'ability-score-improvement'))).toBe(true);
    expect(gains.some(({ feature }) => feature?.key === 'repeatable')).toBe(false);
  });

  it('is empty when nothing changed', () => {
    const [before] = ends(planned(1));
    expect(newGains(before, before, texts)).toEqual([]);
  });
});
