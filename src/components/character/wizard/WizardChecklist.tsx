/**
 * What is still open while a character is built (plan
 * 20261215_plan_session_one_feedback.md, S5): the open tasks as rows, each
 * opens its step and flashes the field. It stands beside the steps on wide
 * screens; narrow ones count them in the wizard's bar, the summary lists
 * them with what is wrong. The tasks
 * come from `wizardChecklist` (src/lib/characters/wizardChecklist.ts).
 */
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characterWizard';
import '../../../styles/choice.css';
import { focusTarget } from '../../../lib/ui/focusTarget';
import type { RulesLabels } from '../labels';
import type { WizardTask } from './buildSteps';

interface ChecklistProps {
  items: readonly WizardTask[];
  stepLabels: ReadonlyMap<string, string>;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Opens a step (the wizard stops at an earlier step that is still invalid) */
  goTo: (step: string) => void;
}

/** Opens the task's step and flashes its field */
export function openTask(task: WizardTask, goTo: (step: string) => void): void {
  goTo(task.step);
  if (task.selector) focusTarget(task.selector);
}

/** What a task asks for, in a word or a sentence */
export function taskText({ task }: WizardTask, labels: RulesLabels, dictionary: TranslationDictionary): string {
  if (task.kind === 'slot') return labels.slotTitle(task.slot);
  if (task.kind === 'issue') return labels.issue(task.issue);
  return dictionary.characterWizard.checklist.tasks[task.kind];
}

/**
 * What is left to do, in step order; the same words for the same step stand
 * once, wherever they are listed or counted, with everything that is wrong
 * with any of them
 */
export function leftTasks(items: readonly WizardTask[], labels: RulesLabels, dictionary: TranslationDictionary): WizardTask[] {
  const left = new Map<string, WizardTask>();
  for (const item of items) {
    if (item.state === 'done') continue;
    const key = `${item.step}|${item.state}|${taskText(item, labels, dictionary)}`;
    const same = left.get(key);
    if (!same) left.set(key, item);
    else if (item.issues) left.set(key, { ...same, issues: [...(same.issues ?? []), ...item.issues] });
  }
  return [...left.values()];
}

export default function OpenTasks({ items, stepLabels, labels, dictionary, goTo }: ChecklistProps) {
  const t = dictionary.characterWizard.checklist;
  const left = leftTasks(items, labels, dictionary);
  const open = left.filter(({ state }) => state === 'open');
  const hints = left.filter(({ state }) => state === 'warning');
  const list = (rows: readonly WizardTask[]) => (
    <ul className="realm-list-rule">
      {rows.map((item) => (
        <li key={item.id}>
          <button type="button" className="realm-choice-fold" onClick={() => openTask(item, goTo)}>
            <span className="min-w-0 flex-1 py-1.5 leading-tight hyphens-auto break-words">
              {taskText(item, labels, dictionary)}
              <span className="block text-2xs text-fg-secondary">{stepLabels.get(item.step) ?? item.step}</span>
            </span>
            <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <section aria-label={t.title} className="space-y-1">
      <h3 className="font-serif text-lg font-medium text-heading">{open.length > 0 ? t.title : t.allDone}</h3>
      {open.length > 0 && list(open)}
      {hints.length > 0 && (
        <>
          <h3 className="pt-3 font-serif text-lg font-medium text-heading">{dictionary.characterWizard.summaryStep.warningsTitle}</h3>
          {list(hints)}
        </>
      )}
    </section>
  );
}
