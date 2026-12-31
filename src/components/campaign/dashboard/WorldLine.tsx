/**
 * The day and the place in the campaign's world, in the head of its overview
 * while no session runs (redesign, stage 5). Without both, or while the keys
 * are locked, it says that no session runs; it never asks for the keys.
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
const NOBODY: readonly string[] = [];

interface WorldNow {
  /** The day with its weekday */
  date: string | null;
  /** Where the characters are together */
  place: string | null;
  /** Looked up, or nothing to look up with */
  settled: boolean;
}

/** Day and place, kept current; `characterIds` once and for all from the page */
export function useWorldNow(lang: Locale, userId: string, campaignId: string, characterIds: readonly string[] = NOBODY): WorldNow {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [calendar, setCalendar] = useState<CalendarPayload | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  const [run, setRun] = useState(0);
  const ids = characterIds.join();

  useEffect(() => {
    let active = true;
    const look = () =>
      void loadIdentityState(userId).then(
        (state) => active && (state.state === 'unlocked' ? setIdentity(state.identity) : setSettled(true)),
        () => active && setSettled(true),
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
    /** One of both may fail without the other */
    const failed = (what: string) => (err: unknown) => {
      console.error(`[dashboard] Loading the ${what} failed:`, err instanceof Error ? err.name : 'unknown');
      return undefined;
    };
    void (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [opened, where] = await Promise.all([
        loadCalendar(campaignId, keys, identity).catch(failed('calendar')),
        ids ? import('../../../lib/world/shownPlace').then(({ shownPlace }) => shownPlace(campaignId, ids.split(','), keys, identity)).catch(failed('place')) : null,
      ]);
      if (!active) return;
      if (opened !== undefined) setCalendar(opened?.payload ?? null);
      if (where !== undefined) setPlace(where);
    })()
      .catch(failed('keys'))
      .finally(() => active && setSettled(true));
    return () => {
      active = false;
    };
  }, [campaignId, identity, ids, run]);
  useRealtime(campaignId, TABLES, () => setRun((count) => count + 1), { enabled: identity !== null, throttleMs: 2000 });
  useEffect(() => onCampaignKeysChanged(campaignId, () => setRun((count) => count + 1)), [campaignId]);

  return { date: calendar && formatGameDate(calendar, calendar.current, getTranslations(lang).calendar.formats), place, settled };
}

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  characterIds: string[];
  /** Said while the world has neither day nor place */
  idle: string;
}

export default function WorldLine({ lang, userId, campaignId, characterIds, idle }: Props) {
  const { date, place, settled } = useWorldNow(lang, userId, campaignId, characterIds);
  if (!date && !place) return <p>{settled ? idle : '\u00a0'}</p>;
  return (
    <>
      {date && <p>{date}</p>}
      {place && <p>{place}</p>}
    </>
  );
}
