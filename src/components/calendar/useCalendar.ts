/**
 * The campaign calendar in an island (phase J2): opened once, kept live
 * through useRealtime so the DM's date changes reach every member.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatGameDate } from '../../lib/calendar';
import type { TranslationDictionary } from '../../i18n/en';
import { loadClock, shownCalendar, type OpenCalendar } from '../../lib/calendar/store';

const LIVE_TABLES = ['campaign_content'] as const;

export function useCalendar(campaignId: string, keys: CampaignKeys | null, identity: Identity) {
  /** The stored row, which holds only the time of day while there is no calendar; undefined while loading */
  const [clock, setClock] = useState<OpenCalendar | null | undefined>(undefined);
  const reload = useCallback(async () => {
    if (!keys) return;
    try {
      setClock(await loadClock(campaignId, keys, identity));
    } catch (err) {
      console.error('[calendar] Loading the calendar failed:', err);
    }
  }, [campaignId, keys, identity]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload(), { enabled: keys !== null, throttleMs: 1000 });
  /** null without a calendar */
  const calendar = clock === undefined ? undefined : shownCalendar(clock);
  return { calendar, clock, setClock, reload };
}

/** The current in-game date as text (journal) */
export function currentDateText(calendar: OpenCalendar | null | undefined, labels: TranslationDictionary['calendar']): string | null {
  if (!calendar) return null;
  return formatGameDate(calendar.payload, calendar.payload.current, labels.formats);
}
