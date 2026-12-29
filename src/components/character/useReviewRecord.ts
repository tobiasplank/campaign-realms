/**
 * The character of the review page as the server has it now, with what became
 * of the changes a DM role sent (src/lib/play/sendChange.ts): asked for before
 * the character is loaded, so a change the owner's device stored is part of it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCampaignCharacter } from '../../lib/characters/client';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { fetchPlayOutcomes, type PlayOutcome } from '../../lib/play/requests';
import { useRealtime } from '../../lib/realtime/useRealtime';

const REVIEW_TABLES = ['characters', 'character_edits', 'character_approvals', 'character_key_grants'] as const;
/** The owner's device removed a change: also the only sign of one that changed nothing */
const DM_TABLES = [...REVIEW_TABLES, 'character_play_requests'] as const;
const AGAIN_MS = 3_000;
const AGAIN_MAX_MS = 60_000;

export interface ReviewRecord {
  record: CampaignCharacterRecord;
  outcomes: Record<string, PlayOutcome>;
  /** The server answered it in full; the page itself renders without a part that could not be read */
  confirmed: boolean;
}

/** `open`: set by the sheet, names the changes to ask for */
export function useReviewRecord(initial: CampaignCharacterRecord, isDm: boolean): ReviewRecord & { failed: boolean; open: { current: () => string[] }; reload: () => void } {
  const [loaded, setLoaded] = useState<ReviewRecord>({ record: initial, outcomes: {}, confirmed: false });
  const [failed, setFailed] = useState(false);
  const open = useRef<() => string[]>(() => []);
  const { campaignId, publicId, id } = initial;
  const running = useRef(false);
  const again = useRef(false);
  const timer = useRef<number | null>(null);
  const load = useCallback(
    async (wait = AGAIN_MS) => {
      if (!campaignId) return;
      // One after the other, so an answer never replaces a later one
      if (running.current) {
        again.current = true;
        return;
      }
      running.current = true;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      try {
        const outcomes = await fetchPlayOutcomes(id, open.current());
        setLoaded({ record: await fetchCampaignCharacter(campaignId, publicId), outcomes, confirmed: true });
        setFailed(false);
      } catch (err) {
        console.error('[characters] Reloading the character failed:', err);
        setFailed(true);
        // A change that stays open would hide what the player does after it
        if (open.current().length > 0) timer.current = window.setTimeout(() => void load(Math.min(wait * 2, AGAIN_MAX_MS)), wait);
      } finally {
        running.current = false;
        if (again.current) {
          again.current = false;
          void load();
        }
      }
    },
    [campaignId, publicId, id],
  );
  const reload = useCallback(() => void load(), [load]);
  // The player edits, shares or the character gets approved (phase F3)
  useRealtime(campaignId, isDm ? DM_TABLES : REVIEW_TABLES, reload, { throttleMs: 1500 });
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  return { ...loaded, failed, open, reload };
}
