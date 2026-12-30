/**
 * Groups of wizard steps (redesign, stage 6). A top-level step with a `group`
 * name stands for itself and its sub steps; other top-level steps are entries
 * of their own. Pure, so the navigation and the counter say the same.
 */
import type { WizardStep } from './types';

export interface WizardEntry<TData> {
  /** The step a click opens */
  step: WizardStep<TData>;
  label: string;
  /** Steps listed below the entry */
  steps: readonly WizardStep<TData>[];
  /** Every step the entry stands for */
  all: readonly WizardStep<TData>[];
  /** The open step is one of them */
  open: boolean;
}

/** What the navigation lists: a closed group is one line, the open one names its steps */
export function wizardEntries<TData>(topLevel: readonly WizardStep<TData>[], currentKey: string): WizardEntry<TData>[] {
  return topLevel.map((step) => {
    const children = step.children ?? [];
    const all = [step, ...children];
    const open = all.some(({ key }) => key === currentKey);
    if (step.group === undefined) return { step, label: step.label, steps: children, all, open };
    // A group of one step needs no list: its entry is the step
    return { step, label: step.group, steps: open && children.length > 0 ? all : [], all, open };
  });
}

export interface GroupPosition {
  label: string;
  /** 1-based place of the open step in its group */
  current: number;
  total: number;
}

/** Where the open step stands in its group ("Class, 3 of 4"); null outside of groups */
export function groupPosition<TData>(topLevel: readonly WizardStep<TData>[], currentKey: string): GroupPosition | null {
  const entry = wizardEntries(topLevel, currentKey).find(({ open }) => open);
  if (!entry || entry.step.group === undefined) return null;
  return { label: entry.label, current: entry.all.findIndex(({ key }) => key === currentKey) + 1, total: entry.all.length };
}
