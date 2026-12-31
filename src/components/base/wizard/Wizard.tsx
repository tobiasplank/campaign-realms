/**
 * Wizard: full-page multi-step form shared by every wizard in the app
 * (campaign creation and settings, character creation, campaign content).
 *
 * Layout: its bar in the header of the page (WizardBar.tsx) | steps, step
 * content, optional preview column | back and next below the step. On narrow
 * screens the steps wait in a sheet. The painting behind the title comes from
 * the page: `picture` of WizardLayout, or in a campaign ModuleHeader, whose
 * title gives way.
 * With a single step there is no way to show: neither the list nor a counter.
 * The caller describes the steps as data (see types.ts) and owns the form
 * data; this component owns navigation, validation flow, cancel handling
 * and the guard against leaving with unsaved changes.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import Button from '../Button';
import { later } from '../Later';
import Alert from '../Alert';
import WizardBar from './WizardBar';
import WizardNav from './WizardNav';
import { WizardHeadContext } from './WizardStepHeader';
import { refusalOf, useWizard } from './useWizard';
import type { WizardFailure, WizardStep } from './types';
import type { wizardSearch } from './WizardSearch';
import type { AlertTone } from '../../../lib/ui/alert';
import type { TranslationDictionary } from '../../../i18n/en';
import { flashElement } from '../../../lib/ui/focusTarget';
import { formatMessage } from '../../../lib/ui/format';
import { scrollBehavior } from '../../../lib/ui/motion';
import '../../../styles/wizard.css';

const WizardDialogs = later(() => import('./WizardDialogs'));

/** Below this width of its own the steps leave the side: beside the column "At the table" little is left on tablets */
const NARROW = 672;

function useNarrow(root: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => setNarrow(element.clientWidth < NARROW);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [root]);
  return narrow;
}

export interface WizardNotice {
  tone: AlertTone;
  message: string;
  /** Optional button below the message */
  action?: { label: string; onClick: () => void };
}

interface WizardProps<TData> {
  title: string;
  /** What is being made or changed: on wide screens set apart after the title and a colon, so neither carries one */
  subject?: string;
  /** One line under the title on wide screens; gives way to `subject` */
  subtitle?: string;
  /** How far everything is saved ("Everything saved") */
  status?: ReactNode;
  /** The last save failed: takes the place of `status` */
  failure?: WizardFailure | null;
  /** What is still open, on narrow screens beside the list of steps; steps that refuse or are marked open by default */
  openCount?: number;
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
  /** Asks in a dialog of its own before Cancel gives unsaved changes up, instead of the usual question */
  askDiscard?: (answer: { stay: () => void; leave: () => void }) => ReactNode;
  /** Cancel was confirmed and gives the unsaved changes up */
  onDiscard?: () => void;
  /** Every step may be saved as it is, although one of them is open (it was before) */
  submitOpen?: boolean;
  /** Result of the last submit, shown above the step content */
  notice?: WizardNotice | null;
  /** Preview column (wide screens only), or what makes it for a step */
  aside?: ReactNode | ((step: string) => ReactNode);
  /** Small beside the title of every step on narrow screens, where the side column is missing */
  headPicture?: ReactNode;
  /** Heading of the side column; the preview's by default */
  asideTitle?: string;
  /** The side column begins with a picture and a name of its own: its heading is only read out */
  asidePlain?: boolean;
  /** Shown at the bottom of the navigation when there are no footer steps */
  navFooterNote?: ReactNode;
  /**
   * Opens a step as soon as it exists, e.g. the first sub-step after an action
   * created it, also when earlier steps are still open. A new object (new `nonce`) requests the jump again.
   */
  requestedStep?: { key: string; nonce: number } | null;
  /**
   * What is there may be finished on every step (editing, or everything is
   * chosen): the button stands as text beside "Next". The painted stroke stays
   * with the way ahead and goes to finishing on the last step.
   */
  saveAnytime?: boolean;
  /** Search field above every step that filters the step's options (WizardSearch.tsx) */
  search?: ReturnType<typeof wizardSearch>;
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
  subject,
  subtitle,
  status,
  failure,
  openCount,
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
  headPicture,
  asideTitle,
  asidePlain = false,
  navFooterNote,
  requestedStep,
  saveAnytime = false,
  search,
  contentTop,
  contentTopSays,
  stopped = false,
  onIncomplete,
}: WizardProps<TData>) {
  const wizard = useWizard(steps, data, saveAnytime);
  const blockedId = useId();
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

  // A new step starts at the top of the page, even when it was opened from the footer
  const shownKey = useRef(wizard.currentKey);
  useEffect(() => {
    const [root, content] = [rootRef.current, contentRef.current];
    if (!root || !content || shownKey.current === wizard.currentKey) return;
    shownKey.current = wizard.currentKey;
    root.scrollIntoView({ block: 'start' });
    // The keyboard goes along, or the next Tab would lead on from the footer; the title is read out
    if (!content.contains(document.activeElement)) (content.querySelector<HTMLElement>('[data-step-title]') ?? content).focus({ preventScroll: true });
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
  const [listing, setListing] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const narrow = useNarrow(rootRef);
  // What they belong to is gone: they don't open by themselves when it comes back
  if (listing && !narrow) setListing(false);
  if (explaining && !failure) setExplaining(false);

  // The header of the step shows the search and the messages, where it has one
  const [headers, setHeaders] = useState(0);
  const claim = useCallback(() => {
    setHeaders((count) => count + 1);
    return () => setHeaders((count) => count - 1);
  }, []);

  const handleSubmit = () => {
    if (isSubmitting || stopped) return;
    if (submitOpen || wizard.validateAll()) onSubmit();
    else onIncomplete?.();
  };
  // Trying again may come later (after signing in): it submits what is there by then
  const latestSubmit = useRef(handleSubmit);
  useEffect(() => {
    latestSubmit.current = handleSubmit;
  });
  const submitLatest = useCallback(() => latestSubmit.current(), []);

  if (!step) return null;

  const single = steps.length === 1;
  const showAside = Boolean(aside) && !step.hideAside;
  const isFooterStep = step.placement === 'footer';
  // Only the bar of narrow screens counts them
  const openSteps = !narrow ? 0 : (openCount ?? wizard.flow.filter((candidate) => candidate.open || refusalOf(candidate, data)).length);

  const messages = (
    <>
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
        {wizard.error && wizard.error !== contentTopSays && wizard.error !== step.blocked && (
          <Alert tone="danger" className="mb-5">
            {wizard.error}
          </Alert>
        )}
      </div>
      {contentTop}
    </>
  );
  const searchField = search && !step.noSearch && <search.Field value={query} onChange={setQuery} labels={search.labels} />;
  const content = step.render({ data, update, goTo: wizard.goTo });

  return (
    <section ref={rootRef} className="realm-wizard" data-narrow={narrow || undefined} aria-labelledby="wizard-title">
      <WizardBar
        wizard={wizard}
        title={title}
        subject={subject}
        subtitle={subtitle}
        status={status}
        failure={failure}
        onFailure={() => setExplaining(true)}
        openSteps={openSteps}
        narrow={narrow}
        labels={labels}
        disabled={isSubmitting}
        onClose={() => (isDirty ? setAsking(true) : leave())}
        onSteps={() => setListing(true)}
        onSubmit={submitLatest}
      />

      <div className="realm-wizard__body" data-single={single || undefined} data-has-aside={showAside ? 'true' : 'false'}>
        {!narrow && !single && <WizardNav wizard={wizard} title={labels.tocTitle} footerNote={navFooterNote} dangerElsewhere />}

        <div className="realm-wizard__main">
          <div ref={contentRef} tabIndex={-1} className="realm-wizard__content">
            <WizardHeadContext.Provider value={{ search: searchField, messages, picture: narrow ? headPicture : null, claim }}>
              {headers === 0 && (
                <>
                  {searchField}
                  {messages}
                </>
              )}
              {search ? <search.Provider query={query}>{content}</search.Provider> : content}
            </WizardHeadContext.Provider>
          </div>

          <footer className="realm-wizard__footer" data-keep-clear>
            <div id={blockedId} className={step.blocked ? 'realm-wizard__blocked' : undefined} aria-live="polite">
              {step.blocked !== notice?.message && step.blocked}
            </div>
            {!wizard.isFirst && (
              <Button variant="ghost" onClick={wizard.back} disabled={isSubmitting}>
                {labels.back}
              </Button>
            )}
            {!step.hideFooterActions && !isFooterStep && (
              <div className="realm-wizard__go">
                {(wizard.isLast || saveAnytime) && (
                  <Button variant={wizard.isLast ? 'primary' : 'ghost'} busy={isSubmitting} disabled={stopped || !!step.blocked} aria-describedby={step.blocked ? blockedId : undefined} onClick={handleSubmit}>
                    {isSubmitting ? submittingLabel : submitLabel}
                  </Button>
                )}
                {!wizard.isLast && (
                  <Button variant="primary" onClick={wizard.next} disabled={isSubmitting || stopped || !!step.blocked} aria-describedby={step.blocked ? blockedId : undefined}>
                    {labels.next}
                  </Button>
                )}
              </div>
            )}
          </footer>
        </div>

        {showAside && (
          <aside className="realm-wizard__aside" aria-label={asideTitle ?? labels.previewTitle}>
            <div className="realm-wizard__aside-inner">
              <h2 className={asidePlain ? 'sr-only' : 'mb-3 font-serif text-xl font-medium text-heading realm-on-picture'}>{asideTitle ?? labels.previewTitle}</h2>
              {typeof aside === 'function' ? aside(step.key) : aside}
            </div>
          </aside>
        )}
      </div>

      {listing && (
        <WizardDialogs
          closeLabel={labels.close}
          steps={<WizardNav wizard={wizard} title={labels.tocTitle} footerNote={navFooterNote} onPick={() => setListing(false)} />}
          open={openSteps > 0 ? formatMessage(labels.openSteps, { count: openSteps }) : undefined}
          onDiscard={discard}
          onClose={() => setListing(false)}
        />
      )}
      {failure && explaining && <WizardDialogs closeLabel={labels.close} failure={failure} onSubmit={submitLatest} onDiscard={discard} onClose={() => setExplaining(false)} />}
      {asking && (askDiscard?.({ stay: () => setAsking(false), leave: discard }) ?? <WizardDialogs closeLabel={labels.close} onDiscard={discard} onClose={() => setAsking(false)} />)}
    </section>
  );
}
