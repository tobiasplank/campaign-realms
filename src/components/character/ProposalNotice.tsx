/**
 * Tells DM roles on a character's page that a proposal waits for its player,
 * with the way to it; once answered only a quiet link to the answers stays (plan
 * 20261222_plan_assistant_reading_and_book_content.md, step 6). Proposals of
 * the assistant often concern sheets without a rules problem, for which the
 * players page offers no takeover. Reads only the status, nothing decrypted.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import type { TranslationDictionary } from '../../i18n/en';
import { characterReviewPath } from '../../lib/campaign/dashboard';
import { fetchProposal } from '../../lib/characters/proposals';
import type { ProposalStatus } from '../../lib/characters/proposalWire';
import { useRealtime } from '../../lib/realtime/useRealtime';

interface ProposalNoticeProps {
  campaignId: string;
  campaignPublicId: string;
  characterId: string;
  characterPublicId: string;
  t: TranslationDictionary['characters']['review'];
}

export default function ProposalNotice({ campaignId, campaignPublicId, characterId, characterPublicId, t }: ProposalNoticeProps) {
  const [status, setStatus] = useState<ProposalStatus | null>(null);
  const load = useCallback(
    () =>
      fetchProposal(campaignId, characterId)
        .then((response) => setStatus(response.proposal?.status ?? null))
        .catch((err: unknown) => console.error('[proposals] Loading the status failed:', err)),
    [campaignId, characterId],
  );
  useEffect(() => void load(), [load]);
  useRealtime(campaignId, ['character_proposals'], () => void load(), { throttleMs: 1500 });

  if (status !== 'sent' && status !== 'answered') return null;
  const link = (
    <a className="realm-details-link" href={characterReviewPath(campaignPublicId, characterPublicId)}>
      {status === 'sent' ? t.proposalOpen : t.proposalAnswers}
    </a>
  );
  if (status === 'answered') return <p className="text-xs">{link}</p>;
  return (
    <Alert tone="info">
      {t.proposalSent} {link}
    </Alert>
  );
}
