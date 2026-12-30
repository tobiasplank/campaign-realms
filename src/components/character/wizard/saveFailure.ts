/**
 * What helps after the character wizard failed to save (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): signing in or trying
 * again. A draft is stored as it stands; everything else goes the way of the
 * button "Save", with its checks.
 */
import type { WizardFailure } from '../../base/wizard/types';

interface FailedSave {
  message: string;
  status: number;
  /** Another tab wrote newer values: only loading the page again helps, as the message says */
  conflict: boolean;
  /** A draft that saves itself while one works */
  draft: boolean;
  /** Stores the draft */
  save: () => void;
  /** Opens the sign-in in a tab of its own, so nothing typed is lost, and calls back once the person returns */
  signIn: (onReturn: () => void) => void;
  labels: { signIn: string; retry: string };
}

export function saveFailure({ message, status, conflict, draft, save, signIn, labels }: FailedSave): WizardFailure {
  if (conflict) return { message };
  const again = (submit: () => void) => (draft ? save() : submit());
  return {
    message,
    action: status === 401 ? { label: labels.signIn, onClick: (submit) => signIn(() => again(submit)) } : { label: labels.retry, onClick: again },
  };
}
