/** Open points in words for DM roles: they name what stands on the sheet and what the rules expect */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getTranslations, LOCALES } from '../../../../i18n';
import { replaceField } from '../../../../lib/characters/campaignCheck';
import { resolveBuild } from '../../../../lib/rules/srd521/choices';
import { validateResolved, type RulesOptions } from '../../../../lib/rules/srd521/validate';
import type { CharacterBuild } from '../../../../lib/rules/srd521/types';
import { makeBuild, ref, srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import { createRulesLabels } from '../../../character/labels';
import { describeProblem } from '../problemText';

function describeCode(build: CharacterBuild, code: string, locale: (typeof LOCALES)[number] = 'de', options: RulesOptions = {}) {
  const resolved = resolveBuild(build, srd);
  const issues = validateResolved(resolved, srd, options);
  const issue = issues.find((candidate) => candidate.code === code);
  if (!issue) throw new Error(`${code} not among ${issues.map((candidate) => candidate.code).join(', ')}`);
  const dictionary = getTranslations(locale);
  return describeProblem(issue, issues, resolved, createRulesLabels(dictionary, locale, srd), dictionary, locale);
}

// SRD: the Acolyte raises Intelligence, Wisdom or Charisma
const acolyte = (backgroundBonus: CharacterBuild['backgroundBonus']) => makeBuild({ background: ref('background', 'acolyte'), backgroundBonus });

describe('open points for DM roles', () => {
  it('names the background, what it can increase and where the increase is', () => {
    expect(describeCode(acolyte({ str: 2, dex: 1 }), 'background-bonus.ability-not-allowed')).toEqual({
      title: 'Attributserhöhung',
      text: 'Der Hintergrund „Akolyth“ kann Intelligenz, Weisheit oder Charisma erhöhen. Auf dem Bogen steht die Erhöhung aber bei Stärke (+2) und Geschicklichkeit (+1).',
      meaning: 'Auf dem Bogen zählt es schon so.',
      ask: 'Bitte verteile die Erhöhungen deines Hintergrunds neu. Möglich sind Intelligenz, Weisheit oder Charisma.',
      keepable: true,
    });
  });

  it('names only the abilities that do not fit', () => {
    expect(describeCode(acolyte({ int: 2, str: 1 }), 'background-bonus.ability-not-allowed').text).toContain('steht die Erhöhung aber bei Stärke (+1).');
  });

  it('offers to leave rule breaks, never missing choices', () => {
    expect(describeCode(acolyte({}), 'background-bonus.missing')).toMatchObject({ keepable: false, meaning: 'Bis das gewählt ist, fehlt es auf dem Bogen.' });
    expect(describeCode(makeBuild({ level: 5 }), 'level.not-allowed', 'de', { maxStartingLevel: 1 })).toMatchObject({
      keepable: true,
      text: 'Der Charakter hat Stufe 5. Diese Kampagne erlaubt zum Start höchstens Stufe 1.',
    });
  });

  it('leaves no placeholder open', () => {
    const builds = [acolyte({ str: 2, dex: 1 }), acolyte({}), acolyte({ int: 1 }), makeBuild({ level: 5, choices: {} }), makeBuild({ class: null, background: null, species: null, abilities: null })];
    for (const locale of LOCALES) {
      const dictionary = getTranslations(locale);
      const labels = createRulesLabels(dictionary, locale, srd);
      for (const build of builds) {
        const resolved = resolveBuild(build, srd);
        const issues = validateResolved(resolved, srd, { maxStartingLevel: 1, multiclass: false, abilityMethods: [] });
        for (const issue of issues.filter(({ severity }) => severity !== 'warning')) {
          const { title, text, ask } = describeProblem(issue, issues, resolved, labels, dictionary, locale);
          expect(`${title} ${text} ${ask}`, issue.code).not.toMatch(/\{\w+\}/);
        }
      }
    }
  });

  it('has words for every open point of the rules engine', () => {
    const folder = new URL('../../../../lib/rules/srd521/', import.meta.url);
    const source = readdirSync(folder).filter((name) => name.endsWith('.ts')).map((name) => readFileSync(new URL(name, folder), 'utf8')).join('\n');
    const codes = [...source.matchAll(/severity: '(?:error|incomplete)', code: '([^']+)'/g)].map((match) => match[1]);
    expect(codes.length).toBeGreaterThan(30);
    for (const locale of LOCALES) expect(Object.keys(getTranslations(locale).takeover.points.texts)).toEqual(expect.arrayContaining([...codes, 'choice.incomplete', 'choice.not-enough-options', 'class.missing', 'background.missing', 'species.missing']));
  });
});

describe('replacing the background', () => {
  // SRD: the Criminal raises Dexterity, Constitution or Intelligence
  const criminal = ref('background', 'criminal');

  it('keeps increases the new background allows', () => {
    expect(replaceField(acolyte({ int: 2, con: 1 }), srd, 'background', criminal)).toEqual({ kind: 'field', field: 'background', to: criminal });
  });

  it('opens the choice again when they do not fit', () => {
    expect(replaceField(acolyte({ wis: 2, int: 1 }), srd, 'background', criminal)).toEqual({ kind: 'field', field: 'background', to: criminal, reset: true });
  });
});
