import { describe, expect, it } from 'vitest';
import { groupPosition, wizardEntries } from '../groups';
import type { WizardStep } from '../types';

const step = (key: string, more: Partial<WizardStep<null>> = {}): WizardStep<null> => ({ key, label: `Label ${key}`, render: () => null, ...more });
const steps = [
  step('party'),
  step('class', { group: 'Class', children: [step('subclass'), step('spells')] }),
  step('abilities', { group: 'Scores' }),
  step('modules', { children: [step('journal')] }),
];
const shown = (current: string) => wizardEntries(steps, current).map(({ label, steps: list }) => [label, list.map(({ key }) => key)]);

describe('groups of wizard steps', () => {
  it('lists the steps of the open group only, its own step first', () => {
    expect(shown('spells')).toEqual([['Label party', []], ['Class', ['class', 'subclass', 'spells']], ['Scores', []], ['Label modules', ['journal']]]);
    expect(shown('party')[1]).toEqual(['Class', []]);
  });

  it('gives a group of one step no list and keeps wizards without groups as they are', () => {
    expect(shown('abilities')[2]).toEqual(['Scores', []]);
    expect(shown('party')[3]).toEqual(['Label modules', ['journal']]);
  });

  it('knows where the open step stands in its group', () => {
    expect(groupPosition(steps, 'class')).toEqual({ label: 'Class', current: 1, total: 3 });
    expect(groupPosition(steps, 'spells')).toEqual({ label: 'Class', current: 3, total: 3 });
    expect(groupPosition(steps, 'party')).toBeNull();
    expect(groupPosition(steps, 'journal')).toBeNull();
    expect(groupPosition(steps, 'delete')).toBeNull();
  });
});
