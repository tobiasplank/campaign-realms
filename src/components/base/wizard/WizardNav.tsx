/**
 * WizardNav: the list of steps, left of the step or, on narrow screens, in a
 * sheet (Wizard.tsx). A circle waits, a check mark is done, the golden stroke
 * marks where one is; sub steps stand below their step, those of a named group
 * only while it is open (groups.ts). Footer steps (e.g. deletion) come last.
 */
import { Fragment, type ReactNode } from 'react';
import Icon from '../Icon';
import Tag from '../Tag';
import { wizardEntries } from './groups';
import type { WizardStep } from './types';
import type { WizardState } from './useWizard';
import '../../../styles/wizard.css';

interface WizardNavProps<TData> {
  wizard: WizardState<TData>;
  title: string;
  /** Shown at the bottom when there are no footer steps (e.g. a draft hint) */
  footerNote?: ReactNode;
  /** What deletes waits in the menu of the bar instead */
  dangerElsewhere?: boolean;
  /** A step was chosen (closes the sheet) */
  onPick?: () => void;
}

function stepState<TData>(wizard: WizardState<TData>, step: WizardStep<TData>) {
  if (wizard.currentKey === step.key) return 'current';
  return wizard.isComplete(step.key) ? 'complete' : 'upcoming';
}

export default function WizardNav<TData>({ wizard, title, footerNote, dangerElsewhere = false, onPick }: WizardNavProps<TData>) {
  const entries = wizardEntries(wizard.topLevel, wizard.currentKey);
  const footer = dangerElsewhere ? wizard.footer.filter(({ tone }) => tone !== 'danger') : wizard.footer;
  const go = (key: string) => {
    onPick?.();
    wizard.goTo(key);
  };

  return (
    <nav className="realm-wizard-nav" aria-label={title}>
      <ol>
        {entries.map(({ step, label, steps, all, open }) => {
          const group = step.group !== undefined;
          const state = !group ? stepState(wizard, step) : open ? 'current' : all.every(({ key }) => wizard.isComplete(key)) ? 'complete' : 'upcoming';
          return (
            <Fragment key={step.key}>
              <li>
                <button
                  type="button"
                  className="realm-wizard-nav__item"
                  data-state={state}
                  aria-current={state === 'current' && !(group && steps.length > 0) ? 'step' : undefined}
                  aria-expanded={group && all.length > 1 ? open : undefined}
                  onClick={() => go(step.key)}
                >
                  <Icon name={state === 'complete' ? 'check' : 'circle'} size="1.25rem" className="realm-wizard-nav__mark" />
                  <span className="realm-wizard-nav__words">
                    <span className={state === 'current' ? 'realm-chosen' : undefined}>{label}</span>
                    {step.badge && <Tag variant="gold">{step.badge}</Tag>}
                  </span>
                </button>
              </li>
              {steps.map((child) => {
                const childState = stepState(wizard, child);
                return (
                  <li key={child.key}>
                    <button type="button" className="realm-wizard-nav__item realm-wizard-nav__item--child" data-state={childState} aria-current={childState === 'current' ? 'step' : undefined} onClick={() => go(child.key)}>
                      <span className={childState === 'current' ? 'realm-chosen' : undefined}>{child.label}</span>
                      {childState === 'complete' && <Icon name="check" size="1.125rem" className="realm-wizard-nav__mark" />}
                    </button>
                  </li>
                );
              })}
            </Fragment>
          );
        })}
      </ol>

      {footer.length > 0 ? (
        <ul className="realm-wizard-nav__more">
          {footer.map((step) => {
            const current = wizard.currentKey === step.key;
            return (
              <li key={step.key}>
                <button
                  type="button"
                  className={step.tone === 'danger' ? 'realm-wizard-nav__item realm-wizard-nav__item--danger' : 'realm-wizard-nav__item'}
                  data-state={current ? 'current' : undefined}
                  aria-current={current ? 'step' : undefined}
                  onClick={() => go(step.key)}
                >
                  {step.icon && <Icon name={step.icon} size="1.25rem" />}
                  <span className="realm-wizard-nav__words">
                    <span className={current ? 'realm-chosen' : undefined}>{step.label}</span>
                    {step.badge && <Tag variant="gold">{step.badge}</Tag>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : footerNote ? (
        <div className="realm-wizard-nav__more text-2xs text-fg-secondary">{footerNote}</div>
      ) : null}
    </nav>
  );
}
