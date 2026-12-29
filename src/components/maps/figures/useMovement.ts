/**
 * How far the character whose turn it is may move in this turn: the number of
 * the page of the fight (`turnMovement`), for its owner and for DM roles. What
 * it already moved is not known, so nothing is subtracted (plan
 * 20261227_plan_map_figures.md, section 4.1).
 */
import { useEffect, useMemo, useState } from 'react';
import type { LoadedEncounter } from '../../../lib/encounters/client';
import { turnMovement } from '../../../lib/encounters/movement';
import { stateOf } from '../../../lib/encounters/openedFights';
import type { Fighter } from '../../../lib/maps/figures/fight';
import type { Pace } from '../../../lib/maps/figures/pace';
import type { MapAccess } from '../OpenMapPage';

export function useMovement({ campaignId, keys, identity }: MapAccess, loaded: LoadedEncounter, current: Fighter | null, isDm: boolean): number | null {
  const [paces, setPaces] = useState<{ turn: string; pace: Pace | null } | null>(null);
  const state = stateOf(loaded);
  const character = current && (current.own || isDm) ? current.characterId : null;
  const own = current?.own ?? false;
  // Read anew with every turn: what somebody wears or how exhausted it is may have changed
  const turn = character ? `${character}@${state.turnSeq}` : '';
  useEffect(() => {
    if (!character) return;
    let active = true;
    void import('../../../lib/maps/figures/pace')
      .then(({ loadPace }) => loadPace({ campaignId, keys, identity }, character, own))
      .then((pace) => active && setPaces({ turn, pace }))
      .catch((err: unknown) => console.error('[maps] Reading the Speed of a character failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, character, own, turn]);
  return useMemo(() => {
    const item = state.combatants.find(({ pid }) => pid === current?.pid);
    return item && paces?.turn === turn && paces.pace ? turnMovement(state, item, paces.pace.speed, paces.pace.exhaustion) : null;
  }, [state, current?.pid, paces, turn]);
}
