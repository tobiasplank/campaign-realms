/**
 * Which characters have an advancement waiting (a level up the sheet doesn't
 * have yet, or a player's entry no DM has answered), for the "Advancement"
 * marker on character cards. Reads the campaign's ledger and entries and
 * reloads live when they change.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { advancementWaiting, openRequests } from '../../../lib/campaign/advancements';
import { loadAdvancementRequests, loadLedger } from '../../../lib/campaign/advancementStore';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import { useRealtime } from '../../../lib/realtime/useRealtime';

export interface AdvancementCandidate {
  id: string;
  ownerId: string;
  /** Level on the sheet; null while unknown (never flagged) */
  level: number | null;
}

const LIVE_TABLES = ['campaign_content', 'campaign_messages'] as const;
const NONE: ReadonlySet<string> = new Set();

export function useAdvancementFlags(
  campaignId: string,
  identity: Identity | null,
  rules: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'> | null,
  characters: readonly AdvancementCandidate[],
): ReadonlySet<string> {
  const enabled = identity !== null && rules !== null && rules.advancement !== 'free' && characters.length > 0;
  const [flags, setFlags] = useState<ReadonlySet<string>>(NONE);
  const [run, setRun] = useState(0);
  useRealtime(campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { enabled, throttleMs: 1500 });

  // Only what decides the flags; the caller rebuilds its list on every render
  const key = characters.map((character) => `${character.id}:${character.ownerId}:${character.level ?? ''}`).join('|');
  const candidates = useMemo(() => characters, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed by what decides the flags; the caller rebuilds its list on every render

  useEffect(() => {
    if (!enabled || !identity || !rules) {
      setFlags(NONE);
      return;
    }
    let active = true;
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [ledger, requests] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys, identity)]);
      if (ledger.unreadable) return NONE;
      const owners = new Map(candidates.map((character) => [character.id, character.ownerId]));
      const pending = openRequests(ledger.ledger, requests, owners);
      return new Set(
        candidates
          .filter((character) => character.level !== null && advancementWaiting(ledger.ledger, character.id, character.level, pending, rules))
          .map((character) => character.id),
      );
    })()
      .then((next) => active && setFlags(next))
      .catch((err) => console.warn('[advancement] Loading the advancement markers failed:', err));
    return () => {
      active = false;
    };
  }, [enabled, campaignId, identity, rules?.advancement, rules?.playerAdvancement, candidates, run]); // eslint-disable-line react-hooks/exhaustive-deps -- only the two advancement flags of the rules are read

  return enabled ? flags : NONE;
}
