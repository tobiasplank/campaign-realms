/**
 * The fights that are over and still have figures standing (plan
 * 20261227_plan_map_figures.md, section 4.1), read once while a fight is put
 * on a map. Null until that is known: who is still missing depends on it.
 */
import { useEffect, useState } from 'react';
import type { Identity } from '../../../lib/crypto/identity';
import type { Figure } from '../../../lib/maps/figures/figure';
import { fightsBefore, type FightsOver } from '../../../lib/maps/figures/lineup';

const NONE: FightsOver = new Map();

/** `figures`: null while there is nothing to ask for yet */
export function useFightsOver(campaignId: string, identity: Identity, encounter: string | null, figures: readonly Figure[] | null): FightsOver | null {
  const [read, setRead] = useState<{ of: string; over: FightsOver } | null>(null);
  const asked = encounter && figures ? fightsBefore(encounter, figures).join(' ') : '';
  useEffect(() => {
    if (asked === '') return;
    let active = true;
    void import('../../../lib/maps/figures/leftOver')
      .then(({ loadFightsOver }) => loadFightsOver(campaignId, asked.split(' '), identity))
      .catch((err: unknown) => {
        console.error('[maps] Loading fights from before failed:', err instanceof Error ? err.name : 'unknown');
        return NONE;
      })
      .then((over) => active && setRead({ of: asked, over }));
    return () => {
      active = false;
    };
  }, [campaignId, identity, asked]);
  if (asked === '') return NONE;
  // Fewer fights than were read (their last figure just joined this one): what is known still holds
  return read && asked.split(' ').every((id) => read.of.split(' ').includes(id)) ? read.over : null;
}
