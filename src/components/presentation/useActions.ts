/** What DM roles do with pictures and the table, with feedback and one at a time (plan 07b) */
import { useRef, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import { movedTo, type AlbumsPayload } from '../../lib/presentation/albums';
import { changeAlbums, changeQueue, changeStage, deletePictures, enqueueRows, showPaper, showPicture, type Opened, type OpenPicture } from '../../lib/presentation/store';
import type { PaperPiece } from '../../lib/presentation/paper';
import { mayShow, pieceOn, type Agreed } from '../../lib/presentation/sheet';
import { clearTable, moved, STAGE_LIMITS, turned, unqueued, withoutPiece } from '../../lib/presentation/stage';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import type { Papers } from './usePapers';

interface Row {
  id: string;
}

/** `papers`: only beside the table, where quests and documents are presented too */
export function useActions(context: Opened, pictures: readonly OpenPicture[], t: TranslationDictionary['presentation'], reload: () => Promise<void>, papers?: Papers) {
  /** Id of the row something runs for, or `table` */
  const [busy, setBusy] = useState<string | null>(null);
  /** When the paper on the table was shown, if the DM was asked about its writing then: turning doesn't ask again */
  const asked = useRef<string | null>(null);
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
  const keyOf = (chosen: readonly Row[]) => (chosen.length === 1 ? (chosen[0]?.id ?? 'many') : 'many');
  const shows = (id: string) => pictures.some((picture) => picture.id === id) || (papers?.list?.some((paper) => paper.id === id) ?? false);
  return {
    busy,
    /**
     * Puts a quest or document on the table, as it is now. One that not
     * everyone may read is only shown when the DM `agreed` to it: otherwise
     * nothing happens and the answer is false.
     */
    present: async ({ id }: Row, page: number, agreed: Agreed): Promise<boolean> => {
      let done = true;
      await run(id, async () => {
        const paper = await papers?.fresh(id);
        if (!paper) {
          showToast(t.present.gone, 'warning');
          return;
        }
        if (!mayShow(paper, agreed)) {
          done = false;
          return;
        }
        const now = new Date();
        await showPaper(context, pieceOn(paper.sheet, page, now));
        asked.current = !paper.open && agreed === 'writing' ? now.toISOString() : null;
      });
      return done;
    },
    /** Another page of the paper on the table. False as above: it may have been taken back since it was shown */
    turn: async ({ id, at }: PaperPiece, page: number, agreed: Agreed): Promise<boolean> => {
      let done = true;
      await run(id, async () => {
        const paper = await papers?.fresh(id);
        if (!paper) {
          showToast(t.present.gone, 'warning');
          return;
        }
        if (paper.open) asked.current = null;
        else if (agreed === 'writing') asked.current = at;
        if (!mayShow(paper, asked.current === at ? 'writing' : agreed)) done = false;
        else await changeStage(context, (stage) => turned(stage, pieceOn(paper.sheet, page, new Date())));
      });
      return done;
    },
    show: ({ id, payload }: OpenPicture, once?: boolean) => run(id, () => showPicture(context, id, payload, once)),
    clear: () => run('table', () => changeStage(context, clearTable)),
    enqueue: (chosen: readonly Row[]) =>
      run(keyOf(chosen), async () => {
        const all = (await enqueueRows(context, chosen.map(({ id }) => id), papers?.complete ? shows : undefined)) === chosen.length;
        if (all) showToast(chosen.length === 1 ? t.queuedToast : t.queuedMany);
        else showToast(formatMessage(t.queueFull, { count: STAGE_LIMITS.queue }), 'warning');
      }),
    /** Shown by mistake: off the table and out of "Shown today", for everyone */
    unshow: (id: string) => run(id, () => changeStage(context, (stage) => withoutPiece(stage, id)), t.unshown),
    unqueue: ({ id }: Row) => run(id, () => changeQueue(context, (queue) => unqueued(queue, id))),
    /** Rows that don't show stay in the queue: their module may be off, or they are still loading */
    move: ({ id }: Row, by: -1 | 1) => run(id, () => changeQueue(context, (queue) => moved(queue, id, by, shows))),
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
