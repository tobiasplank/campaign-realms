/**
 * Campaign wizard step (settings mode): transfer ownership to a co-owner or
 * DM.
 */
import { apiFetch } from '../../../lib/api/request';
import { useState } from 'react';
import Alert from '../../base/Alert';
import ConfirmButton from '../../base/ConfirmButton';
import OptionCard from '../../base/OptionCard';
import SegmentedControl from '../../base/SegmentedControl';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { CAMPAIGN_ROLE_ICONS, TRANSFER_PREVIOUS_ROLES, type TransferPreviousRole } from '../../../lib/campaign/roles';
import { isCampaignDm } from '../../../lib/rbac';
import type { CampaignRole } from '../../../types/database.types';
import type { CampaignWizardText } from './types';
import { ServerMessageError, serverMessageOf, shownMessage } from '../../../lib/ui/serverMessage';
import { readAnswer } from '../../../lib/api/client';

/** A member who can take over the campaign */
export interface TransferCandidate {
  userId: string;
  name: string;
  role: CampaignRole;
}

interface StepTransferProps {
  campaignId: string;
  candidates: TransferCandidate[];
  roleNames: Record<CampaignRole, string>;
  t: CampaignWizardText;
  /** Called after a successful transfer, before the redirect */
  onTransferred: () => void;
  /** Where the former owner goes afterwards */
  redirectHref: string;
}

/** Hands the campaign to a co-owner or DM (owner only) */
export default function StepTransfer({ campaignId, candidates, roleNames, t, onTransferred, redirectHref }: StepTransferProps) {
  const text = t.transfer;
  const [target, setTarget] = useState<string | null>(candidates.length === 1 ? candidates[0].userId : null);
  const [previousRole, setPreviousRole] = useState<TransferPreviousRole>('co_owner');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const transfer = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/campaigns/${campaignId}/owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newOwnerId: target, previousRole }),
      });
      const answer = await readAnswer(response);
      if (!response.ok || !answer.flag('success')) throw new ServerMessageError(serverMessageOf(answer.body, text.errors.failed));
      setDone(true);
      onTransferred();
      window.location.assign(redirectHref);
    } catch (err) {
      setError(shownMessage(err, text.errors.failed));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <WizardStepHeader title={text.title} description={text.description} />

      {candidates.length === 0 ? (
        <Alert tone="info">{text.noTargets}</Alert>
      ) : (
        <>
          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-fg">{text.targetLabel}</legend>
            <div role="radiogroup" aria-label={text.targetLabel} className="grid gap-2.5 sm:grid-cols-2">
              {candidates.map((candidate) => (
                <OptionCard
                  key={candidate.userId}
                  title={candidate.name || text.unnamed}
                  description={roleNames[candidate.role]}
                  icon={CAMPAIGN_ROLE_ICONS[candidate.role]}
                  checked={target === candidate.userId}
                  onSelect={() => setTarget(candidate.userId)}
                  disabled={busy || done}
                />
              ))}
            </div>
            <p className="text-xs text-fg-muted">{text.targetHint}</p>
          </fieldset>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-fg">{text.roleLabel}</legend>
            <SegmentedControl<TransferPreviousRole>
              label={text.roleLabel}
              value={previousRole}
              onChange={setPreviousRole}
              options={TRANSFER_PREVIOUS_ROLES.map((role) => ({ value: role, label: roleNames[role] }))}
            />
            {!isCampaignDm(previousRole) && <p className="text-xs text-warning">{text.roleHint}</p>}
          </fieldset>

          {error && <Alert tone="danger">{error}</Alert>}
          {done && <Alert tone="success">{text.done}</Alert>}

          <ConfirmButton
            variant="danger"
            size="md"
            icon="crown"
            confirmLabel={text.confirm}
            onConfirm={transfer}
            busy={busy}
            disabled={!target || done}
          >
            {busy ? text.transferring : text.button}
          </ConfirmButton>
        </>
      )}
    </div>
  );
}
