/**
 * Campaign settings: delete the campaign after its title was typed in (owner
 * only; other DMs read who can).
 */
import { apiFetch } from '../../../lib/api/request';
import { givingUpAccess } from '../../../lib/realtime/access';
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import TextField from '../../base/TextField';
import { formatMessage } from '../../../lib/ui/format';
import type { CampaignWizardText } from '../wizard/types';
import '../../../styles/campaign-setup.css';
import { ServerMessageError, serverMessageOf, shownMessage } from '../../../lib/ui/serverMessage';
import { readAnswer } from '../../../lib/api/client';

/** What deleting removes, matching the foreign keys on `campaigns` */
const CONSEQUENCES: { key: keyof CampaignWizardText['deletion']['consequences']; icon: IconName }[] = [
  { key: 'content', icon: 'book-open' },
  { key: 'messages', icon: 'message-square' },
  { key: 'members', icon: 'users' },
  { key: 'characters', icon: 'user' },
];

interface DeletionSectionProps {
  campaignId: string;
  campaignTitle: string;
  canDelete: boolean;
  t: CampaignWizardText;
  /** Called after a successful deletion, before the redirect */
  onDeleted: () => void;
}

export default function DeletionSection({ campaignId, campaignTitle, canDelete, t, onDeleted }: DeletionSectionProps) {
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
    <section className="space-y-3" aria-labelledby="settings-deletion">
      <h2 id="settings-deletion" className="realm-setup-heading">{text.title}</h2>
      {!canDelete ? (
        <p className="realm-setup-note">{text.onlyOwnerWarning}</p>
      ) : (
        <>
          {/* The campaign by name and first: no doubt which one goes (feedback 2.2) */}
          <p className="realm-setup-note">
            {text.warning} <strong className="text-fg">{formatMessage(text.target, { title: targetTitle })}</strong>
          </p>
          <div>
            <p className="realm-field-label">{text.consequencesTitle}</p>
            <ul className="realm-setup-rows">
              {CONSEQUENCES.map(({ key, icon }) => (
                <li key={key} className="flex items-start gap-3 text-xs text-fg">
                  <Icon name={icon} className="mt-0.5 shrink-0 text-fg-secondary" />
                  <span>{text.consequences[key]}</span>
                </li>
              ))}
            </ul>
          </div>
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
          {error && <Alert tone="danger">{error}</Alert>}
          {deleted && <Alert tone="success">{text.success}</Alert>}
          <div className="flex justify-center">
            <Button variant="danger" icon={isMatch ? 'trash' : 'lock'} busy={isDeleting} disabled={!isMatch || deleted} onClick={() => void handleDelete()}>
              {isDeleting ? text.deletingButton : text.deleteButton}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
