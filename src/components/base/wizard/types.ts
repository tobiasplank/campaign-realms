/**
 * Types of the shared wizard (steps, flow, footer steps, search) used by every
 * wizard built on src/components/base/wizard.
 */
import type { ReactNode } from 'react';
import type { IconName } from '../Icon';

/** Passed to every step's render function. */
export interface WizardStepContext<TData> {
  data: TData;
  update: (patch: Partial<TData>) => void;
  goTo: (key: string) => void;
}

/**
 * One step of a wizard, described as data.
 *
 * The caller builds the step list from the current form data on every
 * render: a step that should not exist (e.g. config of a disabled module,
 * spell selection for a non-caster) is simply left out. useWizard derives
 * next/back, jumps, the progress counter and the fallback when the current
 * step disappears from this list.
 */
export interface WizardStep<TData> {
  /** Stable key, also written to the URL (?step=...) */
  key: string;
  /** Already translated label for the navigation */
  label: string;
  /**
   * 'main' steps form the linear flow (Next / Back).
   * 'footer' steps are side destinations below the navigation, e.g. deletion.
   */
  placement?: 'main' | 'footer';
  tone?: 'default' | 'danger';
  /** Icon for footer steps */
  icon?: IconName;
  /** Small label next to the step (footer steps), or a tag that marks it (e.g. "House rule") */
  badge?: string;
  /**
   * This step and its sub steps form a group with this name: the navigation
   * names the group, and only the open group lists its steps, this one first
   * (redesign, stage 6: at most six entries on a level)
   */
  group?: string;
  /** Sub steps, shown indented and unnumbered below this step */
  children?: WizardStep<TData>[];
  /** Returns a translated error message, or null when the step is valid */
  validate?: (data: TData) => string | null;
  /** Why nobody gets past this step as it stands: the sentence stays in sight and its button closed until that is put right */
  blocked?: string | null;
  /** Still waits for a decision although it may be skipped: passing it earns no check mark */
  open?: boolean;
  /** Everything it asks for is there, also when nobody has been on it since the page was opened */
  done?: boolean;
  /** Nothing on this step can be searched, or it brings a search of its own */
  noSearch?: boolean;
  /** Hides the preview column on this step (e.g. the summary already shows it) */
  hideAside?: boolean;
  /** Hides Next / Submit, for steps with their own action (e.g. deletion) */
  hideFooterActions?: boolean;
  render: (context: WizardStepContext<TData>) => ReactNode;
}

/** Why the last save failed, and what helps; shown in the bar, on narrow screens as a word that opens it */
export interface WizardFailure {
  message: string;
  /** `submit` is the way of the wizard's own button, with all its checks */
  action?: { label: string; onClick: (submit: () => void) => void };
}
