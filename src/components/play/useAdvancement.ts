/**
 * Where a character stands in its campaign's advancement (step L5): XP and
 * granted level from the DM's ledger, plus the player's own entries that
 * still wait (with 'trusted' XP entries already counted). Reloads live when
 * the ledger or the entries change.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { addLedgerEntry, openRequests, standingOf, xpTotalEntry, type CharacterStanding, type OpenRequest } from '../../lib/campaign/advancements';
import { loadAdvancementRequests, loadLedger, notifyAdvancement, sendAdvancementRequest, updateLedger } from '../../lib/campaign/advancementStore';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { CampaignCharacterRules } from '../../lib/campaign/rules';
import { REQUEST_VERSION } from '../../lib/campaign/advancements';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { xpForLevel } from '../../lib/rules/srd521/advancement';

export interface AdvancementStanding {
  standing: CharacterStanding;
  /** The player's entries for this character no DM has answered yet, newest first */
  pending: OpenRequest[];
}

export interface AdvancementState {
  /** null while loading, without a campaign or with free advancement */
  value: AdvancementStanding | null;
  failed: boolean;
  /** Sends a player's entry for the character and reloads */
  send: (kind: 'xp' | 'level', amount: number, reason: string) => Promise<void>;
  /** DM roles: sets the character's XP total in the ledger (reason shown in the log) and reloads */
  setXp: (total: number, reason: string) => Promise<void>;
}

const LIVE_TABLES = ['campaign_content', 'campaign_messages'] as const;

export function useAdvancement({
  campaignId,
  characterId,
  ownerId,
  identity,
  rules,
  level,
}: {
  /** null outside a campaign */
  campaignId: string | null;
  characterId: string;
  ownerId: string;
  identity: Identity;
  rules: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>;
  /** Level of the sheet: before its first ledger entry the character stands at its threshold; null while unknown */
  level: number | null;
}): AdvancementState {
  const enabled = campaignId !== null && rules.advancement !== 'free' && level !== null;
  const [value, setValue] = useState<AdvancementStanding | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  useRealtime(campaignId ?? '', LIVE_TABLES, () => setRun((count) => count + 1), { enabled, throttleMs: 1500 });

  useEffect(() => {
    if (!enabled || !campaignId) return;
    let active = true;
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [ledger, requests] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys)]);
      const pending = openRequests(ledger.ledger, requests, new Map([[characterId, ownerId]])).filter((entry) => entry.request.characterId === characterId);
      return { standing: standingOf(ledger.ledger, characterId, pending, rules, () => xpForLevel(level ?? 1)), pending };
    })()
      .then((next) => {
        if (!active) return;
        setValue(next);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[advancement] Loading the standing failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only the two advancement flags of the rules are read
  }, [enabled, campaignId, characterId, ownerId, identity, rules.advancement, rules.playerAdvancement, level, run]);

  const send = useCallback(
    async (kind: 'xp' | 'level', amount: number, reason: string) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await sendAdvancementRequest(campaignId, keys, identity, { v: REQUEST_VERSION, kind, characterId, amount, reason: reason.trim() });
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  const setXp = useCallback(
    async (total: number, reason: string) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [ledger, requests] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys)]);
      const startXp = () => xpForLevel(level ?? 1);
      let gained = false;
      await updateLedger(campaignId, keys, identity, ledger, (current) => {
        // Measured against what the bar shows, including trusted entries not yet folded in
        const pending = openRequests(current, requests, new Map([[characterId, ownerId]])).filter((entry) => entry.request.characterId === characterId);
        const shown = standingOf(current, characterId, pending, rules, startXp).xp;
        const entry = xpTotalEntry(characterId, shown, total, { id: uuidV7(), at: new Date().toISOString(), by: identity.userId, reason: reason.trim() });
        gained = entry !== null && entry.amount > 0;
        return entry ? addLedgerEntry(current, entry, startXp) : current;
      });
      if (gained) void notifyAdvancement(campaignId, 'xp_awarded', [characterId]);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, ownerId, identity, rules, level],
  );

  return { value: enabled ? value : null, failed, send, setXp };
}
