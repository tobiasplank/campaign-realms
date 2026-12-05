import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isComplete, validateCharacterBuild } from '../../rules/srd521/validate';
import { STORY_FIELDS } from '../../rules/srd521/parse';
import { srd } from '../../rules/srd521/__tests__/fixtures';
import { parsePremade, premadeDraftValues, type PremadeRow } from '../premade';

const source = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as (PremadeRow & { sortOrder: number })[];
const templates = source.map((entry) => ({ entry, premade: parsePremade(entry) }));

describe('premade characters', () => {
  it('has unique slugs and parses every template', () => {
    expect(new Set(source.map((entry) => entry.slug)).size).toBe(source.length);
    for (const { entry, premade } of templates) expect(premade, entry.slug).not.toBeNull();
  });

  it.each(templates.map(({ entry, premade }) => [entry.slug, premade] as const))('%s is a complete level 1 build without warnings', (_slug, premade) => {
    const issues = validateCharacterBuild(premade!.build, srd);
    expect(issues).toEqual([]);
    expect(isComplete(issues)).toBe(true);
    expect(premade!.build.level).toBe(1);
    expect(premade!.build.multiclass).toBeUndefined();
  });

  it('names, summaries and story fields exist in English and German', () => {
    for (const { premade } of templates) {
      for (const text of [premade!.name, premade!.summary, ...Object.values(premade!.story)]) {
        expect(text?.en).toBeTruthy();
        expect(text?.de).toBeTruthy();
      }
    }
  });

  it('uses only SRD content', () => {
    for (const { premade } of templates) {
      const refs = [premade!.build.class, premade!.build.species, premade!.build.background, ...Object.values(premade!.build.choices).flat()];
      for (const value of refs) if (value?.includes(':')) expect(value.startsWith('srd:'), value).toBe(true);
    }
  });

  it('rejects malformed rows', () => {
    const valid = source[0];
    expect(parsePremade({ ...valid, slug: 'Bad Slug' })).toBeNull();
    expect(parsePremade({ ...valid, name: { de: 'Nur Deutsch' } })).toBeNull();
    expect(parsePremade({ ...valid, story: { secretsx: { en: 'x' } } })).toBeNull();
    expect(parsePremade({ ...valid, build: { ...(valid.build as object), level: 0 } })).toBeNull();
  });

  it('fills the wizard in the user language and adapts the ability method to the campaign', () => {
    const premade = templates[0].premade!;
    const values = premadeDraftValues(premade, 'de');
    expect(values.name).toBe(premade.name.de);
    expect(Object.keys(values.story).sort()).toEqual([...STORY_FIELDS].sort());
    expect(values.story.personality).toBe(premade.story.personality?.de);
    expect(values.story.secrets).toBe('');
    expect(values.build).not.toBe(premade.build);

    const pointBuy = premadeDraftValues(premade, 'en', ['point-buy']).build;
    expect(pointBuy.abilities?.method).toBe('point-buy');
    expect(validateCharacterBuild(pointBuy, srd, { abilityMethods: ['point-buy'] })).toEqual([]);
    expect(premade.build.abilities?.method).toBe('standard-array');
  });
});
