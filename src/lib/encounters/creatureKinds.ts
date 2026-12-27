/**
 * The creature types of all SRD monsters for the picture of a capture
 * (chains.ts). They load as a whole and before anything is decided, so the
 * server learns neither who hunted nor that someone was caught ([SEC-1]).
 * Read here and not through companions/creatures.ts, which brings the stat
 * blocks along: players of a fight need none.
 */
import { fetchWire } from '../api/client';
import { arr, looseObject, nullable, str } from '../api/wire';
import { whenIdle } from '../ui/whenIdle';
import type { CreatureKinds } from './chains';

const listWire = looseObject({ monsters: arr(looseObject({ slug: str, creatureType: nullable(str) })) });

let kinds: Promise<CreatureKinds> | null = null;

/** Asked for once per page. A failure leaves the list empty: asking again would happen at the capture */
export function loadCreatureKinds(): Promise<CreatureKinds> {
  kinds ??= new Promise<void>((resolve) => void whenIdle(resolve))
    .then(() => fetchWire('/api/srd/monsters', undefined, listWire, (status) => new Error(`HTTP ${status}`)))
    .then(({ monsters }) => new Map(monsters.map(({ slug, creatureType }) => [slug, creatureType])))
    .catch((err: unknown) => {
      console.error('[encounters] Loading the kinds of monsters failed:', err);
      return new Map();
    });
  return kinds;
}
