import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WizardNav from '../WizardNav';
import { useWizard } from '../useWizard';
import type { WizardStep } from '../types';

const step = (key: string, more: Partial<WizardStep<null>> = {}): WizardStep<null> => ({ key, label: `Label ${key}`, render: () => null, ...more });

function Nav({ steps }: { steps: WizardStep<null>[] }) {
  return <WizardNav wizard={useWizard(steps, null)} title="Steps" counterTemplate="{current} of {total}" />;
}

const current = (html: string) => [...html.matchAll(/aria-current="step"/g)].length;

describe('wizard navigation', () => {
  it('marks the open step inside its group, never the group as well', () => {
    const html = renderToStaticMarkup(<Nav steps={[step('class', { group: 'Class', children: [step('spells')] }), step('origin', { group: 'Origin', children: [step('species')] })]} />);
    expect(html).toContain('Label class');
    expect(html).toContain('Label spells');
    expect(html).not.toContain('Label species');
    expect(html).toContain('1 of 2');
    expect(current(html)).toBe(1);
    expect(html).toMatch(/aria-expanded="true"/);
    expect(html).toMatch(/aria-expanded="false"/);
  });

  it('marks a step with sub steps that is no group, and a group of one step', () => {
    const plain = renderToStaticMarkup(<Nav steps={[step('modules', { children: [step('journal')] })]} />);
    expect(current(plain)).toBe(1);
    expect(plain).toContain('Label journal');
    expect(plain).not.toContain('aria-expanded');
    const single = renderToStaticMarkup(<Nav steps={[step('abilities', { group: 'Scores' })]} />);
    expect(current(single)).toBe(1);
    expect(single).toContain('Scores');
    expect(single).not.toContain('Label abilities');
  });
});
