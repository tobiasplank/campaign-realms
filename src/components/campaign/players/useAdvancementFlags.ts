/**
 * Advancements of the campaign's characters: which have one waiting (a level
 * up the sheet doesn't have yet, or a player's entry no DM has answered), for
 * the "Advancement" marker, and the open entries with their answer for the
 * players page. Reads the campaign's ledger and entries and reloads live when
 * they change.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { advancementWaiting, openRequests, type OpenRequest } from '../../../lib/campaign/advancements';
import { loadAdvancementRequests, loadLedger, type OpenLedger } from '../../../lib/campaign/advancementStore';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import { useRealtime } from '../../../lib/realtime/useRealtime';

export interface AdvancementCandidate {
  id: string;
  ownerId: string;
  /** Level on the sheet; null while unknown (never flagged) */
  level: number | null;
}

export interface Advancements {
  /** Characters with an advancement waiting */
  flags: ReadonlySet<string>;
  /** Entries no DM has answered */
  open: readonly OpenRequest[];
  /** Null until it is read, or when it can't be */
  ledger: OpenLedger | null;
  /** After an answer: the ledger it was written to */
  setLedger: (ledger: OpenLedger) => void;
  reload: () => void;
}

const LIVE_TABLES = ['campaign_content', 'campaign_messages'] as const;
const NONE: ReadonlySet<string> = new Set();
const NOTHING: readonly OpenRequest[] = [];

export function useAdvancements(
  campaignId: string,
  identity: Identity | null,
  rules: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'> | null,
  characters: readonly AdvancementCandidate[],
): Advancements {
  const enabled = identity !== null && rules !== null && rules.advancement !== 'free' && characters.length > 0;
  const [loaded, setLoaded] = useState<{ ledger: OpenLedger; requests: readonly OpenRequest[] } | null>(null);
  const [run, setRun] = useState(0);
  const reload = () => setRun((count) => count + 1);
  useRealtime(campaignId, LIVE_TABLES, reload, { enabled, throttleMs: 1500 });

  // Only what decides the flags; the caller rebuilds its list on every render
  const key = characters.map((character) => `${character.id}:${character.ownerId}:${character.level ?? ''}`).join('|');
  const candidates = useMemo(() => characters, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed by what decides the flags; the caller rebuilds its list on every render

  useEffect(() => {
    if (!enabled || !identity) return;
    let active = true;
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [ledger, requests] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys, identity)]);
      return ledger.unreadable ? null : { ledger, requests };
    })()
      .then((next) => active && setLoaded(next))
      .catch((err) => console.warn('[advancement] Loading the advancement markers failed:', err));
    return () => {
      active = false;
    };
  }, [enabled, campaignId, identity, run]);

  const found = useMemo(() => {
    if (!enabled || !rules || !loaded) return { flags: NONE, open: NOTHING };
    const { ledger } = loaded.ledger;
    const open = openRequests(ledger, loaded.requests, new Map(candidates.map((character) => [character.id, character.ownerId])));
    return { open, flags: new Set(candidates.filter(({ id, level }) => level !== null && advancementWaiting(ledger, id, level, open, rules)).map(({ id }) => id)) };
  }, [enabled, loaded, rules?.advancement, rules?.playerAdvancement, candidates]); // eslint-disable-line react-hooks/exhaustive-deps -- only the two advancement flags of the rules are read

  return { ...found, ledger: loaded?.ledger ?? null, setLedger: (ledger) => setLoaded((now) => now && { ...now, ledger }), reload };
}

export const useAdvancementFlags = (...input: Parameters<typeof useAdvancements>): ReadonlySet<string> => useAdvancements(...input).flags;
