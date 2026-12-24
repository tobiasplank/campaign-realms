/**
 * The fight that ended last, for the end screen (G7; split from
 * EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * its state with what DM roles changed since, and what the reader did with the
 * screen.
 */
import { useMemo } from 'react';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { LoadedEncounter } from '../../lib/encounters/client';
import { playerView } from '../../lib/encounters/conceal';
import type { OpenNote } from '../../lib/encounters/notes';
import { stateOf } from '../../lib/encounters/openedFights';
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
  const endedState = useMemo(() => {
    if (!finished || !loaded) return null;
    // Opponents still hidden when the fight ended stay unknown to players
    return isDm ? stateOf(loaded) : playerView(stateOf(loaded), (type) => (type ? t.unknownKinds[type] : t.unknownCreature));
  }, [finished, loaded, isDm, t]);
  const { state, note, changed } = useMemo(() => withReport(endedState, past.history, notes, finished?.id), [endedState, past.history, notes, finished?.id]);
  const you = useMemo(() => (finished && loaded ? fightReader(loaded, userId) : NOBODY), [finished, loaded, userId]);
  /** What the end screen shows; null while it is closed or a paused fight comes first */
  const shown = finished && state && !endMarks.closed && !outpaced ? { state, endedAt: finished.endedAt, note, changed, you } : null;
  return { finished, endMarks, past, shown };
}
