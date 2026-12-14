/**
 * WizardNav: step list on the left side of a wizard.
 * Top-level steps are numbered, child steps are indented with a dot,
 * footer steps (e.g. deletion) sit at the bottom, separated.
 */
import { Fragment, type ReactNode } from 'react';
import Icon from '../Icon';
import Tag from '../Tag';
import type { WizardStep } from './types';
import type { WizardState } from './useWizard';

interface WizardNavProps<TData> {
  wizard: WizardState<TData>;
  title: string;
  /** Translated "Step {current} of {total}" template */
  counterTemplate: string;
  /** Shown at the bottom when there are no footer steps (e.g. a draft hint) */
  footerNote?: ReactNode;
}

function stepState<TData>(wizard: WizardState<TData>, step: WizardStep<TData>) {
  if (wizard.currentKey === step.key) return 'current';
  return wizard.isComplete(step.key) ? 'complete' : 'upcoming';
}

export default function WizardNav<TData>({ wizard, title, counterTemplate, footerNote }: WizardNavProps<TData>) {
  const counter = wizard.position
    ? counterTemplate
        .replace('{current}', String(wizard.position.current))
        .replace('{total}', String(wizard.position.total))
    : null;

  return (
    <nav className="realm-wizard__nav" aria-label={title}>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-2xs font-bold uppercase tracking-wider text-fg-muted">{title}</span>
          {counter && <span className="text-2xs font-semibold text-fg-faint">{counter}</span>}
        </div>

        <ol className="flex flex-col gap-1">
          {wizard.topLevel.map((step, index) => {
            const state = stepState(wizard, step);
            return (
              <Fragment key={step.key}>
                <li>
                  <button
                    type="button"
                    className="realm-wizard-nav__item"
                    data-state={state}
                    aria-current={state === 'current' ? 'step' : undefined}
                    onClick={() => wizard.goTo(step.key)}
                  >
                    <span className="realm-wizard-nav__marker" aria-hidden="true">
                      {state === 'complete' ? <Icon name="check" size="0.875rem" /> : index + 1}
                    </span>
                    {step.badge ? (
                      <span className="flex min-w-0 flex-col items-start gap-1">
                        <span className="truncate">{step.label}</span>
                        <Tag variant="gold">{step.badge}</Tag>
                      </span>
                    ) : (
                      <span className="truncate">{step.label}</span>
                    )}
                  </button>
                </li>
                {step.children?.map((child) => {
                  const childState = stepState(wizard, child);
                  return (
                    <li key={child.key}>
                      <button
                        type="button"
                        className="realm-wizard-nav__item realm-wizard-nav__item--child"
                        data-state={childState}
                        aria-current={childState === 'current' ? 'step' : undefined}
                        onClick={() => wizard.goTo(child.key)}
                      >
                        <span className="realm-wizard-nav__dot" aria-hidden="true" />
                        <span className="truncate">{child.label}</span>
                      </button>
                    </li>
                  );
                })}
              </Fragment>
            );
          })}
        </ol>
      </div>

      {wizard.footer.length > 0 ? (
        <ul className="flex flex-col gap-1 pt-3 border-t border-line-subtle">
          {wizard.footer.map((step) => (
            <li key={step.key}>
              <button
                type="button"
                className={
                  step.tone === 'danger'
                    ? 'realm-wizard-nav__item realm-wizard-nav__item--danger'
                    : 'realm-wizard-nav__item'
                }
                aria-current={wizard.currentKey === step.key ? 'step' : undefined}
                onClick={() => wizard.goTo(step.key)}
              >
                {step.icon && <Icon name={step.icon} />}
                <span className="truncate flex-1">{step.label}</span>
                {step.badge && <span className="text-2xs font-semibold uppercase">{step.badge}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : footerNote ? (
        <div className="hidden md:block pt-3 border-t border-line-subtle text-2xs text-fg-muted">{footerNote}</div>
      ) : null}
    </nav>
  );
}
