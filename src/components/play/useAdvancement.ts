/**
 * Where a character stands in its campaign's advancement (step L5): XP and
 * granted level from the DM's ledger, plus the player's own entries that
 * still wait (with 'trusted' XP entries already counted). Reloads live when
 * the ledger or the entries change.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { CharacterStanding, LedgerEntry, OpenRequest } from '../../lib/campaign/advancements';
import { loadStanding, sendAdvancementRequest, setXpTotal } from '../../lib/campaign/advancementStore';
import { setGrantedLevel, type GrantOutcome } from '../../lib/campaign/grantedLevels';
import type { CampaignCharacterRules } from '../../lib/campaign/rules';
import { REQUEST_VERSION } from '../../lib/campaign/advancements';
import { useRealtime } from '../../lib/realtime/useRealtime';

export interface AdvancementStanding {
  standing: CharacterStanding;
  /** The player's entries for this character no DM has answered yet, newest first */
  pending: OpenRequest[];
  /** Latest experience points the player entered themselves that the ledger holds, newest first */
  entered: LedgerEntry[];
}

export interface AdvancementState {
  /** null while loading, without a campaign or with free advancement */
  value: AdvancementStanding | null;
  failed: boolean;
  /** Tries again after a failure */
  again: () => void;
  /** Sends a player's entry for the character and reloads */
  send: (kind: 'xp' | 'level', amount: number, reason: string) => Promise<void>;
  /** DM roles: sets the character's XP total in the ledger (reason shown in the log) and reloads */
  setXp: (total: number, reason: string) => Promise<void>;
  /** DM roles: grants a level or takes a granted one back and reloads */
  setLevel: (from: number, to: number, reason: string) => Promise<GrantOutcome>;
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
      return loadStanding({ campaignId, characterId, ownerId, level: level ?? 1, rules }, keys, identity);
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
      // Reloads after a failure too: without an answer the entry may have arrived
      await sendAdvancementRequest(campaignId, keys, identity, { v: REQUEST_VERSION, kind, characterId, amount, reason: reason.trim(), ...(level !== null ? { level } : {}) }).finally(() => setRun((count) => count + 1));
    },
    [campaignId, characterId, identity, level],
  );

  const setXp = useCallback(
    async (total: number, reason: string) => {
      if (!campaignId || level === null) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await setXpTotal({ campaignId, characterId, ownerId, level, rules, total, reason }, keys, identity);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, ownerId, identity, rules, level],
  );

  const again = useCallback(() => {
    setFailed(false);
    setRun((count) => count + 1);
  }, []);

  const setLevel = useCallback(
    async (from: number, to: number, reason: string) => {
      if (!campaignId || level === null) return 'changed';
      const keys = await ensureCampaignKeys(campaignId, identity);
      return setGrantedLevel({ campaignId, characterId, ownerId, level, rules, from, to, reason }, keys, identity).finally(() => setRun((count) => count + 1));
    },
    [campaignId, characterId, ownerId, identity, rules, level],
  );

  return { value: enabled ? value : null, failed, again, send, setXp, setLevel };
}
