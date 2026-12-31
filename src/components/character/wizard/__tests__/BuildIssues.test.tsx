/**
 * The summary's list of open points: one row per task, with everything that
 * is wrong with it, so nothing appears only after something else is fixed.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getTranslations } from '../../../../i18n';
import { wizardChecklist } from '../../../../lib/characters/wizardChecklist';
import { resolveBuild } from '../../../../lib/rules/srd521/choices';
import { fighterBuild, ref, srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import { validateResolved } from '../../../../lib/rules/srd521/validate';
import { createRulesLabels } from '../../labels';
import { BuildIssues } from '../buildSteps';
import { leftTasks } from '../WizardChecklist';

const dictionary = getTranslations('de');
const labels = createRulesLabels(dictionary, 'de', srd);

describe('BuildIssues', () => {
  it('shows every problem of one task in its row, each once', () => {
    const resolved = resolveBuild({ ...fighterBuild(), multiclass: [{ class: ref('class', 'fighter'), level: 0 }] }, srd);
    const issues = validateResolved(resolved, srd, {});
    const own = issues.filter((issue) => ['multiclass.duplicate', 'multiclass.level-invalid'].includes(issue.code));
    expect(own).toHaveLength(2);
    const html = renderToStaticMarkup(
      <BuildIssues issues={issues} checklist={wizardChecklist(resolved, issues, 'Bram')} labels={labels} dictionary={dictionary} stepLabels={new Map()} goTo={() => {}} />,
    );
    for (const issue of own) expect(html.split(renderToStaticMarkup(<>{labels.issue(issue)}</>))).toHaveLength(2);
    expect(html.match(/<li/g)).toHaveLength(1);
  });

  it('keeps the problems of tasks that share one row', () => {
    const row = { step: 'class', task: { kind: 'class' }, state: 'open', selector: null } as const;
    const first = { severity: 'error', code: 'multiclass.duplicate', path: 'multiclass.0' } as const;
    const second = { severity: 'error', code: 'multiclass.level-invalid', path: 'multiclass.1' } as const;
    const left = leftTasks([{ ...row, id: 'a' }, { ...row, id: 'b', issues: [first] }, { ...row, id: 'c', issues: [second] }], labels, dictionary);
    expect(left).toEqual([{ ...row, id: 'a', issues: [first, second] }]);
  });
});
