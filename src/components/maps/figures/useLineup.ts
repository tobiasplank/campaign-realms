/**
 * Puts a fight on the open map (plan 20261227_plan_map_figures.md, section
 * 4.1): asks for one spot for the opponents and one for those missing of the
 * party. What is still to do is read from the figures each time (lineup.ts),
 * so another DM role who places somebody meanwhile is not in the way.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { shownState } from '../../../lib/encounters/shownHitPoints';
import { insteadOfNpcs, isPlaced, lineupOn, nextToPlace, toLink, type FightToPlace } from '../../../lib/maps/figures/lineup';
import { newMark } from '../../../lib/maps/figures/seal';
import type { Size } from '../../../lib/srd/vocabulary';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { MapAccess } from '../OpenMapPage';
import type { Placing } from './FigurePanel';
import type { FiguresInHand } from './useFigures';
import { useFightsOver } from './useFightsOver';
import { useKnownNpcs } from './useKnownNpcs';

/** `onDone`: nobody is missing any more, or the fight is over */
export function useLineup(lang: Locale, { campaignId, keys, identity }: MapAccess, fight: FightToPlace | null, { loaded, stored, faces, exchange }: Pick<FiguresInHand, 'loaded' | 'stored' | 'faces' | 'exchange'>, onDone: () => void): { placing: Placing | null; waiting: boolean } {
  const { lineup: t, takeOff } = getTranslations(lang).mapFigures;
  const over = fight !== null && loaded !== null && loaded.encounter?.id !== fight.encounter;
  const combatants = useMemo(() => (fight && loaded && !over ? shownState(loaded).combatants : null), [fight, loaded, over]);
  const before = useFightsOver(campaignId, identity, fight?.encounter ?? null, stored);
  const npcs = useKnownNpcs({ campaignId, keys, identity }, combatants, stored);
  const lineup = useMemo(() => (fight && combatants && stored && before && npcs ? lineupOn(fight.encounter, { combatants }, stored, before, npcs) : null), [fight, combatants, stored, before, npcs]);

  /** Sizes of those a stat block stands behind, by the combatants asked for */
  const [sizes, setSizes] = useState<{ of: string; by: ReadonlyMap<string, Size> } | null>(null);
  const asked = combatants?.map(({ pid }) => pid).join(' ') ?? '';
  const whom = useRef(combatants);
  whom.current = combatants;
  useEffect(() => {
    if (asked === '') return;
    let active = true;
    void import('../../../lib/maps/figures/fighterSizes')
      .then(({ loadFighterSizes }) => loadFighterSizes({ campaignId, keys, identity }, whom.current ?? []))
      .catch((err: unknown) => {
        console.error('[maps] Loading sizes of opponents failed:', err instanceof Error ? err.name : 'unknown');
        return new Map<string, Size>();
      })
      .then((by) => active && setSizes({ of: asked, by }));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, asked]);

  /** NPCs that were joined once: whoever undid that is not asked again, and nothing waits for them */
  const linked = useRef(new Set<string>());
  const isDone = lineup !== null && isPlaced(lineup, linked.current);
  const act = useRef({ exchange, onDone });
  act.current = { exchange, onDone };
  useEffect(() => {
    if (over) showToast(t.over, 'info');
    if (over || isDone) act.current.onDone();
  }, [over, isDone, t]);
  // NPCs have a spot already, nobody has to click for them
  useEffect(() => {
    const joining = lineup ? toLink(lineup, linked.current) : [];
    if (!fight || joining.length === 0) return;
    for (const { who } of joining) linked.current.add(who.pid);
    const { drop, figures, hidden } = insteadOfNpcs(fight.encounter, joining, newMark);
    const names = [...new Set(hidden.map(({ name }) => name))];
    act.current.exchange(drop, figures, names.length > 0 ? `${t.joined} ${formatMessage(takeOff.hidden, { names: new Intl.ListFormat(lang).format(names) })}` : t.joined);
  }, [fight, lineup, lang, t, takeOff]);

  const placing = useMemo((): Placing | null => {
    if (!fight || !lineup || sizes?.of !== asked) return null;
    const next = nextToPlace(fight, lineup, ({ pid }) => sizes.by.get(pid) ?? 'medium');
    if (!next) return null;
    const missing = next.side === 'foes' ? lineup.foes : lineup.party;
    const names = missing.map(({ characterId, name }) => (characterId && faces.characters?.get(characterId)?.name) || name);
    const say = next.side === 'foes' ? t.placeFoes : formatMessage(names.length === 1 ? t.placeOne : t.placeParty, { names: new Intl.ListFormat(lang).format(names) });
    return { who: next.who.map(({ of }) => of), each: next.who, name: names.length === 1 ? names[0] : '', hidden: false, say };
  }, [fight, lineup, sizes, asked, faces.characters, lang, t]);
  return { placing, waiting: useDelayedFlag(fight !== null && placing === null && !over && !isDone) };
}
