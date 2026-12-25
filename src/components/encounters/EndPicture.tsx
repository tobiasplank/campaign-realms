/**
 * The painting of how a fight ended, or of a capture. It comes from a pack
 * with all endings: a running fight has it before it ends (EncounterRun.tsx),
 * and an end screen opened by itself asks for the whole pack however the fight
 * ended. Neither the address nor the moment tells the server how ([SEC-1]).
 * Without it (pictures off, data saver, a failed load) its place closes.
 */
import { artPicturePath } from '../../lib/srd/pictureKinds';
import { usePicturesEnded, useSrdPicture, useSrdPictures } from '../../lib/srd/useSrdPicture';
import type { summaryPainting } from '../../lib/encounters/summary';

/** `id` null: not known yet, the place stays free */
export default function EndPicture({ id, className = '' }: { id: ReturnType<typeof summaryPainting> | null; className?: string }) {
  const src = useSrdPicture('end', id && artPicturePath(id));
  const wanted = useSrdPictures(null);
  const ended = usePicturesEnded('end');
  const none = !wanted || (ended && id !== null && !src);
  return (
    <div className={`realm-encounter-summary__picture ${className}`} data-art={id ?? undefined} data-none={none || undefined}>
      {src && <img src={src} alt="" />}
    </div>
  );
}
