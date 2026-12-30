/**
 * What is still open while a character is built (plan
 * 20261215_plan_session_one_feedback.md, S5): the open tasks as rows, each
 * opens its step and flashes the field. It stands beside the steps on wide
 * screens; narrow ones count the open steps in the wizard's bar. The tasks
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

export default function OpenTasks({ items, stepLabels, labels, dictionary, goTo }: ChecklistProps) {
  const t = dictionary.characterWizard.checklist;
  // The same words for the same step stand once
  const rows = [...new Map(items.filter(({ state }) => state !== 'done').map((item) => [`${item.step}|${item.state}|${taskText(item, labels, dictionary)}`, item])).values()];
  return (
    <section aria-label={t.title} className="space-y-1">
      <h3 className="font-serif text-lg font-medium text-heading">{rows.some(({ state }) => state === 'open') ? t.title : t.allDone}</h3>
      {rows.length > 0 && (
        <ul className="realm-list-rule">
          {rows.map((item) => (
            <li key={item.id}>
              <button type="button" className="realm-choice-fold" onClick={() => openTask(item, goTo)}>
                <span className="min-w-0 flex-1 py-1.5 leading-tight hyphens-auto break-words">
                  {taskText(item, labels, dictionary)}
                  <span className="block text-2xs text-fg-secondary">
                    {stepLabels.get(item.step) ?? item.step}
                    {item.state === 'warning' && `, ${t.states.warning}`}
                  </span>
                </span>
                <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
