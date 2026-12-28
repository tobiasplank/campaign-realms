/**
 * Campaign wizard step (settings mode): delete the campaign after confirmation
 * (owner only).
 */
import { apiFetch } from '../../../lib/api/request';
import { givingUpAccess } from '../../../lib/realtime/access';
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import TextField from '../../base/TextField';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { formatMessage } from '../../../lib/ui/format';
import type { CampaignWizardText } from './types';
import { ServerMessageError, serverMessageOf, shownMessage } from '../../../lib/ui/serverMessage';
import { readAnswer } from '../../../lib/api/client';

/** What deleting removes, matching the foreign keys on `campaigns` */
const CONSEQUENCES: { key: keyof CampaignWizardText['deletion']['consequences']; icon: IconName }[] = [
  { key: 'content', icon: 'book-open' },
  { key: 'messages', icon: 'message-square' },
  { key: 'members', icon: 'users' },
  { key: 'characters', icon: 'user' },
];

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
      await givingUpAccess(async () => {
        const response = await apiFetch(`/api/campaigns/${campaignId}/settings`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmTitle: typedTitle.trim() }),
        });
        const answer = await readAnswer(response);
        if (!response.ok || !answer.flag('success')) throw new ServerMessageError(serverMessageOf(answer.body, text.error));
      });

      setDeleted(true);
      onDeleted();
      // Short pause so the confirmation is visible, then leave the deleted campaign.
      window.setTimeout(() => window.location.assign('/dashboard'), 1000);
    } catch (err) {
      console.error('Campaign deletion failed:', err);
      setError(shownMessage(err, text.error));
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <WizardStepHeader title={text.title} description={text.onlyOwnerWarning} />

      {/* The campaign in plain text, large and first: no doubt which one goes (feedback 2.2). */}
      <div className="rounded-xl border border-danger-line bg-danger-surface p-5 space-y-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-danger">{text.targetLabel}</p>
          <p className="text-2xl font-serif font-bold text-heading break-words">{targetTitle}</p>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-fg">{text.consequencesTitle}</p>
          <ul className="space-y-2">
            {CONSEQUENCES.map(({ key, icon }) => (
              <li key={key} className="flex items-start gap-2.5 text-sm text-fg-secondary">
                <Icon name={icon} className="mt-0.5 shrink-0 text-danger" />
                <span>{text.consequences[key]}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm font-semibold text-danger">{text.warning}</p>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {deleted && <Alert tone="success">{text.success}</Alert>}

      <div className="space-y-3">
        <TextField
          label={formatMessage(text.confirmPrompt, { title: targetTitle })}
          value={typedTitle}
          onChange={(value) => {
            setTypedTitle(value);
            setError(null);
          }}
          disabled={isDeleting || deleted}
          error={typedTitle.length > 0 && !isMatch ? text.nameMismatch : null}
          autoComplete="off"
        />
        <div className="flex justify-end">
          <Button variant="danger" icon="trash" busy={isDeleting} disabled={!isMatch || deleted} onClick={handleDelete}>
            {isDeleting ? text.deletingButton : text.deleteButton}
          </Button>
        </div>
      </div>
    </div>
  );
}
