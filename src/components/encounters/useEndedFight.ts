/**
 * The fight that ended last, for the end screen (G7; split from
 * EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * its state with what DM roles changed since, and what the reader did with the
 * screen.
 */
import { useEffect, useMemo, useState } from 'react';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { LoadedEncounter } from '../../lib/encounters/client';
import { playerView } from '../../lib/encounters/conceal';
import type { OpenNote } from '../../lib/encounters/notes';
import { stateOf } from '../../lib/encounters/openedFights';
import type { EncounterState } from '../../lib/encounters/stateTypes';
import { fightReader, NOBODY } from '../../lib/encounters/reader';
import { withReport, type OpenEncountersProps } from './encounterPages';
import { useEndMarks } from './endMarks';
import { useFightHistory } from './useFightReports';

export function useEndedFight({ campaignId, userId, identity, dictionary, view }: OpenEncountersProps, isDm: boolean, keys: CampaignKeys | null, loaded: LoadedEncounter | null, notes: ReadonlyMap<string, OpenNote> | null) {
  const finished = loaded?.encounter ? null : (loaded?.ended ?? null);
  const endMarks = useEndMarks(finished?.id ?? null);
  // On the fight page a fight paused since then comes first
  const outpaced = view === 'fight' && !!finished && (loaded?.paused ?? []).some((item) => Date.parse(item.pausedAt) > Date.parse(finished.endedAt));
  const past = useFightHistory(campaignId, view === 'list' || finished ? keys : null, identity, false);
  const t = dictionary.encounters.run;
  // Hit points as everyone saw them last, also those the player's page hasn't booked yet (shownHitPoints.ts)
  const [read, setRead] = useState<{ state: (fight: LoadedEncounter) => EncounterState } | null>(null);
  const over = finished !== null;
  useEffect(() => {
    if (!over) return;
    import('../../lib/encounters/shownHitPoints').then(
      ({ shownState }) => setRead({ state: shownState }),
      (err: unknown) => {
        console.error('[encounters] Loading the last hit points failed:', err);
        setRead({ state: stateOf });
      },
    );
  }, [over]);
  const endedState = useMemo(() => {
    if (!finished || !loaded || !read) return null;
    // Opponents still hidden when the fight ended stay unknown to players
    return isDm ? read.state(loaded) : playerView(read.state(loaded), (type) => (type ? t.unknownKinds[type] : t.unknownCreature));
  }, [finished, loaded, read, isDm, t]);
  const { state, note, changed } = useMemo(() => withReport(endedState, past.history, notes, finished?.id), [endedState, past.history, notes, finished?.id]);
  const you = useMemo(() => (finished && loaded ? fightReader(loaded, userId) : NOBODY), [finished, loaded, userId]);
  /** What the end screen shows; null while it is closed or a paused fight comes first */
  const shown = finished && state && !endMarks.closed && !outpaced ? { state, endedAt: finished.endedAt, note, changed, you } : null;
  return { finished, endMarks, past, shown };
}
