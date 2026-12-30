/**
 * Wizard: full-page multi-step form shared by every wizard in the app
 * (campaign creation and settings, character creation, campaign content).
 *
 * Layout: header | navigation, step content, optional preview column | footer.
 * The caller describes the steps as data (see types.ts) and owns the form
 * data; this component owns navigation, validation flow, cancel handling
 * and the guard against leaving with unsaved changes.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon, { type IconName } from '../Icon';
import Button from '../Button';
import ConfirmButton from '../ConfirmButton';
import Alert from '../Alert';
import WizardNav from './WizardNav';
import { useWizard } from './useWizard';
import type { WizardStep } from './types';
import { WizardSearchField, WizardSearchProvider, type WizardSearchLabels } from './WizardSearch';
import type { AlertTone } from '../../../lib/ui/alert';
import type { TranslationDictionary } from '../../../i18n/en';
import { flashElement } from '../../../lib/ui/focusTarget';
import { scrollBehavior } from '../../../lib/ui/motion';

export interface WizardNotice {
  tone: AlertTone;
  message: string;
  /** Optional button below the message */
  action?: { label: string; onClick: () => void };
}

interface WizardProps<TData> {
  title: string;
  subtitle?: string;
  icon: IconName;
  steps: WizardStep<TData>[];
  data: TData;
  onUpdate: (patch: Partial<TData>) => void;
  labels: TranslationDictionary['wizard'];
  submitLabel: string;
  submittingLabel: string;
  isSubmitting: boolean;
  /** Called after the whole flow validated successfully */
  onSubmit: () => void;
  /** Where Cancel leads (previous page) */
  cancelHref: string;
  /** Unsaved changes: Cancel asks for confirmation and leaving the page warns */
  isDirty: boolean;
  /** Asks in a dialog of its own before Cancel gives unsaved changes up, instead of the button's second click */
  askDiscard?: (answer: { stay: () => void; leave: () => void }) => ReactNode;
  /** Cancel was confirmed and gives the unsaved changes up */
  onDiscard?: () => void;
  /** Every step may be saved as it is, although one of them is open (it was before) */
  submitOpen?: boolean;
  /** Result of the last submit, shown above the step content */
  notice?: WizardNotice | null;
  /** Preview column (wide screens only) */
  aside?: ReactNode;
  /** Heading of the side column; the preview's by default */
  asideTitle?: string;
  /** Shown at the bottom of the navigation when there are no footer steps */
  navFooterNote?: ReactNode;
  /**
   * Opens a step as soon as it exists, e.g. the first sub-step after an action
   * created it, also when earlier steps are still open. A new object (new `nonce`) requests the jump again.
   */
  requestedStep?: { key: string; nonce: number } | null;
  /**
   * Editing something that already exists: Save is the primary action on
   * every step and "Next step" becomes secondary.
   */
  saveAnytime?: boolean;
  /** Search field above every step that filters the step's options (WizardSearch.tsx) */
  search?: WizardSearchLabels;
  /** Above every step's content, e.g. a checklist button on narrow screens */
  contentTop?: ReactNode;
  /** What a step answers when `contentTop` itself says why: brought into view there (`data-open-choice`), not said a second time */
  contentTopSays?: string | null;
  /** Nothing the person does here lets them go on (`contentTop` says why): no next step, no submitting */
  stopped?: boolean;
  /** Submitting found an invalid step: the caller may point at the open field (the wizard already opened the step) */
  onIncomplete?: () => void;
}

export default function Wizard<TData>({
  title,
  subtitle,
  icon,
  steps,
  data,
  onUpdate,
  labels,
  submitLabel,
  submittingLabel,
  isSubmitting,
  onSubmit,
  cancelHref,
  isDirty,
  askDiscard,
  onDiscard,
  submitOpen = false,
  notice,
  aside,
  asideTitle,
  navFooterNote,
  requestedStep,
  saveAnytime = false,
  search,
  contentTop,
  contentTopSays,
  stopped = false,
  onIncomplete,
}: WizardProps<TData>) {
  const wizard = useWizard(steps, data);
  const step = wizard.currentStep;
  // The search belongs to the step it was typed in
  const [query, setQuery] = useState('');
  useEffect(() => setQuery(''), [step.key]);

  // Jump to a requested step once it is part of the flow.
  const handledRequest = useRef<number | null>(null);
  const { flow, open } = wizard;
  useEffect(() => {
    if (!requestedStep || handledRequest.current === requestedStep.nonce) return;
    if (!flow.some((candidate) => candidate.key === requestedStep.key)) return;
    handledRequest.current = requestedStep.nonce;
    open(requestedStep.key);
  }, [requestedStep, flow, open]);

  // Warn before closing the tab or navigating away with unsaved changes; whoever
  // confirmed Cancel was asked already.
  const leaving = useRef(false);
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!leaving.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const rootRef = useRef<HTMLElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // A new step starts at its top, even when it was opened from the footer.
  // Where the list of steps stands above it (phones, narrow columns), at its
  // own content, or every step would begin with that list.
  const shownKey = useRef(wizard.currentKey);
  useEffect(() => {
    const [root, content] = [rootRef.current, contentRef.current];
    if (!root || !content) return;
    const changed = shownKey.current !== wizard.currentKey;
    shownKey.current = wizard.currentKey;
    const stacked = content.getBoundingClientRect().left - root.getBoundingClientRect().left < 8;
    if (changed && stacked) {
      content.scrollIntoView({ block: 'start' });
      // The keyboard goes along, or the next Tab would lead back into the list; the title is read out
      if (!content.contains(document.activeElement)) (content.querySelector<HTMLElement>('[data-step-title]') ?? content).focus({ preventScroll: true });
    } else if (root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: 'start' });
  }, [wizard.currentKey]);

  // Validation errors and notices sit above the step content; bring them
  // into view when they are triggered from the footer buttons.
  // A validation error jumps to the first open field of the step and flashes
  // it (feedback 3.4); without such a field the message comes into view.
  useEffect(() => {
    if (!wizard.error && !notice) return;
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const target = wizard.error ? contentRef.current?.querySelector('[data-open-choice="true"], [aria-invalid="true"]') : null;
        if (target) flashElement(target);
        else messageRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, [wizard.error, wizard.refusals, notice]);

  const update = (patch: Partial<TData>) => {
    wizard.clearError();
    onUpdate(patch);
  };

  const leave = () => window.location.assign(cancelHref);
  const discard = () => {
    leaving.current = true;
    onDiscard?.();
    leave();
  };

  const [asking, setAsking] = useState(false);

  const handleSubmit = () => {
    if (submitOpen || wizard.validateAll()) onSubmit();
    else onIncomplete?.();
  };

  if (!step) return null;

  const showAside = Boolean(aside) && !step.hideAside;
  const isFooterStep = step.placement === 'footer';

  return (
    <section ref={rootRef} className="realm-wizard scroll-mt-24" aria-labelledby="wizard-title">
      <header className="realm-wizard__header">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-brand/15 border border-line-accent text-accent">
            <Icon name={icon} size={20} />
          </span>
          <div className="min-w-0">
            <h1 id="wizard-title" className="text-lg font-serif font-bold text-heading max-sm:line-clamp-2 sm:truncate">
              {title}
            </h1>
            {subtitle && <p className="hidden sm:block text-xs text-fg-muted">{subtitle}</p>}
          </div>
        </div>

        {isDirty && askDiscard ? (
          <Button variant="ghost" size="sm" icon="close" onClick={() => setAsking(true)} disabled={isSubmitting}>
            {labels.cancel}
          </Button>
        ) : isDirty ? (
          <ConfirmButton icon="close" confirmLabel={labels.discardConfirm} onConfirm={discard} disabled={isSubmitting}>
            {labels.cancel}
          </ConfirmButton>
        ) : (
          <Button variant="ghost" size="sm" icon="close" onClick={leave} disabled={isSubmitting}>
            {labels.cancel}
          </Button>
        )}
      </header>

      <div className="realm-wizard__body" data-has-aside={showAside ? 'true' : 'false'}>
        <WizardNav
          wizard={wizard}
          title={labels.tocTitle}
          counterTemplate={labels.stepCounter}
          footerNote={navFooterNote}
        />

        <div ref={contentRef} tabIndex={-1} className="realm-wizard__content scroll-mt-20">
          <div ref={messageRef} className="scroll-mt-24" aria-live="polite">
            {notice && (
              <Alert tone={notice.tone} className="mb-5">
                {notice.message}
                {notice.action && (
                  <span className="block mt-2">
                    <Button variant="secondary" size="sm" onClick={notice.action.onClick}>
                      {notice.action.label}
                    </Button>
                  </span>
                )}
              </Alert>
            )}
            {wizard.error && wizard.error !== contentTopSays && (
              <Alert tone="danger" className="mb-5">
                {wizard.error}
              </Alert>
            )}
          </div>
          {contentTop}
          {search ? (
            <>
              <WizardSearchField value={query} onChange={setQuery} labels={search} />
              <WizardSearchProvider query={query}>{step.render({ data, update, goTo: wizard.goTo })}</WizardSearchProvider>
            </>
          ) : (
            step.render({ data, update, goTo: wizard.goTo })
          )}
        </div>

        {showAside && (
          <aside className="realm-wizard__aside" aria-label={asideTitle ?? labels.previewTitle}>
            <div className="realm-wizard__aside-inner">
              <span className="block text-2xs font-bold uppercase tracking-wider text-fg-muted mb-3">
                {asideTitle ?? labels.previewTitle}
              </span>
              {aside}
            </div>
          </aside>
        )}
      </div>

      <footer className="realm-wizard__footer">
        <div>
          {!wizard.isFirst && (
            <Button variant="secondary" size="sm" icon="arrow-left" onClick={wizard.back} disabled={isSubmitting}>
              {labels.back}
            </Button>
          )}
        </div>

        {!step.hideFooterActions && !isFooterStep && (
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            {!wizard.isLast && (
              <Button variant={saveAnytime ? 'secondary' : 'primary'} onClick={wizard.next} disabled={isSubmitting || stopped}>
                <span>{labels.next}</span>
                <Icon name="arrow-right" />
              </Button>
            )}
            {(wizard.isLast || saveAnytime) && (
              <Button variant="primary" busy={isSubmitting} disabled={stopped} onClick={handleSubmit}>
                {isSubmitting ? submittingLabel : submitLabel}
              </Button>
            )}
          </div>
        )}
      </footer>
      {asking && askDiscard?.({ stay: () => setAsking(false), leave: discard })}
    </section>
  );
}
