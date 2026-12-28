/**
 * Which NPCs of a fight that stand on the map players know, and by which name
 * (plan 20261227_plan_map_figures.md, section 4.1), read once while the fight
 * is put on it. Null until that is known: whoever players don't know is kept
 * back when the fight would tell the name.
 */
import { useEffect, useState } from 'react';
import type { Combatant } from '../../../lib/encounters/state';
import type { Figure } from '../../../lib/maps/figures/figure';
import { npcsIn } from '../../../lib/maps/figures/lineup';
import type { KnownNpcs } from '../../../lib/maps/figures/seen';
import type { MapAccess } from '../OpenMapPage';

const NOBODY: KnownNpcs = new Map();

/** `combatants` and `figures`: null while there is nothing to ask for yet */
export function useKnownNpcs({ campaignId, keys, identity }: MapAccess, combatants: readonly Combatant[] | null, figures: readonly Figure[] | null): KnownNpcs | null {
  const [read, setRead] = useState<{ of: string; known: KnownNpcs } | null>(null);
  const asked = combatants && figures ? npcsIn(combatants, figures).join(' ') : '';
  useEffect(() => {
    if (asked === '') return;
    let active = true;
    void import('../../../lib/maps/figures/knownNpcs')
      .then(({ loadKnownNpcs }) => loadKnownNpcs({ campaignId, keys, identity }, new Set(asked.split(' '))))
      .then(({ known }) => known)
      .catch((err: unknown) => {
        console.error('[maps] Asking which NPCs players know failed:', err instanceof Error ? err.name : 'unknown');
        return NOBODY;
      })
      .then((known) => active && setRead({ of: asked, known }));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, asked]);
  if (asked === '') return NOBODY;
  // Fewer than were read (one just joined the fight): what is known still holds
  return read && asked.split(' ').every((id) => read.of.split(' ').includes(id)) ? read.known : null;
}
