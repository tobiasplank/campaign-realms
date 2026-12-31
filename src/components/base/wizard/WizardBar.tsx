/**
 * WizardBar: a wizard is a page of its own, so its bar takes the place of the
 * menu in the page's header: what is being made, how far it is saved, and the
 * way out. Narrow screens name the step as well, show the way as painted
 * strokes and open the list of steps in a sheet.
 *
 * The header belongs to the page, not to this island: the bar is drawn into it
 * (wizard.css hides what else stands there). Pages without a header show it
 * above the wizard.
 */
import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Button from '../Button';
import Icon from '../Icon';
import { later } from '../Later';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { groupPosition, wizardEntries } from './groups';
import type { WizardFailure } from './types';
import type { WizardState } from './useWizard';
import '../../../styles/wizard.css';

/** Only editing something that can be deleted needs it */
const ActionMenu = later(() => import('../ActionMenu'));

interface WizardBarProps<TData> {
  wizard: WizardState<TData>;
  title: string;
  /** What the title is about: "New encounter: Ambush at the ford". Narrow screens show the title alone */
  subject?: string;
  subtitle?: string;
  /** "Everything saved" */
  status?: ReactNode;
  failure?: WizardFailure | null;
  /** Steps that still need something */
  openSteps: number;
  narrow: boolean;
  labels: TranslationDictionary['wizard'];
  disabled: boolean;
  onClose: () => void;
  onSteps: () => void;
  /** Narrow screens: tell why saving failed */
  onFailure: () => void;
  onSubmit: () => void;
}

/** A box at the end of the page's header, for as long as the wizard stands on the page */
function useHeaderPlace(narrow: boolean): HTMLElement | null {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const header = document.querySelector('[data-campaign-head], .realm-navbar > div');
    if (!header) return;
    const box = document.createElement('div');
    box.className = 'realm-wizard-bar';
    header.append(box);
    setPlace(box);
    return () => box.remove();
  }, []);
  useLayoutEffect(() => {
    place?.toggleAttribute('data-narrow', narrow);
  }, [place, narrow]);
  return place;
}

/** How much of the way each entry of the list has behind it, 0 to 1 */
function shares<TData>(wizard: WizardState<TData>): number[] {
  const entries = wizardEntries(wizard.topLevel, wizard.currentKey);
  const at = entries.findIndex(({ open }) => open);
  return entries.map(({ all }, index) => {
    if (at === -1 || index < at) return 1;
    if (index > at) return 0;
    return (all.findIndex(({ key }) => key === wizard.currentKey) + 1) / all.length;
  });
}

export default function WizardBar<TData>({ wizard, title, subject, subtitle, status, failure, openSteps, narrow, labels, disabled, onClose, onSteps, onFailure, onSubmit }: WizardBarProps<TData>) {
  const place = useHeaderPlace(narrow);
  const { position, currentStep } = wizard;
  const group = groupPosition(wizard.topLevel, wizard.currentKey);
  // Narrow screens keep them at the end of the sheet with the steps
  const danger = wizard.footer.filter(({ tone }) => tone === 'danger');
  const single = wizard.topLevel.length + wizard.footer.length === 1;
  const step = single ? null : position ? formatMessage(labels.stepCounter, { ...position }) : currentStep.label;

  const bar = narrow ? (
    <>
      <button type="button" className="realm-btn realm-btn--icon -ml-2.5 shrink-0" aria-label={labels.close} title={labels.close} onClick={onClose} disabled={disabled}>
        <Icon name="close" />
      </button>
      <div className="realm-wizard-bar__words realm-on-picture">
        {/* The heading stays the wizard's name; a group's name and place stand for it on the screen */}
        <h1 id="wizard-title" className={group ? 'sr-only' : 'realm-wizard-bar__title'}>
          {title}
        </h1>
        {group && <p className="realm-wizard-bar__title">{group.total > 1 ? formatMessage(labels.groupCounter, { group: group.label, current: group.current, total: group.total }) : group.label}</p>}
        <div className="realm-wizard-bar__line" aria-live="polite">
          {failure ? (
            <button type="button" className="realm-wizard-bar__failure" aria-haspopup="dialog" onClick={onFailure}>
              {labels.notSaved}
            </button>
          ) : (
            (status ?? (group ? title : step))
          )}
        </div>
      </div>
      {!single && (
        <>
          <Button variant="ghost" icon="list-checks" onClick={onSteps} className="shrink-0">
            {openSteps > 0 ? formatMessage(labels.openSteps, { count: openSteps }) : labels.tocTitle}
          </Button>
          <div className="realm-wizard-bar__way" aria-hidden="true">
            {shares(wizard).map((share, index) => (
              <span key={wizard.topLevel[index].key} style={{ '--realm-way-share': `${share * 100}%` } as CSSProperties} />
            ))}
          </div>
        </>
      )}
    </>
  ) : (
    <>
      <div className="realm-wizard-bar__words realm-on-picture">
        <h1 id="wizard-title" className="realm-wizard-bar__title">
          {title}
          {subject && ': '}
          {subject && <span className="realm-wizard-bar__subject">{subject}</span>}
        </h1>
        {subtitle && !subject && <p className="realm-wizard-bar__line">{subtitle}</p>}
      </div>
      {(status || failure) && (
        <p className={`max-w-80 text-right text-xs realm-on-picture ${failure ? 'text-danger' : 'text-fg-secondary'}`} aria-live="polite">
          {failure?.message ?? status}
        </p>
      )}
      {failure?.action && (
        <Button variant="ghost" onClick={() => failure.action?.onClick(onSubmit)} disabled={disabled} className="shrink-0">
          {failure.action.label}
        </Button>
      )}
      {danger.length > 0 && (
        <ActionMenu
          label={labels.more}
          align="right"
          disabled={disabled}
          items={danger.map(({ key, label, icon }) => ({ id: key, label, icon, tone: 'danger', onSelect: () => wizard.goTo(key) }))}
        />
      )}
      <Button variant="ghost" icon="close" onClick={onClose} disabled={disabled} className="shrink-0">
        {labels.close}
      </Button>
    </>
  );

  return place ? createPortal(bar, place) : <div className="realm-wizard-bar" data-inline data-narrow={narrow || undefined}>{bar}</div>;
}
