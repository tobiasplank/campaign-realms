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
import { describeProblem, type ProblemVoice } from '../problemText';

function describeCode(build: CharacterBuild, code: string, locale: (typeof LOCALES)[number] = 'de', options: RulesOptions = {}, voice?: ProblemVoice) {
  const resolved = resolveBuild(build, srd);
  const issues = validateResolved(resolved, srd, options);
  const issue = issues.find((candidate) => candidate.code === code);
  if (!issue) throw new Error(`${code} not among ${issues.map((candidate) => candidate.code).join(', ')}`);
  const dictionary = getTranslations(locale);
  return describeProblem(issue, issues, resolved, createRulesLabels(dictionary, locale, srd), dictionary, locale, voice);
}

// SRD: the Acolyte raises Intelligence, Wisdom or Charisma
const acolyte = (backgroundBonus: CharacterBuild['backgroundBonus']) => makeBuild({ background: ref('background', 'acolyte'), backgroundBonus });

describe('open points for DM roles', () => {
  it('names the background, what it can increase and where the increase is', () => {
    expect(describeCode(acolyte({ str: 2, dex: 1 }), 'background-bonus.ability-not-allowed')).toEqual({
      title: 'Attributswerterhöhung',
      headline: 'Die Attributswerterhöhung passt nicht zum Hintergrund',
      text: 'Der Hintergrund „Akolyth“ erlaubt Intelligenz, Weisheit oder Charisma. Auf dem Bogen sind noch Stärke um 2 und Geschicklichkeit um 1 erhöht.',
      meaning: null,
      ask: 'Bitte wähle, welcher Wert durch deinen Hintergrund steigen soll. Möglich sind Intelligenz, Weisheit oder Charisma.',
      keepable: true,
    });
  });

  it('names only the abilities that do not fit', () => {
    expect(describeCode(acolyte({ int: 2, str: 1 }), 'background-bonus.ability-not-allowed').text).toContain('ist noch Stärke um 1 erhöht.');
  });

  it('speaks to the player and names the character to a DM role', () => {
    const say = (voice: ProblemVoice, build = acolyte({ int: 1, str: 2 })) => describeCode(build, 'background-bonus.ability-not-allowed', 'de', {}, voice).text;
    expect(say({ kind: 'own' })).toBe('Der Hintergrund „Akolyth“ erlaubt Intelligenz, Weisheit oder Charisma. Auf deinem Bogen ist noch Stärke um 2 erhöht.');
    expect(say({ kind: 'dm', name: 'Bram Eisenhand' })).toContain('Bei Bram Eisenhand ist noch Stärke um 2 erhöht.');
    expect(say({ kind: 'dm', name: 'Bram Eisenhand' }, acolyte({ str: 2, dex: 1 }))).toContain('Bei Bram Eisenhand sind noch Stärke um 2 und Geschicklichkeit um 1 erhöht.');
    expect(describeCode(makeBuild({ level: 5 }), 'level.not-allowed', 'de', { maxStartingLevel: 1 }, { kind: 'own' }).text).toMatch(/^Dein Charakter hat Stufe 5\./);
  });

  it('never offers to allow what every sheet of the campaign is aligned with', () => {
    expect(describeCode(makeBuild({ abilities: { method: 'standard-array', base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } } }), 'abilities.method-not-allowed', 'de', { abilityMethods: [] }).keepable).toBe(false);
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
          for (const voice of [undefined, { kind: 'own' }, { kind: 'dm', name: 'Bram Eisenhand' }] as const) {
            const { headline, text, ask } = describeProblem(issue, issues, resolved, labels, dictionary, locale, voice);
            expect(`${headline} ${text} ${ask}`, issue.code).not.toMatch(/\{\w+\}/);
          }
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
