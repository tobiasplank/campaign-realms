/** What DM roles do with pictures and the table, with feedback and one at a time (plan 07b) */
import { useRef, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import { movedTo, type AlbumsPayload } from '../../lib/presentation/albums';
import { changeAlbums, changeQueue, changeStage, deletePictures, enqueueRows, showPicture, showPiece, type Opened, type OpenPicture } from '../../lib/presentation/store';
import type { PaperPiece } from '../../lib/presentation/paper';
import { mayShow, pieceOn, type Agreed } from '../../lib/presentation/sheet';
import { aimed, clearTable, moved, STAGE_LIMITS, turned, unqueued, withoutPiece } from '../../lib/presentation/stage';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import type { MapPart, MapPiece } from '../../lib/presentation/mapPiece';
import { WikiImageError } from '../../lib/wiki/images';
import type { Maps, Papers } from './useLoaded';

interface Row {
  id: string;
}

/** Between two choices of the part of a map everyone sees */
const AIM_MS = 1000;

/** `papers` and `maps`: only beside the table, where these are presented too */
export function useActions(context: Opened, pictures: readonly OpenPicture[], t: TranslationDictionary['presentation'], reload: () => Promise<void>, papers?: Papers, maps?: Maps) {
  /** Id of the row something runs for, or `table` */
  const [busy, setBusy] = useState<string | null>(null);
  /** When the paper on the table was shown, if the DM was asked about its writing then: turning doesn't ask again */
  const asked = useRef<string | null>(null);
  const aiming = useRef<{ next: (() => Promise<unknown>) | null; running: boolean }>({ next: null, running: false });
  const run = async (key: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await work();
      if (done) showToast(done);
    } catch (err) {
      console.error('[presentation] Changing the table failed:', err instanceof Error ? err.name : 'unknown');
      showFailure(err, err instanceof WikiImageError && err.status === 413 ? t.map.noRoom : t.failed);
    } finally {
      await reload();
      setBusy(null);
    }
  };
  const keyOf = (chosen: readonly Row[]) => (chosen.length === 1 ? (chosen[0]?.id ?? 'many') : 'many');
  const shows = (id: string) => pictures.some((picture) => picture.id === id) || [papers, maps].some((some) => some?.list?.some((row) => row.id === id));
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
        await showPiece(context, pieceOn(paper.sheet, page, now));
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
    /**
     * Draws a map for the table as players may see it now; `stageId` says whose
     * view of the fog. False as in `present`. Whatever goes wrong, what lies on
     * the table stays there.
     */
    presentMap: async ({ id }: Row, stageId: string, agreed: boolean): Promise<boolean> => {
      let done = true;
      await run(id, async () => {
        const map = await maps?.fresh(id);
        const version = map?.versions.find((one) => one.stageId === stageId);
        if (!map || !version) {
          showToast(map ? t.map.nothing : t.present.gone, 'warning');
          return;
        }
        if (!map.open && !agreed) {
          done = false;
          return;
        }
        const { showMap } = await import('../../lib/presentation/mapStore');
        await showMap(context, version);
      });
      return done;
    },
    /** The map that lies there as players may see it now; nobody has to agree again, it lies there already */
    renewMap: ({ id }: Row, stageId: string) =>
      run('table', async () => {
        const version = (await maps?.fresh(id))?.versions.find((one) => one.stageId === stageId);
        if (!version) {
          showToast(t.map.nothing, 'warning');
          return;
        }
        const { renewMap } = await import('../../lib/presentation/mapStore');
        if (await renewMap(context, version)) showToast(t.map.renewed);
      }),
    /** Which part of the map everyone looks at: stored while the DM goes on, always the last one */
    aim: async ({ at }: MapPiece, part: MapPart | undefined): Promise<void> => {
      const { current } = aiming;
      current.next = () => changeStage(context, (stage) => aimed(stage, at, part ?? null));
      if (current.running) return;
      current.running = true;
      while (current.next) {
        const step = current.next;
        current.next = null;
        try {
          await step();
        } catch (err) {
          console.error('[presentation] Choosing a part of the map failed:', err instanceof Error ? err.name : 'unknown');
          showToast(t.map.aimFailed, 'warning');
        }
        await new Promise((resolve) => window.setTimeout(resolve, AIM_MS));
      }
      current.running = false;
    },
    show: ({ id, payload }: OpenPicture, once?: boolean) => run(id, () => showPicture(context, id, payload, once)),
    clear: () => run('table', () => changeStage(context, clearTable)),
    enqueue: (chosen: readonly Row[]) =>
      run(keyOf(chosen), async () => {
        const all = (await enqueueRows(context, chosen.map(({ id }) => id), papers?.complete && maps?.complete ? shows : undefined)) === chosen.length;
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
