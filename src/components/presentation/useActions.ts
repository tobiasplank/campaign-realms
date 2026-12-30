/** What DM roles do with pictures and the table, with feedback and one at a time (plan 07b) */
import { useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import { movedTo, type AlbumsPayload } from '../../lib/presentation/albums';
import { changeAlbums, changeQueue, changeStage, deletePictures, enqueuePictures, showPicture, type Opened, type OpenPicture } from '../../lib/presentation/store';
import { clearTable, moved, STAGE_LIMITS, unqueued, withoutPiece } from '../../lib/presentation/stage';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';

export function useActions(context: Opened, pictures: readonly OpenPicture[], t: TranslationDictionary['presentation'], reload: () => Promise<void>) {
  /** Id of the picture something runs for, or `table` */
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await work();
      if (done) showToast(done);
    } catch (err) {
      console.error('[presentation] Changing the table failed:', err instanceof Error ? err.name : 'unknown');
      showFailure(err, t.failed);
    } finally {
      await reload();
      setBusy(null);
    }
  };
  const keyOf = (chosen: readonly OpenPicture[]) => (chosen.length === 1 ? (chosen[0]?.id ?? 'many') : 'many');
  const exists = (id: string) => pictures.some((picture) => picture.id === id);
  return {
    busy,
    show: ({ id, payload }: OpenPicture, once?: boolean) => run(id, () => showPicture(context, id, payload, once)),
    clear: () => run('table', () => changeStage(context, clearTable)),
    enqueue: (chosen: readonly OpenPicture[]) =>
      run(keyOf(chosen), async () => {
        const all = (await enqueuePictures(context, chosen.map(({ id }) => id))) === chosen.length;
        if (all) showToast(chosen.length === 1 ? t.queuedToast : t.queuedMany);
        else showToast(formatMessage(t.queueFull, { count: STAGE_LIMITS.queue }), 'warning');
      }),
    /** Shown by mistake: off the table and out of "Shown today", for everyone */
    unshow: (id: string) => run(id, () => changeStage(context, (stage) => withoutPiece(stage, id)), t.unshown),
    unqueue: ({ id }: OpenPicture) => run(id, () => changeQueue(context, (queue) => unqueued(queue, id))),
    move: ({ id }: OpenPicture, by: -1 | 1) => run(id, () => changeQueue(context, (queue) => moved(queue, id, by, exists))),
    remove: (chosen: readonly OpenPicture[]) => run(keyOf(chosen), () => deletePictures(context, chosen), chosen.length === 1 ? t.removed : t.removedMany),
    /** Into an album, or into none with null */
    place: (chosen: readonly OpenPicture[], albumId: string | null) =>
      run(keyOf(chosen), async () => {
        const ids = chosen.map(({ id }) => id);
        const { albums } = await changeAlbums(context, (stored) => movedTo(stored, ids, albumId));
        const there = albumId === null || albums.some(({ id, items }) => id === albumId && ids.every((entry) => items.includes(entry)));
        showToast(there ? t.gallery.moved : t.gallery.notMoved, there ? undefined : 'warning');
      }),
    albums: (change: (stored: AlbumsPayload) => AlbumsPayload, done: string) => run('albums', () => changeAlbums(context, change), done),
  };
}

export type TableActions = ReturnType<typeof useActions>;
