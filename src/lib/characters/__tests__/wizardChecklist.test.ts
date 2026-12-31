import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../../rules/srd521/choices';
import { freePlacesAsHints } from '../../rules/srd521/problems';
import { isComplete, validateResolved } from '../../rules/srd521/validate';
import { fighterBuild, makeBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';
import type { CharacterBuild } from '../../rules/srd521/types';
import { anchorOf, firstOpen, issueHref, issueTarget, slotAnchorId, wizardChecklist } from '../wizardChecklist';

const checklistOf = (build: CharacterBuild, name = 'Bram') => {
  const resolved = resolveBuild(build, srd);
  const issues = validateResolved(resolved, srd, {});
  return { resolved, issues, items: wizardChecklist(resolved, issues, name) };
};
const stateOf = (items: ReturnType<typeof wizardChecklist>, id: string) => items.find((item) => item.id === id)?.state;

describe('the character wizard checklist (S5)', () => {
  it('marks every task of a finished build done', () => {
    const { items, issues } = checklistOf(fighterBuild());
    expect(issues.filter((issue) => issue.severity !== 'warning')).toEqual([]);
    expect(items.filter((item) => item.state === 'open')).toEqual([]);
    expect(items.map((item) => item.id)).toEqual(expect.arrayContaining(['class', 'background', 'species', 'method', 'increases', 'name', 'slot:class.skills', 'slot:languages']));
    expect(firstOpen(items)).toBeNull();
  });

  it('lists an empty build in step order, opening with the class', () => {
    const { items } = checklistOf(makeBuild(), '');
    expect(items[0]).toMatchObject({ id: 'class', state: 'open', step: 'class' });
    expect(stateOf(items, 'background')).toBe('open');
    expect(stateOf(items, 'species')).toBe('open');
    expect(stateOf(items, 'method')).toBe('open');
    // Without a background its increases are still to do
    expect(stateOf(items, 'increases')).toBe('open');
    expect(stateOf(items, 'name')).toBe('open');
    const steps = items.map((item) => item.step);
    expect(steps.indexOf('abilities')).toBeGreaterThan(steps.indexOf('origin'));
    expect(steps.at(-1)).toBe('details');
  });

  it('marks open background increases and points at their card', () => {
    const build = { ...fighterBuild(), backgroundBonus: {} };
    const { items, issues, resolved } = checklistOf(build);
    expect(items.find((item) => item.id === 'increases')).toMatchObject({ state: 'open', step: 'abilities', selector: '#background-increases' });
    expect(stateOf(items, 'method')).toBe('done');
    const increase = issues.find((issue) => issue.code.startsWith('background-bonus.'));
    expect(increase && issueTarget(increase, resolved)).toEqual({ step: 'abilities', selector: '#background-increases' });
    expect(firstOpen(items)?.id).toBe('increases');
  });

  it('marks an open choice slot at its step with its anchor', () => {
    const build = fighterBuild();
    const { 'class.skills': _skills, ...choices } = build.choices;
    const { items } = checklistOf({ ...build, choices });
    expect(items.find((item) => item.id === 'slot:class.skills')).toMatchObject({ state: 'open', step: 'class-options', selector: `#${slotAnchorId('class.skills')}` });
    // The engine's open point for that slot is part of the task, not a second entry
    expect(items.filter((item) => item.task.kind === 'issue' && item.task.issue.path.startsWith('class.skills'))).toEqual([]);
  });

  it('says what is wrong with something chosen, and nothing where the choice is only missing', () => {
    const build = fighterBuild();
    const picks = [...(build.choices['class.skills'] ?? [])];
    const wrong = checklistOf({ ...build, choices: { ...build.choices, 'class.skills': [...picks.slice(0, -1), 'athletics'] } }).items;
    expect(wrong.find((item) => item.id === 'slot:class.skills')).toMatchObject({ state: 'open', issues: [{ path: expect.stringMatching(/^class\.skills/) }] });
    const missing = checklistOf({ ...build, choices: { ...build.choices, 'class.skills': [] } }).items.find((item) => item.id === 'slot:class.skills');
    expect(missing).toMatchObject({ state: 'open' });
    expect(missing?.issues).toBeUndefined();
  });

  it('says everything that is wrong with one choice, also while a place is still free', () => {
    const codes = (build: CharacterBuild, id: string) => checklistOf(build).items.find((item) => item.id === id)?.issues?.map((issue) => issue.code);
    const build = fighterBuild();
    const fighter = ref('class', 'fighter');
    expect(codes({ ...build, multiclass: [{ class: fighter, level: 0 }] }, 'class')).toEqual(expect.arrayContaining(['multiclass.duplicate', 'multiclass.level-invalid']));
    const skills = (picks: string[]) => codes({ ...build, choices: { ...build.choices, 'class.skills': picks } }, 'slot:class.skills');
    expect(skills(['arcana', 'arcana'])).toEqual(expect.arrayContaining(['choice.duplicate', 'choice.invalid']));
    expect(skills(['arcana'])).toEqual(['choice.invalid']);
  });

  it('links to the step and the single choice, and reads only such an anchor back', () => {
    const { resolved } = checklistOf(fighterBuild());
    const skills = { severity: 'error', code: 'choice.duplicate', path: 'class.skills' } as const;
    const href = issueHref('/characters/x/edit', skills, resolved);
    expect(href).toBe('/characters/x/edit?step=class-options#choice-class-skills');
    expect(anchorOf(new URL(href, 'https://realm.test').hash)).toBe('#choice-class-skills');
    expect(issueHref('/e', { severity: 'error', code: 'missing', path: 'species' }, resolved)).toBe('/e?step=species');
    for (const other of ['', '#', '#a b', '#a,body', '#%22', '#1']) expect(anchorOf(other)).toBeNull();
  });

  it('puts species and language slots at their own steps', () => {
    const build = fighterBuild();
    const { languages: _languages, 'species.size': _size, ...choices } = build.choices;
    const { items } = checklistOf({ ...build, choices });
    expect(items.find((item) => item.id === 'slot:languages')).toMatchObject({ step: 'languages', state: 'open' });
    expect(items.find((item) => item.id === 'slot:species.size')).toMatchObject({ step: 'species', state: 'open' });
    expect(firstOpen(items)?.id).toBe('slot:species.size');
  });

  it('lets free places among prepared spells be a hint, so nothing keeps a character from being saved, but asks a Bard for them', () => {
    const spells = (slug: string) => {
      const build = makeBuild({ level: 1, class: ref('class', slug) });
      const resolved = resolveBuild(build, srd);
      const issues = freePlacesAsHints(validateResolved(resolved, srd, {}), resolved, srd);
      const own = issues.filter((issue) => issue.path === 'class.spells');
      expect(own.length).toBeGreaterThan(0);
      return { state: stateOf(wizardChecklist(resolved, issues, 'Bram'), 'slot:class.spells'), complete: isComplete(own) };
    };
    for (const slug of ['wizard', 'cleric', 'druid']) expect(spells(slug)).toEqual({ state: 'warning', complete: true });
    expect(spells('bard')).toEqual({ state: 'open', complete: false });
  });

  it('still asks to replace a prepared spell the class does not have', () => {
    const resolved = resolveBuild(makeBuild({ level: 1, class: ref('class', 'cleric'), choices: { 'class.spells': [ref('spell', 'fireball')] } }), srd);
    const issues = freePlacesAsHints(validateResolved(resolved, srd, {}), resolved, srd);
    expect(stateOf(wizardChecklist(resolved, issues, 'Bram'), 'slot:class.spells')).toBe('open');
  });

  it('keeps a missing species as a task even without a class', () => {
    const { items } = checklistOf(makeBuild({ background: ref('background', 'soldier') }));
    expect(stateOf(items, 'background')).toBe('done');
    expect(stateOf(items, 'species')).toBe('open');
  });
});
