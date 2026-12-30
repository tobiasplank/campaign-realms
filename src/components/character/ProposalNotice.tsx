/**
 * Tells DM roles on a character's page that a proposal waits for its player,
 * and opens it in a drawer; once answered only a quiet link to the answers
 * stays. Reads only the status, the drawer opens the content; links from
 * "Needs you" and notifications open it at once (PROPOSAL_HASH).
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import { later } from '../base/Later';
import '../../i18n/parts/base';
import '../../i18n/parts/characterEdits';
import '../../i18n/parts/characters';
import { fetchProposal } from '../../lib/characters/proposals';
import { PROPOSAL_HASH } from '../../lib/characters/paths';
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
        .then(({ proposal }) => {
          setStored(proposal && { status: proposal.status, revision: proposal.revision });
          if (window.location.hash !== PROPOSAL_HASH) return;
          // Only once: closed, it stays closed after a reload too
          window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
          setOpen(proposal !== null);
        })
        .catch((err: unknown) => console.error('[proposals] Loading the status failed:', err)),
    [campaignId, characterId],
  );
  useEffect(() => void load(), [load]);
  // The notification opened on this very page only changes the end of the address
  useEffect(() => {
    const look = () => {
      if (window.location.hash === PROPOSAL_HASH) void load();
    };
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, [load]);
  useRealtime(campaignId, ['character_proposals'], () => void load(), { throttleMs: 1500 });
  const close = useCallback(() => setOpen(false), []);

  if (!stored || !build) return null;
  return (
    <>
      {stored.status === 'answered' ? (
        <button type="button" className="realm-details-link self-start" onClick={() => setOpen(true)}>
          {t.proposalAnswers}
        </button>
      ) : (
        <Alert title={dictionary.characterEdits.proposal.title} icon="hourglass" action={<Button onClick={() => setOpen(true)}>{t.proposalOpen}</Button>}>
          {stored.status === 'sent' ? t.proposalSent : t.proposalDraft}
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
