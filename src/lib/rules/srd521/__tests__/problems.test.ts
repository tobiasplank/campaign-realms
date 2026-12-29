import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices.ts';
import { characterProblems, isAsked } from '../problems.ts';
import { formerRef } from '../references.ts';
import { validateCharacterBuild } from '../validate.ts';
import { fighterBuild, makeBuild, ref, srd } from './fixtures.ts';

const problemsOf = (build: ReturnType<typeof fighterBuild>) => characterProblems(resolveBuild(build, srd), validateCharacterBuild(build, srd), srd);

describe('characterProblems', () => {
  it('finds nothing in a complete build', () => {
    expect(problemsOf(fighterBuild())).toEqual([]);
  });

  it('sorts problems by dependency: class before origin before feats', () => {
    const build = fighterBuild();
    build.class = formerRef('0193a1b2-0000-7000-8000-00000000000b');
    build.choices['species.trait.versatile.feat'] = [formerRef('0193a1b2-0000-7000-8000-00000000000c')];
    build.background = null;
    const stages = problemsOf(build).map((problem) => problem.stage);
    expect(stages[0]).toBe('class');
    expect(stages.indexOf('origin')).toBeGreaterThan(stages.lastIndexOf('class'));
    expect(stages.indexOf('features')).toBeGreaterThan(stages.lastIndexOf('origin'));
  });

  it('names the slot of a choice and ignores warnings', () => {
    const build = makeBuild({ ...fighterBuild(), choices: { ...fighterBuild().choices, 'class.skills': ['perception'] } });
    const problem = problemsOf(build).find((entry) => entry.slotId === 'class.skills');
    expect(problem?.stage).toBe('features');
    expect(problemsOf(build).every((entry) => entry.issue.severity !== 'warning')).toBe(true);
    expect(ref('class', 'fighter')).toBe(build.class);
  });

  it('leaves free places among prepared spells to the spellbook, never cantrips or the spells of a spellbook', () => {
    const slots = problemsOf(makeBuild({ level: 1, class: ref('class', 'wizard'), choices: {} })).map((problem) => problem.slotId);
    expect(slots).toEqual(expect.arrayContaining(['class.cantrips', 'class.spellbook', 'class.skills']));
    expect(slots).not.toContain('class.spells');
    // A Bard's spells change only with a level, so a missing one stays an open choice
    expect(problemsOf(makeBuild({ level: 1, class: ref('class', 'bard'), choices: {} })).map((problem) => problem.slotId)).toContain('class.spells');
  });

  it('finds the problem a proposal names, the increases as one point', () => {
    const [problem] = problemsOf(makeBuild({ ...fighterBuild(), class: null }));
    expect(isAsked(problem, [`${problem.issue.code}|${problem.issue.path}`])).toBe(true);
    expect(isAsked(problem, ['choice.incomplete|class.skills'])).toBe(false);
    const increases = problemsOf(makeBuild({ ...fighterBuild(), backgroundBonus: {} })).find((entry) => entry.issue.path === 'backgroundBonus');
    expect(increases && isAsked(increases, ['background-bonus.ability-not-allowed|backgroundBonus'])).toBe(true);
  });
});
