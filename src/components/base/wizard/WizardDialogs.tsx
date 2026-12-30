/**
 * The dialogs a wizard opens (Wizard.tsx loads them when they are needed): on
 * narrow screens the list of steps as a sheet, and the question before
 * unsaved changes are given up.
 */
import type { ReactNode } from 'react';
import ConfirmDialog from '../ConfirmDialog';
import Dialog from '../Dialog';
import { getTranslations } from '../../../i18n';
import { pageLocale } from '../../../i18n/load';
import '../../../i18n/parts/wizardDialogs';

interface WizardDialogsProps {
  closeLabel: string;
  /** The list of steps; without it the question is asked */
  steps?: ReactNode;
  /** Below the heading of the list: what is still open */
  open?: string;
  onDiscard: () => void;
  onClose: () => void;
}

export default function WizardDialogs({ closeLabel, steps, open, onDiscard, onClose }: WizardDialogsProps) {
  const t = getTranslations(pageLocale()).wizardDialogs;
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
