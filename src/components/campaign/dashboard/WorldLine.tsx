/**
 * The day in the campaign's world, in the head of its overview (redesign,
 * stage 5). Nothing stands there without a calendar or while the keys are
 * locked; it never asks for them.
 */
import { useEffect, useState } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/world';
import { formatGameDate, type CalendarPayload } from '../../../lib/calendar';
import { loadCalendar } from '../../../lib/calendar/store';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { onCampaignKeysChanged, onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const TABLES = ['campaign_content'] as const;

/** The day with its weekday, kept current */
export function useGameDate(lang: Locale, userId: string, campaignId: string): string | null {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [calendar, setCalendar] = useState<CalendarPayload | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let active = true;
    const look = () =>
      void loadIdentityState(userId).then(
        (state) => active && state.state === 'unlocked' && setIdentity(state.identity),
        () => undefined,
      );
    look();
    const stop = onIdentityUnlocked(look);
    return () => {
      active = false;
      stop();
    };
  }, [userId]);

  useEffect(() => {
    if (!identity) return;
    let active = true;
    ensureCampaignKeys(campaignId, identity)
      .then((keys) => loadCalendar(campaignId, keys, identity))
      .then((opened) => active && setCalendar(opened?.payload ?? null))
      .catch((err: unknown) => console.error('[dashboard] Loading the calendar failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);
  useRealtime(campaignId, TABLES, () => setRun((count) => count + 1), { enabled: identity !== null, throttleMs: 2000 });
  useEffect(() => onCampaignKeysChanged(campaignId, () => setRun((count) => count + 1)), [campaignId]);

  return calendar && formatGameDate(calendar, calendar.current, getTranslations(lang).calendar.formats);
}

export default function WorldLine({ lang, userId, campaignId }: { lang: Locale; userId: string; campaignId: string }) {
  const date = useGameDate(lang, userId, campaignId);
  return date ? <p>{date}</p> : null;
}
