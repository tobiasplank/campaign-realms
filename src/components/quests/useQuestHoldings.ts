/** What everyone who counts has of a quest's items, loaded once the quest names some and again when an inventory changes (plan 07, phase 3b) */
import { useEffect, useState } from 'react';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import type { QuestHoldings } from '../../lib/quests/questHoldings';
import { useRealtime } from '../../lib/realtime/useRealtime';

export interface HoldingsReader {
  campaignId: string;
  identity: Identity;
  isDm: boolean;
  records: readonly CampaignCharacterRecord[];
}

const LIVE_TABLES = ['campaign_inventory_entries'] as const;

export interface HoldingsState {
  /** Null while it loads, and for readers without a character of their own */
  holdings: QuestHoldings | null;
  failed: boolean;
}

export function useQuestHoldings(reader: HoldingsReader, on: boolean): HoldingsState {
  const [state, setState] = useState<HoldingsState>({ holdings: null, failed: false });
  const [run, setRun] = useState(0);
  useRealtime(reader.campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { enabled: on, throttleMs: 2500 });
  useEffect(() => {
    if (!on) return;
    let active = true;
    import('../../lib/quests/questHoldings')
      .then(({ loadQuestHoldings }) => loadQuestHoldings(reader))
      .then((holdings) => active && setState({ holdings, failed: false }))
      .catch((err: unknown) => {
        console.error('[quests] Counting the items failed:', err);
        // An old number would be taken for the current one
        if (active) setState({ holdings: null, failed: true });
      });
    return () => {
      active = false;
    };
  }, [reader, on, run]);
  return state;
}
