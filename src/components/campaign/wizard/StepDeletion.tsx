import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import TextField from '../../base/TextField';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { CampaignWizardText } from './types';

interface StepDeletionProps {
  campaignId: string;
  campaignTitle: string;
  t: CampaignWizardText;
  /** Called after a successful deletion, before the redirect */
  onDeleted: () => void;
}

export default function StepDeletion({ campaignId, campaignTitle, t, onDeleted }: StepDeletionProps) {
  const text = t.deletion;
  const [typedTitle, setTypedTitle] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);

  const targetTitle = campaignTitle.trim();
  const isMatch = typedTitle.trim().toLowerCase() === targetTitle.toLowerCase();

  const handleDelete = async () => {
    if (!isMatch || isDeleting) return;
    setIsDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/campaigns/${campaignId}/settings`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmTitle: typedTitle.trim() }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(typeof json?.error === 'string' ? json.error : text.error);

      setDeleted(true);
      onDeleted();
      // Short pause so the confirmation is visible, then leave the deleted campaign.
      window.setTimeout(() => window.location.assign('/dashboard'), 1000);
    } catch (err) {
      console.error('Campaign deletion failed:', err);
      setError(err instanceof Error ? err.message : text.error);
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <WizardStepHeader
        title={text.title}
        description={text.onlyOwnerWarning}
        badge={
          <span className="px-2 py-0.5 rounded text-2xs font-bold uppercase tracking-wider bg-danger-surface border border-danger-line text-danger">
            {text.navLabel}
          </span>
        }
      />

      <Alert tone="warning">{text.warning}</Alert>
      {error && <Alert tone="danger">{error}</Alert>}
      {deleted && <Alert tone="success">{text.success}</Alert>}

      <div className="p-4 rounded-xl bg-surface border border-line-subtle space-y-3">
        <p className="text-xs font-semibold text-fg-secondary">{text.confirmPrompt}</p>
        <div className="p-2.5 rounded-lg bg-surface-sunken border border-line-subtle flex items-center justify-between gap-3">
          <span className="text-xs text-fg-muted select-none">{text.targetLabel}</span>
          <span className="text-xs font-bold font-mono text-gold select-all">{targetTitle}</span>
        </div>
        <TextField
          label={text.inputPlaceholder}
          value={typedTitle}
          onChange={(value) => {
            setTypedTitle(value);
            setError(null);
          }}
          disabled={isDeleting || deleted}
          error={typedTitle.length > 0 && !isMatch ? text.nameMismatch : null}
          autoComplete="off"
        />
      </div>

      <div className="flex justify-end">
        <Button
          variant="danger"
          icon="trash"
          busy={isDeleting}
          disabled={!isMatch || deleted}
          onClick={handleDelete}
        >
          {isDeleting ? text.deletingButton : text.deleteButton}
        </Button>
      </div>
    </div>
  );
}
