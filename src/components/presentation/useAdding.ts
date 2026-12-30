/** Several pictures on their way into the collection, with what failed kept for another try (plan 20261229_plan_picture_albums.md) */
import { useEffect, useRef, useState } from 'react';
import { addPictures, FILES_AT_ONCE, nameOf, type Added } from '../../lib/presentation/adding';
import { movedTo } from '../../lib/presentation/albums';
import { changeAlbums, keepPicture, type KeptPicture, type Opened } from '../../lib/presentation/store';

export interface AddingState {
  albumId: string | null;
  total: number;
  /** Null while it runs */
  result: Added | null;
  done: number;
  /** More were chosen than go at once */
  cut: boolean;
}

export function useAdding(context: Opened, reload: () => Promise<void>) {
  const [state, setState] = useState<AddingState | null>(null);
  const stopped = useRef(false);
  const running = useRef(false);
  /** What earlier tries stored of a file: another try goes on from there and never makes two pictures of it */
  const kept = useRef(new Map<File, { current: KeptPicture | null }>());
  const active = state !== null && state.result === null;

  useEffect(() => {
    if (!active) return;
    const hold = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', hold);
    return () => window.removeEventListener('beforeunload', hold);
  }, [active]);
  useEffect(
    () => () => {
      stopped.current = true;
    },
    [],
  );

  const add = async (chosen: readonly File[], albumId: string | null) => {
    if (running.current || chosen.length === 0) return;
    running.current = true;
    stopped.current = false;
    const files = chosen.slice(0, FILES_AT_ONCE);
    const start: AddingState = { albumId, total: files.length, result: null, done: 0, cut: files.length < chosen.length };
    setState(start);
    const result = await addPictures(files, {
      store: async (file) => {
        const mine = kept.current.get(file) ?? { current: null };
        kept.current.set(file, mine);
        const name = nameOf(file);
        const { id } = await keepPicture(context, file, name ? { name } : {}, mine);
        kept.current.delete(file);
        return id;
      },
      place: async (ids) => {
        if (albumId === null) return;
        const { albums } = await changeAlbums(context, (stored) => movedTo(stored, ids, albumId));
        if (!albums.some(({ id, items }) => id === albumId && ids.every((entry) => items.includes(entry)))) throw new Error('album gone or full');
      },
      progress: (done) => setState((before) => before && { ...before, done }),
      stopped: () => stopped.current,
    });
    running.current = false;
    setState({ ...start, result, done: files.length });
    await reload();
  };

  return {
    state,
    active,
    add,
    stop: () => {
      stopped.current = true;
    },
    /** What failed or was left, into the same album */
    again: () => {
      if (state?.result) void add([...state.result.failed.map(({ file }) => file), ...state.result.left], state.albumId);
    },
    close: () => {
      kept.current.clear();
      setState(null);
    },
  };
}

export type Adding = ReturnType<typeof useAdding>;
