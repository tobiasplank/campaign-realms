/**
 * The character wizard's checklist (plan 20261215_plan_session_one_feedback.md,
 * S5): every step's tasks with their state as icon and text, grouped by
 * step; a click opens the step and flashes the field. Wide screens show it
 * beside the card (`ChecklistPanel`), narrow ones a "Still open" button that
 * opens the same list in a drawer (`ChecklistButton`). The tasks come from
 * `wizardChecklist` (src/lib/characters/wizardChecklist.ts).
 */
import { useState } from 'react';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import Icon, { type IconName } from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import { focusTarget } from '../../../lib/ui/focusTarget';
import { formatMessage } from '../../../lib/ui/format';
import type { ChecklistState } from '../../../lib/characters/wizardChecklist';
import type { RulesLabels } from '../labels';
import type { WizardTask } from './buildSteps';

const STATE_ICONS: Record<ChecklistState, IconName> = { done: 'check-circle', open: 'circle', warning: 'warning' };
const STATE_COLORS: Record<ChecklistState, string> = { done: 'text-success', open: 'text-warning', warning: 'text-fg-muted' };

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

function ChecklistList({ items, stepLabels, labels, dictionary, goTo, onOpen }: ChecklistProps & { onOpen?: () => void }) {
  const t = dictionary.characterWizard.checklist;
  const textOf = (item: WizardTask): string => {
    switch (item.task.kind) {
      case 'slot':
        return labels.slotTitle(item.task.slot);
      case 'issue':
        return labels.issue(item.task.issue);
      default:
        return t.tasks[item.task.kind];
    }
  };
  const steps = [...new Set(items.map((item) => item.step))];
  return (
    <div className="space-y-3">
      {steps.map((step) => (
        <section key={step} aria-label={stepLabels.get(step) ?? step}>
          <h3 className="mb-1 text-2xs font-bold uppercase tracking-wider text-fg-muted">{stepLabels.get(step) ?? step}</h3>
          <ul className="space-y-0.5">
            {items
              .filter((item) => item.step === step)
              .map((item) => {
                const text = textOf(item);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left text-xs text-fg-secondary hover:bg-surface-hover focus-visible:bg-surface-hover"
                      onClick={() => {
                        onOpen?.();
                        openTask(item, goTo);
                      }}
                    >
                      <Icon name={STATE_ICONS[item.state]} className={`mt-0.5 shrink-0 ${STATE_COLORS[item.state]}`} />
                      <span className="min-w-0 flex-1">
                        <span className={item.state === 'done' ? 'text-fg-muted' : 'text-fg'}>{text}</span>
                        <span className="sr-only"> {t.states[item.state]}</span>
                      </span>
                      {item.state !== 'done' && <span className={`shrink-0 text-2xs ${STATE_COLORS[item.state]}`} aria-hidden="true">{t.states[item.state]}</span>}
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Beside the card, in the wizard's side column */
export function ChecklistPanel(props: ChecklistProps) {
  const t = props.dictionary.characterWizard.checklist;
  const open = props.items.filter((item) => item.state === 'open').length;
  return (
    <div className="space-y-3">
      <p className={`flex items-center gap-1.5 text-xs font-semibold ${open > 0 ? 'text-warning' : 'text-success'}`}>
        <Icon name={open > 0 ? 'list-checks' : 'check-circle'} />
        {open > 0 ? formatMessage(t.stillOpen, { count: open }) : t.allDone}
      </p>
      <ChecklistList {...props} />
    </div>
  );
}

/** Narrow screens: a button with the open count that opens the list in a drawer */
export function ChecklistButton(props: ChecklistProps) {
  const t = props.dictionary.characterWizard.checklist;
  const [shown, setShown] = useState(false);
  const open = props.items.filter((item) => item.state === 'open').length;
  return (
    <>
      <Button variant={open > 0 ? 'secondary' : 'ghost'} size="sm" icon={open > 0 ? 'list-checks' : 'check-circle'} aria-expanded={shown} onClick={() => setShown(true)}>
        {open > 0 ? formatMessage(t.stillOpen, { count: open }) : t.allDone}
      </Button>
      <DetailDrawer open={shown} title={t.title} onClose={() => setShown(false)} closeLabel={props.dictionary.ui.close}>
        <ChecklistList {...props} onOpen={() => setShown(false)} />
      </DetailDrawer>
    </>
  );
}
