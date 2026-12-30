/**
 * The fights behind the figures of an open map (plan
 * 20261227_plan_map_figures.md, section 4): the running one from the page's
 * shared loader, those that ended or wait once from the server, so that
 * opponents keep their names where they lie.
 */
import { useEffect, useMemo, useState } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/encounters';
import { readsAll, readsCourse, type LoadedEncounter } from '../../../lib/encounters/client';
import { shownState } from '../../../lib/encounters/shownHitPoints';
import { useRunningFight } from '../../../lib/encounters/useRunningFight';
import type { FigureOf, SeenOf } from '../../../lib/maps/figures/figure';
import { fightOnMap, fighterOf, type FightOnMap, type FightsOnMap } from '../../../lib/maps/figures/fight';
import type { MapAccess } from '../OpenMapPage';

/** `wanted`: a fight is being put on this map, also when nobody of it stands here yet */
export function useFights(lang: Locale, { campaignId, identity }: MapAccess, userId: string, standing: readonly (FigureOf | SeenOf)[], wanted: boolean): FightsOnMap & { loaded: LoadedEncounter | null; stale: boolean; reload: () => void } {
  const t = getTranslations(lang).encounters.run;
  const characters = standing.flatMap((of) => (of.kind === 'character' ? [of.id] : []));
  const named = [...new Set(standing.flatMap((of) => (of.kind === 'fighter' ? [of.encounter] : [])))].sort();
  const { loaded, failed, reload } = useRunningFight(wanted || characters.length + named.length > 0 ? campaignId : null, identity);
  const [older, setOlder] = useState<ReadonlyMap<string, LoadedEncounter>>(new Map());
  const running = loaded?.encounter?.id ?? null;
  // The one that ended last comes with the answer for the running one
  const last = !running ? (loaded?.ended?.id ?? null) : null;
  const missing = loaded ? named.filter((id) => id !== running && id !== last && !older.has(id)).join(' ') : '';
  useEffect(() => {
    if (missing === '') return;
    let active = true;
    void import('../../../lib/encounters/pastFights')
      .then(({ loadEndedEncounter }) => Promise.allSettled(missing.split(' ').map(async (id) => [id, await loadEndedEncounter(campaignId, id, identity)] as const)))
      .then((all) => {
        // A deleted fight leaves its figures with the word for their kind
        for (const one of all) if (one.status === 'rejected') console.error('[maps] Loading the fight of a figure failed:', one.reason instanceof Error ? one.reason.name : 'unknown');
        const found = all.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []));
        if (active && found.length > 0) setOlder((before) => new Map([...before, ...found]));
      })
      .catch((err: unknown) => console.error('[maps] Loading the fights of figures failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [campaignId, identity, missing]);

  const here = characters.join(' ');
  const fighting = named.join(' ');
  return useMemo(() => {
    const read = (id: string, from: LoadedEncounter): FightOnMap => fightOnMap(id, shownState(from), { userId, authority: from.authority, whole: from.authority.dmIds.has(userId) ? readsCourse(from) : readsAll(from), unknown: (type) => (type ? t.unknownKinds[type] : t.unknownCreature) });
    const known = new Map([...older].map(([id, from]) => [id, read(id, from)]));
    const newest = running ?? last;
    if (loaded && newest) known.set(newest, read(newest, loaded));
    const now = running ? (known.get(running) ?? null) : null;
    const takesPart = now !== null && (fighting.split(' ').includes(now.encounter) || here.split(' ').some((id) => fighterOf(now, id) !== null));
    return { running: takesPart ? now : null, known, loaded, stale: failed, reload };
  }, [older, loaded, failed, reload, running, last, userId, t, here, fighting]);
}
