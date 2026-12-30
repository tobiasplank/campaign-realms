/**
 * The dialogs a wizard opens (Wizard.tsx loads them when they are needed): on
 * narrow screens the list of steps as a sheet and why saving failed, and the
 * question before unsaved changes are given up.
 */
import type { ReactNode } from 'react';
import Button from '../Button';
import ConfirmDialog from '../ConfirmDialog';
import Dialog from '../Dialog';
import type { WizardFailure } from './types';
import { getTranslations } from '../../../i18n';
import { pageLocale } from '../../../i18n/load';
import '../../../i18n/parts/wizardDialogs';

interface WizardDialogsProps {
  closeLabel: string;
  failure?: WizardFailure;
  /** The wizard's own way to submit, for what `failure` offers */
  onSubmit?: () => void;
  /** The list of steps; without it and `failure` the question is asked */
  steps?: ReactNode;
  /** Below the heading of the list: what is still open */
  open?: string;
  onDiscard: () => void;
  onClose: () => void;
}

export default function WizardDialogs({ closeLabel, failure, onSubmit, steps, open, onDiscard, onClose }: WizardDialogsProps) {
  const t = getTranslations(pageLocale()).wizardDialogs;
  if (failure) {
    const { message, action } = failure;
    const act = () => {
      onClose();
      if (onSubmit) action?.onClick(onSubmit);
    };
    return (
      <Dialog open title={t.notSaved} onClose={onClose} closeLabel={closeLabel} footer={action && <Button variant="primary" onClick={act}>{action.label}</Button>}>
        <p>{message}</p>
      </Dialog>
    );
  }
  return steps ? (
    <Dialog open title={t.allSteps} description={open} onClose={onClose} closeLabel={closeLabel}>
      {steps}
    </Dialog>
  ) : (
    <ConfirmDialog open title={t.discardConfirm} keepLabel={t.keepEditing} label={t.discard} closeLabel={closeLabel} onConfirm={onDiscard} onClose={onClose}>
      {t.discardText}
    </ConfirmDialog>
  );
}
