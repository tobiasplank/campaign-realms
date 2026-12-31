/** A stand-in for the table of the pieces, for tests of saving and of drawing together */
import { DrawingDamagedError, DrawingRequestError, type LoadedPiece, type PieceStore } from '../client';
import { unpackPiece } from '../pieces';

/** The table as the database functions keep it: all or nothing, one revision after the other */
export function server() {
  const rows = new Map<number, { revision: number; content: Uint8Array }>();
  let saves = 0;
  let fail: { error: Error; stored: boolean }[] = [];
  let before = async () => {};
  const store: PieceStore = {
    load: async (known) => {
      const loaded: LoadedPiece[] = [];
      for (const [slot, { revision, content }] of rows) {
        if (known.get(slot) === revision) continue;
        const payload = await unpackPiece(content);
        if (!payload) throw new DrawingDamagedError();
        loaded.push({ slot, revision, size: content.length, entries: payload.entries, settings: payload.settings ?? null });
      }
      return loaded;
    },
    save: async (pieces) => {
      saves += 1;
      const wait = before;
      before = async () => {};
      await wait();
      const failure = fail.shift();
      if (failure && !failure.stored) throw failure.error;
      if (pieces.some(({ slot, revision }) => revision !== (rows.get(slot)?.revision ?? 0) + 1)) throw new DrawingRequestError(409, 'conflict');
      for (const { slot, revision, content } of pieces) rows.set(slot, { revision, content });
      if (failure) throw failure.error;
    },
  };
  return {
    store,
    rows,
    saves: () => saves,
    failWith: (error: Error, { stored = false, times = 1 } = {}) => void (fail = Array.from({ length: times }, () => ({ error, stored }))),
    during: (work: () => Promise<void>) => void (before = work),
  };
}
