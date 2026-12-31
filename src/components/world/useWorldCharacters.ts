/**
 * The player characters of the world register, kept live. Without them the
 * register works as before, so a failure only leaves them out.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { OpenWorldCharacter } from '../../lib/world/characters';

const NONE: OpenWorldCharacter[] = [];

export function useWorldCharacters(campaignId: string, keys: CampaignKeys | null, identity: Identity): { characters: OpenWorldCharacter[]; reload: () => Promise<void> } {
  const [characters, setCharacters] = useState(NONE);
  /** An answer that left later is never replaced by an older one */
  const turns = useRef({ asked: 0, shown: 0 });
  const reload = useCallback(async () => {
    if (!keys) return;
    const turn = ++turns.current.asked;
    try {
      const { loadWorldCharacters } = await import('../../lib/world/characters');
      const next = await loadWorldCharacters(campaignId, keys, identity);
      if (turn < turns.current.shown) return;
      turns.current.shown = turn;
      setCharacters(next);
    } catch (err) {
      console.error('[world] Loading the characters failed:', err instanceof Error ? err.name : 'unknown');
    }
  }, [campaignId, keys, identity]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(campaignId, ['campaign_content', 'campaign_party_members', 'characters'], () => void reload(), { enabled: keys !== null, throttleMs: 1500 });
  return { characters, reload };
}
