/** The lines of the quiet card on one's own sheet */
import { describe, expect, it } from 'vitest';
import { getTranslations, LOCALES } from '../../../i18n';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { characterProblems } from '../../../lib/rules/srd521/problems';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { validateResolved } from '../../../lib/rules/srd521/validate';
import { fighterBuild, makeBuild, ref, srd } from '../../../lib/rules/srd521/__tests__/fixtures';
import { describeProblem } from '../../campaign/players/problemText';
import { createRulesLabels } from '../labels';
import { openPoint } from '../openPoints';

function pointsOf(build: CharacterBuild, locale: (typeof LOCALES)[number] = 'de') {
  const resolved = resolveBuild(build, srd);
  const issues = validateResolved(resolved, srd, {});
  const dictionary = getTranslations(locale);
  const labels = createRulesLabels(dictionary, locale, srd);
  return characterProblems(resolved, issues, srd).map((problem) =>
    openPoint(problem, issues, resolved, srd, labels, dictionary, locale, describeProblem(problem.issue, issues, resolved, labels, dictionary, locale, { kind: 'own' })),
  );
}
const point = (build: CharacterBuild, key: string) => pointsOf(build).find((entry) => entry.key === key);

// SRD: the Sage is proficient in Arcana and History
const druid = (choices: CharacterBuild['choices']) => makeBuild({ level: 1, class: ref('class', 'druid'), background: ref('background', 'sage'), choices });

describe('openPoint', () => {
  it('says how much of a choice is made and where it comes from', () => {
    expect(point(druid({ 'class.skills': ['nature'] }), 'choice.incomplete|class.skills')).toEqual({
      key: 'choice.incomplete|class.skills',
      kind: 'open',
      title: 'Fertigkeiten',
      text: 'Durch „Druide“ darfst du 2 wählen. Bisher gewählt: 1.',
    });
  });

  it('names both places a skill comes from', () => {
    expect(point(druid({ 'class.skills': ['arcana', 'nature'] }), 'choice.already-proficient|class.skills')).toEqual({
      key: 'choice.already-proficient|class.skills',
      kind: 'fix',
      title: 'Fertigkeiten',
      text: '„Arkane Kunde“ hast du doppelt, durch „Druide“ und durch „Weiser“. Hier kannst du stattdessen etwas anderes wählen.',
    });
  });

  it('names no source when several picks are taken', () => {
    const rogue = makeBuild({ level: 1, class: ref('class', 'rogue'), background: ref('background', 'criminal'), choices: { 'class.skills': ['stealth', 'sleight-of-hand', 'insight', 'deception'] } });
    expect(point(rogue, 'choice.already-proficient|class.skills')?.text).toBe('„Heimlichkeit“ und „Fingerfertigkeit“ hast du doppelt. Hier kannst du stattdessen etwas anderes wählen.');
  });

  it('says what is no longer offered and what is too much', () => {
    expect(point(druid({ 'class.skills': ['athletics', 'nature'] }), 'choice.invalid|class.skills')?.text).toBe('„Athletik“ steht hier nicht zur Wahl und zählt auf dem Bogen nicht. Hier kannst du stattdessen etwas anderes wählen.');
    expect(point(druid({ 'class.skills': ['nature', 'insight', 'medicine'] }), 'choice.too-many|class.skills')?.text).toBe('Du hast hier 3 gewählt, erlaubt sind 2. Was zu viel ist, zählt auf dem Bogen nicht.');
  });

  it('leaves no placeholder open', () => {
    const builds = [fighterBuild(), druid({}), druid({ 'class.skills': ['arcana', 'arcana', 'athletics'] }), makeBuild({ class: null, background: null, species: null, abilities: null }), makeBuild({ level: 5, choices: {} })];
    for (const locale of LOCALES) for (const build of builds) for (const entry of pointsOf(build, locale)) expect(`${entry.title} ${entry.text}`, entry.key).not.toMatch(/\{\w+\}|undefined/);
  });
});
