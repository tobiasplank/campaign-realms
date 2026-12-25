/**
 * Whether a capture shows the painting of characters in chains
 * (`src/lib/encounters/chains.ts`): null while a monster's kind is being
 * looked up. Without a capture (`pursuers` null) or a painted slot nothing
 * is asked.
 */
import { useEffect, useState } from 'react';
import { artFor } from '../../lib/art';
import { anyHumanoid, chainClues } from '../../lib/encounters/chains';
import type { Combatant } from '../../lib/encounters/state';

export function useChains(pursuers: readonly Combatant[] | null): boolean | null {
  const clues = pursuers && artFor('event-caught') ? chainClues(pursuers) : [];
  const ask = clues === true ? '' : clues.join(' ');
  const [answer, setAnswer] = useState<{ ask: string; chains: boolean } | null>(null);
  useEffect(() => {
    if (!ask) return;
    let active = true;
    void import('../../lib/companions/creatures')
      // The list names the kinds; players need no stat blocks for a picture
      .then(({ findMonster }) => anyHumanoid(ask.split(' '), async (slug) => (await findMonster(slug))?.creatureType ?? null))
      .catch((err: unknown) => {
        console.error('[encounters] Looking up the pursuers failed:', err);
        return false;
      })
      .then((chains) => active && setAnswer({ ask, chains }));
    return () => {
      active = false;
    };
  }, [ask]);
  if (clues === true) return true;
  if (!ask) return false;
  return answer?.ask === ask ? answer.chains : null;
}
