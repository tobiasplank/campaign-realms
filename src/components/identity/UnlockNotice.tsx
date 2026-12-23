/**
 * Says that the keys are locked and leads to the unlock step
 * (src/lib/ui/unlockStep.ts). It never asks for the vault password itself.
 */
import { useEffect, useState } from 'react';
import Button from '../base/Button';
import { openUnlockStep, pageInUse } from '../../lib/ui/unlockStep';
import type { IdentityLabels } from './VaultForms';

export default function UnlockNotice({ labels, text, variant = 'secondary' }: { labels: IdentityLabels; text?: string; variant?: 'primary' | 'secondary' }) {
  const [keeps, setKeeps] = useState(pageInUse);
  // Typing after the notice appeared changes where the button leads
  useEffect(() => {
    const check = () => setKeeps(pageInUse());
    for (const type of ['input', 'click']) document.addEventListener(type, check);
    return () => {
      for (const type of ['input', 'click']) document.removeEventListener(type, check);
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 max-w-2xl space-y-1">
        <p className="text-sm text-fg-secondary">{text ?? labels.lockedText}</p>
        {keeps && <p className="text-xs text-fg-muted">{labels.lockedNewTab}</p>}
      </div>
      <Button variant={variant} size="sm" icon="lock-open" onClick={openUnlockStep} data-unlock-step>
        {labels.unlockButton}
      </Button>
    </div>
  );
}
