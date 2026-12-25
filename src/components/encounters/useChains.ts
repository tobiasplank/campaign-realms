/**
 * Whether a capture shows the painting of characters in chains
 * (`src/lib/encounters/chains.ts`): null while the kinds of the SRD monsters
 * are still loading. They come from the list of all monsters, which every
 * pursuit asks for while it runs and every end screen however the fight ended:
 * the server learns neither who hunted nor that someone was caught ([SEC-1]).
 * Nothing is asked where no painting shows (pictures off, data saver).
 */
import { useEffect, useState } from 'react';
import { chainClues, type CreatureKinds } from '../../lib/encounters/chains';
import { loadCreatureKinds } from '../../lib/encounters/creatureKinds';
import type { Combatant } from '../../lib/encounters/state';
import { useSrdPictures } from '../../lib/srd/useSrdPicture';

/** The kinds of all SRD monsters; null while they load. Views ask before anything is decided */
export function useCreatureKinds(): CreatureKinds | null {
  const wanted = useSrdPictures(null);
  const [loaded, setLoaded] = useState<CreatureKinds | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    void loadCreatureKinds().then((list) => active && setLoaded(list));
    return () => {
      active = false;
    };
  }, [wanted]);
  return loaded;
}

/** `pursuers` null: nobody was caught */
export function useChains(pursuers: readonly Combatant[] | null): boolean | null {
  const list = useCreatureKinds();
  const clues = pursuers ? chainClues(pursuers) : [];
  if (clues === true) return true;
  if (clues.length === 0) return false;
  return list && clues.some((slug) => list.get(slug) === 'humanoid');
}
