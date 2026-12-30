/**
 * Campaign settings, when players may enter experience points themselves from
 * now on: says that proposals still waiting count at once then. Shown only
 * where there are some, or where that can't be told.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { openXpProposals } from '../../../lib/campaign/trustedEntries';
import { loadIdentityState } from '../../../lib/crypto/identity';
import { formatMessage } from '../../../lib/ui/format';
import type { CampaignWizardText } from './types';

export default function OpenProposalsNote({ campaignId, userId, t }: { campaignId: string; userId: string; t: CampaignWizardText }) {
  const [count, setCount] = useState<number | 'unknown' | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      const state = await loadIdentityState(userId);
      if (state.state !== 'unlocked') return 'unknown' as const;
      return openXpProposals(campaignId, await ensureCampaignKeys(campaignId, state.identity), state.identity);
    })()
      .catch((err: unknown) => {
        console.error('[campaign] Counting the open proposals failed:', err);
        return 'unknown' as const;
      })
      .then((next) => active && setCount(next));
    return () => {
      active = false;
    };
  }, [campaignId, userId]);

  if (count === null || count === 0) return null;
  const r = t.rules;
  return <Alert tone="warning">{count === 'unknown' ? r.openProposalsUnknown : count === 1 ? r.openProposalsOne : formatMessage(r.openProposals, { count })}</Alert>;
}
