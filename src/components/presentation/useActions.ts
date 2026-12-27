/** What DM roles do with pictures and the table, with feedback and one at a time (plan 07b) */
import { useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import { changeQueue, changeStage, deletePicture, enqueuePicture, showPicture, type Opened, type OpenPicture } from '../../lib/presentation/store';
import { clearTable, moved, STAGE_LIMITS, unqueued, withoutPiece } from '../../lib/presentation/stage';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';

export function useActions(context: Opened, pictures: readonly OpenPicture[], t: TranslationDictionary['presentation'], reload: () => Promise<void>) {
  /** Id of the picture something runs for, or `table` */
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, work: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(key);
    try {
      await work();
      if (done) showToast(done);
      return true;
    } catch (err) {
      console.error('[presentation] Changing the table failed:', err instanceof Error ? err.name : 'unknown');
      showFailure(err, t.failed);
      return false;
    } finally {
      await reload();
      setBusy(null);
    }
  };
  const exists = (id: string) => pictures.some((picture) => picture.id === id);
  return {
    busy,
    show: ({ id, payload }: OpenPicture) => run(id, () => showPicture(context, id, payload)),
    clear: () => run('table', () => changeStage(context, clearTable)),
    enqueue: ({ id }: OpenPicture) =>
      run(id, async () => {
        if (await enqueuePicture(context, id)) showToast(t.queuedToast);
        else showToast(formatMessage(t.queueFull, { count: STAGE_LIMITS.queue }), 'warning');
      }),
    /** Shown by mistake: off the table and out of "Shown today", for everyone */
    unshow: (id: string) => run(id, () => changeStage(context, (stage) => withoutPiece(stage, id)), t.unshown),
    unqueue: ({ id }: OpenPicture) => run(id, () => changeQueue(context, (queue) => unqueued(queue, id))),
    move: ({ id }: OpenPicture, by: -1 | 1) => run(id, () => changeQueue(context, (queue) => moved(queue, id, by, exists))),
    remove: (picture: OpenPicture) => run(picture.id, () => deletePicture(context, picture), t.removed),
  };
}

export type TableActions = ReturnType<typeof useActions>;
