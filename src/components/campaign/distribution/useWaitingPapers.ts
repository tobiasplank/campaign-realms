/**
 * The papers on the table of trades that wait for a DM role's word (plan
 * 20261221_plan_next_stage/07, phase 3): the ledger entries don't name them,
 * so the log asks for them beside it. Loaded only for negotiated trades.
 */
import { useEffect, useState } from 'react';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { openTradePapers, type TablePaper } from '../../../lib/campaign/tradePapers';
import { fetchTrades } from '../../../lib/campaign/trades';
import type { WaitingTransfer } from '../../../lib/campaign/transferChecks';

/** Papers by distribution; 'failed' when they can't be told, nothing while they load */
export type WaitingPapers = ReadonlyMap<string, readonly TablePaper[] | 'failed'>;

const NONE: WaitingPapers = new Map();

export const isNegotiated = (transfer: WaitingTransfer): boolean => transfer.entries.some(({ change }) => change.offers !== undefined);

export function useWaitingPapers(campaignId: string, waiting: readonly WaitingTransfer[], keys: CampaignKeys, identity: Identity): WaitingPapers {
  const [papers, setPapers] = useState(NONE);
  // One line per trade: its id and one of its characters, whose trades the server lists
  const wanted = waiting
    .filter(isNegotiated)
    .flatMap(({ distributionId, entries }) => entries.find(({ entry }) => entry.characterId)?.entry.characterId?.concat(' ', distributionId) ?? [])
    .join('\n');

  useEffect(() => {
    if (!wanted) return setPapers(NONE);
    let active = true;
    void Promise.all(
      wanted.split('\n').map(async (line): Promise<[string, readonly TablePaper[] | 'failed']> => {
        const [characterId, distributionId] = line.split(' ');
        try {
          const { laid } = await fetchTrades(campaignId, characterId);
          const stored = laid.papers.filter((paper) => paper.distributionId === distributionId);
          return [distributionId, await openTradePapers(campaignId, { ...laid, papers: stored }, identity, keys, () => null)];
        } catch (err) {
          console.error('[inventory] Loading the papers of a trade failed:', err);
          return [distributionId, 'failed'];
        }
      }),
    ).then((found) => active && setPapers(new Map(found)));
    return () => {
      active = false;
    };
  }, [campaignId, wanted, keys, identity]);

  return papers;
}
