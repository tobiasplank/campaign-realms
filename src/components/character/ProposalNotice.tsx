/**
 * Tells DM roles on a character's page that a proposal waits for its player,
 * and opens it in a drawer; once answered only a quiet link to the answers
 * stays. Reads only the status, the drawer opens the content.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import DetailDrawer from '../base/DetailDrawer';
import { later } from '../base/Later';
import '../../i18n/parts/base';
import '../../i18n/parts/characterEdits';
import '../../i18n/parts/characters';
import { fetchProposal } from '../../lib/characters/proposals';
import type { ProposalStatus } from '../../lib/characters/proposalWire';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { ProposalViewProps } from './ProposalView';

const ProposalView = later(() => import('./ProposalView'), { spinner: true });

type ProposalNoticeProps = Omit<ProposalViewProps, 'status' | 'revision' | 'build' | 'onClosed'> & { build: CharacterBuild | null };

export default function ProposalNotice({ build, ...props }: ProposalNoticeProps) {
  const { campaignId, characterId, dictionary } = props;
  const t = dictionary.characters.review;
  const [stored, setStored] = useState<{ status: ProposalStatus; revision: number } | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(
    () =>
      fetchProposal(campaignId, characterId)
        .then(({ proposal }) => setStored(proposal && { status: proposal.status, revision: proposal.revision }))
        .catch((err: unknown) => console.error('[proposals] Loading the status failed:', err)),
    [campaignId, characterId],
  );
  useEffect(() => void load(), [load]);
  useRealtime(campaignId, ['character_proposals'], () => void load(), { throttleMs: 1500 });
  const close = useCallback(() => setOpen(false), []);

  if (!stored || !build) return null;
  const link = (
    <button type="button" className="realm-details-link" onClick={() => setOpen(true)}>
      {stored.status === 'answered' ? t.proposalAnswers : t.proposalOpen}
    </button>
  );
  return (
    <>
      {stored.status === 'answered' ? (
        <p className="text-xs">{link}</p>
      ) : (
        <Alert tone="info">
          {stored.status === 'sent' ? t.proposalSent : t.proposalDraft} {link}
        </Alert>
      )}
      <DetailDrawer open={open} title={dictionary.characterEdits.proposal.title} onClose={close} closeLabel={dictionary.ui.close}>
        {open && (
          <ProposalView
            {...props}
            build={build}
            status={stored.status}
            revision={stored.revision}
            onClosed={() => {
              close();
              void load();
            }}
          />
        )}
      </DetailDrawer>
    </>
  );
}
